// The style chosen with T is kept in the file, so it is still there on another computer. Each case
// ends by opening the saved file in a fresh browser context: no shared storage.
//   from the CMD   every switch is posted to the launcher, and Ctrl+S asks it to save a new CMD
//                  (tests/launcher-deck.cjs and tests/local-launcher.cjs cover that side)
//   elsewhere      Ctrl+S, or a click on the message, saves the deck in the current style as HTML,
//                  as a new file or over an old one
// Headless browsers have no file dialog, so the picker is replaced here by one that behaves like the
// real one: it empties an existing file before the page gets to write.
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
const note = page => page.locator('#toast').evaluate(toast => toast.classList.contains('visible') ? toast.textContent : null);
const says = async (page, text) => {
  await page.waitForFunction(expected => document.querySelector('#toast.visible')?.textContent === expected, text, {timeout: 5000})
    .catch(async () => assert.equal(await note(page), text));
};
const speaks = async (page, text) => assert.equal(await page.locator('#announcement').textContent(), text, 'screen readers must hear the same');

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
      // A long title is shrunk on screen; that must not be written into the saved file.
      const source = Buffer.from(deck.toString('utf8').replaceAll('在此填写汇报题目', '基于深度学习的寒区桥梁结构健康监测与损伤识别方法研究及其工程应用验证')
        .replace(/(class="closing-title[^"]*"[^>]*>)[^<]*/, '$1恳请各位老师同学批评指正'));
      fs.writeFileSync(file, source);
      const context = await newContext();
      const target = {file: '', suggested: ''};
      await context.exposeBinding('pickTarget', (_, suggested) => {
        target.suggested = suggested;
        if (target.file) fs.writeFileSync(target.file, '');
        return target.file && path.basename(target.file);
      });
      await context.exposeBinding('writeTarget', (_, text) => fs.writeFileSync(target.file, text));
      await context.addInitScript(() => {
        window.showSaveFilePicker = async options => {
          const name = await window.pickTarget(options.suggestedName);
          if (!name) throw new DOMException('The user aborted a request.', 'AbortError');
          return {
            name,
            createWritable: async () => {
              if (window.refuseWriting) throw new DOMException('Permission denied', 'NotAllowedError');
              const parts = [];
              return new WritableStream({write: part => {parts.push(part);}, close: async () => window.writeTarget(await new Blob(parts).text())});
            },
          };
        };
      });
      const page = await load(context, `${pathToFileURL(file).href}#/2`);
      await page.keyboard.press('t');
      await says(page, '另存为浅色版Ctrl+S');
      await speaks(page, '当前为浅色版，按 Ctrl+S 另存');
      assert.equal(target.suggested, '', 'T alone must never open a dialog');

      await page.keyboard.press('Control+s');
      await says(page, '没有保存');
      assert.equal(target.suggested, '毕业 答辩 100%-浅色版.html', 'the suggested name must be a new file');
      assert.deepEqual(fs.readFileSync(file), source);

      // --- as a new file ---
      const copy = path.join(folder, '毕业 答辩 100%-浅色版.html');
      target.file = copy;
      await page.keyboard.press('Control+s');
      await says(page, `已另存为 ${path.basename(copy)}`);
      await speaks(page, `当前为浅色版，已另存为 ${path.basename(copy)}`);
      assert.deepEqual(fs.readFileSync(file), source, 'the original must stay as it was');
      assert.equal(await page.evaluate(() => location.hash), '#/2', 'saving must not turn the page');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.role), 'deck', 'Ctrl+S must not start the presentation');
      const saved = fs.readFileSync(copy, 'utf8');
      assert.match(saved, /^<!doctype html><html lang="zh-CN" data-cover="light"><head>/);
      const difference = await page.evaluate(([before, after]) => {
        // Only the line break after the last script gets lost.
        const parse = text => new DOMParser().parseFromString(text, 'text/html').documentElement.outerHTML.replace(/\s+(?=<\/body>)/, '');
        const [a, b] = [parse(before), parse(after)];
        const at = [...a].findIndex((char, index) => char !== b[index]);
        return a === b ? '' : `${a.slice(at - 40, at + 80)} | ${b.slice(at - 40, at + 80)}`;
      }, [inStyle('light', source).toString('utf8'), saved]);
      assert.equal(difference, '', 'the new file must be the same deck in another style');
      for (const block of [/const CONFIG=[^\n]*/, /const NOTES=\[[\s\S]*?\n\];/]) {
        assert.equal(block.exec(saved)[0], block.exec(source.toString('utf8'))[0], 'the editable parts must stay editable');
      }
      assert.equal(await elsewhere(saved), 'light', 'the saved file must open in the same style on another computer');

      // --- over the original, which the dialog empties first ---
      target.file = file;
      await page.keyboard.press('t');
      await page.locator('#toast button').click();
      await says(page, `已另存为 ${path.basename(file)}`);
      assert.equal(fs.readFileSync(file, 'utf8'), saved.replace('data-cover="light"', 'data-cover="red"'));

      // --- the drive refuses: the emptied file is not the last copy ---
      await page.evaluate(() => {window.refuseWriting = true;});
      const rescued = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      assert.equal(fs.readFileSync(await (await rescued).path(), 'utf8'), saved.replace('data-cover="light"', 'data-cover="red"'));
      await says(page, '没能写入，已改为下载 毕业 答辩 100%-红色版.html');

      // --- saving a saved file again, from the workbench, changes nothing but the style ---
      const again = await load(context, pathToFileURL(copy).href);
      const popup = context.waitForEvent('page');
      await again.keyboard.press('s');
      await (await popup).waitForLoadState();
      await again.waitForFunction(() => document.documentElement.dataset.role === 'presenter');
      target.file = path.join(folder, 'third.html');
      await again.keyboard.press('t');
      await again.keyboard.press('Control+s');
      await says(again, '已另存为 third.html');
      assert.equal(target.suggested, '毕业 答辩 100%-红色版.html', 'the old style must not stay in the name');
      assert.equal(fs.readFileSync(target.file, 'utf8'), saved.replace('data-cover="light"', 'data-cover="red"'));
      await context.close();
    }

    // Firefox and Safari have no save dialog for pages: they get a download. A long file name must
    // not push the hint out of a small window.
    {
      const file = path.join(folder, `${'基于深度学习的寒区桥梁损伤识别方法研究'.repeat(3)}.html`);
      fs.writeFileSync(file, deck);
      const context = await newContext();
      await context.addInitScript(() => {window.showSaveFilePicker = undefined;});
      // After a reload as workbench the role is part of the page, but not of the saved file.
      const page = await load(context, `${pathToFileURL(file).href}?role=presenter`);
      await page.setViewportSize({width: 760, height: 480});
      const download = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      assert.match(fs.readFileSync(await (await download).path(), 'utf8'), /^<!doctype html><html lang="zh-CN" data-cover="tech"><head>/);
      await says(page, `已下载 ${path.basename(file, '.html')}-科技版.html`);
      const box = await page.locator('#toast').boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 760, `the hint must stay on screen, not ${JSON.stringify(box)}`);
      await context.close();
    }

    // --- from the CMD -------------------------------------------------------------------------
    {
      const context = await newContext();
      await context.addInitScript(() => {window.showSaveFilePicker = undefined;});
      const posts = [], slow = [];
      let stored = 'tech', works = true, asked = null, answer = null;
      await context.route('http://127.0.0.1:8765/**', async route => {
        const request = route.request(), {pathname: target, search} = new URL(request.url());
        if (request.method() !== 'POST') {
          await route.fulfill({contentType: 'text/html; charset=utf-8', body: inStyle(stored)});
          return;
        }
        posts.push(target);
        if (target.startsWith('/save-as/')) {
          asked = [target, decodeURIComponent(search)];
          await new Promise(resolve => setTimeout(resolve, 500));
          await route.fulfill(answer);
          return;
        }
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
      await says(reopened, '没能写进文件另存为浅色版Ctrl+S');
      await speaks(reopened, '当前为浅色版，没能写进文件，按 Ctrl+S 另存');
      assert.equal(await theme(reopened), 'light');

      // Saving as is up to the launcher, which knows the real file and writes a CMD.
      answer = {status: 200, contentType: 'text/html; charset=utf-8', body: '毕业答辩-浅色版.cmd'};
      posts.length = 0;
      await reopened.keyboard.press('Control+s');
      await reopened.keyboard.press('Control+s');
      await says(reopened, '请在弹出的窗口里选择保存位置');
      await says(reopened, '已另存为 毕业答辩-浅色版.cmd');
      await reopened.waitForTimeout(700);
      assert.deepEqual(posts, ['/save-as/light'], 'pressing again while the window opens must not open a second one');
      assert.deepEqual(asked, ['/save-as/light', '?浅色版,科技版,浅色版,红色版'], 'the launcher needs the names of the styles for the file name');
      answer = {status: 204};
      await reopened.keyboard.press('Control+s');
      await says(reopened, '没有保存');
      answer = {status: 500};
      await reopened.keyboard.press('Control+s');
      await says(reopened, '没能保存，原因见终端窗口');
      // A launcher from before v1.4.3 refuses the request: the browser saves the HTML instead.
      answer = {status: 405};
      const download = reopened.waitForEvent('download');
      await reopened.keyboard.press('Control+s');
      assert.deepEqual(fs.readFileSync(await (await download).path()), inStyle('light'));
      await says(reopened, '已下载 HIT-HTML-浅色版.html');
      await context.close();
    }

    // --- online ---------------------------------------------------------------------------------
    {
      const context = await newContext();
      await context.addInitScript(() => {window.showSaveFilePicker = undefined;});
      const methods = new Set();
      await context.route('https://deck.test/**', route => {
        methods.add(route.request().method());
        return route.fulfill({contentType: 'text/html; charset=utf-8', body: deck});
      });
      const page = await load(context, 'https://deck.test/HIT-HTML.html?theme=red#/0');
      const download = page.waitForEvent('download');
      await page.keyboard.press('Control+s');
      const saved = await download;
      assert.equal(saved.suggestedFilename(), 'HIT-HTML-红色版.html');
      const bytes = fs.readFileSync(await saved.path());
      assert.deepEqual(bytes, inStyle('red'), 'the download must be the deck in the style on screen');
      await says(page, '已下载 HIT-HTML-红色版.html');
      assert.equal(await elsewhere(bytes), 'red');
      await page.keyboard.press('t');
      await says(page, '另存为科技版Ctrl+S');
      assert.deepEqual([...methods], ['GET'], 'the online preview must not be asked to store anything');
      await context.close();
    }
    assert.deepEqual(errors, []);
    console.log('save style OK: saved as a new file, over the original, from the CMD and online, the deck opens in the chosen style anywhere');
  } finally {
    await browser.close();
    fs.rmSync(folder, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
