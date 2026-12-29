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

// [placeholder in the template, text of the talk]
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
  ['围绕［研究对象］的关键现象，分析现有方法的适用边界，', '围绕冰面的摩擦现象，比较三种解释各自的适用范围，'],
  ['明确本项目拟揭示的作用机理与核心科学问题。', '弄清冰为什么滑，以及温度怎样改变它。'],
  ['关键科学问题一：［作用机理］', '问题一：表面的水从哪里来'],
  ['说明［关键因素］如何影响［目标现象］，提炼<strong>需要验证的科学假设</strong>。', '低于 0 ℃ 时，冰面上<strong>仍有能流动的水分子</strong>。'],
  ['关键科学问题二：［调控规律］', '问题二：温度怎样改变摩擦'],
  ['明确［变量关系］与［约束条件］，建立<strong>可解释、可检验的研究目标</strong>。', '逐点测量摩擦系数，找到<strong>冰面最滑的温度</strong>。'],
  ['现象观察<br>问题凝练', '站着不动<br>脚下也滑'],
  ['理论分析<br>建立研究假设', '比较三种解释<br>提出假设'],
  ['实验验证<br>明确适用边界', '改变温度<br>测量摩擦'],
  ['在此概括两个科学问题之间的联系与研究重点', '先弄清水的来源，再解释温度的影响'],

  // 05
  ['针对［现有方法的不足］，设计研究方法与验证实验，', '针对三种解释各自的不足，设计变温滑动实验，'],
  ['建立研究对象、关键变量和评价结果之间的联系。', '建立冰面温度和摩擦系数之间的联系。'],
  ['引入<strong>［关键变量］</strong>，控制［主要干扰因素］', '只改<strong>冰面温度</strong>，其余条件不变'],
  ['在此概括方法需要实现的目标', '从 0 ℃ 降到 −100 ℃，逐点测量'],
  ['输入与表征：［关键特征］', '计算每个温度下的摩擦系数'],
  ['分析与验证：［评价指标］', '连成曲线，找到最低点'],
  ['目标一：［揭示机理］', '解释静止也滑'],
  ['目标二：［验证方法］', '找到最滑温度'],
  ['目标三：［明确边界］', '说明适用范围'],
  [
    '【技术路线】结合上下两层图示，依次说明输入、核心方法与验证方案。\\n\\n【研究目标】明确每项研究任务对应的评价标准与预期结果。',
    '【先说做法】只改冰面温度，其余条件都不变。\\n\\n【再说读图】每降一次温度滑一次，把各点连起来，就是下一页的曲线。',
  ],

  // 06
  ['围绕［研究目标］开展前期实验，分析观测现象与定量结果，', '钢球在冰面上滑动，温度从 −100 ℃ 升到 0 ℃，'],
  ['说明科学假设的依据及尚需验证的问题。', '摩擦系数先降后升，在 −7 ℃ 附近最小。'],
  ['在此说明［现有结果］尚未解决的<strong>关键限制与验证需求</strong>', '压力融化解释不了<strong>−30 ℃ 仍能滑冰</strong>，摩擦生热解释不了<strong>站着不动也滑</strong>'],
  ['（a）［研究机理］<br>说明关键关系与假设', '更冷<br>水分子不易移动'],
  ['（b）［方法设计］<br><strong>突出核心设计依据</strong>', '−7 ℃ 附近<br><strong>摩擦最小</strong>'],
  ['（c）［实验对象］<br>注明条件与数据来源', '更暖<br>冰变软，钢球下陷'],
  ['（d）［定量结果］<br>标明指标与对比条件', '速滑馆<br>冰面温度也是 −7 ℃'],
  ['（e）［验证分析］<br>解释结果与适用边界', '趋势依据<br>Weber 等，2018'],
  ['在此填写由图中证据直接支持的主要发现', '温度改变水分子的流动性，也就改变了摩擦'],
  ['研究基础：［用一句话说明前期结果对本项目的支撑］', '结论：冰面本来就有一层能流动的水分子，所以冰是滑的'],
];

// --- figures ----------------------------------------------------------------------------
// One set of colors for the blue styles, one for the red style.
const colors = `
.example-figure{--line:#02429b;--ink:#162b43;--note:#4c6488;--bar:#1a6be0;--ice:#1fb6e8;--mark:#f39a1e;--paper:#f3f8fe}
[data-cover=red] .example-figure{--line:#a5121a;--ink:#2d1a1a;--note:#7a4f4c;--bar:#b5161c;--ice:#e2783c;--mark:#e0a02c;--paper:#fdf6f4}`;

// `description` is what a screen reader says, like the alt text of a photo in the same place.
const figure = (width, height, description, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" class="example-figure" role="img" aria-label="${description}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice">`
  + `<path fill="var(--paper)" d="M0 0h${width}v${height}H0z"/>${content}</svg>`;

const label = (x, y, size, content, {color = 'note', anchor = 'middle', bold = false} = {}) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold ? 700 : 400}" text-anchor="${anchor}" fill="var(--${color})">${content}</text>`;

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

const skate = () => figure(624, 345, '冰刀在冰面上滑动，两者之间有一层水',
  ice(30, 600, 240, 105) + surface(20, 604, 239) + water(120, 404, 227)
  + '<g transform="translate(0 44)"><path fill="var(--line)" d="M128 28q0-10 10-10h92q11 0 14 11l9 31q3 9 13 10l92 11q52 6 60 29H128zM118 116h306v12H118zM168 126h26v36h-26zM350 126h26v36h-26z"/>'
  + line('M108 165H410q46 0 60-30', {width: 11}) + '</g>'
  + arrow(500, 136, 76) + label(538, 96, 28, '滑行', {color: 'ink', bold: true}) + label(520, 224, 24, '水层'));

