// Capture the README previews of every style as 960px WebP files.
//
//   npm run screenshots              -> docs/screenshots/
//   npm run screenshots -- some/dir  -> some/dir (CI uses this as a smoke test)
//
// A JavaScript error, a wrong style or a presenter that cannot connect fails the run.
// HIT_CHROME_CHANNEL=chrome uses an installed browser instead of Playwright's Chromium.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const root = path.join(__dirname, '..');
const output = path.resolve(process.argv[2] || path.join(root, 'docs', 'screenshots'));
const deck = pathToFileURL(path.join(root, 'HIT-HTML.html')).href;

// `from` visits another page first: the contents page then shows how far the talk has got.
const shots = [
  {name: 'cover-tech', theme: 'tech', page: 1},
  {name: 'cover-light', theme: 'light', page: 1},
  {name: 'cover-party', theme: 'party', page: 1},
  {name: 'contents-tech', theme: 'tech', page: 2, from: 5},
  {name: 'contents-light', theme: 'light', page: 2, from: 5},
  {name: 'contents-party', theme: 'party', page: 2, from: 5},
  {name: 'content', theme: 'tech', page: 4},
  {name: 'route', theme: 'party', page: 5},
  {name: 'ending', theme: 'light', page: 8},
];

(async () => {
  const browser = await chromium.launch({channel: process.env.HIT_CHROME_CHANNEL || undefined});
  try {
    fs.mkdirSync(output, {recursive: true});
    // Half scale renders the 1920px stage straight to 960px, at least twice the width used in the README.
    const context = await browser.newContext({
      viewport: {width: 1920, height: 1080}, deviceScaleFactor: 0.5, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai',
    });
    await context.addInitScript(() => {window.getScreenDetails = undefined;});
    const errors = [];
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const page = await context.newPage();
    const encoder = await browser.newPage();

    const save = async (name) => {
      const png = await page.screenshot({animations: 'disabled'});
      const webp = await encoder.evaluate(async (data) => {
        const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
        const bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({type: 'image/webp', quality: 0.86});
        const encoded = new Uint8Array(await blob.arrayBuffer());
        return {type: blob.type, width: bitmap.width, data: btoa(Array.from(encoded, byte => String.fromCharCode(byte)).join(''))};
      }, png.toString('base64'));
      assert.deepEqual([webp.type, webp.width], ['image/webp', 960]);
      fs.writeFileSync(path.join(output, `${name}.webp`), Buffer.from(webp.data, 'base64'));
    };
    const show = async (number) => {
      await page.evaluate(index => {location.hash = `#/${index}`;}, number - 1);
      await page.waitForFunction(index => document.querySelectorAll('#stage > .slide')[index]?.classList.contains('active'), number - 1);
    };

    for (const shot of shots) {
      await page.goto('about:blank');
      await page.goto(`${deck}?theme=${shot.theme}#/${(shot.from || shot.page) - 1}`, {waitUntil: 'load'});
      await show(shot.page);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.cover), shot.theme, `${shot.name} must use the ${shot.theme} style`);
      if (shot.from) {
        assert.equal(await page.locator('.slide.active [aria-current=true]').count(), 1, `${shot.name} must mark the chapter just presented`);
      }
      await page.addStyleTag({content: '.controls{display:none!important}'});
      await save(shot.name);
    }

    await page.goto('about:blank');
    await page.goto(`${deck}#/3`, {waitUntil: 'load'});
    await page.clock.setFixedTime(new Date('2026-10-15T00:00:00+08:00'));
    const popup = page.waitForEvent('popup');
    await page.keyboard.press('s');
    const audience = await popup;
    await audience.waitForLoadState();
    await page.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
    await page.locator('#presenter-timer-reset').click();
    await page.locator('#presenter-layout').click();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.getElementById('preview-current-stage').childElementCount > 0
      && document.getElementById('preview-next-stage').childElementCount > 0);
    const total = await page.evaluate(() => document.querySelectorAll('#stage > .slide').length);
    assert.equal(await page.locator('#presenter-counter').textContent(), `4 / ${total}`);
    assert.equal(new URL(page.url()).searchParams.has('hit-session'), false);
    await page.locator('#presenter-layout').blur();
    await save('presenter');

    assert.deepEqual(errors, []);
    console.log(`Captured ${[...shots.map(shot => shot.name), 'presenter'].join(', ')} without JavaScript errors`);
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
