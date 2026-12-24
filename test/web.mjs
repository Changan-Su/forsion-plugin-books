/** 快速台架：无界面 Chromium 里跑真的 main.js，宿主是假的，CSP 和真窗口逐字一致。不占 GUI 锁，几秒跑完。
 *    GENESIS_DESKTOP=<装好依赖的 desktop 检出> node test/web.mjs [--shots] */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { makeEpub, paras, SENT, trapEpub } from './make-epub.mjs'
import http from 'node:http'

const HERE = path.dirname(fileURLToPath(import.meta.url)), REPO = path.dirname(HERE)
const DESK = process.env.GENESIS_DESKTOP || path.join(REPO, '../../Forsion-Genesis/desktop')
const { chromium } = createRequire(path.join(DESK, 'package.json'))('playwright-core')
const CSP = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(fs.readFileSync(path.join(DESK, 'frontend/index.html'), 'utf8'))[1]
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7), SHOTS = process.argv.includes('--shots')
let bad = 0, n = 0
const ok = (name, cond, d = '') => { n++; if (!cond) bad++; if (!cond || process.argv.includes('-v')) console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${d === '' ? '' : '  | ' + (typeof d === 'string' ? d : JSON.stringify(d))}`) }
const hits = []
const srv = http.createServer((q, r) => { hits.push(q.url); r.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); r.end() }); await new Promise((r) => srv.listen(0, '127.0.0.1', r))
const NET = `http://127.0.0.1:${srv.address().port}`
const b64 = (u) => Buffer.from(u).toString('base64')
const B = 'Plugins/books/'
const chapters = [{ title: '小引', body: `<h1>小引</h1>${paras(6, '引')}` }, { title: '从百草园到三味书屋', body: `<h1>从百草园到三味书屋</h1>${paras(60, '百')}` }, { title: '父亲的病', body: `<h1>父亲的病</h1>${paras(20, '父')}<p><a id="lk" href="c2.xhtml#p30">回看百草园</a></p>` }]
const BOOK = makeEpub({ title: '朝花夕拾', author: '鲁迅', chapters })
const browser = await chromium.launch()
/** 按住拖选不能用 page.mouse：Playwright 按着键移动时往每个内嵌页注入脚本等回应，禁了脚本的阅读框永远不回，整条命令挂死。 */
const cdpDrag = async (page, [x, y, X, Y]) => { const c = await page.context().newCDPSession(page), ev = (type, x, y, buttons) => c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }); await ev('mouseMoved', x, y, 0); await ev('mousePressed', x, y, 1); for (let i = 1; i <= 5; i++) await ev('mouseMoved', x + (X - x) * i / 5, y + (Y - y) * i / 5, 1); await ev('mouseReleased', X, Y, 0); await c.detach() }
setTimeout(() => { console.log('总超时 50 秒'); process.exit(2) }, 50_000).unref()
const suites = {}
const T = (name, fn) => { suites[name] = fn }
async function boot(files = {}, { width = 1100, height = 760, setup } = {}) {
  const page = await browser.newPage({ viewport: { width, height } }); const errs = []
  page.on('pageerror', (e) => errs.push(String(e))); page.setDefaultTimeout(5000)
  await page.route('http://books.localhost/', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html data-mode="light"><head><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>:root{--text:#222;--text-muted:#777;--bg:#fff;--bg-card:#fafafa;--border:#ddd;--accent-ink:#345;--accent-tint:#eef;--font-ui:sans-serif;--ui-font-body:13px;--ui-font-meta:12px;--ui-font-heading:14px;--radius-xs:4px;--radius-sm:8px;--radius-md:12px;--card-shadow:0 1px 4px rgba(0,0,0,.2)}body{margin:0;display:flex;height:100vh}[data-slot=left]{width:200px}[data-slot=right]{width:240px}[data-slot=main]{flex:1;min-width:0}.fk-menu,.fk-dialog,.fk-pop{position:fixed;right:20px;top:60px;background:#fff;border:1px solid #999;z-index:999;padding:8px}.fk-menu button{display:block}</style></head><body><div data-slot="left"></div><div data-slot="main"></div><div data-slot="right"></div></body></html>` }))
  await page.goto('http://books.localhost/')
  await page.addScriptTag({ content: fs.readFileSync(path.join(HERE, 'fake-host.js'), 'utf8') })
  await page.evaluate(({ files, code, setup }) => {
    const seed = {}; for (const [k, v] of Object.entries(files)) seed[k] = Uint8Array.from(atob(v), (c) => c.charCodeAt(0))
    const H = (window.H = makeHost(seed)); if (setup) new Function('H', setup)(H)
    H.stop = new Function('ctx', code)(H.ctx)
  }, { files: Object.fromEntries(Object.entries(files).map(([k, v]) => [k, b64(typeof v === 'string' ? Buffer.from(v) : v)])), code: fs.readFileSync(path.join(REPO, 'main.js'), 'utf8'), setup })
  const u = {
    page, errs, ev: (f, a) => page.evaluate(f, a), wait: (f, a) => page.waitForFunction(f, a),
    open: async (p, shelf = true) => { if (shelf) { await page.evaluate(() => H.mount('shelf', 'main')); await page.locator(`.bk-book[data-path="${p}"]`).click() } else await page.evaluate((p) => H.openFile(p), p); await page.waitForSelector('.bk-num') },
    // 当前页看得见的第一段的编号
    first: () => page.evaluate(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument; for (const p of d.querySelectorAll('p')) for (const r of p.getClientRects()) if (r.left >= -1 && r.left < f.clientWidth && r.bottom > 2 && r.top < f.clientHeight) return /〔(.+?)〕/.exec(p.textContent)?.[1]; return null }),
    foot: () => page.locator('.bk-foot').innerText(), counted: () => page.waitForFunction(() => / \/ /.test(document.querySelector('.bk-num')?.textContent ?? '')),
    key: (k) => page.keyboard.press(k), rec: (p = B + '.朝花夕拾.epub.book.json') => page.evaluate((p) => JSON.parse(H.text(p) ?? 'null'), p), text: (p) => page.evaluate((p) => H.text(p), p),
    // 用真鼠标从某段第 a 个字拖到第 b 个字
    drag: async (id, a, b) => {
      const q = await page.evaluate(({ id, a, b }) => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument, t = d.getElementById(id).firstChild, o = f.getBoundingClientRect(), at = (i) => { const r = d.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const x = r.getBoundingClientRect(); return [o.left + x.left, o.top + x.top + x.height / 2, x.width] }; const s = at(a), e = at(b - 1); return [s[0] + 1, s[1], e[0] + e[2] - 1, e[1]] }, { id, a, b })
      await cdpDrag(page, q); await page.waitForSelector('.fk-bar')
    },
    shot: (name) => SHOTS && page.screenshot({ path: path.join(REPO, '.raw', `web-${name}.png`) }),
    close: async () => { ok('没有页面报错', !errs.length, errs.slice(0, 2)); await page.close() },
  }
  return u
}