const explanations = () => {
  const scene = (x, name, year, content) =>
    ice(x + 10, x + 184, 210, 72) + surface(x, x + 188, 209) + `<g transform="translate(0 40)">${content}</g>`
    + label(x + 94, 70, 28, name, {color: 'ink', bold: true}) + label(x + 94, 318, 24, year);
  return figure(624, 345, '三种解释：压力融化、摩擦生热和表面预融',
    scene(18, '压力融化', 1886, '<path fill="var(--line)" d="M84 118h56v48H84z"/>' + line('M112 74v32m-14-13l14 13l14-13', {color: 'mark', width: 7}))
    + scene(218, '摩擦生热', 1939, '<circle cx="288" cy="139" r="28" fill="var(--line)"/>' + arrow(330, 139, 48))
    + scene(418, '表面预融', 1850, water(432, 598, 154) + star(484, 82)));
};

const ball = () => figure(457, 237, '钢球滑过冰面',
  ice(24, 440, 162, 75) + surface(16, 442, 161) + '<circle cx="150" cy="119" r="40" fill="var(--line)"/>'
  + arrow(212, 119, 96) + label(386, 128, 28, '钢球', {color: 'ink', bold: true}));

const trace = () => {
  const y = step => 182 - 96 * (1 - Math.exp(-step / 3)) + 9 * Math.sin(step * 1.9) + 6 * Math.sin(step * 3.7);
  return figure(341, 237, '摩擦力随时间变化的示意曲线',
    line('M34 30V198H320', {width: 3}) + line(`M${every(10, 40, 301, (x, step) => `${step ? 'L' : ''}${x} ${y(step).toFixed(0)}`)}`, {color: 'bar', width: 5})
    + label(314, 184, 24, '时间', {anchor: 'end'}) + label(46, 42, 24, '摩擦力', {anchor: 'start'}));
};

const cooling = () => figure(796, 177, '冰面温度从 0 ℃ 逐步降到零下 100 ℃',
  every(136, 60, 741, (x, step) => ice(x - 30, x + 34, 40, 60, step < 2 ? 'ice' : 'bar')
    + label(x, 140, 26, step ? `−${step * 20}` : '0 ℃')
    + (step < 5 ? line(`M${x + 50} 70h34m-10-10l10 10l-10 10`, {color: 'mark', width: 5}) : '')));

const coefficient = () => figure(570, 258, '摩擦系数等于摩擦力除以压力',
  '<text x="118" y="158" font-size="96" font-weight="700" font-style="italic" font-family="Georgia,Times New Roman,serif" text-anchor="middle" fill="var(--line)">μ</text>'
  + label(196, 144, 52, '=') + label(382, 114, 34, '摩擦力', {color: 'ink', bold: true})
  + '<path stroke="var(--line)" stroke-width="4" d="M286 132H478"/>' + label(382, 176, 34, '压力', {color: 'ink', bold: true}));

const minimum = () => {
  const {drawing, lowest: {x, y}} = curve('example-minimum', 40, 532, 216, 40);
  return figure(570, 258, '摩擦系数在零下 7 ℃ 附近最小',
    drawing + `<path stroke="var(--line)" stroke-width="4" d="M${x} ${(y - 6).toFixed(1)}V126"/>` + star(x - 22, 82, 0.8)
    + label(x - 36, 122, 34, '−7 ℃', {color: 'line', anchor: 'end', bold: true}));
};

const result = () => {
  const {drawing, lowest: {x, y}} = curve('example-result', 40, 722, 436, 84);
  const ticks = [-100, -80, -60, -40, -20, 0].map(celsius =>
    label((40 + (celsius + 100) * 6.82).toFixed(1), 472, 26, celsius ? `−${-celsius}` : '0 ℃', {anchor: {'-100': 'start', 0: 'end'}[celsius]}));
  return figure(762, 524, '示意图：冰面温度从零下 100 ℃ 升高时摩擦系数下降，在零下 7 ℃ 附近最小，接近 0 ℃ 时又升高',
    drawing + ticks.join('') + `<path stroke="var(--line)" stroke-width="4" d="M${x} ${(y - 6).toFixed(1)}V212"/>` + star(x - 28, 160)
    + label(x - 42, 206, 46, '−7 ℃', {color: 'line', anchor: 'end', bold: true}) + label(x - 42, 246, 28, '摩擦最小', {color: 'ink', anchor: 'end'})
    + label(40, 52, 28, '摩擦系数', {color: 'ink', anchor: 'start', bold: true}) + label(722, 52, 22, '示意图', {anchor: 'end'})
    + label(381, 505, 26, '冰面温度'));
};

// The image placeholders, by the first part of their label.
const figures = {
  研究对象与关键现象: skate,
  已有方法与局限: explanations,
  研究场景: ball,
  观测数据: trace,
  核心方法框架: cooling,
  关键特征提取: coefficient,
  模型分析与验证: minimum,
  核心实验结果或组合图: result,
};

function exampleDeck() {
  let html = fs.readFileSync(template, 'utf8');
  const unmatched = [];
  const fill = (placeholder, content) => {
    if (html.split(placeholder).length === 2) html = html.replace(placeholder, () => content);
    else unmatched.push(placeholder);
  };
  for (const [placeholder, text] of texts) fill(placeholder, text);
  for (const [name, draw] of Object.entries(figures)) {
    const slot = new RegExp(`<div class="nsfc-image" role="img" aria-label="${name}图片占位">.*?</div>`).exec(html);
    fill(slot ? slot[0] : `${name}图片占位`, `<div class="nsfc-image">${draw()}</div>`);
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
