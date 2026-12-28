<div align="center">

# HIT-PowerPoint-html

**哈尔滨工业大学学术汇报 HTML 模板**

一个 HTML 文件就是一份汇报：浏览器打开即可离线放映，支持双屏、讲稿和计时。

[![GitHub Release](https://img.shields.io/github/v/release/DSQsqblxhq/HIT-PowerPoint-html)](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/releases)
[![License](https://img.shields.io/github/license/DSQsqblxhq/HIT-PowerPoint-html)](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/blob/main/LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/pulls)
[![GitHub Stars](https://img.shields.io/github/stars/DSQsqblxhq/HIT-PowerPoint-html?style=social)](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/stargazers)

本项目为个人整理，非哈尔滨工业大学官方发布。

</div>

## 选择风格

<table>
  <tr>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html#/0">
        <img src="docs/screenshots/cover-tech.webp" alt="科技版封面，蓝色底，波形升起成为主楼" width="320">
      </a>
      <br>
      <b>科技版（默认）</b>
      <br>
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html">在线预览</a>
    </td>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=light#/0">
        <img src="docs/screenshots/cover-light.webp" alt="浅色版封面，白色底，蓝色波形与主楼" width="320">
      </a>
      <br>
      <b>浅色版</b>
      <br>
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=light">在线预览</a>
    </td>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=red#/0">
        <img src="docs/screenshots/cover-red.webp" alt="红色版封面，红色底，金色主楼与红绸" width="320">
      </a>
      <br>
      <b>红色版</b>
      <br>
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=red">在线预览</a>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html#/1">
        <img src="docs/screenshots/contents-tech.webp" alt="科技版目录页，波形亮到第二章" width="320">
      </a>
      <br>
      <sub>目录页：波形亮到当前章节</sub>
    </td>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=light#/1">
        <img src="docs/screenshots/contents-light.webp" alt="浅色版目录页，波形亮到第二章" width="320">
      </a>
      <br>
      <sub>目录页：波形亮到当前章节</sub>
    </td>
    <td align="center" width="33%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=red#/1">
        <img src="docs/screenshots/contents-red.webp" alt="红色版目录页，红绸亮到第二章" width="320">
      </a>
      <br>
      <sub>目录页：红绸亮到当前章节</sub>
    </td>
  </tr>
</table>

三种风格都在同一个文件里：**[下载 HIT-HTML.html](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/releases/latest/download/HIT-HTML.html)**。页面和功能完全相同，只有外观不同。浅色版的内页与科技版一致，封面、目录和结束页改为白色底，适合打印和光线较亮的场地。

放映时按 `T` 依次切换，或直接点击提示条里的风格名称，演讲者工作台和观众窗口同步变化。选好的风格保存在文件里，关闭后重新打开，或把文件拷到别的电脑，都还是这种风格：

| 打开方式 | 怎样保存 |
| --- | --- |
| [Windows 启动器](docs/WINDOWS_LAUNCHER.md) | 切换后自动保存；按 `Ctrl+S` 另存为新的 CMD，汇报一起存进去 |
| 用浏览器直接打开 HTML，或在线预览 | 按 `Ctrl+S` 另存为新的 HTML；选中原文件则覆盖 |

也可以用文本编辑器，把文件第一行的 `data-cover` 改成 `tech`（科技版）、`light`（浅色版）或 `red`（红色版）。

旧版外观不再更新，仍可从 [v1.3.1](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/releases/tag/v1.3.1) 下载。

## 快速开始

1. 下载 [HIT-HTML.html](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/releases/latest/download/HIT-HTML.html)，用新版 Edge / Chrome 打开，即可放映。
2. 用文本编辑器修改标题、正文和讲稿，保存后刷新浏览器。
3. 双屏放映时，将系统显示设为“扩展”，点击“演讲”，允许屏幕管理和弹窗：观众画面在副屏全屏，工作台留在原屏幕。

**Windows 离线双屏**：下载 [HIT-HTML-local.cmd](https://github.com/DSQsqblxhq/HIT-PowerPoint-html/releases/latest/download/HIT-HTML-local.cmd)，把自己的 HTML 拖到它上面，观众画面即可在副屏自动全屏；直接双击则放映内置模板。所有风格、所有汇报共用这一个文件，无需联网、Python 或管理员权限，用法见 [Windows 启动器](docs/WINDOWS_LAUNCHER.md)。

常用快捷键：`←` / `→` 翻页，空格下一页，`F` 全屏，`G` 总览，`S` 演讲，`T` 切换风格，`Ctrl+S` 按当前风格另存。滚轮也可以翻页，在演讲者工作台里同样有效。用 CMD 放映时，按 `Esc` 或 `Q` 结束放映。鼠标移至页面底部可显示控制栏。

## 页面与功能

<table>
  <tr>
    <td align="center" width="50%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html#/3">
        <img src="docs/screenshots/content.webp" alt="科学问题内容页" width="480">
      </a>
      <br>
      <sub>科学问题内容页</sub>
    </td>
    <td align="center" width="50%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=red#/4">
        <img src="docs/screenshots/route.webp" alt="技术路线内容页，红色版" width="480">
      </a>
      <br>
      <sub>技术路线内容页（红色版）</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?role=presenter#/3">
        <img src="docs/screenshots/presenter.webp" alt="演讲者工作台" width="480">
      </a>
      <br>
      <sub>演讲者工作台</sub>
    </td>
    <td align="center" width="50%">
      <a href="https://dsqsqblxhq.github.io/HIT-PowerPoint-html/HIT-HTML.html?theme=light#/7">
        <img src="docs/screenshots/ending.webp" alt="结束页，浅色版" width="480">
      </a>
      <br>
      <sub>结束页（浅色版）</sub>
    </td>
  </tr>
</table>

| 功能 | 说明 |
| --- | --- |
| 模板页面 | 16:9 自适应缩放，含封面、目录、5 种基金答辩内容页、结束页和空白母版 |
| 基金答辩内容页 | 科学问题、技术路线、研究证据、申请人信息、科研条件保障；申请人页作为研究背景页，浅色方框为图片预留位置，沿用默认字体 |
| 目录与章节 | 点击章节名跳转；讲过一章再回到目录页，会标出讲到哪里；复制目录页可作章节过渡页 |
| 单文件离线放映 | 样式、脚本与 SVG 资源内嵌，支持键盘、鼠标和触屏操作 |
| 全屏与双屏 | 网页副屏自动全屏、同步翻页、选择播放屏幕与换屏 |
| 总览与导航 | 幻灯片缩略图跳转、章节导航 |
| 演讲者工作台 | 当前页与下一页预览、逐页讲稿、全程与本页计时、字号及布局调整 |
| 打印导出 | 浏览器打印或另存为 PDF，每页幻灯片一页 |

## 修改模板

用文本编辑器修改标题、正文和封面信息；`CONFIG.sections` 设置章节导航，`NOTES` 设置逐页讲稿和建议时长。保存后刷新浏览器；增删页面时同步调整章节页码和讲稿顺序。

详细操作及完整快捷键见 [使用指南](docs/USAGE.md)。

## 来源与许可

- 模板参考：[yhao-z/HIT-PowerPoint](https://github.com/yhao-z/HIT-PowerPoint)。
- 演讲者模式参考：[lewislulu/html-ppt-skill](https://github.com/lewislulu/html-ppt-skill)（作者 lewis，[MIT](licenses/html-ppt-skill-MIT.txt)）。
- 页签组件参考：Open Design `fs-notebook-tabs`（[MIT](licenses/open-design-fs-notebook-tabs-MIT.txt)）。

本仓库代码采用 [MIT](LICENSE)；PPT 设计、学校标识及字形等素材的来源、署名与使用范围见 [来源与第三方说明](docs/THIRD_PARTY_NOTICES.md)。
