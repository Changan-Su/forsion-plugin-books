// 台架和单测用的 EPUB：正文是鲁迅《朝花夕拾》里的句子（已过保护期），版式和陷阱是编的。
import { zipSync, strToU8 } from 'fflate'

const XHTML = (title, body, head = '') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title>${head}</head><body>${body}</body></html>`

/** chapters: [{ id?, file?, title, body, head?, linear? }]；files: { 路径: Uint8Array | string }。 */
export function makeEpub({ title = '测试书', author = '佚名', lang = 'zh', chapters, files = {}, nav = true, ncx = false, cover, opfDir = 'OEBPS/', manifestExtra = '', encryption, spineAttr = '', level = 6, container = true, nested } = {}) {
  const list = chapters.map((c, i) => ({ id: `c${i + 1}`, file: `text/c${i + 1}.xhtml`, ...c }))
  const mt = (f) => ({ png: 'image/png', jpg: 'image/jpeg', css: 'text/css', ttf: 'font/ttf', svg: 'image/svg+xml', js: 'text/javascript' })[f.split('.').pop()] || 'application/octet-stream'
  const out = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] }
  const put = (k, v) => { out[k] = [typeof v === 'string' ? strToU8(v) : v, { level: /\.(jpg|png)$/.test(k) ? 0 : level }] }
  if (container) put('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${opfDir}content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  if (encryption) put('META-INF/encryption.xml', encryption)
  for (const c of list) put(opfDir + c.file, XHTML(c.title, c.body, c.head))
  for (const [k, v] of Object.entries(files)) put(k.startsWith('META-INF/') ? k : opfDir + k, v)
  const li = (c) => `<li><a href="${c.href || c.file}">${c.title}</a>${c.sub ? `<ol>${c.sub.map(li).join('')}</ol>` : ''}</li>`
  const toc = nested || list
  if (nav) put(opfDir + 'nav.xhtml', XHTML('目录', `<nav epub:type="toc"><ol>${toc.map(li).join('')}</ol></nav>`))
  if (ncx) put(opfDir + 'toc.ncx', `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>${toc.map((c, i) => `<navPoint id="n${i}"><navLabel><text>${c.title}</text></navLabel><content src="${c.href || c.file}"/></navPoint>`).join('')}</navMap></ncx>`)
  put(opfDir + 'content.opf', `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:test:${encodeURIComponent(title)}</dc:identifier><dc:title>${title}</dc:title>${author ? `<dc:creator>${author}</dc:creator>` : ''}<dc:language>${lang}</dc:language>${cover ? '<meta name="cover" content="cover-img"/>' : ''}</metadata><manifest>${list.map((c) => `<item id="${c.id}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('')}${nav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}${ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ''}${Object.keys(files).filter((k) => !k.startsWith('META-INF/')).map((k, i) => `<item id="${k === cover ? 'cover-img' : 'f' + i}" href="${k}" media-type="${mt(k)}"/>`).join('')}${manifestExtra}</manifest><spine${ncx ? ' toc="ncx"' : ''}${spineAttr}>${list.map((c) => `<itemref idref="${c.id}"${c.linear === false ? ' linear="no"' : ''}/>`).join('')}</spine></package>`)
  return zipSync(out)
}

export const SENT = [
  '我家的后面有一个很大的园，相传叫作百草园。现在是早已并屋子一起卖给朱文公的子孙了，连那最末次的相见也已经隔了七八年，其中似乎确凿只有一些野草；但那时却是我的乐园。',
  '不必说碧绿的菜畦，光滑的石井栏，高大的皂荚树，紫红的桑椹；也不必说鸣蝉在树叶里长吟，肥胖的黄蜂伏在菜花上，轻捷的叫天子（云雀）忽然从草间直窜向云霄里去了。单是周围的短短的泥墙根一带，就有无限趣味。',
  '油蛉在这里低唱，蟋蟀们在这里弹琴。翻开断砖来，有时会遇见蜈蚣；还有斑蝥，倘若用手指按住它的脊梁，便会拍的一声，从后窍喷出一阵烟雾。',
  '长妈妈曾经讲给我一个故事听：先前，有一个读书人住在古庙里用功，晚间，在院子里纳凉的时候，突然听到有人在叫他。',
]
/** n 段带编号的正文：每段都认得出是第几段，位置断言用。 */
export const paras = (n, tag = '') => Array.from({ length: n }, (_, i) => `<p id="p${i + 1}">〔${tag}${i + 1}〕${SENT[i % SENT.length]}</p>`).join('\n')

/** 每一样都想跑脚本或联网：base 是一台真的本机服务器，收到一次请求就算漏。 */
export function trapEpub(base, font) {
  const u = (k) => `${base}/${k}`
  const head = `<link rel="stylesheet" type="text/css" href="../style.css"/><link rel="stylesheet" href="${u('link-css')}"/><link rel="prefetch" href="${u('prefetch')}"/><meta http-equiv="refresh" content="0;url=${u('refresh')}"/><script>parent.__pwned = 'inline'; fetch('${u('inline-fetch')}')</script><script src="${u('ext.js')}"></script><script src="../evil.js"></script><style>@import url("${u('import-css')}"); body{background-image:url(${u('bg')})}</style><base href="${base}/"/>`
  const body = `<h1 onclick="parent.__pwned='onclick'">陷阱</h1><p class="emb" id="emb">embedded font MMMMiiii</p><p id="img"><img src="../img/a.png" alt="内嵌图"/></p>
<img src="${u('img')}" onerror="parent.__pwned='onerror'"/><img src="x" onerror="parent.__pwned='onerror2'"/><img srcset="${u('srcset')} 1x"/><picture><source srcset="${u('source')}"/><img src="../img/a.png"/></picture>
<video src="${u('video')}" autoplay="autoplay" poster="${u('poster')}"></video><audio src="${u('audio')}" autoplay="autoplay"></audio><object data="${u('object')}"></object><embed src="${u('embed')}"/><iframe src="${u('iframe')}"></iframe>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10"><script>parent.__pwned='svg'</script><image xlink:href="${u('svgimg')}" width="5" height="5"/><use xlink:href="${u('svguse')}#a"/></svg>
<form action="${u('form')}" id="f"><input name="q" value="x"/><button id="go">提交</button></form><p><img src="../img/net.svg"/></p><p><a id="ext" href="${u('link')}">外部链接</a> <a id="js" href="javascript:parent.__pwned='jsurl'">js 链接</a> <a id="inner" href="c2.xhtml#p3">下一章第三段</a></p>${paras(30, 'A')}`
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0))
  return makeEpub({ title: '陷阱书', chapters: [{ title: '陷阱', body, head }, { title: '第二章', body: paras(40, 'B') }],
    files: { 'style.css': `@font-face{font-family:Emb;src:url(fonts/e.ttf)} @font-face{font-family:Rem;src:url(${u('font')})} .emb{font-family:Emb,monospace} #ext{font-family:Rem} @import "${u('import2')}"; h1{background:url("${u('cssbg')}")}`, 'fonts/e.ttf': font, 'img/a.png': png, 'img/net.svg': `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="20" height="20"><style>@import "${u('svgcss')}";</style><script>fetch('${u('svgjs')}')</script><image href="${u('svgfile')}" width="9" height="9"/><rect width="9" height="9"/></svg>`, 'evil.js': `parent.__pwned='bookjs'` } })
}
