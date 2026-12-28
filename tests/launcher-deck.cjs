// Verifies that one launcher presents any deck dropped on it: the file itself is served, edits
// show on refresh, the style chosen with T is saved into it and nothing else is, a missing file is
// reported without ending the talk, and only HTML is accepted.
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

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
  fs.copyFileSync(path.join(root, 'dist/HIT-HTML-local.cmd'), launcher);
  const template = fs.readFileSync(path.join(root, 'HIT-HTML.html'), 'utf8');
  const page = title => Buffer.from(template.replace('data-cover="tech"', 'data-cover="red"').replace('在此填写汇报题目', title));
  assert.notDeepEqual(page('拖入的汇报'), Buffer.from(template));
  fs.writeFileSync(deck, page('拖入的汇报'));
  const env = {...process.env, HIT_PRESENTATION_POWERSHELL: powershell, HIT_PRESENTATION_PORT: '0', HIT_PRESENTATION_NO_BROWSER: '1', HIT_PRESENTATION_READY_FILE: ready};
  delete env.HIT_PRESENTATION_DECK;
  const command = fs.readFileSync(launcher, 'utf8').split(/\r?\n/).find(line => line.includes(' -Command ')).match(/ -Command "(.*)"$/)[1];
  // Explorer hands a dropped file to the CMD as its first argument; Linux exercises the same PowerShell command.
  const server = windows
    ? run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${launcher}" "${deck}""`], {windowsHide: true, windowsVerbatimArguments: true, env})
    : run(powershell, ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], {env: {...env, HIT_PRESENTATION_SELF: launcher, HIT_PRESENTATION_DECK: deck}});
  try {
    const deadline = Date.now() + 20000;
    while (!fs.existsSync(ready) && Date.now() < deadline && server.code === null) await pause(50);
    assert.ok(fs.existsSync(ready), 'Launcher did not become ready: ' + server.logs);
    const {url} = JSON.parse(fs.readFileSync(ready, 'utf8').replace(/^\uFEFF/, ''));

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
    if (!windows) assert.match(server.logs, /风格没能保存到文件/);
    fs.writeFileSync(deck, page('修改后的汇报'));
    assert.deepEqual(fs.readdirSync(folder).sort(), ['HIT-HTML-local.cmd', 'ready.json', path.basename(deck)].sort(), 'no temporary copy may stay behind');

    fs.renameSync(deck, deck + '.moved');
    const missing = await get(url);
    assert.equal(missing.status, 500);
    assert.match(missing.body.toString('utf8'), /拖入的 HTML/);
    fs.renameSync(deck + '.moved', deck);
    assert.equal((await get(url)).status, 200);

    for (const name of [path.basename(deck), 'HIT-HTML-local.cmd', 'ready.json']) {
      assert.equal((await get(new URL('/' + encodeURIComponent(name), url))).status, 404, `${name} must not be reachable`);
    }

    server.child.stdin.write('q');
    const code = await Promise.race([server.closed, pause(8000).then(() => 'timeout')]);
    assert.equal(code, 0, server.logs);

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
    console.log('PASS dropped deck: exact file, edits on refresh, style saved into the file, missing file reported, only HTML accepted');
  } finally {
    if (server.code === null) {
      if (windows) await run('taskkill.exe', ['/pid', String(server.child.pid), '/T', '/F'], {windowsHide: true}).closed;
      else server.child.kill();
      await server.closed;
    }
    fs.rmSync(folder, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
