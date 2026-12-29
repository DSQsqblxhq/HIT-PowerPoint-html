// The rules that every content page follows, whatever is written on it:
//   - text has the sizes 44 (title, first line, conclusion), 36 and 28; a number shown like a picture has 88
//   - the first line, the cards and the conclusion have the same place on every page, and the cards
//     stand on three columns of 560px; text starts at 120px, like on the cover, and stays in its card
//   - a picture is 3:2, a portrait 5:7
//   - long text makes the pictures lower, never the type smaller; pictures in one row stay equally high
//   - every card has the same round corners and the same shadow, nothing else has a shadow
//   - every color comes from the style
//   - a heading bar is a whole rectangle in the color of the style. The main building stands at its right
//     end, with the outline and the colors it has on the cover, and gives way to a long heading
// Pages copied from v1.4.2 keep their arrangement and take the sizes, the margins and the colors.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const {exampleDeck} = require('../tools/example_deck.cjs');

const template = fs.readFileSync(path.join(__dirname, '..', 'HIT-HTML.html'), 'utf8');
const [from, to] = ['<!-- === 03', '<!-- === 08'].map(mark => template.indexOf(mark));
assert.ok(from > 0 && to > from, 'the template must mark its pages 3 to 8 with comments');
const earlier = template.slice(0, from)
  + fs.readFileSync(path.join(__dirname, 'fixtures', 'content-pages-v1.4.2.html'), 'utf8')
  + template.slice(to);

const long = [
  ['[学院 / 研究机构]', '哈尔滨工业大学能源科学与工程学院'],
  ['[学术组织与职务]', '中国力学学会会员、《摩擦学学报》青年编委'],
  ['[方向一]、[方向二]、[方向三]', '冰面预融层的分子动力学、低温摩擦原位测量'],
  ['围绕[研究对象]的关键现象，<strong>提出两个相互关联的科学问题</strong>',
    '围绕低温环境中冰面摩擦系数随温度非单调变化这一关键现象，<strong>提出预融层形成机理与温度调控规律两个相互关联的科学问题</strong>'],
  ['[现有理论]能够说明[规律]，<br><strong>但不能解释[关键现象]</strong>',
    '压力融化和摩擦生热能够说明部分工况下的润滑现象，<strong>但不能解释静止状态和零下三十摄氏度的低摩擦</strong>'],
  ['说明[关键因素]如何影响<br>[目标现象]，写出<br><strong>需要验证的科学假设</strong>',
    '预融层的厚度与流动性如何随温度、载荷和滑动速度变化，<strong>为什么在静止状态下依然存在</strong>'],
  ['针对[现有方法的不足]，<strong>分三步建立变量与结果的联系</strong>',
    '针对现有摩擦实验无法区分温度与载荷影响的不足，<strong>分三步建立预融层厚度与摩擦系数之间的定量联系</strong>'],
  ['采集[观测数据]', '在恒温冷台上采集不同载荷、不同滑动速度下的摩擦力与接触面积'],
  ['<li>[拟合]</li><li>[对照]</li><li>[边界]</li>', '<li>作散点图</li><li>最小二乘拟合</li><li>和文献比较</li>'],
  ['目标：[验证方法]', '目标：分离温度、载荷和滑动速度的影响'],
  ['[用一句话写出主图说明的结论]，<strong>为科学假设提供依据</strong>',
    '在 −100 ℃ 到 0 ℃ 的范围内，摩擦系数随温度升高先下降后上升，在 −7 ℃ 附近最小，<strong>为表面水分子流动性主导摩擦的假设提供依据</strong>'],
  ['[样品与条件]，发表于[期刊，年份]', '单晶冰，载荷 2 N，滑动速度 0.4 mm/s，J. Phys. Chem. Lett. 2018'],
  ['<figcaption>[对照或重复实验]</figcaption>', '<figcaption>更换三种滑块材料，各重复 5 次</figcaption>'],
  ['说明证据怎样支持<br>[科学假设]', '低温下表层水分子受到更多氢键约束，扩散变慢'],
  ['尚待解决：[本项目的问题]', '尚待解决：高载荷下水层怎样形成'],
  ['[仪器设备、计算资源<br>或数据条件]', '低温摩擦实验台、原子力显微镜、万核级计算集群和近五年的原位观测数据'],
  ['[项目一：研究内容]', '低温界面预融层的形成机理与调控'],
].reduce((html, [placeholder, text]) => {
  assert.equal(html.split(placeholder).length, 2, `the template must contain this once: ${placeholder}`);
  return html.replace(placeholder, text);
}, template);

