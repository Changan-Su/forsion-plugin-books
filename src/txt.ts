// TXT：猜编码、认章节，变成和 EPUB 一样的「一章一段 HTML」。
export interface TxtChapter { title: string; start: number; end: number }
export interface TxtBook { kind: 'txt'; text: string; encoding: string; chapters: TxtChapter[] }

export function decodeText(b: Uint8Array): { text: string; encoding: string } | null {
  const norm = (s: string): string => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (b[0] === 0xff && b[1] === 0xfe) return { text: norm(new TextDecoder('utf-16le').decode(b)), encoding: 'utf-16le' }
  if (b[0] === 0xfe && b[1] === 0xff) return { text: norm(new TextDecoder('utf-16be').decode(b)), encoding: 'utf-16be' }
  for (const encoding of ['utf-8', 'gb18030', 'big5']) {
    try {
      const text = norm(new TextDecoder(encoding, { fatal: true }).decode(b))
      // 二进制文件也可能恰好解得出来：有 NUL 就不是文本。
      if (text.includes('\0')) return null
      return { text, encoding }
    } catch { /* 下一种编码 */ }
  }
  return null
}

const CN = '零〇一二两三四五六七八九十百千万\\d'
const HEAD = new RegExp(`^[ \\t\\u3000]*(?:(?:正文[ \\t\\u3000]*)?第[ \\t\\u3000]*[${CN}]{1,9}[ \\t\\u3000]*[章节回卷集部篇折幕](?=$|[ \\t\\u3000:：、.．·—-]|[^，。；,;]{1,30}$)|(?:序章|序言|自序|前言|引子|楔子|尾声|后记|番外|附录)(?=$|[ \\t\\u3000:：])|(?:chapter|part|book)[ \\t]+(?:\\d+|[ivxlc]+)\\b)[^\\n]{0,40}$`, 'i')
const CHUNK = 12000

export function splitChapters(text: string, untitled: (n: number) => string): TxtChapter[] {
  const heads: { title: string; at: number }[] = []
  let at = 0
  for (const line of text.split('\n')) {
    if (line.length < 60 && HEAD.test(line)) heads.push({ title: line.trim().replace(/[ \t\u3000]+/g, ' '), at })
    at += line.length + 1
  }
  const out: TxtChapter[] = []
  if (heads.length >= 2) {
    if (text.slice(0, heads[0].at).trim()) out.push({ title: '', start: 0, end: heads[0].at })
    heads.forEach((h, i) => out.push({ title: h.title, start: h.at, end: heads[i + 1]?.at ?? text.length }))
  } else out.push({ title: '', start: 0, end: text.length })
  // 没有章节、或一章特别长的：在段落边界切开，每块不至于拖慢排版。切出来的不给假章名。
  const parts: TxtChapter[] = []
  for (const c of out) {
    let from = c.start
    while (c.end - from > CHUNK * 1.5) {
      const nl = text.indexOf('\n', from + CHUNK)
      if (nl < 0 || nl + 1 >= c.end) break
      parts.push({ title: from === c.start ? c.title : '', start: from, end: nl + 1 })
      from = nl + 1
    }
    parts.push({ title: from === c.start ? c.title : '', start: from, end: c.end })
  }
  if (!parts.some((p) => p.title)) parts.forEach((p, i) => { p.title = parts.length > 1 ? untitled(i + 1) : '' })
  return parts
}

export function openTxt(bytes: Uint8Array, untitled: (n: number) => string): TxtBook | null {
  const d = decodeText(bytes)
  if (!d || !d.text.trim()) return null
  return { kind: 'txt', text: d.text, encoding: d.encoding, chapters: splitChapters(d.text, untitled) }
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export function txtBody(book: TxtBook, i: number): string {
  const c = book.chapters[i]
  const lines = book.text.slice(c.start, c.end).split('\n').map((l) => l.replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, '')).filter(Boolean)
  const titled = !!c.title && lines[0]?.replace(/[ \t\u3000]+/g, ' ') === c.title
  return `<div class="bk-body bk-txt">${titled ? `<h1>${esc(lines[0])}</h1>` : ''}${lines.slice(titled ? 1 : 0).map((l) => `<p>${esc(l)}</p>`).join('')}</div>`
}
