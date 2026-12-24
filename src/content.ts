// 把书里的一章洗成能放进阅读框的 HTML。书是不可信输入，三道各自独立的防线：
//  1. 这里删掉脚本、内嵌页面、表单和一切指向包外的地址；
//  2. 阅读框的 CSP（FRAME_CSP）只认 data: / blob:，漏掉的地址也发不出去；
//  3. 阅读框的 sandbox 不给 allow-scripts。
import { decodeXml, type EpubBook } from './epub'
import { fragmentOf, resolvePath } from './zip'

export const FRAME_CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'; frame-src 'none'"

export interface FontFile { family: string; weight: string; style: string; path: string }
export interface Chapter { css: string; body: string; lang: string; fonts: FontFile[] }
/** 包里的图片 → 能放进 src 的地址。单测传假的，阅读时传做 blob 的那个。 */
export type AssetUrl = (path: string) => string | null

const BLANK = 'data:,'
const DROP = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'link', 'meta', 'base', 'noscript', 'template', 'style', 'title', 'audio', 'video', 'source', 'track', 'input', 'button', 'select', 'textarea', 'dialog', 'portal', 'foreignobject', 'animate', 'set'])
const URL_ATTRS = new Set(['src', 'href', 'xlink:href', 'srcset', 'poster', 'data', 'action', 'formaction', 'background', 'ping', 'longdesc', 'cite', 'manifest', 'usemap', 'srcdoc', 'autofocus', 'accesskey', 'contenteditable', 'draggable', 'target', 'tabindex'])
const VOID = 'area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr'

export function parseMarkup(src: string): Document {
  const clean = src.replace(/^\uFEFF/, '').trimStart()
  const doc = new DOMParser().parseFromString(clean, 'application/xhtml+xml')
  if (!doc.getElementsByTagName('parsererror').length && doc.documentElement.localName === 'html') return doc
  // 不合规的 XHTML 很常见（&nbsp;、没闭合的标签）：退到 HTML 解析。先把 <a id="x"/> 展开，否则后面整章都成了它的内容。
  return new DOMParser().parseFromString(clean.replace(/^<\?xml[^>]*\?>/, '').replace(new RegExp(`<(?!(?:${VOID})\\b)([a-z][\\w:-]*)((?:\\s[^<>]*?)?)/>`, 'gi'), '<$1$2></$1>'), 'text/html')
}

