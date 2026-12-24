/** 单测：解析、清洗、定位、笔记追加、记录读写。node test/unit.mjs */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { makeEpub, paras, SENT, trapEpub } from './make-epub.mjs'

const dom = new JSDOM('<!doctype html><body></body>')
Object.assign(globalThis, { DOMParser: dom.window.DOMParser, document: dom.window.document, Node: dom.window.Node })
const out = await build({ stdin: { contents: ['zip', 'epub', 'content', 'txt', 'anchor', 'note', 'store', 'book'].map((m) => `export * as ${m} from './src/${m}'`).join('\n'), resolveDir: new URL('..', import.meta.url).pathname, loader: 'ts' }, bundle: true, format: 'esm', write: false, logLevel: 'error', platform: 'neutral', mainFields: ['module', 'main'] })
const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
const only = process.argv[2]
let n = 0, bad = 0
const T = async (name, fn) => { if (only && !name.includes(only)) return; n++; try { await fn() } catch (e) { bad++; console.log('FAIL ', name, '\n   ', String(e?.stack ?? e).split('\n').slice(0, 7).join('\n    ')) } }
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b)
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
/** 真的按版本核对的假宿主。before(path) 在每次提交前跑，用来模拟别人抢先写了一版。 */
const host = (files = {}) => {
  const fs = new Map(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? enc(v) : v])), h = { root: '/v', fs, writes: 0, bad: {}, before: null, text: (p) => fs.has(p) ? dec(fs.get(p)) : null, put: (p, s) => fs.set(p, enc(s)) }
  h.app = {
    vaultRoot: () => h.root,
    readVersioned: async (p) => h.bad[p] ? { ok: false, reason: h.bad[p] } : fs.has(p) ? { ok: true, bytes: fs.get(p), version: sha(fs.get(p)), docId: 'x' } : { ok: false, reason: 'missing' },
    commitBytes: async (p, b, o) => { await h.before?.(p); const v = fs.has(p) ? sha(fs.get(p)) : null; if (v !== o.expected) return { ok: false, reason: 'version-mismatch', current: v }; fs.set(p, new Uint8Array(b)); h.writes++; return { ok: true, version: sha(b) } },
  }
  return h
}
const code = (fn) => { try { fn(); return 'opened' } catch (e) { return e.code ?? String(e) } }
const CH = [{ title: '小引', body: `<h1>小引</h1>${paras(3)}` }, { title: '第二章', body: `<h1>第二章</h1>${paras(5)}` }]

