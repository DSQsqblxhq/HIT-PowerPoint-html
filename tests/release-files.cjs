// A release has two files, the committed deck and its Windows launcher. The README offers exactly
// those and links to every style that the deck contains. No picture is missing or left over.
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const dist = path.join(root, 'dist');

// A file left by an earlier build must not reach the next release.
fs.mkdirSync(dist, {recursive: true});
fs.writeFileSync(path.join(dist, 'HIT-HTML-old.html'), '');
const build = spawnSync(process.execPath, ['tools/python.cjs', 'tools/build_release.py'], {cwd: root, encoding: 'utf8'});
assert.equal(build.status, 0, build.stderr || build.stdout);
const files = [...build.stdout.matchAll(/^dist\/(\S+) \(\d+ bytes\)\r?$/gm)].map(([, name]) => name);
assert.deepEqual(files, ['HIT-HTML.html', 'HIT-HTML-local.cmd'], 'a release is one HTML and one CMD');
assert.deepEqual(fs.readdirSync(dist).filter((name) => name.startsWith('HIT-HTML')).sort(), [...files].sort(), 'dist/ must hold only the files of this release');
const deck = read('HIT-HTML.html');
assert.equal(read('dist', 'HIT-HTML.html'), deck, 'dist/HIT-HTML.html must be the committed deck');

// Growth is easy to miss: docs/DEVELOPMENT.md explains what keeps the files small. Raise a limit
// only for something worth its size.
for (const [name, limit] of [['HIT-HTML.html', 170], ['HIT-HTML-local.cmd', 112]]) {
  const size = fs.statSync(path.join(dist, name)).size / 1024;
  assert.ok(size < limit, `${name} has grown to ${size.toFixed(1)} KB, the limit is ${limit} KB`);
}

// --- styles -----------------------------------------------------------------------------
const themes = /const THEMES=\{([^}]*)\}/.exec(deck);
assert.ok(themes, 'the first script of HIT-HTML.html must list the styles in THEMES');
const styles = themes[1].split(',').map((entry) => entry.split(':')[0]);
const own = /<html\b[^>]*\bdata-cover="([a-z-]+)"/.exec(deck);
assert.ok(own && styles.includes(own[1]), 'HIT-HTML.html must declare one of these styles as <html data-cover="...">');
// The launcher accepts only such names when it saves a style.
const accepted = /\^\/\(theme\|save-as\)\/\((.+?)\)\$/.exec(read('tools', 'local', 'Start-Presentation.ps1'));
assert.ok(accepted, 'the launcher must check the name of a style before saving it');
for (const style of styles) assert.match(style, new RegExp(`^${accepted[1]}$`), `the launcher cannot save the style ${style}`);

// --- README links -----------------------------------------------------------------------
const readme = read('README.md');
const linked = new Set([...readme.matchAll(/releases\/latest\/download\/([\w.-]+)/g)].map(([, name]) => name));
assert.deepEqual([...linked].sort(), [...files].sort(), 'README download links must match the files built for a release');
for (const style of styles.filter((name) => name !== own[1])) {
  assert.ok(readme.includes(`HIT-HTML.html?theme=${style})`), `the README must link to a preview of ${style}`);
}

// --- pictures ---------------------------------------------------------------------------
const documents = ['README.md', ...fs.readdirSync(path.join(root, 'docs')).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
const shown = new Set(documents.flatMap((name) => [...read(name).matchAll(/[("](?:docs\/)?screenshots\/([\w.-]+)[)"]/g)].map(([, picture]) => picture)));
assert.deepEqual([...shown].sort(), fs.readdirSync(path.join(root, 'docs', 'screenshots')).sort(),
  'docs/screenshots must hold exactly the pictures that the README and docs/ show');

console.log(`release files OK: ${files.join(', ')} (styles: ${styles.join(', ')})`);
