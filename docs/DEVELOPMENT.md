# 开发与发布

面向维护者。只修改汇报内容时，看 [使用指南](USAGE.md) 即可。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `HIT-HTML.html` | 唯一的模板：页面、`CONFIG`、`NOTES` 和底图在这里修改，样式与脚本由构建写入 |
| `src/` | 样式和放映脚本的源码，决定内容怎么显示、怎么操作 |
| `tools/` | 构建脚本、Windows 启动器源码、配图脚本 |
| `tests/` | 自动测试 |
| `dist/` | 构建得到的下载文件，不提交 |

所有风格都在这一份 HTML 里，用哪一种由第一行 `data-cover` 的值决定，因此不要为某种风格单独提交或发布一份 HTML。

`HIT-HTML.html` 的文件名和位置不要改动：在线预览、下载链接和构建脚本都使用它。

## 源码

`src/` 不含汇报内容，每页的文字、图片、章节和讲稿都在 `HIT-HTML.html` 里。

| 文件 | 作用 |
| --- | --- |
| `src/deck.css` | 画布、各种版式和三种风格 |
| `src/deck-workbench.js` | 翻页、目录、顶栏与底栏、切换与保存风格、讲稿与计时、双屏同步和换屏 |
| `src/deck-presenter.css` | 演讲者工作台和幻灯片总览的界面 |

修改后运行 `python tools/build_html.py`，三个文件压缩后写入 `HIT-HTML.html`。注释和变量名只留在源码里，不会增加 HTML 的大小。不要直接修改 HTML 中压缩过的部分：下次构建会覆盖，测试也会检查两边是否一致。

## 构建与测试

```bash
npm ci                          # 第一次使用前安装工具，需要 Node.js 22 或更新的版本
python tools/build_html.py      # 由 src/ 重新生成 HTML 中的样式与脚本
python tools/build_release.py   # 生成 dist/：一个 HTML 和一个 CMD
npm test                        # 不需要浏览器的测试
npm run test:layout             # 长题目、多章节在每种风格下的排版
npm run test:theme              # 切换风格（含双屏同步）和保存风格
npm run test:keys               # 在放映窗口按 Esc、Q 结束放映，工作台里用滚轮翻页
npm run test:bars               # 顶栏和底栏：点击跳转、进度、居中，控制栏不挡文字，总览选好页面后关闭，翻页按键和按键提示的写法
npm run test:pages              # 内容页：字号、栏宽、图片比例，长文字和旧版内容页
npm run test:print              # PDF 导出
npm run test:deck               # 拖入启动器的汇报；test:offline 测试 CMD 损坏后的恢复
npm run screenshots             # 更新文档里的截图，见“配图”
```

- 需要浏览器的测试默认使用 Playwright 的 Chromium；设置 `HIT_CHROME_CHANNEL=chrome` 可改用已安装的 Chrome。启动器测试需要 PowerShell。
- 单独测试某个函数时，用 `tests/source-functions.cjs` 按名称或小节标题从 `src/deck-workbench.js` 取出；HTML 里的名称是缩短过的。
- `package-lock.json` 必须用公共 registry 生成：`npm install --package-lock-only --registry=https://registry.npmjs.org`。

## 控制文件大小

HTML 169.7 KB，CMD 109.1 KB；测试的上限是 170 KB 和 112 KB。修改时注意下面几点，文件就不会慢慢变大：

- 校徽、校名和底图只在 `HIT-HTML.html` 的 `#hit-artwork` 里存一份，页面用 `<use href="#…">` 引用。
- 等宽的竖条用描边画（`stroke-width` 是条宽），不要每条写一个矩形。
- 底栏的水波和红绸由脚本在打开时画出，不存图形数据，各页同样用 `<use>` 引用。
- 校徽和校名的坐标放大成整数，由外层的 `transform` 缩回原来的大小，轮廓与原图完全一致。
- 注释写在 `src/`，不会进入 HTML。

CMD 由 `tools/package_local.py` 生成。样式、脚本、图形和工作台压缩成一段，放在文件最后一行，原来的位置用 `<!--HIT-1-->` 这样的编号注释代替；页面文字、`CONFIG` 和 `NOTES` 保持原样。启动器把拖入的 HTML 另存为 CMD 时，也按这个格式写入，两边使用的表达式必须一致，构建时会检查。

## 内容页

第 3 到 7 页共用一套规范，`tests/content-pages.cjs` 会检查。增加版式或修改样式时照这几条来：

| 项目 | 规范 |
| --- | --- |
| 顺序 | 首句、三栏内容、结论条，高 80、624、80，间隔 28。正文区 1760 × 840，左右各留 80 |
| 网格 | 三栏各宽 560，栏间 40；需要更宽时占两栏，1160。卡片里的文字从 120 起，与封面、目录对齐 |
| 字号 | 标题、首句和结论 44，其余文字 36，注释 28；数字当图用时 88。小标题和正文一样大，用粗体和主题色区分 |
| 图片 | 都是 3 : 2，证件照 5 : 7；同一行的图片一样高 |
| 卡片 | 圆角 5，阴影只有一种。结论条只有圆角 |
| 颜色 | 标题栏用主题色，关键词用红色，每张卡片一处 |

