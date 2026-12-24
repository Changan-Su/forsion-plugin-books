// 打开着的一本书：EPUB 和 TXT 在这里变成同一种东西，阅读器不用分两套。
import { plainText } from './anchor'
import { buildChapter, type AssetUrl, type Chapter } from './content'
import { BookError, openEpub, type TocItem } from './epub'
import { openTxt, txtBody } from './txt'

export const TXT_SUFFIX = '.book.txt'
export const kindOf = (path: string): 'epub' | 'txt' | 'pdf' | null => /\.epub$/i.test(path) ? 'epub' : path.toLowerCase().endsWith(TXT_SUFFIX) ? 'txt' : /\.pdf$/i.test(path) ? 'pdf' : null
export const baseTitle = (path: string): string => (path.split('/').pop() ?? path).replace(/\.book\.txt$/i, '').replace(/\.(epub|pdf|txt)$/i, '')

export interface OpenBook {
  kind: 'epub' | 'txt'
  title: string; author: string; lang: string
  count: number
  toc: TocItem[]
  key(section: number): string
  /** 记录里的章节键 → 现在是第几章；书换过版本、认不出来时回 -1。 */
  find(key: string): number
  chapter(section: number, asset: AssetUrl): Chapter
  /** 一章的纯文字，和阅读框里数出来的一模一样（同一个解析器、同一份清洗）。 */
  text(section: number): string
  asset(path: string): { bytes: Uint8Array; type: string } | null
  cover(): { bytes: Uint8Array; type: string } | null
}

const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' }
const textOf = (html: string): string => plainText(new DOMParser().parseFromString(html, 'text/html').body)

export function openBook(path: string, bytes: Uint8Array, untitled: (n: number) => string): OpenBook {
  const texts = new Map<number, string>()
  const cached = (i: number, make: () => string): string => { let s = texts.get(i); if (s == null) texts.set(i, s = make()); return s }
  if (kindOf(path) === 'epub') {
    const b = openEpub(bytes)
    const at = new Map(b.sections.map((s, i) => [s.path, i]))
    const asset = (p: string): { bytes: Uint8Array; type: string } | null => {
      const raw = b.zip.read(p)
      const type = b.mediaTypes.get(p) || TYPES[p.split('.').pop()?.toLowerCase() ?? ''] || ''
      return raw && type.startsWith('image/') ? { bytes: raw, type } : null
    }
    return {
      kind: 'epub', title: b.meta.title || baseTitle(path), author: b.meta.author, lang: b.meta.language, count: b.sections.length, toc: b.toc,
      key: (i) => b.sections[i]?.path ?? '', find: (k) => at.get(k) ?? -1,
      chapter: (i, a) => buildChapter(b, i, a), text: (i) => cached(i, () => textOf(buildChapter(b, i, () => null).body)),
      asset, cover: () => b.cover ? asset(b.cover) : null,
      // 字体不走 asset：要字节，不要地址。
      ...{ font: (p: string) => b.zip.read(p) },
    }
  }
  const b = openTxt(bytes, untitled)
  if (!b) throw new BookError(bytes.length ? 'damaged' : 'empty')
  const lang = /[\u4e00-\u9fff]/.test(b.text.slice(0, 4000)) ? 'zh' : 'en'
  return {
    kind: 'txt', title: baseTitle(path), author: '', lang, count: b.chapters.length,
    toc: b.chapters.length > 1 ? b.chapters.flatMap((c, i) => c.title ? [{ title: c.title, section: i, fragment: '', level: 0 }] : []) : [],
    // TXT 的章节键 = 这一章从全文第几个字开始。以后认章节的规则变了，按位置仍找得到落在哪一章。
    key: (i) => '@' + (b.chapters[i]?.start ?? 0),
    find: (k) => { const n = Number(k.slice(1)); return k[0] === '@' && n >= 0 ? b.chapters.findIndex((c) => n >= c.start && n < c.end) : -1 },
    chapter: (i) => ({ css: '', body: txtBody(b, i), lang, fonts: [] }), text: (i) => cached(i, () => textOf(txtBody(b, i))),
    asset: () => null, cover: () => null,
  }
}
export const fontBytes = (b: OpenBook, path: string): Uint8Array | null => (b as OpenBook & { font?(p: string): Uint8Array | null }).font?.(path) ?? null

/** 从目录看，这个位置属于哪一条。fragAt 给出同一章里锚点的字数位置（不知道时当 0）。 */
export function tocAt(b: OpenBook, section: number, offset: number, fragAt: (i: number) => number): number {
  let hit = -1
  for (let i = 0; i < b.toc.length; i++) {
    const e = b.toc[i]
    if (e.section < section || (e.section === section && (!e.fragment || fragAt(i) <= offset))) { if (hit < 0 || e.section > b.toc[hit].section || (e.section === b.toc[hit].section)) hit = i }
  }
  return hit
}
