# 来源、致谢与第三方说明

整理日期：2026-09-16；最近更新：2026-12-29。本文记录当前已知来源；不会将未核实的作者、素材来源或许可补写为已确认事实。

## 1. HTML 版本

- 版本名称：HIT-HTML。
- 项目仓库：[DSQsqblxhq/HIT-PowerPoint-html](https://github.com/DSQsqblxhq/HIT-PowerPoint-html)。
- 整理与维护：[DSQsqblxhq](https://github.com/DSQsqblxhq)。
- 本次整理以维护者提供的 `HIT-HTML.html` 为基础，补充仓库文档、来源注释及参考示例许可原文。
- 当前版本在原 HTML 基础上增补演讲者模式和幻灯片总览，并重新设计封面、目录和结束页，提供科技版、浅色版和红色版三种风格；相关参考来源见下文。

## 2. PPT 模板参考

- 项目：[yhao-z/HIT-PowerPoint](https://github.com/yhao-z/HIT-PowerPoint)。
- 当前维护者：[yhao-z](https://github.com/yhao-z)。
- 参考内容：哈工大学术汇报模板的视觉风格和版式。
- 上游来源说明：[README](https://github.com/yhao-z/HIT-PowerPoint/blob/main/README.md)。

上游 README 说明，该 PPT 基于哈工大 PPT 大赛的“三生万物”模板制作，并添加少量内容；原公众号链接已失效，当前维护者尚未联系到原模板作者。本项目沿用这一来源记录，不将当前维护者标注为原始模板的唯一作者。

所提供 HTML 的原始注释中还出现了 `HIT-HTML.pptx`，这是制作过程中的参考文件名。本次整理没有附带或重新分发该 PPTX 文件，不将其视为额外的独立授权依据。

### 封面、目录与结束页的构图参考

v1.4 起，三种风格的封面、目录和结束页参考了 [清华大学 2025 版 PPT 模板](https://www.peopleapp.com/rmharticle/30049046798) 的构图方式：一座地标建筑、一条贯穿画面的线条，以及不加框的信息排版。底图全部由本项目以 SVG 重新绘制，没有使用该模板的文件、图片或图形，也不代表其作者或清华大学认可本项目。

### 内容页的排版参考

v1.4.3 起，内容页参考了国家自然科学基金答辩 PPT 的通行写法：首行写要点，卡片加标题栏，同一行的图片一样大，最后一行写结论。看过的模板有第一PPT 的 [蓝色](https://www.1ppt.com/article/138795.html)、[红色](https://www.1ppt.com/article/138792.html)、[绿色](https://www.1ppt.com/article/138793.html)、[紫色](https://www.1ppt.com/article/138791.html) 四套，以及像素答辩的 [区域创新联合基金](https://www.xsdabian.com/article/nsfc-regional-key-project-ppt-template.html) 和 [创新研究群体](https://www.xsdabian.com/article/nsfc-innovation-group-project-ppt-template.html) 两套。技术路线页的步骤、箭头和反馈虚线，关键证据页的组图和编号，还参考了 [YILA](https://yila.ai/zh/templates/white-blue-grant-defense-slides)、[figcanvas](https://figcanvas.com/zh/tools/technical-roadmap) 和 WordinPPT 的示例图。版式和图形由本项目重新设计，没有使用这些模板的文件、图片或图形。

### 沟通记录

- [issue #2：HTML 版本贡献咨询](https://github.com/yhao-z/HIT-PowerPoint/issues/2)。
- [维护者支持独立仓库及介绍链接 PR，并要求保留来源](https://github.com/yhao-z/HIT-PowerPoint/issues/2#issuecomment-5681949255)。
- [维护者再次支持独立维护或合入原仓库](https://github.com/yhao-z/HIT-PowerPoint/issues/2#issuecomment-5682013558)。

这些回复记录当前维护者的支持意见，不代表最初 PPT 作者或其他素材权利人对全部内容授予统一开源许可。截至整理日期，原 PPT 仓库根目录未见独立 LICENSE，README 也未给出统一开源许可证。

## 3. Open Design 参考示例

- 项目：[nexu-io/open-design](https://github.com/nexu-io/open-design)。
- 示例：[fs-notebook-tabs](https://github.com/nexu-io/open-design/tree/main/plugins/_official/examples/fs-notebook-tabs)。
- 本 HTML 原始注释标明的参考范围：固定画布、键盘、滚轮、触摸及 hash 页面导航等放映交互。
- 示例目录的独立许可：[MIT License](https://github.com/nexu-io/open-design/blob/main/plugins/_official/examples/fs-notebook-tabs/LICENSE)。
- 该许可的版权署名：Copyright (c) 2025 Zara Zhang。
- 核实的许可文件 Git blob SHA：`746da6896f2da755b5b54987b4f29a7eea1320b5`。

该示例目录拥有独立 MIT 许可，不能仅根据 Open Design 仓库根目录的 Apache-2.0 许可判断示例的许可。为保留参考实现的署名和许可信息，本仓库附上 [MIT 原文](../licenses/open-design-fs-notebook-tabs-MIT.txt)，并在 HTML 开头的注释中列出版权署名；许可条款与本项目的 MIT 许可相同，合用一份正文。

这里引用的 MIT 许可仅对应相关上游参考内容。本仓库自己的代码另有许可，见 [第 6 节](#6-许可范围与补充方式)；PPT 版式、字体和学校标识不在 MIT 许可的范围内。

## 4. 演讲者模式参考

- 项目：[lewislulu/html-ppt-skill](https://github.com/lewislulu/html-ppt-skill)。
- 作者署名：lewis <sudolewis@gmail.com>，以该项目 README 与 LICENSE 的记载为准。
- 参考示例：[examples/demo-deck/index.html](https://github.com/lewislulu/html-ppt-skill/blob/main/examples/demo-deck/index.html)。
- 相关实现：[assets/runtime.js](https://github.com/lewislulu/html-ppt-skill/blob/main/assets/runtime.js)。
- 参考范围：演讲者工作台的卡片式布局、当前页与下一页预览、逐页讲稿、计时，以及双窗口同步放映等交互。
- 上游许可：[MIT License](https://github.com/lewislulu/html-ppt-skill/blob/main/LICENSE)。
- 许可中的版权署名：Copyright (c) 2026 lewis <sudolewis@gmail.com>。
- 核实的许可文件 Git blob SHA：`6c44d346dc52cedc04c104a6ff10dd5ae021d5f8`。

本项目在保留 HIT 视觉风格和原有幻灯片画布的基础上适配上述交互，并调整预览方式、屏幕权限流程、观众控制栏、总览及会话同步。本仓库附上 [MIT 许可原文](../licenses/html-ppt-skill-MIT.txt)，并在 HTML 开头的注释中保留版权署名与参考链接，许可条款同样合用一份正文。

## 5. 内嵌字形与学校相关图形

| 项目 | 当前文件中的实现与可核实信息 |
| --- | --- |
| 建筑标志 | `brand-header` 模板中的内联 SVG；原始 `desc` 说明其为根据参考图片重建的图形。未随文件提供原始参考图片的确切 URL 或独立许可。 |
| 中文校名、英文校名及校训 | `HITLettering` / 原注释所称 `HIT Reference Lettering`，以 WOFF2 data URI 内嵌；用于固定文字，并非通用中文字库。未随文件提供完整制作来源或独立许可。 |
| 封面、目录与结束页的主楼、波形和红绸，内容页标题栏里的主楼 | 本项目绘制的内联 SVG；主楼参照校徽中的建筑造型简化，不是测绘图，也不是学校提供的图形。 |
| 红色版中的校徽与校名 | 与科技版使用同一组图形，仅改变颜色；是否符合学校标识的用色规定，需由使用者核对。 |
| 正文字体 | CSS 引用系统字体回退列表，未随项目打包对应系统字体文件。 |

README 首图由上表的三种底图拼成，图上的文字是思源黑体（Noto Sans CJK，SIL Open Font License 1.1）的轮廓。文档截图里的汇报《冰为什么这么滑》是为演示编写的示例，人物为虚构；摩擦曲线是示意图，趋势依据 [Weber 等，2018](https://doi.org/10.1021/acs.jpclett.8b01188)。

上述标识和固定字形不因转为 SVG、WOFF2 或嵌入 HTML 而自动获得新的授权。本项目不声称拥有学校名称、标识或上游字形的全部权利，也不代表学校官方认可或背书。

## 6. 许可范围与补充方式

本仓库自己的代码采用 [MIT](../LICENSE)，不包括 PPT 设计、学校标识及字形等素材。除代码以外，本仓库暂不声明覆盖全部内容的统一开源许可证。上游已有明确许可证的部分按各自许可证处理；来源或授权仍待补充的内容，不以“已注明来源”代替许可，也不因从其他许可中排除而自动获得分发授权。

若需要对外分发修改版，请保留相关署名、来源和已有许可，并核实所使用设计与素材的适用授权。若某项素材授权无法确认，可以获取权利人的明确许可，或替换为来源和授权清楚的素材。

欢迎相关权利人通过仓库 Issue 补充原始链接、作者署名或授权依据；维护者可据此修订说明并处理相关内容。
