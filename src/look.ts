// 「Aa」里的设置：全部书共用，只记在这台电脑。
import { DEFAULT_LOOK, type Look, type Palette } from './page'
import type { Color } from './store'

let look: Look = { ...DEFAULT_LOOK }
let writable = false
const subs = new Set<() => void>()
export const getLook = (): Look => look
export const onLook = (f: () => void): (() => void) => { subs.add(f); return () => subs.delete(f) }
const pick = <T,>(v: unknown, ok: readonly T[], d: T): T => ok.includes(v as T) ? v as T : d
export async function loadLook(): Promise<void> {
  try {
    const d = await ctx.loadData<{ look?: Partial<Look> }>()
    const l = d?.look ?? {}
    look = {
      font: pick(l.font, ['song', 'hei', 'kai', 'book'] as const, DEFAULT_LOOK.font), flow: pick(l.flow, ['paged', 'scroll'] as const, DEFAULT_LOOK.flow), bg: pick(l.bg, ['theme', 'paper', 'night'] as const, DEFAULT_LOOK.bg),
      size: Math.min(36, Math.max(12, Number(l.size) || DEFAULT_LOOK.size)), line: Math.min(2.6, Math.max(1.3, Number(l.line) || DEFAULT_LOOK.line)),
    }
    writable = true
    subs.forEach((f) => f())
  } catch (e) { console.warn('[books] settings unreadable, using defaults without saving', e) }
}
export function setLook(p: Partial<Look>): void {
  look = { ...look, ...p }
  subs.forEach((f) => f())
  if (writable) void ctx.saveData({ look }).catch((e) => console.warn('[books] settings not saved', e))
}

export const COLORS: Record<Color, string> = { yellow: '#ffd400', red: '#ff6666', green: '#5fb236', blue: '#2ea8e5' } /* forsion-style: off (和 Better PDF 同一组划线色) */
const FIXED = { paper: { bg: '#f7efdc', text: '#4b3d2a', link: '#8a5a22' }, night: { bg: '#17181b', text: '#b6b8bd', link: '#8fb0d8' } } /* forsion-style: off (用户自选的阅读底色，不跟主题) */
export function paletteOf(root: HTMLElement): Palette {
  const probe = document.createElement('i')
  root.appendChild(probe)
  const read = (v: string): string => { probe.style.color = v; return getComputedStyle(probe).color }
  const fixed = look.bg === 'theme' ? null : FIXED[look.bg]
  const dark = look.bg === 'night' || (look.bg === 'theme' && document.documentElement.dataset.mode === 'dark')
  const p: Palette = {
    bg: fixed?.bg ?? '', text: fixed?.text ?? read('var(--text)'), link: fixed?.link ?? read('var(--accent-ink)'), dark,
    select: `color-mix(in srgb, ${fixed?.link ?? read('var(--accent-ink)')} 24%, transparent)`,
    marks: Object.fromEntries(Object.entries(COLORS).map(([k, c]) => [k, `color-mix(in srgb, ${c} ${dark ? 30 : 34}%, transparent)`])),
  }
  probe.remove()
  return p
}
