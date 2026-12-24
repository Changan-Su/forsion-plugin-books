// 用户把书的笔记改名或挪走：记录里的路径跟着改，下一条划线还写进同一篇。
import { kindOf } from './book'
import type { VaultEvent } from './host'
import { changed, usable } from './library'
import { loadState, updateState } from './store'

export async function followNote(events: VaultEvent[]): Promise<void> {
  const moves = events.filter((e) => e.type === 'rename' && e.from && e.path && (e.folder || /\.md$/i.test(e.path)))
  if (!moves.length || !usable()) return
  const map = (p: string): string => { for (const m of moves) { if (p === m.from) return m.path!; if (m.folder && p.startsWith(m.from + '/')) return m.path + p.slice(m.from!.length) } return p }
  const root = ctx.app.workFolder() + '/'
  let hit = false
  for (const book of (await ctx.app.listFiles()).filter((p) => p.startsWith(root) && kindOf(p))) {
    const s = await loadState(ctx.app, book).catch(() => null)
    if (!s?.note || map(s.note) === s.note) continue
    await updateState(ctx.app, book, (x) => { if (!x.note || map(x.note) === x.note) return false; x.note = map(x.note); return undefined })
    hit = true
  }
  if (hit) changed()
}
