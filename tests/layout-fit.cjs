// Long titles, many chapters and long closing lines must stay readable in every style:
// nothing overlaps, leaves the slide or runs into the emblem.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const template = fs.readFileSync(path.join(__dirname, '..', 'HIT-HTML.html'), 'utf8');
const replace = (html, from, to) => {
  assert.ok(html.includes(from), `the template no longer contains ${from}`);
  return html.replace(from, to);
};
const chapters = ['研究背景与意义', '国内外研究现状', '研究内容', '关键技术', '实验结果分析', '总结与展望'];
let deck = replace(template, '在此填写汇报题目', '面向复杂工业场景的多模态感知与自主决策关键方法研究及其在重大装备中的应用示范');
deck = replace(deck, 'Enter Your Presentation Title Here', 'Key Methods of Multimodal Perception and Autonomous Decision Making for Complex Industrial Scenes and Major Equipment');
deck = deck.replace(/sections:\[[^\]]*\]/, `sections:[${chapters.map((title, index) => `{title:'${title}',page:${index + 3}}`).join(',')}]`);
deck = deck.replace(/(class="closing-title[^"]*"[^>]*>)[^<]*/, '$1恳请各位老师同学批评指正');

(async () => {
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  try {
    for (const theme of ['tech', 'tech-light', 'party']) {
      const page = await browser.newPage({viewport: {width: 1920, height: 1080}, reducedMotion: 'reduce'});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const label = name => `${name} (${theme})`;
      const open = async body => {
        await page.unrouteAll();
        await page.route('http://deck.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body}));
        await page.goto('about:blank');
        await page.goto(`http://deck.test/HIT-HTML.html?theme=${theme}#/0`, {waitUntil: 'load'});
        await page.evaluate(() => document.fonts.ready);
      };
      // Generated decks shrink any element that overflows its box, so a short title must not.
      await open(template);
      assert.deepEqual(await page.locator('.blueprint-cover h1').evaluate(title => ({
        size: getComputedStyle(title).fontSize, overflows: title.scrollHeight > title.clientHeight + 1,
      })), {size: '120px', overflows: false}, label('a short title must keep its large size'));

      await open(deck);
      const boxes = await page.evaluate(() => {
        // Measure the drawn lines, not the element: overflowing text is taller than its box.
        const text = element => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const lines = [...range.getClientRects()].filter(line => line.width > 1);
          return {left: Math.min(...lines.map(line => line.left)), right: Math.max(...lines.map(line => line.right)),
            top: Math.min(...lines.map(line => line.top)), bottom: Math.max(...lines.map(line => line.bottom)), size: parseFloat(getComputedStyle(element).fontSize)};
        };
        const find = selector => [...document.querySelectorAll(selector)].map(text);
        return {title: find('.blueprint-cover h1')[0], english: find('.cover-subtitle')[0], details: find('.cover-meta')[0],
          chapters: find('.contents-name'), closing: find('.closing-title')[0]};
      });
      assert.ok(boxes.title.bottom - boxes.english.top < boxes.title.size * 0.25, label('the title must end above the English title'));
      assert.ok(boxes.english.bottom <= boxes.details.top, label('the English title must end above the details'));
      assert.ok(boxes.title.size >= 48 && boxes.details.bottom < 735, label('the cover text must stay large and above the building'));
      assert.equal(boxes.chapters.length, chapters.length);
      boxes.chapters.forEach((chapter, index) => {
        const next = boxes.chapters[index + 1];
        assert.ok(chapter.size >= 48 && chapter.right <= (next ? next.left - 16 : 1800), label(`chapter ${index + 1} must fit its column`));
        assert.ok(chapter.bottom - chapter.top <= chapter.size * 3.2, label(`chapter ${index + 1} must take at most two lines`));
      });
      assert.ok(boxes.closing.right <= 1805 && boxes.closing.left >= 600, label(`the closing line must keep clear of the building, got ${JSON.stringify(boxes.closing)}`));
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('layout OK: short and 38-character titles, six chapters and a 12-character closing line fit in every style');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
