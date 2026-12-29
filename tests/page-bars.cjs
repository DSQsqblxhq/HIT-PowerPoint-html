// The bars above and below a content page: where a click leads, how far the progress has got, and that
// titles and chapter names stay clear of what stands next to them. Also how keys are written everywhere.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

const template = fs.readFileSync(path.join(__dirname, '..', 'HIT-HTML.html'), 'utf8');
const page = (html, name) => {
  const found = new RegExp(`<section class="slide[^"]*"[^>]*aria-label="${name}"[^>]*>[\\s\\S]*?</section>`).exec(html);
  assert.ok(found, `the template no longer contains the page ${name}`);
  return found[0];
};
const chapters = (html, titles) =>
  html.replace(/sections:\[[^\]]*\]/, `sections:[${titles.map((title, index) => `{title:'${title}',page:${index + 3}}`).join(',')}]`);

const slide = window => window.evaluate(() => [...document.querySelectorAll('#stage > .slide')].findIndex(item => item.classList.contains('active')));
const overviewOpen = window => window.locator('#overview-modal').evaluate(modal => modal.open);
const part = (window, selector) => window.locator(`.slide.active ${selector}`);

(async () => {
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  const errors = [];
  const open = async (html, {at = 4, platform} = {}) => {
    const context = await browser.newContext({viewport: {width: 1920, height: 1080}, reducedMotion: 'reduce'});
    await context.addInitScript(() => {window.getScreenDetails = undefined;});
    if (platform) await context.addInitScript(name => {Object.defineProperty(navigator, 'platform', {get: () => name});}, platform);
    await context.route('http://deck.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
    context.on('page', opened => opened.on('pageerror', error => errors.push(error.message)));
    const window = await context.newPage();
    await window.goto(`http://deck.test/HIT-HTML.html#/${at}`, {waitUntil: 'load'});
    await window.evaluate(() => document.fonts.ready);
    return window;
  };

  try {
    // --- where a click leads ----------------------------------------------------------------------
    {
      const window = await open(template);
      const bars = await window.evaluate(() => [...document.querySelectorAll('#stage > .slide')].map(item => item.querySelectorAll('.page-header,.page-footer').length));
      assert.deepEqual(bars, [0, 0, 2, 2, 2, 2, 2, 0, 2], 'only content pages have the bars');
      for (const [selector, target, hint] of [['.centenary', 0, '首页Home'], ['.school-wordmark', 7, '结束页'], ['.motto', 1, '目录']]) {
        assert.equal(await part(window, `${selector} .hint`).textContent(), hint);
        await part(window, selector).click();
        assert.equal(await slide(window), target, `${selector} must lead to page ${target + 1}`);
        await window.evaluate(() => {location.hash = '#/4';});
        await window.waitForFunction(() => document.querySelectorAll('#stage > .slide')[4].classList.contains('active'));
      }
      assert.equal(await part(window, '.page-number .hint').textContent(), '总览G');
      await part(window, '.page-number').click();
      assert.equal(await overviewOpen(window), true, 'the page number must open the overview');
      await window.keyboard.press('Escape');
      assert.equal(await overviewOpen(window), false);
      await window.keyboard.press('Space');
      assert.deepEqual([await overviewOpen(window), await slide(window)], [false, 5], 'a space must turn the page after a click');
      // The name of the current chapter leads to the page that is already shown.
      await part(window, '.chapter-link').nth(2).click();
      await window.keyboard.press('Space');
      assert.equal(await slide(window), 6, 'no button may keep the focus after a click');
      await window.context().close();
    }

    // --- decks without some of these pages -----------------------------------------------------------
    {
      const blank = page(template, '空白母版');
      const closing = page(template, '结束页');
      let window = await open(template.replace(blank, ''));
      assert.equal(await part(window, '.school-wordmark .hint').textContent(), '结束页End');
      await part(window, '.school-wordmark').click();
      assert.equal(await slide(window), 7, 'the closing page is the last page here');
      await window.context().close();

      window = await open(template.replace(closing, ''));
      assert.equal(await part(window, '.school-wordmark .hint').textContent(), '尾页End');
      await part(window, '.school-wordmark').click();
      assert.equal(await slide(window), 7, 'without a closing page the name must lead to the last page');
      await window.context().close();

      window = await open(template.replace(page(template, '汇报提纲'), ''), {at: 3});
      assert.equal(await part(window, '.motto').isDisabled(), true, 'without a contents page the motto leads nowhere');
      await window.context().close();
    }

    // --- both presentation windows ---------------------------------------------------------------------
    {
      const window = await open(template);
      const popup = window.context().waitForEvent('page');
      await window.keyboard.press('s');
      const audience = await popup;
      await window.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
      await audience.waitForFunction(() => document.querySelector('.slide.active .motto'));
      await part(audience, '.motto').click();
      await window.waitForFunction(() => document.getElementById('presenter-counter').textContent.startsWith('2 /'), null, {timeout: 5000});
      // The two keys named on the workbench's buttons turn pages in either window.
      await window.bringToFront();
      await window.keyboard.press('Period');
      await audience.waitForFunction(() => document.querySelectorAll('#stage > .slide')[2].classList.contains('active'), null, {timeout: 5000});
      await audience.bringToFront();
      await audience.keyboard.press('Shift+Comma');
      await window.waitForFunction(() => document.getElementById('presenter-counter').textContent.startsWith('2 /'), null, {timeout: 5000});
      await window.context().close();
    }

    // --- progress and layout ------------------------------------------------------------------------------
    const titles = {
      two: ['研究背景', '研究内容与结果'],
      four: ['研究背景', '研究内容', '实验结果', '总结展望'],
      english: ['Background', 'Methods and Materials', 'Results', 'Conclusion'],
      five: ['研究背景与意义', '科学问题', '研究方法与技术路线', '实验结果', '总结与展望'],
      six: ['研究背景与意义', '国内外研究现状', '研究方法与技术路线', '实验结果分析', '讨论', '总结与展望'],
    };
    const long = '只改变冰面温度并逐点测量摩擦系数，就能找到最滑的温度，也能解释静止时为什么滑';
    for (const [name, list] of Object.entries(titles)) {
      // Page 3 belongs to chapter 1, page 4 to chapter 2 and so on; what is left stays in the last chapter.
      let count = 0;
      let html = chapters(template, list).replace(/(<section class="slide"[^>]*data-section=")\d+(")/g,
        (match, before, after) => `${before}${Math.min(count++, list.length - 1)}${after}`);
      html = html.replace('研究方法与技术路线</h2>', `${long}</h2>`);
      const window = await open(html);
      const measured = await window.evaluate(() => {
        const text = (element) => {
          const range = document.createRange();
          range.selectNodeContents(element.firstChild);
          const {left, right, top, bottom} = range.getBoundingClientRect();
          return {left, right, top, bottom};
        };
        const box = element => {const {left, right, top, bottom} = element.getBoundingClientRect(); return {left, right, top, bottom};};
        const strokes = [...document.getElementById('footer-wave').getAttribute('d').matchAll(/M(\d+) 68v-([\d.]+)/g)].map(([, x, height]) => ({x: Number(x), height: Number(height)}));
        return {
          strokes,
          pages: [...document.querySelectorAll('#stage > .slide')].filter(item => item.querySelector('.page-footer') && Number(item.dataset.section) >= 0).map(item => ({
            lit: Number(item.querySelector('.footer-art svg').getAttribute('width')),
            section: Number(item.dataset.section),
            title: text(item.querySelector('.section-title')),
            icon: box(item.querySelector('.centenary')),
            school: box(item.querySelector('.school-wordmark')),
            rule: box(item.querySelector('.header-rule')),
            motto: text(item.querySelector('.motto')),
            number: text(item.querySelector('.page-number')),
            columns: [...item.querySelectorAll('.chapter-link')].map(box),
            names: [...item.querySelectorAll('.chapter-link')].map(text),
          })),
        };
      });
      const label = text => `${text} (${name})`;
      const highest = (left, right) => Math.max(...measured.strokes.filter(({x}) => x >= left && x <= right).map(({height}) => height));
      let lit = 0;
      for (const [index, item] of measured.pages.entries()) {
        assert.ok(item.title.left >= item.icon.right + 40 && item.title.right <= item.school.left - 20, label(`the title of page ${index + 3} must stay between the building and the name`));
        assert.ok(Math.abs((item.title.left + item.title.right) / 2 - 960) < 1.5, label('the title must stand in the middle'));
        assert.ok(item.title.bottom <= item.rule.top + 8, label('the title must stand above the rule'));
        const texts = [item.motto, ...item.names, item.number];
        texts.slice(1).forEach((next, at) => assert.ok(next.left >= texts[at].right + 8, label(`text ${at + 2} of the bottom bar must keep clear of its neighbour`)));
        item.names.forEach((chapter, at) => {
          const column = item.columns[at];
          assert.ok(Math.abs((chapter.left + chapter.right - column.left - column.right) / 2) < 1.5, label(`chapter ${at + 1} must stand in the middle of its column`));
          assert.ok(highest(chapter.left, chapter.right) <= 10, label(`the progress must stay low under chapter ${at + 1}`));
        });
        assert.ok(highest(0, item.motto.right) <= 8, label('the progress must stay low under the motto'));
        assert.ok(item.lit > lit, label(`page ${index + 3} must be further than the page before`));
        lit = item.lit;
      }
      // Six chapters have only five pages here, so the last chapter is still ahead.
      assert.equal(lit === 1920, measured.pages.at(-1).section === list.length - 1, label('only the end of the last chapter lights the whole bar'));
      await window.context().close();
    }

    // --- how keys are written ------------------------------------------------------------------------------
    {
      const window = await open(template);
      const found = await window.evaluate(() => ({
        titles: [...document.querySelectorAll('[title]')].map(item => item.title).filter(title => /（[^）]*[A-Za-z←→][^）]*）/.test(title)),
        controls: [...document.querySelectorAll('.controls button')].map(item => item.textContent),
        caps: [...document.querySelectorAll('.p-console .p-btn,.p-overview .p-btn')].filter(item => item.querySelector('kbd')).map(item => item.textContent),
        styles: [...new Set([...document.querySelectorAll('kbd')].map(item => {const {borderTopWidth, borderRadius} = getComputedStyle(item); return `${borderTopWidth} ${borderRadius}`;}))],
      }));
      assert.deepEqual(found.titles, [], 'keys belong in a box, not in a tooltip');
      assert.deepEqual(found.controls, ['←', '→', '全屏', '总览', '演讲', '换屏', '打印'], 'the control bar names no keys');
      assert.deepEqual(found.caps, ['打开播放窗O', '副屏全屏F', '总览G', '退出Esc', '重置R', '上一页<', '下一页>', '关闭Esc']);
      assert.deepEqual(found.styles, ['1px 4px'], 'every key must look the same');
      // "<" and ">" share their keys with the comma and the full stop.
      const press = (target, key) => target.evaluate(name => {document.body.dispatchEvent(new KeyboardEvent('keydown', {key: name, bubbles: true, cancelable: true}));}, key);
      for (const [back, on] of [[',', '.'], ['<', '>'], ['，', '。'], ['《', '》']]) {
        await press(window, on);
        assert.equal(await slide(window), 5, `${on} must turn to the next page`);
        await press(window, back);
        assert.equal(await slide(window), 4, `${back} must turn to the page before`);
      }
      await window.keyboard.press('Period');
      await window.keyboard.press('Shift+Period');
      await window.keyboard.press('Comma');
      assert.equal(await slide(window), 5, 'the keys must work with and without Shift');
      await window.keyboard.press('Control+Period');
      await window.keyboard.press('Alt+Comma');
      assert.equal(await slide(window), 5, 'combinations belong to the browser');
      await window.keyboard.press('f');
      await window.waitForFunction(() => !!document.fullscreenElement);
      await window.waitForFunction(() => document.getElementById('fullscreen').textContent === '退出全屏', null, {timeout: 3000});
      await window.context().close();

      const mac = await open(template, {platform: 'MacIntel'});
      assert.equal(await mac.locator('.p-keys span').last().textContent(), '另存⌘S');
      await mac.keyboard.press('t');
      await mac.waitForFunction(() => document.querySelector('#toast.visible')?.textContent === '另存为浅色版⌘S', null, {timeout: 5000});
      await mac.context().close();
    }

    assert.deepEqual(errors, []);
    console.log('page bars OK: the building, the name, the motto and the page number lead where they should, and nothing touches with two to six chapters');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
