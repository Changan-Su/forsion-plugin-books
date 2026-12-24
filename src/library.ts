// 书架上有哪些书、加书、移走、封面和读到哪。书 = 工作文件夹里的 EPUB / TXT / PDF；拿掉的书只是记录里打了记号，文件还在。
import { baseTitle, kindOf, openBook, TXT_SUFFIX, type OpenBook } from './book'
import { BookError } from './epub'
import { decodeText } from './txt'
import { t } from './i18n'
import { loadState, StoreError, updateState, type BookState, type Status } from './store'
import type { Layer, VaultEvent } from './host'

export interface Pos { sec: string; off: number; pct: number; at: number; chapter?: string }
interface Meta { size: number; mtime: number; title: string; author: string; cover?: string; bad?: string }
export interface Item { path: string; kind: 'epub' | 'txt' | 'pdf'; title: string; author: string; cover: string | null; size: number; state: BookState; stateError?: string; pos?: Pos }

const listeners = new Set<() => void>()
export const onLibrary = (f: () => void): (() => void) => { listeners.add(f); return () => listeners.delete(f) }
export const changed = (): void => { for (const f of [...listeners]) { try { f() } catch (e) { console.error('[books]', e) } } }

/** 要有本机智库，还要有带版本核对的写口；缺一样就不开工，不拿盲写顶替。 */
export const usable = (): boolean => !!ctx.app.vaultRoot() && (ctx.app.vaultKind ?? 'local') === 'local' && !!ctx.app.commitBytes && !!ctx.app.readVersioned && !!ctx.storage
const layer = (): Layer | null => ctx.storage?.vault() ?? null

/** 本机的小账本（读到哪、封面缓存）。读失败和「没有」分开：读失败时这次运行里只在内存里记，不写回去盖掉原来的。 */
class Ledger<T extends object> {
  private data: Record<string, T> = {}
  private root: string | null = null
  private writable = false
  private timer = 0
  private loading: Promise<void> | null = null
  constructor(private readonly file: string) {}
  async load(): Promise<Record<string, T>> {
    const root = ctx.app.vaultRoot()
    if (this.root !== root) { this.root = root; this.data = {}; this.writable = false; this.loading = null }
    this.loading ??= (async () => {
      const l = layer()
      if (!l) { this.loading = null; return }
      try {
        const raw = await l.readText(this.file)
        const j = raw == null ? {} : JSON.parse(raw)
        if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('shape')
        this.data = { ...j, ...this.data }
        this.writable = true
      } catch (e) { console.warn('[books] local record unreadable, kept as is:', this.file, e) }
    })()
    await this.loading
    return this.data
  }
  get(k: string): T | undefined { return this.data[k] }
  set(k: string, v: T | undefined): void {
    if (v) this.data[k] = v; else delete this.data[k]
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), 400)
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer)
    if (!this.writable || this.root !== ctx.app.vaultRoot()) return
    await layer()?.write(this.file, JSON.stringify(this.data)).catch((e) => console.warn('[books] local record not saved', e))
  }
  move(from: string, to: string): void {
    for (const k of Object.keys(this.data)) if (k === from || k.startsWith(from + '/')) { this.set(to + k.slice(from.length), this.data[k]); this.set(k, undefined) }
  }
}
export const positions = new Ledger<Pos>('positions.json')
const metas = new Ledger<Meta>('cache/meta.json')

const hash = (s: string): string => { let a = 0x811c9dc5, b = 5381; for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = (Math.imul(b, 33) + s.charCodeAt(i)) | 0 } return (a >>> 0).toString(36) + (b >>> 0).toString(36) }

async function shrink(source: CanvasImageSource, w: number, h: number): Promise<Uint8Array | null> {
  const k = Math.min(1, 480 / w), c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  const g = c.getContext('2d')
  if (!g) return null
  g.fillStyle = 'white'; g.fillRect(0, 0, c.width, c.height); g.drawImage(source, 0, 0, c.width, c.height)
  const blob = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', 0.86))
  return blob && new Uint8Array(await blob.arrayBuffer())
}
async function imageCover(a: { bytes: Uint8Array; type: string }): Promise<Uint8Array | null> {
  const url = URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.type }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return await shrink(img, img.naturalWidth || 600, img.naturalHeight || 860)
  } catch { return null } finally { URL.revokeObjectURL(url) }
}

