// 阅读框：一章放进一个不能跑脚本、不能联网的内嵌页，用 CSS 多栏分页。
// 宿主的 CSP 不许内嵌页从 blob: 打开，所以用 srcdoc。
import { offsetOf, plainText, rangeOf } from './anchor'
import { fontBytes, type OpenBook } from './book'
import { FRAME_CSP } from './content'
import type { Rect } from './host'

export type FontChoice = 'song' | 'hei' | 'kai' | 'book'
export interface Look { font: FontChoice; size: number; line: number; flow: 'paged' | 'scroll'; bg: 'theme' | 'paper' | 'night' }
export const DEFAULT_LOOK: Look = { font: 'song', size: 18, line: 1.95, flow: 'paged', bg: 'theme' }
export interface Palette { text: string; bg: string; link: string; select: string; marks: Record<string, string>; dark: boolean }
export interface Box { width: number; height: number; gap: number; cols: 1 | 2 }

const ZH = { song: '"Songti SC","Source Han Serif SC","Noto Serif CJK SC",STSong,SimSun,serif', hei: '"PingFang SC","Source Han Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif', kai: '"Kaiti SC",STKaiti,KaiTi,serif' }
const EN = { song: `Charter,"Iowan Old Style",Georgia,${ZH.song}`, hei: `"Helvetica Neue",Arial,${ZH.hei}`, kai: `Palatino,"Book Antiqua",${ZH.kai}` }
export const stackOf = (f: FontChoice, lang: string): string => f === 'book' ? '' : (/^(zh|ja|ko)/i.test(lang) ? ZH : EN)[f]

export function lookCss(look: Look, p: Palette, box: Box, lang: string): string {
  const colW = box.cols === 2 ? Math.floor((box.width - box.gap) / 2) : box.width
  const family = stackOf(look.font, lang)
  const paged = look.flow === 'paged'
  return `
html{color-scheme:${p.dark ? 'dark' : 'light'};font-size:${look.size}px!important;background:transparent!important;margin:0!important;padding:0!important;writing-mode:horizontal-tb!important;-webkit-text-size-adjust:none;${paged ? 'overflow:hidden!important;height:100%!important' : 'overflow:hidden auto!important;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,currentColor 25%,transparent) transparent'}}
body{margin:0!important;padding:0!important;border:0!important;width:auto!important;max-width:none!important;min-width:0!important;font-size:1rem!important;color:${p.text}!important;background:transparent!important;line-height:${look.line}!important;text-align:justify;overflow-wrap:break-word;-webkit-font-smoothing:antialiased;writing-mode:horizontal-tb!important;${paged ? `height:${box.height}px!important;column-width:${colW}px!important;column-count:auto!important;column-gap:${box.gap}px!important;column-fill:auto!important;overflow:visible!important` : 'height:auto!important;padding-bottom:3em!important'}}
.bk-body{margin:0!important;padding:0!important;width:auto!important;max-width:none!important;height:auto!important;position:static!important;float:none!important;columns:auto!important;font-size:1rem;writing-mode:horizontal-tb!important}
${family ? `body,body *:not(pre):not(code):not(kbd):not(samp):not(pre *):not(code *):not(math):not(math *){font-family:${family}!important}` : ''}
body :where(p,li,dd,dt,div,blockquote,td,span,a,em,i,b,strong){line-height:inherit!important}
body *{color:inherit!important;background-color:transparent!important;text-shadow:none!important;max-width:100%}
a,[data-bk-go],[data-bk-out]{color:${p.link}!important;text-decoration:none!important;cursor:pointer}
:where(p,li,blockquote){orphans:2;widows:2}
h1,h2,h3,h4,h5,h6{line-height:1.45!important;break-after:avoid;text-align:inherit}
img,svg,image{max-width:100%!important;max-height:${paged ? box.height + 'px' : '92vh'}!important;object-fit:contain;break-inside:avoid;height:auto}
table{display:block;overflow-x:auto;max-width:100%}pre{white-space:pre-wrap!important;font-size:.86em}
hr{border:0;border-top:1px solid color-mix(in srgb,currentColor 20%,transparent)}
.bk-txt h1{font-size:1.34em;font-weight:600;text-align:center;letter-spacing:.04em;margin:0 0 ${look.line}em}.bk-txt p{margin:0;text-indent:2em}
.bk-txt:lang(en) p{text-indent:0;margin:0 0 .8em}
::selection{background:${p.select}}
${Object.entries(p.marks).map(([k, c]) => `::highlight(bk-${k}){background-color:${c};color:inherit}`).join('\n')}
::highlight(bk-find){background-color:color-mix(in srgb,${p.link} 28%,transparent)}
::highlight(bk-flash){background-color:color-mix(in srgb,${p.link} 38%,transparent)}
`
}

/** 书自己没带样式时的排法：中文首行缩进两格、段间不空行。带了样式的书照它自己的来。 */
const PLAIN = ':lang(zh) p,:lang(ja) p{margin:0;text-indent:2em}:lang(zh) h1,:lang(ja) h1{font-size:1.34em;text-align:center;margin:0 0 1.6em}'

