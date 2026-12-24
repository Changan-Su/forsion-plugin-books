# 电子书阅读（Ebook Reader）

在 Forsion 里管书、读书。支持 EPUB 和 TXT，PDF 放得上书架、点开交给 Better PDF（没装用内置阅读器）。

## 怎么用

- **加书**：打开左侧的「阅读」，点「加书」选文件，或把文件拖到书架上。书复制一份进智库里的插件工作文件夹（缺省 `Plugins/books/`），原文件不动。TXT 存成 `书名.book.txt`，智库里别的 `.txt` 不受影响。
- **读**：点封面打开。左右方向键、空格、点页面两侧翻页；「Aa」调字体、字号、行距、翻页或滚动、底色；「专注」收起两侧，窗口够宽时摊开两页，Esc 退出。
- **划线**：选中文字挑颜色或写想法，也可以问 Tangu、翻译、朗读。第一次划线时为这本书建一篇笔记，之后的加在对应章节末尾。
- **移走**：缺省只从书架上拿掉，文件和笔记都留着，在书架底部能放回来。选「连文件删除」时书进废纸篓，笔记仍然留着。

单本上限：EPUB、PDF 500 MB，TXT 50 MB。加密的书打不开，加书时会说明是加密，不是文件坏了。MOBI、AZW3、听书、时长统计和手机版都还没有。

## 数据放在哪

| 内容 | 位置 | 跟着智库同步 |
|---|---|---|
| 书 | 工作文件夹 | 单个文件超过同步上限时跳过，留在本机（见下） |
| 笔记 | 工作文件夹里的 `书名.md`，能改名、能搬走 | 会 |
| 书的状态和划线位置 | 书旁边的隐藏文件 `.<书文件名>.book.json` | 同步范围里开了「隐藏文件」才会 |
| 读到哪、排版设置、封面缓存 | 插件数据文件夹 | 不会，只记这台电脑 |

同步的单文件上限按账户档位是 5 / 10 / 500 MB，同步通道另有 50 MB 的上限。插件问不到档位，也问不到同步开没开，所以加一本大书时只提示规则。

隐藏文件没同步过去时，另一台电脑上书和笔记都在，书里看不到划线颜色，状态回到「想读」。

## 写盘的规矩

- 笔记只插入：新划线放在本章末尾，已有的字一个不改。取消划线、改颜色都不动笔记。
- 写之前按版本号核对。笔记正开着打字、或别的窗口刚改过时，重读最新内容再插，最多试 8 次。
- 笔记或记录读不出来、不是 UTF-8、版本更新、形状不对时，一个字节都不写，并告诉用户。
- 工作文件夹里已有同名 `.md` 时，换个名字另建，不往用户的笔记里写。
- 书文件删了、旁边的记录还在时，加回同一本书就接着用；内容不同的书换个名字存，不接手旧划线。
- 书或笔记在 Forsion 里改名、搬走，记录跟着走。在访达里改名跟不到。
- 换了智库，还没写完的都停下，不写进新库的同名文件。
- 划线先存记录、再写笔记。笔记没写成时划线留着，标记为「还没进笔记」，可以重试。

## 怎么渲染

书页放在 `srcdoc` 内嵌页里，`sandbox` 只给 `allow-same-origin`（不给脚本），里面再加一层 `default-src 'none'` 的 CSP。进内嵌页之前先清洗：脚本、事件属性、内嵌页、表单、外部地址全部去掉。图片用 `blob:`，字体用 `data:`（宿主的 `font-src` 不放行 `blob:`）。

EPUB 解析和分页是自己写的：epub.js 和 foliate-js 的内嵌页用 `blob:` 地址，被宿主的 `frame-src` 拦下。分页用 CSS 多栏，划线用 CSS Custom Highlight API 上色，不改书的 DOM。

位置记成「第几节 + 节内第几个字」，划线另存原文。书换了版本、对不上时按原文和前文在全书里找回，找不到就不画，划线和笔记都还在。

