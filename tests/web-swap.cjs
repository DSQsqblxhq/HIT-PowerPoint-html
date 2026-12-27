const vm = require('node:vm');
const assert = require('node:assert/strict');
const sourceFunctions = require('./source-functions.cjs');

const source = sourceFunctions('createMessage', 'windowGeometry', 'screenKey', 'screenArea', 'windowBoxOn', 'isInside',
  'moveWindow', 'isBox', 'targetScreen', 'webScreenBox', 'webScreenMatches', 'webPlacement', 'webSwap', 'webSwapAudience',
  'webSwapComplete');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (check, message) => {
  const deadline = Date.now() + 4500;
  while (Date.now() < deadline) { if (check()) return; await pause(20); }
  throw new Error(message);
};

async function verify(side, ignoreSecondTarget = false) {
  const screens = [
    {availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040, label: 'Main'},
    {availLeft: side === 'left' ? -2560 : 1920, availTop: -200, availWidth: 2560, availHeight: 1400, label: 'Secondary'},
  ];
  const errors = [], requests = [], exits = [], focusedOverlaps = [];
  let id = 0, audience, presenter;
  function create(role, screenIndex) {
    // A fullscreen tab can keep reporting its underlying normal-window bounds.
    let geometry = {x: role === 'audience' ? 100 : screens[screenIndex].availLeft + 50, y: 50, width: 1000, height: 700};
    let currentScreen = screens[screenIndex];
    let ignoredMoves = 2, movePending = false;
    const document = {fullscreenElement: role === 'audience' ? {} : null};
    const own = {
      get screenX() { return geometry.x; }, get screenY() { return geometry.y; },
      get outerWidth() { return geometry.width; }, get outerHeight() { return geometry.height; },
      resizeTo(width, height) { geometry.width = width; geometry.height = height; },
      moveTo(x, y) {
        if (ignoredMoves-- > 0 || movePending) return;
        movePending = true;
        setTimeout(() => {
          geometry.x = x; geometry.y = y; movePending = false;
          currentScreen = screens.find(screen => x + geometry.width / 2 >= screen.availLeft && x + geometry.width / 2 < screen.availLeft + screen.availWidth) || currentScreen;
        }, 100);
      },
      focus() { if (role === 'presenter' && currentScreen === audience.screenDetails.currentScreen) focusedOverlaps.push(currentScreen.availLeft); },
      getScreenDetails: async () => context.screenDetails,
    };
    document.exitFullscreen = async () => {
      exits.push(role);
      document.fullscreenElement = null;
      // Native fullscreen teardown can restore old bounds after the next request.
      setTimeout(() => { geometry.x = 100; geometry.y = 100; }, 160);
    };
    document.documentElement = {requestFullscreen: async options => {
      const screen = options?.screen;
      assert.ok(screen, 'Every cross-screen transition must retain an explicit target');
      assert.notEqual(presenter.screenDetails.currentScreen, screen, 'Move the workbench away before requesting fullscreen on its previous display');
      requests.push({left: screen.availLeft, wasFullscreen: !!document.fullscreenElement});
      document.fullscreenElement = document.documentElement;
      // Resolving requestFullscreen does not prove that the native screen changed.
      // A rejected placement may even leave the old fullscreen display in use.
      if (!(ignoreSecondTarget && requests.length === 2)) setTimeout(() => { currentScreen = screen; }, 650);
    }};
    document.fullscreenElement = role === 'audience' ? document.documentElement : null;
    const context = vm.createContext({
      window: own, document, Date, Math, Number, Array, Promise, setTimeout, clearTimeout,
      screenDetails: {screens, get currentScreen() { return currentScreen; }},
      role, swap: null, audienceBox: null, audienceGeometry: null, autoScreenKey: null, screenChoice: 'auto',
      fullscreenOnPlace: false, audienceFullscreen: true, windowId: role, peerOrigin: 'https://hit.test', peerWindow: null,
      NAMESPACE: 'test', deckKey: 'deck', session: 'session', messageCount: 0,
      createId: () => `swap-${++id}`,
      beginSwap(swapId, phase, initiator) { return context.swap = {id: swapId, phase, initiator}; },
      endSwap() { context.swap = null; },
      cancelPlacement() {}, requestScreens: async () => context.screenDetails, showControls() {}, renderScreenOptions() {},
      showScreenStatus() {}, saveState() {}, reportGeometry() {}, placeAudience() {},
      showNotice(message) { context.notice = message; },
      send(type, data) {
        const destination = role === 'audience' ? presenter : audience;
        const message = context.createMessage(type, data);
        if (message.sender === destination.windowId) return;
        if (message.type === 'web-swap-begin') { if (!destination.swap) destination.beginSwap(message.swapId, 'web', role); }
        else if (message.type === 'web-swap-result') destination.webSwapComplete(message).catch(error => errors.push(error));
        else if (message.type === 'web-swap-done') {
          assert.equal(destination.swap?.id, message.swapId);
          destination.endSwap();
        }
      },
    });
    vm.runInContext(source, context);
    context.audienceBox = context.windowBoxOn(screens[screenIndex]);
    return context;
  }
  audience = create('audience', 1);
  presenter = create('presenter', 0);
  presenter.audienceGeometry = audience.windowGeometry();
  presenter.peerWindow = {...audience.window, postMessage(data) { audience.webSwapAudience(data).catch(error => errors.push(error)); }};
  // Keep the peer getters live, as WindowProxy does.
  Object.defineProperties(presenter.peerWindow, Object.fromEntries(['screenX', 'screenY', 'outerWidth', 'outerHeight'].map(key => [key, {get: () => audience.window[key]}])));
  audience.peerWindow = presenter.window;

  let successfulSwaps = 0;
  for (let count = 0; count < 6; count++) {
    const endpoint = [presenter, presenter, audience, audience, presenter, audience][count];
    endpoint.webSwap();
    assert.ok(audience.swap || presenter.swap, 'Swap must stay locked while native windows are moving');
    await pause(250);
    assert.ok(audience.swap, 'Audience must wait for workbench placement acknowledgment');
    assert.ok(presenter.swap, 'The peer swap control must also stay locked during fullscreen movement');
    await until(() => !audience.swap && !presenter.swap, `Swap ${count + 1} did not finish`);
    if (!(ignoreSecondTarget && count === 1)) successfulSwaps++;
    const audienceScreen = screens[successfulSwaps % 2 ? 0 : 1], presenterScreen = screens[successfulSwaps % 2 ? 1 : 0];
    assert.equal(audience.screenDetails.currentScreen, audienceScreen, `${side}: actual audience screen after swap ${count + 1}`);
    assert.equal(presenter.screenDetails.currentScreen, presenterScreen, `${side}: actual presenter screen after swap ${count + 1}: ${JSON.stringify({geometry: presenter.windowGeometry(), notice: presenter.notice, errors: errors.map(String)})}`);
    assert.ok(presenter.isInside(presenter.windowBoxOn(presenterScreen), presenter.windowGeometry()), `${side}: presenter swap ${count + 1}`);
    if (ignoreSecondTarget && count === 1) assert.match(presenter.notice, /换屏全屏未完成/);
    assert.ok(audience.document.fullscreenElement);
    presenter.audienceGeometry = audience.windowGeometry();
  }
  assert.equal(exits.length, 0, 'Retarget fullscreen without triggering native restore-bounds transitions');
  assert.deepEqual(focusedOverlaps, [], 'Focus the workbench only after the windows are on separate screens');
  assert.equal(requests.length, 6);
  assert.ok(requests.every(request => request.wasFullscreen), 'Each swap retargets the existing fullscreen element');
  assert.deepEqual(errors, []);
  console.log(`PASS ${side}${ignoreSecondTarget ? '/ignored-target' : ''}: six swaps, retained normal bounds, delayed actual screens, ignored moves and separate displays`);
}

(async () => { await verify('left'); await verify('right'); await verify('left', true); })().catch(error => {console.error(error); process.exitCode = 1;});