- 卡片是 `.nsfc-card`：标题栏、图片、文字自上而下。`.nsfc-wide` 占两栏，`.nsfc-tall` 占两行，`.nsfc-row` 把标题竖写在左边。外层加 `.nsfc-steps`，两栏之间就有一个箭头。
- 圆角和阴影写在 `--round`、`--round-in`（减去 2px 边线）和 `--shadow` 里。箭头要伸到卡片外面，所以卡片不能加 `overflow:hidden`；贴着卡片四角的标题栏、图片和底边，要自己加上圆角。
- 技术路线页的三栏用 `.nsfc-even` 逐行对齐，靠的是 subgrid。浏览器不支持时，三张图各自变矮，文字不会重叠。图片下面的内容都要放进 `.nsfc-text`，放在外面会和别的内容叠在一起。
- 关键证据页的 (a)(b)(c) 是计数器：`.nsfc-panels` 给图注编号，`.nsfc-abc` 给右边的小标题编号。
- 标题栏是完整的长方形，四边都是原来的底色。右边是封面上的主楼，画在 `.nsfc-card>h3:after` 里，图在 `--hall`：蓝色的两种风格是竖条，红色版是带窗的金色实体，颜色与各自的封面相同。
- 封面的图直接缩到 64px 宽，竖条会糊成一片，所以 `--hall` 是另画的：外形和比例不变，竖条合并成宽 2px、间距 3px，正好落在像素上，五角星放大一半。封面的主楼改了样子或颜色，这里也要改；`npm run test:pages` 会比对两者的轮廓和颜色。
- 主楼是浮动的：标题太长、旁边放不下时，它落到下一行，被标题栏的 `overflow:hidden` 裁掉，不会压到字。
- 文字太长时图片变矮，靠的是图片位的 `min-height:0`：它是卡片里唯一可以缩小的东西。给图片位写死高度，文字就会伸到卡片外面。
- 颜色只用变量。`--bar` 是标题栏渐变的亮端，`--key` 是关键词，`--tint` 是浅底，`--tint-line` 是卡片的边线，`--line` 是经历的连线，`--note` 是注释，`--mark` 是五角星，`--hall` 是标题栏里的主楼；红色版另有一组值。
- `src/deck.css` 最后一段“从 v1.4.2 及更早版本复制来的内容页”只给旧页面用。旧页面的样例在 `tests/fixtures/`。
- 改动版式后，除了跑测试，还要导出一份 PDF 看一眼：绝对定位的浅底在屏幕上正常，导出后可能盖住整页；阴影在 PDF 里是位图，太重会发脏。

## 顶栏、底栏和按键提示

- 顶栏和底栏来自 `HIT-HTML.html` 的 `<template id="brand-header">` 和 `<template id="brand-footer">`，只加在内容页上。底栏里校训、章节名和页码的位置，`src/deck.css` 和 `src/deck-workbench.js` 的“顶栏与底栏”一节各写了一次，要一起改。
- 进度条在文字下面低、在两段文字之间高，波峰就是章节的分界。章节名和标题的字号按字数估算，不能用测量：演讲者窗口里页面是隐藏的，量出来是 0。
- 界面里提到按键时，写成“功能 + 按键”，按键放在 `<kbd>` 里，脚本里用 `keyCap()`；苹果电脑上 `Ctrl` 会换成 `⌘`。放映控制栏只写翻页的 `<` 和 `>`，其余按钮和风格提示条不写按键。
- 工作台底部的 `∧` 和 `∨` 是把 `<` 和 `>` 的按键框转 90°（`.turned`）：字体里的 `∧` `∨` 比 `<` `>` 大一圈，排在一起不齐。
- 控制栏在每一页的位置都相同，翻页时不跳动。位置由内容页决定：它高 40px，放进结论文字和章节名之间的空隙，中线离页面底边 84px；1280 × 720 以上的窗口里两边都不挡。改了结论条、底栏或控制栏的高度，这个数要跟着改。
- 带按键的按钮，脚本改文字时只改第一个文字节点，否则按键会丢。
- 界面上的按钮用鼠标点过之后不留焦点，总览选好页面后焦点也不回到打开它的按钮，否则接着按空格会再点一次，而不是翻页。增加新的界面区域时，把它加进 `src/deck-workbench.js` 里那条 `mousedown` 规则。

## 增加一种风格