// `ordinary`: with text of the intended length everything has its exact place and size.
const decks = [
  {name: 'template', html: template, ordinary: true},
  {name: 'the example talk', html: exampleDeck(), ordinary: true},
  {name: 'long text', html: long},
  {name: 'pages from v1.4.2', html: earlier},
];

// Runs in the page. Reports what breaks the rules, page by page.
const survey = ordinary => [...document.querySelectorAll('#stage > .slide')].flatMap((slide, index) => {
  const content = slide.querySelector('.slide-content');
  if (!slide.querySelector('.page-footer')) return [];
  slide.classList.add('active');
  const found = [];
  const report = (rule, detail) => found.push(`page ${index + 1}: ${rule}: ${detail}`);
  const box = element => {
    const {left, top, right, bottom} = element.getBoundingClientRect();
    return {left: Math.round(left), top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom)};
  };
  const pictures = [...content.querySelectorAll('.nsfc-image')];

  const lines = [];
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.data.trim();
    if (!text) continue;
    const element = node.parentElement;
    const style = getComputedStyle(element);
    const drawing = element.closest('svg');
    const size = parseFloat(style.fontSize);
    if (![28, 36, 44, 88].includes(size)) report('size', `${size}px ${text}`);
    if (document.documentElement.dataset.cover === 'red' && [style.color, style.fill].includes('rgb(2, 66, 155)')) report('blue in the red style', text);
    if (element.closest('.section-title') || drawing) continue;
    const card = element.closest('.nsfc-card,.nsfc-panel,.nsfc-lead,.nsfc-conclusion');
    const range = document.createRange();
    range.selectNodeContents(node);
    // Lines are measured without the space above and below the letters.
    for (const part of range.getClientRects()) {
      if (part.width < 1) continue;
      const middle = (part.top + part.bottom) / 2;
      const line = {text, block: element.closest('p,li,h3,dt,dd,b,small,figcaption,span,div'), left: part.left, right: part.right, top: middle - size * 0.45, bottom: middle + size * 0.45};
      if (!element.closest('.nsfc-image') && (line.left < 119 || line.right > 1801)) report('margin', `${Math.round(line.left)}–${Math.round(line.right)} ${text}`);
      if (line.bottom > (card ? card.getBoundingClientRect().bottom : 984)) report('leaves its card', text);
      if (!element.closest('.nsfc-image') && pictures.map(box).some(picture => line.left < picture.right - 1 && line.right > picture.left + 1
        && line.top < picture.bottom - 1 && line.bottom > picture.top + 1)) report('under a picture', text);
      lines.push(line);
    }
  }
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    if (a.block !== b.block && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) report('overlap', `${a.text} / ${b.text}`);
  }));

  for (const element of content.querySelectorAll('*')) {
    if (element.closest('svg')) continue;
    const {boxShadow, borderRadius} = getComputedStyle(element);
    const card = element.matches('.nsfc-card,.nsfc-panel:not(.nsfc-lead)');
    if (card ? !boxShadow.endsWith(') 0px 10px 30px 0px') : boxShadow !== 'none') report('shadow', `${element.className}: ${boxShadow}`);
    if ((card || element.matches('.nsfc-conclusion')) && borderRadius !== '5px') report('round corners', `${element.className}: ${borderRadius}`);
  }
  for (const picture of pictures) {
    const {width, height} = picture.getBoundingClientRect();
    const size = `${Math.round(width)} × ${Math.round(height)}`;
    if (width * height < 1920 * 1080 * 0.02) report('picture too small', size);
    if (ordinary && Math.abs(width / height - (picture.matches('.nsfc-photo') ? 5 / 7 : 3 / 2)) > 0.01) report('shape of a picture', size);
  }
  for (const row of content.querySelectorAll('.nsfc-even')) {
    const heights = [...row.querySelectorAll('.nsfc-image')].map(picture => Math.round(picture.getBoundingClientRect().height));
    if (new Set(heights).size > 1) report('pictures in one row', heights.join(' / '));
  }

  if (ordinary && content.matches('.nsfc-content')) {
    // Two conclusions next to each other share the place of one.
    const [first, last] = ['.nsfc-lead', '.nsfc-conclusion'].map(selector => [...content.querySelectorAll(selector)].map(box).reduce((a, b) => (
      {left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom)})));
    const places = {first, last};
    const cards = [...content.querySelectorAll('.nsfc-card')].map(box);
    const expected = {first: {left: 80, top: 144, right: 1840, bottom: 224}, last: {left: 80, top: 904, right: 1840, bottom: 984}};
    if (JSON.stringify(places) !== JSON.stringify(expected)) report('first line or conclusion', JSON.stringify(places));
    if (Math.min(...cards.map(card => card.top)) !== 252 || Math.max(...cards.map(card => card.bottom)) !== 876) report('height of the cards', JSON.stringify(cards));
    for (const card of cards) {
      if (![80, 680, 1280].includes(card.left) || ![640, 1240, 1840].includes(card.right)) report('columns', JSON.stringify(card));
    }
    for (const heading of content.querySelectorAll('.nsfc-row>h3')) {
      const [inner, outer] = [heading, heading.parentElement].map(box);
      if (inner.top !== outer.top || inner.bottom !== outer.bottom || inner.left !== outer.left) report('upright heading', JSON.stringify([inner, outer]));
      if (getComputedStyle(heading, '::after').content !== 'none') report('upright heading', 'has no room for the building');
    }
  }
  return found;
});

