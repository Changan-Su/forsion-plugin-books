const S = {
  shelf: ['书架', 'Shelf'], books: ['阅读', 'Reading'], toc: ['目录', 'Contents'], marks: ['划线', 'Highlights'],
  continue: ['接着读', 'Continue reading'], all: ['全部', 'All'], want: ['想读', 'Want to read'], reading: ['在读', 'Reading'], done: ['读完', 'Finished'],
  sortRecent: ['最近读过', 'Recently read'], sortAdded: ['最近加入', 'Recently added'], sortTitle: ['书名', 'Title'], sortBy: ['排序', 'Sort by'],
  add: ['加书', 'Add books'], search: ['搜索', 'Search'], searchShelf: ['搜书名和作者', 'Search titles and authors'],
  emptyTitle: ['书架还是空的', 'Your shelf is empty'], emptyLine: ['把 EPUB、TXT 或 PDF 拖进来，就能在这里读', 'Drop in an EPUB, TXT or PDF to read it here'],
  noMatch: ['没有符合的书', 'No matching books'], nMarks: ['{n} 条划线', '{n} highlights'], nMark1: ['1 条划线', '1 highlight'],
  open: ['打开', 'Open'], openNote: ['打开笔记', 'Open note'], reveal: ['在文件夹中显示', 'Show in folder'], remove: ['从书架移走…', 'Remove…'], status: ['状态', 'Status'],
  removeTitle: ['从书架移走《{t}》？', 'Remove “{t}” from the shelf?'], removeBody: ['只从书架拿掉的话，书的文件、划线和笔记都留着。连文件一起删，书进回收站，划线记录和笔记仍然留着。', 'Taking it off the shelf keeps the file, highlights and note. Deleting the file moves the book to the recycle bin; the highlights and note stay.'],
  removeOnly: ['只从书架拿掉', 'Take off the shelf'], removeFile: ['连文件一起删', 'Delete the file too'], cancel: ['取消', 'Cancel'],
  offShelf: ['已拿掉 {n} 本', '{n} taken off the shelf'], putBack: ['放回书架', 'Put back'],
  adding: ['正在加书…', 'Adding…'], added: ['加了 {n} 本书', 'Added {n} books'], added1: ['《{t}》加进书架了', 'Added “{t}”'], again: ['《{t}》已经在书架上', '“{t}” is already on the shelf'], back: ['《{t}》放回书架了', '“{t}” is back on the shelf'],
  errEncrypted: ['《{t}》有加密，打不开。Apple Books、Kindle 这类商店买的书大多这样。', '“{t}” is encrypted and can’t be opened. Most books bought from stores such as Apple Books or Kindle are.'],
  errDamaged: ['《{t}》打不开，文件可能不完整。', '“{t}” can’t be opened. The file may be incomplete.'], errEmpty: ['《{t}》里没有能读的内容。', '“{t}” has nothing to read in it.'],
  errType: ['《{t}》加不进来：这里只读 EPUB、TXT 和 PDF。', '“{t}” can’t be added. Only EPUB, TXT and PDF work here.'], errMobi: ['《{t}》加不进来：现在还不支持 MOBI 和 AZW3。', '“{t}” can’t be added. MOBI and AZW3 aren’t supported yet.'],
  errRead: ['《{t}》读不出来。', '“{t}” can’t be read.'], errSave: ['《{t}》没能存进智库，看看磁盘空间和文件夹权限，再加一次', '“{t}” wasn’t saved to your vault. Check disk space and folder permissions, then add it again'], errChange: ['《{t}》没改成，文件可能正被占用，稍后再试', '“{t}” wasn’t changed. The file may be in use; try again in a moment'], recLost: ['《{t}》改名后，划线记录没跟过来。改回原来的名字就能找回', 'The highlights of “{t}” didn’t follow its new name. Change the name back to restore them'], errHuge: ['《{t}》太大了，单本最多 {n} MB', '“{t}” is too large. The limit is {n} MB per book'],
  big: ['《{t}》有 {n} MB。云同步的单文件上限看会员档位，最多 50 MB；超了的话这本书只留在这台电脑，划线和笔记照常同步。', '“{t}” is {n} MB. The cloud sync file limit depends on your plan, 50 MB at most. Above it the book stays on this computer; highlights and notes still sync.'],
  noVault: ['先打开一个本机智库，书才有地方放', 'Open a local vault first, so books have a place to live'], noVaultLine: ['在线智库暂时不支持。', 'Online vaults aren’t supported yet.'],
  loading: ['正在打开…', 'Opening…'], missing: ['找不到这本书的文件', 'This book’s file is missing'], retry: ['重试', 'Try again'],
  chapterLeft: ['本章还有 {n} 页', '{n} pages left in this chapter'], chapterLeft1: ['本章还有 1 页', '1 page left in this chapter'], chapterEnd: ['本章最后一页', 'Last page of this chapter'],
  part: ['第 {n} 部分', 'Part {n}'], start: ['开头', 'Beginning'],
  focus: ['专注', 'Focus'], unfocus: ['退出专注（Esc）', 'Leave focus (Esc)'], type: ['字体和排版', 'Text and layout'], more: ['更多', 'More'],
  font: ['字体', 'Font'], fSong: ['宋体', 'Serif'], fHei: ['黑体', 'Sans'], fKai: ['楷体', 'Kai'], fBook: ['原书', 'Original'],
  size: ['字号', 'Size'], line: ['行距', 'Line spacing'], lTight: ['紧', 'Tight'], lMid: ['适中', 'Medium'], lLoose: ['松', 'Loose'], flow: ['翻阅', 'Reading mode'], paged: ['翻页', 'Pages'], scroll: ['滚动', 'Scroll'],
  bg: ['底色', 'Background'], bgTheme: ['跟随主题', 'Theme'], bgPaper: ['纸黄', 'Sepia'], bgNight: ['夜间', 'Night'], smaller: ['缩小', 'Smaller'], larger: ['放大', 'Larger'],
  searchBook: ['在书里搜索', 'Search in this book'], noHit: ['没有找到', 'No results'], hits: ['{n} 处', '{n} results'], hitsMore: ['只列前 {n} 处', 'First {n} results'],
  yellow: ['黄色', 'Yellow'], red: ['红色', 'Red'], green: ['绿色', 'Green'], blue: ['蓝色', 'Blue'], thought: ['写想法', 'Add a thought'], editThought: ['改想法', 'Edit thought'], copy: ['复制', 'Copy'], unmark: ['取消划线', 'Remove highlight'],
  thoughtPh: ['写下你的想法', 'Write your thought'], save: ['保存', 'Save'],
  noMarks: ['还没有划线', 'No highlights yet'], noMarksLine: ['读书时选中一段文字，就能划线或写想法', 'Select text while reading to highlight it or add a thought'],
  noBook: ['打开一本书，目录会显示在这里', 'Open a book to see its contents here'], noBookMarks: ['打开一本书，划线会显示在这里', 'Open a book to see its highlights here'], noToc: ['这本书没有目录', 'This book has no table of contents'],
  finish: ['读完这本了吗？', 'Finished this book?'], markDone: ['标成读完', 'Mark as finished'], notYet: ['还没有', 'Not yet'],
  recBad: ['这本书的划线记录读不出来。为了不盖掉原来的，先不能划线。', 'This book’s highlights can’t be read. Highlighting is off so nothing gets overwritten.'], recNewer: ['这本书的划线记录是更新版本的「电子书阅读」写的，先更新插件再划线。', 'These highlights were saved by a newer version of Ebook Reader. Update the plugin to highlight.'],
  markFail: ['划线没存下来，请再试一次。', 'The highlight wasn’t saved. Please try again.'], noteFail: ['划线已经记下，但暂时写不进笔记，下次打开这本书会再写。', 'The highlight is saved, but the note couldn’t be written. It will be added next time you open this book.'],
  noteGone: ['找不到《{t}》的笔记，划线先记在书里。', 'The note for “{t}” is missing. Highlights are kept with the book.'], noteNew: ['新建一篇', 'Create a new one'], noNote: ['第一次划线时会建一篇笔记', 'A note is created with your first highlight'],
  lostMark: ['书里找不到这段原文了', 'This passage is no longer in the book'], outTitle: ['在浏览器里打开这个链接？', 'Open this link in your browser?'], next: ['下一章', 'Next chapter'], prev: ['上一章', 'Previous chapter'],
  goBack: ['回到原处', 'Go back'], percent: ['{n}%', '{n}%'], chapterMarks: ['本章 {n}', 'This chapter ({n})'], bookMarks: ['全书 {n}', 'All ({n})'],
  cmdOpen: ['阅读：加书', 'Reading: Add books'], needNewer: ['「电子书阅读」需要更新版本的 Forsion 桌面版。', 'Ebook Reader needs a newer version of Forsion for desktop.'],
} as const
export type Key = keyof typeof S
export const locale = (): 'zh' | 'en' => ctx.getLocale?.() ?? 'zh'
export function t(k: Key, v?: Record<string, string | number>): string {
  const s: string = S[k][locale() === 'en' ? 1 : 0]
  return v ? s.replace(/\{(\w+)\}/g, (m, n: string) => String(v[n] ?? m)) : s
}
