// Capture the pictures of the README, the guide and the release notes as WebP files.
//
//   npm run screenshots              -> docs/screenshots/
//   npm run screenshots -- some/dir  -> some/dir (CI uses this as a smoke test)
//
// The deck shown is tools/example_deck.cjs: the template with its placeholders filled in.
// A JavaScript error, a wrong style or a presenter that cannot connect fails the run.
// HIT_CHROME_CHANNEL=chrome uses an installed browser instead of Playwright's Chromium.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');
const {exampleDeck} = require('./example_deck.cjs');

const output = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', 'screenshots'));

// From left to right in styles.webp, in the order of the README's first picture.
const styles = ['tech', 'red', 'light'];
// `from` visits another page first: the contents page then shows how far the talk has got.
const cover = {style: 'tech', page: 1};
const contents = {style: 'tech', page: 2, from: 5};
const talk = [cover, contents, ...[4, 5, 6, 8].map(page => ({style: 'tech', page}))];

// The README shows the -phone pictures in narrow windows. A picture is about twice as wide as its
// place on the page, a phone picture three times.
const sheets = [
  {name: 'pages', shots: talk, columns: 3, width: 544, gap: 22},
  {name: 'pages-phone', shots: talk, columns: 2, width: 480, gap: 18},
  {name: 'styles', shots: [cover, contents].flatMap(shot => styles.map(style => ({...shot, style}))), columns: styles.length, width: 544, gap: 22},
];

async function capture() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hit-example-'));
  const browser = await chromium.launch({channel: process.env.HIT_CHROME_CHANNEL || undefined});
  try {
    fs.mkdirSync(output, {recursive: true});
    const file = path.join(folder, 'example.html');
    fs.writeFileSync(file, exampleDeck());
    const deck = pathToFileURL(file).href;

    const errors = [];
    const open = async (options) => {
      const context = await browser.newContext({reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai', ...options});
      await context.addInitScript(() => {window.getScreenDetails = undefined;});
      context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
      return context.newPage();
    };

    // Lay out captures of equal size in columns. The gaps stay transparent for light and dark pages; the
    // thin frame shows where a white slide ends on a white page.
    const encoder = await browser.newPage();
    const save = async (name, captures, {columns = 1, width, gap = 0} = {}) => {
      const webp = await encoder.evaluate(async ({captures, columns, width, gap}) => {
        const tiles = await Promise.all(captures.map(async (data) => createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())));
        width ??= tiles[0].width;
        const height = Math.round(width * tiles[0].height / tiles[0].width);
        const canvas = new OffscreenCanvas(columns * (width + gap) - gap, Math.ceil(tiles.length / columns) * (height + gap) - gap);
        const drawing = canvas.getContext('2d');
        drawing.imageSmoothingQuality = 'high';
        drawing.strokeStyle = '#96a8be96';
        drawing.lineWidth = 2;
        tiles.forEach((tile, index) => {
          const x = index % columns * (width + gap);
          const y = Math.floor(index / columns) * (height + gap);
          drawing.drawImage(tile, x, y, width, height);
          drawing.strokeRect(x + 1, y + 1, width - 2, height - 2);
        });
        const blob = await canvas.convertToBlob({type: 'image/webp', quality: 0.86});
        const bytes = new Uint8Array(await blob.arrayBuffer());
        return {type: blob.type, data: btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))};
      }, {captures: captures.map(png => png.toString('base64')), columns, width, gap});
      assert.equal(webp.type, 'image/webp');
      fs.writeFileSync(path.join(output, `${name}.webp`), Buffer.from(webp.data, 'base64'));
    };

    for (const {name, shots, columns, width, gap} of sheets) {
      // This scale renders the 1920px stage straight to the size it has in the picture.
      const page = await open({viewport: {width: 1920, height: 1080}, deviceScaleFactor: width / 1920});
      const captures = [];
      for (const shot of shots) {
        await page.goto('about:blank');
        await page.goto(`${deck}?theme=${shot.style}#/${(shot.from || shot.page) - 1}`, {waitUntil: 'load'});
        await page.evaluate(index => {location.hash = `#/${index}`;}, shot.page - 1);
        await page.waitForFunction(index => document.querySelectorAll('#stage > .slide')[index]?.classList.contains('active'), shot.page - 1);
        await page.evaluate(() => document.fonts.ready);
        assert.equal(await page.evaluate(() => document.documentElement.dataset.cover), shot.style, `${name} must use the ${shot.style} style`);
        if (shot.from) {
          assert.equal(await page.locator('.slide.active [aria-current=true]').count(), 1, `${name} must mark the chapter just presented`);
        }
        await page.addStyleTag({content: '.controls{display:none!important}'});
        captures.push(await page.screenshot({animations: 'disabled'}));
      }
      await save(name, captures, {columns, gap});
      await page.context().close();
    }

    // The presenter's cards while page 5 is on the screen, without the bars above and below them.
    const page = await open({viewport: {width: 1180, height: 800}, deviceScaleFactor: 2});
    await page.clock.install({time: new Date('2026-12-28T14:00:00+08:00')});
    await page.goto(`${deck}#/3`, {waitUntil: 'load'});
    const popup = page.waitForEvent('popup');
    await page.keyboard.press('s');
    const audience = await popup;
    await audience.waitForLoadState();
    await page.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
    // From here on time only moves when told to, so every run shows the same times.
    await page.clock.pauseAt(new Date('2026-12-28T14:05:00+08:00'));
    await page.locator('#presenter-layout').click();
    await page.locator('#presenter-timer-reset').click();
    await page.locator('#presenter-timer-toggle').click();
    await page.clock.runFor(171000);
    await page.locator('#presenter-next').click();
    await page.clock.runFor(38000);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.getElementById('preview-current-stage').childElementCount > 0
      && document.getElementById('preview-next-stage').childElementCount > 0);
    assert.deepEqual([...styles].sort(), (await page.evaluate(() => Object.keys(THEMES))).sort(), 'styles.webp must show every style of the deck');
    const total = await page.evaluate(() => document.querySelectorAll('#stage > .slide').length);
    assert.equal(await page.locator('#presenter-counter').textContent(), `5 / ${total}`);
    assert.equal(new URL(page.url()).searchParams.has('hit-session'), false);
    await page.locator('#presenter-next').blur();
    const cards = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.p-card')].map((card) => {
      const {left, top, right, bottom} = card.getBoundingClientRect();
      return [card.dataset.card, {left, top, right, bottom}];
    })));
    const crop = (left) => {
      const bottom = Math.max(cards.timer.bottom, cards.script.bottom);
      const clip = {x: left - 10, y: cards.current.top - 10, width: cards.next.right - left + 20, height: bottom - cards.current.top + 20};
      return page.screenshot({animations: 'disabled', clip});
    };
    await save('presenter', [await crop(cards.current.left)], {width: 1676});
    await save('presenter-phone', [await crop(cards.next.left)]);

    assert.deepEqual(errors, []);
    console.log(`Captured ${[...sheets.map(sheet => sheet.name), 'presenter', 'presenter-phone'].join(', ')} without JavaScript errors`);
  } finally {
    await browser.close();
    fs.rmSync(folder, {recursive: true, force: true});
  }
}

capture().catch(error => {console.error(error); process.exitCode = 1;});
