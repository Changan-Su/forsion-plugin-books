import type { MenuEntry } from './host'
type Kid = Node | string | null | undefined | false
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = String(v)
    else if (k === 'style') el.style.cssText = String(v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of kids) if (c) el.append(c)
  return el
}
export const icon = (name: string, size = 16): Node => ctx.ui.icon(name, { size }) ?? document.createTextNode('')
export function button(cls: string, label: string, run: (e: MouseEvent) => void, ...kids: Kid[]): HTMLButtonElement {
  return h('button', { class: cls, type: 'button', title: label, 'aria-label': label, onclick: run }, ...kids)
}
/** 宿主画的零件（分段开关、空状态…）：重画前要还回去，不然一直挂在宿主那边。 */
export function parts(): { add(p: { dispose(): void }): void; clear(): void } {
  let live: { dispose(): void }[] = []
  return { add: (p) => { live.push(p) }, clear: () => { live.forEach((p) => p.dispose()); live = [] } }
}
export const menu = (x: number, y: number, items: MenuEntry[]): void => { ctx.ui.contextMenu(x, y, items) }

const TONES: [string, string][] = [['#24483f', '#efe6cf'], ['#e9dfc9', '#5b3a29'], ['#3d5a73', '#f2ede0'], ['#7d2f2b', '#f4e6cd'], ['#d9d2bd', '#2d3b36'], ['#d8b4a6', '#3a2230'], ['#5f7a61', '#f3efdf'], ['#1f2a44', '#d9c48c'], ['#efece4', '#33403a'], ['#cfd8c0', '#38452b'], ['#3a2f3f', '#e2cfa8']] /* forsion-style: off (没有封面的书画的占位封面) */
/** 书自带封面就用它；没有就按书名挑一个底色，把书名印上去。 */
export function cover(b: { title: string; author: string; cover: string | null; kind: string }): HTMLElement {
  const tag = b.kind === 'pdf' ? h('span', { class: 'bk-tag' }, 'PDF') : null
  if (b.cover) { const img = h('img', { src: b.cover, alt: '', loading: 'lazy', draggable: 'false' }); return h('span', { class: 'bk-cover' }, img, tag) }
  let n = 0
  for (const c of b.title) n = Math.imul(n ^ c.codePointAt(0)!, 0x5bd1e995) >>> 0
  n = (n ^ (n >>> 15)) >>> 0
  const [bg, ink] = TONES[n % TONES.length], cjk = /[\u3400-\u9fff]/.test(b.title)
  const style = !cjk ? 'en' : b.title.length <= 2 ? 'big' : b.title.length <= 9 ? ['v', 'box'][n % 7 > 3 ? 1 : 0] : 'long'
  return h('span', { class: 'bk-cover ' + style, style: `background:${bg};color:${ink}` }, h('b', {}, b.title), h('i', {}, b.author), tag)
}
