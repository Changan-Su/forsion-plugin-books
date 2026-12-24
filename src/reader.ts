// 一本打开着的书：翻页、位置、划线、想法、专注。左右栏经 session 看它。
import { locate, quoteAt, tidy } from './anchor'
import { kindOf, tocAt, type OpenBook } from './book'
import { button, h, icon, menu } from './dom'
import { BookError } from './epub'
import type { Rect, SelBar } from './host'
import { t, type Key } from './i18n'
import { changed, loadBook, positions, setStatus, usable } from './library'
import { COLORS, getLook, onLook, paletteOf, setLook } from './look'
import { createNote, writeEntry } from './note'
import { Page, type FontChoice, type Look, type Palette } from './page'
import { fromShelf, session } from './session'
import { loadState, newId, newState, StoreError, updateState, type BookState, type Color, type Mark } from './store'

const COLOR_KEYS: Color[] = ['yellow', 'red', 'green', 'blue']
const idle = (): Promise<void> => new Promise((done) => setTimeout(done, 12))
const noteName = (s: string): string => s.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80) || 'book'

/** 同一本书的笔记一条一条写，开了两个标签页也排在一起：不然两边都以为还没有笔记，各建一篇。 */
const lines = new Map<string, Promise<void>>()
function inLine(path: string, run: () => Promise<void>): Promise<void> {
  const p = (lines.get(path) ?? Promise.resolve()).catch(() => {}).then(run)
  lines.set(path, p)
  return p
}

export class Reader {
  book: OpenBook | null = null
  state: BookState = newState()
  recordError = ''
  chapterIndex = -1
  /** 每章几页、每章几个字：后台一章章量出来，量完才显示全书页码，不拿估的数当真的。 */
  counts: number[] = []
  tocPages: number[] = []
  private lens: number[] = []
  private counted = ''
  private counting = 0
  private page: Page | null = null
  private quiet: Page | null = null
  private bar: SelBar | null = null
  private palette!: Palette
  private anchor = 0
  private back: { section: number; offset: number }[] = []
  private flipped = false
  /** 打开时的智库。换了库以后同一个路径是别的文件，记录、位置、笔记都不再写。 */
  private readonly vault = ctx.app.vaultRoot()
  /** 章节键认不出来、或原处找不到原文的划线，实际落在第几节。 */
  private readonly homes = new Map<string, number>()
  private focused = false
  private dead = false
  private offs: (() => void)[] = []
  private saveTimer = 0
  private wheel = { sum: 0, at: 0 }
  private readonly stage = h('div', { class: 'bk-stage' })
  private readonly foot = h('div', { class: 'bk-foot' })
  private readonly tools = h('div', { class: 'bk-rbar' })
  private readonly notice = h('div', { class: 'bk-notice', hidden: true })
  private readonly root = h('div', { class: 'bk bk-read', tabindex: '-1' })

  constructor(private readonly el: HTMLElement, readonly path: string) {
    this.root.append(this.tools, this.notice, this.stage, this.foot)
    el.replaceChildren(this.root)
    this.root.addEventListener('keydown', (e) => this.key(e))
    this.root.addEventListener('pointerdown', () => session.set(this), true)
    this.stage.addEventListener('click', (e) => { if (e.target === this.stage) { const r = this.stage.getBoundingClientRect(); this.flip(e.clientX < r.left + r.width / 2 ? -1 : 1); this.root.focus({ preventScroll: true }) } })
    this.stage.addEventListener('wheel', (e) => this.onWheel(e), { passive: true })
    const ro = new ResizeObserver(() => this.relayout())
    ro.observe(this.stage)
    const theme = new MutationObserver(() => this.recolor())
    for (const n of [document.documentElement, document.body]) theme.observe(n, { attributes: true, attributeFilter: ['class', 'style', 'data-mode', 'data-skin', 'data-theme'] })
    this.offs.push(() => ro.disconnect(), () => theme.disconnect(), onLook(() => this.relook()), ctx.subscribeLocale?.(() => { this.drawTools(); this.drawFoot(); this.setTools() }) ?? (() => {}))
    void this.open()
  }

