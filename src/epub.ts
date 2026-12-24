// EPUB 的结构：container → OPF（书名、作者、封面、阅读顺序）→ 目录（EPUB 3 nav，没有就用 EPUB 2 的 NCX）。
// 只读，不改书。书里的标记一律当不可信输入：这里只取文字和路径，正文的清洗在 content.ts。
import { fragmentOf, openZip, resolvePath, type Zip } from './zip'

export type BookErrorCode = 'encrypted' | 'damaged' | 'empty' | 'unsupported'
export class BookError extends Error { constructor(readonly code: BookErrorCode, detail = '') { super(detail || code); this.name = 'BookError' } }

export interface TocItem { title: string; section: number; fragment: string; level: number }
export interface Section { path: string; linear: boolean }
export interface BookMeta { title: string; author: string; language: string; id: string }
export interface EpubBook { kind: 'epub'; meta: BookMeta; sections: Section[]; toc: TocItem[]; cover: string | null; mediaTypes: ReadonlyMap<string, string>; rtl: boolean; zip: Zip }

const text = (b: Uint8Array): string => {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  const head = new TextDecoder('latin1').decode(b.subarray(0, 200))
  const enc = /^\s*<\?xml[^>]*encoding=["']([\w-]+)["']/i.exec(head)?.[1]
  try { return new TextDecoder(enc || 'utf-8').decode(b) } catch { return new TextDecoder().decode(b) }
}
export { text as decodeXml }

function xml(src: string): Document {
  const doc = new DOMParser().parseFromString(src.replace(/^\uFEFF/, '').trimStart(), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new BookError('damaged', 'xml')
  return doc
}
const all = (root: Document | Element, local: string): Element[] => [...root.getElementsByTagNameNS('*', local)]
const squash = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim()

/** 只混淆字体的「加密」不算加密书；别的一律当有 DRM。 */
const FONT_OBFUSCATION = new Set(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'])
export function isEncrypted(zip: Zip): boolean {
  if (zip.has('META-INF/sinf.xml') || zip.has('META-INF/rights.xml') || zip.has('META-INF/license.lcpl')) return true
  const raw = zip.read('META-INF/encryption.xml')
  if (!raw) return false
  const src = text(raw)
  let doc: Document
  try { doc = xml(src) } catch { return true }
  const data = all(doc, 'EncryptedData')
  return data.some((d) => !FONT_OBFUSCATION.has(all(d, 'EncryptionMethod').find((m) => m.parentNode === d)?.getAttribute('Algorithm') ?? ''))
}

export function openEpub(bytes: Uint8Array): EpubBook {
  let zip: Zip
  try { zip = openZip(bytes) } catch (e) { throw new BookError('damaged', String(e)) }
  if (isEncrypted(zip)) throw new BookError('encrypted')
  const container = zip.read('META-INF/container.xml')
  let opfPath = container ? all(xml(text(container)), 'rootfile')[0]?.getAttribute('full-path') ?? '' : ''
  if (!opfPath || !zip.has(opfPath)) opfPath = [...zip.names].find((n) => /\.opf$/i.test(n)) ?? ''
  const opfBytes = opfPath ? zip.read(opfPath) : null
  if (!opfBytes) throw new BookError('damaged', 'no opf')
  const opf = xml(text(opfBytes))

  const items = new Map<string, { path: string; type: string; props: string[] }>()
  const mediaTypes = new Map<string, string>()
  for (const it of all(opf, 'item')) {
    const path = resolvePath(opfPath, it.getAttribute('href') ?? '')
    const id = it.getAttribute('id')
    if (!path || !id) continue
    const type = (it.getAttribute('media-type') ?? '').toLowerCase()
    items.set(id, { path, type, props: (it.getAttribute('properties') ?? '').split(/\s+/) })
    mediaTypes.set(path, type)
  }
  const spine = all(opf, 'spine')[0]
  const sections: Section[] = []
  for (const ref of spine ? all(spine, 'itemref') : []) {
    const it = items.get(ref.getAttribute('idref') ?? '')
    if (!it || !zip.has(it.path) || !/x?html|svg|xml/.test(it.type || 'xhtml')) continue
    sections.push({ path: it.path, linear: ref.getAttribute('linear') !== 'no' })
  }
  if (!sections.length) throw new BookError('empty')

  const metaEl = all(opf, 'metadata')[0] ?? opf.documentElement
  const metas = all(metaEl, 'meta')
  const coverId = metas.find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content') ?? ''
  const isImage = (it?: { path: string; type: string }): boolean => !!it && it.type.startsWith('image/') && zip.has(it.path)
  const cover = [...items.values()].find((it) => it.props.includes('cover-image') && isImage(it))
    ?? (isImage(items.get(coverId)) ? items.get(coverId) : undefined)
    ?? [...items.entries()].find(([id, it]) => isImage(it) && /cover/i.test(id + it.path))?.[1]
  const meta: BookMeta = {
    title: squash(all(metaEl, 'title')[0]?.textContent),
    author: all(metaEl, 'creator').map((c) => squash(c.textContent)).filter(Boolean).slice(0, 3).join('、'),
    language: squash(all(metaEl, 'language')[0]?.textContent),
    id: squash(all(metaEl, 'identifier')[0]?.textContent),
  }

  const index = new Map(sections.map((s, i) => [s.path, i]))
  let toc: TocItem[] = []
  const navItem = [...items.values()].find((it) => it.props.includes('nav'))
  const ncxItem = items.get(spine?.getAttribute('toc') ?? '') ?? [...items.values()].find((it) => it.type === 'application/x-dtbncx+xml')
  // 目录坏了不该让整本书打不开：退到另一份目录，再退到按章节编号。
  try { if (navItem) toc = readNav(zip, navItem.path, index) } catch { toc = [] }
  try { if (!toc.length && ncxItem) toc = readNcx(zip, ncxItem.path, index) } catch { toc = [] }
  return { kind: 'epub', meta, sections, toc, cover: cover?.path ?? null, mediaTypes, rtl: spine?.getAttribute('page-progression-direction') === 'rtl', zip }
}

function push(out: TocItem[], base: string, href: string | null, title: string, level: number, index: Map<string, number>): void {
  if (!href || !title) return
  const path = resolvePath(base, href)
  const section = path == null ? undefined : index.get(path)
  if (section != null) out.push({ title: title.length > 60 ? title.slice(0, 59) + '…' : title, section, fragment: fragmentOf(href), level })
}

function readNav(zip: Zip, path: string, index: Map<string, number>): TocItem[] {
  const src = zip.read(path)
  if (!src) return []
  const doc = xml(text(src))
  const navs = all(doc, 'nav')
  const nav = navs.find((n) => (n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? n.getAttribute('epub:type') ?? '').split(/\s+/).includes('toc')) ?? navs[0]
  const out: TocItem[] = []
  const walk = (ol: Element, level: number): void => {
    for (const li of [...ol.children].filter((c) => c.localName === 'li')) {
      const a = [...li.children].find((c) => c.localName === 'a' || c.localName === 'span')
      if (a) push(out, path, a.getAttribute('href'), squash(a.textContent), level, index)
      for (const sub of [...li.children].filter((c) => c.localName === 'ol')) walk(sub, level + 1)
    }
  }
  const top = nav && [...nav.children].find((c) => c.localName === 'ol')
  if (top) walk(top, 0)
  return out
}

function readNcx(zip: Zip, path: string, index: Map<string, number>): TocItem[] {
  const src = zip.read(path)
  if (!src) return []
  const map = all(xml(text(src)), 'navMap')[0]
  const out: TocItem[] = []
  const walk = (el: Element, level: number): void => {
    for (const p of [...el.children].filter((c) => c.localName === 'navPoint')) {
      const label = [...p.children].find((c) => c.localName === 'navLabel'), content = [...p.children].find((c) => c.localName === 'content')
      push(out, path, content?.getAttribute('src') ?? null, squash(label?.textContent), level, index)
      walk(p, level + 1)
    }
  }
  if (map) walk(map, 0)
  return out
}
