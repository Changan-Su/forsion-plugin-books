/**
 * 真界面台架：隔离的 Forsion（临时 home + 临时智库）里装真的插件，用真鼠标走一遍
 * 加书 → 打开 → 翻页 → 划线 → 笔记里有这一条 → 重开回到原处。
 *   GENESIS_DESKTOP=<已构建的 desktop 检出> node test/ui.cjs [main|look|note|type|pdf|en]
 * look 多拍暗色和另一套配色、多走一遍 PDF；note 只验笔记开着刚打完字就去划线，两边都在。
 * type 用插件自己的追加函数，在笔记里连续打字的同时追加三条。
 * pdf 同时装上 Better PDF（同级目录的 forsion-plugin-pdf-reader），PDF 点开、关掉、再回书架；en 用英文界面走一遍，找漏翻的中文和被截断的字。
 * 截图写进 .raw/，每条结果同时写进 .raw/ui-<模式>.txt。要占 GUI 锁，在 Forsion 仓里用
 * .claude/skills/forsion-demo/scripts/locked-run.cjs 跑。
 */
const fs = require('fs'), path = require('path')
const REPO = path.join(__dirname, '..'), RAW = path.join(REPO, '.raw'), MODE = process.argv[2] || 'main'
const { open } = require(path.join(REPO, '../../.claude/skills/forsion-demo/scripts/shoot-lib.cjs'))
fs.mkdirSync(RAW, { recursive: true })
const LOG = path.join(RAW, `ui-${MODE}.txt`); fs.writeFileSync(LOG, '')
const TITLE = '.amx-title-input:visible'
const DONE = Symbol('done')
let bad = 0, S = null
const say = (l) => { fs.appendFileSync(LOG, l + '\n'); console.log(l) }
const ok = (n, c, d = '') => { if (!c) bad++; say(`${c ? 'PASS' : 'FAIL'}  ${n}${d === '' ? '' : '  | ' + (typeof d === 'string' ? d : JSON.stringify(d))}`) }
const until = async (f, ms = 8000) => { const end = Date.now() + ms; for (;;) { try { const v = await f(); if (v) return v } catch { /* 还没好 */ } if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 80)) } }
setTimeout(() => { say('FAIL  总超时 100 秒'); try { S?.app.process().kill('SIGKILL') } catch { /* 已经没了 */ } process.exit(3) }, 100_000).unref()

const pdf = () => { const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 420]/Contents 4 0 R>>', '<</Length 62>>\nstream\n0.2 0.4 0.3 rg 0 0 300 420 re f 0.9 0.8 0.6 rg 60 300 180 60 re f  \nendstream'], at = []; let s = '%PDF-1.4\n'; objs.forEach((o, i) => { at.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n` }); const x = s.length; return s + `xref\n0 5\n0000000000 65535 f \n${at.map((a) => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size 5/Root 1 0 R>>\nstartxref\n${x}\n%%EOF` }

