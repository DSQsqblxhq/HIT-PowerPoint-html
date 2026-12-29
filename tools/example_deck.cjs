// The talk shown in the docs: HIT-HTML.html with its placeholders filled in.
//
//   node tools/example_deck.cjs talk.html  -> writes the talk, to look at it in a browser
//
// It fills in the cover, the contents page, pages 4 to 6 and the script of page 5. Pages 3 and 7
// keep their placeholders, so the pictures leave them out. The friction curve is a sketch that says
// so on the page; it follows the trend in Weber et al., J. Phys. Chem. Lett. 2018, 9, 2838.
const fs = require('node:fs');
const path = require('node:path');

const template = path.join(__dirname, '..', 'HIT-HTML.html');

// [placeholder in the template, text of the talk]. \u00a0 keeps a number and its unit on one line.
const texts = [
  ['在此填写汇报题目', '冰为什么这么滑'],
  ['Enter Your Presentation Title Here', 'Why Is Ice So Slippery?'],
  ['[请在此输入您的院系]', '物理学院'],
  ['[请在此输入导师姓名]', '张教授'],
  ['[请在此输入您的姓名]', '李同学'],
  ['[请在此输入答辩时间]', '2026年12月28日'],

  ["title:'研究背景'", "title:'冰面现象'"],
  ["title:'研究内容'", "title:'三种解释'"],
  ["title:'实验结果'", "title:'实验证据'"],
  ["title:'总结展望'", "title:'主要结论'"],

  // 04
  ['围绕[研究对象]的关键现象，<strong>提出两个相互关联的科学问题</strong>', '冰面很滑，<strong>但水从哪里来、温度怎样起作用，说法不一</strong>'],
  ['[现有理论]能够说明[规律]，<br><strong>但不能解释[关键现象]</strong>', '−30\u00a0℃ 仍能滑冰，<br><strong>压力融化解释不了</strong>'],
  ['<h3>[作用机理]</h3><p>说明[关键因素]如何影响<br>[目标现象]，写出<br><strong>需要验证的科学假设</strong></p>',
    '<h3>表面的水从哪里来</h3><p>压力融化、摩擦生热、<br>表面预融，<strong>三种解释<br>适用的条件不同</strong></p>'],
  ['<h3>[调控规律]</h3><p>说明[变量关系]<br>与[约束条件]，写出<br><strong>可以检验的研究目标</strong></p>',
    '<h3>温度怎样改变摩擦</h3><p>逐个温度测量摩擦系数，<br><strong>找出冰面最滑的温度</strong></p>'],
  ['科学假说：[用一句话写出要验证的假说]', '科学假说：冰面本来就有一层能流动的水分子，温度改变它的流动性'],

  // 05
  ['<small>与假设不符时，修正条件重做</small>针对[现有方法的不足]，<strong>分三步建立变量与结果的联系</strong>', '<small>曲线对不上时，换条件重测</small>只改变冰面温度，<strong>分三步找出摩擦最小的一点</strong>'],
  ['采集[观测数据]', '记录摩擦力和压力'],
  ['<li>[样品]</li><li>[加载]</li><li>[记录]</li>', '<li>制冰</li><li>加载</li><li>滑动</li>'],
  ['目标：[揭示机理]', '目标：算出摩擦系数'],
  ['引入[关键变量]', '只改温度，其余条件不变'],
  ['<li>[假设]</li><li>[模型]</li><li>[控制]</li>', '<li>降温</li><li>恒温</li><li>重复</li>'],
  ['目标：[验证方法]', '目标：排除其他因素'],
  ['比较[评价指标]', '连成曲线，读出最低点'],
  ['<li>[拟合]</li><li>[对照]</li><li>[边界]</li>', '<li>作图</li><li>拟合</li><li>比较</li>'],
  ['目标：[明确边界]', '目标：找到最滑温度'],
  ['预期成果：[用一句话写出三步完成后得到什么]', '预期成果：得到温度与摩擦的完整曲线，判断哪种解释成立'],
  [
    '【技术路线】按三步说明：数据从哪里来，方法怎样设计，结果怎样验证。与假设不符时，沿虚线回到第一步。\\n\\n【研究目标】明确每一步对应的评价标准与预期结果。',
    '【先说做法】只改冰面温度，其余条件都不变。\\n\\n【再说读图】每降一次温度滑一次，把各点连起来，就是下一页的曲线。',
  ],

  // 06
  ['[用一句话写出主图说明的结论]，<strong>为科学假设提供依据</strong>', '摩擦系数先降后升，<strong>在 −7\u00a0℃ 附近最小</strong>'],
  ['<h3>关键证据</h3>', '<h3>冰面温度与摩擦系数</h3>'],
  ['[样品与条件]，发表于[期刊，年份]', '示意图，趋势依据 Weber 等，2018'],
  ['<figcaption>[对照或重复实验]</figcaption>', '<figcaption>−100\u00a0℃ 的冰面</figcaption>'],
  ['<figcaption>[机理示意]</figcaption>', '<figcaption>接近 0\u00a0℃ 的冰面</figcaption>'],
  ['<h3>主要发现</h3><p>[图中的现象或趋势]，<br>标明<strong>指标与对比条件</strong></p>', '<h3>最低点</h3><p>在 −7\u00a0℃ 附近，<br><strong>与速滑馆的冰温一致</strong></p>'],
  ['<h3>对照验证</h3><p>[对照或重复实验]<br>得到相同趋势</p>', '<h3>更冷</h3><p>水分子不易移动，<br>摩擦变大</p>'],
  ['<h3>机理解释</h3><p>说明证据怎样支持<br>[科学假设]</p>', '<h3>更暖</h3><p>冰变软，钢球下陷，<br>摩擦也变大</p>'],
  ['已经证明：[现象或规律]', '已经证明：冰面不是越暖越滑'],
  ['尚待解决：[本项目的问题]', '尚待解决：滑动时水层怎样形成'],
];

