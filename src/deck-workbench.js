/*
 * HIT-HTML 的放映脚本：翻页、目录、切换与保存风格、演讲者工作台和双屏同步。
 *
 * 运行 python tools/build_html.py，本文件压缩后写入 HIT-HTML.html 的最后一段脚本。
 * 注释和变量名只保留在这里，不会增加 HTML 的大小。
 *
 * 以下内容由 HIT-HTML.html 提供：
 *   THEMES              风格的取值和名称
 *   CONFIG、NOTES        章节配置和逐页讲稿
 *   stage、slides        画布和全部页面
 *   pageMarkup          直接打开本地文件时的整页 HTML，用于观众窗口和另存；其他情况为空。
 *                       开始时只到本脚本为止，后面的内容在“建立页面”一节补上
 *
 * 同一份页面按 role 充当三种窗口：
 *   deck       普通放映
 *   presenter  演讲者工作台
 *   audience   双屏放映时的观众窗口
 */

/* ===== 按键提示 ===== */
const byId = id => document.getElementById(id);

// 各处写法相同：功能在前，按键加框在后，例如“另存 [Ctrl+S]”。苹果电脑上 Ctrl 写成 ⌘。
const isMac = navigator.platform.startsWith('Mac');
const nameKey = key => (isMac ? key.replace('Ctrl+', '⌘') : key);

function keyCap(key) {
  const cap = document.createElement('kbd');
  cap.textContent = nameKey(key);
  return cap;
}

// 把文字里的 [F] 换成加框的按键。
const withKeys = text => text.split(/\[(\w+)\]/).map((part, index) => (index % 2 ? keyCap(part) : part));

document.querySelectorAll('kbd').forEach(cap => {
  cap.textContent = nameKey(cap.textContent);
});

/* ===== 窗口身份与会话 ===== */
const presenterConsole = byId('presenter-console');
const workspace = byId('presenter-workspace');
const urlParams = new URL(location.href).searchParams;

// 不支持 crypto.randomUUID 时，改用时间加随机数。
const createId = () =>
  globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

const deckKey = location.origin + location.pathname;
const NAMESPACE = 'hit-presenter-v1';
const sessionKey = NAMESPACE + ':window-session:' + deckKey;
// 刷新页面后，从 history.state 找回原来的角色和会话。
const historyEntry = history.state?.[NAMESPACE];
const savedWindow = historyEntry?.deckKey === deckKey ? historyEntry : null;

// 本窗口的角色。网址参数优先，其次是刷新前的角色。
let role = ['presenter', 'audience'].includes(urlParams.get('role'))
  ? urlParams.get('role')
  : !urlParams.has('role') && ['presenter', 'audience'].includes(savedWindow?.role)
    ? savedWindow.role
    : 'deck';

// 同一场演讲的两个窗口共用一个会话编号，刷新后依次从 history.state、窗口名和 sessionStorage 找回。
function findSession() {
  if (typeof savedWindow?.session === 'string' && savedWindow.session) {
    return savedWindow.session;
  }
  const match = /^hit-(?:deck|presenter|audience)-([a-zA-Z0-9-]+)$/.exec(window.name);
  if (match) {
    return match[1];
  }
  if (role === 'audience') {
    try {
      return sessionStorage.getItem(sessionKey);
    } catch {}
  }
  return null;
}

const session = urlParams.get('hit-session') || findSession() || createId();
const windowId = createId();

function rememberSession() {
  try {
    sessionStorage.setItem(sessionKey, session);
  } catch {}
  try {
    window.name = 'hit-' + role + '-' + session;
  } catch {}
}

const channelName = NAMESPACE + ':' + deckKey + ':' + session;
const settingsKey = NAMESPACE + ':settings:' + deckKey;
const stateKey = channelName + ':state';
// 本地文件没有可用的来源，只能发给任意来源；收到消息时由 isFromPeer 核对会话编号。
const peerOrigin = location.protocol === 'file:' || location.origin === 'null' ? '*' : location.origin;

/* ===== 运行状态 ===== */
let controlsTimer;

// 两个窗口的关系。isPopup：本窗口由对方打开；openedPeer：对方窗口由本窗口打开，结束时负责关闭。
let isPopup = typeof savedWindow?.popup === 'boolean' ? savedWindow.popup : role !== 'deck' && !!window.opener;
let peerWindow = role !== 'deck' ? window.opener : null;
let openedPeer = false;
let connected = false;
let lastMessageAt = 0;

// 当前页，从 0 开始。
let currentIndex = 0;

// 滚轮和触屏。
let nextWheelAt = 0;
let touchStart = null;

// 计时：已累计的毫秒数，加上从 timerStart 到现在的时间；timerStart 为 null 表示暂停。
// autoTimerPending：观众窗口第一次进入全屏时自动开始计时。
let elapsedMs = 0;
let timerStart = null;
let pageElapsedMs = 0;
let pageTimerStart = null;
let autoTimerPending = false;

// 屏幕。screenDetails 是 getScreenDetails() 的结果，未授权时为 null；screenChoice 是工作台里选的播放屏幕。
let screenDetails = null;
let screenRequest = null;
let screenChoice = 'auto';
// 观众窗口应在的位置，只在观众窗口里使用。
let audienceBox = null;
let screenAccessDenied = false;

// 工作台打开、放置观众窗口的过程。fullscreenOnPlace：下一次放置时同时请求全屏。
let openingAudience = false;
let placementPaused = false;
let fullscreenOnPlace = false;

// 观众窗口上报的位置和全屏状态。
let audienceGeometry = null;
let audienceFullscreen = false;
// 自动选屏时上次用的屏幕，避免观众窗口在几块副屏之间来回跳。
let autoScreenKey = null;
// 每次重新放置，placementRun 加一，之前还在等待的步骤随之作废。
let placementTimer = null;
let placementRun = 0;

// 工作台发出、还没有结果的副屏全屏请求，以及要显示的提示。
let fullscreenRequest = null;
let fullscreenNotice = '';

// 正在使用的观众窗口编号。
let audienceId = null;

// 正在进行的换屏：{id, phase, initiator, timer, fullscreen}。
let swap = null;
let finishedSwapId = '';
// 已被替换的观众窗口，之后收到它们的消息一律忽略。
const formerAudienceIds = new Set();

// 消息编号与通道。
let messageCount = 0;
let channel = null;

// 演讲者工作台。
let presenterBuilt = false;
let cardLayout = null;
let noteFontSize = 19;
// 同一条消息会从几条通道重复到达，按编号去重。
const seenMessageIds = new Set();
const cards = [...workspace.querySelectorAll('.p-card')];

/* ===== 本机存储 ===== */
// 浏览器禁用存储时读写会抛错，一律忽略：只影响设置能否保存，不影响放映。
function readStorage(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

const savedSettings = readStorage(settingsKey);

function saveSettings() {
  writeStorage(settingsKey, {fontSize: noteFontSize, layout: cardLayout});
}

/* ===== 画面缩放、翻页与目录 ===== */
function pageFromHash() {
  const match = /^#\/(\d+)$/.exec(location.hash);
  return match ? Number(match[1]) : 0;
}

// 画布固定为 1920×1080，按窗口大小等比缩放并居中。
function fitStage() {
  if (role === 'presenter') {
    fitPreviews();
    return;
  }
  const scale = Math.max(0, Math.min(innerWidth / CONFIG.width, innerHeight / CONFIG.height));
  stage.style.transform = `translate(${(innerWidth - CONFIG.width * scale) / 2}px,${(innerHeight - CONFIG.height * scale) / 2}px) scale(${scale})`;
}

// 在目录页标出当前章节（-1 为总览），并设置波形亮到哪里。
// 章节区左右各留 120px；底图的竖条间距 12px、宽 6px，亮暗分界要落在两根竖条之间。
function setContentsCurrent(page, current) {
  const total = CONFIG.sections.length;
  if (current < 0) {
    page.removeAttribute('data-current');
  } else {
    page.dataset.current = current;
  }
  page.style.setProperty(
    '--contents-progress',
    current < 0 || current + 1 >= total
      ? '100%'
      : (12 * Math.floor((120 + (1680 * (current + 1)) / total) / 12) - 6) / 19.2 + '%',
  );
  page
    .querySelectorAll('.contents-item')
    .forEach((item, index) => item.setAttribute('aria-current', String(index === current)));
}

// 总览目录页：讲到某一章时标出该章；回到目录页之前（例如封面）恢复总览。
function updateContentsCurrent() {
  const section = Number(slides[currentIndex].dataset.section);
  slides.forEach((page, index) => {
    if (page.matches(".blueprint-contents[data-section='-1']")) {
      if (section >= 0) {
        setContentsCurrent(page, section);
      } else if (currentIndex < index) {
        setContentsCurrent(page, -1);
      }
    }
  });
}

// 翻到第 index 页（从 0 开始）。
// updateHash：写入网址；broadcast：通知对方窗口；restartPageTimer：换页时本页计时归零。
function goTo(index, updateHash = true, broadcast = true, restartPageTimer = true) {
  const target = Math.max(0, Math.min(Number.isFinite(index) ? Math.floor(index) : 0, slides.length - 1));
  if (target !== currentIndex && restartPageTimer) {
    pageElapsedMs = 0;
    pageTimerStart = timerStart === null ? null : Date.now();
  }
  currentIndex = target;
  // HIT-HTML.html 第一段脚本据此核对在线样式。
  window.dispatchEvent(new Event('hit-slidechange'));
  updateContentsCurrent();
  if (
    document.activeElement?.closest('#stage .slide') !== slides[currentIndex] &&
    document.activeElement?.closest('#stage .slide')
  ) {
    document.activeElement.blur();
  }
  slides.forEach((slide, slideIndex) => {
    const active = slideIndex === currentIndex;
    slide.classList.toggle('active', active);
    slide.setAttribute('aria-hidden', String(!active));
    slide.inert = !active;
  });
  byId('counter').textContent = `${currentIndex + 1} / ${slides.length}`;
  byId('prev').disabled = currentIndex === 0;
  byId('next').disabled = currentIndex === slides.length - 1;
  byId('announcement').textContent =
    `第 ${currentIndex + 1} 页，共 ${slides.length} 页，${slides[currentIndex].getAttribute('aria-label')}`;
  if (role === 'presenter') {
    renderPresenter();
  }
  updateClock();
  if (updateHash && location.hash !== '#/' + currentIndex) {
    // 嵌在别的网页里预览时，浏览器可能不让改网址；翻页照常进行。
    try {
      history.replaceState(history.state, '', '#/' + currentIndex);
    } catch {}
  }
  if (broadcast) {
    if (role === 'presenter') {
      sendState();
    } else if (role === 'audience') {
      send('navigate', {index: currentIndex});
    }
  }
  saveState();
}

function turnPage(step) {
  goTo(currentIndex + step);
}

// 显示底部控制栏，1.7 秒后隐藏。
function showControls() {
  if (role !== 'presenter') {
    document.body.classList.add('controls-visible');
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => document.body.classList.remove('controls-visible'), 1700);
  }
}

/* ===== 切换与保存风格 ===== */
// 风格只记在文件里，就是第一行 <html> 标签的 data-cover；文件拷到哪台电脑，打开都是保存时的风格。
//   按 T，或点击提示条里的名称   用启动器放映时，由启动器写回正在放映的文件；其他情况只切换显示
//   按 Ctrl+S                    按当前风格另存：用启动器放映时存成 CMD，其他情况存成 HTML
const servedByLauncher =
  location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname);
// 一次只写一份，后一次等前一次写完，留在文件里的总是最后选的风格。
let themeSave = Promise.resolve();
const currentTheme = () => document.documentElement.dataset.cover;

const themeButtons = Object.entries(THEMES).map(([theme, name]) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.dataset.theme = theme;
  button.onclick = () => switchTheme(theme);
  return button;
});
byId('theme-switch').append(...themeButtons);
markTheme();

// 提示条和轻提示同在一行，整行居中。
const notices = byId('notices');
let toastTimer = 0;
let barTimer = 0;
let noticesPinned = false;
notices.addEventListener('pointermove', hideNoticesLater);
// 鼠标点过之后不留下焦点，否则接着按空格会再点一次按钮，而不是翻页。
notices.addEventListener('mousedown', event => event.preventDefault());

function markTheme() {
  for (const button of themeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.theme === currentTheme()));
  }
}

// 只改当前窗口的 data-cover 和网址参数。
function setTheme(theme) {
  if (!Object.hasOwn(THEMES, theme) || theme === currentTheme()) {
    return;
  }
  document.documentElement.dataset.cover = theme;
  markTheme();
  const url = new URL(location.href);
  url.searchParams.set('theme', theme);
  try {
    history.replaceState(history.state, '', url.href);
  } catch {}
}

function hideToast() {
  byId('toast').classList.remove('visible');
  byId('toast').style.width = '';
}

// 轻提示先消失，提示条回到正中后再消失。鼠标在上面移动时重新计时；停在上面时两者一起消失，
// 这样提示条不会在鼠标下移位，免得点错。
function hideNoticesLater() {
  clearTimeout(toastTimer);
  clearTimeout(barTimer);
  if (!noticesPinned) {
    toastTimer = setTimeout(() => notices.matches(':hover') || hideToast(), 3400);
    barTimer = setTimeout(() => {
      hideToast();
      byId('theme-switch').classList.remove('visible');
    }, 4800);
  }
}

