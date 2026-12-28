// Take named top-level functions out of src/deck-workbench.js, so a test can run them on their own.
// The copy inside HIT-HTML.html has shortened names; `npm run check:html` proves that it was built
// from this file.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/deck-workbench.js'), 'utf8');

module.exports = (...names) => names.map(name => {
  const match = new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?^}`, 'm').exec(source);
  assert.ok(match, `src/deck-workbench.js has no function ${name}`);
  return match[0];
}).join('\n');