  // ── 打开 ───────────────────────────────────────────────────────────────
  private async open(): Promise<void> {
    this.stage.replaceChildren(h('div', { class: 'bk-wait' }, t('loading')))
    try {
      const book = await loadBook(this.path)
      if (this.dead) return
      this.book = book
      await this.readRecord()
      await positions.load()
      if (this.dead) return
      this.palette = paletteOf(this.root)
      this.stage.replaceChildren()
      this.page = new Page(this.stage, book)
      this.quiet = new Page(this.stage, book, true)
      this.quiet.frame.classList.add('bk-quiet')
      this.bar = ctx.ui.mountSelectionBar(this.root, { view: 'reader', watch: false, tools: [], source: () => ({ title: this.title, path: this.path, page: this.pageNumber() || undefined }) })
      this.setTools(); this.drawTools(); this.skin()
      this.fit()
      const pos = positions.get(this.path), section = pos ? book.find(pos.sec) : -1
      await this.go(section >= 0 ? section : 0, section >= 0 ? pos!.off : 0)
      session.set(this)
      const g = session.goal(this.path), m = g && 'mark' in g ? this.state.marks.find((x) => x.id === g.mark) : null
      if (m) this.gotoMark(m); else if (g && 'section' in g) await this.go(g.section, g.to)
      if (fromShelf.delete(this.path)) { ctx.openView('toc', { location: 'left' }); ctx.openView('marks', { location: 'right' }) }
      this.root.focus({ preventScroll: true })
      this.savePos()
      void this.countPages().then(() => this.rehome())
      void this.catchUp()
    } catch (e) {
      if (this.dead) return
      console.warn('[books] open failed', e)
      const code = e instanceof BookError ? e.code : 'damaged', name = this.path.split('/').pop() ?? ''
      const box = h('div', { class: 'bk-wait' })
      this.stage.replaceChildren(box)
      ctx.ui.mountEmptyState(box, { icon: 'warning', title: e instanceof BookError && e.message === 'missing' ? t('missing') : t(({ encrypted: 'errEncrypted', empty: 'errEmpty' } as Record<string, Key>)[code] ?? 'errDamaged', { t: name }), action: { label: t('retry'), icon: 'refresh', run: () => void this.open() } })
    }
  }
  get title(): string { return this.book?.title ?? '' }
  private async readRecord(): Promise<void> {
    this.recordError = ''
    try { this.state = (usable() ? await loadState(ctx.app, this.path) : null) ?? newState() } catch (e) { this.recordError = e instanceof StoreError ? e.code : 'unreadable' }
    this.notice.hidden = !this.recordError
    if (this.recordError) this.notice.replaceChildren(icon('warning', 14), h('span', {}, t(this.recordError === 'newer' ? 'recNewer' : 'recBad')), button('btn ghost sm', t('retry'), () => void this.readRecord().then(() => { this.setTools(); this.paint(); session.ping() }), t('retry')))
  }
  private get here(): boolean { return ctx.app.vaultRoot() === this.vault }
  private get canMark(): boolean { return this.here && usable() && !this.recordError }

  // ── 版面 ───────────────────────────────────────────────────────────────
  private fit(): boolean {
    const p = this.page
    if (!p) return false
    const look = getLook()
    // clientWidth / clientHeight 是没乘界面缩放的值；getBoundingClientRect 在 110% 下会量大一成，页底就裁掉半行。
    const W = this.stage.clientWidth, H = this.stage.clientHeight
    if (W < 80 || H < 80) return false
    const side = W < 560 ? 28 : 60, room = W - side * 2
    const one = Math.min(room, Math.round(look.size * 34)), gap = 84
    const two = this.focused && look.flow === 'paged' && room >= look.size * 25 * 2 + gap
    const width = two ? Math.min(room, Math.round(look.size * 34) * 2 + gap) : one
    const height = look.flow === 'paged' ? H - 14 : H
    const box = { width, height, gap: two ? gap : 96, cols: two ? 2 as const : 1 as const }
    const same = JSON.stringify([box, look]) === JSON.stringify([p.box, p.look])
    for (const x of [p, this.quiet!]) { x.box = box; x.look = look; x.frame.style.width = width + 'px'; x.frame.style.height = height + 'px' }
    return !same
  }
  private relayout(): void {
    if (!this.page?.body || !this.fit()) return
    this.page.restyle(this.palette)
    this.page.show(this.anchor) // 按字数回到原处，不按页码
    this.after(false)
    void this.countPages()
  }
  private relook(): void { this.palette = paletteOf(this.root); this.skin(); if (getLook().font === 'book' && this.page?.look.font !== 'book') { this.fit(); void this.go(this.page!.section, this.anchor, false).then(() => this.countPages()); return } this.relayout(); this.page?.restyle(this.palette); this.paint() }
  private recolor(): void { if (!this.page?.body) return; const p = paletteOf(this.root); if (JSON.stringify(p) === JSON.stringify(this.palette)) return; this.palette = p; this.skin(); this.page.restyle(p) }
  private skin(): void {
    const { bg, text } = this.palette, on = getLook().bg !== 'theme'
    this.root.classList.toggle('bk-own', on)
    if (on) { this.root.style.setProperty('--bk-bg', bg); this.root.style.setProperty('--bk-ink', text) } else { this.root.style.removeProperty('--bk-bg'); this.root.style.removeProperty('--bk-ink') }
  }

