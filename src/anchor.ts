// 位置 = 这一章正文里的第几个字，和字号、行距、窗口大小都无关。划线另存原文，书换了版本、字数对不上时按原文找回来。

export function textNodes(root: Node): Text[] {
  const w = root.ownerDocument!.createTreeWalker(root, 4 /* SHOW_TEXT */)
  const out: Text[] = []
  while (w.nextNode()) out.push(w.currentNode as Text)
  return out
}
export const plainText = (root: Node): string => textNodes(root).map((n) => n.data).join('')

/** 某个 DOM 边界点在正文里是第几个字。 */
export function offsetOf(root: Node, node: Node, offset: number): number {
  const r = root.ownerDocument!.createRange()
  r.selectNodeContents(root)
  try { r.setEnd(node, offset) } catch { return 0 }
  return r.toString().length
}

/** 第 start 到 end 个字 → Range。越界时夹到末尾；空章回 null。 */
export function rangeOf(root: Node, start: number, end: number): Range | null {
  const nodes = textNodes(root)
  if (!nodes.length) return null
  const r = root.ownerDocument!.createRange()
  let pos = 0, begun = false
  for (const n of nodes) {
    const next = pos + n.data.length
    if (!begun && start < next) { r.setStart(n, Math.max(0, start - pos)); begun = true }
    if (begun && end <= next) { r.setEnd(n, Math.max(0, end - pos)); return r }
    pos = next
  }
  const last = nodes[nodes.length - 1]
  if (!begun) r.setStart(last, last.data.length)
  r.setEnd(last, last.data.length)
  return r
}

const CONTEXT = 24
export interface Quote { start: number; end: number; text: string; before?: string }
export const quoteAt = (text: string, start: number, end: number): Quote => ({ start, end, text: text.slice(start, end), before: text.slice(Math.max(0, start - CONTEXT), start) })

/** 划线现在在哪。先看原位置；对不上就找同样的字，有好几处时取前文最像、离原位置最近的一处。找不到回 null，绝不画到别的字上。 */
export function locate(text: string, q: Quote): { start: number; end: number } | null {
  if (!q.text) return null
  if (text.slice(q.start, q.end) === q.text) return { start: q.start, end: q.end }
  let best: { at: number; score: number } | null = null
  for (let at = text.indexOf(q.text); at >= 0; at = text.indexOf(q.text, at + 1)) {
    const before = text.slice(Math.max(0, at - CONTEXT), at), want = q.before ?? ''
    let same = 0
    while (same < want.length && same < before.length && want[want.length - 1 - same] === before[before.length - 1 - same]) same++
    const score = same * 1e6 - Math.abs(at - q.start)
    if (!best || score > best.score) best = { at, score }
  }
  return best && { start: best.at, end: best.at + q.text.length }
}
export const tidy = (s: string): string => s.replace(/[\s\u00a0]+/g, ' ').trim()