function showThemePanel(pinned = false, messageOnly = false) {
  // 总览会盖住整个页面，打开时要放进总览里，才看得见、点得到。
  const overview = byId('overview-modal');
  const host = overview.open ? overview : document.body;
  if (notices.parentNode !== host) {
    host.append(notices);
  }
  notices.classList.toggle('message-only', messageOnly);
  byId('theme-switch').classList.add('visible');
  noticesPinned = pinned;
  hideNoticesLater();
}

// 轻提示：一句话，或一个“另存”按钮，或两者都有。key：这句话要按的键。messageOnly：与风格无关的话，不带提示条。
function showToast(text, {key = '', offerSave = false, keepOpen = false, messageOnly = false} = {}) {
  const toast = byId('toast');
  const content = byId('toast-text');
  const parts = [];
  if (text) {
    const message = document.createElement('span');
    message.append(text, ...(key ? [keyCap(key)] : []));
    parts.push(message);
  }
  if (offerSave) {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(`另存为${THEMES[currentTheme()]}`, keyCap('Ctrl+S'));
    button.onclick = saveDeck;
    parts.push(button);
  }
  content.replaceChildren(...parts);
  showThemePanel(keepOpen, messageOnly);
  toast.classList.add('visible');
  content.style.maxWidth = `${notices.clientWidth - byId('theme-switch').offsetWidth - 12}px`;
  toast.style.width = `${Math.ceil(content.getBoundingClientRect().width)}px`;
  byId('announcement').textContent = [
    !messageOnly && `当前为${THEMES[currentTheme()]}`,
    key ? `${text} ${key}` : text,
    offerSave && `按 ${nameKey('Ctrl+S')} 另存`,
  ]
    .filter(Boolean)
    .join('，');
}

// 按 T 换到下一种风格；点击提示条里的名称，直接换到那一种。
function switchTheme(theme) {
  const names = Object.keys(THEMES);
  setTheme(theme ?? names[(names.indexOf(currentTheme()) + 1) % names.length]);
  byId('announcement').textContent = `当前为${THEMES[currentTheme()]}`;
  showThemePanel();
  if (role === 'audience') {
    send('theme', {theme: currentTheme()});
  } else {
    sendState();
    keepTheme();
  }
}

