// T cycles through the styles, and a click on a name in the panel picks one: in a single window, in
// the overview, and in the workbench and audience windows together, whether the deck is served or
// opened as a local file.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const fs = require('node:fs');
const {chromium} = require('playwright');

const file = path.join(__dirname, '..', 'HIT-HTML.html');
const body = fs.readFileSync(file, 'utf8');
const names = {tech: '科技版', light: '浅色版', red: '红色版'};
const theme = page => page.evaluate(() => document.documentElement.dataset.cover);
const slide = page => page.evaluate(() => [...document.querySelectorAll('#stage > .slide')].findIndex(item => item.classList.contains('active')));
const indicator = page => page.locator('#theme-switch').evaluate(panel => panel.classList.contains('visible')
  ? {names: [...panel.children].map(item => item.textContent), current: panel.querySelector('[aria-pressed=true]').textContent} : null);
const place = (page, id) => page.locator(id).evaluate(element => {const {x, y, width, height} = element.getBoundingClientRect(); return {x, y, width, height};});
const becomes = (page, value) => page.waitForFunction(expected => document.documentElement.dataset.cover === expected, value, {timeout: 5000});

(async () => {
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  const errors = [];
  const open = async (url) => {
    const context = await browser.newContext({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'});
    await context.addInitScript(() => {window.getScreenDetails = undefined;});
    await context.route('http://deck.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body}));
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    await page.goto(url, {waitUntil: 'load'});
    return {context, page};
  };
  const present = async (context, page) => {
    const popup = context.waitForEvent('page');
    await page.keyboard.press('s');
    const audience = await popup;
    await audience.waitForLoadState();
    await page.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
    await audience.waitForFunction(() => document.documentElement.dataset.role === 'audience');
    return audience;
  };

  try {
    for (const [kind, url] of [['served', 'http://deck.test/HIT-HTML.html'], ['local file', pathToFileURL(file).href]]) {
      const label = text => `${text} (${kind})`;

      // --- one window ---------------------------------------------------------------------
      const single = await open(`${url}#/3`);
      let page = single.page;
      assert.equal(await indicator(page), null, label('nothing is shown before T is pressed'));
      for (const next of ['light', 'red', 'tech', 'light']) {
        await page.keyboard.press('t');
        assert.equal(await theme(page), next, label(`T must switch to ${next}`));
        assert.deepEqual(await indicator(page), {names: Object.values(names), current: names[next]}, label('the indicator must name the style'));
        assert.equal(new URL(page.url()).searchParams.get('theme'), next, label('the address must keep the style'));
        assert.equal(await slide(page), 3, label('the page must not change'));
      }
      for (const keys of ['Control+t', 'Meta+t', 'Alt+t']) {
        await page.keyboard.press(keys);
        assert.equal(await theme(page), 'light', label(`${keys} must be left to the browser`));
      }
      await page.keyboard.down('t');
      await page.keyboard.down('t');
      await page.keyboard.up('t');
      assert.equal(await theme(page), 'red', label('holding T must switch once'));
      await page.reload({waitUntil: 'load'});
      assert.deepEqual([await theme(page), await slide(page)], ['red', 3], label('a refresh must keep the style and the page'));
      await page.keyboard.press('g');
      await page.keyboard.press('Shift+T');
      assert.deepEqual([await theme(page), await page.locator('#overview-modal').evaluate(modal => modal.open)], ['tech', true], label('T must work inside the overview'));
      // The overview covers the page, so the panel has to be inside it to be seen and clicked.
      await page.locator('#theme-switch button', {hasText: names.red}).click({timeout: 3000});
      assert.deepEqual([await theme(page), await page.locator('#overview-modal').evaluate(modal => modal.open)], ['red', true], label('a click inside the overview must pick a style'));
      await page.keyboard.press('Escape');

      // --- one row in the middle ----------------------------------------------------------
      const shown = id => page.locator(id).evaluate(element => element.classList.contains('visible'));
      const near = (actual, expected, text) => assert.ok(Math.abs(actual - expected) <= 1.5, label(`${text}: ${actual} instead of ${expected}`));
      const right = box => box.x + box.width;
      await page.mouse.move(300, 200);
      await page.keyboard.press('t');
      await page.locator('#toast.visible').waitFor({timeout: 3000});
      const bar = await place(page, '#theme-switch'), toast = await place(page, '#toast');
      assert.ok(toast.x >= right(bar) + 8, label('the message must stand apart, right of the style names'));
      near(toast.y + toast.height / 2, bar.y + bar.height / 2, 'both must be on one row');
      near((bar.x + right(toast)) / 2, 1366 / 2, 'the row must be centred');
      await page.waitForFunction(() => !document.getElementById('toast').classList.contains('visible'), null, {timeout: 5000});
      assert.equal(await shown('#theme-switch'), true, label('the style names must outlast the message'));
      const alone = await place(page, '#theme-switch');
      near(alone.x + alone.width / 2, 1366 / 2, 'without the message the style names must return to the middle');
      await page.waitForFunction(() => getComputedStyle(document.getElementById('theme-switch')).visibility === 'hidden', null, {timeout: 4000});
      assert.equal(await page.evaluate(({x, y}) => !!document.elementFromPoint(x + 20, y + 20).closest('.notices'), alone), false, label('hidden names must not catch clicks'));

      // --- the mouse ----------------------------------------------------------------------
      await page.keyboard.press('t');
      await page.locator('#toast.visible').waitFor({timeout: 3000});
      const before = await place(page, '#theme-switch');
      const target = await place(page, '#theme-switch button:nth-child(2)');
      const [x, y] = [target.x + target.width / 2, target.y + target.height / 2];
      await page.mouse.move(x, y + 60);
      await page.waitForFunction(() => document.body.classList.contains('controls-visible'));
      await page.mouse.move(x, y, {steps: 4});
      for (let i = 0; i < 3; i += 1) {
        await page.waitForTimeout(2000);
        assert.deepEqual([await place(page, '#theme-switch'), await shown('#toast')], [before, true], label('nothing may move while the mouse is on the row'));
        await page.mouse.move(x + i, y);
      }
      const slideBefore = await slide(page);
      await page.mouse.click(x, y);
      assert.deepEqual([await theme(page), (await indicator(page)).current, await slide(page)], ['light', names.light, slideBefore], label('a click must pick exactly that style'));
      near((await place(page, '#theme-switch')).x, before.x, 'the names must stay under the mouse after a click');
      await page.keyboard.press('Space');
      assert.deepEqual([await theme(page), await slide(page)], ['light', slideBefore + 1], label('after a click the space bar must turn the page'));
      await page.waitForTimeout(3900);
      near((await place(page, '#theme-switch')).x, before.x, 'the names must not slide under a resting mouse');
      await page.waitForFunction(() => !document.querySelector('#toast.visible,#theme-switch.visible'), null, {timeout: 4000});
      await page.emulateMedia({media: 'print'});
      assert.equal(await page.locator('#notices').evaluate(row => getComputedStyle(row).display), 'none', label('the indicator must not be printed'));
      await single.context.close();

      // --- workbench and audience ---------------------------------------------------------
      const dual = await open(`${url}#/3`);
      page = dual.page;
      await page.keyboard.press('t');
      let audience = await present(dual.context, page);
      assert.deepEqual([await theme(page), await theme(audience)], ['light', 'light'], label('a new audience window must open in the current style'));
      await page.keyboard.press('t');
      await becomes(audience, 'red');
      assert.equal((await indicator(page)).current, names.red);
      assert.equal(await indicator(audience), null, label('the audience must not see the indicator of the workbench'));
      await page.waitForFunction(() => !document.getElementById('theme-switch').classList.contains('visible'), null, {timeout: 6000});
      await audience.keyboard.press('t');
      await becomes(page, 'tech');
      assert.deepEqual([await theme(audience), await indicator(page)], ['tech', null], label('T in the audience window must reach the workbench'));
      assert.equal(await audience.locator('#toast.visible').count(), 0, label('the audience must not see how to save the style'));
      await audience.locator('#theme-switch button', {hasText: names.red}).click({timeout: 3000});
      await becomes(page, 'red');
      await page.keyboard.press('t');
      await becomes(audience, 'tech');
      await page.locator('#theme-switch button', {hasText: names.tech}).click({timeout: 3000});
      assert.equal(await theme(page), 'tech', label('a click on the current style changes nothing'));
      await page.keyboard.press('t');
      await becomes(audience, 'light');
      await page.keyboard.press('ArrowRight');
      await audience.waitForFunction(() => location.hash === '#/4');
      assert.deepEqual([await theme(page), await theme(audience)], ['light', 'light'], label('turning pages must keep the style'));
      await page.locator('#presenter-slide').focus();
      await page.keyboard.press('t');
      assert.equal(await theme(page), 'light', label('T must stay available to the page list'));
      await audience.close();
      await page.waitForFunction(() => !document.getElementById('presenter-status').classList.contains('connected'), null, {timeout: 12000});
      const reopened = dual.context.waitForEvent('page');
      await page.locator('#presenter-open').click();
      audience = await reopened;
      await audience.waitForFunction(() => document.documentElement.dataset.role === 'audience');
      await becomes(audience, 'light');
      await dual.context.close();
    }
    assert.deepEqual(errors, []);
    console.log('theme switch OK: T and the mouse switch the three styles in one window, the overview and both presentation windows');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
