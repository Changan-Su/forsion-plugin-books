// 书架：接着读、全部封面、加书、移走。
import { button, cover, h, icon, menu, parts } from './dom'
import { t, type Key } from './i18n'
import { addFile, changed, listBooks, onLibrary, setOff, setStatus, usable, type Item } from './library'
import { fromShelf, session } from './session'
import type { Status } from './store'

type Sort = 'recent' | 'added' | 'title'
const BIG = 5 * 1024 * 1024

export function openItem(i: Item): void { if (i.kind !== 'pdf') fromShelf.add(i.path); ctx.app.openFile(i.path) }

export async function addFiles(files: File[]): Promise<void> {
  if (!files.length) return
  if (!usable()) { ctx.notify?.(t('noVault'), { level: 'warning' }); return }
  if (files.some((f) => f.size > 20 * 1024 * 1024) || files.length > 3) ctx.notify?.(t('adding'), { level: 'info', key: 'add' })
  const done: string[] = []
  for (const f of files) {
    const r = await addFile(f)
    if ('error' in r) { ctx.notify?.(r.error, { level: 'error' }); continue }
    if (r.what === 'added') done.push(r.title); else ctx.notify?.(t(r.what, { t: r.title }), { level: 'info' })
    // 免费档 5 MB 就跳过。插件问不到用户的档位和同步开没开，所以只说清规则，不断言这本一定不同步。
    if (r.what === 'added' && r.size > BIG) ctx.notify?.(t('big', { t: r.title, n: Math.round(r.size / 1048576) }), { level: 'info' })
  }
  if (done.length) ctx.notify?.(done.length === 1 ? t('added1', { t: done[0] }) : t('added', { n: done.length }), { level: 'success', key: 'add' })
}
export function pickFiles(): void {
  const input = h('input', { type: 'file', multiple: true, accept: '.epub,.txt,.pdf' })
  input.addEventListener('change', () => void addFiles([...input.files ?? []]))
  input.click()
}

function askRemove(i: Item): void {
  const fail = (e: unknown): void => { console.warn('[books] shelf', e); ctx.notify?.(t('errChange', { t: i.title }), { level: 'error' }) }
  ctx.ui.openDialog({ title: t('removeTitle', { t: i.title }), body: t('removeBody'), actions: [
    { label: t('cancel') },
    ...(ctx.app.trash ? [{ label: t('removeFile'), danger: true, run: () => void ctx.app.trash!(i.path).then(() => { session.forget(i.path); changed() }, fail) }] : []),
    { label: t('removeOnly'), primary: true, run: () => void setOff(i.path, true).then(() => session.forget(i.path)).catch(fail) },
  ] })
}
function itemMenu(i: Item, x: number, y: number): void {
  const bad = !!i.stateError
  menu(x, y, [
    { label: t('open'), icon: 'book-open', run: () => openItem(i) },
    { label: t('openNote'), icon: 'page', disabled: !i.state.note, run: () => ctx.app.openNote(i.state.note!, { newTab: true }) },
    ...(ctx.app.reveal ? [{ label: t('reveal'), icon: 'folder', run: () => ctx.app.reveal!(i.path) }] : []),
    { section: t('status') },
    ...(['want', 'reading', 'done'] as Status[]).map((s) => ({ label: t(s), checked: i.state.status === s, disabled: bad, run: () => void setStatus(i.path, s) })),
    { separator: true as const },
    { label: t('remove'), icon: 'trash', disabled: bad, run: () => askRemove(i) },
  ])
}
const line = (i: Item): string => {
  const n = i.state.marks.length, s = i.state.status === 'reading' && i.pos ? i.pos.pct + '%' : t(i.state.status)
  return n ? `${s} · ${n === 1 ? t('nMark1') : t('nMarks', { n })}` : s
}