// ── EPUB ──
await T('书名、作者、顺序、目录、封面', () => {
  const b = M.epub.openEpub(makeEpub({ title: '朝花夕拾', author: '鲁迅', chapters: CH, files: { 'c.jpg': enc('x') }, cover: 'c.jpg' }))
  assert.deepEqual([b.meta.title, b.meta.author, b.sections.length, b.cover], ['朝花夕拾', '鲁迅', 2, 'OEBPS/c.jpg'])
  assert.deepEqual(b.toc.map((t) => [t.title, t.section]), [['小引', 0], ['第二章', 1]])
})
await T('没有 nav 时用 NCX；都没有时目录为空、照样能读', () => {
  assert.equal(M.epub.openEpub(makeEpub({ chapters: CH, nav: false, ncx: true })).toc.length, 2)
  const b = M.epub.openEpub(makeEpub({ chapters: CH, nav: false })); assert.deepEqual([b.toc.length, b.sections.length], [0, 2])
})
await T('嵌套目录保留层级，带锚点', () => {
  const b = M.epub.openEpub(makeEpub({ chapters: CH, nested: [{ title: '卷一', file: 'text/c1.xhtml', sub: [{ title: '一节', href: 'text/c1.xhtml#p2' }] }, { title: '卷二', file: 'text/c2.xhtml' }] }))
  assert.deepEqual(b.toc.map((t) => [t.title, t.level, t.fragment]), [['卷一', 0, ''], ['一节', 1, 'p2'], ['卷二', 0, '']])
})
await T('把整段正文当目录名的书：截短，不让它变成笔记里的一整段标题', () => { const b = M.epub.openEpub(makeEpub({ chapters: [{ title: '长'.repeat(300), body: '<p>x</p>' }] })); assert.equal(b.toc[0].title.length, 60) })
await T('container 缺失、opf 在根目录、文件名带空格和中文', () => {
  const b = M.epub.openEpub(makeEpub({ container: false, opfDir: '', chapters: [{ title: 'x', file: '正 文/a b.xhtml', body: '<p>好</p>' }] }))
  assert.equal(b.sections[0].path, '正 文/a b.xhtml'); assert.equal(M.zip.resolvePath('正 文/x.xhtml', 'a%20b.xhtml#q'), '正 文/a b.xhtml')
})
await T('加密、损坏、空书分得开；只混淆字体不算加密', () => {
  const e = (alg) => `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="${alg}"/></enc:EncryptedData></encryption>`
  assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: CH, encryption: e('http://www.w3.org/2001/04/xmlenc#aes256-cbc') }))), 'encrypted')
  assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: CH, files: { 'META-INF/sinf.xml': 'x' } }))), 'encrypted')
  assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: CH, encryption: '<坏的' }))), 'encrypted')
  assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: CH, encryption: e('http://www.idpf.org/2008/embedding') }))), 'opened')
  assert.equal(code(() => M.epub.openEpub(enc('not a zip'))), 'damaged'); assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: CH }).slice(0, 700))), 'damaged')
  assert.equal(code(() => M.epub.openEpub(makeEpub({ chapters: [] }))), 'empty')
})
await T('洗掉脚本、事件、内嵌页、表单和一切外部地址', () => {
  const base = 'http://evil.test', b = M.epub.openEpub(trapEpub(base, enc('font'))), c = M.content.buildChapter(b, 0, () => 'blob:ok'), all = c.body + c.css
  assert.ok(!/<(script|iframe|object|embed|form|input|button|link|meta|base|video|audio|source)\b/i.test(all), all.match(/<(script|iframe|object|embed|form|input|button|link|meta|base|video|audio|source)\b/i)?.[0])
  assert.ok(!/\son\w+=/i.test(c.body)); assert.ok(!/javascript:/i.test(all)); assert.ok(!all.replace(/data-bk-out="[^"]*"/g, '').includes('evil.test'))
  assert.ok(c.body.includes('data-bk-go="1#p3"') && c.body.includes('src="blob:ok"')); assert.deepEqual(c.fonts.map((f) => [f.family, f.path]), [['Emb', 'OEBPS/fonts/e.ttf']])
})
await T('CSS 里换着花样写的外部地址也出不去', () => {
  const css = (s) => M.content.cleanCss(s, 'a.css', { zip: { has: () => false, read: () => null } }, () => null, [])
  for (const s of ['a{background:url(http://e.test/1)}', "a{background:URL( 'http://e.test/1' )}", '@import "http://e.test/1";', "@import url(//e.test/1) screen;", 'a{background:image-set("http://e.test/1" 1x)}', 'a{b:url(/**/http://e.test/1)}', '@font-face{font-family:x;src:url(http://e.test/f)}']) assert.ok(!css(s).includes('e.test'), s + ' → ' + css(s))
  assert.ok(!css('</style><script>').includes('</style')); assert.equal(css('p{font-size:32px}'), 'p{font-size:2rem}')
})
await T('不合规的 XHTML：&nbsp;、自闭合标签不吞掉后文', () => {
  const b = M.epub.openEpub(makeEpub({ chapters: [{ title: 'x', body: '<p>甲&nbsp;乙<br></p><a id="k"/><p>丙</p>' }] })), c = M.content.buildChapter(b, 0, () => null)
  const d = new DOMParser().parseFromString(c.body, 'text/html'); assert.equal(d.querySelectorAll('p').length, 2); assert.equal(d.querySelector('a').textContent, '')
})

// ── TXT ──
await T('TXT 编码：UTF-8、BOM、UTF-16、GBK；二进制不当文本', () => {
  assert.equal(M.txt.decodeText(enc('\uFEFF你好\r\n二')).text, '你好\n二'); assert.equal(M.txt.decodeText(new Uint8Array([0xff, 0xfe, 0x60, 0x4f])).text, '你'); assert.equal(M.txt.decodeText(new Uint8Array([0xc4, 0xe3, 0xba, 0xc3])).text, '你好'); assert.equal(M.txt.decodeText(new Uint8Array([1, 0, 2, 0])), null)
})
await T('TXT 认章节：正文里的「第三回听说」不算；没有章节就按长度切', () => {
  const t = `前面的话\n第一章 百草园\n${SENT[0]}\n他第三章没看，第三回听说这事，心里很不是滋味，就走了出去再也没有回来过，大家都觉得奇怪。\n第二章\n${SENT[1]}\nChapter 3 The End\n完`
  const c = M.txt.splitChapters(t, (i) => `第 ${i} 部分`); assert.deepEqual(c.map((x) => x.title), ['', '第一章 百草园', '第二章', 'Chapter 3 The End']); assert.equal(c.map((x) => t.slice(x.start, x.end)).join(''), t)
  const long = (SENT[0] + '\n').repeat(900), p = M.txt.splitChapters(long, (i) => `第 ${i} 部分`); assert.ok(p.length > 3 && p.every((x) => x.end - x.start < 20000)); assert.equal(p.map((x) => long.slice(x.start, x.end)).join(''), long)
})
await T('TXT 的章节键按位置认', () => { const b = M.book.openBook('a.book.txt', enc(`第一章 甲\n${SENT[0]}\n第二章 乙\n${SENT[1]}`), String); assert.equal(b.find(b.key(1)), 1); assert.equal(b.find('@3'), 0); assert.equal(b.find('@999999'), -1) })

// ── 定位 ──
await T('字数 ↔ 位置来回不变，跨标签也对', () => {
  const d = new DOMParser().parseFromString('<div><p>一二<b>三四</b>五</p><p>六七</p></div>', 'text/html').body, s = M.anchor.plainText(d); assert.equal(s, '一二三四五六七')
  for (let a = 0; a < 7; a++) for (let b = a + 1; b <= 7; b++) { const r = M.anchor.rangeOf(d, a, b); assert.equal(r.toString(), s.slice(a, b)); assert.deepEqual([M.anchor.offsetOf(d, r.startContainer, r.startOffset), M.anchor.offsetOf(d, r.endContainer, r.endOffset)], [a, b]) }
})
await T('书换了版本：按原文找回；有好几处时看前文；找不到就不画', () => {
  const s = '甲说好的。乙说好的。丙说好的。', q = M.anchor.quoteAt(s, 7, 9); assert.equal(q.text, '好的')
  assert.deepEqual(M.anchor.locate(s, q), { start: 7, end: 9 }); assert.deepEqual(M.anchor.locate('新加的前言。' + s, q), { start: 13, end: 15 }); assert.equal(M.anchor.locate('完全不同', q), null)
})
await T('阅读框里的字数和搜索用的一致', () => { const b = M.book.openBook('a.epub', makeEpub({ chapters: CH }), String), html = b.chapter(1, () => 'blob:x').body; assert.equal(b.text(1), M.anchor.plainText(new DOMParser().parseFromString(`<!doctype html><html><body>${html}</body></html>`, 'text/html').body)) })

// ── 笔记 ──
const order = ['小引', '第一章', '第二章', '第三章'], E = (chapter, quote, thought) => ({ chapter, quote, thought })
/** 只插不改：把插进去的那段拿掉，必须逐字等于原文。 */
const add = (md, e) => { const r = M.note.appendEntry(md, e, order); if (!r) return null; assert.equal(r.text.slice(0, r.at) + r.text.slice(r.at + r.insert.length), md); return r.text }
await T('加在本章末尾、用户写的字后面', () => { assert.equal(add('## 第一章\n\n> 旧\n\n我写的一段。\n\n## 第二章\n\n> 乙\n', E('第一章', '新', '想')), '## 第一章\n\n> 旧\n\n我写的一段。\n\n> 新\n\n想\n\n## 第二章\n\n> 乙\n') })
await T('新章节按书的顺序插', () => { const md = '鲁迅\n\n## 第一章\n\n> 甲\n\n## 第三章\n\n> 丙\n'; assert.ok(/甲\n\n## 第二章\n\n> 新\n\n## 第三章/.test(add(md, E('第二章', '新')))); assert.ok(/鲁迅\n\n## 小引\n\n> 新\n\n## 第一章/.test(add(md, E('小引', '新')))) })
await T('空笔记、没有结尾换行、只有属性、CRLF', () => {
  assert.equal(add('', E('第一章', '新')), '## 第一章\n\n> 新\n'); assert.equal(add('## 第一章\n\n> 旧', E('第一章', '新')), '## 第一章\n\n> 旧\n\n> 新')
  assert.ok(add('---\na: 1\n---\n', E('', '新')).startsWith('---\na: 1\n---\n> 新')); assert.equal(add('## 第一章\r\n\r\n> 旧\r\n', E('第一章', '新')), '## 第一章\r\n\r\n> 旧\r\n\r\n> 新\r\n')
})
await T('代码块里的 ## 不当标题；原文里的符号不改变笔记结构', () => {
  assert.equal(add('## 第一章\n\n```\n## 第二章\n```\n', E('第二章', '新')).endsWith('```\n\n## 第二章\n\n> 新\n'), true)
  const t = add('## 第一章\n', E('第一章', '# 标题 [[双链]] <b> *星*\n- 列表', '## 我的想法\n---')); assert.ok(t.includes('> \\# 标题 \\[\\[双链\\]\\] \\<b\\> \\*星\\*\n>\n> \\- 列表') && t.includes('\\## 我的想法\n\\---'), t)
})
await T('已经有同一条就不再加', () => { const t = add('', E('第一章', '新 [句]', '想')); assert.equal(M.note.appendEntry(t, E('第一章', '新 [句]', '想'), order), null); assert.equal(M.note.appendEntry(t.replace(/\\/g, ''), E('第一章', '新 [句]', '想'), order), null) })
await T('写到一半别人先改了：重读再插，两边都在', async () => {
  const h = host({ 'a.md': '## 第一章\n\n> 旧\n' }); let k = 0; h.before = (p) => { if (k++ < 2) h.put(p, h.text(p) + `用户刚打的${k}\n`) }
  assert.deepEqual(await M.note.writeEntry(h.app, 'a.md', E('第一章', '新'), order), { ok: true, wrote: true }); for (const s of ['> 旧', '用户刚打的1', '用户刚打的2', '> 新']) assert.ok(h.text('a.md').includes(s), s)
})
await T('笔记读不出来、不是 UTF-8、没了：一个字节都不写', async () => {
  const h = host({ 'a.md': new Uint8Array([0x23, 0x20, 0xff, 0xfe]), 'b.md': '好' }); h.bad['b.md'] = 'unreadable'
  for (const [p, r] of [['a.md', 'unreadable'], ['b.md', 'unreadable'], ['c.md', 'missing']]) assert.deepEqual(await M.note.writeEntry(h.app, p, E('第一章', '新'), order), { ok: false, reason: r }); assert.equal(h.writes, 0); assert.ok(!h.fs.has('c.md'))
})
await T('同名的 .md 是用户自己的：换个名字，不碰它', async () => { const h = host({ 'P/书.md': '用户的' }); assert.equal(await M.note.createNote(h.app, 'P', '书', ''), 'P/书 2.md'); assert.equal(h.text('P/书.md'), '用户的') })

// ── 记录 ──
const R = M.store.recordPath('P/a.epub'), mark = (id) => ({ id, sec: 's', start: 0, end: 1, text: '字', color: 'yellow', chapter: '', at: 1 })
await T('没有记录 = 新书；写进书旁边的隐藏文件', async () => { const h = host(); assert.equal(R, 'P/.a.epub.book.json'); assert.equal(await M.store.loadState(h.app, 'P/a.epub'), null); await M.store.updateState(h.app, 'P/a.epub', (s) => { s.marks.push(mark('1')) }); assert.equal(JSON.parse(h.text(R)).marks.length, 1) })
await T('读失败、半截、空文件、形状不对、新版本：都不写', async () => {
  for (const [raw, c] of [['{"v":1,"marks":[', 'unreadable'], ['', 'unreadable'], ['[]', 'unreadable'], ['{"v":1,"status":"reading","marks":[{"id":1}]}', 'unreadable'], ['{"v":1,"status":"reading"}', 'unreadable'], ['{"v":2,"marks":[]}', 'newer'], ...[{ start: -1 }, { start: 5, end: 2 }, { start: 0.5 }, { color: 'pink' }, { chapter: 3 }, { note: 7 }].map((x) => [JSON.stringify({ v: 1, status: 'reading', marks: [{ ...mark('1'), ...x }] }), 'unreadable']), ...['a.txt', '../a.md', 7].map((note) => [JSON.stringify({ v: 1, status: 'reading', note, marks: [] }), 'unreadable'])]) {
    const h = host({ [R]: raw }); await assert.rejects(M.store.updateState(h.app, 'P/a.epub', (s) => { s.marks.push(mark('1')) }), (e) => e.code === c, raw); assert.equal(h.text(R), raw); assert.equal(h.writes, 0)
  }
  const h = host({ [R]: '{"v":1,"status":"done","marks":[]}' }); h.bad[R] = 'unreadable'; await assert.rejects(M.store.updateState(h.app, 'P/a.epub', () => {})); assert.equal(h.writes, 0)
})
await T('另一个窗口同时划线：两条都在，不认识的字段留着', async () => {
  const h = host({ [R]: JSON.stringify({ v: 1, status: 'reading', added: 1, marks: [mark('0')], future: { x: 1 } }) }); let k = 0
  h.before = () => { if (k++ === 0) { const j = JSON.parse(h.text(R)); j.marks.push(mark('other')); h.put(R, JSON.stringify(j)) } }
  await Promise.all(['1', '2', '3'].map((id) => M.store.updateState(h.app, 'P/a.epub', (s) => { s.marks.push(mark(id)) }))); const j = JSON.parse(h.text(R)); assert.deepEqual(j.marks.map((m) => m.id).sort(), ['0', '1', '2', '3', 'other']); assert.deepEqual(j.future, { x: 1 })
})
await T('写进去后别处又写了一版（verify-failed）：重读再套，不重复不丢', async () => {
  const h = host(); const real = h.app.commitBytes; let k = 0
  h.app.commitBytes = async (...a) => { const r = await real(...a); return r.ok && k++ === 0 ? { ok: false, reason: 'verify-failed' } : r }
  await M.store.updateState(h.app, 'P/a.epub', (s) => { if (!s.marks.some((m) => m.id === '1')) s.marks.push(mark('1')) }); assert.equal(JSON.parse(h.text(R)).marks.length, 1)
})
await T('写到一半换了智库：不写进新库的同名文件', async () => {
  const h = host({ 'a.md': '新库的' }); h.app.readVersioned = ((f) => async (p) => { const r = await f(p); h.root = '/w'; return r })(h.app.readVersioned)
  assert.equal((await M.note.writeEntry(h.app, 'a.md', E('第一章', '新'), order)).ok, false); h.root = '/v'; await assert.rejects(M.store.updateState(h.app, 'P/a.epub', () => {})); assert.equal(h.writes, 0)
})
await T('短句落在别的划线里不算同一条', () => { const t = add('', E('第一章', '今天天气很好')); assert.ok(add(t, E('第一章', '今天')).includes('> 今天\n') || add(t, E('第一章', '今天')).endsWith('> 今天')) })
console.log(`${n - bad}/${n} 通过`); process.exit(bad ? 1 : 0)