// --- figures ----------------------------------------------------------------------------
// One set of colors for the blue styles, one for the red style.
const colors = `
.example-figure{--line:#02429b;--ink:#162b43;--note:#4c6488;--bar:#1a6be0;--ice:#1fb6e8;--mark:#f39a1e;--paper:#f3f8fe}
[data-cover=red] .example-figure{--line:#a5121a;--ink:#2d1a1a;--note:#7a4f4c;--bar:#b5161c;--ice:#e2783c;--mark:#e0a02c;--paper:#fdf6f4}`;

// Every figure is drawn at the size of its place on the page, so text in it has the sizes of the page:
// 28 for notes, 36 for names, 88 for the one number that matters.
// `description` is what a screen reader says, like the alt text of a photo in the same place.
const figure = (width, height, description, content, paper = true) =>
  `<svg xmlns="http://www.w3.org/2000/svg" class="example-figure" role="img" aria-label="${description}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice">`
  + `${paper ? `<path fill="var(--paper)" d="M0 0h${width}v${height}H0z"/>` : ''}${content}</svg>`;

const note = (x, y, content, anchor = 'middle') =>
  `<text x="${x}" y="${y}" font-size="28" text-anchor="${anchor}" fill="var(--note)">${content}</text>`;
const name = (x, y, content, anchor = 'middle') =>
  `<text x="${x}" y="${y}" font-size="36" font-weight="700" text-anchor="${anchor}" fill="var(--ink)">${content}</text>`;
const big = (x, y, content, {anchor = 'end', color = 'line'} = {}) =>
  `<text x="${x}" y="${y}" font-size="88" font-weight="700" text-anchor="${anchor}" fill="var(--${color})">${content}</text>`;

