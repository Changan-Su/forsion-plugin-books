// 最近读的那本书。左栏目录、右栏划线都看它：开着时就是阅读器本身，关掉后（或重启后）是它留下的一份样子。
import { tocAt, type OpenBook } from './book'
import { menu } from './dom'
import { t } from './i18n'
import { loadBook, positions, usable } from './library'
import { loadState, newState, type BookState, type Mark } from './store'
import { tidy } from './anchor'

export type Goal = { section: number; to: number | { id: string } } | { mark: string }
/** 两栏要用到的那一面。 */
export interface Reading {
  path: string
  book: Pick<OpenBook, 'title' | 'author' | 'kind' | 'toc'> | null
  /** 这条划线现在在第几节；哪里都找不到时回 -1。 */
  sectionOf(m: Mark): number
  state: BookState
  tocPages: number[]
  section: number
  chapterIndex: number
  percent: number
  chapterTitle(): string
  visit(section: number, to: number | { id: string }): Promise<void>
  gotoMark(m: Mark): void
  markMenu(m: Mark, x: number, y: number): void
}

let current: Reading | null = null
const subs = new Set<() => void>()
/** 关着的书上点了一条目录或划线：先开书，阅读器打开后到这里来取要去的地方。 */
const goals = new Map<string, Goal>()

/** 只留两栏要的几样，不留书的字节。 */
function shade(r: Omit<Reading, 'visit' | 'gotoMark' | 'markMenu' | 'chapterTitle'>): Reading {
  const b = r.book!, at = new Map(r.state.marks.map((m) => [m.id, r.sectionOf(m)])), title = r.chapterIndex < 0 ? '' : tidy(b.toc[r.chapterIndex]?.title ?? '')
  const open = (g: Goal): void => { goals.set(r.path, g); ctx.app.openFile(r.path) }
  const gotoMark = (m: Mark): void => open({ mark: m.id })
  return {
    path: r.path, book: { title: b.title, author: b.author, kind: b.kind, toc: b.toc }, sectionOf: (m) => at.get(m.id) ?? -1, state: r.state,
    tocPages: r.tocPages, section: r.section, chapterIndex: r.chapterIndex, percent: r.percent, chapterTitle: () => title,
    visit: async (section, to) => open({ section, to }), gotoMark,
    markMenu: (m, x, y) => menu(x, y, [{ label: t('open'), icon: 'book-open', run: () => gotoMark(m) }, { label: t('copy'), icon: 'copy', run: () => void navigator.clipboard.writeText(m.text.trim()) }]),
  }
}

export const session = {
  get: (): Reading | null => current,
  set(r: Reading): void { if (current !== r) { current = r; session.ping() } },
  drop(r: Reading): void { if (current === r) { current = r.book ? shade(r) : null; session.ping() } },
  /** 书改名、移走或删掉了：忘掉它，换成再往前读的那本。 */
  forget(path: string): void { if (current?.path === path) { current = null; session.ping(); void session.recall() } },
  /** 换了智库：路径是另一个库里的了，全部忘掉重来。 */
  reset(): void { current = null; goals.clear(); session.ping(); void session.recall() },
  goal(path: string): Goal | undefined { const g = goals.get(path); goals.delete(path); return g },
  /** 还没有打开过书时，从本机记录里找最近读的那本。读不出来就试前一本，都不行就空着。 */
  async recall(): Promise<void> {
    if (current || !usable()) return
    const root = ctx.app.vaultRoot()
    const all = Object.entries(await positions.load()).sort((a, b) => b[1].at - a[1].at).slice(0, 5)
    for (const [path, pos] of all) {
      try {
        const state = await loadState(ctx.app, path) ?? newState()
        if (state.off) continue
        const book = await loadBook(path)
        if (current || ctx.app.vaultRoot() !== root) return
        const section = Math.max(0, book.find(pos.sec))
        const near = tocAt(book, section, pos.off, () => 0), named = pos.chapter ? book.toc.findIndex((e) => e.section === section && tidy(e.title) === pos.chapter) : -1
        current = shade({ path, book, sectionOf: (m) => book.find(m.sec), state, tocPages: [], section, chapterIndex: named >= 0 ? named : near, percent: pos.pct })
        session.ping()
        return
      } catch { /* 书不在了或读不出来：看前一本 */ }
    }
  },
  ping(): void { for (const f of [...subs]) { try { f() } catch (e) { console.error('[books]', e) } } },
  on(f: () => void): () => void { subs.add(f); return () => subs.delete(f) },
}
/** 从书架点开的那一次才自动打开左右栏；重启后恢复的标签页不动用户的布局。 */
export const fromShelf = new Set<string>()
