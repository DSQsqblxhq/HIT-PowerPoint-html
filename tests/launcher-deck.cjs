// Verifies that one launcher presents any deck dropped on it: the file itself is served, edits
// show on refresh, the style chosen with T is saved into it and nothing else is, saving as makes a
// CMD that presents the deck without the HTML, only the presentation itself can end the launcher, a
// missing file is reported without ending the talk, and only HTML is accepted.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const windows = process.platform === 'win32';
const powershell = process.env.HIT_POWERSHELL_EXECUTABLE || (windows ? 'powershell.exe' : 'pwsh');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const get = (url, options = {}) => new Promise((resolve, reject) => {
  const request = http.request(url, options, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => resolve({status: response.statusCode, body: Buffer.concat(chunks)}));
  });
  request.setTimeout(6000, () => request.destroy(new Error('HTTP timeout')));
  request.on('error', reject);
  request.end();
});
// The deck inside a CMD, put together the way the launcher does it. Latin-1 keeps every byte.
const deckIn = bytes => {
  const [, text] = bytes.toString('latin1').split(/\r?\n<!-- === HIT HTML START === -->\r?\n/);
  const [, page, packed] = /^([\s\S]*)\r?\n<!--HIT-GZIP:([A-Za-z0-9+/=]+)-->\s*$/.exec(text);
  const parts = zlib.gunzipSync(Buffer.from(packed, 'base64')).toString('latin1').split('\0');
  return {page: Buffer.from(page, 'latin1').toString('utf8'), whole: Buffer.from(page.replace(/<!--HIT-(\d+)-->/g, (_, number) => parts[number - 1]), 'latin1')};
};
const run = (command, args, options) => {
  const child = spawn(command, args, options);
  const state = {child, logs: '', code: null};
  child.stdout.on('data', data => {state.logs += data;});
  child.stderr.on('data', data => {state.logs += data;});
  state.closed = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => {state.code = code ?? -1; resolve(state.code);});
  });
  return state;
};