// 把文件内容里的 data-cover 换成指定的风格，其余内容一个字节都不变。
async function withTheme(file, theme) {
  // latin1 中一个字节就是一个字符，查到的位置就是字节位置。
  const head = new TextDecoder('latin1').decode(await file.slice(0, 65536).arrayBuffer());
  const match = /(<html\b[^>]*?\bdata-cover=["']?)([\w-]+)/i.exec(head);
  const start = match.index + match[1].length;
  return new Blob([file.slice(0, start), theme, file.slice(start + match[2].length)], {type: 'text/html'});
}

// 切换之后：用启动器放映时写回文件，其他情况提示另存。在观众窗口切换时不显示提示。
function keepTheme(showResult = true) {
  if (showResult && servedByLauncher) {
    showToast('正在保存…');
  }
  themeSave = themeSave.then(async () => {
    const theme = currentTheme();
    const saved =
      servedByLauncher &&
      (await fetch('/theme/' + theme, {method: 'POST', keepalive: true}).then(
        response => response.ok,
        () => false,
      ));
    if (!showResult || theme !== currentTheme()) {
      return;
    }
    if (saved) {
      showToast('已保存到文件');
    } else {
      showToast(servedByLauncher ? '没能写进文件' : '', {offerSave: true});
    }
  });
}

// 窗口弹出前可能要等一会儿，期间再按 Ctrl+S 不会弹出第二个。
let savingAs = false;

function saveDeck() {
  if (savingAs) {
    return;
  }
  savingAs = true;
  themeSave = themeSave
    .then(saveDeckAs)
    .then(showToast, () => showToast('没有保存'))
    .finally(() => {
      savingAs = false;
      steppedBackAt = Date.now();
    });
}

// 直接打开的本地文件读不到自己的源文件，另存的内容由 pageMarkup 还原，要与源文件逐字节相同：
// 浏览器会把 <path/> 写成 <path></path>，这里改回来，注释、脚本和样式里的文字不动。
// 注释的首尾写成 -{2}，免得 HTML 把这一行当成注释。
const emptyShapes =
  /<!-{2}[\s\S]*?-{2}>|<(script|style)\b[\s\S]*?<\/\1>|<(path|use|stop|rect|circle|ellipse|line|polyline|polygon|image|animate\w*|set|fe[A-Z]\w+)\b([^<>]*)><\/\2>/g;

function sourceMarkup() {
  return pageMarkup
    .replace(/(<html\b[^>]*?) data-role="[a-z]+"/, '$1')
    .replace(emptyShapes, (all, textBlock, shape, attributes) => (shape ? `<${shape}${attributes}/>` : all));
}

// 按当前风格另存，返回要显示的结果。
async function saveDeckAs() {
  const theme = currentTheme();
  return (servedByLauncher && (await saveAsLauncher(theme))) || saveAsHtml(theme);
}

// 用启动器放映时，由启动器弹出系统的“另存为”窗口，存成双击就能放映的 CMD。
// 旧版启动器没有这个功能，返回空，改为另存 HTML。
async function saveAsLauncher(theme) {
  // 第一个是当前风格的名称，用在新文件名里；后面的用来去掉原文件名里已有的风格名称。
  const names = [THEMES[theme], ...Object.values(THEMES)].join();
  showToast('请在弹出的窗口里选择保存位置', {keepOpen: true});
  const response = await fetch(`/save-as/${theme}?${encodeURIComponent(names)}`, {method: 'POST'});
  if (response.status === 500) {
    return '没能保存，原因见终端窗口';
  }
  if (response.status === 204) {
    return '没有保存';
  }
  return response.ok ? `已另存为 ${await response.text()}` : '';
}

function downloadPage(page, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(page);
  link.download = name;
  link.click();
}

async function saveAsHtml(theme) {
  const styleNames = Object.values(THEMES).join('|');
  const deckName = decodeURIComponent(location.pathname.split('/').pop())
    .replace(/\.html?$/i, '')
    .replace(new RegExp(`-(?:${styleNames})$`), '');
  const suggestedName = `${deckName || 'HIT-HTML'}-${THEMES[theme]}.html`;
  // 选中已有文件并确认替换后，浏览器会立刻清空它，所以先备好全部内容，再打开对话框。
  const source = pageMarkup ? new Blob([sourceMarkup()]) : await (await fetch(location.pathname)).blob();
  const page = await withTheme(source, theme);
  if (!window.showSaveFilePicker) {
    downloadPage(page, suggestedName);
    return `已下载 ${suggestedName}`;
  }
  const handle = await showSaveFilePicker({
    suggestedName,
    types: [{description: 'HTML', accept: {'text/html': ['.html']}}],
  });
  try {
    await page.stream().pipeTo(await handle.createWritable());
  } catch {
    // 选中的文件这时可能已被清空，至少给出一份完整的副本。
    downloadPage(page, suggestedName);
    return `没能写入，已改为下载 ${suggestedName}`;
  }
  return `已另存为 ${handle.name}`;
}

/* ===== 讲稿与计时 ===== */
function slideTitle(index) {
  return (
    slides[index]?.querySelector('h1,h2')?.textContent.trim() ||
    slides[index]?.getAttribute('aria-label') ||
    `第 ${index + 1} 页`
  );
}

function noteFor(index) {
  return NOTES[index] || {text: '在此填写本页讲稿。请在 NOTES 中添加对应条目。', source: '', references: []};
}

// 本页建议秒数，0 为未设置。
function pageBudget(index) {
  const seconds = Number(NOTES[index]?.seconds);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

function totalBudget() {
  return slides.reduce((sum, slide, index) => sum + pageBudget(index), 0);
}

function formatMinutes(seconds) {
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

function formatHours(seconds) {
  return `${Math.floor(seconds / 3600).toString().padStart(2, '0')}:${Math.floor((seconds / 60) % 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

// 讲稿用空行分段，段首的【小标题】加粗。
function renderScript(container, text) {
  container.replaceChildren();
  String(text || '本页尚未填写讲稿。')
    .split(/\n\s*\n/)
    .forEach(paragraph => {
      const element = document.createElement('p');
      const heading = /^【([^】]+)】/.exec(paragraph);
      if (heading) {
        const strong = document.createElement('strong');
        strong.textContent = heading[1];
        element.append(strong, document.createTextNode(paragraph.slice(heading[0].length)));
      } else {
        element.textContent = paragraph;
      }
      container.append(element);
    });
}

function updateClock() {
  const now = Date.now();
  const totalSeconds = (elapsedMs + (timerStart === null ? 0 : Math.max(0, now - timerStart))) / 1000;
  const pageSeconds =
    (pageElapsedMs + (pageTimerStart === null ? 0 : Math.max(0, now - pageTimerStart))) / 1000;
  const overBudget = totalBudget() > 0 && totalSeconds > totalBudget();
  byId('presenter-elapsed').textContent = formatHours(totalSeconds);
  byId('presenter-elapsed').classList.toggle('over-budget', overBudget);
  byId('presenter-clock').textContent = new Date().toLocaleTimeString('zh-CN', {hour12: false});
  byId('presenter-page-time').textContent =
    `本页已用 ${formatMinutes(pageSeconds)}${pageBudget(currentIndex) ? ' / ' + formatMinutes(pageBudget(currentIndex)) : ''}`;
  byId('presenter-page-time').classList.toggle(
    'over-budget',
    pageBudget(currentIndex) > 0 && pageSeconds > pageBudget(currentIndex),
  );
  const toggleLabel = timerStart !== null ? '暂停' : elapsedMs > 0 ? '继续' : '开始计时';
  byId('presenter-timer-toggle').textContent = toggleLabel;
}

function startTimer() {
  if (timerStart === null) {
    timerStart = Date.now();
    pageTimerStart = timerStart;
    autoTimerPending = false;
    updateClock();
    sendState();
    saveState();
  }
}

function toggleTimer() {
  autoTimerPending = false;
  if (timerStart === null) {
    startTimer();
  } else {
    const now = Date.now();
    elapsedMs += Math.max(0, now - timerStart);
    pageElapsedMs += pageTimerStart === null ? 0 : Math.max(0, now - pageTimerStart);
    timerStart = null;
    pageTimerStart = null;
    updateClock();
    sendState();
    saveState();
  }
}

function resetTimer() {
  elapsedMs = 0;
  timerStart = null;
  pageElapsedMs = 0;
  pageTimerStart = null;
  autoTimerPending = false;
  updateClock();
  sendState();
  saveState();
}

// 页码和计时以工作台为准，随 state 消息发给观众窗口，也存在本机，刷新后恢复。
function captureState() {
  return {index: currentIndex, elapsedMs, timerStart, pageElapsedMs, pageTimerStart, autoTimerPending};
}

// 收到或读出的状态可能不完整，先检查再使用。
function applyState(state) {
  if (state && Number.isFinite(state.index)) {
    for (const key of ['elapsedMs', 'pageElapsedMs']) {
      if (!Number.isFinite(state[key]) || state[key] < 0) {
        return;
      }
    }
    for (const key of ['timerStart', 'pageTimerStart']) {
      if (state[key] !== null && !Number.isFinite(state[key])) {
        return;
      }
    }
    elapsedMs = state.elapsedMs;
    timerStart = state.timerStart;
    pageElapsedMs = state.pageElapsedMs;
    pageTimerStart = state.pageTimerStart;
    autoTimerPending = !!state.autoTimerPending;
    goTo(state.index, true, false, false);
  }
}

function saveState() {
  if (role === 'presenter') {
    writeStorage(stateKey, captureState());
  }
}

/* ===== 两个窗口之间的消息 ===== */
function createMessage(type, data = {}) {
  return {
    namespace: NAMESPACE,
    deckKey,
    session,
    sender: windowId,
    id: windowId + ':' + ++messageCount,
    role,
    type,
    ...data,
  };
}

// 同一条消息走三条通道：BroadcastChannel、postMessage 和 localStorage，有一条可用即可。
function send(type, data = {}) {
  if (role === 'deck') {
    return;
  }
  const message = createMessage(type, data);
  try {
    channel?.postMessage(message);
  } catch {}
  try {
    if (peerWindow && !peerWindow.closed) {
      peerWindow.postMessage(message, peerOrigin);
    }
  } catch {}
  try {
    localStorage.setItem(channelName, JSON.stringify(message));
  } catch {}
}

function sendState() {
  if (role === 'presenter') {
    send('state', {state: captureState(), theme: document.documentElement.dataset.cover});
  }
}

function isFromPeer(message) {
  return (
    message &&
    message.namespace === NAMESPACE &&
    message.deckKey === deckKey &&
    message.session === session &&
    message.sender !== windowId &&
    typeof message.id === 'string' &&
    typeof message.type === 'string'
  );
}

function setConnected(value) {
  connected = value;
  byId('presenter-status').classList.toggle('connected', value);
  byId('presenter-status').textContent = value
    ? audienceFullscreen
      ? '播放窗已连接 · 全屏放映'
      : '播放窗已连接 · 同步放映'
    : '播放窗未连接';
  updateSwapButtons();
}

// 本窗口在桌面上的位置和大小。
function windowGeometry() {
  return {x: window.screenX, y: window.screenY, width: window.outerWidth, height: window.outerHeight};
}

function reportGeometry() {
  if (role === 'audience') {
    send('geometry', {geometry: windowGeometry(), fullscreen: !!document.fullscreenElement});
  }
}

// 处理对方窗口的消息；换屏的各个步骤见下方“换屏”一节。
function receive(message) {
  if (!isFromPeer(message) || seenMessageIds.has(message.id) || role === 'deck') {
    return;
  }
  if (role === 'presenter' && message.role === 'audience') {
    if (formerAudienceIds.has(message.sender)) {
      return;
    }
    if (message.type !== 'closing') {
      audienceId = message.sender;
    }
  }
  seenMessageIds.add(message.id);
  if (seenMessageIds.size > 240) {
    seenMessageIds.delete(seenMessageIds.values().next().value);
  }
  const wasConnected = connected;
  lastMessageAt = Date.now();
  if (role !== message.role) {
    setConnected(true);
  }
  switch (message.type) {
    case 'ready':
    case 'heartbeat':
      if (swap) {
        break;
      }
      if (role === 'presenter' && message.role === 'audience') {
        audienceFullscreen = !!message.fullscreen;
        audienceGeometry = message.geometry || audienceGeometry;
        setConnected(true);
        if (message.type === 'ready' || !wasConnected) {
          sendState();
          if (!placementPaused) {
            placeAudience();
          }
        }
        if (audienceFullscreen && autoTimerPending) {
          startTimer();
        }
      }
      break;
    case 'navigate':
      if (role === 'presenter' && Number.isFinite(message.index)) {
        goTo(message.index);
      }
      break;
    case 'state':
      if (role === 'audience') {
        setTheme(message.theme);
        applyState(message.state);
      }
      break;
    case 'theme':
      if (role === 'presenter') {
        setTheme(message.theme);
        sendState();
        keepTheme(false);
      }
      break;
    case 'geometry':
      if (role === 'presenter') {
        audienceGeometry = message.geometry || null;
        audienceFullscreen = !!message.fullscreen;
        setConnected(true);
        showScreenStatus();
      }
      break;
    case 'fullscreen':
      if (role === 'presenter') {
        audienceFullscreen = !!message.fullscreen;
        if (audienceFullscreen) {
          finishFullscreenRequest(true);
        } else {
          setConnected(true);
          showScreenStatus();
        }
      }
      break;
    case 'place':
      if (role === 'audience' && (!swap || swap.phase === 'commit')) {
        placeThisWindow(message.box, !!message.fullscreen, message.requestId);
      }
      break;
    case 'placement-ready':
      if (role === 'presenter' && fullscreenRequest?.id === message.requestId) {
        audienceGeometry = message.geometry || audienceGeometry;
        fullscreenRequest.placement?.(!!message.placed);
      }
      break;
    case 'fullscreen-request':
      if (role === 'audience' && (!swap || swap.phase === 'commit')) {
        if (isBox(message.box)) {
          cancelPlacement();
          audienceBox = message.box;
        }
        showControls();
        enterFullscreen(true).then(fullscreen =>
          send('fullscreen-result', {requestId: message.id, fullscreen}),
        );
      }
      break;
    case 'fullscreen-result':
      if (role === 'presenter' && fullscreenRequest?.id === message.requestId) {
        finishFullscreenRequest(!!message.fullscreen);
      }
      break;
    case 'web-swap-begin':
      if (role === 'presenter' && !swap) {
        beginSwap(message.swapId, 'web', message.sender);
      }
      break;
    case 'web-swap':
      if (role === 'audience') {
        webSwapAudience(message);
      }
      break;
    case 'web-swap-result':
      if (role === 'presenter') {
        webSwapComplete(message);
      }
      break;
    case 'web-swap-done':
      if (role === 'audience' && swap?.id === message.swapId) {
        endSwap();
        reportGeometry();
      }
      break;
    case 'swap-request':
      if (role === 'presenter') {
        prepareSwap(message.swapId, message.sender, !!message.fullscreen);
      }
      break;
    case 'swap-prepare':
      if (role === 'audience' && message.role === 'presenter') {
        acceptSwap(message);
      }
      break;
    case 'swap-ready':
      if (role === 'presenter' && swap?.id === message.swapId && swap.phase === 'prepare') {
        commitSwap(!!message.fullscreen);
      }
      break;
    case 'swap-commit':
      if (finishedSwapId === message.swapId) {
        send('swap-done', {swapId: message.swapId});
      } else if (role === 'audience' && message.role === 'presenter' && swap?.id === message.swapId) {
        becomePresenter(message);
      }
      break;
    case 'swap-done':
      if (role === 'audience' && swap?.id === message.swapId && swap.phase === 'commit') {
        const finished = swap;
        endSwap();
        reportGeometry();
        if (finished.fullscreen && finished.initiator === windowId) {
          enterFullscreen().then(fullscreen => send('swap-fullscreen-result', {fullscreen}));
        }
      }
      break;
    case 'swap-fullscreen-result':
      if (role === 'presenter' && !message.fullscreen) {
        showNotice('已换屏；浏览器未允许自动全屏，请点击「副屏全屏」继续。');
      }
      break;
    case 'swap-abort':
      if (swap?.id === message.swapId) {
        endSwap();
        if (role === 'presenter') {
          showNotice('换屏未完成，请检查播放窗口后重试。');
        }
      }
      break;
    case 'end':
      endSwap();
      setRole('deck');
      setConnected(false);
      peerWindow = null;
      if (isPopup) {
        try {
          window.close();
        } catch {}
      }
      break;
    // 交接途中对方窗口被关闭时，刚交出工作台的窗口恢复为工作台。
    case 'closing':
      if (role === 'audience' && swap?.phase === 'commit') {
        setRole('presenter');
      }
      endSwap();
      setConnected(false);
      if (role === 'presenter') {
        showNotice('播放窗口已断开，可点击「打开播放窗」继续。');
      }
  }
}

/* ===== 建立页面 ===== */
// 读到本脚本时，后面的内容还没有进入页面。等整页读完，把它们补进 pageMarkup：可能是使用者加的脚本，
// 通常只有文件末尾的换行。
if (pageMarkup) {
  const deckScript = document.currentScript;
  document.addEventListener('DOMContentLoaded', () => {
    const rest = document.createRange();
    rest.setStartAfter(deckScript);
    rest.setEndAfter(document.body.lastChild);
    const holder = document.implementation.createHTMLDocument('').body;
    holder.append(rest.cloneContents());
    const [, content, lineEnds] = /^([\s\S]*?)(\s*)$/.exec(holder.innerHTML);
    // 最后 14 个字符是 body 和 html 的结束标签。
    pageMarkup = pageMarkup.slice(0, -14) + content + pageMarkup.slice(-14) + lineEnds;
  });
}

const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

// 文字宽度，以一个汉字为 1，其他字符按 0.55 计。
const textWidth = text => [...text].reduce((width, char) => width + (char > '\u2e7f' ? 1 : 0.55), 0);

// 封面题目：10 个汉字以内排成一行，用大字号；更长的从 84px 起，超过两行时逐级缩小。
document.querySelectorAll('.blueprint-cover h1').forEach(title => {
  const isShort = !title.querySelector('br') && textWidth(title.textContent.trim()) <= 10;
  title.classList.toggle('is-short', isShort);
  for (let size = 84; !isShort && size > 48 && title.scrollHeight > title.clientHeight + 1; ) {
    size -= 2;
    title.style.fontSize = `${size}px`;
  }
});

// 结束语超过 10 个字时整行缩小，与主楼保持距离。
document.querySelectorAll('.closing-title').forEach(title => {
  const scale = 1200 / title.offsetWidth;
  if (scale < 1) {
    title.style.fontSize = `${Math.floor(120 * scale)}px`;
  }
});

// 目录页与章节过渡页共用 template#contents-art 中的底图。
document.querySelectorAll('.blueprint-contents').forEach(slide => {
  slide.prepend(byId('contents-art').content.cloneNode(true));
});

// 恢复上次的讲稿字号和卡片布局。
if (savedSettings && typeof savedSettings === 'object') {
  if (Number.isFinite(savedSettings.fontSize)) {
    noteFontSize = Math.max(14, Math.min(34, savedSettings.fontSize));
  }
  if (savedSettings.layout && typeof savedSettings.layout === 'object') {
    cardLayout = savedSettings.layout;
  }
}

// 本页标题显示在顶栏里，只有一行：太长时缩小字号，免得碰到标识和校名。
document.querySelectorAll('.section-title').forEach(title => {
  const size = Math.floor(1360 / textWidth(title.textContent.trim()));
  if (size < 44) {
    title.style.fontSize = `${size}px`;
  }
});

document.querySelectorAll('[data-chapter-name]').forEach(element => {
  const chapter = CONFIG.sections[Number(element.dataset.chapterName)];
  if (chapter) {
    element.textContent = chapter.title;
  }
});

// 目录：字号取决于章节数量和最长的章节名；章节名里的空格优先折行。
const longestChapter = Math.max(...CONFIG.sections.map(chapter => textWidth(chapter.title)));
document.querySelectorAll('.contents-list').forEach(list => {
  const page = list.closest('.slide');
  const total = CONFIG.sections.length;
  const size = Math.max(total > 5 ? 48 : 56, Math.min(80, Math.floor((1680 / total - 56) / longestChapter)));
  CONFIG.sections.forEach((chapter, chapterIndex) => {
    const item = document.createElement('a');
    const number = document.createElement('span');
    const name = document.createElement('span');
    item.className = 'contents-item';
    item.href = '#/' + (chapter.page - 1);
    item.dataset.target = chapter.page - 1;
    item.dataset.sectionIndex = chapterIndex;
    item.style.fontSize = size + 'px';
    number.className = 'contents-index';
    number.textContent = String(chapterIndex + 1).padStart(2, '0');
    name.className = 'contents-name';
    chapter.title
      .trim()
      .split(/\s+/)
      .forEach((word, position) => {
        const part = document.createElement('b');
        part.textContent = word;
        name.append(position ? ' ' : '', part);
      });
    item.append(number, name);
    list.append(item);
  });
  setContentsCurrent(page, Number(page.dataset.section));
});

/* ===== 顶栏与底栏 ===== */
// 只有内容页有。封面、目录和结束页整页都是底图。
const contentPages = slides.filter(
  slide => !slide.matches('.blue-bookend,.blueprint-cover,.blueprint-contents,.blueprint-closing'),
);

// 底栏从左到右：校训到 MOTTO_END 为止；章节名各占一栏，位置与 .chapter-nav 相同；最右边是页码。
// 章节名太长时一起缩小。
const MOTTO_END = 342;
const PAGE_NUMBER = 1838;
const NAV = {left: 384, width: 1440};
const chapterSize = Math.min(28, Math.floor((NAV.width / CONFIG.sections.length - 32) / longestChapter));

// 底栏里有文字的区间。最后一个是假想的，让最后一章和页码之间也有一个波峰。
const texts = [
  [0, MOTTO_END],
  ...CONFIG.sections.map((chapter, index) => {
    const middle = NAV.left + (NAV.width * (index + 0.5)) / CONFIG.sections.length;
    const half = (chapterSize * textWidth(chapter.title)) / 2 + 10;
    return [middle - half, middle + half];
  }),
];
texts.push([2 * PAGE_NUMBER - texts.at(-1)[1], Infinity]);

// 每一章从哪里开始：相邻两段文字的正中，也就是波峰的位置。最后一章到底栏的右端为止。
const chapterStarts = CONFIG.sections.map((chapter, index) => (texts[index][1] + texts[index + 1][0]) / 2);
chapterStarts.push(1920);

const smooth = t => {
  const s = clamp(t, 0, 1);
  return s * s * (3 - 2 * s);
};

// 进度条在 x 处的高低：文字下面是 0，波峰是 1。两段文字离得近时涨不高，页码旁边只涨一半。
function swell(x) {
  const next = texts.findIndex(([left]) => x < left);
  const from = texts[next - 1]?.[1];
  if (!(x > from)) {
    return 0;
  }
  const half = (texts[next][0] - from) / 2;
  const height = Math.min(1, half / 90) * (next > CONFIG.sections.length ? 0.5 : 1);
  return smooth(1 - Math.abs(x - from - half) / half) ** 1.35 * height;
}

// 水波：竖条宽 4px、间距 8px，从底边往上长。
let wave = '';
for (let x = 2; x < 1920; x += 8) {
  const ripple = 0.5 + 0.3 * Math.sin(x / 41) + 0.2 * Math.sin(x / 17 + 2);
  const low = (x < MOTTO_END ? 4 : 5) * (1 + 0.9 * ripple);
  const high = 34 * (0.7 + 0.3 * ripple);
  wave += `M${x} 68v${-(low + (high - low) * swell(x)).toFixed(1)}`;
}

// 红绸：9 根金线，在文字下面收拢，在章节之间展开。越靠上的线涨得越高。
let silk = '';
for (let thread = 0; thread <= 8; thread += 1) {
  const t = thread / 8;
  for (let x = -24; x <= 1944; x += 12) {
    const loose = 0.6 + 0.4 * smooth((x - 250) / 110);
    const rise = 25 * (0.3 + 0.7 * t) * swell(x - 90 * (t - 0.8));
    const y = 64 - 6 * t * loose - 1.6 * loose * Math.sin(x / 97 + 1.6 * t) - rise;
    silk += `${x > -24 ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
  }
}

byId('hit-artwork').insertAdjacentHTML(
  'beforeend',
  `<path id="footer-wave" fill="none" stroke-width="4" d="${wave}"/><path id="footer-silk" fill="none" stroke-width="1.3" d="${silk}"/>`,
);

// 点了去哪一页，和鼠标停在上面时的说明。
function describe(button, label, {key = '', target = -1} = {}) {
  const hint = document.createElement('span');
  hint.className = 'hint';
  hint.append(label, ...(key ? [keyCap(key)] : []));
  button.append(hint);
  button.setAttribute('aria-label', label);
  if (target >= 0) {
    button.dataset.target = target;
  }
}

// 校名通往结束页；没有结束页时，通往最后一页。
const closingPage = slides.findIndex(slide => slide.matches('.blueprint-closing'));
const contentsPage = slides.findIndex(slide => slide.matches('.blueprint-contents'));
const lastPage = slides.length - 1;

contentPages.forEach(slide => {
  slide.prepend(byId('brand-header').content.cloneNode(true));
  slide.append(byId('brand-footer').content.cloneNode(true));
  const section = Number(slide.dataset.section);
  const nav = slide.querySelector('.chapter-nav');
  nav.style.fontSize = `${chapterSize}px`;
  CONFIG.sections.forEach((chapter, chapterIndex) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chapter-link';
    button.textContent = chapter.title;
    button.dataset.target = chapter.page - 1;
    button.setAttribute('aria-current', String(chapterIndex === section));
    nav.append(button);
  });

  // 讲过的部分亮起。同一章内按页推进，讲完一章正好亮到波峰。
  const chapterPages = contentPages.filter(page => Number(page.dataset.section) === section);
  const share = (chapterPages.indexOf(slide) + 1) / chapterPages.length;
  const [start, end] = [chapterStarts[section], chapterStarts[section + 1]];
  const reach = CONFIG.sections[section] ? start + (end - start) * share : 0;
  // 分界落在两根竖条之间。
  const lit = reach < 1920 ? Math.max(0, 8 * Math.round(reach / 8) - 2) : 1920;
  slide.querySelectorAll('.footer-art svg').forEach(part => part.setAttribute('width', lit));

  describe(slide.querySelector('.centenary'), '首页', {key: 'Home', target: 0});
  describe(slide.querySelector('.school-wordmark'), closingPage < 0 ? '尾页' : '结束页', {
    key: closingPage < 0 || closingPage === lastPage ? 'End' : '',
    target: closingPage < 0 ? lastPage : closingPage,
  });
  const motto = slide.querySelector('.motto');
  if (contentsPage < 0) {
    motto.disabled = true;
  } else {
    describe(motto, '目录', {target: contentsPage});
  }
  const pageNumber = slide.querySelector('.page-number');
  pageNumber.textContent = String(slides.indexOf(slide) + 1);
  describe(pageNumber, '总览', {key: 'G'});
  pageNumber.setAttribute('aria-label', `第 ${pageNumber.firstChild.data} 页，打开总览`);
});

try {
  // 两个窗口之间的主要通道；浏览器不支持时，靠 postMessage 和 localStorage。
  channel = new BroadcastChannel(channelName);
  channel.onmessage = event => receive(event.data);
} catch {}

/* ===== 演讲者工作台 ===== */
// 当前页、下一页和总览的缩略图都是页面副本。副本里的 id 要改名，否则渐变等引用会指向原页。
function renderPreview(container, index, idPrefix) {
  if (container.dataset.index === String(index)) {
    return;
  }
  container.dataset.index = String(index);
  const copy = slides[index].cloneNode(true);
  const newIds = new Map();
  for (const element of [copy, ...copy.querySelectorAll('[id]')]) {
    if (element.id) {
      const oldId = element.id;
      element.id = idPrefix + '-' + oldId;
      newIds.set(oldId, element.id);
    }
  }
  for (const element of [copy, ...copy.querySelectorAll('*')]) {
    for (const attribute of [...element.attributes]) {
      let value = attribute.value.replace(/url\(#([^)]*)\)/g, (reference, id) =>
        newIds.has(id) ? 'url(#' + newIds.get(id) + ')' : reference,
      );
      if (
        (attribute.name === 'href' || attribute.name === 'xlink:href') &&
        value.startsWith('#') &&
        newIds.has(value.slice(1))
      ) {
        value = '#' + newIds.get(value.slice(1));
      }
      if (attribute.name === 'aria-labelledby' || attribute.name === 'aria-describedby') {
        value = value
          .split(' ')
          .map(id => newIds.get(id) || id)
          .join(' ');
      }
      if (value !== attribute.value) {
        element.setAttribute(attribute.name, value);
      }
    }
  }
  copy.classList.add('active');
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  container.replaceChildren(copy);
}

function fitPreviews() {
  if (role === 'presenter') {
    for (const which of ['current', 'next']) {
      const frame = byId('preview-' + which);
      const previewStage = byId('preview-' + which + '-stage');
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      const scale = Math.min(width / CONFIG.width, height / CONFIG.height);
      previewStage.style.transform = `translate(${(width - CONFIG.width * scale) / 2}px,${(height - CONFIG.height * scale) / 2}px) scale(${scale})`;
    }
  }
}

function renderPresenter() {
  const note = noteFor(currentIndex);
  const atEnd = currentIndex === slides.length - 1;
  renderPreview(byId('preview-current-stage'), currentIndex, 'hit-current');
  renderPreview(byId('preview-next-stage'), Math.min(currentIndex + 1, slides.length - 1), 'hit-next');
  byId('presenter-current-label').textContent = `${currentIndex + 1} / ${slides.length}`;
  byId('presenter-next-label').textContent = atEnd ? '放映结束' : `第 ${currentIndex + 2} 页 · 点击翻页`;
  byId('presenter-end').hidden = !atEnd;
  byId('preview-next').disabled = atEnd;
  byId('presenter-counter').textContent = `${currentIndex + 1} / ${slides.length}`;
  byId('presenter-prev').disabled = currentIndex === 0;
  byId('presenter-next').disabled = atEnd;
  byId('presenter-slide').value = String(currentIndex);
  byId('presenter-progress').max = slides.length;
  byId('presenter-progress').value = currentIndex + 1;
  byId('presenter-total-budget').textContent = totalBudget()
    ? '总预算 ' + formatMinutes(totalBudget())
    : '总预算未设置';
  const script = byId('presenter-script');
  renderScript(script, note.text);
  const heading = document.createElement('div');
  heading.className = 'p-note-title';
  heading.textContent = `${String(currentIndex + 1).padStart(2, '0')} / ${slideTitle(currentIndex)}`;
  script.prepend(heading);
  if (note.source) {
    const source = document.createElement('p');
    source.className = 'p-note-source';
    source.textContent = note.source;
    script.append(source);
  }
  if (Array.isArray(note.references) && note.references.length) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = '本页引用文献';
    details.append(summary);
    note.references.forEach(reference => {
      const item = document.createElement('p');
      item.textContent = reference;
      details.append(item);
    });
    script.append(details);
  }
  script.scrollTop = 0;
  script.style.setProperty('--p-note-size', noteFontSize + 'px');
  byId('presenter-words').textContent =
    `讲稿 ${Array.from(String(note.text || '').replace(/\s/g, '')).length} 字`;
  byId('presenter-page-budget').textContent = pageBudget(currentIndex)
    ? '本页建议 ' + pageBudget(currentIndex) + ' 秒'
    : '本页未设时长';
  fitPreviews();
}

// 只在第一次进入工作台时建立。
function buildPresenter() {
  if (presenterBuilt) {
    return;
  }
  presenterBuilt = true;
  const logo = slides[0].querySelector('.cover-brand svg')?.cloneNode(true);
  if (logo) {
    logo.removeAttribute('id');
    byId('presenter-brand').append(logo);
  }
  slides.forEach((slide, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = `第 ${index + 1} 页 · ${slideTitle(index)}`;
    byId('presenter-slide').append(option);
  });
  if (servedByLauncher) {
    const quit = document.createElement('span');
    quit.append('结束放映', keyCap('Q'));
    document.querySelector('.p-keys').append(quit);
  }
  enableCardDragging();
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(() => fitPreviews());
    observer.observe(byId('preview-current'));
    observer.observe(byId('preview-next'));
    new ResizeObserver(() => applyCardLayout()).observe(workspace);
  }
}

/* ===== 接收对方窗口的消息 ===== */
// 只接受同源页面；双击打开的本地文件，来源显示为 null 或 file://。
window.addEventListener('message', event => {
  if (
    event.origin !== location.origin &&
    (location.protocol !== 'file:' || (event.origin !== 'null' && event.origin !== 'file://'))
  ) {
    return;
  }
  if (!isFromPeer(event.data)) {
    return;
  }
  if (peerWindow && !peerWindow.closed && event.source !== peerWindow && event.source !== window.opener) {
    return;
  }
  if (event.source) {
    peerWindow = event.source;
  }
  receive(event.data);
});

window.addEventListener('storage', event => {
  if (event.key === channelName && event.newValue) {
    try {
      receive(JSON.parse(event.newValue));
    } catch {}
  }
});

/* ===== 工作台的卡片布局 ===== */
// 窗口宽不到 900 或高不到 640 时，使用 deck-presenter.css 里的固定布局，不能拖动。
function canArrangeCards() {
  return innerWidth > 900 && innerHeight > 640;
}

// 各卡片的默认位置和大小，按工作区的比例计算。计时卡片至少 TIMER_HEIGHT 高，放得下翻页按钮。
const TIMER_HEIGHT = 170;
const defaultLayout = height => {
  const timer = Math.min(0.5, Math.max(0.34, TIMER_HEIGHT / height));
  return {
    current: {x: 0, y: 0, w: 0.61, h: 0.98 - timer},
    next: {x: 0.625, y: 0, w: 0.375, h: 0.37},
    script: {x: 0.625, y: 0.39, w: 0.375, h: 0.61},
    timer: {x: 0, y: 1 - timer, w: 0.61, h: timer},
  };
};

function applyCardLayout() {
  if (role !== 'presenter') {
    return;
  }
  if (!canArrangeCards()) {
    fitPreviews();
    return;
  }
  const {width, height} = workspace.getBoundingClientRect();
  cards.forEach(card => {
    let place = cardLayout?.[card.dataset.card];
    if (!place || !['x', 'y', 'w', 'h'].every(key => Number.isFinite(place[key]))) {
      place = defaultLayout(height)[card.dataset.card];
    }
    const cardWidth = clamp(place.w * width, Math.min(230, width), width);
    const cardHeight = clamp(place.h * height, Math.min(150, height), height);
    Object.assign(card.style, {
      left: clamp(place.x * width, 0, width - cardWidth) + 'px',
      top: clamp(place.y * height, 0, height - cardHeight) + 'px',
      width: cardWidth + 'px',
      height: cardHeight + 'px',
    });
  });
  fitPreviews();
}

function saveCardLayout() {
  const area = workspace.getBoundingClientRect();
  if (area.width && area.height) {
    cardLayout = {};
    cards.forEach(card => {
      const box = card.getBoundingClientRect();
      cardLayout[card.dataset.card] = {
        x: (box.left - area.left) / area.width,
        y: (box.top - area.top) / area.height,
        w: box.width / area.width,
        h: box.height / area.height,
      };
    });
    saveSettings();
  }
}

function enableCardDragging() {
  cards.forEach(card => {
    for (const [selector, resizing] of [
      ['.p-card-head', false],
      ['.p-resize', true],
    ]) {
      const handle = card.querySelector(selector);
      handle.addEventListener('pointerdown', down => {
        if (!canArrangeCards() || down.button !== 0 || down.target.closest('button,select,a')) {
          return;
        }
        down.preventDefault();
        handle.setPointerCapture(down.pointerId);
        const area = workspace.getBoundingClientRect();
        const box = card.getBoundingClientRect();
        const left = box.left - area.left;
        const top = box.top - area.top;
        const startX = down.clientX;
        const startY = down.clientY;
        function move(event) {
          if (event.pointerId !== down.pointerId) {
            return;
          }
          const dx = event.clientX - startX;
          const dy = event.clientY - startY;
          if (resizing) {
            card.style.width = clamp(box.width + dx, 230, area.width - left) + 'px';
            card.style.height = clamp(box.height + dy, 150, area.height - top) + 'px';
          } else {
            card.style.left = clamp(left + dx, 0, area.width - box.width) + 'px';
            card.style.top = clamp(top + dy, 0, area.height - box.height) + 'px';
          }
          fitPreviews();
        }
        function finish(event) {
          if (event.pointerId === down.pointerId) {
            card.classList.remove('resizing', 'dragging');
            handle.removeEventListener('pointermove', move);
            handle.removeEventListener('pointerup', finish);
            handle.removeEventListener('pointercancel', finish);
            saveCardLayout();
          }
        }
        card.classList.add(resizing ? 'resizing' : 'dragging');
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', finish);
        handle.addEventListener('pointercancel', finish);
      });
    }
  });
}

/* ===== 识别屏幕 ===== */
function showNotice(text) {
  byId('presenter-notice').replaceChildren(...withKeys(text));
}

// 屏幕没有固定编号，用位置和大小区分。
function screenKey(screen) {
  return [
    screen.availLeft ?? screen.left ?? 0,
    screen.availTop ?? screen.top ?? 0,
    screen.availWidth ?? screen.width,
    screen.availHeight ?? screen.height,
  ].join(':');
}

function renderScreenOptions() {
  const select = byId('presenter-screen');
  select.replaceChildren(new Option('自动选择副屏', 'auto'));
  if (screenDetails) {
    Array.from(screenDetails.screens).forEach((screen, index) => {
      select.append(
        new Option(
          (screen.label || '屏幕 ' + (index + 1)) +
            (screen === screenDetails.currentScreen ? ' · 当前窗口所在屏' : ''),
          screenKey(screen),
        ),
      );
    });
  }
  if (!Array.from(select.options).some(option => option.value === screenChoice)) {
    screenChoice = 'auto';
  }
  select.value = screenChoice;
}

// 取得全部屏幕的信息，浏览器会询问“屏幕管理”权限；同一时间只询问一次。
function requestScreens() {
  if (screenDetails) {
    return Promise.resolve(screenDetails);
  }
  if (screenRequest) {
    return screenRequest;
  }
  if (typeof window.getScreenDetails === 'function' && window.isSecureContext) {
    screenRequest = window
      .getScreenDetails()
      .then(details => {
        screenAccessDenied = false;
        screenDetails = details;
        renderScreenOptions();
        details.addEventListener?.('screenschange', () => {
          renderScreenOptions();
          if (role === 'presenter') {
            autoScreenKey = null;
            placeAudience();
            showScreenStatus();
          }
        });
        details.addEventListener?.('currentscreenchange', () => renderScreenOptions());
        return details;
      })
      .catch(() => {
        screenAccessDenied = true;
        return null;
      })
      .finally(() => {
        screenRequest = null;
      });
    return screenRequest;
  }
  screenAccessDenied = true;
  return Promise.resolve(null);
}

// 观众窗口该用哪块屏幕：工作台里选定的，其次是上次自动选的，再次是工作台以外的任意一块。
function targetScreen() {
  if (!screenDetails?.screens?.length) {
    return null;
  }
  const screens = Array.from(screenDetails.screens);
  if (screenChoice !== 'auto') {
    const chosen = screens.find(screen => screenKey(screen) === screenChoice);
    if (chosen) {
      return chosen;
    }
  }
  if (autoScreenKey) {
    const previous = screens.find(screen => screenKey(screen) === autoScreenKey);
    if (previous) {
      return previous;
    }
  }
  const current = screenDetails.currentScreen;
  return (
    screens.find(screen => screenKey(screen) !== screenKey(current || window.screen)) || current || screens[0]
  );
}

function screenArea(screen) {
  return screen
    ? {
        left: Number(screen.availLeft ?? screen.left ?? 0),
        top: Number(screen.availTop ?? screen.top ?? 0),
        width: Number(screen.availWidth || screen.width || 1280),
        height: Number(screen.availHeight || screen.height || 800),
        label: screen.label || '所选屏幕',
      }
    : null;
}

// 在某块屏幕上居中放置窗口的位置，同时记下所在屏幕的范围。
function windowBoxOn(screen) {
  const area = screenArea(screen || window.screen);
  const width = Math.min(area.width, Math.max(400, Math.floor(0.9 * area.width)));
  const height = Math.min(area.height, Math.max(300, Math.floor(0.88 * area.height)));
  return {
    left: Math.round(area.left + (area.width - width) / 2),
    top: Math.round(area.top + (area.height - height) / 2),
    width,
    height,
    label: area.label,
    screenLeft: area.left,
    screenTop: area.top,
    screenWidth: area.width,
    screenHeight: area.height,
  };
}

// 窗口中心是否落在 box 所在的屏幕内。
function isInside(box, geometry) {
  if (
    !isBox(box) ||
    !geometry ||
    ![geometry.x, geometry.y, geometry.width, geometry.height].every(Number.isFinite)
  ) {
    return false;
  }
  const left = box.screenLeft ?? box.left;
  const top = box.screenTop ?? box.top;
  const width = box.screenWidth ?? box.width;
  const height = box.screenHeight ?? box.height;
  const centerX = geometry.x + geometry.width / 2;
  const centerY = geometry.y + geometry.height / 2;
  return centerX >= left && centerX < left + width && centerY >= top && centerY < top + height;
}

/* ===== 打开与放置观众窗口 ===== */
function moveWindow(target, box) {
  if (target && isBox(box)) {
    try {
      target.resizeTo(box.width, box.height);
    } catch {}
    try {
      target.moveTo(box.left, box.top);
    } catch {}
  }
}

function cancelPlacement() {
  placementRun++;
  clearTimeout(placementTimer);
  placementTimer = null;
}

function roleUrl(targetRole = 'audience') {
  const url = new URL(location.href);
  url.searchParams.delete('hit-session');
  url.searchParams.set('role', targetRole);
  url.hash = '/' + currentIndex;
  return url.href;
}

// 双击打开的本地文件无法在新窗口里再次打开，只能把整页 HTML 写进去。
function writeAudiencePage(popup) {
  const page = popup.document;
  page.open();
  popup.history.replaceState(null, '', roleUrl());
  page.write(pageMarkup);
  page.close();
}

function retireAudienceId() {
  if (audienceId) {
    formerAudienceIds.add(audienceId);
    if (formerAudienceIds.size > 64) {
      formerAudienceIds.delete(formerAudienceIds.values().next().value);
    }
  }
  audienceId = null;
}

// 本地文件模式：观众窗口刷新后不再受工作台控制，需要重新打开。
// 返回 true 表示窗口正常，false 表示已重新打开，null 表示工作台无法重新打开它。
function reopenAudienceIfLost(lost) {
  try {
    if (lost.document.getElementById('stage')) {
      return true;
    }
  } catch {}
  if (isPopup && !openedPeer) {
    return null;
  }
  const geometry = audienceGeometry;
  const box = targetScreen()
    ? windowBoxOn(targetScreen())
    : geometry &&
        [geometry.x, geometry.y, geometry.width, geometry.height].every(Number.isFinite) &&
        geometry.width > 0 &&
        geometry.height > 0
      ? {left: geometry.x, top: geometry.y, width: geometry.width, height: geometry.height}
      : windowBoxOn(null);
  const popup = window.open(
    'about:blank',
    '_blank',
    `popup=yes,left=${box.left},top=${box.top},width=${box.width},height=${box.height}`,
  );
  if (!popup) {
    throw new Error('播放窗口被拦截');
  }
  popup.name = 'hit-audience-' + session;
  retireAudienceId();
  peerWindow = popup;
  openedPeer = true;
  if (isPopup) {
    isPopup = false;
    rememberRole(role);
  }
  audienceFullscreen = false;
  setConnected(false);
  writeAudiencePage(popup);
  moveWindow(popup, box);
  try {
    lost.close();
  } catch {}
  try {
    window.focus();
  } catch {}
  return false;
}

// 在线页面接有副屏时：本窗口直接在副屏全屏，变成观众窗口，再弹出一个窗口作工作台。
// 这样一次点击就能同时完成全屏和弹窗。返回 true 表示已经处理，不必再走普通流程。
async function openWebPresenter(screen, box) {
  if (
    location.protocol !== 'https:' ||
    isPopup ||
    (peerWindow && !peerWindow.closed) ||
    !screen ||
    !screenDetails ||
    screenDetails.screens.length < 2 ||
    screen === screenDetails.currentScreen ||
    !document.documentElement.requestFullscreen
  ) {
    return false;
  }
  if (!navigator.userActivation?.isActive) {
    fullscreenOnPlace = false;
    showNotice('屏幕权限已就绪，请点击「打开播放窗」开始双屏全屏放映。');
    return true;
  }
  const home = windowBoxOn(screenDetails.currentScreen);
  const here = windowGeometry();
  if (isInside(home, here)) {
    home.left = here.x;
    home.top = here.y;
    home.width = Math.min(here.width, home.screenWidth);
    home.height = Math.min(here.height, home.screenHeight);
  }
  saveState();
  retireAudienceId();
  fullscreenOnPlace = false;
  audienceBox = box;
  setRole('audience');
  try {
    await document.documentElement.requestFullscreen({screen, navigationUI: 'hide'});
    if (role !== 'audience') {
      return true;
    }
    peerWindow = window.open(
      roleUrl('presenter'),
      'hit-presenter-' + session,
      `popup=yes,left=${home.left},top=${home.top},width=${home.width},height=${home.height}`,
    );
    if (!peerWindow) {
      throw new Error('Popup blocked');
    }
    openedPeer = true;
    audienceFullscreen = false;
    setConnected(false);
    try {
      peerWindow.focus();
    } catch {}
    send('ready', {geometry: windowGeometry(), fullscreen: !!document.fullscreenElement});
    return true;
  } catch {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {}
    }
    audienceBox = null;
    setRole('presenter');
    showNotice('浏览器未完成双屏全屏放映，请允许弹窗后点击「打开播放窗」重试。');
    return true;
  }
}

// 先等屏幕权限的询问结束，再打开观众窗口。
async function openAudience() {
  if (role !== 'presenter' || openingAudience) {
    return;
  }
  openingAudience = true;
  placementPaused = true;
  fullscreenOnPlace = true;
  fullscreenRequest?.placement?.(false);
  if (fullscreenRequest?.timer) {
    clearTimeout(fullscreenRequest.timer);
  }
  fullscreenRequest = null;
  fullscreenNotice = '';
  byId('presenter-fullscreen').disabled = false;
  const button = byId('presenter-open');
  button.disabled = true;
  button.firstChild.data = '等待屏幕权限';
  showNotice('请先处理浏览器的屏幕权限询问，随后打开播放窗口。');
  try {
    await requestScreens();
    if (role !== 'presenter') {
      return;
    }
    const screen = targetScreen();
    if (!screen) {
      fullscreenOnPlace = false;
    }
    autoScreenKey = screen ? screenKey(screen) : null;
    const box = windowBoxOn(screen);
    if (await openWebPresenter(screen, box)) {
      return;
    }
    if (!peerWindow || peerWindow.closed) {
      retireAudienceId();
      peerWindow = window.open(
        pageMarkup ? 'about:blank' : roleUrl(),
        'hit-audience-' + session,
        `popup=yes,left=${box.left},top=${box.top},width=${box.width},height=${box.height}`,
      );
      openedPeer = !!peerWindow;
      if (openedPeer && isPopup) {
        isPopup = false;
        rememberRole(role);
      }
      setConnected(false);
      if (peerWindow && pageMarkup) {
        writeAudiencePage(peerWindow);
      }
    }
    if (!peerWindow) {
      fullscreenOnPlace = false;
      showNotice('屏幕权限询问已结束。浏览器拦截了播放窗口，请点击「打开播放窗」继续。');
      return;
    }
    moveWindow(peerWindow, box);
    try {
      peerWindow.focus();
    } catch {}
    placementPaused = false;
    showScreenStatus();
    if (connected) {
      placeAudience();
    }
    try {
      window.focus();
    } catch {}
  } finally {
    placementPaused = false;
    openingAudience = false;
    button.disabled = false;
    button.firstChild.data = '打开播放窗';
  }
}

// 让观众窗口移到选定的屏幕。工作台先移一次，再由观众窗口自己核对。
function placeAudience() {
  if (role !== 'presenter' || !connected || placementPaused || swap?.phase === 'web') {
    return;
  }
  const screen = targetScreen();
  const box = screen ? windowBoxOn(screen) : null;
  if (screen && screenChoice === 'auto') {
    autoScreenKey = screenKey(screen);
  }
  if (!audienceFullscreen && !webSwapEligible()) {
    moveWindow(peerWindow, box);
  }
  send('place', {box, fullscreen: fullscreenOnPlace});
  fullscreenOnPlace = false;
}

function showScreenStatus() {
  if (role !== 'presenter') {
    return;
  }
  if (fullscreenNotice) {
    showNotice(fullscreenNotice);
    return;
  }
  if (
    location.protocol === 'file:' &&
    !screenDetails &&
    screenAccessDenied &&
    (window.screen.isExtended !== false || typeof window.getScreenDetails === 'function')
  ) {
    showNotice(
      '本地文件未取得屏幕管理权限，无法自动定位副屏。请使用本地启动包中的 HIT-HTML-local.cmd 后重新授权；也可手动将播放窗口拖到副屏。',
    );
    return;
  }
  if (audienceFullscreen) {
    showNotice('播放窗口已进入全屏，主副屏翻页保持同步。');
    return;
  }
  if (!screenDetails) {
    showNotice(
      window.screen.isExtended === false
        ? '当前为单屏，可在独立窗口排练；连接副屏后点击「识别屏幕」。'
        : '可将播放窗口拖到副屏，再点击「副屏全屏[F]」；主副屏翻页会保持同步。',
    );
    return;
  }
  if (screenDetails.screens.length < 2) {
    showNotice('检测到一块屏幕，可在独立窗口排练；连接副屏后重新选择播放屏幕。');
    return;
  }
  const area = screenArea(targetScreen());
  const geometry = audienceGeometry;
  showNotice(
    (geometry &&
    Number.isFinite(geometry.x) &&
    Number.isFinite(geometry.y) &&
    geometry.x + geometry.width / 2 >= area.left &&
    geometry.x + geometry.width / 2 < area.left + area.width &&
    geometry.y + geometry.height / 2 >= area.top &&
    geometry.y + geometry.height / 2 < area.top + area.height
      ? '已投放到「'
      : '已选择「') +
      area.label +
      '」' +
      (audienceFullscreen ? ' · 正在全屏放映。' : '；可点击「副屏全屏[F]」。'),
  );
}

async function detectScreens() {
  await requestScreens();
  if (role === 'presenter') {
    autoScreenKey = null;
    showScreenStatus();
    placeAudience();
  }
}

function isBox(box) {
  return (
    box &&
    ['left', 'top', 'width', 'height'].every(key => Number.isFinite(box[key])) &&
    box.width > 0 &&
    box.height > 0
  );
}

async function grantedScreens() {
  if (screenDetails) {
    return screenDetails;
  }
  if (typeof window.getScreenDetails !== 'function') {
    return null;
  }
  try {
    if ((await navigator.permissions.query({name: 'window-management'})).state === 'granted') {
      return await requestScreens();
    }
  } catch {}
  return null;
}

// 观众窗口把自己移到 box。移动不是立即生效的，隔一段时间检查一次，最多重试 4 次。
async function placeThisWindow(box, fullscreen, requestId) {
  if (role !== 'audience') {
    return;
  }
  cancelPlacement();
  const run = placementRun;
  const target = isBox(box) ? box : null;
  const changesScreen =
    target &&
    audienceBox &&
    (target.screenLeft !== audienceBox.screenLeft || target.screenTop !== audienceBox.screenTop);
  if (
    document.fullscreenElement &&
    (changesScreen || (!audienceBox && target && !isInside(target, windowGeometry())))
  ) {
    try {
      await document.exitFullscreen();
    } catch {}
  }
  if (role !== 'audience' || run !== placementRun) {
    return;
  }
  audienceBox = target;
  if (target && !document.fullscreenElement) {
    moveWindow(window, target);
  }
  reportGeometry();
  await grantedScreens();
  if (role !== 'audience' || run !== placementRun) {
    return;
  }
  const report = placed => {
    if (requestId) {
      send('placement-ready', {requestId, placed, geometry: windowGeometry()});
    }
  };
  if (!target) {
    report(true);
    if (fullscreen) {
      enterFullscreen(true);
    }
    return;
  }
  const check = attempt => {
    if (role === 'audience' && run === placementRun) {
      placementTimer = null;
      if (isInside(target, windowGeometry())) {
        reportGeometry();
        report(true);
        if (fullscreen && !document.fullscreenElement) {
          enterFullscreen(true);
        }
        return;
      }
      if (!document.fullscreenElement) {
        moveWindow(window, target);
      }
      reportGeometry();
      if (attempt < 4) {
        placementTimer = setTimeout(() => check(attempt + 1), [120, 240, 480, 800][attempt]);
      } else {
        report(isInside(target, windowGeometry()));
      }
    }
  };
  placementTimer = setTimeout(() => check(0), 120);
}

/* ===== 全屏 ===== */
// 观众窗口全屏。skipPermission：由工作台触发时不再询问屏幕权限。
async function enterFullscreen(skipPermission = false) {
  if (role !== 'audience') {
    return false;
  }
  if (document.fullscreenElement) {
    return true;
  }
  let screen = null;
  if (audienceBox) {
    if (!screenDetails && !skipPermission) {
      await requestScreens();
    }
    screen = Array.from(screenDetails?.screens || []).find(
      candidate =>
        (candidate.availLeft ?? candidate.left ?? 0) === audienceBox.screenLeft &&
        (candidate.availTop ?? candidate.top ?? 0) === audienceBox.screenTop,
    );
    if (!screen && !isInside(audienceBox, windowGeometry())) {
      return false;
    }
  }
  try {
    if (!document.documentElement.requestFullscreen) {
      throw new Error('Fullscreen unavailable');
    }
    await document.documentElement.requestFullscreen(
      screen ? {screen, navigationUI: 'hide'} : {navigationUI: 'hide'},
    );
    return true;
  } catch {
    if (screen && (!audienceBox || isInside(audienceBox, windowGeometry()))) {
      try {
        await document.documentElement.requestFullscreen({navigationUI: 'hide'});
        return true;
      } catch {}
    }
    showControls();
    send('fullscreen', {fullscreen: false});
    return false;
  }
}

function finishFullscreenRequest(succeeded, reason = '') {
  fullscreenRequest?.placement?.(false);
  if (fullscreenRequest?.timer) {
    clearTimeout(fullscreenRequest.timer);
  }
  fullscreenRequest = null;
  byId('presenter-fullscreen').disabled = false;
  if (succeeded) {
    audienceFullscreen = true;
    fullscreenNotice = '';
    setConnected(true);
    if (autoTimerPending) {
      startTimer();
    }
  } else {
    fullscreenNotice = reason || '浏览器未允许副屏全屏，请检查全屏权限后重试；也可在播放窗点击「全屏」。';
  }
  showScreenStatus();
  updateSwapButtons();
}

// 工作台让观众窗口全屏。全屏必须由用户操作触发，delegate 把工作台上的这次点击转交给观众窗口。
async function requestAudienceFullscreen() {
  if (fullscreenRequest) {
    return;
  }
  if (!connected || !peerWindow || peerWindow.closed) {
    showNotice('请先打开播放窗口，再进入副屏全屏。');
    return;
  }
  if (audienceFullscreen && (!targetScreen() || isInside(windowBoxOn(targetScreen()), audienceGeometry))) {
    showScreenStatus();
    return;
  }
  const popup = peerWindow;
  const message = createMessage('fullscreen-request');
  fullscreenRequest = {id: message.id, timer: null};
  const request = fullscreenRequest;
  updateSwapButtons();
  byId('presenter-fullscreen').disabled = true;
  fullscreenNotice = '正在请求副屏全屏…';
  showScreenStatus();
  try {
    if (pageMarkup) {
      const ready = reopenAudienceIfLost(popup);
      if (ready === null) {
        finishFullscreenRequest(
          false,
          '本地文件互换后刷新了工作台，浏览器限制了跨窗全屏授权。请在观众窗口点击「全屏」；使用 HIT-HTML-local.cmd 可由工作台直接全屏。',
        );
        return;
      }
      if (!ready) {
        finishFullscreenRequest(false, '播放窗口已重新连接，请再点击一次「副屏全屏[F]」。');
        return;
      }
    }
    await grantedScreens();
    if (fullscreenRequest !== request || role !== 'presenter') {
      return;
    }
    if (role !== 'presenter' || popup.closed) {
      throw new Error('播放窗口已关闭');
    }
    const screen = targetScreen();
    const box = screen ? windowBoxOn(screen) : null;
    if (!webSwapEligible()) {
      moveWindow(popup, box);
    }
    const placed =
      location.protocol === 'https:' && isPopup && !openedPeer && screen
        ? ((message.box = box), true)
        : await new Promise(resolve => {
            request.placement = result => {
              clearTimeout(request.timer);
              request.timer = null;
              request.placement = null;
              resolve(result);
            };
            request.timer = setTimeout(() => request.placement?.(false), 2000);
            send('place', {box, fullscreen: false, requestId: message.id});
          });
    if (fullscreenRequest !== request || role !== 'presenter') {
      return;
    }
    if (!placed) {
      finishFullscreenRequest(false, '播放窗口尚未移到副屏，请允许屏幕管理权限后点击「识别屏幕」重试。');
      return;
    }
    fullscreenRequest.timer = setTimeout(
      () => finishFullscreenRequest(false, '播放窗口未响应全屏请求，请重新打开播放窗后重试。'),
      4000,
    );
    try {
      popup.postMessage(message, {
        targetOrigin: location.protocol === 'file:' ? '/' : peerOrigin,
        delegate: 'fullscreen',
      });
    } catch {
      popup.postMessage(message, peerOrigin);
    }
  } catch {
    finishFullscreenRequest(false, '播放窗口未能就绪，请重新打开播放窗后重试。');
  }
}

// F 键和“全屏”按钮：工作台控制观众窗口，其他窗口控制自己。
async function toggleFullscreen() {
  if (role !== 'presenter') {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {}
    } else if (role !== 'audience') {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        showControls();
      }
    } else {
      await enterFullscreen();
    }
  } else {
    await requestAudienceFullscreen();
  }
}

