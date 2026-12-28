// Print a minified copy of a script: comments and whitespace go, names become short, the logic
// stays exactly as written. Called by tools/build_html.py; needs `npm ci`.
const fs = require('node:fs');

let minify;
try {
  ({minify} = require('terser'));
} catch {
  console.error('terser is not installed. Run `npm ci` first.');
  process.exit(1);
}

const source = fs.readFileSync(process.argv[2], 'utf8').replaceAll('\r\n', '\n');
// Nothing else on the page uses the script's own names, so the top-level ones are shortened too.
minify(source, {ecma: 2022, compress: false, mangle: {toplevel: true}, format: {comments: false}}).then(
  ({code}) => process.stdout.write(code),
  error => {
    console.error(`${process.argv[2]}:${error.line}:${error.col}: ${error.message}`);
    process.exitCode = 1;
  },
);