;(async () => {
  const { makeEpub, paras } = await import('./make-epub.mjs')
  const src = path.join(RAW, 'src-books'); fs.rmSync(src, { recursive: true, force: true }); fs.mkdirSync(src, { recursive: true })
  const chapters = [{ title: '小引', body: `<h1>小引</h1>${paras(6, '引')}` }, { title: '从百草园到三味书屋', body: `<h1>从百草园到三味书屋</h1>${paras(60, '百')}` }, { title: '父亲的病', body: `<h1>父亲的病</h1>${paras(20, '父')}` }]
  const put = (n, b) => { fs.writeFileSync(path.join(src, n), b); return path.join(src, n) }
  const book = put('朝花夕拾.epub', makeEpub({ title: '朝花夕拾', author: '鲁迅', chapters }))
  const others = [['浮生六记', '沈复'], ['Walden', 'Henry David Thoreau'], ['人间词话', '王国维'], ['呐喊', '鲁迅'], ['世说新语', '刘义庆'], ['Pride and Prejudice', 'Jane Austen'], ['徐霞客游记', '徐弘祖'], ['梦溪笔谈', '沈括']].map(([title, author]) => put(title + '.epub', makeEpub({ title, author, chapters })))
  others.push(put('背影.txt', `第一章 背影\n${'我与父亲不相见已二年余了，我最不能忘记的是他的背影。\n'.repeat(60)}`))
  let vault
  const seed = (x) => {
    vault = x.vault
    const d = path.join(x.home, 'plugins/books'); fs.mkdirSync(d, { recursive: true })
    for (const f of ['manifest.json', 'main.js', 'icon.png']) fs.copyFileSync(path.join(REPO, f), path.join(d, f))
    fs.cpSync(path.join(REPO, 'spaces'), path.join(d, 'spaces'), { recursive: true })
    if (MODE === 'pdf') {
      const from = path.join(REPO, '../forsion-plugin-pdf-reader'), q = path.join(x.home, 'plugins/pdf-reader'); fs.mkdirSync(q, { recursive: true })
      for (const f of ['manifest.json', 'main.js', 'icon.png']) fs.copyFileSync(path.join(from, f), path.join(q, f))
    }
    if (MODE === 'type') {
      const q = path.join(x.home, 'plugins/books-type'); fs.mkdirSync(q, { recursive: true }); fs.writeFileSync(path.join(q, 'main.js'), probe)
      fs.writeFileSync(path.join(q, 'manifest.json'), JSON.stringify({ id: 'books-type', name: '打字台架', version: '0.0.1', apiVersion: 1, minAppVersion: '2.13.0', main: 'main.js', description: 'x' }))
      fs.mkdirSync(path.join(vault, 'Plugins/books'), { recursive: true }); fs.writeFileSync(path.join(vault, 'Plugins/books/笔记.md'), '## 甲\n\n> 旧\n\n## 乙\n\n我的话\n')
    }
  }
  const probe = MODE === 'type' && (await require('esbuild').build({ stdin: { contents: "import { writeEntry } from './src/note'; window.__append = (p, e) => writeEntry(ctx.app, p, e, ['甲', '乙']); window.__open = (p) => ctx.app.openNote(p)", resolveDir: REPO, loader: 'ts' }, bundle: true, format: 'iife', write: false })).outputFiles[0].text
  const s = S = await open({ dir: REPO, tag: `books-${MODE}`, space: 'amadeus', beforeLaunch: seed, settle: 900, ...(MODE === 'en' ? { storage: { tangu_locale: 'en' } } : {}) })
  const { win } = s, logs = []; win.setDefaultTimeout(8000); win.on('console', (m) => { if (/error|warning/.test(m.type())) logs.push(m.text().slice(0, 300)) })
  const cdp = await win.context().newCDPSession(win)
  const P = (n) => path.join(vault, 'Plugins/books', n)
  const mouse = async (x, y, X = x, Y = y) => { const ev = (type, x, y, buttons) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 }); await ev('mouseMoved', x, y, 0); await ev('mousePressed', x, y, 1); if (X !== x || Y !== y) for (let i = 1; i <= 5; i++) await ev('mouseMoved', x + (X - x) * i / 5, y + (Y - y) * i / 5, 1); await ev('mouseReleased', X, Y, 0) }
  const add = async (files) => { const [c] = await Promise.all([win.waitForEvent('filechooser'), win.getByRole('button', { name: '加书' }).first().click()]); await c.setFiles(files) }
  const frame = 'const f = document.querySelector(".bk-frame:not(.bk-quiet)"), d = f.contentDocument, o = f.getBoundingClientRect(), k = o.width / f.clientWidth;'
  const seen = () => win.evaluate(`(() => { ${frame} const s = new Set(); for (const p of d.querySelectorAll('p')) for (const r of p.getClientRects()) if (r.left >= -1 && r.left < f.clientWidth && r.bottom > 0 && r.top < f.clientHeight) s.add(/〔(.+?)〕/.exec(p.textContent)?.[1]); return [...s] })()`)
  // 某段第 a 到第 b 个字在窗口里的起止坐标（含界面缩放）
  const span = (id, a, b) => win.evaluate(`(() => { ${frame} const t = d.getElementById(${JSON.stringify(id)}).firstChild, at = (i) => { const r = d.createRange(); r.setStart(t, i); r.setEnd(t, i + 1); const x = r.getBoundingClientRect(); return [o.left + x.left * k, o.top + (x.top + x.height / 2) * k, x.width * k] }; const s = at(${a}), e = at(${b - 1}); return [s[0] + 1, s[1], e[0] + e[2] - 1, e[1]] })()`)
  const num = () => win.locator('.bk-num').innerText()
  const shelfTab = () => win.locator('.dv-tab', { hasText: '书架' }).first().click()
  await until(() => win.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return !!e?.closest('#root') }), 10000) // 启动画面退场
  try {
    if (MODE === 'type') {
      const N = 'Plugins/books/笔记.md', keys = 'abcdefghijklmnopqrstuvwxyz0123456789'; await until(() => win.evaluate(() => !!window.__open)); await win.evaluate((n) => window.__open(n), N)
      const ed = win.locator('[contenteditable="true"]:visible').last(); await until(async () => (await ed.innerText()).includes('我的话')); await ed.click(); await win.keyboard.press('Meta+ArrowDown')
      const res = [], typing = (async () => { for (const c of keys + keys) { await win.keyboard.type(c); await s.sleep(45) } })()
      for (const q of ['划线一', '划线二', '划线三']) { await s.sleep(700); res.push(await win.evaluate(([n, q]) => window.__append(n, { chapter: '甲', quote: q }), [N, q])) }
      await typing; await s.sleep(2500); const disk = fs.readFileSync(P('笔记.md'), 'utf8'), shown = await ed.innerText()
      ok('连续打字期间追加三条都写成了', res.every((r) => r.ok && r.wrote), res); ok('盘上：打的字和三条都在', [keys + keys, '> 旧', '> 划线一', '> 划线二', '> 划线三', '我的话'].every((x) => disk.includes(x)), disk); ok('编辑器里也都在', [keys + keys, '划线一', '划线二', '划线三'].every((x) => shown.includes(x)), shown); throw DONE
    }
    if (MODE === 'pdf') {
      ok('左侧有「阅读」', await s.enterSpace('books')); await add([book, put('植物名实图考.pdf', pdf())]); await until(async () => await win.locator('.bk-book').count() === 2)
      await win.locator('.bk-book', { hasText: '朝花夕拾' }).click(); await win.waitForSelector('.bk-num'); await win.keyboard.press('ArrowRight'); await s.sleep(600)
      const sides = () => win.evaluate(() => ({ rows: document.querySelectorAll('.bk-row').length, notes: /还没有划线/.test(document.body.innerText), tabs: [...document.querySelectorAll('.dv-tab')].map((x) => x.textContent).filter(Boolean) })), before = await sides()
      await shelfTab(); const card = win.locator('.bk-book', { hasText: '植物名实图考' }); await card.click()
      ok('PDF 由 Better PDF 打开', await until(() => win.locator('.pr-root canvas').count(), 15000), await win.evaluate(() => [...document.querySelectorAll('.pr-root')].map((x) => x.className))); await s.sleep(900); await s.shot('ui-betterpdf')
      ok('开着 PDF 时左栏还是书的目录', (await sides()).rows === before.rows, await sides()) // 右栏由宿主切到对话，划线那一栏还在旁边
      say('NOTE  把窗口撑高的：' + JSON.stringify(await win.evaluate(() => { const r = document.documentElement; return { sh: r.scrollHeight, ch: r.clientHeight, body: [document.body.scrollHeight, document.body.clientHeight], tall: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().bottom > innerHeight + 4 && !e.closest('.pr-root, .dv-shell, #root')).map((e) => e.tagName + '#' + e.id + '.' + e.className + ' ' + Math.round(e.getBoundingClientRect().bottom)).slice(0, 8) } })))
      const tab = win.locator('.dv-tab', { hasText: '植物名实图考' }).first(); await tab.hover(); await tab.locator('button, .dv-default-tab-action, [aria-label*="关闭"]').first().click()
      ok('关掉 PDF 标签', await until(async () => await win.locator('.pr-root').count() === 0)); await shelfTab(); await win.locator('.bk-shelf').waitFor(); await s.sleep(400); const after = await sides()
      ok('回到书架，两栏照旧', after.rows === 3 && after.notes === before.notes && await win.locator('.bk-book').count() === 2, after); await s.shot('ui-afterpdf')
      await win.locator('.bk-row', { hasText: '父亲的病' }).click(); ok('点左栏目录回到书里那一章', await until(async () => (await seen()).some((x) => x?.startsWith('父')))); ok('没有页面报错', !s.errors.length, s.errors.slice(0, 3)); throw DONE
    }
    if (MODE === 'en') {
      // 书名和正文全是英文，界面上出现的任何汉字都是漏翻。截断 = 单行裁掉的字；书名和作者允许省略号，单独列出来看。
      const scan = async (where) => {
        const x = await win.evaluate(() => {
          const roots = [...document.querySelectorAll('.bk, .bk-side, .bk-notes, .ui-popover, .ctx-menu, [role=menu], [role=dialog], [data-testid="selection-bar"], .toast, [class*="toast"], .empty-state, .dv-tab')], han = new Set(), cut = new Set()
          for (const root of roots) for (const e of [root, ...root.querySelectorAll('*')]) {
            const box = e.getBoundingClientRect(); if (!box.width || !box.height || e.tagName === 'IFRAME') continue
            const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim()
            for (const s of [own, e.getAttribute('title'), e.getAttribute('aria-label'), e.getAttribute('placeholder')]) if (s && /[\u3400-\u9fff]/.test(s)) han.add(s)
            if ((own || e.tagName === 'INPUT') && getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) cut.add((e.className || e.tagName) + ': ' + (own || e.placeholder))
          }
          const g = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), rgb = (c) => { g.clearRect(0, 0, 1, 1); g.fillStyle = c; g.fillRect(0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data] }
          const lum = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0), dim = []
          for (const b of document.querySelectorAll('.bk .btn, .empty-state button')) { const s = getComputedStyle(b), bg = rgb(s.backgroundColor); if (bg[3] < 250 || !b.innerText.trim() || b.disabled) continue; const [x, y] = [lum(rgb(s.color)), lum(bg)].sort((m, n) => n - m), k = (x + 0.05) / (y + 0.05); if (k < 4.5) dim.push(b.innerText.trim() + ' ' + k.toFixed(1)) }
          return { han: [...han], cut: [...cut], dim }
        }); ok(`${where}：没有漏翻的中文`, !x.han.length, x.han); ok(`${where}：按钮上的字看得清`, !x.dim.length, x.dim); say(`NOTE  ${where} 被省略的：${JSON.stringify(x.cut)}`)
      }
      const body = (n) => Array.from({ length: n }, (_, i) => `<p id="e${i + 1}">${i + 1}. When I wrote the following pages, or rather the bulk of them, I lived alone, in the woods, a mile from any neighbor, in a house which I had built myself.</p>`).join('')
      const eng = (title, author) => put(title + '.epub', makeEpub({ title, author, lang: 'en', chapters: [{ title: 'Economy', body: `<h1>Economy</h1>${body(30)}` }, { title: 'Where I Lived, and What I Lived For', body: `<h1>Where I Lived, and What I Lived For</h1>${body(30)}` }] }))
      const list = [eng('Walden', 'Henry David Thoreau'), eng('Emma', 'Jane Austen'), eng('The Life and Strange Surprizing Adventures of Robinson Crusoe', 'Daniel Defoe')]
      ok('左侧有「Reading」', await s.enterSpace('books')); await until(() => win.locator('.bk-empty').count()); await s.shot('en-empty'); await scan('空书架')
      const [c] = await Promise.all([win.waitForEvent('filechooser'), win.getByRole('button', { name: 'Add books' }).first().click()]); await c.setFiles(list); await until(async () => await win.locator('.bk-book').count() === 3); await s.sleep(500); await scan('加完书的书架')
      await win.locator('.bk-book', { hasText: 'Emma' }).click({ button: 'right' }); await s.sleep(400); await scan('书的右键菜单'); await s.shot('en-menu', { park: false }); await win.getByText('Remove…', { exact: true }).click(); await s.sleep(500); await scan('移走对话框'); await s.shot('en-remove', { park: false }); await win.getByRole('button', { name: 'Cancel' }).click()
      await win.locator('.bk-book', { hasText: 'Walden' }).click(); await win.waitForSelector('.bk-num'); await s.sleep(900); await scan('阅读页，还没划线'); await win.keyboard.press('ArrowRight'); await s.sleep(300)
      const id = await win.evaluate(`(() => { ${frame} for (const p of d.querySelectorAll('p')) { const r = p.getClientRects()[0]; if (r && r.left >= -2 && r.left < f.clientWidth && r.top > 120) return p.id } })()`)
      await mouse(...await span(id, 4, 30)); await s.sleep(500); await scan('划线条'); await s.shot('en-select', { park: false }); await win.getByRole('button', { name: /yellow/i }).first().click(); ok('划线进了笔记', await until(() => fs.readFileSync(P('Walden.md'), 'utf8').includes('> '))); await s.sleep(400); await scan('阅读页，有划线'); await s.shot('en-read')
      await win.locator('.bk-aa').click(); await until(() => win.locator('.bk-look:visible').count(), 3000); await s.sleep(300); await scan('Aa'); await s.shot('en-aa', { park: false }); await win.keyboard.press('Escape')
      await win.getByRole('button', { name: 'More', exact: true }).first().click(); await s.sleep(400); await scan('更多菜单'); await win.keyboard.press('Escape')
      await win.locator('.bk-rbar').getByRole('button', { name: 'Focus' }).click(); await s.sleep(600); await scan('专注'); await win.keyboard.press('Escape'); await s.sleep(300)
      await win.locator('.dv-tab', { hasText: 'Shelf' }).first().click(); await s.sleep(500); await scan('书架，有接着读'); await s.shot('en-shelf'); await win.locator('.bk-note').first().click(); ok('停在书架上点划线卡片，回到书里那一处', await until(() => win.evaluate(() => { const f = document.querySelector('.bk-frame:not(.bk-quiet)'); return f?.clientWidth > 0 && [...f.contentWindow.CSS.highlights.values()].some((h) => [...h].some((r) => { const b = r.getBoundingClientRect(); return b.width > 0 && b.left >= -2 && b.left < f.clientWidth })) }))); ok('没有页面报错', !s.errors.length, s.errors.slice(0, 3)); throw DONE
    }
    ok('左侧有「阅读」', await s.enterSpace('books'))
    ok('空书架只有一句话和「加书」', await until(() => win.locator('.bk-empty').count()), await win.locator('.bk-empty').innerText()); await s.shot('ui-empty')
    await add([book]); ok('选文件加书：封面出现', await until(() => win.locator('.bk-book', { hasText: '朝花夕拾' }).count()))
    ok('复制进智库，原文件还在', fs.existsSync(P('朝花夕拾.epub')) && fs.existsSync(book))
    const r = await win.locator('.bk-shelf').boundingBox(), data = { items: [], files: others, dragOperationsMask: 1 }
    await cdp.send('Input.dispatchDragEvent', { type: 'dragEnter', x: r.x + 300, y: r.y + 300, data }); await cdp.send('Input.dispatchDragEvent', { type: 'dragOver', x: r.x + 300, y: r.y + 300, data })
    ok('拖到书架上铺淡主题色', await win.locator('.bk-dropping').count() === 1); await s.shot('ui-drop', { park: false })
    await cdp.send('Input.dispatchDragEvent', { type: 'drop', x: r.x + 300, y: r.y + 300, data }); ok('拖进来的都上架', await until(async () => await win.locator('.bk-book').count() === 10), await win.locator('.bk-book').count())
    ok('TXT 存成 .book.txt', fs.existsSync(P('背影.book.txt')))

    await win.locator('.bk-book', { hasText: '朝花夕拾' }).click(); await win.waitForSelector('.bk-num')
    ok('书开成新标签页，书架还在', await until(() => win.evaluate(() => { const t = [...document.querySelectorAll('.dv-tab')].map((x) => x.textContent); return t.some((x) => x.includes('书架')) && t.some((x) => x.includes('朝花夕拾')) })), await win.locator('.dv-tab').allInnerTexts())
    ok('左边是目录，右边是划线', await until(async () => await win.locator('.bk-row').count() === 3 && /还没有划线/.test(await win.locator('body').innerText())))
    await win.locator('.bk-row', { hasText: '百草园' }).click(); await until(async () => (await seen()).includes('百1'))
    const before = await seen(); await win.keyboard.press('ArrowRight'); await win.keyboard.press('Space'); await s.sleep(250); const at = await seen(); ok('方向键和空格翻页', !at.includes('百1') && before.includes('百1'), at)
    const o = await win.locator('.bk-stage').boundingBox(); await mouse(o.x + o.width - 20, o.y + o.height / 2); await s.sleep(250); const at2 = await seen(); ok('点页面右侧翻页', at2[0] !== at[0], at2); await mouse(o.x + 20, o.y + o.height / 2); await s.sleep(250); ok('点左侧翻回来', String(await seen()) === String(at))

    const id = await win.evaluate(`(() => { ${frame} for (const p of d.querySelectorAll('p')) { const r = p.getClientRects()[0]; if (r && r.left >= -2 && r.left < f.clientWidth && r.top > 120) return p.id } })()`)
    const q = await span(id, 6, 20); await mouse(...q); await win.waitForSelector('.bk-stage ~ *, .fk-bar, [class*="annot"]', { timeout: 1000 }).catch(() => {}); await s.sleep(350)
    const picked = await win.evaluate(`(() => { ${frame} return d.getSelection().toString() })()`); ok('拖选到字', picked.length === 14, picked); await s.shot('ui-select', { park: false })
    const yellow = win.getByRole('button', { name: /黄/ }).first(), yb = await yellow.boundingBox().catch(() => null); ok('划线条贴着选区（界面 110%）', !!yb && Math.abs(yb.y - q[1]) < 110 && yb.x > o.x - 60 && yb.x < o.x + o.width, { yb, q }); await yellow.click()
    const note = P('朝花夕拾.md'); ok('笔记里有这一条', await until(() => fs.readFileSync(note, 'utf8').includes('> ' + picked)), fs.existsSync(note) ? fs.readFileSync(note, 'utf8') : '没有笔记'); ok('加在对应章节下', fs.readFileSync(note, 'utf8').includes('## 从百草园到三味书屋'))
    ok('右边多一张卡片', await until(() => win.locator('.bk-notes').first().innerText().then((x) => x.includes(picked)))); await s.shot('ui-read')
    if (MODE === 'note') {
      await win.locator('.bk-rbar').getByRole('button', { name: '更多' }).click(); await win.getByText('打开笔记', { exact: true }).click()
      const ed = win.locator('[contenteditable="true"]:visible').last(); await ed.waitFor(); await until(async () => (await ed.innerText()).includes(picked)); await ed.click(); await win.keyboard.press('Meta+ArrowDown'); await win.keyboard.type('我刚写的一句')
      await win.locator('.dv-tab', { hasText: '朝花夕拾' }).first().click(); await win.waitForSelector('.bk-num'); await s.sleep(120)
      const q2 = await span(id, 24, 34); await mouse(...q2); await s.sleep(250); const two = await win.evaluate(`(() => { ${frame} return d.getSelection().toString() })()`); await win.getByRole('button', { name: /绿/ }).first().click()
      ok('刚打的字和新划线都在盘上', await until(() => { const x = fs.readFileSync(note, 'utf8'); return two && x.includes('我刚写的一句') && x.includes('> ' + two) && x.includes('> ' + picked) }), fs.readFileSync(note, 'utf8')); await s.sleep(2500)
      const disk = fs.readFileSync(note, 'utf8'); ok('过一会儿也没被编辑器写回去盖掉', disk.includes('我刚写的一句') && disk.includes('> ' + two), disk)
      // 在笔记里改标题 = 改文件名：真宿主的改名事件要跟得上
      await win.locator('.dv-tab', { hasText: '朝花夕拾' }).nth(1).click(); await s.sleep(400); const title = win.locator(TITLE).last(); await title.click(); await win.keyboard.press('Meta+a'); await win.keyboard.type('读书笔记'); await win.keyboard.press('Enter')
      const moved = P('读书笔记.md'), found = await until(() => fs.existsSync(moved)); ok('笔记改了名', found, fs.readdirSync(P('')))
      await until(() => JSON.parse(fs.readFileSync(P('.朝花夕拾.epub.book.json'), 'utf8')).note.endsWith('读书笔记.md')); ok('书的记录跟到新名字', JSON.parse(fs.readFileSync(P('.朝花夕拾.epub.book.json'), 'utf8')).note === 'Plugins/books/读书笔记.md', JSON.parse(fs.readFileSync(P('.朝花夕拾.epub.book.json'), 'utf8')).note)
      await win.locator('.dv-tab', { hasText: '朝花夕拾' }).first().click(); await win.waitForSelector('.bk-num'); await s.sleep(200); const q3 = await span(id, 36, 42); await mouse(...q3); await s.sleep(250); const three = await win.evaluate(`(() => { ${frame} return d.getSelection().toString() })()`); await win.getByRole('button', { name: /蓝/ }).first().click()
      ok('下一条划线写进改名后的笔记', await until(() => three && fs.readFileSync(moved, 'utf8').includes('> ' + three)) && !fs.existsSync(note), fs.readFileSync(moved, 'utf8')); throw DONE
    }
    const page = await seen(), n0 = await num()

    await s.sleep(500); await win.locator('.dv-tab', { hasText: '朝花夕拾' }).first().locator('button, .dv-default-tab-action, [aria-label*="关闭"]').first().click(); ok('关掉标签页', await until(async () => await win.locator('.bk-frame').count() === 0)); await shelfTab(); ok('书关掉后两栏还是最近读的那本', await win.locator('.bk-row').count() === 3 && (await win.locator('.bk-notes').first().innerText()).includes(picked)); ok('书架上有「接着读」', await until(() => win.locator('.bk-nowc').count())); await s.shot('ui-shelf')
    if (MODE === 'look') {
      await s.themes('ui-shelf')
      await add([put('植物名实图考.pdf', pdf())]); ok('PDF 用第一页当封面、带角标', await until(async () => { const c = win.locator('.bk-book', { hasText: '植物名实图考' }); return /PDF/.test(await c.innerText()) && await c.evaluate((e) => !!e.querySelector('img') || [...e.querySelectorAll('*')].some((x) => getComputedStyle(x).backgroundImage.includes('url('))) })); await s.shot('ui-pdf')
      await win.locator('.bk-book', { hasText: '植物名实图考' }).click(); ok('PDF 点开交给能看 PDF 的视图', await until(async () => (await win.locator('.dv-tab').allInnerTexts()).some((x) => x.includes('植物名实图考')) && await win.locator('canvas').count() > 0)); await shelfTab(); await until(() => win.locator('.bk-nowc').count())
    }
    await win.locator('.bk-nowc').first().click(); await win.waitForSelector('.bk-num'); await s.sleep(500); ok('重开回到原处', String(await seen()) === String(page), [page, await seen(), n0, await num()])
    ok('划线还在书上', await win.evaluate(`(() => { ${frame} return [...f.contentWindow.CSS.highlights.values()].reduce((n, h) => n + h.size, 0) })()`) > 0)
    if (MODE === 'look') await s.themes('ui-read')

    await win.getByRole('button', { name: '专注' }).first().click(); await s.sleep(700); const w = await win.evaluate(() => { const r = document.querySelector('.bk-focus').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight] }); ok('专注盖满窗口', w[0] <= 1 && Math.abs(w[2] - w[4]) < 2, w); await s.shot('ui-focus')
    await win.keyboard.press('Escape'); await s.sleep(400); ok('Esc 退出专注，还在原处', await win.locator('.bk-focus').count() === 0 && (await seen()).some((x) => page.includes(x)), await seen())
    await win.locator('.bk-aa').click(); ok('「Aa」弹层出来了', await until(() => win.locator('.bk-look:visible').count(), 3000), logs.slice(-4)); await s.shot('ui-aa', { park: false }); await win.keyboard.press('Escape')
    ok('没有页面报错', !s.errors.length, s.errors.slice(0, 3))
  } catch (e) { if (e !== DONE) { bad++; say('FAIL  ' + String(e?.stack ?? e).slice(0, 900)); await s.shot('ui-fail').catch(() => {}) } } finally { await s.done() }
  say(bad ? `${bad} 条没过` : '全部通过'); process.exit(bad ? 1 : 0)
})().catch((e) => { say('FAIL  ' + e.stack); process.exit(1) })
