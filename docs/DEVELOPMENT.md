# 开发与发布

面向维护者。只修改汇报内容时，看 [使用指南](USAGE.md) 即可。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `HIT-HTML.html` | 唯一的模板：页面、`CONFIG`、`NOTES` 和底图在这里修改，样式与脚本由构建写入 |
| `src/` | 样式和工作台脚本的可读源码 |
| `tools/` | 构建脚本、Windows 启动器源码、预览截图脚本 |
| `tests/` | 自动测试 |
| `dist/` | 构建得到的下载文件，不提交 |

所有风格共用一份页面、样式和脚本，只有第一行 `data-cover` 的值不同，因此不要为某种风格单独提交一份 HTML。

`HIT-HTML.html` 的文件名和位置不要改动：在线预览、下载链接和外部工作流都直接读取 `main` 分支根目录下的这个文件。

## 构建与测试

```bash
python tools/build_html.py      # 由 src/ 重新生成 HTML 中的样式与脚本
python tools/build_release.py   # 生成 dist/：每种风格一个 HTML，加一个 CMD
npm ci && npm test              # 不需要浏览器的测试
npm run test:layout             # 长题目、多章节在每种风格下的排版
npm run test:theme              # 按 T 切换风格，含双屏同步
npm run test:print              # PDF 导出
npm run test:deck               # 拖入启动器的汇报；test:offline 测试 CMD 损坏后的恢复
npm run screenshots             # 更新 README 预览图
```

- 需要浏览器的测试默认使用 Playwright 的 Chromium；设置 `HIT_CHROME_CHANNEL=chrome` 可改用已安装的 Chrome。启动器测试需要 PowerShell。
- `src/` 中的文件不能写注释，说明请写在 `HIT-HTML.html` 中。
- `package-lock.json` 必须用公共 registry 生成：`npm install --package-lock-only --registry=https://registry.npmjs.org`。

## 增加一种风格

1. 在 `src/deck.css` 中参照 `:root[data-cover=light]` 增加一组变量。浅色版就是只换颜色的例子，不需要新底图。
2. 需要新底图时，参照红色版，在 `HIT-HTML.html` 的封面、`<template id="contents-art">` 和结束页各加一个 `<svg class="blueprint-art art-名称">`，并在 `src/deck.css` 中控制显示。
3. 把取值和中文名称加到 `HIT-HTML.html` 第一段脚本的 `THEMES`（按 `T` 时按这里的顺序切换），并加到 `tools/build_release.py` 的 `STYLES`，以及 `tests/layout-fit.cjs`。
4. 在 README 的风格表中加上预览图和下载链接。`npm test` 会核对下载链接与构建结果是否一致。

下载文件名只用英文字母、数字和连字符：GitHub 会改写发布文件名中的其他字符。

## 发布版本

推送到 `main` 只运行测试并更新在线预览，不会发布。发布步骤：

1. 修改 `HIT-HTML.html` 中 `<meta name="version">` 和开头注释里的版本号，新建 `docs/RELEASE_v<版本号>.md`，合并到 `main`。
2. 在 GitHub 的 Actions 页面选择 **Publish Release**，点击 **Run workflow**。流程会重新测试、构建并上传全部下载文件，设为最新版本，最后更新 README 预览图。

已经发布的版本不会被覆盖：版本号没有修改时，流程会停止并提示。确实需要替换同一版本的文件时，运行前勾选 `replace`。