/* ===== 切换角色 ===== */
// 把角色和会话写进 history.state，刷新后可以恢复；网址里不留会话编号。
function rememberRole(newRole) {
  rememberSession();
  const url = new URL(location.href);
  url.searchParams.delete('hit-session');
  if (newRole === 'deck') {
    url.searchParams.delete('role');
  } else {
    url.searchParams.set('role', newRole);
  }
  const previous = history.state;
  const state = previous && typeof previous === 'object' && !Array.isArray(previous) ? {...previous} : {};
  state[NAMESPACE] = {deckKey, session, role: newRole, popup: isPopup};
  try {
    history.replaceState(state, '', url.href);
  } catch {
    try {
      history.replaceState(state, '');
    } catch {}
    if (new URL(location.href).searchParams.has('hit-session')) {
      location.replace(url.href);
    }
  }
}

function setRole(newRole) {
  if (role === 'audience' && newRole !== 'audience') {
    cancelPlacement();
  }
  if (role === 'audience' && newRole !== 'audience' && document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  role = newRole;
  document.documentElement.dataset.role = newRole;
  document.body.dataset.mode = newRole;
  rememberRole(newRole);
  presenterConsole.hidden = newRole !== 'presenter';
  document.querySelector('.deck-viewport').inert = newRole === 'presenter';
  document.querySelector('.controls').inert = newRole === 'presenter';
  updateSwapButtons();
  if (newRole === 'presenter') {
    buildPresenter();
    renderPresenter();
    applyCardLayout();
    presenterConsole.focus();
    setConnected(connected);
    grantedScreens().then(details => {
      if (details && role === 'presenter') {
        placeAudience();
      }
    });
  } else {
    fitStage();
    showControls();
  }
}

/* ===== 换屏 ===== */
// 换屏有两种做法：
//   在线页面多屏（web 开头的函数）：角色不变，观众窗口与工作台互换所在的屏幕。
//   这时观众窗口是普通标签页，退出全屏会回到原来的位置，不能用下面的做法。
//   其他情况：窗口不动，互换角色。工作台依次发出 swap-prepare、swap-commit，
//   观众窗口回复 swap-ready、swap-done。
// 任何一步超时都会结束换屏，并在工作台提示重试。
function updateSwapButtons() {
  const disabled = !connected || !!swap || !!fullscreenRequest || role === 'deck';
  byId('presenter-swap').disabled = disabled;
  byId('audience-swap').disabled = disabled;
}

function endSwap() {
  if (swap?.timer) {
    clearTimeout(swap.timer);
  }
  swap = null;
  updateSwapButtons();
}

function beginSwap(id, phase, initiator) {
  endSwap();
  const transaction = (swap = {id, phase, initiator});
  transaction.timer = setTimeout(
    () => {
      if (swap === transaction) {
        endSwap();
        if (transaction.phase === 'commit' && role === 'audience' && peerWindow?.closed) {
          setRole('presenter');
          setConnected(false);
        }
        if (role === 'presenter') {
          showNotice('对方窗口未响应双屏互换，请检查连接后重试。');
        }
      }
    },
    phase === 'web' ? 6000 : 3500,
  );
  updateSwapButtons();
  return transaction;
}

// 能否互换屏幕：在线页面、至少两块屏幕，并且工作台是由观众窗口弹出的。
function webSwapEligible() {
  return (
    location.protocol === 'https:' &&
    screenDetails &&
    screenDetails.screens.length > 1 &&
    (role === 'presenter' ? isPopup && !openedPeer : role === 'audience' && !isPopup)
  );
}

function webScreenBox(geometry) {
  return (
    Array.from(screenDetails?.screens || [])
      .map(windowBoxOn)
      .find(box => isInside(box, geometry)) || null
  );
}

function webScreenMatches(box, screen) {
  const area = screenArea(screen);
  return (
    !!area &&
    box.screenLeft === area.left &&
    box.screenTop === area.top &&
    box.screenWidth === area.width &&
    box.screenHeight === area.height
  );
}

// 等窗口在目标屏幕上稳定 180 毫秒，最多等 2.5 秒。
async function webPlacement(box, transaction, fullscreen = false, targetWindow = window) {
  let details = screenDetails;
  try {
    if (targetWindow !== window) {
      details = await targetWindow.getScreenDetails();
    }
  } catch {
    return false;
  }
  const deadline = Date.now() + 2500;
  let stable = 0;
  while (swap === transaction && Date.now() < deadline) {
    let geometry;
    let current;
    try {
      geometry =
        targetWindow === window
          ? windowGeometry()
          : {
              x: targetWindow.screenX,
              y: targetWindow.screenY,
              width: targetWindow.outerWidth,
              height: targetWindow.outerHeight,
            };
      current = details?.currentScreen;
    } catch {
      return false;
    }
    const placed = fullscreen
      ? !!document.fullscreenElement && webScreenMatches(box, current)
      : isInside(box, geometry) && (!current || webScreenMatches(box, current));
    if (placed) {
      if (!stable) {
        stable = Date.now();
      }
      if (Date.now() - stable >= 180) {
        return true;
      }
    } else {
      stable = 0;
      if (!fullscreen) {
        moveWindow(targetWindow, box);
      }
    }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  return false;
}

function webSwap() {
  const audience = role === 'audience';
  let viewer = audience
    ? document.fullscreenElement && screenDetails?.currentScreen
      ? windowBoxOn(screenDetails.currentScreen)
      : webScreenBox(windowGeometry())
    : audienceFullscreen && targetScreen()
      ? windowBoxOn(targetScreen())
      : webScreenBox(audienceGeometry);
  let workbench = audience ? null : webScreenBox(windowGeometry());
  if (audience) {
    try {
      workbench = webScreenBox({
        x: peerWindow.screenX,
        y: peerWindow.screenY,
        width: peerWindow.outerWidth,
        height: peerWindow.outerHeight,
      });
    } catch {}
  }
  if (
    !isBox(viewer) ||
    !isBox(workbench) ||
    (viewer.screenLeft === workbench.screenLeft && viewer.screenTop === workbench.screenTop)
  ) {
    if (!audience) {
      showNotice('请先确认工作台与播放画面位于不同屏幕。');
    }
    return;
  }
  const swapId = createId();
  const data = {swapId, box: workbench, workbenchBox: viewer};
  beginSwap(swapId, 'web', windowId);
  if (audience) {
    webSwapAudience(data);
    return;
  }
  try {
    peerWindow.postMessage(createMessage('web-swap', data), {
      targetOrigin: peerOrigin,
      delegate: 'fullscreen',
    });
  } catch {
    endSwap();
    showNotice('浏览器未允许换屏全屏授权，请在观众窗口点击「换屏」重试。');
  }
}

// 先把工作台从目标屏幕移走，再让观众画面在那块屏幕全屏。
async function webSwapAudience(data) {
  if (
    role !== 'audience' ||
    !isBox(data.box) ||
    !isBox(data.workbenchBox) ||
    (swap && swap.id !== data.swapId)
  ) {
    return;
  }
  const transaction = beginSwap(data.swapId, 'web', windowId);
  cancelPlacement();
  send('web-swap-begin', {swapId: data.swapId});
  let fullscreen = false;
  try {
    const screen = Array.from(screenDetails?.screens || []).find(screen =>
      webScreenMatches(data.box, screen),
    );
    try {
      window.focus();
    } catch {}
    if (screen && (await webPlacement(data.workbenchBox, transaction, false, peerWindow))) {
      await (document.fullscreenElement || document.documentElement).requestFullscreen({
        screen,
        navigationUI: 'hide',
      });
      fullscreen = await webPlacement(data.box, transaction, true);
    }
  } catch {}
  if (swap !== transaction || role !== 'audience') {
    return;
  }
  if (fullscreen) {
    audienceBox = data.box;
  }
  const actualBox = screenDetails?.currentScreen
    ? windowBoxOn(screenDetails.currentScreen)
    : webScreenBox(windowGeometry());
  send('web-swap-result', {
    swapId: data.swapId,
    box: data.box,
    workbenchBox: data.workbenchBox,
    fullscreen,
    audienceFullscreen: !!document.fullscreenElement,
    actualBox,
    geometry: windowGeometry(),
  });
}

// 观众画面就位后，工作台移到另一块屏幕；全屏没有成功时，也保证两个窗口不在同一块屏幕。
async function webSwapComplete(data) {
  if (role !== 'presenter' || swap?.id !== data.swapId || !isBox(data.box) || !isBox(data.workbenchBox)) {
    return;
  }
  const transaction = swap;
  const actual = isBox(data.actualBox) ? data.actualBox : data.fullscreen ? data.box : data.workbenchBox;
  const popupBox =
    actual.screenLeft === data.workbenchBox.screenLeft && actual.screenTop === data.workbenchBox.screenTop
      ? data.box
      : data.workbenchBox;
  const placed = await webPlacement(popupBox, transaction);
  if (swap !== transaction || role !== 'presenter') {
    return;
  }
  screenChoice = 'auto';
  const target = Array.from(screenDetails?.screens || []).find(screen => webScreenMatches(actual, screen));
  autoScreenKey = target ? screenKey(target) : null;
  fullscreenOnPlace = false;
  audienceFullscreen = !!data.audienceFullscreen;
  audienceGeometry = data.geometry || null;
  send('web-swap-done', {swapId: data.swapId});
  endSwap();
  renderScreenOptions();
  showScreenStatus();
  saveState();
  if (!data.fullscreen) {
    showNotice('换屏全屏未完成，已保留分屏；请点击「副屏全屏」重试。');
  }
  if (!placed) {
    showNotice('工作台尚未移到另一屏幕，请检查屏幕权限后重试。');
  }
  try {
    window.focus();
  } catch {}
}

// “换屏”按钮。
function swapWindows() {
  if (
    role === 'deck' ||
    swap ||
    fullscreenRequest ||
    openingAudience ||
    !connected ||
    !peerWindow ||
    peerWindow.closed
  ) {
    return;
  }
  if (webSwapEligible()) {
    webSwap();
    return;
  }
  const swapId = createId();
  if (role === 'presenter') {
    prepareSwap(swapId, windowId, audienceFullscreen);
  } else {
    beginSwap(swapId, 'request', windowId);
    send('swap-request', {swapId, fullscreen: !!document.fullscreenElement});
  }
}

// 工作台：开始互换角色。
function prepareSwap(swapId, initiator, fullscreen) {
  if (fullscreenRequest) {
    send('swap-abort', {swapId});
  } else if (!swap && typeof swapId === 'string' && swapId && connected && peerWindow && !peerWindow.closed) {
    beginSwap(swapId, 'prepare', initiator).fullscreen = fullscreen;
    fullscreenRequest?.placement?.(false);
    if (fullscreenRequest?.timer) {
      clearTimeout(fullscreenRequest.timer);
    }
    fullscreenRequest = null;
    fullscreenNotice = '';
    byId('presenter-fullscreen').disabled = false;
    fullscreenOnPlace = false;
    closeOverview();
    showNotice('正在互换两个窗口的角色…');
    send('swap-prepare', {swapId, initiator});
  }
}

// 观众窗口：退出全屏，回复已就绪。
async function acceptSwap(message) {
  if (typeof message.swapId !== 'string' || !message.swapId) {
    return;
  }
  if (swap?.id === message.swapId && swap.phase === 'prepare') {
    return;
  }
  const transaction = beginSwap(message.swapId, 'prepare', message.initiator);
  const fullscreen = !!document.fullscreenElement;
  cancelPlacement();
  closeOverview();
  try {
    if (fullscreen) {
      await document.exitFullscreen();
    }
    if (swap === transaction && role === 'audience') {
      send('swap-ready', {swapId: message.swapId, fullscreen});
    }
  } catch {
    endSwap();
    send('swap-abort', {swapId: message.swapId});
  }
}

// 工作台：交出页码、计时和设置，变成观众窗口。
function commitSwap(fullscreen) {
  const transaction = swap;
  const geometry = windowGeometry();
  const screen =
    Array.from(screenDetails?.screens || []).find(candidate => isInside(windowBoxOn(candidate), geometry)) ||
    screenDetails?.currentScreen;
  transaction.phase = 'commit';
  transaction.fullscreen ||= fullscreen;
  const data = {
    swapId: transaction.id,
    initiator: transaction.initiator,
    fullscreen: transaction.fullscreen,
    state: captureState(),
    settings: {fontSize: noteFontSize, layout: cardLayout},
    presenterGeometry: geometry,
    presenterScreen: screen ? screenArea(screen) : null,
  };
  saveState();
  send('swap-commit', data);
  audienceBox = screen ? windowBoxOn(screen) : null;
  setRole('audience');
  reportGeometry();
}

// 观众窗口：接过状态，变成工作台。
async function becomePresenter(message) {
  if (!Number.isFinite(message.state?.index)) {
    return;
  }
  finishedSwapId = message.swapId;
  closeOverview();
  fullscreenOnPlace = false;
  placementPaused = true;
  audienceFullscreen = false;
  audienceId = null;
  audienceBox = null;
  screenChoice = 'auto';
  autoScreenKey = message.presenterScreen ? screenKey(message.presenterScreen) : null;
  audienceGeometry = message.presenterGeometry || null;
  fullscreenNotice = '';
  if (Number.isFinite(message.settings?.fontSize)) {
    noteFontSize = Math.max(14, Math.min(34, message.settings.fontSize));
  }
  if (message.settings) {
    cardLayout = message.settings.layout || null;
  }
  saveSettings();
  applyState(message.state);
  setRole('presenter');
  await grantedScreens();
  if (role !== 'presenter' || finishedSwapId !== message.swapId) {
    placementPaused = false;
    return;
  }
  const screen = Array.from(screenDetails?.screens || []).find(candidate =>
    isInside(windowBoxOn(candidate), message.presenterGeometry),
  );
  if (screen) {
    autoScreenKey = screenKey(screen);
  }
  renderScreenOptions();
  placementPaused = false;
  endSwap();
  setConnected(true);
  placeAudience();
  sendState();
  send('swap-done', {swapId: message.swapId});
  showScreenStatus();
  if (message.fullscreen && message.initiator === windowId) {
    requestAudienceFullscreen();
  }
}

/* ===== 开始与结束演讲 ===== */
function startPresenting() {
  if (role !== 'audience') {
    if (role !== 'presenter') {
      autoScreenKey = null;
      autoTimerPending = timerStart === null && elapsedMs === 0;
      setRole('presenter');
      saveState();
    }
    openAudience();
  }
}

function endPresenting() {
  if (role === 'presenter') {
    endSwap();
    fullscreenRequest?.placement?.(false);
    if (fullscreenRequest?.timer) {
      clearTimeout(fullscreenRequest.timer);
    }
    fullscreenRequest = null;
    fullscreenNotice = '';
    byId('presenter-fullscreen').disabled = false;
    send('end');
    if (openedPeer && peerWindow && !peerWindow.closed) {
      try {
        peerWindow.close();
      } catch {}
    }
    peerWindow = null;
    openedPeer = false;
    setConnected(false);
    setRole('deck');
    if (isPopup) {
      try {
        window.close();
      } catch {}
    }
  }
}

/* ===== 结束放映 ===== */
// 用启动器放映时，在任何一个放映窗口按 Esc 或 Q，都和在终端里按一样：关闭全部放映窗口和本地服务。
//   Esc  逐级退出：先关闭总览、退出全屏或工作台，回到普通窗口后再按才结束
//   Q    直接结束
// 演讲进行中（全屏或双屏）要连按两次，免得误触。
const CONFIRM_MS = 3400;
let quitAsked = {key: '', at: 0};
let steppedBackAt = 0;
// 由 fullscreenchange 更新。退出全屏时，fullscreenElement 比这个事件早一点变空，这段空档里的按键不能
// 当成是在普通窗口按的。
let pageFullscreen = false;

function quitPresentation(key) {
  const now = Date.now();
  // 关闭总览或保存窗口、退出全屏或工作台时，多按的一下 Esc 不算。
  if (key === 'Esc' && now - steppedBackAt < 800) {
    return;
  }
  // 按 F11 的全屏不触发 fullscreenchange，要另外判断。
  const talking = role !== 'deck' || pageFullscreen || matchMedia('(display-mode: fullscreen)').matches;
  if (talking && (quitAsked.key !== key || now - quitAsked.at > CONFIRM_MS)) {
    quitAsked = {key, at: now};
    showToast('再按一次结束放映', {key, messageOnly: true});
    return;
  }
  showToast('正在结束放映…', {messageOnly: true, keepOpen: true});
  // 正在保存时，等它写完。
  themeSave = themeSave.then(async () => {
    const ended = await fetch('/quit', {method: 'POST'}).then(
      response => response.ok,
      () => true, // 服务已经停止
    );
    if (!ended) {
      showToast('请在终端窗口结束放映', {key: 'Q', messageOnly: true});
      return;
    }
    // 启动器会关闭它打开的窗口；手动打开的页面还在，要自己关闭。
    setTimeout(
      () => showToast('放映已结束，可以关闭这个页面', {messageOnly: true, keepOpen: true}),
      3000,
    );
  });
}

/* ===== 幻灯片总览 ===== */
let overviewBuilt = false;
let focusBeforeOverview = null;

function fitOverview() {
  const modal = byId('overview-modal');
  if (modal.open) {
    modal.querySelectorAll('.p-preview').forEach(frame => {
      const previewStage = frame.querySelector('.p-preview-stage');
      const width = frame.clientWidth;
      const height = frame.clientHeight;
      const scale = Math.min(width / CONFIG.width, height / CONFIG.height);
      previewStage.style.transform = `translate(${(width - CONFIG.width * scale) / 2}px,${(height - CONFIG.height * scale) / 2}px) scale(${scale})`;
    });
  }
}

function buildOverview() {
  if (overviewBuilt) {
    return;
  }
  overviewBuilt = true;
  slides.forEach((slide, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'p-overview-item';
    button.dataset.slideIndex = String(index);
    button.setAttribute('aria-label', `第 ${index + 1} 页 · ${slideTitle(index)}`);
    const frame = document.createElement('div');
    frame.className = 'p-preview';
    const previewStage = document.createElement('div');
    previewStage.className = 'p-preview-stage';
    previewStage.setAttribute('aria-hidden', 'true');
    renderPreview(previewStage, index, 'hit-overview-' + index);
    frame.append(previewStage);
    const caption = document.createElement('div');
    caption.className = 'p-overview-caption';
    const number = document.createElement('span');
    number.textContent = String(index + 1).padStart(2, '0');
    const title = document.createElement('strong');
    title.textContent = slideTitle(index);
    caption.append(number, title);
    button.append(frame, caption);
    // 选好页面就关闭总览。焦点不回到打开总览的按钮，否则接着按空格会再打开一次，而不是翻页。
    button.onclick = () => {
      closeOverview();
      document.activeElement.blur();
      goTo(index);
    };
    byId('overview-grid').append(button);
  });
  if ('ResizeObserver' in window) {
    new ResizeObserver(fitOverview).observe(byId('overview-grid'));
  }
}

function closeOverview() {
  const modal = byId('overview-modal');
  if (modal.open) {
    modal.close();
    steppedBackAt = Date.now();
    if (focusBeforeOverview?.isConnected) {
      focusBeforeOverview.focus();
    }
  }
}

function toggleOverview() {
  const modal = byId('overview-modal');
  if (modal.open) {
    closeOverview();
    return;
  }
  buildOverview();
  focusBeforeOverview = document.activeElement;
  const items = [...byId('overview-grid').children];
  items.forEach((item, index) => item.setAttribute('aria-current', String(index === currentIndex)));
  modal.showModal();
  fitOverview();
  items[currentIndex]?.focus();
}

/* ===== 按钮、键盘、滚轮与触屏 ===== */
byId('overview-toggle').onclick = toggleOverview;
byId('presenter-overview').onclick = toggleOverview;
byId('overview-close').onclick = closeOverview;

byId('overview-modal').addEventListener('cancel', event => {
  event.preventDefault();
  closeOverview();
});

// 点击总览以外的空白处关闭。
byId('overview-modal').addEventListener('click', event => {
  if (event.target !== byId('overview-modal')) {
    return;
  }
  const area = event.target.getBoundingClientRect();
  if (
    event.clientX < area.left ||
    event.clientX > area.right ||
    event.clientY < area.top ||
    event.clientY > area.bottom
  ) {
    closeOverview();
  }
});

window.addEventListener('resize', fitOverview);

// 目录、顶栏和底栏。
document.addEventListener('click', event => {
  const link = event.target.closest('[data-target]');
  if (link && !link.closest('.p-preview-stage')) {
    event.preventDefault();
    goTo(Number(link.dataset.target));
  } else if (event.target.closest('#stage .page-number')) {
    toggleOverview();
  }
});

// 界面上的按钮用鼠标点过之后不留下焦点，否则接着按空格会再点一次，而不是翻页。
document.addEventListener('mousedown', event => {
  if (event.target.closest(':is(.page-header,.page-footer,.controls,.p-console,.p-overview) button')) {
    event.preventDefault();
    document.activeElement.blur();
  }
});

byId('prev').onclick = () => turnPage(-1);
byId('next').onclick = () => turnPage(1);
byId('fullscreen').onclick = toggleFullscreen;
byId('print').onclick = () => window.print();
byId('presenter-start').onclick = startPresenting;
byId('presenter-open').onclick = openAudience;
byId('presenter-exit').onclick = endPresenting;
byId('presenter-fullscreen').onclick = toggleFullscreen;
byId('presenter-swap').onclick = swapWindows;
byId('audience-swap').onclick = swapWindows;
byId('presenter-prev').onclick = () => turnPage(-1);
byId('presenter-next').onclick = () => turnPage(1);
byId('preview-next').onclick = () => turnPage(1);
byId('presenter-slide').onchange = event => goTo(Number(event.target.value));
byId('presenter-timer-toggle').onclick = toggleTimer;
byId('presenter-timer-reset').onclick = resetTimer;

byId('presenter-font-down').onclick = () => {
  noteFontSize = Math.max(14, noteFontSize - 2);
  byId('presenter-script').style.setProperty('--p-note-size', noteFontSize + 'px');
  saveSettings();
};

byId('presenter-font-up').onclick = () => {
  noteFontSize = Math.min(34, noteFontSize + 2);
  byId('presenter-script').style.setProperty('--p-note-size', noteFontSize + 'px');
  saveSettings();
};

byId('presenter-layout').onclick = () => {
  cardLayout = null;
  saveSettings();
  applyCardLayout();
};

byId('presenter-detect').onclick = detectScreens;

byId('presenter-screen').onchange = event => {
  screenChoice = event.target.value;
  autoScreenKey = null;
  fullscreenOnPlace = true;
  placeAudience();
  showScreenStatus();
};

document.querySelector('.deck-viewport').addEventListener('dblclick', () => {
  if (role === 'audience') {
    enterFullscreen();
  }
});

document.addEventListener('fullscreenchange', () => {
  pageFullscreen = !!document.fullscreenElement;
  // 网页全屏时按 Esc，由浏览器退出全屏，网页收不到这个按键。
  if (!pageFullscreen) {
    steppedBackAt = Date.now();
  }
  byId('fullscreen').textContent = pageFullscreen ? '退出全屏' : '全屏';
  if (role === 'audience') {
    send('fullscreen', {fullscreen: !!document.fullscreenElement});
  }
  fitStage();
});

document.addEventListener('keydown', event => {
  if (
    (event.key === 's' || event.key === 'S') &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    role !== 'audience'
  ) {
    event.preventDefault();
    if (!event.repeat) {
      saveDeck();
    }
    return;
  }
  if (
    (event.key === 't' || event.key === 'T') &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.target.closest('input,textarea,select,[contenteditable="true"]')
  ) {
    event.preventDefault();
    if (!event.repeat) {
      switchTheme();
    }
    return;
  }
  if (
    servedByLauncher &&
    (event.key === 'q' || event.key === 'Q') &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.target.closest('input,textarea,select,[contenteditable="true"]')
  ) {
    event.preventDefault();
    if (!event.repeat) {
      quitPresentation('Q');
    }
    return;
  }
  // 总览打开时，方向键在缩略图之间移动。
  if (byId('overview-modal').open) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeOverview();
      return;
    }
    const items = [...byId('overview-grid').children];
    const focused = items.indexOf(document.activeElement);
    const columns = getComputedStyle(byId('overview-grid')).gridTemplateColumns.split(' ').length;
    let next = null;
    switch (event.key) {
      case 'ArrowRight':
        next = focused + 1;
        break;
      case 'ArrowLeft':
        next = focused - 1;
        break;
      case 'ArrowDown':
        next = focused + columns;
        break;
      case 'ArrowUp':
        next = focused - columns;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = items.length - 1;
    }
    if (next !== null) {
      event.preventDefault();
      items[clamp(next, 0, items.length - 1)]?.focus();
    }
    return;
  }
  if (
    event.target.closest('input,textarea,select,[contenteditable="true"]') ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey
  ) {
    return;
  }
  // 空格和回车留给获得焦点的按钮和链接。
  if (event.target.closest('button,a,summary') && (event.key === ' ' || event.key === 'Enter')) {
    return;
  }
  let handled = true;
  switch (event.key) {
    // “<”和“>”与逗号、句号是同一个键，按不按 Shift 都可以；中文标点状态下也认。
    case 'ArrowRight':
    case 'ArrowDown':
    case 'PageDown':
    case ' ':
    case '.':
    case '>':
    case '。':
    case '》':
      turnPage(1);
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
    case 'PageUp':
    case ',':
    case '<':
    case '，':
    case '《':
      turnPage(-1);
      break;
    case 'Home':
      goTo(0);
      break;
    case 'End':
      goTo(slides.length - 1);
      break;
    case 'f':
    case 'F':
      toggleFullscreen();
      break;
    case 's':
    case 'S':
      if (role !== 'audience') {
        startPresenting();
      } else {
        handled = false;
      }
      break;
    case 'o':
    case 'O':
      if (role === 'presenter') {
        openAudience();
      } else {
        toggleOverview();
      }
      break;
    case 'g':
    case 'G':
      toggleOverview();
      break;
    case 'r':
    case 'R':
      if (role === 'presenter') {
        resetTimer();
      } else {
        handled = false;
      }
      break;
    case 'Escape':
      // 按住不放会连续收到 Esc，只算第一次。
      if (event.repeat) {
        break;
      }
      if (role === 'presenter') {
        endPresenting();
        steppedBackAt = Date.now();
      } else if (servedByLauncher) {
        quitPresentation('Esc');
      } else {
        handled = false;
      }
      break;
    default:
      handled = false;
  }
  if (handled) {
    event.preventDefault();
  }
});

