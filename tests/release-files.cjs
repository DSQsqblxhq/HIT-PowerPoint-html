// Every download is built from the one committed deck, and the README offers exactly those files.
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const build = spawnSync(process.execPath, ['tools/python.cjs', 'tools/build_release.py'], {cwd: root, encoding: 'utf8'});
assert.equal(build.status, 0, build.stderr || build.stdout);
const files = [...build.stdout.matchAll(/^dist\/(\S+) \(\d+ bytes\)\r?$/gm)].map(([, name]) => name);
const deck = read('HIT-HTML.html');

// --- styles: one word apart, and each one also reachable as ?theme=... -----------------
const attribute = /(<html\b[^>]*\bdata-cover=")([a-z-]+)(")/;
const neutral = (html) => html.replace(attribute, '$1$3');
const themes = /const theme=[^;]*;if\(\[([^\]]*)\]\.includes\(theme\)\)/.exec(deck);
assert.ok(themes, 'the first script of HIT-HTML.html must list the styles accepted as ?theme=...');
const styles = [];
for (const name of files.filter((file) => file.endsWith('.html'))) {
  const page = read('dist', name);
  assert.equal(neutral(page), neutral(deck), `${name} must be HIT-HTML.html with another data-cover value`);
  const style = attribute.exec(page)[2];
  assert.ok(themes[1].split(',').includes(`'${style}'`), `?theme=${style} must be accepted by HIT-HTML.html`);
  styles.push(style);
}
assert.equal(new Set(styles).size, styles.length, 'each style is published once');
assert.equal(read('dist', 'HIT-HTML.html'), deck, 'dist/HIT-HTML.html must be the committed deck');

// --- README links ---------------------------------------------------------------------
const linked = new Set([...read('README.md').matchAll(/releases\/latest\/download\/([\w.-]+)/g)].map(([, name]) => name));
assert.deepEqual([...linked].sort(), [...files].sort(), 'README download links must match the files built for a release');

console.log(`release files OK: ${files.join(', ')} (styles: ${styles.join(', ')})`);