const line = (d, {color = 'line', width = 4} = {}) =>
  `<path fill="none" stroke="var(--${color})" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;

const arrow = (x, y, length) => line(`M${x} ${y}h${length}m-21-21l21 21l-21 21`, {color: 'mark', width: 7});

const star = (x, y, scale = 1) =>
  `<path fill="var(--mark)" transform="translate(${x} ${y}) scale(${scale})" d="M28 2L34.1 20.7L53.7 20.7L37.8 32.2L43.9 50.8L28 39.3L12.1 50.8L18.2 32.2L2.3 20.7L21.9 20.7z"/>`;

const every = (step, from, to, draw) => {
  let marks = '';
  for (let x = from, index = 0; x < to; x += step, index += 1) marks += draw(x, index);
  return marks;
};

// Ice is a row of upright strokes, like the wave on the cover. Water is a row of loose drops.
const ice = (from, to, y, height, color = 'ice') =>
  `<path stroke="var(--${color})" stroke-width="6" d="${every(12, from, to, x => `M${x} ${y}v${height}`)}"/>`;
const surface = (from, to, y) => `<path stroke="var(--line)" stroke-width="4" d="M${from} ${y}H${to}"/>`;
const water = (from, to, y) =>
  every(17, from, to, (x, index) => `<circle cx="${x}" cy="${y + (index % 2 ? 3 : -3)}" r="5" fill="var(--bar)"/>`);

// Friction relative to its minimum at −7 ℃: colder molecules move less freely, warmer ice is softer.
const friction = celsius => (celsius <= -7
  ? Math.exp(11500 / 8.314 * (1 / (celsius + 273.15) - 1 / 266.15))
  : 1 + 1.9 * ((celsius + 7) / 7) ** 1.5);

// Bars from −100 ℃ at `left` to 0 ℃ at `right`. The scale is flattened, or the low end would vanish.
const curve = (id, left, right, base, top) => {
  const height = celsius => friction(celsius) ** 0.62 * 0.93 + 0.12;
  const topOf = x => base - (base - top) * height((x - left) / (right - left) * 100 - 100) / height(-100);
  const lowest = left + Math.round(0.93 * (right - left) / 12) * 12;
  return {
    lowest: {x: lowest, y: topOf(lowest)},
    drawing: `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${left}" y1="0" x2="${right}" y2="0"><stop offset="0" stop-color="var(--bar)"/><stop offset="1" stop-color="var(--ice)"/></linearGradient></defs>`
      + `<path stroke="url(#${id})" stroke-width="6" d="${every(12, left, right + 1, x => `M${x} ${base}V${topOf(x).toFixed(1)}`)}"/>`
      + `<path stroke="var(--line)" stroke-width="3" d="M${left - 12} ${base + 1.5}H${right + 12}"/>`,
  };
};

const skate = () => figure(556, 371, '冰刀在零下 30 ℃ 的冰面上滑动，两者之间有一层水',
  ice(3, 556, 270, 101) + surface(0, 556, 269) + water(76, 420, 258)
  + '<g transform="translate(-50 76)"><path fill="var(--line)" d="M128 28q0-10 10-10h92q11 0 14 11l9 31q3 9 13 10l92 11q52 6 60 29H128zM118 116h306v12H118zM168 126h26v36h-26zM350 126h26v36h-26z"/>'
  + line('M108 165H410q46 0 60-30', {width: 11}) + '</g>'
  + name(462, 92, '−30 ℃') + arrow(412, 138, 100) + note(484, 252, '水层'));

const explanations = () => {
  const scene = (x, title, content) =>
    ice(x + 5, x + 128, 210, 86) + surface(x, x + 128, 209) + content(x + 64) + note(x + 64, 52, title);
  return figure(444, 296, '三种解释：压力融化、摩擦生热和表面预融',
    scene(12, '压力融化', x => `<path fill="var(--line)" d="M${x - 30} 157h60v50h-60z"/>` + line(`M${x} 84v52m-18-18l18 18l18-18`, {color: 'mark', width: 7}))
    + scene(158, '摩擦生热', x => `<circle cx="${x - 28}" cy="178" r="29" fill="var(--line)"/>` + arrow(x + 12, 178, 44))
    + scene(304, '表面预融', x => water(x - 58, x + 62, 196) + star(x - 34, 106, 1.2)));
};

const unknown = () => figure(444, 296, '还不知道摩擦系数怎样随温度变化',
  line('M52 34V236H414', {width: 4}) + `<path fill="none" stroke="var(--bar)" stroke-width="7" stroke-linecap="round" stroke-dasharray="1 19" d="M80 66C130 150 220 200 312 206S384 180 398 158"/>`
  + big(262, 154, '?', {anchor: 'middle', color: 'mark'}) + note(68, 48, '摩擦', 'start') + note(414, 276, '温度', 'end'));

const ball = () => figure(556, 371, '钢球滑过冰面',
  ice(3, 556, 270, 101) + surface(0, 556, 269) + '<circle cx="178" cy="205" r="62" fill="var(--line)"/>'
  + arrow(276, 205, 140) + name(178, 110, '钢球') + name(346, 160, '滑动'));

