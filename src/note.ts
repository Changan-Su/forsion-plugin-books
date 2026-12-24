// 往用户的笔记里加划线。规矩：
//  - 只插入，不改、不删已有的任何一个字（appendEntry 的结果去掉插进去的那一段，就是原文，单测按这条断言）。
//  - 读不出来就不写；写的时候核对版本，别人先改了就重读再插，绝不拿旧全文盖上去。
//  - 先落书旁边的划线记录，再写笔记，写成了才记「已进笔记」。中途断了，下次补写前先看笔记里有没有同一条。
import type { HostApp } from './host'

export interface Entry { chapter: string; quote: string; thought?: string }
interface Head { level: number; title: string; from: number }

const bare = (s: string): string => s.replace(/\\(?=[^\w\s])/g, '').replace(/^[ \t]*>[ \t]?/gm, '').replace(/[\s\u00a0]+/g, '')
const escInline = (s: string): string => s.replace(/([\\`*_[\]<>~|$])/g, '\\$1')
const escLead = (s: string): string => s.replace(/^(\s*)(#{1,6}(?=\s)|[-+](?=\s)|={3,}|-{3,}|>)/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s)/, '$1\\$2')

export function entryText(e: Entry, eol = '\n'): string {
  const quote = e.quote.split(/\n+/).map((l) => l.replace(/[\s\u00a0]+/g, ' ').trim()).filter(Boolean).map((l) => '> ' + escLead(escInline(l))).join(`${eol}>${eol}`)
  // 想法是用户自己写的，行内标记照原样留着；只挡住会变成标题、分隔线的行首，免得打乱章节。
  const thought = (e.thought ?? '').trim().split(/\r?\n/).map((l) => l.replace(/^(\s*)(#{1,6}\s|-{3,}\s*$|={3,}\s*$|`{3,}|~{3,})/, '$1\\$2')).join(eol)
  return thought ? `${quote}${eol}${eol}${thought}` : quote
}

function heads(md: string): { list: Head[]; bodyFrom: number } {
  const list: Head[] = []
  let at = 0, fence = '', bodyFrom = 0, front = false
  const lines = md.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '')
    if (i === 0 && line.replace(/^\uFEFF/, '') === '---' && lines.slice(1).some((l) => /^(---|\.\.\.)\s*$/.test(l))) front = true
    else if (front) { if (/^(---|\.\.\.)\s*$/.test(line)) { front = false; bodyFrom = Math.min(md.length, at + lines[i].length + 1) } }
    else {
      const f = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1] ?? ''
      if (fence) { if (f && f[0] === fence[0] && f.length >= fence.length && !line.trim().slice(f.length).trim()) fence = '' }
      else if (f) fence = f
      else { const h = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line); if (h) list.push({ level: h[1].length, title: h[2], from: at }) }
    }
    at += lines[i].length + 1
  }
  return { list, bodyFrom }
}

/** 插在哪、插什么。order = 书的目录顺序，新章节按它排。笔记里这一章已经有同一条时回 null。 */
export function appendEntry(md: string, e: Entry, order: readonly string[]): { text: string; at: number; insert: string } | null {
  const eol = /\r\n/.test(md) ? '\r\n' : '\n'
  const { list, bodyFrom } = heads(md)
  const top = list.filter((h) => h.level === 2)
  const key = (s: string): string => bare(s)
  const endOf = (from: number): number => list.find((h) => h.from > from && h.level <= 2)?.from ?? md.length
  const lastInk = (from: number, to: number): number => { const s = md.slice(from, to); return from + s.replace(/[\s\u00a0]+$/, '').length }
  const put = (at: number, insert: string) => ({ text: md.slice(0, at) + insert + md.slice(at), at, insert })
  const block = entryText(e, eol)
  /** 同一条 = 引用逐行对得上，紧跟的想法也一样。只是短句落在别的划线里不算。 */
  const has = (from: number, to: number): boolean => { const lines = md.slice(from, to).split('\n').map(bare).filter(Boolean), want = block.split('\n').map(bare).filter(Boolean); return lines.some((_l, i) => want.every((w, k) => lines[i + k] === w)) }

  if (!e.chapter) {
    const to = top[0]?.from ?? md.length
    if (has(bodyFrom, to)) return null
    const at = Math.max(bodyFrom, lastInk(bodyFrom, to))
    return at === bodyFrom ? put(at, block + eol + eol) : put(at, eol + eol + block)
  }
  const mine = top.filter((h) => key(h.title) === key(e.chapter))
  if (mine.length) {
    if (mine.some((h) => has(h.from, endOf(h.from)))) return null
    const from = mine[mine.length - 1].from
    return put(lastInk(from, endOf(from)), eol + eol + block)
  }
  const fresh = `## ${escInline(e.chapter)}${eol}${eol}${block}`
  const rank = new Map(order.map((t, i) => [key(t), i])), me = rank.get(key(e.chapter)) ?? Infinity
  const before = top.filter((h) => (rank.get(key(h.title)) ?? -1) >= 0 && rank.get(key(h.title))! < me).pop()
  const after = top.find((h) => (rank.get(key(h.title)) ?? -1) > me)
  if (before) return put(lastInk(before.from, endOf(before.from)), eol + eol + fresh)
  if (after) return put(after.from, fresh + eol + eol)
  const at = lastInk(0, md.length)
  return put(at, (at ? eol + eol : '') + fresh + (md.slice(at) ? '' : eol))
}

export type NoteResult = { ok: true; wrote: boolean } | { ok: false; reason: 'missing' | 'unreadable' | 'busy' }
const decode = (b: Uint8Array): string => new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b)

export async function writeEntry(app: HostApp, path: string, e: Entry, order: readonly string[]): Promise<NoteResult> {
  const root = app.vaultRoot()
  for (let i = 0; i < 8; i++) {
    const r = await app.readVersioned(path)
    if (!r.ok) return { ok: false, reason: r.reason === 'missing' ? 'missing' : 'unreadable' }
    let md: string
    try { md = decode(r.bytes) } catch { return { ok: false, reason: 'unreadable' } }
    const next = appendEntry(md, e, order)
    if (!next) return { ok: true, wrote: false }
    if (app.vaultRoot() !== root) return { ok: false, reason: 'busy' }
    const w = await app.commitBytes(path, new TextEncoder().encode(next.text), { expected: r.version, docId: r.docId })
    // verify-failed：写进去之后别人又写了一版。重读再看，那一条还在就不会重复插。
    if (w.ok) return { ok: true, wrote: true }
    if (w.reason !== 'version-mismatch' && w.reason !== 'verify-failed') return { ok: false, reason: 'unreadable' }
    await new Promise((done) => setTimeout(done, 40 + i * 60))
  }
  return { ok: false, reason: 'busy' }
}

/** 建一篇新笔记。同名的已经是别人的文件：换个名字，不碰它。 */
export async function createNote(app: HostApp, folder: string, name: string, head: string): Promise<string> {
  const root = app.vaultRoot()
  for (let n = 1; n < 100; n++) {
    if (app.vaultRoot() !== root) throw new Error('note: vault changed')
    const path = `${folder}/${name}${n > 1 ? ` ${n}` : ''}.md`
    const w = await app.commitBytes(path, new TextEncoder().encode(head), { expected: null })
    if (w.ok) return path
    if (w.reason !== 'version-mismatch') throw new Error(`note: ${w.reason}`)
  }
  throw new Error('note: too many files with this name')
}
