// The style chosen with T is kept in the file, so it is still there on another computer. Each case
// ends by opening the saved file in a fresh browser context: same bytes, no shared storage.
//   opened directly   Ctrl+S asks for the file once, later switches are written by themselves
//   from the CMD      every switch is posted to the launcher (tests/launcher-*.cjs cover that side)
//   online            Ctrl+S downloads the deck in the current style
// Headless browsers have no file dialog, so the picker is replaced here by one that returns a file
// handle with the same interface.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const deck = fs.readFileSync(path.join(__dirname, '..', 'HIT-HTML.html'));
const inStyle = (style, source = deck) => {
  const from = Buffer.from('data-cover="tech"'), at = source.indexOf(from);
  return Buffer.concat([source.subarray(0, at), Buffer.from(`data-cover="${style}"`), source.subarray(at + from.length)]);
};
const theme = page => page.evaluate(() => document.documentElement.dataset.cover);
const note = page => page.locator('#theme-switch').evaluate(panel => panel.classList.contains('visible') ? panel.querySelector('small')?.textContent : null);
const says = async (page, text) => {
  await page.waitForFunction(expected => document.querySelector('#theme-switch.visible small')?.textContent === expected, text, {timeout: 5000})
    .catch(async () => assert.equal(await note(page), text));
  assert.ok((await page.locator('#announcement').textContent()).endsWith(`，${text}`), 'screen readers must hear the same');
};

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'HIT save '));
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  const errors = [];
  const newContext = async () => {
    const context = await browser.newContext({viewport: {width: 1366, height: 768}, reducedMotion: 'reduce'});
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    await context.addInitScript(() => {window.getScreenDetails = undefined;});
    return context;
  };
  const load = async (context, url) => {
    const page = await context.newPage();
    await page.goto(url, {waitUntil: 'load'});
    return page;
  };
  // Another computer: the file alone, in a browser that has never seen it.
  const elsewhere = async bytes => {
    const copy = path.join(fs.mkdtempSync(path.join(folder, 'copy ')), 'deck.html');
    fs.writeFileSync(copy, bytes);
    const context = await newContext();
    const result = await theme(await load(context, pathToFileURL(copy).href));
    await context.close();
    return result;
  };

  try {
    // --- opened directly --------------------------------------------------------------------
    {
      const file = path.join(folder, '毕业 答辩 100%.html');
      // Windows line endings, a byte order mark and a stray byte must survive the change.
      const source = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from(deck.toString('utf8').replace(/\r?\n/g, '\r\n')), Buffer.from([0xFF])]);
      fs.writeFileSync(file, source);
      const context = await newContext();
      const picked = {file, name: path.basename(file)};
      let calls = 0;
      await context.exposeBinding('pickFile', () => {calls += 1; return picked.name;});
      await context.exposeBinding('readPicked', () => fs.readFileSync(picked.file).toString('base64'));
      await context.exposeBinding('writePicked', (_, data) => fs.writeFileSync(picked.file, Buffer.from(data, 'base64')));
      await context.addInitScript(() => {
        window.showOpenFilePicker = async () => {
          const name = await window.pickFile();
          if (!name) throw new DOMException('The user aborted a request.', 'AbortError');
          return [{
            name,
            getFile: async () => new File([Uint8Array.from(atob(await window.readPicked()), char => char.charCodeAt(0))], name),
            createWritable: async () => {
              if (window.refuseWriting) throw new DOMException('Permission denied', 'NotAllowedError');
              const parts = [];
              return new WritableStream({
                write: part => {parts.push(part);},
                close: async () => {
                  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
                  let text = '';
                  for (const byte of bytes) text += String.fromCharCode(byte);
                  await window.writePicked(btoa(text));
                },
              });
            },
          }];
        };
      });
      const page = await load(context, `${pathToFileURL(file).href}#/2`);
      await page.keyboard.press('t');
      await says(page, '按 Ctrl+S 保存到文件');
      assert.equal(calls, 0, 'T alone must never open a dialog');

      picked.name = '';
      await page.keyboard.press('Control+s');
      await says(page, '没有保存');
      picked.name = '另一份.html';
      await page.keyboard.press('Control+s');
      await says(page, '没有保存，选中的是另一份文件：另一份.html');
      picked.name = path.basename(file);
      await page.evaluate(() => {window.refuseWriting = true;});
      await page.keyboard.press('Control+s');
      await says(page, '没有保存');
      assert.deepEqual(fs.readFileSync(file), source, 'nothing may be written before the user agrees');

      await page.evaluate(() => {window.refuseWriting = false;});
      await page.keyboard.press('Control+s');
      await says(page, '已保存到文件');
      assert.deepEqual(fs.readFileSync(file), inStyle('light', source), 'only the data-cover value may change');
      assert.equal(await theme(page), 'light');
      assert.equal(await page.evaluate(() => location.hash), '#/2', 'saving must not turn the page');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.role), 'deck', 'Ctrl+S must not start the presentation');

      // The file is known now: switching writes it without another dialog, the last choice wins.
      calls = 0;
      await page.keyboard.press('t');
      await page.keyboard.press('t');
      await page.keyboard.press('t');
      await page.keyboard.press('t');
      await says(page, '已保存到文件');
      assert.equal(await theme(page), 'red');
      assert.deepEqual(fs.readFileSync(file), inStyle('red', source));
      assert.equal(calls, 0);
      assert.equal(await elsewhere(fs.readFileSync(file)), 'red', 'the saved file must open in the same style on another computer');

      // Edits made in a text editor meanwhile are kept.
      const edited = Buffer.from(fs.readFileSync(file, 'latin1').replace('Enter Your Presentation Title Here', 'Edited meanwhile'), 'latin1');
      fs.writeFileSync(file, edited);
      await page.keyboard.press('t');
      await says(page, '已保存到文件');
      assert.deepEqual(fs.readFileSync(file), Buffer.from(edited.toString('latin1').replace('data-cover="red"', 'data-cover="tech"'), 'latin1'));

      await page.evaluate(() => {window.showOpenFilePicker = undefined;});
      await page.reload();
      await page.evaluate(() => {window.showOpenFilePicker = undefined;});
      await page.keyboard.press('Control+s');
      await says(page, '此浏览器不能修改文件，请改用 Chrome 或 Edge');
      await context.close();
    }

    // A long file name must not push the hint out of a small window.
    {
      const file = path.join(folder, `${'基于深度学习的寒区桥梁损伤识别方法研究'.repeat(3)}.html`);
      fs.writeFileSync(file, deck);
      const context = await newContext();
      await context.addInitScript(() => {window.showOpenFilePicker = () => new Promise(() => {});});
      const page = await load(context, pathToFileURL(file).href);
      await page.setViewportSize({width: 760, height: 480});
      await page.keyboard.press('Control+s');
      await says(page, `请在弹出的窗口里选中这份文件：${path.basename(file)}`);
      const box = await page.locator('#theme-switch').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 760, `the hint must stay on screen, not ${JSON.stringify(box)}`);
      await context.close();
    }

    // --- from the CMD -------------------------------------------------------------------------
    {
      const context = await newContext();
      const posts = [], slow = [];
      let stored = 'tech', works = true;
      await context.route('http://127.0.0.1:8765/**', async route => {
        const request = route.request(), target = new URL(request.url()).pathname;
        if (request.method() !== 'POST') {
          await route.fulfill({contentType: 'text/html; charset=utf-8', body: inStyle(stored)});
          return;
        }
        posts.push(target);
        await new Promise(resolve => setTimeout(resolve, slow.shift() ?? 50));
        if (works) stored = target.replace('/theme/', '');
        await route.fulfill({status: works ? 204 : 500});
      });
      const url = 'http://127.0.0.1:8765/HIT-HTML.html';
      const page = await load(context, `${url}#/2`);
      await page.keyboard.press('t');
      await says(page, '已保存到文件');
      assert.deepEqual([stored, posts], ['light', ['/theme/light']]);
      // The first answer is the slowest: the second style must wait for it, not be overwritten by it.
      slow.push(600);
      await page.keyboard.press('t');
      await page.keyboard.press('t');
      await says(page, '已保存到文件');
      await page.waitForTimeout(700);
      assert.deepEqual([await theme(page), stored], ['tech', 'tech'], 'after quick presses the last choice must be the saved one');
      await page.keyboard.press('t');
      await page.keyboard.press('t');
      await says(page, '已保存到文件');
      assert.equal(stored, 'red');
      await page.close();
      const reopened = await load(context, url);
      assert.equal(await theme(reopened), 'red', 'closing and reopening must keep the style');

      // In a presentation only the workbench saves, once, whichever window T is pressed in.
      const popup = context.waitForEvent('page');
      await reopened.keyboard.press('s');
      const audience = await popup;
      await audience.waitForFunction(() => document.documentElement.dataset.role === 'audience');
      await reopened.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
      posts.length = 0;
      await audience.keyboard.press('t');
      await reopened.waitForFunction(() => document.documentElement.dataset.cover === 'tech');
      await page.context().waitForEvent('requestfinished', {predicate: request => request.method() === 'POST', timeout: 5000}).catch(() => {});
      assert.deepEqual([posts, stored], [['/theme/tech'], 'tech']);

      // The file cannot be written: the talk goes on, and a copy is one key away.
      works = false;
      await reopened.keyboard.press('t');
      await says(reopened, '没能写进文件，按 Ctrl+S 下载浅色版');
      assert.equal(await theme(reopened), 'light');
      const download = reopened.waitForEvent('download');
      await reopened.keyboard.press('Control+s');
      assert.deepEqual(fs.readFileSync(await (await download).path()), inStyle('light'));
      await context.close();
    }

    // --- online ---------------------------------------------------------------------------------
    {
      const context = await newContext();
      const methods = new Set();
      await context.route('https://deck.test/**', route => {
        methods.add(route.request().method());
        return route.fulfill({contentType: 'text/html; charset=utf-8', body: deck});
      });
      const page = await load(context, 'https://deck.test/HIT-HTML.html?theme=red#/0');
      const download = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      const saved = await download;
      assert.equal(saved.suggestedFilename(), 'HIT-HTML.html');
      const bytes = fs.readFileSync(await saved.path());
      assert.deepEqual(bytes, inStyle('red'), 'the download must be the deck in the style on screen');
      await says(page, '已下载红色版');
      assert.equal(await elsewhere(bytes), 'red');
      await page.keyboard.press('t');
      await says(page, '按 Ctrl+S 下载科技版');
      assert.deepEqual([...methods], ['GET'], 'the online preview must not be asked to store anything');
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log('save style OK: opened directly, from the CMD and online, the saved file opens in the chosen style anywhere');
  } finally {
    await browser.close();
    fs.rmSync(folder, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