export class Page {
  readonly frame: HTMLIFrameElement
  private urls: string[] = []
  private cur = 0
  /** 现在实际挪开了多少像素。窗口变宽后每页的步长变了、位移还没重设，所以量位置时用它，不用「页码 × 步长」。 */
  private shift = 0
  private seq = 0
  private arrived: () => void = () => {}
  section = -1
  pages = 1
  box: Box = { width: 600, height: 800, gap: 80, cols: 1 }
  look: Look = DEFAULT_LOOK
  text = ''
  private ready = false

  constructor(host: HTMLElement, readonly book: OpenBook, quiet = false) {
    this.frame = document.createElement('iframe')
    // 只给同源（选区和翻页要从外面操作），不给脚本、表单、弹窗、顶层跳转。
    this.frame.setAttribute('sandbox', 'allow-same-origin')
    this.frame.setAttribute('referrerpolicy', 'no-referrer')
    this.frame.className = 'bk-frame'
    if (quiet) { this.frame.setAttribute('aria-hidden', 'true'); this.frame.tabIndex = -1 }
    host.appendChild(this.frame)
  }
  get doc(): Document | null { return this.ready ? this.frame.contentDocument : null }
  get body(): HTMLElement | null { return this.doc?.body ?? null }
  get page(): number { return this.cur }
  private get step(): number { return this.box.width + this.box.gap }