1. 在 `src/deck.css` 中参照 `:root[data-cover=light]` 增加一组变量。浅色版就是只换颜色的例子，不需要新底图。
2. 需要新底图时，参照红色版，把图形加到 `HIT-HTML.html` 的 `#hit-artwork`，在封面、`<template id="contents-art">` 和结束页各加一个引用它的 `<svg class="blueprint-art art-名称">`，在 `<template id="brand-footer">` 的 `.footer-art` 里加一组 `<g class="art-名称">`，并在 `src/deck.css` 中控制显示。
3. 把取值和中文名称加到 `HIT-HTML.html` 第一段脚本的 `THEMES`（按 `T` 时按这里的顺序切换），并加到 `tests/layout-fit.cjs`。取值以小写字母开头，只用小写字母、数字和连字符。
4. 在 README 加上在线预览链接，`npm test` 会检查；把取值加到 `tools/take_screenshots.cjs` 的 `styles`，三种风格的对照图会多出一列。

## 风格怎样保存

选好的风格只写在文件里，不使用浏览器存储，这样文件拷到别的电脑也不变。保存时只改 `data-cover` 的值。

| 操作 | 由谁写入 |
| --- | --- |
| 用启动器放映时切换 | 页面向 `/theme/<取值>` 发送 POST，由 `tools/local/Start-Presentation.ps1` 的 `Save-PresentationStyle` 改写正在放映的文件，其他字节原样写回 |
| 用启动器放映时另存 | 页面向 `/save-as/<取值>` 发送 POST，由 `Save-PresentationAs` 弹出系统的“另存为”窗口，写出新的 CMD：前面是原样的启动器，后面是正在放映的汇报 |
| 其他情况另存 | 页面用浏览器的另存为对话框（`showSaveFilePicker`）写入整份 HTML；浏览器不支持时改为下载 |

启动器只接受来源为本机放映地址的请求。双屏放映时只由工作台写入。在放映窗口按 `Esc` 或 `Q` 结束放映时，页面向 `/quit` 发送 POST，检查方式相同。

由浏览器另存时要注意两点：

- 用户确认替换后，浏览器会立刻清空原文件，所以全部内容必须在打开对话框之前备好，写入失败时改为下载。
- 直接打开的 HTML 读不到自己的源文件，内容来自 `HIT-HTML.html` 最后一段脚本开头的 `pageMarkup`。在它之前运行的脚本不能修改页面，否则改动会写进新文件。
- 另存的文件除风格外要与原文件逐字节相同。浏览器会改写一部分写法，`sourceMarkup` 负责改回来；模板里的 `hidden` 和 `disabled` 要写成 `hidden=""`、`disabled=""`。写法不一致时，`tests/save-style.cjs` 会指出位置。

测试见 `tests/theme-switch.cjs`、`tests/save-style.cjs`（页面）和 `tests/launcher-deck.cjs`、`tests/local-launcher.cjs`（启动器）。保存窗口无法自动测试：页面测试用替身代替，启动器测试用环境变量 `HIT_PRESENTATION_SAVE_FOLDER` 指定保存的文件夹。改动这一部分后，在 Windows 上用 Chrome 或 Edge 手动另存、覆盖各一次。

## 配图

README、使用指南和发布说明里的图都在 `docs/screenshots/`。文件名带 `-phone` 的给手机看，由 README 里的 `<picture>` 按窗口宽度选用。

| 文件 | 内容 | 怎样更新 |
| --- | --- | --- |
| `pages`、`presenter`、`styles` | 六页一览、演讲者工作台、三种风格对照 | `npm run screenshots`，发布时也会自动更新 |
| `hero` | README 首图 | `python tools/build_hero.py`，改了底图、颜色或图上的文字才需要运行 |

截图里的汇报《冰为什么这么滑》不是另一份模板，由 `tools/example_deck.cjs` 在 `HIT-HTML.html` 上填好内容得到。运行 `node tools/example_deck.cjs 示例.html` 可以生成一份，用浏览器打开查看。模板的占位文字改动后，截图脚本会报错并列出对不上的几条，照新文字修改 `tools/example_deck.cjs` 即可。

## 发布版本

推送到 `main` 只运行测试。下载文件和在线预览都在发布时更新，两者始终是同一版。发布步骤：

1. 修改 `HIT-HTML.html` 中 `<meta name="version">` 和开头注释里的版本号，新建 `docs/RELEASE_v<版本号>.md`，合并到 `main`。发布说明里可以放图，写成 `<img src="screenshots/文件名" width="800" alt="说明">`，发布时会自动换成固定在这一版的完整地址。
2. 在 GitHub 的 Actions 页面选择 **Publish Release**，点击 **Run workflow**。流程会重新测试，更新截图，把通过测试的下载文件设为最新版本，再更新在线预览。

已经发布的版本不会被覆盖：版本号没有修改时，流程会停止并提示。确实需要替换同一版本的文件时，运行前勾选 `replace`。

在线预览由发布流程部署，仓库的 Settings → Pages 中，Source 必须是 **GitHub Actions**。这项设置只需要改一次；没有改时，流程会在发布前停止并提示。
