// 按需解包：整份字节留在内存里，用到哪个条目才解哪个。50 MB 的书打开时只解目录和当前这一章。
import { unzipSync } from 'fflate'

/** 解出来的单个条目上限。正常书里最大的是图片；压缩炸弹在这里挡住，不拖垮窗口。 */
const MAX_ENTRY = 64 * 1024 * 1024
/** 目录、正文、样式这类文字：几 MB 已经是整本书的量，再大解析起来窗口就不动了。 */
const MAX_TEXT = 20 * 1024 * 1024

export interface Zip { names: ReadonlySet<string>; has(name: string): boolean; read(name: string): Uint8Array | null; size(name: string): number }

export function openZip(bytes: Uint8Array): Zip {
  const sizes = new Map<string, number>()
  unzipSync(bytes, { filter: (f) => { if (!f.name.endsWith('/')) sizes.set(f.name, f.originalSize); return false } })
  // 有的书 OPF 里写的大小写和包里的不一样（Windows 上打的包），按小写再找一次。
  const lower = new Map([...sizes.keys()].map((n) => [n.toLowerCase(), n]))
  const real = (name: string): string | null => sizes.has(name) ? name : lower.get(name.toLowerCase()) ?? null
  return {
    names: new Set(sizes.keys()),
    has: (name) => real(name) != null,
    size: (name) => sizes.get(real(name) ?? '') ?? 0,
    read(name) {
      const n = real(name)
      if (n == null) return null
      if ((sizes.get(n) ?? 0) > (/\.(x?html?|xml|opf|ncx|css|svg)$/i.test(n) ? MAX_TEXT : MAX_ENTRY)) throw new Error(`entry too large: ${n}`)
      return unzipSync(bytes, { filter: (f) => f.name === n })[n] ?? null
    },
  }
}

/** 相对地址 → 包内路径（去掉 #… 和 ?…）。指到包外（http:、data: …）回 null。 */
export function resolvePath(base: string, href: string): string | null {
  const raw = href.trim()
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//')) return null
  const clean = raw.replace(/[?#].*$/, '')
  if (!clean) return base
  const out = clean.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const seg of clean.split('/')) {
    if (seg === '..') out.pop()
    else if (seg && seg !== '.') { let s = seg; try { s = decodeURIComponent(seg) } catch { /* 名字里本来就有 % */ } out.push(s) }
  }
  return out.join('/')
}
export const fragmentOf = (href: string): string => { const i = href.indexOf('#'); if (i < 0) return ''; try { return decodeURIComponent(href.slice(i + 1)) } catch { return href.slice(i + 1) } }