  /** 换到某一章。返回 false = 中途又换了别的章，这一次作废。 */
  async load(section: number, palette: Palette): Promise<boolean> {
    const seq = ++this.seq
    this.frame.style.colorScheme = palette.dark ? 'dark' : 'light' // 框里框外不一致时 Chromium 会给内嵌页垫一层白底
    this.ready = false
    const old = this.urls
    const urls: string[] = (this.urls = [])
    const made = new Map<string, string>()
    const ch = this.book.chapter(section, (p) => {
      let u = made.get(p)
      if (!u) { const a = this.book.asset(p); if (!a) return null; u = URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.type })); made.set(p, u); urls.push(u) }
      return u
    })
    const css = lookCss(this.look, palette, this.box, ch.lang || this.book.lang)
    const lang = (ch.lang || this.book.lang).replace(/[^\w-]/g, '')
    const html = `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><style>${ch.css.trim() || PLAIN}</style><style id="bk-look">${css}</style></head><body>${ch.body}</body></html>`
    this.arrived() // 上一次装载还没完就又换章：让它先收场，不然等它的人永远等不到
    await new Promise<void>((done) => { this.arrived = done; this.frame.onload = () => done(); this.frame.srcdoc = html })
    old.forEach((u) => URL.revokeObjectURL(u))
    if (seq !== this.seq) { urls.forEach((u) => URL.revokeObjectURL(u)); return false }
    const doc = this.frame.contentDocument
    if (!doc?.body) return false
    if (this.look.font === 'book' && ch.fonts.length) {
      const Face = (this.frame.contentWindow as unknown as { FontFace: typeof FontFace }).FontFace
      await Promise.all(ch.fonts.slice(0, 24).map(async (f) => {
        const bytes = fontBytes(this.book, f.path)
        if (!bytes) return
        try { const face = new Face(f.family, bytes as BufferSource, { weight: f.weight, style: f.style }); await face.load(); doc.fonts.add(face) } catch { /* 坏的或混淆过的字体：用系统字体 */ }
      }))
      if (seq !== this.seq) { urls.forEach((u) => URL.revokeObjectURL(u)); return false }
    }
    this.ready = true
    this.section = section
    this.text = plainText(doc.body)
    this.cur = 0; this.shift = 0
    this.measure()
    return true
  }
  /** 换字号、行距、配色：不重新装载，只换样式。之后由调用方按位置跳回去。 */
  restyle(palette: Palette): void {
    const st = this.doc?.getElementById('bk-look')
    if (!st) return
    this.frame.style.colorScheme = palette.dark ? 'dark' : 'light'
    st.textContent = lookCss(this.look, palette, this.box, this.doc!.documentElement.lang || this.book.lang)
    this.measure()
  }
  measure(): void {
    const b = this.body
    if (!b) return
    if (this.look.flow === 'scroll') { this.pages = 1; return }
    this.pages = Math.max(1, Math.round((b.scrollWidth + this.box.gap) / this.step - 0.02))
  }
  private get rtl(): boolean { const b = this.body; return !!b && getComputedStyle(b).direction === 'rtl' }
  goto(page: number): void {
    const b = this.body
    if (!b) return
    this.cur = Math.max(0, Math.min(this.pages - 1, page))
    this.shift = this.look.flow === 'paged' ? this.cur * this.step : 0
    b.style.transform = this.shift ? `translateX(${(this.rtl ? 1 : -1) * this.shift}px)` : ''
    this.pin()
  }
  /** 选字拖到边上时浏览器会自己滚一截，页面就歪了：翻页模式下始终拉回原位。 */
  pin(): void { const e = this.doc?.documentElement; if (e && this.look.flow === 'paged' && (e.scrollLeft || e.scrollTop)) { e.scrollLeft = 0; e.scrollTop = 0 } }

  private rectAt(offset: number): DOMRect | null {
    const b = this.body
    if (!b) return null
    for (let o = offset; o < Math.min(this.text.length, offset + 400); o++) {
      if (/\s/.test(this.text[o])) continue
      const r = rangeOf(b, o, o + 1)?.getClientRects()[0]
      if (r && (r.width || r.height)) return r
    }
    return null
  }
  pageOfRect(r: DOMRect | Rect): number {
    const x = this.rtl ? this.box.width - r.right : r.left
    return Math.max(0, Math.min(this.pages - 1, Math.floor((x + this.shift + 1) / this.step)))
  }
  pageOf(offset: number): number { const r = this.rectAt(offset); return r ? this.pageOfRect(r) : offset > 0 ? this.pages - 1 : 0 }
  pageOfId(id: string): number { const el = id ? this.doc?.getElementById(id) : null; return el ? this.pageOfRect(el.getBoundingClientRect()) : 0 }
  offsetOfId(id: string): number { const el = id ? this.doc?.getElementById(id) : null; return el && this.body ? offsetOf(this.body, el, 0) : 0 }

  /** 这一页（滚动时：视口顶端）第一个字是正文里第几个字。 */
  topOffset(): number {
    const scroll = this.look.flow === 'scroll'
    if (!scroll && !this.cur) return 0
    const before = (o: number): boolean => { const r = this.rectAt(o); return !!r && (scroll ? r.bottom < 4 : this.pageOfRect(r) < this.cur) }
    let lo = 0, hi = this.text.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (before(mid)) lo = mid + 1; else hi = mid }
    return Math.min(lo, Math.max(0, this.text.length - 1))
  }
  show(offset: number): void {
    if (this.look.flow === 'paged') { this.goto(this.pageOf(offset)); return }
    const e = this.doc?.documentElement, r = this.rectAt(offset)
    if (e) e.scrollTop = offset <= 0 || !r ? 0 : e.scrollTop + r.top - 12
  }

  /** 选区或命中点 → 正文里的字数。 */
  range(r: Range): { start: number; end: number } | null {
    const b = this.body
    if (!b || !b.contains(r.startContainer)) return null
    return { start: offsetOf(b, r.startContainer, r.startOffset), end: offsetOf(b, r.endContainer, r.endOffset) }
  }
  offsetAtPoint(x: number, y: number): number | null {
    const d = this.doc as (Document & { caretRangeFromPoint?(x: number, y: number): Range | null }) | null
    const r = d?.caretRangeFromPoint?.(x, y)
    return r && this.body?.contains(r.startContainer) ? offsetOf(this.body, r.startContainer, r.startOffset) : null
  }
  /** 阅读框里的矩形 → 宿主窗口的坐标。界面缩放加在框外面，框里量到的是没缩放的值。 */
  toHost(r: Rect): Rect {
    const f = this.frame.getBoundingClientRect(), k = this.frame.clientWidth ? f.width / this.frame.clientWidth : 1
    return { left: f.left + r.left * k, right: f.left + r.right * k, top: f.top + r.top * k, bottom: f.top + r.bottom * k }
  }
  /** 一段字在屏上的外接矩形（宿主坐标）；不在这一页就回 null。 */
  rectOf(start: number, end: number): Rect | null {
    const b = this.body, r = b && rangeOf(b, start, end)
    if (!r) return null
    const seen = [...r.getClientRects()].filter((q) => q.right > 0 && q.left < this.frame.clientWidth && q.bottom > 0 && q.top < this.frame.clientHeight && q.width)
    if (!seen.length) return null
    return this.toHost({ left: Math.min(...seen.map((q) => q.left)), right: Math.max(...seen.map((q) => q.right)), top: Math.min(...seen.map((q) => q.top)), bottom: Math.max(...seen.map((q) => q.bottom)) })
  }
  /** 上色用 CSS Highlight，不往书的 DOM 里插标签：插了字数就变，别的位置全得重算。 */
  paint(name: string, ranges: { start: number; end: number }[]): void {
    const w = this.frame.contentWindow as unknown as { Highlight?: new (...r: Range[]) => unknown; CSS: { highlights?: Map<string, unknown> } } | null
    const b = this.body
    if (!w?.Highlight || !w.CSS.highlights || !b) return
    const rs = ranges.map((x) => rangeOf(b, x.start, x.end)).filter((x): x is Range => !!x)
    if (rs.length) w.CSS.highlights.set('bk-' + name, new w.Highlight(...rs))
    else w.CSS.highlights.delete('bk-' + name)
  }
  dispose(): void { this.seq++; this.arrived(); this.ready = false; this.urls.forEach((u) => URL.revokeObjectURL(u)); this.urls = []; this.frame.remove() }
}