export function mountShelf(el: HTMLElement): () => void {
  let filter: 'all' | Status = 'all', sort: Sort = 'recent', query = '', searching = false, alive = true, seq = 0, showOff = false
  let data: { on: Item[]; off: Item[] } = { on: [], off: [] }
  const root = h('div', { class: 'bk bk-shelf', tabindex: '-1' })
  const now = h('div'), bar = h('div', { class: 'bk-tools' }), wall = h('div', { class: 'bk-wall' }), off = h('div', { class: 'bk-off' })
  const barParts = parts(), blank = parts()
  el.replaceChildren(root)

  const drop = (e: DragEvent, on: boolean): boolean => { if (!e.dataTransfer?.types.includes('Files')) return false; e.preventDefault(); root.classList.toggle('bk-dropping', on); return true }
  root.addEventListener('dragenter', (e) => { drop(e, true) })
  root.addEventListener('dragover', (e) => { if (drop(e, true)) e.dataTransfer!.dropEffect = 'copy' })
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget as Node)) root.classList.remove('bk-dropping') })
  root.addEventListener('drop', (e) => { if (drop(e, false)) { e.stopPropagation(); void addFiles([...e.dataTransfer!.files]) } })

  const face = (i: Item, cls: string, ...kids: (Node | null)[]): HTMLElement => h('button', { class: cls, type: 'button', 'data-path': i.path, onclick: () => openItem(i), oncontextmenu: (e: MouseEvent) => { e.preventDefault(); itemMenu(i, e.clientX, e.clientY) } }, ...kids)

  const drawBar = (): void => {
    barParts.clear()
    const seg = h('div'), order = h('div')
    const input = h('input', { class: 'bk-in', type: 'text', value: query, placeholder: t('searchShelf'), 'aria-label': t('searchShelf') })
    input.addEventListener('input', () => { query = input.value; drawWall() })
    input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { query = ''; searching = false; drawBar(); drawWall() } })
    bar.replaceChildren(seg, h('div', { class: 'bk-sp' }), searching ? input : button('bk-btn', t('search'), () => { searching = true; drawBar(); bar.querySelector('input')?.focus() }, icon('search')), order, button('btn primary sm bk-add', t('add'), pickFiles, icon('plus', 15), t('add')))
    barParts.add(ctx.ui.mountControl(seg, { type: 'segmented', value: filter, options: (['all', 'reading', 'want', 'done'] as const).map((v) => ({ value: v, label: t(v) })), onChange: (v) => { filter = v as typeof filter; drawWall() } }))
    barParts.add(ctx.ui.mountControl(order, { type: 'select', value: sort, label: t('sortBy'), options: ([['recent', 'sortRecent'], ['added', 'sortAdded'], ['title', 'sortTitle']] as [Sort, Key][]).map(([value, k]) => ({ value, label: t(k) })), onChange: (v) => { sort = v as Sort; drawWall() } }))
  }
  const drawWall = (): void => {
    const q = query.trim().toLowerCase()
    const last = (i: Item): number => i.pos?.at ?? 0
    const items = data.on.filter((i) => (filter === 'all' || i.state.status === filter) && (!q || (i.title + ' ' + i.author).toLowerCase().includes(q)))
      .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title, 'zh') : sort === 'added' ? b.state.added - a.state.added : last(b) - last(a) || b.state.added - a.state.added)
    wall.replaceChildren(...(items.length ? items.map((i) => face(i, 'bk-book', cover(i), h('strong', {}, i.title), h('span', { class: 'bk-mut' }, line(i)))) : [h('p', { class: 'bk-mut bk-none' }, t('noMatch'))]))
    off.replaceChildren(...(data.off.length ? [button('bk-link', t('offShelf', { n: data.off.length }), () => { showOff = !showOff; drawWall() }, t('offShelf', { n: data.off.length })), ...(showOff ? data.off.map((i) => h('div', { class: 'bk-offrow' }, h('span', {}, i.title), button('btn ghost sm', t('putBack'), () => void setOff(i.path, false), t('putBack')))) : [])] : []))
  }
  const draw = (): void => {
    blank.clear()
    if (!usable()) { root.replaceChildren(); blank.add(ctx.ui.mountEmptyState(root, { icon: 'book-open', title: t('noVault'), line: t('noVaultLine') })); return }
    if (!data.on.length && !data.off.length) {
      const box = h('div', { class: 'bk-empty' })
      root.replaceChildren(box)
      blank.add(ctx.ui.mountEmptyState(box, { icon: 'book-open', title: t('emptyTitle'), line: t('emptyLine'), action: { label: t('add'), icon: 'plus', run: pickFiles } }))
      return
    }
    const cont = data.on.filter((i) => i.state.status === 'reading' && i.pos).sort((a, b) => b.pos!.at - a.pos!.at).slice(0, 3)
    now.replaceChildren(...(cont.length ? [h('h3', { class: 'bk-sec' }, t('continue')), h('div', { class: 'bk-now' }, ...cont.map((i) => face(i, 'bk-nowc', cover(i), h('span', { class: 'bk-nowt' }, h('strong', {}, i.title), h('span', { class: 'bk-mut' }, i.author), h('span', { class: 'bk-mut bk-ch' }, i.pos!.chapter ?? ''), h('span', { class: 'bk-bar' }, h('u', {}, h('s', { style: `width:${i.pos!.pct}%` })), `${i.pos!.pct}%`)))))] : []))
    if (!bar.childElementCount) drawBar()
    if (!root.contains(bar)) root.replaceChildren(now, bar, wall, off)
    drawWall()
  }
  let timer = 0
  const load = async (): Promise<void> => {
    const me = ++seq
    try { const d = await listBooks(() => { clearTimeout(timer); timer = window.setTimeout(() => void load(), 60) }); if (alive && me === seq) { data = d; draw() } } catch (e) { console.warn('[books] shelf', e) }
  }
  void load()
  const later = (): void => { clearTimeout(timer); timer = window.setTimeout(() => void load(), 250) }
  const offs = [onLibrary(() => void load()), ctx.app.onVaultEvent?.((es) => { if (es.some((e) => e.kind === 'vault')) { seq++; data = { on: [], off: [] }; root.replaceChildren() } if (es.some((e) => e.kind === 'vault' || `${e.path}/`.startsWith(ctx.app.workFolder() + '/') || (e.from ?? '').startsWith(ctx.app.workFolder()))) later() }), ctx.subscribeLocale?.(() => { bar.replaceChildren(); draw() })]
  return () => { alive = false; clearTimeout(timer); barParts.clear(); blank.clear(); offs.forEach((f) => f?.()); el.replaceChildren() }
}