  // ── 走动 ───────────────────────────────────────────────────────────────
  /** 到某一章的某个字；'end' = 最后一页；string = 锚点。 */
  async go(section: number, to: number | 'end' | { id: string } = 0, keep = true): Promise<void> {
    const p = this.page, b = this.book
    if (!p || !b || section < 0 || section >= b.count) return
    this.bar?.hide()
    if (p.section !== section || !p.doc || !keep) {
      if (!await p.load(section, this.palette)) return
      if (this.dead) return
      this.wire(p.doc!)
      this.lens[section] = p.text.length
    }
    if (to === 'end') { p.goto(p.pages - 1); if (p.look.flow === 'scroll') p.doc!.documentElement.scrollTop = 1e9 }
    else if (typeof to === 'object') { const off = p.offsetOfId(to.id); p.show(off); if (p.look.flow === 'paged' && to.id) p.goto(p.pageOfId(to.id)) }
    else p.show(to)
    this.anchor = typeof to === 'number' ? to : p.topOffset()
    this.after(true)
  }
  async jump(section: number, to: number | { id: string } = 0): Promise<void> {
    if (this.page) { this.back.push({ section: this.page.section, offset: this.anchor }); if (this.back.length > 20) this.back.shift() }
    await this.go(section, to)
  }
  /** 书的标签页不在前面（用户停在书架上点了左右栏）：先切过来，等它有了大小再翻，不然量不出页。 */
  private async front(): Promise<void> {
    if (this.stage.clientWidth) return
    ctx.app.openFile(this.path)
    for (let i = 0; i < 40 && !this.dead && !this.stage.clientWidth; i++) await new Promise((done) => setTimeout(done, 25))
  }
  /** 点目录：换个地方接着读，不算中途跳走，所以不出「回到原处」。焦点回到书上，接着按方向键就能翻。 */
  async visit(section: number, to: number | { id: string } = 0): Promise<void> { await this.front(); this.back = []; await this.go(section, to); this.root.focus({ preventScroll: true }) }
  flip(d: 1 | -1): void {
    const p = this.page, b = this.book
    if (!p?.doc || !b) return
    if (p.look.flow === 'scroll') {
      const e = p.doc.documentElement, by = d * (e.clientHeight - getLook().size * 3), end = d > 0 ? e.scrollTop + e.clientHeight >= e.scrollHeight - 2 : e.scrollTop <= 1
      if (!end) { e.scrollBy({ top: by, behavior: ctx.app.motion?.().reduce ? 'auto' : 'smooth' }); this.turned(); return }
    } else if (p.page + d >= 0 && p.page + d < p.pages) { p.goto(p.page + d); this.anchor = p.topOffset(); this.after(true); this.turned(); return }
    const next = p.section + d
    if (next >= 0 && next < b.count) { this.turned(); void this.go(next, d > 0 ? 0 : 'end') }
  }
  /** 翻过第一页：想读 → 在读。用户手动定过状态的不动。 */
  private turned(): void {
    if (this.flipped) return
    this.flipped = true
    if (this.canMark && this.state.status === 'want' && !this.state.by) void updateState(ctx.app, this.path, (s) => s.status === 'want' && !s.by ? void (s.status = 'reading') : false).then((s) => { this.state = s; this.drawFoot(); session.ping(); changed() }).catch((e) => console.warn('[books] status', e))
  }
  private after(save: boolean): void {
    const p = this.page!, b = this.book!
    this.chapterIndex = tocAt(b, p.section, this.anchor + (p.look.flow === 'paged' ? 1 : 0), (i) => { const f = b.toc[i].fragment; return p.look.flow === 'paged' ? (p.pageOfId(f) <= p.page ? -1 : Infinity) : p.offsetOfId(f) })
    this.paint(); this.drawFoot(); session.ping()
    if (save) this.savePos()
  }
  get section(): number { return this.page?.section ?? 0 }
  chapterTitle(section = this.section, offset = this.anchor): string {
    const b = this.book!
    const i = tocAt(b, section, offset, (k) => section === this.page?.section ? this.page.offsetOfId(b.toc[k].fragment) : 0)
    return i < 0 ? '' : tidy(b.toc[i].title)
  }
  get percent(): number {
    const p = this.page, b = this.book
    if (!p || !b) return 0
    const last = p.section === b.count - 1 && (p.look.flow === 'paged' ? p.page === p.pages - 1 : !!p.doc && p.doc.documentElement.scrollTop + p.doc.documentElement.clientHeight >= p.doc.documentElement.scrollHeight - 4)
    if (last) return 100
    const known = this.lens.length === b.count && this.lens.every((n) => n >= 0)
    const len = p.text.length || 1
    const x = known ? (this.lens.slice(0, p.section).reduce((a, n) => a + n, 0) + this.anchor) / Math.max(1, this.lens.reduce((a, n) => a + n, 0)) : (p.section + this.anchor / len) / b.count
    return Math.max(0, Math.min(99, Math.floor(x * 100)))
  }
  private savePos(): void {
    clearTimeout(this.saveTimer)
    const b = this.book, p = this.page
    if (!b || !p?.doc || !this.here) return
    positions.set(this.path, { sec: b.key(p.section), off: this.anchor, pct: this.percent, at: Date.now(), chapter: this.chapterTitle() })
    this.saveTimer = window.setTimeout(changed, 900)
  }

