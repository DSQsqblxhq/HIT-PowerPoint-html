// Verifies that one launcher presents any deck dropped on it: the file itself is served, edits
// show on refresh, a missing file is reported without ending the talk, and only HTML is accepted.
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
const get = url => new Promise((resolve, reject) => {
  const request = http.get(url, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => resolve({status: response.statusCode, body: Buffer.concat(chunks)}));
  });
  request.setTimeout(6000, () => request.destroy(new Error('HTTP timeout')));
  request.on('error', reject);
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
  const page = title => Buffer.from(template.replace('data-cover="tech"', 'data-cover="party"').replace('在此填写汇报题目', title));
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
    console.log('PASS dropped deck: exact file, edits on refresh, missing file reported, only HTML accepted');
  } finally {
    if (server.code === null) {
      if (windows) await run('taskkill.exe', ['/pid', String(server.child.pid), '/T', '/F'], {windowsHide: true}).closed;
      else server.child.kill();
      await server.closed;
    }
    fs.rmSync(folder, {recursive: true, force: true});
  }
})().catch(error => {console.error(error); process.exitCode = 1;});