const openWith = (path: string, bytes: Uint8Array): OpenBook => openBook(path, bytes, (n) => t('part', { n }))
export async function loadBook(path: string): Promise<OpenBook> {
  const r = await ctx.app.readVersioned(path)
  if (!r.ok) throw new BookError('damaged', r.reason)
  return openWith(path, r.bytes)
}

const making = new Map<string, Promise<Meta>>()
let line: Promise<unknown> = Promise.resolve()
/** 书名、作者、封面：算过一次就记在本机缓存里，书文件变了才重算。一次只算一本，几百本也不会同时读进内存。 */
function metaOf(path: string, size: number, mtime: number): Promise<Meta> | Meta {
  const old = metas.get(path)
  if (old && old.size === size && old.mtime === mtime) return old
  const run = making.get(path) ?? (line = line.catch(() => {}).then(() => makeMeta(path, size, mtime))) as Promise<Meta>
  making.set(path, run)
  void run.finally(() => making.delete(path)).catch(() => {})
  return run
}
async function makeMeta(path: string, size: number, mtime: number, given?: Uint8Array): Promise<Meta> {
  const m: Meta = { size, mtime, title: baseTitle(path), author: '' }
  try {
    const bytes = given ?? await ctx.app.readBytes(path)
    if (!bytes) throw new BookError('damaged')
    let cover: Uint8Array | null = null
    if (kindOf(path) === 'pdf') {
      const p = await (await import('./pdfcover')).firstPage(bytes)
      if (p) { m.title = p.title || m.title; m.author = p.author; cover = await shrink(p.canvas, p.canvas.width, p.canvas.height) }
    } else {
      const b = openWith(path, bytes)
      m.title = b.title || m.title; m.author = b.author
      const c = b.cover()
      if (c) cover = await imageCover(c)
    }
    if (cover) { const file = `cache/covers/${hash(path + size + mtime)}.jpg`; await layer()?.write(file, cover); m.cover = file }
  } catch (e) { m.bad = e instanceof BookError ? e.code : 'damaged' }
  metas.set(path, m)
  return m
}

const blobs = new Map<string, string>()
async function coverUrl(file: string | undefined): Promise<string | null> {
  const l = layer()
  if (!file || !l) return null
  const direct = l.url(file)
  if (direct) return direct
  const hit = blobs.get(file)
  if (hit) return hit
  const b = await l.readBytes(file).catch(() => null)
  if (!b) return null
  const u = URL.createObjectURL(new Blob([b as BlobPart], { type: 'image/jpeg' }))
  blobs.set(file, u)
  return u
}

export async function listBooks(onMeta?: () => void): Promise<{ on: Item[]; off: Item[] }> {
  if (!usable()) return { on: [], off: [] }
  const root = ctx.app.workFolder() + '/'
  await Promise.all([positions.load(), metas.load()])
  const paths = (await ctx.app.listFiles()).filter((p) => p.startsWith(root) && kindOf(p))
  const items = await Promise.all(paths.map(async (path): Promise<Item> => {
    const st = await ctx.app.stat(path).catch(() => null)
    const size = st?.size ?? 0, got = metaOf(path, size, st?.mtime ?? 0)
    let m: Meta | null = null
    if (got instanceof Promise) void got.then(() => onMeta?.(), () => {}); else m = got
    let state: BookState | null = null, stateError: string | undefined
    try { state = await loadState(ctx.app, path) } catch (e) { stateError = e instanceof StoreError ? e.code : 'unreadable' }
    return { path, kind: kindOf(path)!, title: m?.title ?? baseTitle(path), author: m?.author ?? '', cover: await coverUrl(m?.cover), size, state: state ?? { v: 1, status: 'want', added: st?.mtime ?? 0, marks: [] }, stateError, pos: positions.get(path) }
  }))
  return { on: items.filter((i) => !i.state.off), off: items.filter((i) => i.state.off) }
}