// 工作台里，鼠标在讲稿上时滚动讲稿，在其余地方翻页。窗口很小、工作台变成一长页时，滚轮用来滚动整页。
function wheelScrolls(element) {
  return (
    !!element.closest('.p-script,select') ||
    (!canArrangeCards() && presenterConsole.scrollHeight > presenterConsole.clientHeight)
  );
}

document.addEventListener(
  'wheel',
  event => {
    if (
      byId('overview-modal').open ||
      (role === 'presenter' && wheelScrolls(event.target)) ||
      event.ctrlKey ||
      event.target.closest('.controls,.notices')
    ) {
      return;
    }
    const now = Date.now();
    if (now < nextWheelAt || Math.abs(event.deltaY) < 12) {
      return;
    }
    // 一次滚动只翻一页。
    nextWheelAt = now + 650;
    turnPage(event.deltaY > 0 ? 1 : -1);
  },
  {passive: true},
);

document.addEventListener(
  'touchstart',
  event => {
    touchStart =
      byId('overview-modal').open ||
      role === 'presenter' ||
      event.target.closest('.controls,.notices')
        ? null
        : event.touches.length === 1
          ? {x: event.touches[0].clientX, y: event.touches[0].clientY}
          : null;
  },
  {passive: true},
);

document.addEventListener(
  'touchend',
  event => {
    if (!touchStart) {
      return;
    }
    const dx = event.changedTouches[0].clientX - touchStart.x;
    const dy = event.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
      turnPage(dx < 0 ? 1 : -1);
    }
  },
  {passive: true},
);