const cooling = () => figure(556, 371, '冰面温度从 0 ℃ 逐步降到零下 100 ℃',
  name(278, 100, '每次降 20 ℃') + arrow(62, 146, 432)
  + every(84, 68, 500, (x, step) => ice(x - 24, x + 30, 200, 84, step < 2 ? 'ice' : 'bar') + note(x, 326, step ? `−${step * 20}` : '0')));

const minimum = () => {
  const {drawing, lowest: {x, y}} = curve('example-minimum', 38, 518, 326, 54);
  return figure(556, 371, '摩擦系数在零下 7 ℃ 附近最小',
    drawing + `<path stroke="var(--line)" stroke-width="4" d="M${x} ${(y - 6).toFixed(1)}V176"/>` + star(x - 28, 116) + name(x - 44, 156, '最低点', 'end'));
};

const result = () => {
  const {drawing, lowest: {x, y}} = curve('example-result', 70, 730, 398, 88);
  const ticks = [-100, -80, -60, -40, -20, 0].map(celsius =>
    note((70 + (celsius + 100) * 6.6).toFixed(1), 440, celsius ? `−${-celsius}` : '0 ℃'));
  return figure(768, 512, '示意图：冰面温度从零下 100 ℃ 升高时摩擦系数下降，在零下 7 ℃ 附近最小，接近 0 ℃ 时又升高',
    drawing + ticks.join('') + `<path stroke="var(--line)" stroke-width="4" d="M${x} ${(y - 6).toFixed(1)}V200"/>` + star(x - 42, 108, 1.5)
    + big(x - 62, 184, '−7 ℃') + name(38, 58, '摩擦系数', 'start') + note(400, 484, '冰面温度'), false);
};

// Two causes next to the curve: molecules held in place, and a ball that sinks into soft ice.
const cold = () => figure(350, 233, '零下 100 ℃：冰面的水分子排得整齐，不易移动',
  ice(7, 350, 170, 63, 'bar') + surface(0, 350, 169)
  + [0, 1].map(row => every(28, 24 + row * 14, 340, x => `<circle cx="${x}" cy="${154 - row * 24}" r="8" fill="var(--bar)"/>`)).join('')
  + note(175, 74, '水分子'));
const warm = () => figure(350, 233, '接近 0 ℃：冰变软，钢球陷进冰面',
  ice(7, 350, 170, 63) + `<path fill="var(--paper)" d="M96 168A80 60 0 0 0 254 168z"/>` + line('M0 169H96A80 60 0 0 0 254 169H350')
  + '<circle cx="175" cy="162" r="50" fill="var(--line)"/>' + note(175, 74, '钢球'));

// The image placeholders, by the first part of their label.
const figures = {
  研究对象与关键现象: skate,
  问题一的现象或原理: explanations,
  问题二的现象或原理: unknown,
  研究场景与观测数据: ball,
  核心方法框架: cooling,
  模型分析与验证: minimum,
  核心实验结果: result,
  对照或重复实验: cold,
  机理示意: warm,
};

function exampleDeck() {
  let html = fs.readFileSync(template, 'utf8');
  const unmatched = [];
  const fill = (placeholder, content) => {
    if (html.split(placeholder).length === 2) html = html.replace(placeholder, () => content);
    else unmatched.push(placeholder);
  };
  for (const [placeholder, text] of texts) fill(placeholder, text);
  for (const [label, draw] of Object.entries(figures)) {
    const slot = new RegExp(`<div class="nsfc-image" role="img" aria-label="${label}图片占位">.*?</div>`).exec(html);
    fill(slot ? slot[0] : `${label}图片占位`, `<div class="nsfc-image">${draw()}</div>`);
  }
  fill('</head>', `<style>${colors}</style></head>`);
  if (unmatched.length) {
    throw new Error(`tools/example_deck.cjs must find each of these exactly once in HIT-HTML.html:\n  ${unmatched.join('\n  ')}`);
  }
  return html;
}

module.exports = {exampleDeck};

if (require.main === module) {
  if (!process.argv[2]) throw new Error('usage: node tools/example_deck.cjs <output.html>');
  fs.writeFileSync(process.argv[2], exampleDeck());
}