export function cleanCss(css: string, base: string, book: Pick<EpubBook, 'zip'>, asset: AssetUrl, fonts: FontFile[], depth = 0, budget = { imports: 40 }): string {
  let out = css.replace(/^\uFEFF/, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--|-->/g, '')
  out = out.replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?([^;]*);?/gi, (_m, href: string, media: string) => {
    const p = resolvePath(base, href), raw = p && depth < 5 && budget.imports-- > 0 ? book.zip.read(p) : null
    if (!p || !raw) return ''
    const inner = cleanCss(decodeXml(raw), p, book, asset, fonts, depth + 1, budget)
    return media.trim() ? `@media ${media.trim()}{${inner}}` : inner
  })
  out = out.replace(/@font-face\s*\{([^}]*)\}/gi, (_m, decl: string) => {
    const get = (k: string): string => new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*([^;]+)`, 'i').exec(decl)?.[1].trim() ?? ''
    const family = get('font-family').replace(/^["']|["']$/g, '')
    for (const m of get('src').matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi)) {
      const p = resolvePath(base, m[1])
      if (family && p && book.zip.has(p)) { fonts.push({ family, weight: get('font-weight') || 'normal', style: get('font-style') || 'normal', path: p }); break }
    }
    return ''
  })
  out = out.replace(/@(?:charset|namespace)[^;]*;?/gi, '')
  out = out.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, (_m, a?: string, b?: string, c?: string) => {
    const p = resolvePath(base, a ?? b ?? c ?? '')
    const u = p && book.zip.has(p) ? asset(p) : null
    return `url("${u ?? BLANK}")`
  })
  // image-set() 里可以直接写带引号的地址，不经过 url()。
  out = out.replace(/(?:-webkit-)?image-set\([^)]*\)/gi, 'none')
  // 写死的字号换成跟着「字号」走的 rem，不然调字号对这些段落没用。
  out = out.replace(/(font-size\s*:\s*)([\d.]+)(px|pt)\b/gi, (_m, k: string, n: string, u: string) => `${k}${+(Number(n) / (u.toLowerCase() === 'pt' ? 12 : 16)).toFixed(3)}rem`)
  return out.replace(/<\//g, '<\\/')
}

export function buildChapter(book: EpubBook, section: number, asset: AssetUrl): Chapter {
  const { path } = book.sections[section]
  const raw = book.zip.read(path)
  if (!raw) return { css: '', body: '', lang: book.meta.language, fonts: [] }
  const type = book.mediaTypes.get(path) ?? ''
  const src = decodeXml(raw)
  const doc = parseMarkup(type.includes('svg') ? `<html xmlns="http://www.w3.org/1999/xhtml"><body>${src.replace(/^[\s\S]*?(?=<svg)/i, '')}</body></html>` : src)
  const fonts: FontFile[] = []
  const css: string[] = []
  for (const el of doc.querySelectorAll('link, style')) {
    if (el.localName === 'style') { css.push(cleanCss(el.textContent ?? '', path, book, asset, fonts)); continue }
    if (!/\bstylesheet\b/i.test(el.getAttribute('rel') ?? '') || /\balternate\b/i.test(el.getAttribute('rel') ?? '')) continue
    const p = resolvePath(path, el.getAttribute('href') ?? ''), b = p ? book.zip.read(p) : null
    if (p && b) css.push(cleanCss(decodeXml(b), p, book, asset, fonts))
  }
  const out = document.implementation.createHTMLDocument('')
  const body = doc.body ?? doc.documentElement
  for (const n of [...body.childNodes]) out.body.appendChild(out.importNode(n, true))
  const index = new Map(book.sections.map((s, i) => [s.path, i]))
  for (const el of [...out.body.querySelectorAll('*')]) scrub(el, path, book, asset, index)
  const cls = body.getAttribute('class'), style = body.getAttribute('style')
  // 书的 CSS 常按 body 的 class 写选择器；阅读框的 body 归排版用，所以把 class 放在一层 div 上。
  const wrap = out.createElement('div')
  wrap.className = 'bk-body' + (cls ? ' ' + cls : '')
  if (style) wrap.setAttribute('style', cleanCss(style, path, book, asset, []))
  if (body.id) wrap.id = body.id
  wrap.append(...out.body.childNodes)
  return { css: css.join('\n'), body: wrap.outerHTML, lang: doc.documentElement.getAttribute('lang') || doc.documentElement.getAttribute('xml:lang') || book.meta.language, fonts }
}

function scrub(el: Element, base: string, book: EpubBook, asset: AssetUrl, index: Map<string, number>): void {
  const tag = el.localName.toLowerCase()
  if (DROP.has(tag)) { el.remove(); return }
  if (tag === 'form') { const d = el.ownerDocument.createElement('div'); d.append(...el.childNodes); el.replaceWith(d); return }
  const href = el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ?? ''
  const src = el.getAttribute('src') ?? ''
  for (const a of [...el.attributes]) {
    const n = a.name.toLowerCase()
    if (n.startsWith('on') || n.startsWith('data-bk') || URL_ATTRS.has(n) || n.endsWith(':href')) el.removeAttributeNode(a)
    else if (n === 'style') el.setAttribute('style', cleanCss(a.value, base, book, asset, []))
    else if (/^(?:fill|stroke|filter|mask|clip-path|marker(?:-\w+)?)$/.test(n) && /url\(\s*["']?(?!#)/i.test(a.value)) el.removeAttributeNode(a)
  }
  if (tag === 'img' || tag === 'image') {
    const p = resolvePath(base, tag === 'img' ? src : href)
    const u = p && book.zip.has(p) ? asset(p) : null
    if (u) el.setAttribute(tag === 'img' ? 'src' : 'href', u)
  } else if (tag === 'use') { if (href.startsWith('#')) el.setAttribute('href', href) }
  else if (tag === 'a' && href) {
    const p = resolvePath(base, href), to = p == null ? undefined : index.get(p)
    if (to != null) el.setAttribute('data-bk-go', `${to}#${fragmentOf(href)}`)
    else if (/^(?:https?|mailto):/i.test(href.trim())) el.setAttribute('data-bk-out', href.trim())
  }
}