document.addEventListener(
  'touchcancel',
  () => {
    touchStart = null;
  },
  {passive: true},
);

document.addEventListener('pointermove', event => {
  if (event.clientY > innerHeight - 95) {
    showControls();
  }
});

/* ===== 核对样式 ===== */
// 在线页面在重新显示或翻页时核对样式，免得一直用着浏览器缓存里的旧样式。
let checkingStyles = false;
let stylesCheckedAt = 0;
// 带上次响应的校验值去问，内容没变时服务器只回 304，翻页不会反复下载整份 HTML。
let validators = {};

async function refreshStyles() {
  if (document.hidden || checkingStyles || Date.now() - stylesCheckedAt < 1000) {
    return;
  }
  checkingStyles = true;
  stylesCheckedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('hit-style-check', String(stylesCheckedAt));
    const response = await fetch(url.href, {cache: 'no-store', signal: controller.signal, headers: validators});
    const etag = response.headers.get('etag');
    const modified = response.headers.get('last-modified');
    if (etag) {
      validators = {'If-None-Match': etag};
    } else if (modified) {
      validators = {'If-Modified-Since': modified};
    }
    if (!response.ok) {
      return;
    }
    const fresh = new DOMParser().parseFromString(await response.text(), 'text/html');
    const pairs = [...document.querySelectorAll('style[data-hit-style]')].map(style => [
      style,
      fresh.querySelector(`style[data-hit-style="${style.dataset.hitStyle}"]`),
    ]);
    if (pairs.length !== 2 || pairs.some(([, next]) => !next)) {
      return;
    }
    for (const [style, next] of pairs) {
      if (style.textContent !== next.textContent) {
        style.textContent = next.textContent;
      }
    }
  } catch {
  } finally {
    clearTimeout(timeout);
    checkingStyles = false;
  }
}