  // ── 页码 ───────────────────────────────────────────────────────────────
  pageNumber(): number { return this.full ? this.counts.slice(0, this.page!.section).reduce((a, n) => a + n, 0) + this.page!.page + 1 : 0 }
  get full(): boolean { return !!this.book && !!this.page && this.page.look.flow === 'paged' && this.counted === this.layoutKey() }
  private layoutKey(): string { return JSON.stringify([this.page?.box, this.page?.look.font, this.page?.look.size, this.page?.look.line, this.page?.look.flow]) }
  private async countPages(): Promise<void> {
    const run = ++this.counting, b = this.book!, key = this.layoutKey(), paged = getLook().flow === 'paged'
    if (this.counted === key) return
    await new Promise((done) => setTimeout(done, 350))
    const pages: number[] = [], toc: number[] = []
    let sum = 0
    for (let i = 0; i < b.count; i++) {
      if (run !== this.counting || this.dead) return
      if (paged) {
        if (!await this.quiet!.load(i, this.palette) || run !== this.counting) return
        this.lens[i] = this.quiet!.text.length
        pages[i] = this.quiet!.pages
        b.toc.forEach((e, k) => { if (e.section === i) toc[k] = sum + this.quiet!.pageOfId(e.fragment) + 1 })
        sum += pages[i]
      } else if (this.lens[i] == null) this.lens[i] = b.text(i).length
      await idle()
    }
    this.counts = pages; this.tocPages = paged ? toc : []; this.counted = key
    this.drawFoot(); this.drawTools(); session.ping(); this.savePos()
  }