## 验证

前五项在动工前做，后两项在成品上做。2026-12-24，隔离的 Forsion 2.15.12 真窗口，界面缩放 110%。

| 验证 | 结果 |
|---|---|
| 禁脚本、不联网 | 通过。带内外脚本、`onerror`、远程图、`@import`、`meta refresh`、内嵌页和表单的书：脚本执行 0 次，联网 0 次。去掉清洗和内层 CSP 后，同一台服务器收到 11 种请求，说明计数有效 |
| `.epub` 由插件打开 | 通过。`registerFileType` 认领 `.epub` 和 `.book.txt`，书架固定后书开在旁边的标签页，仍在同一个 Space |
| 同步 | 用 Extend 的扫描函数跑过，没有用真账号实测。单文件上限见上。隐藏文件只在同步范围开了「隐藏文件」时上传：新建的绑定缺省开，早先建的缺省关 |
| 大书 | 通过。67 MB、40 张大图的 EPUB：打开到首章 150 ms，换章 35–66 ms，翻页中位 8.4 ms、最慢 10.2 ms |
| 边打字边追加 | 通过。笔记开着连续打字，期间追加 3 条，打的字和 3 条都在（`node test/ui.cjs type` 可重跑）。只验了现在的笔记编辑器；带旧格式标记的老笔记由旧编辑器整篇保存，没有验过，插件自己建的笔记不会是这种 |
| PDF 交给 Better PDF | 通过。同时装着 Better PDF 0.1.17：从书架点开 PDF 由它打开，关掉后回到书架，左栏目录、右栏划线照旧。开着 PDF 时右栏由宿主切到 Tangu 对话，划线那一栏还在旁边的标签里（`node test/ui.cjs pdf`） |
| 英文界面 | 通过。空书架、书架、阅读页、「Aa」、菜单、对话框都没有漏翻的中文；只有过长的书名和章节名会省略（`node test/ui.cjs en`） |

## 开发

```bash
npm install
npm run check                        # 类型检查 + 打包 main.js + 单测
node test/web.mjs [--shots]          # 快速台架：无界面 Chromium + 假宿主，约 7 秒
node test/ui.cjs [main|look|note|type|pdf|en]  # 真界面台架：隔离的 Forsion，要先占 GUI 锁
npm run check:host                   # 和 Genesis 检出里的真类型核对 src/host.ts
sh install.sh dev                    # 装进 ~/.forsion-dev
```

`main.js` 是提交进仓的产物，改了 `src/` 要重新 `npm run build`。两个台架用 `GENESIS_DESKTOP` 指定 desktop 检出，缺省用同级的 `Forsion-Genesis/desktop`。

台架里按住拖选要走 CDP 的 `Input.dispatchMouseEvent`。Playwright 的 `page.mouse` 按着键移动时会往每个内嵌页注入脚本等回应，禁了脚本的书页不会回，命令就一直挂着。

## English

Ebook Reader keeps EPUB, TXT and PDF files on a shelf and opens EPUB and TXT for reading inside Forsion. PDFs open in Better PDF, or the built-in viewer.

- **Add**: open Reading on the left and choose Add books, or drop files on the shelf. A copy goes into the plugin's folder in your vault (`Plugins/books/` by default).
- **Read**: arrow keys, Space, or a click near either edge turns the page. Aa changes font, size, line spacing, paging and background. Focus hides both sides and shows two pages when the window is wide enough.
- **Highlight**: select text and pick a color or write a thought. The first highlight creates a note for the book; later ones are added at the end of their chapter. What you write in the note is never changed.
- **Remove**: takes the book off the shelf and keeps the file and note, unless you choose to delete the file too.

Your place in each book and the text settings stay on this computer. Status and highlight positions are stored in a hidden file next to the book, which syncs only when hidden files are included in the vault's sync scope. Encrypted books can't be opened. MOBI and AZW3 aren't supported.