if (/^https?:$/.test(location.protocol)) {
  for (const event of ['pageshow', 'focus', 'hashchange', 'hit-slidechange']) {
    window.addEventListener(event, refreshStyles);
  }
  document.addEventListener('visibilitychange', refreshStyles);
}

/* ===== 窗口事件与启动 ===== */
window.addEventListener('hashchange', () => goTo(pageFromHash(), false));

window.addEventListener('resize', () => {
  fitStage();
  if (role === 'presenter') {
    applyCardLayout();
  } else if (role === 'audience') {
    reportGeometry();
  }
});

window.addEventListener('afterprint', fitStage);
window.addEventListener('pagehide', () => send('closing'));
setInterval(updateClock, 250);

// 每秒向对方窗口报告一次状态；8 秒收不到对方的消息，视为断开。
setInterval(() => {
  if (role !== 'deck') {
    send('heartbeat', {fullscreen: !!document.fullscreenElement, geometry: windowGeometry()});
    saveState();
    if (connected && ((peerWindow && peerWindow.closed) || Date.now() - lastMessageAt > 8000)) {
      setConnected(false);
      if (role === 'presenter') {
        showNotice('播放窗口已断开，可点击「打开播放窗」继续。');
      }
    }
  }
}, 1000);

// 恢复刷新前的角色、页码和计时。
const savedState = role !== 'deck' ? readStorage(stateKey) : null;
rememberRole(role);
fitStage();
goTo(pageFromHash(), true, false, false);

if (role !== 'deck') {
  if (savedState) {
    applyState(savedState);
  }
  setRole(role);
  send('ready', {geometry: windowGeometry(), fullscreen: !!document.fullscreenElement});
} else {
  document.documentElement.dataset.role = 'deck';
  showControls();
}