  // ── 输入 ───────────────────────────────────────────────────────────────
  private wire(d: Document): void {
    d.addEventListener('keydown', (e) => this.key(e))
    d.addEventListener('pointerdown', () => { this.bar?.hide(); session.set(this) })
    d.addEventListener('mouseup', () => setTimeout(() => this.selected(), 0))
    d.addEventListener('selectionchange', () => { const s = d.getSelection(); if (!s || s.isCollapsed) this.bar?.hide() })
    d.addEventListener('click', (e) => this.click(e))
    d.addEventListener('dragstart', (e) => e.preventDefault())
    d.addEventListener('wheel', (e) => this.onWheel(e), { passive: true })
    d.addEventListener('scroll', () => {
      if (getLook().flow === 'paged') { this.page!.pin(); return }
      this.anchor = this.page!.topOffset(); this.after(true); if (d.documentElement.scrollTop > 40) this.turned()
    }, { passive: true })
    if (getLook().flow === 'scroll') {
      const b = this.book!, i = this.page!.section, nav = d.createElement('div')
      // 按钮放在 .bk-body 外面、用 ::after 画字：不进正文字数
      nav.setAttribute('data-bk-next', i + 1 < b.count ? t('next') : '')
      if (i + 1 < b.count) { const st = d.createElement('style'); st.textContent = '[data-bk-next]::after{content:attr(data-bk-next)}[data-bk-next]{text-align:center;padding:2.4em 0 0;cursor:pointer;opacity:.6;font-size:.8em}'; d.head.append(st); d.body.append(nav) }
    }
  }
  private key(e: KeyboardEvent): void {
    if (e.defaultPrevented) return
    if (e.metaKey || e.ctrlKey || e.altKey) {
      // 焦点在阅读框里时，宿主听不到自己的快捷键（⌘K、⌘W…）：原样递出去。复制、全选留给框里。
      if (e.view !== window && !/^[acx]$/i.test(e.key)) { if ((e.metaKey || e.ctrlKey) && /^f$/i.test(e.key)) { e.preventDefault(); this.openSearch(); return } const x = new KeyboardEvent('keydown', { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }); if (!window.document.body.dispatchEvent(x)) e.preventDefault() }
      else if ((e.metaKey || e.ctrlKey) && /^f$/i.test(e.key)) { e.preventDefault(); this.openSearch() }
      return
    }
    const target = e.target as HTMLElement
    if (target?.closest?.('input,textarea,[contenteditable="true"]')) return
    if (target?.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return
    const d = ({ ArrowRight: 1, ArrowLeft: -1, PageDown: 1, PageUp: -1, ' ': e.shiftKey ? -1 : 1 } as Record<string, 1 | -1>)[e.key]
    if (d) { e.preventDefault(); this.flip(d) }
    else if (e.key === 'Escape' && this.focused) { e.preventDefault(); this.focus(false) }
  }
  private onWheel(e: WheelEvent): void {
    const scroll = getLook().flow === 'scroll', now = Date.now(), w = this.wheel
    if (scroll) {
      const d = this.page?.doc?.documentElement
      if (!d || (e.deltaY > 0 ? d.scrollTop + d.clientHeight < d.scrollHeight - 2 : d.scrollTop > 1)) { w.sum = 0; w.at = now; return }
    }
    if (now - w.at > 260) w.sum = 0
    else if (w.sum === Infinity) { w.at = now; return } // 触控板的惯性：翻过一页后，等手停下再认下一次
    w.at = now
    w.sum += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX
    if (Math.abs(w.sum) > (scroll ? 240 : 40)) { const d = w.sum > 0 ? 1 : -1; w.sum = Infinity; if (scroll) { const n = this.page!.section + d; if (n >= 0 && n < this.book!.count) void this.go(n, d > 0 ? 0 : 'end') } else this.flip(d) }
  }
  private click(e: MouseEvent): void {
    const p = this.page!, el = e.target as Element
    this.root.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    const link = el.closest?.('[data-bk-go],[data-bk-out]')
    if (link) {
      e.preventDefault()
      const go = link.getAttribute('data-bk-go'), out = link.getAttribute('data-bk-out')
      if (go) { const i = go.indexOf('#'); void this.jump(Number(go.slice(0, i)), go.slice(i + 1) ? { id: go.slice(i + 1) } : 0) }
      else if (out) void ctx.ui.confirm({ title: t('outTitle'), body: out, ok: t('open') }).then((ok) => { if (ok) window.open(out, '_blank', 'noopener') })
      return
    }
    if (el.closest?.('[data-bk-next]')) { void this.go(p.section + 1); return }
    if (!p.doc!.getSelection()?.isCollapsed) return
    const at = p.offsetAtPoint(e.clientX, e.clientY)
    const mark = at == null ? null : this.placed().find((m) => at >= m.start && at <= m.end && this.inside(m, e.clientX, e.clientY))
    if (mark) { const q = p.toHost({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }); this.markMenu(mark.mark, q.left, q.bottom); return }
    if (getLook().flow === 'paged') { const w = p.frame.clientWidth; if (e.clientX < w * 0.25) this.flip(-1); else if (e.clientX > w * 0.75) this.flip(1) }
  }
  private inside(m: { start: number; end: number }, x: number, y: number): boolean {
    const q = this.page!.toHost({ left: x, right: x, top: y, bottom: y }), r = this.page!.rectOf(m.start, m.end)
    return !!r && q.left >= r.left - 2 && q.left <= r.right + 2 && q.top >= r.top - 2 && q.top <= r.bottom + 2
  }

  // ── 划线 ───────────────────────────────────────────────────────────────
  private selection(): { start: number; end: number } | null {
    const s = this.page?.doc?.getSelection()
    if (!s || s.isCollapsed || !s.rangeCount) return null
    const r = this.page!.range(s.getRangeAt(0))
    if (!r) return null
    const raw = this.page!.text.slice(r.start, r.end)
    const start = r.start + (raw.length - raw.trimStart().length), end = r.end - (raw.length - raw.trimEnd().length)
    return end > start ? { start, end } : null
  }
  private selected(): void {
    const r = this.selection()
    if (!r) { this.bar?.hide(); return }
    const rect = (): Rect | null => this.page?.rectOf(r.start, r.end) ?? null, now = rect()
    if (now) this.bar?.show({ text: tidy(this.page!.text.slice(r.start, r.end)), rect: now, getRect: rect })
  }
  private setTools(): void {
    this.bar?.update({ tools: !this.canMark ? [] : [
      ...COLOR_KEYS.map((c) => ({ id: c, title: t(c), color: COLORS[c], run: () => { const r = this.selection(); this.unselect(); if (r) void this.addMark(r, c) } })),
      { id: 'thought', title: t('thought'), icon: 'annotate', run: () => { const r = this.selection(); this.unselect(); if (r) this.think(tidy(this.page!.text.slice(r.start, r.end)), '', (s) => this.addMark(r, 'yellow', s)) } },
    ] })
  }
  private unselect(): void { this.page?.doc?.getSelection()?.removeAllRanges(); this.bar?.hide() }
  sectionOf(m: Mark): number { return this.homes.get(m.id) ?? this.book?.find(m.sec) ?? -1 }
  /** 书换了版本：原来那一节没了、或那一节里没有这句话，就到全书里找一遍。前文也对得上的优先；太短的字没有前文作证就不认。 */
  private async rehome(only?: Mark): Promise<void> {
    const b = this.book
    if (!b) return
    let moved = false
    for (const m of only ? [only] : this.state.marks) {
      const s = b.find(m.sec)
      if (this.homes.has(m.id) || (s >= 0 && locate(b.text(s), m))) continue
      const tail = (m.before ?? '').slice(-8)
      let far = -1
      for (let i = 0; i < b.count; i++) {
        const text = b.text(i)
        if (tail && text.includes(tail + m.text)) { far = i; break }
        if (far < 0 && m.text.length >= 8 && text.includes(m.text)) far = i
        if (i % 8 === 7) { await idle(); if (this.dead) return }
      }
      if (far >= 0) { this.homes.set(m.id, far); moved = true }
    }
    if (moved && !this.dead) { this.paint(); session.ping() }
  }
  /** 这一章里找得到原文的划线。 */
  private placed(): { mark: Mark; start: number; end: number }[] {
    const p = this.page, b = this.book
    if (!p?.doc || !b) return []
    return this.state.marks.filter((m) => this.sectionOf(m) === p.section).flatMap((mark) => { const r = locate(p.text, mark); return r ? [{ mark, ...r }] : [] })
  }
  private paint(): void {
    const all = this.placed()
    for (const c of COLOR_KEYS) this.page?.paint(c, all.filter((m) => m.mark.color === c))
  }
  private async save(fn: (s: BookState) => void | false): Promise<boolean> {
    try { this.state = await updateState(ctx.app, this.path, fn); this.paint(); this.drawFoot(); session.ping(); changed(); return true } catch (e) {
      console.warn('[books] record not saved', e)
      if (e instanceof StoreError && e.code !== 'busy') { await this.readRecord(); this.setTools() }
      ctx.notify?.(t('markFail'), { level: 'error', key: 'mark' })
      return false
    }
  }
  private async addMark(r: { start: number; end: number }, color: Color, note = ''): Promise<boolean> {
    const p = this.page!, q = quoteAt(p.text, r.start, r.end), sec = this.book!.key(p.section)
    const mark: Mark = { id: newId(), sec, ...q, color, ...(note ? { note } : {}), chapter: this.chapterTitle(p.section, r.start), at: Date.now() }
    let id = mark.id
    const ok = await this.save((s) => {
      const old = s.marks.find((m) => m.sec === sec && m.start === q.start && m.text === q.text)
      if (!old) { s.marks.push(mark); return }
      id = old.id; old.color = color; if (note) old.note = note
    })
    if (ok) void this.toNote(id)
    return ok
  }
  editMark(id: string, patch: { color?: Color; note?: string }): Promise<boolean> {
    return this.save((s) => { const m = s.marks.find((x) => x.id === id); if (!m) return false; if (patch.color) m.color = patch.color; if (patch.note != null) { if (patch.note) m.note = patch.note; else delete m.note } }).then((ok) => { if (ok && patch.note) void this.toNote(id); return ok })
  }
  removeMark(id: string): Promise<boolean> { return this.save((s) => { s.marks = s.marks.filter((m) => m.id !== id) }) }
  markMenu(m: Mark, x: number, y: number): void {
    const off = !this.canMark
    menu(x, y, [
      ...COLOR_KEYS.map((c) => ({ label: t(c), checked: m.color === c, disabled: off, run: () => void this.editMark(m.id, { color: c }) })),
      { separator: true as const },
      { label: t(m.note ? 'editThought' : 'thought'), icon: 'annotate', disabled: off, run: () => this.think(tidy(m.text), m.note ?? '', (s) => this.editMark(m.id, { note: s })) },
      { label: t('copy'), icon: 'copy', run: () => void navigator.clipboard.writeText(m.text.trim()) },
      { separator: true as const },
      { label: t('unmark'), icon: 'trash', danger: true, disabled: off, run: () => void this.removeMark(m.id) },
    ])
  }
  private think(quote: string, before: string, done: (s: string) => Promise<boolean>): void {
    const box = h('textarea', { class: 'bk-ta', rows: 5, placeholder: t('thoughtPh'), 'aria-label': t('thought') })
    box.value = before
    const submit = async (): Promise<boolean> => { const s = box.value.trim(); if (!s && !before) return false; return done(s) }
    const dlg = ctx.ui.openDialog({
      title: t(before ? 'editThought' : 'thought'),
      mount: (el) => { el.append(h('blockquote', { class: 'bk-quote' }, quote.length > 180 ? quote.slice(0, 180) + '…' : quote), box); box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit().then((ok) => { if (ok) dlg.close() }) } else if (e.key === 'Enter') e.stopPropagation() }); setTimeout(() => box.focus(), 0) },
      actions: [{ label: t('cancel') }, { label: t('save'), primary: true, run: submit }],
      onClose: () => this.root.focus({ preventScroll: true }),
    })
  }
  gotoMark(m: Mark): void {
    void this.toMark(m)
  }
  private async toMark(m: Mark): Promise<void> {
    await this.front()
    await this.rehome(m)
    const s = this.sectionOf(m)
    if (s < 0) { ctx.notify?.(t('lostMark'), { level: 'info', key: 'lost' }); return }
    await this.jump(s, m.start).then(() => { if (this.dead || !this.page?.doc) return; const r = locate(this.page!.text, m); if (!r) { ctx.notify?.(t('lostMark'), { level: 'info', key: 'lost' }); return } this.page!.show(r.start); this.anchor = r.start; this.after(true); this.flash(r); this.root.focus({ preventScroll: true }) })
  }
  private flash(r: { start: number; end: number }): void { const p = this.page!; p.paint('flash', [r]); setTimeout(() => { if (!this.dead) p.paint('flash', []) }, 900) }

  // ── 写进笔记 ───────────────────────────────────────────────────────────
  /** 一条一条排队写。写成了才在记录里记下，中途断了下次打开再补（笔记里已有同一条就不重复加）。 */
  private toNote(id: string, fresh = false): Promise<void> { return inLine(this.path, () => this.writeNote(id, fresh)).catch((e) => { console.warn('[books] note', e); ctx.notify?.(t('noteFail'), { level: 'warning', key: 'note' }) }) }
  private async writeNote(id: string, fresh = false): Promise<void> {
    // 别的标签页可能刚建好笔记，或笔记刚改了名：先看最新的记录。
    if (!this.here) return
    this.state = await loadState(ctx.app, this.path) ?? this.state
    const m = this.state.marks.find((x) => x.id === id), b = this.book
    if (!m || !b || m.noted === (m.note ?? '')) return
    if (!this.state.note || fresh) {
      const head = b.author ? (/[\u3400-\u9fff]/.test(b.title) ? `${b.author}《${b.title}》\n` : `${b.title}, ${b.author}\n`) : ''
      const made = await createNote(ctx.app, ctx.app.workFolder(), noteName(b.title), head)
      this.state = await updateState(ctx.app, this.path, (s) => { if (s.note && !fresh) return false; s.note = made; return undefined })
    }
    const order = b.toc.map((e) => tidy(e.title))
    const r = await writeEntry(ctx.app, this.state.note!, { chapter: m.chapter, quote: m.text, thought: m.note }, order)
    if (r.ok) { this.state = await updateState(ctx.app, this.path, (s) => { const x = s.marks.find((k) => k.id === id); if (!x) return false; x.noted = m.note ?? '' }); session.ping(); return }
    if (r.reason === 'missing') {
      // 用户可能把笔记移走或删掉了：不悄悄另建一篇，问一声。
      ctx.notify?.(t('noteGone', { t: b.title }), { level: 'warning', key: 'note-gone', action: { label: t('noteNew'), run: () => { void this.toNote(id, true).then(() => this.catchUp()) } } })
      return
    }
    ctx.notify?.(t('noteFail'), { level: 'warning', key: 'note' })
  }
  private async catchUp(): Promise<void> {
    if (!this.canMark) return
    const left = this.state.marks.filter((m) => m.noted !== (m.note ?? '') && !(m.noted != null && !m.note))
    if (!left.length) return
    if (this.state.note && !(await ctx.app.stat(this.state.note).catch(() => null))) return
    for (const m of left) void this.toNote(m.id)
  }
  openNote(): void { if (this.state.note) ctx.app.openNote(this.state.note, { newTab: true }); else ctx.notify?.(t('noNote'), { level: 'info', key: 'no-note' }) }

  // ── 工具条、页脚 ───────────────────────────────────────────────────────
  private drawTools(): void {
    if (!this.book) return
    const aa = button('bk-btn bk-aa', t('type'), (e) => this.openLook(e.currentTarget as HTMLElement), 'Aa')
    const find = button('bk-btn', t('searchBook'), () => this.openSearch(), icon('search'))
    find.dataset.act = 'search'
    this.tools.replaceChildren(
      ...(this.focused ? [h('span', { class: 'bk-ttl' }, this.title)] : []), h('span', { class: 'bk-sp' }), find, aa,
      button('bk-btn', t(this.focused ? 'unfocus' : 'focus'), () => this.focus(!this.focused), focusIcon(this.focused)),
      button('bk-btn', t('more'), (e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); this.moreMenu(r.left, r.bottom + 4) }, icon('more')))
  }
  private moreMenu(x: number, y: number): void {
    menu(x, y, [
      { label: t('toc'), icon: 'bulleted-list', disabled: this.focused, run: () => ctx.openView('toc', { location: 'left' }) },
      { label: t('marks'), icon: 'highlight', disabled: this.focused, run: () => ctx.openView('marks', { location: 'right' }) },
      { label: t('openNote'), icon: 'page', disabled: !this.state.note, run: () => { this.focus(false); this.openNote() } },
      { section: t('status') },
      ...(['want', 'reading', 'done'] as const).map((s) => ({ label: t(s), checked: this.state.status === s, disabled: !this.canMark, run: () => void setStatus(this.path, s).then(() => this.readRecord()).then(() => this.drawFoot()) })),
    ])
  }
  private drawFoot(): void {
    const p = this.page
    if (!p?.doc) return
    const kids: (Node | string)[] = []
    if (this.back.length) kids.push(button('bk-link', t('goBack'), () => { const b = this.back.pop(); if (b) void this.go(b.section, b.offset) }, t('goBack')))
    const last = p.section === this.book!.count - 1 && this.percent === 100
    if (last && this.canMark && this.state.status !== 'done' && !this.state.asked) {
      kids.push(h('span', {}, t('finish')), button('btn sm', t('markDone'), () => void this.save((s) => { s.status = 'done'; s.asked = true }), t('markDone')), button('bk-link', t('notYet'), () => void this.save((s) => { s.asked = true }), t('notYet')))
    } else {
      if (p.look.flow === 'paged') { const left = p.pages - 1 - p.page; kids.push(h('span', {}, left > 1 ? t('chapterLeft', { n: left }) : t(left ? 'chapterLeft1' : 'chapterEnd'))) }
      const n = this.pageNumber()
      kids.push(h('span', { class: 'bk-num' }, n ? `${n} / ${this.counts.reduce((a, x) => a + x, 0)}` : `${this.percent}%`))
    }
    this.foot.replaceChildren(...kids)
  }
  focus(on: boolean): void {
    if (this.focused === on) return
    this.focused = on
    this.root.classList.toggle('bk-focus', on)
    this.drawTools()
    this.relayout()
    this.root.focus({ preventScroll: true })
  }
  private pop: { dispose(): void } | null = null
  private openLook(anchor: HTMLElement): void {
    this.pop = ctx.ui.popover(anchor, { side: 'bottom', align: 'end', label: t('type'), mount: (el) => {
      const row = (k: Key, ...kids: Node[]): HTMLElement => h('div', { class: 'bk-set' }, h('span', {}, t(k)), h('div', { class: 'bk-setc' }, ...kids))
      const seg = <K extends keyof Look>(key: K, options: [Look[K], Key][]): HTMLElement => { const d = h('div'); ctx.ui.mountControl(d, { type: 'segmented', value: String(getLook()[key]), options: options.map(([v, l]) => ({ value: String(v), label: t(l) })), onChange: (v) => setLook({ [key]: key === 'line' ? Number(v) : v } as Partial<Look>) }); return d }
      const num = h('span', { class: 'bk-size' }, String(getLook().size)), step = (d: number) => () => { setLook({ size: Math.min(36, Math.max(12, getLook().size + d)) }); num.textContent = String(getLook().size) }
      el.append(h('div', { class: 'bk-look' },
        row('font', seg('font', [['song', 'fSong'], ['hei', 'fHei'], ['kai', 'fKai'], ['book', 'fBook']] as [FontChoice, Key][])),
        row('size', button('bk-btn', t('smaller'), step(-1), h('span', { style: 'font-size:12px' }, 'A')), num, button('bk-btn', t('larger'), step(1), h('span', { style: 'font-size:18px' }, 'A'))),
        row('line', seg('line', [[1.6, 'lTight'], [1.95, 'lMid'], [2.3, 'lLoose']])),
        row('flow', seg('flow', [['paged', 'paged'], ['scroll', 'scroll']])),
        row('bg', seg('bg', [['theme', 'bgTheme'], ['paper', 'bgPaper'], ['night', 'bgNight']]))))
    } })
  }
  private openSearch(): void {
    const anchor = this.tools.querySelector<HTMLElement>('[data-act="search"]')
    if (!anchor || !this.book) return
    const b = this.book
    let run = 0
    const pop = this.pop = ctx.ui.popover(anchor, { side: 'bottom', align: 'end', label: t('searchBook'), onClose: () => { run++; this.page?.paint('find', []); this.root.focus({ preventScroll: true }) }, mount: (el) => {
      const input = h('input', { class: 'bk-in', type: 'text', placeholder: t('searchBook'), 'aria-label': t('searchBook') }), list = h('div', { class: 'bk-hits' }), info = h('div', { class: 'bk-mut' })
      const go = async (): Promise<void> => {
        const me = ++run, q = input.value.trim().toLowerCase()
        list.replaceChildren(); info.textContent = ''
        if (!q) return
        let n = 0
        for (let i = 0; i < b.count && n < 200; i++) {
          const s = b.text(i), low = s.toLowerCase()
          for (let at = low.indexOf(q); at >= 0 && n < 200; at = low.indexOf(q, at + q.length)) {
            n++
            const end = at + q.length, from = Math.max(0, at - 16)
            list.append(h('button', { type: 'button', class: 'bk-hit', onclick: () => void this.jump(i, at).then(() => this.page?.paint('find', [{ start: at, end }])) }, tidy(s.slice(from, at)), h('b', {}, s.slice(at, end)), tidy(s.slice(end, end + 40))))
          }
          if (i % 8 === 7) { await idle(); if (me !== run) return }
          info.textContent = n ? t(n >= 200 ? 'hitsMore' : 'hits', { n }) : ''
        }
        if (!n) info.textContent = t('noHit')
        pop.update()
      }
      let timer = 0
      input.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(() => void go(), 180) })
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) (list.querySelector('button') as HTMLElement | null)?.click() })
      el.append(h('div', { class: 'bk-find' }, input, info, list))
      setTimeout(() => input.focus(), 0)
    } })
  }

  dispose(): void {
    this.dead = true
    this.counting++
    clearTimeout(this.saveTimer)
    this.savePos(); clearTimeout(this.saveTimer)
    void positions.flush().then(changed)
    this.offs.forEach((f) => f())
    this.pop?.dispose(); this.bar?.dispose(); this.page?.dispose(); this.quiet?.dispose()
    session.drop(this)
    this.el.replaceChildren()
  }
}
function focusIcon(on: boolean): Node {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '16'); s.setAttribute('height', '16')
  s.innerHTML = `<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'}"/>`
  return s
}
export const readable = (path: string): boolean => { const k = kindOf(path); return k === 'epub' || k === 'txt' }
