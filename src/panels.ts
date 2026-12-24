// 左栏目录、右栏划线。内容跟着最近读的那本，书关掉后也留着，点一条就再打开它。
import { tidy } from './anchor'
import { button, cover, h, icon, parts } from './dom'
import { t } from './i18n'
import { listBooks } from './library'
import { session } from './session'
import type { Mark } from './store'

const covers = new Map<string, string | null>()
ctx.app.onVaultEvent?.((es) => { if (es.some((e) => e.kind === 'vault')) covers.clear() })
async function coverOf(path: string): Promise<string | null> {
  if (!covers.get(path)) for (const i of await listBooks().then((l) => [...l.on, ...l.off]).catch(() => [])) covers.set(i.path, i.cover)
  return covers.get(path) ?? null
}

export function mountToc(el: HTMLElement): () => void {
  let key = '', who: unknown = null, alive = true
  const own = parts()
  const draw = (): void => {
    const r = session.get(), b = r?.book
    if (!r || !b) { if (key === '-') return; key = '-'; who = null; own.clear(); el.replaceChildren(); own.add(ctx.ui.mountEmptyState(el, { icon: 'bulleted-list', title: t('toc'), line: t('noBook') })); return }
    const now = [r.path, r.tocPages.join(), document.documentElement.lang].join('|')
    if (now !== key || who !== r) {
      key = now; who = r; own.clear()
      const head = h('div', { class: 'bk-bookhead' })
      const text = h('div', { class: 'bk-nowt' }, h('strong', {}, b.title), h('div', { class: 'bk-mut', 'data-pct': '' }))
      const face = (src: string | null): void => { head.replaceChildren(cover({ title: b.title, author: b.author, cover: src, kind: b.kind }), text) }
      face(covers.get(r.path) ?? null)
      void coverOf(r.path).then((src) => { if (alive && src && session.get() === r) face(src) })
      const rows = b.toc.map((e, i) => h('button', { class: 'bk-row', type: 'button', 'data-i': i, style: e.level ? `padding-left:${10 + Math.min(e.level, 4) * 14}px` : null, onclick: () => void r.visit(e.section, e.fragment ? { id: e.fragment } : 0) }, h('span', {}, tidy(e.title)), h('em', {}, r.tocPages[i] ? String(r.tocPages[i]) : '')))
      el.replaceChildren(h('div', { class: 'bk bk-side' }, head, ...(rows.length ? [h('h4', {}, t('toc')), h('nav', { 'aria-label': t('toc') }, ...rows)] : [h('p', { class: 'bk-mut bk-pad' }, t('noToc'))])))
    }
    el.querySelector('[data-pct]')!.textContent = [b.author, r.percent + '%'].filter(Boolean).join(' · ')
    const old = el.querySelector<HTMLElement>('.bk-row[data-on]'), on = el.querySelector<HTMLElement>(`.bk-row[data-i="${r.chapterIndex}"]`)
    if (old !== on) { old?.removeAttribute('data-on'); old?.removeAttribute('aria-current'); if (on) { on.setAttribute('data-on', ''); on.setAttribute('aria-current', 'true'); on.scrollIntoView({ block: 'nearest' }) } }
  }
  draw()
  void session.recall()
  const offs = [session.on(draw), ctx.subscribeLocale?.(() => { key = ''; draw() })]
  return () => { alive = false; own.clear(); offs.forEach((f) => f?.()); el.replaceChildren() }
}

export function mountMarks(el: HTMLElement): () => void {
  let whole = false, key = '', who: unknown = null
  const own = parts()
  const draw = (force = false): void => {
    const r = session.get(), b = r?.book
    const empty = (line: string): void => { own.clear(); el.replaceChildren(); own.add(ctx.ui.mountEmptyState(el, { icon: 'highlight', title: t('noMarks'), line })) }
    if (!r || !b) { key = ''; empty(t('noBookMarks')); return }
    const order = (m: Mark): number => r.sectionOf(m) * 1e9 + m.start
    const all = [...r.state.marks].sort((x, y) => order(x) - order(y)), here = r.chapterTitle()
    const mine = all.filter((m) => r.sectionOf(m) === r.section && (!b.toc.length || m.chapter === here))
    const now = JSON.stringify([r.path, all, here, r.section, whole])
    if (!force && now === key && who === r) return
    key = now; who = r
    if (!all.length) { empty(t('noMarksLine')); return }
    own.clear()
    const seg = h('div')
    const list = whole ? all : mine
    let last = ''
    const top = el.querySelector('.bk-notes')?.scrollTop ?? 0
    el.replaceChildren(h('div', { class: 'bk bk-notes' }, h('div', { class: 'bk-nhead' }, seg),
      ...list.flatMap((m) => {
        const head = whole && m.chapter !== last ? h('h4', {}, m.chapter || t('start')) : null
        last = m.chapter
        const more = button('bk-btn bk-nmore', t('more'), (e) => { e.stopPropagation(); const q = (e.currentTarget as HTMLElement).getBoundingClientRect(); r.markMenu(m, q.left, q.bottom + 4) }, icon('more', 14))
        const card = h('div', { class: 'bk-note ' + m.color, role: 'button', tabindex: '0', onclick: () => r.gotoMark(m), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && e.target === e.currentTarget) r.gotoMark(m) }, oncontextmenu: (e: MouseEvent) => { e.preventDefault(); r.markMenu(m, e.clientX, e.clientY) } }, h('q', {}, tidy(m.text)), m.note ? h('p', {}, m.note) : null, more)
        return head ? [head, card] : [card]
      })))
    own.add(ctx.ui.mountControl(seg, { type: 'segmented', value: whole ? 'all' : 'now', options: [{ value: 'now', label: t('chapterMarks', { n: mine.length }) }, { value: 'all', label: t('bookMarks', { n: all.length }) }], onChange: (v) => { whole = v === 'all'; draw(true) } }))
    el.querySelector('.bk-notes')!.scrollTop = top
  }
  draw()
  void session.recall()
  const offs = [session.on(() => draw()), ctx.subscribeLocale?.(() => draw(true))]
  return () => { own.clear(); offs.forEach((f) => f?.()); el.replaceChildren() }
}
