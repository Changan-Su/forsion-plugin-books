// 电子书阅读：入口。宿主把打包好的 main.js 当 setup 跑一次；默认导出的是停用时的清理。
import css from './style.css'
import { t } from './i18n'
import { follow, positions, resetCovers } from './library'
import { loadLook } from './look'
import { mountMarks, mountToc } from './panels'
import { Reader } from './reader'
import { mountShelf, pickFiles } from './shelf'
import { session } from './session'
import { followNote } from './notepath'

ctx.addStyle(css)
void loadLook()
ctx.registerView({ id: 'shelf', title: { zh: '书架', en: 'Shelf' }, icon: 'book-open', layout: { minWidth: 420 }, mount: mountShelf })
ctx.registerView({ id: 'toc', title: { zh: '目录', en: 'Contents' }, icon: 'bulleted-list', mount: mountToc })
ctx.registerView({ id: 'marks', title: { zh: '划线', en: 'Highlights' }, icon: 'highlight', mount: mountMarks })
ctx.registerFileType({ id: 'book', extensions: ['.epub', '.book.txt'], icon: 'book-open', mount: (el, file) => { const r = new Reader(el, file.filePath); return () => r.dispose() } })
ctx.registerCommand({ id: 'books.add', title: () => t('cmdOpen'), keywords: 'book epub txt pdf 书 加书 jiashu', run: pickFiles })
/** 事件一批一批排队跟：连着改两次名，第二次要等第一次的记录搬完。 */
let following: Promise<unknown> = Promise.resolve()
const off = ctx.app.onVaultEvent?.((events) => {
  if (events.some((e) => e.kind === 'vault')) { session.reset(); resetCovers(); return }
  following = following.then(() => follow(events)).then(() => { for (const e of events) if (e.kind === 'rename' && e.from) session.forget(e.from) }).then(() => followNote(events)).catch((e) => console.warn('[books] rename', e)) })

export default (): void => { off?.(); void positions.flush() }