T('翻页与位置', async () => {
  const u = await boot({ [B + '朝花夕拾.epub']: BOOK })
  await u.open(B + '朝花夕拾.epub')
  ok('从书架打开时左右栏一起开', await u.ev(() => document.querySelector('[data-slot=left]').dataset.view + document.querySelector('[data-slot=right]').dataset.view) === 'tocmarks')
  ok('目录列出三章', await u.page.locator('.bk-row').count() === 3)
  await u.counted(); const total = await u.foot()
  await u.page.locator('.bk-row', { hasText: '百草园' }).click(); await u.wait(() => document.querySelector('.bk-row[data-on]')?.textContent.includes('百草园'))
  for (let i = 0; i < 4; i++) await u.key('ArrowRight')
  const at = await u.first(), foot = await u.foot()
  ok('翻四页后不在开头', at !== '百1' && at?.startsWith('百'), at)
  await u.shot('page')
  const last = await u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument; let max = 0; for (const p of d.querySelectorAll('p')) for (const r of p.getClientRects()) if (r.left >= -1 && r.left < f.clientWidth) max = Math.max(max, r.bottom); return [max, f.clientHeight] })
  ok('页底没有裁半行', last[0] <= last[1] + 0.5, last)
  // 改字号：回到同一段
  await u.page.locator('.bk-aa').click(); for (let i = 0; i < 5; i++) await u.page.locator('.fk-pop button[aria-label="放大"]').click(); await u.page.waitForTimeout(100)
  const seen = () => u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument, o = []; for (const p of d.querySelectorAll('p')) for (const r of p.getClientRects()) if (r.left >= -1 && r.left < f.clientWidth) o.push(/〔(.+?)〕/.exec(p.textContent)?.[1]); return o })
  ok('字号加大后还在同一段', (await seen()).includes(at), [at, await seen()])
  for (let i = 0; i < 5; i++) await u.page.locator('.fk-pop button[aria-label="缩小"]').click(); await u.page.waitForTimeout(100)
  ok('字号改回来，回到原来那一页', await u.first() === at, [at, await u.first()])
  await u.page.setViewportSize({ width: 900, height: 620 }); await u.page.waitForTimeout(150); ok('窗口变小还在同一段', (await seen()).includes(at), [at, await seen()])
  await u.page.setViewportSize({ width: 1100, height: 760 }); await u.page.waitForTimeout(150); await u.counted(); ok('窗口还原，页码也还原', await u.foot() === foot, [foot, await u.foot(), total])
  // 关掉再开
  await u.page.waitForTimeout(500); await u.ev(() => H.unmount('main')); await u.page.waitForTimeout(100); await u.open(B + '朝花夕拾.epub'); ok('重开回到原处', await u.first() === at, [at, await u.first()])
  await u.ev(() => { H.mount('shelf', 'main') }); await u.page.waitForTimeout(80); ok('书关掉后左栏还是它的目录', await u.page.locator('.bk-row').count() === 3); await u.page.locator('.bk-row', { hasText: '父亲的病' }).click(); await u.page.waitForSelector('.bk-num'); await u.wait(() => document.querySelector('.bk-row[data-on]')?.textContent.includes('父亲的病')); ok('点一条就打开书到那一章', (await u.first())?.startsWith('父'), await u.first()); await u.page.locator('.bk-row', { hasText: '百草园' }).click(); await u.page.waitForTimeout(500)
  ok('翻过页的书变成在读', (await u.rec()).status === 'reading')
  await u.ev(() => H.mount('shelf', 'main')); await u.page.waitForSelector('.bk-nowc'); ok('书架上有「接着读」', (await u.page.locator('.bk-nowc').innerText()).includes('从百草园到三味书屋'), await u.page.locator('.bk-nowc').innerText()); await u.shot('shelf')
  await u.close()
})
T('划线与笔记', async () => {
  const u = await boot({ [B + '朝花夕拾.epub']: BOOK })
  await u.open(B + '朝花夕拾.epub'); await u.page.locator('.bk-row', { hasText: '百草园' }).click(); await u.page.waitForTimeout(150)
  await u.drag('p2', 6, 24); const sel = await u.ev(() => H.sel.text)
  await u.page.locator('.fk-bar [data-id=yellow]').click(); await u.wait(() => H.text('Plugins/books/朝花夕拾.md')?.includes('>'))
  await u.page.waitForTimeout(150); const rec = await u.rec()
  ok('记录里有这一条', rec.marks.length === 1 && rec.marks[0].text === sel && rec.marks[0].chapter === '从百草园到三味书屋' && rec.marks[0].noted === '', rec.marks[0])
  ok('笔记里有这一条', (await u.text(B + '朝花夕拾.md')).includes('## 从百草园到三味书屋\n\n> ' + sel), await u.text(B + '朝花夕拾.md'))
  ok('页面上色', await u.ev(() => { const w = document.querySelector('.bk-frame:not(.bk-quiet)').contentWindow; return w.CSS.highlights.get('bk-yellow')?.size }) === 1); await u.shot('mark')
  await u.drag('p3', 6, 16); await u.page.locator('.fk-bar [data-id=thought]').click(); await u.page.locator('.fk-dialog textarea').fill('我的想法'); await u.page.locator('.fk-dialog button', { hasText: '保存' }).click()
  await u.wait(() => H.text('Plugins/books/朝花夕拾.md')?.includes('我的想法')); ok('右栏有两张卡', await u.page.locator('.bk-note').count() === 2)
  // 点已有的划线改颜色、取消
  await u.page.waitForTimeout(100); const pt = await u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument, t = d.getElementById('p2').firstChild, r = d.createRange(); r.setStart(t, 12); r.setEnd(t, 13); const x = r.getBoundingClientRect(), o = f.getBoundingClientRect(); return [o.left + x.left + 5, o.top + x.top + 8] })
  await u.page.mouse.click(...pt); await u.page.locator('.fk-menu button', { hasText: '绿色' }).click(); await u.page.waitForTimeout(150); ok('改成绿色', (await u.rec()).marks[0].color === 'green')
  const before = await u.text(B + '朝花夕拾.md'); await u.page.mouse.click(...pt); await u.page.locator('.fk-menu button', { hasText: '取消划线' }).click(); await u.page.waitForTimeout(200)
  ok('取消划线后笔记不变', (await u.rec()).marks.length === 1 && await u.text(B + '朝花夕拾.md') === before)
  await u.close()
})
T('记录读不出来就不写', async () => {
  const raw = '{"v":1,"status":"reading","marks":[{"id":"a"'
  const u = await boot({ [B + '朝花夕拾.epub']: BOOK, [B + '.朝花夕拾.epub.book.json']: raw })
  await u.open(B + '朝花夕拾.epub'); for (let i = 0; i < 3; i++) await u.key('ArrowRight'); await u.page.waitForTimeout(300)
  ok('说清楚读不出来', (await u.page.locator('.bk-notice').innerText()).includes('读不出来')); await u.drag('p2', 2, 9).catch(() => {})
  ok('没有划线按钮', await u.page.locator('.fk-bar button').count() === 0); ok('原文件一个字节没动', await u.text(B + '.朝花夕拾.epub.book.json') === raw)
  await u.ev(() => H.mount('shelf', 'main')); await u.page.waitForSelector('.bk-book'); ok('书架照样列出这本', await u.page.locator('.bk-book').count() === 1); await u.close()
})
T('陷阱书', async () => {
  const font = fs.readFileSync(path.join(REPO, 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf'))
  const u = await boot({ [B + '陷阱书.epub']: trapEpub(NET, font) }); hits.length = 0
  await u.open(B + '陷阱书.epub'); await u.page.waitForTimeout(600)
  for (const id of ['#ext', '#js']) await u.ev((q) => document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.querySelector(q).click(), id); await u.page.waitForTimeout(200)
  ok('书里的脚本没跑', await u.ev(() => window.__pwned ?? null) === null); ok('一次请求都没发出去', !hits.length, hits)
  ok('外链先问一句', (await u.ev(() => H.log)).some((x) => x[0] === 'confirm')); ok('内嵌图片画出来了', await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.querySelector('#img img').naturalWidth) === 10)
  const html = await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').srcdoc); ok('留在 HTML 里的外部地址只有外链记号', !html.replace(/data-bk-out="[^"]*"/g, '').includes('127.0.0.1'), html.match(/.{60}127\.0\.0\.1.{20}/g))
  await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.querySelector('#inner').click()); await u.page.waitForTimeout(200); ok('书内链接跳到第二章', (await u.first())?.startsWith('B'), await u.first())
  await u.page.locator('.bk-link', { hasText: '回到原处' }).click(); await u.page.waitForTimeout(200); ok('回到原处', await u.ev(() => !!document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.querySelector('#emb')))
  await u.close()
})
T('加书与空书架', async () => {
  const u = await boot({}); await u.ev(() => H.mount('shelf', 'main')); await u.page.waitForSelector('.empty-state'); ok('空书架说得清', (await u.page.locator('.empty-state').innerText()).includes('拖进来')); await u.shot('empty')
  const drop = (files) => u.ev((files) => { const d = new DataTransfer(); for (const f of files) d.items.add(new File([Uint8Array.from(atob(f.b), (c) => c.charCodeAt(0))], f.name)); document.querySelector('.bk-shelf').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })) }, files.map(([name, b]) => ({ name, b: b64(b) })))
  const enc = makeEpub({ title: '加密书', chapters, encryption: '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></enc:EncryptedData></encryption>' })
  const gbk = Buffer.from('b5dad2bbd5c220bfaacdb70ab0d9b2ddd4b00ab5dab6fed5c220bdd3d7c50ac8fdceb6cae9cedd0a', 'hex')
  await drop([['zh.epub', BOOK], ['加密.epub', enc], ['坏.epub', Buffer.from('not a zip')], ['旧书.txt', gbk], ['x.mobi', Buffer.from('1')], ['图.png', Buffer.from('1')]])
  await u.wait(() => document.querySelectorAll('.bk-book').length === 2); const msgs = (await u.ev(() => H.notes.map((x) => x.m)))
  ok('加密书说是加密', msgs.some((m) => m.includes('《加密》有加密'))); ok('坏文件不说成加密', msgs.some((m) => m.includes('坏') && m.includes('不完整'))); ok('MOBI 说还不支持', msgs.some((m) => m.includes('MOBI'))); ok('别的类型说只读三种', msgs.some((m) => m.includes('图') && m.includes('只读')))
  ok('按书名存进工作文件夹', (await u.ev(() => [...H.fs.keys()])).includes(B + '朝花夕拾.epub')); await drop([['again.epub', BOOK]]); await u.wait(() => H.notes.some((x) => x.m.includes('已经在书架上'))); ok('同一本不加两遍', (await u.ev(() => [...H.fs.keys()].filter((k) => k.endsWith('.epub')).length)) === 1)
  await u.open(B + '旧书.book.txt'); ok('GBK 的 TXT 不乱码', (await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.body.textContent)).includes('百草园')); ok('TXT 认出两章', await u.page.locator('.bk-row').count() === 2)
  // 移走
  await u.ev(() => H.mount('shelf', 'main')); await u.page.locator('.bk-book', { hasText: '朝花夕拾' }).click({ button: 'right' }); await u.page.locator('.fk-menu button', { hasText: '移走' }).click(); await u.page.locator('.fk-dialog button', { hasText: '只从书架' }).click()
  await u.wait(() => document.querySelectorAll('.bk-book').length === 1); ok('只拿掉时文件还在', await u.ev((p) => H.fs.has(p), B + '朝花夕拾.epub')); await u.page.locator('.bk-off .bk-link').click(); await u.page.locator('.bk-offrow button').click(); await u.wait(() => document.querySelectorAll('.bk-book').length === 2); ok('放得回来', true)
  await u.close()
})
T('滚动、专注、搜索、英文', async () => {
  const u = await boot({ [B + '朝花夕拾.epub']: BOOK }, { width: 1700, height: 900 }); await u.open(B + '朝花夕拾.epub'); await u.page.locator('.bk-row', { hasText: '百草园' }).click(); await u.page.waitForTimeout(150); for (let i = 0; i < 2; i++) await u.key('ArrowRight'); const at = await u.first()
  await u.page.locator('button[aria-label="专注"]').click(); await u.page.waitForTimeout(150); const two = await u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), d = f.contentDocument, xs = new Set(); for (const p of d.querySelectorAll('p')) for (const r of p.getClientRects()) if (r.left >= -1 && r.left < f.clientWidth) xs.add(Math.round(r.left / 100)); return { w: f.clientWidth, cols: [...xs], full: document.querySelector('.bk-focus').getBoundingClientRect().width } })
  ok('专注时占满窗口、左右两页', two.full === 1700 && two.w > 1100 && two.cols.length >= 2, two); ok('进专注后还在同一段', await u.ev((at) => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'); return [...f.contentDocument.querySelectorAll('p')].some((p) => p.textContent.includes(`〔${at}〕`) && [...p.getClientRects()].some((r) => r.left >= -1 && r.left < f.clientWidth)) }, at), at); await u.shot('focus')
  await u.key('Escape'); await u.page.waitForTimeout(150); ok('Esc 退出专注，回到原页', await u.first() === at && !await u.page.locator('.bk-focus').count(), [at, await u.first()])
  await u.page.locator('[data-act=search]').click(); await u.page.locator('.fk-pop input').fill('〔父7〕'); await u.page.locator('.bk-hit').first().click(); await u.page.waitForTimeout(250); ok('搜到并跳过去', await u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), p = f.contentDocument.getElementById('p7'); return p.textContent.includes('父7') && [...p.getClientRects()].some((r) => r.left >= -1 && r.left < f.clientWidth) }))
  await u.page.locator('.bk-aa').click(); await u.page.locator('.fk-pop button', { hasText: '滚动' }).click(); await u.page.waitForTimeout(200); ok('滚动模式从同一段接着', await u.ev(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'), r = f.contentDocument.getElementById('p7').getBoundingClientRect(); return r.bottom > 0 && r.top < 200 }))
  await u.key(' '); await u.page.waitForTimeout(150); ok('空格往下滚', await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').contentDocument.documentElement.scrollTop) > 100); await u.page.locator('.fk-pop button', { hasText: '翻页' }).click(); await u.page.locator('.fk-pop button', { hasText: '夜间' }).click(); await u.page.waitForTimeout(150); await u.shot('night')
  await u.ev(() => H.setLocale('en')); ok('切英文跟着变', (await u.page.locator('.bk-foot').innerText()).match(/chapter|\//) && await u.page.locator('button[aria-label="Focus"]').count() === 1, await u.page.locator('.bk-foot').innerText()); ok('英文界面没有漏中文', !/[\u4e00-\u9fff]/.test(await u.page.locator('.bk-rbar').innerText()))
  await u.close()
})
T('改名、换库、换版本', async () => {
  const M = (id, sec, start, text, chapter = '小引') => ({ id, sec, start, end: start + text.length, text, before: '', color: 'yellow', chapter, at: 1, noted: '' })
  const rec = (marks, more = {}) => JSON.stringify({ v: 1, status: 'reading', added: 1, marks, ...more })
  const u = await boot({ [B + '朝花夕拾.epub']: BOOK, [B + '.朝花夕拾.epub.book.json']: rec([M('a', 'OEBPS/text/没有这一节.xhtml', 3, SENT[1].slice(0, 12))]), [B + '坏.epub']: BOOK, [B + '.坏.epub.book.json']: '{坏' })
  await u.open(B + '朝花夕拾.epub'); await u.counted(); await u.page.waitForTimeout(200)
  await u.page.locator('.fk-seg', { hasText: '全书' }).click(); await u.page.locator('.bk-note').first().click(); await u.page.waitForTimeout(200)
  ok('章节文件改了名，划线按原文找回来', await u.ev(() => document.querySelector('.bk-frame:not(.bk-quiet)').contentWindow.CSS.highlights.get('bk-yellow')?.size) === 1)
  await u.page.locator('.bk-row', { hasText: '百草园' }).click(); await u.page.waitForTimeout(150); await u.drag('p2', 6, 24); await u.page.locator('.fk-bar [data-id=yellow]').click(); await u.wait(() => H.text('Plugins/books/朝花夕拾.md')?.includes('>'))
  await u.page.waitForTimeout(100); await u.ev(() => { H.rename('Plugins/books/朝花夕拾.md', 'x/一.md'); H.rename('x/一.md', 'x/二.md') }); await u.page.waitForTimeout(200)
  await u.drag('p3', 6, 16); const two = await u.ev(() => H.sel.text); await u.page.locator('.fk-bar [data-id=yellow]').click(); await u.page.waitForTimeout(300)
  ok('书开着时笔记连改两次名，下一条仍写进同一篇', (await u.text('x/二.md')).includes('> ' + two) && await u.text(B + '朝花夕拾.md') === null, await u.ev(() => [...H.fs.keys()]))
  await u.ev(() => { H.mount('shelf', 'main') }); await u.page.waitForTimeout(100)
  await u.ev(() => { H.rename('Plugins/books/朝花夕拾.epub', 'Plugins/books/新名.epub'); H.rename('Plugins/books/坏.epub', 'Plugins/books/坏2.epub') }); await u.page.waitForTimeout(600)
  ok('书改名，划线和进度都跟过去', (await u.rec(B + '.新名.epub.book.json')).marks.length === 3 && /%/.test(await u.page.locator('.bk-book[data-path$="新名.epub"]').innerText()), await u.page.locator('.bk-wall').innerText()); ok('读不懂的记录原样跟过去，不变成新书', await u.text(B + '.坏2.epub.book.json') === '{坏')
  await u.ev(() => { const k = 'Plugins/books/.新名.epub.book.json', j = JSON.parse(H.text(k)); j.marks[0].note = '新名字下写的'; H.put(k, JSON.stringify(j)); H.rename('Plugins/books/新名.epub', 'Plugins/books/朝花夕拾.epub') }); await u.page.waitForTimeout(300)
  ok('改回旧名：带回来的是最新的记录，旧的那份另存着', (await u.rec()).marks[0].note === '新名字下写的' && await u.ev(() => [...H.fs.keys()].filter((x) => /^Plugins\/books\/\.朝花夕拾\.epub\.book\.\w+\.json$/.test(x)).length) === 1, await u.ev(() => [...H.fs.keys()]))
  await u.ev(() => { H.root = '/w'; for (const k of [...H.fs.keys()]) H.fs.delete(k); H.emit([{ kind: 'vault' }]) }); ok('换智库时书架当场清空', await u.page.locator('.bk-book').count() === 0); await u.page.waitForTimeout(500); ok('新智库是空书架，没有写进旧库的东西', await u.page.locator('.bk-empty').count() === 1 && !(await u.ev(() => H.fs.size)))
  await u.close()
})
T('加书不接手别人的记录', async () => {
  const u = await boot({ [B + '.朝花夕拾.epub.book.json']: JSON.stringify({ v: 1, status: 'done', added: 1, hash: '别的书', marks: [] }) })
  await u.ev(() => H.mount('shelf', 'main')); const [c] = await Promise.all([u.page.waitForEvent('filechooser'), u.page.getByRole('button', { name: '加书' }).first().click()]); await c.setFiles({ name: 'a.epub', mimeType: 'application/epub+zip', buffer: Buffer.from(BOOK) }); await u.page.waitForSelector('.bk-book')
  ok('旧记录原样留着，新书换个名字', JSON.parse(await u.text(B + '.朝花夕拾.epub.book.json')).hash === '别的书' && await u.ev(() => H.fs.has('Plugins/books/朝花夕拾 2.epub')), await u.ev(() => [...H.fs.keys()])); await u.close()
})
fs.mkdirSync(path.join(REPO, '.raw'), { recursive: true })
await Promise.all(Object.entries(suites).filter(([k]) => !ONLY || k.includes(ONLY)).map(([k, f]) => f().catch((e) => ok(k + '（跑到一半断了）', false, String(e?.stack ?? e).split('\n').slice(0, 9).join('\n    ')))))
await browser.close(); srv.close(); console.log(`${n - bad}/${n} 通过`); process.exit(bad ? 1 : 0)
