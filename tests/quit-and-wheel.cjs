// Two things the presenter does without looking for a button.
//   Q and Esc   in a window opened by the CMD they end the presentation, like the same keys in the
//               terminal. Esc takes one step at a time (overview, fullscreen, workbench), and during a
//               talk the last step asks for a second press. Elsewhere there is nothing to end.
//               tests/launcher-deck.cjs and tests/launcher-browser.cjs cover the launcher's side.
//   the wheel   turns pages in the workbench too, except over text that scrolls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require('playwright');

const file = path.join(__dirname, '..', 'HIT-HTML.html');
const deck = fs.readFileSync(file, 'utf8');
const role = page => page.evaluate(() => document.documentElement.dataset.role);
const slide = page => page.evaluate(() => [...document.querySelectorAll('#stage > .slide')].findIndex(item => item.classList.contains('active')));
const note = page => page.evaluate(() => document.querySelector('#toast.visible')?.textContent ?? null);
const says = (page, text) => page.waitForFunction(expected => (document.querySelector('#toast.visible')?.textContent ?? null) === expected, text, {timeout: 6000})
  .catch(async () => assert.equal(await note(page), text));
const settle = page => page.waitForTimeout(900);

(async () => {
  const channel = process.env.HIT_CHROME_CHANNEL;
  const browser = await chromium.launch(channel ? {channel} : {});
  const errors = [];
  // answer: how the launcher replies to /quit. slow: how long saving a style takes.
  const open = async ({url = 'http://127.0.0.1:8765/HIT-HTML.html#/2', body = deck, answer = 204, slow = 0, size = {width: 1366, height: 768}} = {}) => {
    const context = await browser.newContext({viewport: size, reducedMotion: 'reduce'});
    await context.addInitScript(() => {window.getScreenDetails = undefined;});
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    const posts = [];
    await context.route(/^https?:/, async route => {
      const request = route.request();
      if (request.method() !== 'POST') return route.fulfill({contentType: 'text/html; charset=utf-8', body});
      const target = new URL(request.url()).pathname;
      if (target !== '/quit') await new Promise(resolve => setTimeout(resolve, slow));
      posts.push(target);
      return route.fulfill({status: target === '/quit' ? answer : 204});
    });
    const page = await context.newPage();
    await page.goto(url, {waitUntil: 'load'});
    return {context, page, posts};
  };
  const present = async ({context, page}) => {
    const popup = context.waitForEvent('page');
    await page.keyboard.press('s');
    const audience = await popup;
    await page.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
    await audience.waitForFunction(() => document.documentElement.dataset.role === 'audience');
    return audience;
  };
  const posted = async (session, expected, message) => {
    for (let i = 0; i < 40 && session.posts.length < expected.length; i += 1) await session.page.waitForTimeout(50);
    await session.page.waitForTimeout(150);
    assert.deepEqual(session.posts, expected, message);
  };

  try {
    // --- an ordinary window from the CMD ends at once -------------------------------------------
    for (const key of ['q', 'Q', 'Escape']) {
      const single = await open();
      for (const other of ['Control+q', 'Alt+q', 'Meta+q', 'Control+Escape']) {
        if (key !== 'Escape') await single.page.keyboard.press(other);
      }
      await posted(single, [], 'combinations belong to the browser');
      await single.page.keyboard.down(key);
      await single.page.keyboard.down(key);
      await single.page.keyboard.up(key);
      await posted(single, ['/quit'], `${key} must end the presentation, once`);
      assert.equal(await note(single.page), '正在结束放映…');
      if (key === 'q') await says(single.page, '放映已结束，可以关闭这个页面');
      await single.context.close();
    }

    // --- Esc takes one step at a time -----------------------------------------------------------
    {
      const session = await open(), {page} = session;
      await page.keyboard.press('g');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('#overview-modal').evaluate(modal => modal.open), false);
      await page.keyboard.press('Escape');
      await posted(session, [], 'closing the overview with a double press must not end the presentation');
      const audience = await present(session);
      const gone = audience.waitForEvent('close');
      await page.keyboard.down('Escape');
      await page.keyboard.down('Escape');
      await page.keyboard.up('Escape');
      await gone;
      assert.equal(await role(page), 'deck', 'Esc in the workbench must return to the ordinary window');
      await posted(session, [], 'holding Esc must take one step');
      await settle(page);
      await page.keyboard.press('Escape');
      await posted(session, ['/quit']);
      await session.context.close();
    }
    {
      const session = await open(), {page} = session;
      await page.keyboard.press('g');
      await page.keyboard.press('q');
      await posted(session, ['/quit'], 'Q must work inside the overview');
      await session.context.close();
    }

    // --- a talk in progress asks for a second press -----------------------------------------------
    {
      const session = await open(), {page} = session;
      const audience = await present(session);
      assert.equal(await page.locator('.p-keys span').last().textContent(), '结束放映Q');
      for (const window of [page, audience]) {
        await window.bringToFront();
        await window.keyboard.press('q');
        await says(window, '再按一次结束放映Q');
        assert.equal(await window.locator('#toast kbd').textContent(), 'Q', 'the key must stand in a box');
        assert.equal(await window.locator('#announcement').textContent(), '再按一次结束放映 Q', 'screen readers must hear the same');
      }
      const offset = await audience.locator('#toast').evaluate(toast => {
        const {left, right} = toast.getBoundingClientRect();
        return Math.abs((left + right - innerWidth) / 2);
      });
      assert.ok(offset < 1.5, `the question must stand in the middle, not ${offset}px beside it`);
      assert.equal(await audience.locator('#theme-switch').isVisible(), false, 'the styles have nothing to do with it');
      await posted(session, [], 'one press must not end a talk');
      await audience.waitForFunction(() => !document.querySelector('#toast.visible'), null, {timeout: 5000});
      await audience.keyboard.press('q');
      await posted(session, [], 'the question must be asked again after it has disappeared');
      await audience.keyboard.press('Escape');
      await says(audience, '再按一次结束放映Esc');
      await posted(session, [], 'the question names the key that answers it');
      await audience.keyboard.press('Escape');
      await posted(session, ['/quit'], 'the second press must end the talk');
      await session.context.close();
    }
    {
      const session = await open(), {page} = session;
      await page.keyboard.press('f');
      await page.waitForFunction(() => !!document.fullscreenElement);
      await page.keyboard.press('q');
      await says(page, '再按一次结束放映Q');
      await posted(session, [], 'fullscreen is a talk');
      // A real Esc is taken by the browser, which leaves fullscreen without telling the page. The next
      // one can arrive a moment before the page hears of it, or right after.
      await page.evaluate(() => document.exitFullscreen());
      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await posted(session, [], 'the second half of a double press must not end the talk');
      await settle(page);
      await page.keyboard.press('t');
      await page.locator('#theme-switch.visible').waitFor({timeout: 3000});
      assert.equal(await page.locator('#theme-switch').isVisible(), true, 'the styles must come back with T');
      await session.context.close();
    }

    // --- nothing gets lost, and nothing happens where there is nothing to end -------------------
    {
      const session = await open({slow: 700}), {page} = session;
      await page.keyboard.press('t');
      await page.keyboard.press('q');
      await posted(session, ['/theme/light', '/quit'], 'a style being saved must be written before the end');
      await session.context.close();
    }
    {
      const session = await open({answer: 405}), {page} = session;
      await page.keyboard.press('q');
      await says(page, '请在终端窗口结束放映Q');
      await present(session);
      await page.locator('#presenter-slide').focus();
      session.posts.length = 0;
      for (let i = 0; i < 3; i += 1) await page.keyboard.press('q');
      await posted(session, [], 'typing in a list must not end the talk');
      await session.context.close();
    }
    for (const url of ['https://deck.test/HIT-HTML.html#/2', `${pathToFileURL(file).href}#/2`]) {
      const session = await open({url}), {page} = session;
      for (const key of ['q', 'Escape', 'q', 'Escape']) await page.keyboard.press(key);
      await posted(session, [], 'only the CMD has something to end');
      assert.deepEqual([await note(page), await slide(page)], [null, 2]);
      await session.context.close();
    }

    // --- the wheel in the workbench -------------------------------------------------------------
    const longNotes = deck.replace(/("text": ")【研究内容】/, (_, start) => start + '【长讲稿】' + '这是一段很长的讲稿。'.repeat(400));
    assert.notEqual(longNotes, deck);
    for (const size of [{width: 1366, height: 768}, {width: 1280, height: 660}]) {
      const session = await open({url: 'http://deck.test/HIT-HTML.html#/2', body: longNotes, size}), {page} = session;
      const audience = await present(session);
      const label = text => `${text} (${size.width} × ${size.height})`;
      const cut = await page.locator('.p-timer-body').evaluate(body => body.scrollHeight - body.clientHeight);
      assert.ok(cut <= 0, label(`the wheel no longer scrolls the timer card, so its buttons must fit: ${cut}px are cut off`));
      let now = 2;
      const roll = async (target, distance) => {
        await page.locator(target).first().hover({position: {x: 12, y: 8}, force: true});
        await page.mouse.wheel(0, distance);
        await page.waitForTimeout(750);
        return slide(page);
      };
      const turns = ['#preview-current', '#preview-next', '.p-header', '.p-statusbar', '[data-card=script] .p-card-head', '[data-card=timer] .p-card-head', '.p-timer-body', '.p-script-foot', '.p-footer'];
      for (const [index, target] of turns.entries()) {
        const step = index % 2 ? -1 : 1;
        now += step;
        assert.equal(await roll(target, step * 120), now, label(`the wheel must turn the page over ${target}`));
        await audience.waitForFunction(expected => document.querySelectorAll('#stage > .slide')[expected].classList.contains('active'), now, {timeout: 3000});
      }
      // One turn of the wheel sends many events.
      await page.locator('#preview-current').hover();
      for (let i = 0; i < 5; i += 1) await page.mouse.wheel(0, 40);
      await page.waitForTimeout(100);
      now += 1;
      assert.equal(await slide(page), now, label('one turn of the wheel must turn one page'));
      await page.waitForTimeout(700);

      // Text scrolls, also when there is nothing left to scroll.
      await page.evaluate(() => {location.hash = '#/2';});
      assert.equal(await roll('#presenter-script', 120), 2, label('short notes must not turn the page'));
      await page.evaluate(() => {location.hash = '#/3';});
      await page.waitForFunction(() => document.querySelector('#presenter-script').textContent.includes('长讲稿'));
      assert.equal(await roll('#presenter-script', 200), 3);
      assert.ok(await page.locator('#presenter-script').evaluate(script => script.scrollTop) > 100, label('long notes must scroll'));
      await page.locator('#presenter-script').evaluate(script => {script.scrollTop = script.scrollHeight;});
      assert.equal(await roll('#presenter-script', 200), 3, label('the end of the notes must not turn the page'));

      await page.keyboard.down('Control');
      assert.equal(await roll('#preview-current', 120), 3, label('Ctrl and the wheel zoom'));
      await page.keyboard.up('Control');
      await page.keyboard.press('g');
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(300);
      assert.equal(await slide(page), 3, label('the overview scrolls by itself'));
      await session.context.close();
    }
    // A workbench too small for its cards is one long page: there the wheel scrolls it.
    {
      const session = await open({url: 'http://deck.test/HIT-HTML.html#/2', size: {width: 800, height: 600}}), {page} = session;
      await present(session);
      await page.locator('#preview-current').hover();
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(400);
      assert.equal(await slide(page), 2, 'the wheel must not turn the page while the workbench scrolls');
      assert.ok(await page.locator('#presenter-console').evaluate(workbench => workbench.scrollTop) > 100, 'a small workbench must scroll');
      await session.context.close();
    }
    assert.deepEqual(errors, []);
    console.log('quit and wheel OK: Q and Esc end a presentation from the CMD step by step, the wheel turns pages in the workbench and still scrolls the notes');
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
