// 书旁边的小文件：状态、划线、想法、笔记在哪。规矩：
//  - 只有明确「没有这个文件」才当新书；读不出来、解不开、版本比这里新，都停下来报错，不写。
//  - 每次写都是「读最新 → 改 → 核对版本再写」，不拿内存里的旧份整个盖上去。不认识的字段原样带回去。
import type { HostApp } from './host'

export type Status = 'want' | 'reading' | 'done'
export type Color = 'yellow' | 'red' | 'green' | 'blue'
export interface Mark {
  id: string; sec: string; start: number; end: number; text: string; before?: string
  color: Color; note?: string; chapter: string; at: number
  /** 已经进了笔记的那一版想法（没有想法时是空串）；没有这一项 = 还没写进笔记。 */
  noted?: string
}
export interface BookState { v: 1; status: Status; by?: 'user'; added: number; off?: boolean; asked?: boolean; hash?: string; note?: string; marks: Mark[]; [extra: string]: unknown }
export type StoreErrorCode = 'unreadable' | 'newer' | 'busy' | 'offline'
export class StoreError extends Error { constructor(readonly code: StoreErrorCode) { super(`book record: ${code}`); this.name = 'StoreError' } }

export const RECORD = '.book.json'
export function recordPath(book: string): string {
  const i = book.lastIndexOf('/') + 1
  return `${book.slice(0, i)}.${book.slice(i)}${RECORD}`
}

const isMark = (m: unknown): m is Mark => {
  const x = m as Mark
  const optional = (v: unknown): boolean => v === undefined || typeof v === 'string'
  return !!x && typeof x === 'object' && typeof x.id === 'string' && typeof x.sec === 'string' && typeof x.text === 'string' && typeof x.chapter === 'string'
    && Number.isInteger(x.start) && Number.isInteger(x.end) && x.start >= 0 && x.end > x.start && ['yellow', 'red', 'green', 'blue'].includes(x.color) && optional(x.before) && optional(x.note) && optional(x.noted)
}
/** 笔记路径只认智库里的 .md：记录会经同步过来，不能指哪写哪。 */
const isNote = (p: unknown): boolean => p === undefined || (typeof p === 'string' && /\.md$/i.test(p) && !p.startsWith('/') && !p.split('/').includes('..'))
export function parseState(bytes: Uint8Array): BookState {
  let j: BookState
  try { j = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { throw new StoreError('unreadable') }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw new StoreError('unreadable')
  if (typeof j.v === 'number' && j.v > 1) throw new StoreError('newer')
  // 有一条认不出来也算读不懂：悄悄丢掉它再写回去，用户的划线就没了。
  if (j.v !== 1 || !Array.isArray(j.marks) || !j.marks.every(isMark) || !['want', 'reading', 'done'].includes(j.status) || !isNote(j.note)) throw new StoreError('unreadable')
  return j
}
export const newState = (): BookState => ({ v: 1, status: 'want', added: Date.now(), marks: [] })

async function read(app: HostApp, book: string): Promise<{ state: BookState | null; version: string | null; docId?: string }> {
  const r = await app.readVersioned(recordPath(book))
  if (r.ok) return { state: parseState(r.bytes), version: r.version, docId: r.docId }
  if (r.reason === 'missing') return { state: null, version: null }
  throw new StoreError(r.reason === 'unreadable' ? 'unreadable' : 'offline')
}
/** 没有记录回 null（新书）；读不出来抛 StoreError。 */
export const loadState = async (app: HostApp, book: string): Promise<BookState | null> => (await read(app, book)).state

const queues = new Map<string, Promise<unknown>>()
/** fn 拿到最新的一份（可以直接改），返回 false = 不用写。撞上别处的改动会重读再调一次，所以 fn 不能有别的副作用。 */
export function updateState(app: HostApp, book: string, fn: (s: BookState) => void | false): Promise<BookState> {
  const root = app.vaultRoot()
  const run = async (): Promise<BookState> => {
    for (let i = 0; i < 8; i++) {
      const cur = await read(app, book), next = cur.state ?? newState()
      if (app.vaultRoot() !== root) throw new StoreError('offline') // 排队时换了智库：同名路径已经是另一个库里的
      if (fn(next) === false) return next
      const w = await app.commitBytes(recordPath(book), new TextEncoder().encode(JSON.stringify(next, null, 1)), { expected: cur.version, ...(cur.docId ? { docId: cur.docId } : {}) })
      if (w.ok) return next
      // verify-failed：写进去之后别处又写了一版。重读再套一次，fn 对已经在的改动不会重复加。
      if (w.reason !== 'version-mismatch' && w.reason !== 'verify-failed') throw new StoreError('unreadable')
      await new Promise((done) => setTimeout(done, 20 + i * 30))
    }
    throw new StoreError('busy')
  }
  const p = (queues.get(book) ?? Promise.resolve()).catch(() => {}).then(run)
  queues.set(book, p)
  void p.catch(() => {}).finally(() => { if (queues.get(book) === p) queues.delete(book) })
  return p
}

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