export const setStatus = (path: string, status: Status): Promise<unknown> => updateState(ctx.app, path, (s) => { s.status = status; s.by = 'user' }).then(changed)
export const setOff = (path: string, off: boolean): Promise<unknown> => updateState(ctx.app, path, (s) => { if (off) s.off = true; else delete s.off }).then(changed)

const safeName = (s: string): string => s.normalize('NFC').replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 80).trim() || 'book'
const same = (a: Uint8Array, b: Uint8Array): boolean => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true }

export type AddResult = { path: string; title: string; what: 'added' | 'again' | 'back'; size: number } | { error: string }
/** 把一个磁盘上的文件复制进书架。原文件不动；重名的不覆盖，换个名字。 */
export async function addFile(f: File): Promise<AddResult> {
  const name = f.name, short = name.replace(/\.[^.]+$/, '')
  const ext = /\.(epub|txt|pdf)$/i.exec(name)?.[1].toLowerCase()
  if (!ext) return { error: t(/\.(mobi|azw\d?|kfx|prc)$/i.test(name) ? 'errMobi' : 'errType', { t: short }) }
  let bytes: Uint8Array
  try { bytes = new Uint8Array(await f.arrayBuffer()) } catch { return { error: t('errRead', { t: short }) } }
  const suffix = ext === 'txt' ? TXT_SUFFIX : '.' + ext
  let title = short.replace(/\.book$/i, '')
  try {
    if (ext === 'epub') title = openWith(name, bytes).title || title
    else if (ext === 'txt') { const d = decodeText(bytes); if (!d) throw new BookError('damaged'); if (!d.text.trim()) throw new BookError('empty') }
    else if (new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new BookError('damaged')
  } catch (e) {
    const code = e instanceof BookError ? e.code : 'damaged'
    return { error: t(code === 'encrypted' ? 'errEncrypted' : code === 'empty' ? 'errEmpty' : 'errDamaged', { t: title }) }
  }
  const folder = ctx.app.workFolder(), base = safeName(title)
  try {
    const all = (await ctx.app.listFiles()).filter((p) => p.startsWith(folder + '/') && kindOf(p) === (ext as string))
    for (const p of all) {
      if ((await ctx.app.stat(p).catch(() => null))?.size !== bytes.length) continue
      const old = await ctx.app.readBytes(p)
      if (!old || !same(old, bytes)) continue
      const off = !!(await loadState(ctx.app, p).catch(() => null))?.off
      if (off) await setOff(p, false)
      return { path: p, title, what: off ? 'back' : 'again', size: bytes.length }
    }
    for (let n = 1; n < 200; n++) {
      const path = `${folder}/${base}${n > 1 ? ` ${n}` : ''}${suffix}`
      const w = await ctx.app.commitBytes(path, bytes, { expected: null })
      if (!w.ok) { if (w.reason === 'version-mismatch') continue; throw new Error(w.reason) }
      await updateState(ctx.app, path, (s) => { s.added = Date.now(); delete s.off })
      const st = await ctx.app.stat(path).catch(() => null)
      await metas.load()
      await makeMeta(path, st?.size ?? bytes.length, st?.mtime ?? 0, bytes)
      changed()
      return { path, title, what: 'added', size: bytes.length }
    }
    throw new Error('name')
  } catch (e) { return { error: t('errSave', { t: title, e: e instanceof Error ? e.message : String(e) }) } }
}

/** 书在 Forsion 里改了名：旁边的记录跟过去（复制，旧的那份留着，不删用户的数据），本机的进度也跟过去。 */
export async function follow(events: VaultEvent[]): Promise<void> {
  for (const e of events) {
    if (e.type !== 'rename' || !e.from || !e.path) continue
    await Promise.all([positions.load(), metas.load()])
    positions.move(e.from, e.path); metas.move(e.from, e.path)
    if (e.folder || !kindOf(e.path)) continue
    const old = await loadState(ctx.app, e.from).catch(() => null)
    if (old) await updateState(ctx.app, e.path, (s) => { if (s.marks.length) return false; Object.assign(s, old); return undefined }).catch((x) => console.warn('[books] record did not follow the rename', x))
  }
}