// Runs in the page, on a picture of a heading bar without its text. Colors are told apart by their
// contrast to white: the bar has more than 4.5, the building less.
const surveyBar = async base64 => {
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const {width, height} = image;
  const canvas = new OffscreenCanvas(width, height).getContext('2d');
  canvas.drawImage(image, 0, 0);
  const {data} = canvas.getImageData(0, 0, width, height);
  const contrast = (x, y) => {
    const [r, g, b] = [0, 1, 2].map(channel => {
      const value = data[(y * width + x) * 4 + channel] / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  };
  const places = (left, right, top, bottom) => {
    const found = [];
    for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) found.push({x, y, contrast: contrast(x, y)});
    return found;
  };
  const range = found => [Math.min(...found.map(place => place.contrast)), Math.max(...found.map(place => place.contrast))];
  // Without its upper corners, which are round.
  const edges = [[5, width - 5, 0, 1], [0, width, height - 1, height], [0, 1, 5, height], [width - 1, width, 5, height]];
  const light = places(5, width - 5, 0, height).filter(place => place.contrast < 4.5);
  const [xs, ys] = ['x', 'y'].map(axis => light.map(place => place[axis]));
  const building = light.length ? {left: Math.min(...xs), right: Math.max(...xs) + 1, top: Math.min(...ys), bottom: Math.max(...ys) + 1} : null;
  let uneven = 0;
  for (let x = 5; x < width - 5; x++) {
    if (building && x >= building.left && x < building.right) continue;
    const [low, high] = range(places(x, x + 1, 0, height));
    uneven = Math.max(uneven, high - low);
  }
  return {height, edge: Math.min(...edges.map(edge => range(places(...edge))[0])), building, uneven};
};

// Run in the page: the building of the cover and the one of the heading bars side by side, black on white,
// both as wide as in a heading bar and enlarged four times; then how many of the 256 rows have a
// different outline. The heading bars show fewer and thicker bars, but the same stories and wings.
const drawBuildings = red => {
  const parts = document.getElementById(red ? 'art-red' : 'art-tech').querySelectorAll(red ? ':scope>path' : '.cv-block,.cv-tower,.cv-star');
  const sheet = document.body.appendChild(document.createElement('div'));
  sheet.id = 'buildings';
  sheet.style.cssText = 'position:fixed;z-index:99;inset:0 auto auto 0;width:512px;height:256px;background:#fff';
  sheet.innerHTML = `<svg viewBox="1189 332.6 622 622" style="position:absolute;width:256px;filter:brightness(0)">${[...parts].map(part => part.outerHTML).join('')}</svg>`
    + '<div style="position:absolute;left:256px;width:64px;height:64px;transform:scale(4);transform-origin:0 0;background:var(--hall);filter:brightness(0)"></div>';
};
const compareBuildings = async base64 => {
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = new OffscreenCanvas(512, 256).getContext('2d');
  canvas.drawImage(image, 0, 0);
  const {data} = canvas.getImageData(0, 0, 512, 256);
  const outline = (left, y) => {
    const dark = Array.from({length: 256}, (_, x) => x).filter(x => data[(y * 512 + left + x) * 4] < 128);
    return dark.length ? [dark[0], dark.at(-1)] : [128, 128];
  };
  return Array.from({length: 256}, (_, y) => [outline(0, y), outline(256, y)])
    .filter(([cover, heading]) => cover.some((end, side) => Math.abs(end - heading[side]) > 6)).length;
};

(async () => {
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  try {
    for (const theme of ['tech', 'light', 'red']) {
      const page = await browser.newPage({viewport: {width: 1920, height: 1080}, reducedMotion: 'reduce'});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      let body;
      await page.route('http://deck.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body}));
      for (const {name, html, ordinary = false} of decks) {
        body = html;
        await page.goto('about:blank');
        await page.goto(`http://deck.test/HIT-HTML.html?theme=${theme}#/2`, {waitUntil: 'load'});
        await page.evaluate(() => document.fonts.ready);
        assert.deepEqual(await page.evaluate(survey, ordinary), [], `${name} (${theme}) must follow the rules for content pages`);
      }
      // The presenter shows the next page inside a button, and a button centers its text.
      assert.equal(await page.evaluate(() => {
        const button = document.body.appendChild(document.createElement('button'));
        button.append(document.querySelectorAll('#stage > .slide')[5].cloneNode(true));
        const align = getComputedStyle(button.querySelector('.nsfc-lead')).textAlign;
        button.remove();
        return align;
      }), 'left', 'a preview must not center the text of a page');
      body = template;
      await page.goto('about:blank');
      await page.goto(`http://deck.test/HIT-HTML.html?theme=${theme}#/4`, {waitUntil: 'load'});
      await page.addStyleTag({content: '.nsfc-card>h3{color:#0000!important}'});
      // The narrow card is one without a picture: a picture would hide what drops out of the heading bar.
      for (const [index, width, headings] of [[6, 560, ['', '标'.repeat(11), `${'标'.repeat(11)}i`, '标'.repeat(12), '标'.repeat(13)]], [5, 1160, ['']]]) {
        await page.evaluate(number => {location.hash = `#/${number}`;}, index);
        const bar = page.locator(`#stage > .slide.active:nth-child(${index + 1}) .nsfc-card>h3`).first();
        const {x, y} = await bar.boundingBox();
        const below = [];
        for (const heading of headings) {
          if (heading) await bar.evaluate((element, text) => {element.textContent = text;}, heading);
          const {height, edge, building, uneven} = await page.evaluate(surveyBar, (await bar.screenshot()).toString('base64'));
          const end = await bar.evaluate(element => {
            const range = document.createRange();
            range.selectNodeContents(element);
            return Math.round(range.getBoundingClientRect().right - element.getBoundingClientRect().left);
          });
          const where = `the heading bar ${width}px wide (${theme}, text up to ${end}px)`;
          assert.equal(height, 64, `${where} must be 64px high`);
          assert.ok(edge > 4.5, `${where} must be a whole rectangle, in its own color along every edge: ${edge}`);
          assert.ok(uneven < 0.3, `${where} must be plain next to the building: ${uneven}`);
          if (end <= width - 124) {
            assert.ok(building && building.top >= 3 && building.top <= 5, `${where} must show the building up to its star: ${JSON.stringify(building)}`);
            assert.deepEqual([building.left, building.right, building.bottom], [width - 104, width - 40, 59],
              `${where} must show the building 40px from its right end and 5px above its lower edge`);
          } else {
            assert.equal(building, null, `${where} must not show the building closer than 20px to its text`);
          }
          below.push((await page.screenshot({clip: {x, y: y + 64, width, height: 100}})).toString('base64'));
        }
        assert.equal(new Set(below).size, 1, `a building without room must not appear below the heading bar (${theme})`);
      }
      await page.evaluate(drawBuildings, theme === 'red');
      const different = await page.evaluate(compareBuildings, (await page.locator('#buildings').screenshot()).toString('base64'));
      assert.ok(different <= 20, `the building of the heading bars must have the outline of the one on the cover (${theme}): ${different} rows differ`);
      // The heading bars of the light style are blue, so they show the building of the tech style.
      const {hall, colors} = await page.evaluate(red => {
        const style = getComputedStyle(document.documentElement);
        return {hall: style.getPropertyValue('--hall'), colors: red
          ? [...document.querySelectorAll('#art-g-gold stop')].map(stop => stop.getAttribute('stop-color')).concat(document.querySelector('#art-red>path:last-of-type').getAttribute('fill'))
          : ['--cv-block', '--cv-tower', '--cv-star'].map(name => style.getPropertyValue(name))};
      }, theme === 'red');
      assert.equal(colors.length, 3);
      for (const color of theme === 'light' ? [] : colors) {
        assert.ok(hall.includes(`'${encodeURIComponent(color)}'`), `the building of the heading bars must have the colors of the one on the cover (${theme}): ${color}`);
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log(`content pages OK: ${decks.map(deck => deck.name).join(', ')} keep the sizes, the columns and the shape of the pictures in every style`);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
