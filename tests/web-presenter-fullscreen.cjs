const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const {execFileSync, spawn} = require('node:child_process');
const {chromium} = require('playwright');

const html = fs.readFileSync(path.resolve(__dirname, '../HIT-HTML.html'), 'utf8');
const url = 'https://hit-presentation.test/HIT-HTML.html';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const nativeDisplays = process.env.HIT_NATIVE_DISPLAYS === '1';
// What a window reports about itself, printed when a step fails.
const diagnostics = `(async () => ({
  role: document.documentElement.dataset.role, fullscreen: !!document.fullscreenElement, focused: document.hasFocus(),
  notice: document.getElementById("presenter-notice").textContent, status: document.getElementById("presenter-status").textContent,
  swapDisabled: document.getElementById("presenter-swap").disabled, window: {x: screenX, y: screenY, width: outerWidth, height: outerHeight},
  current: await __currentScreen().catch(String), requests: __fullscreenRequests,
}))()`;
// The click closes its own window, sometimes before Playwright has heard that the click is over.
const leaveWorkbench = async window => {
  const closed = window.waitForEvent('close');
  await window.locator('#presenter-exit').click().catch(error => {if (!/has been closed/.test(error.message)) throw error;});
  await closed;
};

(async () => {
  const errors = [], resources = [];
  try {
    for (const scenario of ['left', 'right', 'expired-activation', 'blocked-popup']) {
      const primary = {left: nativeDisplays && scenario === 'left' ? 2560 : 0, top: nativeDisplays && scenario === 'left' ? 200 : 0, width: 1920, height: 1080};
      const layout = {left: scenario === 'left' ? (nativeDisplays ? 0 : -2560) : 1920, top: scenario === 'left' && !nativeDisplays ? -200 : 0, width: 2560, height: 1440, label: 'Secondary'};
      if (nativeDisplays) execFileSync('xrandr', ['--output', 'DUMMY0', '--mode', 'HIT-1920x1080', '--primary', '--pos', `${primary.left}x${primary.top}`, '--output', 'DUMMY1', '--mode', 'HIT-2560x1440', '--pos', `${layout.left}x${layout.top}`]);
      // Use the default context over CDP without Playwright's focus emulation.
      // A second CDP session cannot clear the override owned by its first client.
      const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hit-native-chrome-'));
      const child = spawn(process.env.HIT_CHROME_EXECUTABLE || chromium.executablePath(), [
        '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
        '--disable-background-timer-throttling', '--remote-debugging-address=127.0.0.1',
        '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,900',
        ...(nativeDisplays ? ['--ozone-platform=x11'] : ['--headless=new']), 'about:blank',
      ], {stdio: 'ignore'});
      const resource = {profile, child};
      resources.push(resource);
      const portFile = path.join(profile, 'DevToolsActivePort'), deadline = Date.now() + 15000;
      let launchError;
      child.on('error', error => { launchError = error; });
      while (!fs.existsSync(portFile)) {
        if (launchError) throw launchError;
        if (child.exitCode !== null || Date.now() > deadline) throw new Error('Native Chrome did not start');
        await pause(50);
      }
      const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
      const browser = resource.browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {noDefaults: true});
      const context = browser.contexts()[0];
      context.setDefaultTimeout(10000);
      context.on('page', page => page.on('pageerror', error => errors.push(error.stack)));
      await context.route('https://hit-presentation.test/**', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: html}));
      await context.addInitScript(({scenario}) => {
        // Ask the browser which display the window is on; the names inside the deck script are shortened.
        const getDetails = window.getScreenDetails;
        window.__currentScreen = async () => {
          const {currentScreen} = await getDetails.call(window);
          return {left: currentScreen.left, top: currentScreen.top};
        };
        const request = Element.prototype.requestFullscreen;
        window.__fullscreenRequests = [];
        Element.prototype.requestFullscreen = function(options) {
          window.__fullscreenRequests.push({left: options?.screen?.left, top: options?.screen?.top, active: navigator.userActivation.isActive, wasFullscreen: !!document.fullscreenElement});
          return request.call(this, options);
        };
        let ignoredMoves = 0;
        const move = window.moveTo, resize = window.resizeTo;
        window.__fullscreenNativeMutations = [];
        window.resizeTo = function(...args) {
          if (document.fullscreenElement) window.__fullscreenNativeMutations.push('resize');
          return resize.apply(this, args);
        };
        window.__ignoreNextMoves = count => { ignoredMoves = count; };
        window.moveTo = function(...args) {
          if (document.fullscreenElement) window.__fullscreenNativeMutations.push('move');
          if (ignoredMoves > 0) { ignoredMoves--; return; }
          return move.apply(this, args);
        };
        if (!window.opener && scenario === 'expired-activation') {
          window.getScreenDetails = async function() {
            const result = await getDetails.call(this);
            await new Promise(resolve => setTimeout(resolve, 6500));
            return result;
          };
        }
        if (!window.opener && scenario === 'blocked-popup') {
          window.__open = window.open;
          window.open = () => null;
        }
      }, {scenario});
      const main = context.pages()[0], cdp = await context.newCDPSession(main);
      main.on('pageerror', error => errors.push(error.stack));
      const target = (await cdp.send('Target.getTargetInfo')).targetInfo;
      await cdp.send('Browser.setPermission', {permission: {name: 'window-management'}, setting: 'granted', origin: new URL(url).origin, browserContextId: target.browserContextId});
      if (!nativeDisplays) {
        const screens = (await cdp.send('Emulation.getScreenInfos')).screenInfos;
        await cdp.send('Emulation.updateScreen', {screenId: screens.find(s => s.isPrimary).id, ...primary, label: 'Main'});
        const secondary = screens.find(s => s.label === 'Secondary');
        await cdp.send(secondary ? 'Emulation.updateScreen' : 'Emulation.addScreen', {...(secondary ? {screenId: secondary.id} : {}), ...layout});
      }
      const windowId = (await cdp.send('Browser.getWindowForTarget')).windowId;
      await cdp.send('Browser.setWindowBounds', {windowId, bounds: {left: primary.left + 100, top: primary.top + 100, width: 1280, height: 900}});
      const read = async expression => {
        const result = await cdp.send('Runtime.evaluate', {expression, returnByValue: true, userGesture: false, awaitPromise: true});
        assert.equal(result.exceptionDetails, undefined);
        return result.result.value;
      };
      const audienceOn = async screen => {
        const current = await read('__currentScreen()');
        return current.left === screen.left && current.top === screen.top;
      };
      const until = async check => {
        const deadline = Date.now() + 12000;
        while (Date.now() < deadline) {if (await check()) return; await pause(50);}
        throw new Error(`${scenario}: condition timed out; role/status: ${JSON.stringify(await read('({role:document.documentElement.dataset.role,notice:document.getElementById("presenter-notice").textContent,full:!!document.fullscreenElement})'))}`);
      };
      await main.goto(url);
      if (nativeDisplays) assert.equal(await main.evaluate(async () => (await getScreenDetails()).screens.length), 2, 'Native desktop must expose two actual displays');
      if (scenario === 'expired-activation' || scenario === 'blocked-popup') {
        await main.bringToFront();
        await main.locator('#presenter-start').click();
        await until(async () => (await read('document.getElementById("presenter-notice").textContent')).includes(scenario === 'expired-activation' ? '屏幕权限已就绪' : '浏览器未完成双屏全屏放映'));
        assert.equal(context.pages().length, 1);
        assert.equal(await read('document.documentElement.dataset.role'), 'presenter');
        assert.equal(await read('!!document.fullscreenElement'), false);
        if (scenario === 'blocked-popup') await read('window.open=window.__open;true');
      }
      const pending = context.waitForEvent('page');
      await main.bringToFront();
      if (scenario === 'left' || scenario === 'right') await main.locator('#presenter-start').click();
      else await main.locator('#presenter-open').click();
      const workbench = await pending.catch(async error => {
        console.error('Launch diagnostics:', JSON.stringify({scenario, pages: context.pages().map(page => page.url()), bounds: (await cdp.send('Browser.getWindowForTarget')).bounds, state: await read(diagnostics)}));
        throw error;
      });
      await workbench.waitForLoadState();
      const workCDP = await context.newCDPSession(workbench);
      if (scenario === 'expired-activation' || scenario === 'blocked-popup') {
        // Native Chrome may leave the opener windowed after a delayed or blocked
        // launch. Verify the advertised fullscreen recovery control as well.
        await workbench.waitForFunction(() => document.getElementById('presenter-status').classList.contains('connected'));
        if (!await read('!!document.fullscreenElement')) {
          await workbench.bringToFront();
          await workbench.locator('#presenter-fullscreen').click();
        }
      }
      await workbench.waitForFunction(() => document.documentElement.dataset.role === 'presenter' && document.getElementById('presenter-status').textContent.includes('全屏放映')).catch(async error => {
        console.error('Connection diagnostics:', JSON.stringify({scenario, audience: await read(diagnostics), presenter: (await workCDP.send('Runtime.evaluate', {expression: diagnostics, returnByValue: true, awaitPromise: true})).result.value, audienceBounds: (await cdp.send('Browser.getWindowForTarget')).bounds, presenterBounds: (await workCDP.send('Browser.getWindowForTarget')).bounds}));
        throw error;
      });
      await until(() => read('document.documentElement.dataset.role==="audience" && !!document.fullscreenElement'));
      console.log('Initial fullscreen:', JSON.stringify({scenario, bounds: (await cdp.send('Browser.getWindowForTarget')).bounds, current: await read('__currentScreen()')}));
      await until(() => audienceOn(layout));
      if (nativeDisplays) assert.equal((await cdp.send('Browser.getWindowForTarget')).bounds.windowState, 'fullscreen');
      const requests = await read('window.__fullscreenRequests');
      assert.ok(requests.length > 0);
      assert.ok(requests.every(r => (r.active || scenario === 'expired-activation' || scenario === 'blocked-popup') && r.left === layout.left && r.top === layout.top), JSON.stringify(requests));
      assert.equal(await workbench.locator('#presenter-timer-toggle').textContent(), '暂停');
      const home = (await workCDP.send('Browser.getWindowForTarget')).bounds;
      assert.ok(home.left + home.width / 2 >= primary.left && home.left + home.width / 2 < primary.left + primary.width, JSON.stringify(home));
      assert.equal((await workCDP.send('Runtime.evaluate', {expression: '!!document.fullscreenElement', returnByValue: true, userGesture: false})).result.value, false);
      assert.equal(context.pages().length, 2);
      assert.equal(new URL(main.url()).searchParams.has('hit-session'), false);
      assert.equal(new URL(workbench.url()).searchParams.has('hit-session'), false);
      const total = await read('document.querySelectorAll("#stage > .slide").length');
      await workbench.locator('#presenter-next').click();
      await until(() => read(`document.getElementById("counter").textContent==="2 / ${total}" && !!document.fullscreenElement`));
      await workbench.locator('#presenter-timer-toggle').click();
      if (scenario === 'left' || scenario === 'right') {
        const onScreen = (bounds, screen) => {
          const x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
          return x >= screen.left && x < screen.left + screen.width && y >= screen.top && y < screen.top + screen.height;
        };
        // Fullscreen can retain the underlying normal window's screenX/bounds.
        // Check ScreenDetails.currentScreen for the actual fullscreen display,
        // as well as the native bounds of the windowed workbench.
        // Exercise repeated clicks from the same endpoint and alternating endpoints.
        const initiators = ['presenter', 'presenter', 'audience', 'audience', 'presenter', 'audience'];
        for (const [index, initiator] of initiators.entries()) {
          await workbench.evaluate(() => window.__ignoreNextMoves(2));
          if (initiator === 'presenter') {
            await workbench.bringToFront();
            await workbench.locator('#presenter-swap').click();
          }
          else {
            await main.bringToFront();
            const edge = await read('({x:innerWidth/2,y:innerHeight-5})');
            await main.mouse.move(edge.x, edge.y);
            await main.locator('#audience-swap').click();
          }
          const audienceScreen = index % 2 ? layout : primary;
          const presenterScreen = index % 2 ? primary : layout;
          await until(async () => {
            const presenterBounds = (await workCDP.send('Browser.getWindowForTarget')).bounds;
            return onScreen(presenterBounds, presenterScreen) && await audienceOn(audienceScreen) && await read(`!!document.fullscreenElement && window.__fullscreenRequests.at(-1).left === ${audienceScreen.left} && window.__fullscreenRequests.at(-1).top === ${audienceScreen.top}`);
          }).catch(async error => {
            console.error('Swap diagnostics:', JSON.stringify({scenario, swap: index + 1, initiator,
              audienceBounds: (await cdp.send('Browser.getWindowForTarget')).bounds,
              presenterBounds: (await workCDP.send('Browser.getWindowForTarget')).bounds,
              audience: await read(diagnostics),
              presenter: (await workCDP.send('Runtime.evaluate', {expression: diagnostics, returnByValue: true, awaitPromise: true, userGesture: false})).result.value,
            }));
            throw error;
          });
          await workbench.waitForFunction(() => !document.getElementById('presenter-swap').disabled);
          // Allow restore-bounds/fullscreen events to settle before verifying that
          // neither window was subsequently returned to its previous monitor.
          await pause(400);
          assert.ok(onScreen((await workCDP.send('Browser.getWindowForTarget')).bounds, presenterScreen), `${scenario}: workbench after swap ${index + 1}`);
          if (nativeDisplays) {
            const bounds = (await cdp.send('Browser.getWindowForTarget')).bounds;
            assert.equal(bounds.windowState, 'fullscreen');
            assert.ok(onScreen(bounds, audienceScreen), `${scenario}: actual fullscreen window after swap ${index + 1}`);
          }
          assert.equal(await read('document.documentElement.dataset.role'), 'audience');
          assert.equal(await read('!!document.fullscreenElement'), true);
          assert.deepEqual(await read('__currentScreen()'), {left: audienceScreen.left, top: audienceScreen.top});
          assert.equal(await read('window.__fullscreenRequests.at(-1).left'), audienceScreen.left);
          assert.equal(await workbench.locator('#presenter-counter').textContent(), `2 / ${total}`);
          assert.equal(await workbench.locator('#presenter-timer-toggle').textContent(), '继续');
          assert.equal(context.pages().length, 2);
        }
      }
      // The audience is the original tab: fullscreen must not depend on moveTo(),
      // which browsers may disallow for a normal tab, especially after a reload.
      await read('document.exitFullscreen()');
      await workbench.waitForFunction(() => !document.getElementById('presenter-status').textContent.includes('全屏放映'));
      await workbench.locator('#presenter-fullscreen').click();
      await until(() => read('!!document.fullscreenElement'));
      await workbench.reload();
      await workbench.waitForFunction(() => document.getElementById('presenter-status').textContent.includes('全屏放映'));
      await read('document.exitFullscreen()');
      await workbench.waitForFunction(() => !document.getElementById('presenter-status').textContent.includes('全屏放映'));
      await workbench.locator('#presenter-fullscreen').click();
      await until(() => read('!!document.fullscreenElement'));
      await leaveWorkbench(workbench);
      await until(() => read('document.documentElement.dataset.role==="deck" && !document.fullscreenElement'));
      assert.equal(context.pages().length, 1);
      assert.deepEqual(await read('window.__fullscreenNativeMutations'), [], 'Do not resize or move the fullscreen original tab');
      console.log(`PASS HTTPS/${scenario}: ${scenario === 'left' || scenario === 'right' ? 'automatic fullscreen and six native swaps' : 'permission/popup recovery through the fullscreen control'}, separate native displays, sync/timer and clean exit`);
      await browser.close();
      child.kill();
    }
    assert.deepEqual(errors, []);
  } finally {
    for (const {browser, child, profile} of resources) {
      await browser?.close().catch(() => {});
      child.kill();
      if (child.exitCode === null && child.signalCode === null) await Promise.race([new Promise(resolve => child.once('exit', resolve)), pause(2000)]);
      await fs.promises.rm(profile, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
    }
  }
})().catch(error => {console.error(error); process.exit(1);});