(async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'HIT drop 中文 & ! (test) '));
  const launcher = path.join(folder, 'HIT-HTML-local.cmd');
  const deck = path.join(folder, '我的汇报 & (终稿)!.html');
  const ready = path.join(folder, 'ready.json');
  const saveFolder = path.join(folder, 'USB 盘');
  fs.mkdirSync(saveFolder);
  fs.copyFileSync(path.join(root, 'dist/HIT-HTML-local.cmd'), launcher);
  const template = fs.readFileSync(path.join(root, 'HIT-HTML.html'), 'utf8');
  const page = title => Buffer.from(template.replace('data-cover="tech"', 'data-cover="red"').replace('在此填写汇报题目', title));
  assert.notDeepEqual(page('拖入的汇报'), Buffer.from(template));
  fs.writeFileSync(deck, page('拖入的汇报'));
  const env = {...process.env, HIT_PRESENTATION_POWERSHELL: powershell, HIT_PRESENTATION_PORT: '0', HIT_PRESENTATION_NO_BROWSER: '1', HIT_PRESENTATION_READY_FILE: ready, HIT_PRESENTATION_SAVE_FOLDER: saveFolder};
  delete env.HIT_PRESENTATION_DECK;
  const command = fs.readFileSync(launcher, 'utf8').split(/\r?\n/).find(line => line.includes(' -Command ')).match(/ -Command "(.*)"$/)[1];
  // Explorer hands a dropped file to the CMD as its first argument; Linux exercises the same PowerShell command.
  const start = async (cmd, dropped, readyFile) => {
    const settings = {...env, HIT_PRESENTATION_READY_FILE: readyFile};
    const launched = windows
      ? run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${cmd}"${dropped ? ` "${dropped}"` : ''}"`], {windowsHide: true, windowsVerbatimArguments: true, env: settings})
      : run(powershell, ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {env: {...settings, HIT_PRESENTATION_SELF: cmd, ...(dropped && {HIT_PRESENTATION_DECK: dropped})}});
    servers.push(launched);
    const deadline = Date.now() + 20000;
    while (!fs.existsSync(readyFile) && Date.now() < deadline && launched.code === null) await pause(50);
    assert.ok(fs.existsSync(readyFile), 'Launcher did not become ready: ' + launched.logs);
    launched.url = JSON.parse(fs.readFileSync(readyFile, 'utf8').replace(/^\uFEFF/, '')).url;
    return launched;
  };
  const quit = async launched => {
    launched.child.stdin.write('q');
    const code = await Promise.race([launched.closed, pause(8000).then(() => 'timeout')]);
    assert.equal(code, 0, launched.logs);
  };
  const servers = [];
  try {
    const server = await start(launcher, deck, ready);
    const {url} = server;

    assert.deepEqual(await get(url), {status: 200, body: page('拖入的汇报')});
    fs.writeFileSync(deck, page('修改后的汇报'));
    assert.deepEqual(await get(url), {status: 200, body: page('修改后的汇报')});

    // --- the style chosen with T is saved into the dropped file --------------------------
    const origin = new URL(url).origin;
    const save = (style, headers = {Origin: origin}) => get(new URL(`/theme/${style}`, url), {method: 'POST', headers}).then(({status}) => status);
    // A byte order mark, Windows line endings and a byte that is not UTF-8 must all survive.
    const styled = style => Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]),
      Buffer.from(template.replace('data-cover="tech"', `data-cover="${style}"`).replace(/\r?\n/g, '\r\n')), Buffer.from([0xFF])]);
    fs.writeFileSync(deck, styled('tech'));
    for (const style of ['light', 'red', 'red', 'tech', 'light']) {
      assert.equal(await save(style), 204, `saving ${style} must succeed: ${server.logs}`);
      assert.deepEqual(fs.readFileSync(deck), styled(style), `only the data-cover value may change to ${style}`);
      assert.deepEqual(await get(url), {status: 200, body: styled(style)});
    }
    for (const headers of [{}, {Origin: 'https://example.com'}, {Origin: 'null'}, {Origin: origin.replace('http:', 'https:')}]) {
      assert.equal(await save('red', headers), 405, `only the presented page may save a style, not ${JSON.stringify(headers)}`);
    }
    for (const style of ['', 'RED', '-red', 'red%22', 'red/x', 'a'.repeat(33)]) {
      assert.equal(await save(style), 405, `"${style}" is not a style`);
    }
    assert.equal((await get(url, {method: 'POST', headers: {Origin: origin}})).status, 405);
    assert.deepEqual(fs.readFileSync(deck), styled('light'), 'refused requests must leave the file alone');
    if (windows) {
      fs.chmodSync(deck, 0o444);
      assert.equal(await save('red'), 500, 'a read-only file must be reported');
      assert.deepEqual(await get(url), {status: 200, body: styled('light')});
      fs.chmodSync(deck, 0o666);
      // A reader that does not share deletion, as some editors do, only rules out swapping the file.
      const holder = run(powershell, ['-NoLogo', '-NoProfile', '-Command', '$f=[IO.File]::Open($env:HELD_FILE,"Open","Read","ReadWrite");"held";[void][Console]::ReadLine();$f.Dispose()'], {env: {...env, HELD_FILE: deck}});
      while (!holder.logs.includes('held') && holder.code === null) await pause(50);
      assert.equal(await save('red'), 204, server.logs);
      assert.deepEqual(fs.readFileSync(deck), styled('red'), 'an open file must still be saved completely');
      holder.child.stdin.write('\n');
      await holder.closed;
    }
    // An older deck without data-cover cannot keep a style; the talk goes on.
    const old = Buffer.from('<!doctype html><html lang="zh-CN"><title>旧版</title>');
    fs.writeFileSync(deck, old);
    assert.equal(await save('red'), 500);
    assert.deepEqual(await get(url), {status: 200, body: old});
    // Windows PowerShell writes to a pipe in the system code page, which garbles Chinese text here.
    if (!windows) assert.match(server.logs, /没能保存到文件/);

    // --- saving as makes a CMD that needs no HTML beside it -------------------------------
    const names = encodeURIComponent('浅色版,科技版,浅色版,红色版');
    const saveAs = (style, headers = {Origin: origin}) => get(new URL(`/save-as/${style}?${names}`, url), {method: 'POST', headers});
    assert.equal((await saveAs('light')).status, 500, 'a deck without data-cover cannot be saved in a style');
    assert.equal((await saveAs('light', {Origin: 'https://example.com'})).status, 405, 'other sites may not save files');
    assert.deepEqual(fs.readdirSync(saveFolder), []);
    fs.writeFileSync(deck, styled('red'));
    const launcherPart = bytes => bytes.subarray(0, bytes.indexOf('<!-- === HIT HTML START === -->'));
    const saved = await saveAs('light');
    const newName = '我的汇报 & (终稿)!-浅色版.cmd';
    assert.deepEqual([saved.status, saved.body.toString('utf8')], [200, newName], server.logs);
    const newFile = path.join(saveFolder, newName);
    const bytes = fs.readFileSync(newFile);
    assert.deepEqual(launcherPart(bytes), launcherPart(fs.readFileSync(launcher)), 'the new CMD needs the same launcher');
    const {page: text, whole} = deckIn(bytes);
    assert.ok(whole.equals(styled('light')), 'the new CMD must hold the dropped deck, byte for byte');
    // It is packed like the CMD of a release, and what people edit stays readable.
    assert.ok(bytes.length < fs.statSync(launcher).size * 1.05, `the new CMD is too large: ${bytes.length} bytes`);
    for (const editable of ['在此填写汇报题目', 'const CONFIG={', 'const NOTES=[', '【开场】各位老师好']) assert.ok(text.includes(editable), `${editable} must stay readable`);
    assert.deepEqual(fs.readFileSync(deck), styled('red'), 'saving as must not touch the HTML');
    // Saving over an existing file replaces all of it.
    fs.writeFileSync(newFile, 'x'.repeat(bytes.length * 2));
    assert.equal((await saveAs('light')).status, 200);
    assert.deepEqual(fs.readFileSync(newFile), bytes);
    // A valid deck this time: a stray byte cannot pass through a CMD, which is read as UTF-8.
    fs.writeFileSync(deck, page('带走的汇报'));
    assert.equal((await saveAs('light')).status, 200);
    assert.deepEqual(fs.readdirSync(saveFolder), [newName], 'no temporary copy may stay behind');

    // The new file alone presents the deck, and saving it again does not pile up style names.
    const alone = await start(newFile, '', path.join(folder, 'alone.json'));
    const expected = Buffer.from(page('带走的汇报').toString('utf8').replace('data-cover="red"', 'data-cover="light"'));
    assert.deepEqual(await get(alone.url), {status: 200, body: expected});
    const again = await get(new URL(`/save-as/red?${encodeURIComponent('红色版,科技版,浅色版,红色版')}`, alone.url), {method: 'POST', headers: {Origin: new URL(alone.url).origin}});
    assert.equal(again.body.toString('utf8'), '我的汇报 & (终稿)!-红色版.cmd', alone.logs);

    // --- Q or Esc in a presentation window ends the launcher, a request from elsewhere does not ---
    const end = (method, headers) => get(new URL('/quit', alone.url), {method, headers}).then(({status}) => status);
    assert.equal(await end('GET', {Origin: new URL(alone.url).origin}), 404);
    for (const headers of [{}, {Origin: 'https://example.com'}, {Origin: 'null'}]) assert.equal(await end('POST', headers), 405);
    assert.equal((await get(alone.url)).status, 200, 'refused requests must not end the presentation');
    assert.equal(await end('POST', {Origin: new URL(alone.url).origin}), 204);
    assert.equal(await Promise.race([alone.closed, pause(8000).then(() => 'timeout')]), 0, alone.logs);

    fs.writeFileSync(deck, page('修改后的汇报'));
    assert.deepEqual(fs.readdirSync(folder).sort(), ['HIT-HTML-local.cmd', 'USB 盘', 'ready.json', path.basename(deck)].sort(), 'no temporary copy may stay behind');

    fs.renameSync(deck, deck + '.moved');
    const missing = await get(url);
    assert.equal(missing.status, 500);
    assert.match(missing.body.toString('utf8'), /拖入的 HTML/);
    fs.renameSync(deck + '.moved', deck);
    assert.equal((await get(url)).status, 200);

    for (const name of [path.basename(deck), 'HIT-HTML-local.cmd', 'ready.json']) {
      assert.equal((await get(new URL('/' + encodeURIComponent(name), url))).status, 404, `${name} must not be reachable`);
    }

    await quit(server);

    const notes = path.join(folder, 'notes.txt');
    const refused = path.join(folder, 'refused.json');
    fs.writeFileSync(notes, 'not a deck');
    for (const target of [notes, path.join(folder, 'missing.html')]) {
      const attempt = run(powershell, ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'tools/local/Start-Presentation.ps1'),
        '-SelfPath', launcher, '-DeckPath', target, '-NoBrowser', '-Port', '0', '-ReadyFile', refused], {env});
      const result = await Promise.race([attempt.closed, pause(20000).then(() => 'timeout')]);
      if (result === 'timeout') attempt.child.kill();
      assert.equal(result, 1, `${path.basename(target)} must be refused: ${attempt.logs}`);
      assert.equal(fs.existsSync(refused), false);
    }
    console.log('PASS dropped deck: exact file, edits on refresh, style saved into the file, saved as a CMD that works alone and is ended by the page, missing file reported, only HTML accepted');
  } finally {
    for (const server of servers.filter(({code}) => code === null)) {
      if (windows) await run('taskkill.exe', ['/pid', String(server.child.pid), '/T', '/F'], {windowsHide: true}).closed;
      else server.child.kill();
      await Promise.race([server.closed, pause(5000)]);
    }
    fs.rmSync(folder, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
