"""Regenerate the minified styles and script embedded in HIT-HTML.html.

HIT-HTML.html stays the single deliverable and the source of truth for content
(slides, CONFIG, NOTES). How that content looks and behaves lives under src/, where names
stay readable and comments are welcome; neither reaches the HTML:

    src/deck.css            -> <style data-hit-style="theme">
    src/deck-presenter.css  -> <style data-hit-style="presenter">
    src/deck-workbench.js   -> the tail of the deck <script>, minified by terser

`python tools/build_html.py` rewrites those three blocks in place. It needs `npm ci`.
`python tools/build_html.py --check` verifies the committed HTML is in sync and
is what CI runs, so hand-editing a minified block is caught instead of shipped.
"""
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
HTML_PATH = ROOT / 'HIT-HTML.html'

# The two regions package_local.py must keep byte-stable so the CMD stays editable.
EDITABLE = (
    r'(/\* === 可编辑章节配置：[\s\S]*?\*/\r?\nconst CONFIG=.*?;\r?\n'
    r'|/\* === 可编辑逐页讲稿：[\s\S]*?\*/\r?\nconst NOTES=\[[\s\S]*?\r?\n\];)'
)

STYLE_SOURCES = (
    ('theme', 'src/deck.css'),
    ('presenter', 'src/deck-presenter.css'),
)
ENGINE_SOURCE = 'src/deck-workbench.js'

WS = ' \t\n\r\f\v\u00a0'


def _strip_edges(src):
    start, end = 0, len(src)
    while start < end and src[start] in WS:
        start += 1
    while end > start and src[end - 1] in WS:
        end -= 1
    return src[start:end]


def minify_js(name):
    """Minify a script with terser, the one step that needs Node."""
    result = subprocess.run(['node', str(ROOT / 'tools' / 'minify_js.cjs'), str(ROOT / name)],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if result.returncode:
        raise SystemExit(result.stderr.decode('utf-8', 'replace').strip())
    return result.stdout.decode('utf-8')


CSS_TOKEN_RE = re.compile(
    r'(?P<ws>\s+)'
    r'|(?P<comment>/\*.*?\*/)'
    r'|(?P<str>"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\')'
    r'|(?P<url>url\((?:[^()\\]|\\.|\([^()]*\))*\))'
    r'|(?P<other>.)',
    re.S,
)
# Whitespace next to these characters is never significant. A space before a colon is: `a :hover`
# means something inside a link, `a:hover` the link itself.
CSS_DROP_BEFORE = set('{};,)>~!')
CSS_DROP_AFTER = set('{};,:(>~!')


def minify_css(src):
    out = []
    pending_ws = False
    prev = None
    for m in CSS_TOKEN_RE.finditer(_strip_edges(src)):
        kind, text = m.lastgroup, m.group(0)
        if kind == 'comment':
            continue
        if kind == 'ws':
            pending_ws = True
            continue
        if pending_ws:
            if prev is not None and prev[-1] not in CSS_DROP_AFTER and text[0] not in CSS_DROP_BEFORE:
                out.append(' ')
            pending_ws = False
        out.append(text)
        prev = text
    return ''.join(out)


_STYLE_RE = re.compile(r'<style\b[^>]*\bdata-hit-style="([a-z-]+)"[^>]*>([\s\S]*?)</style>')
_SCRIPT_RE = re.compile(r'(<script\b[^>]*>)([\s\S]*?)(</script>)')


def _read(path):
    # newline='' keeps CRLF intact; the file is byte-compared, not reformatted.
    with open(path, 'r', encoding='utf-8', newline='') as handle:
        return handle.read()


def _source(name):
    return _read(ROOT / name)


def build(html):
    """Return html with every engine block replaced by the minified src/ version."""
    # Follow the checked-out file's line endings: CRLF on Windows, LF elsewhere.
    newline = '\r\n' if '\r\n' in html else '\n'
    for name, source in STYLE_SOURCES:
        css = minify_css(_source(source))
        pattern = re.compile(
            r'(<style\b[^>]*\bdata-hit-style="%s"[^>]*>)([\s\S]*?)(</style>)' % re.escape(name)
        )
        if len(pattern.findall(html)) != 1:
            raise SystemExit('expected exactly one <style data-hit-style="%s"> block' % name)
        html = pattern.sub(lambda m: m.group(1) + css + m.group(3), html)

    found = []

    def rewrite_script(match):
        body = match.group(2)
        if 'const CONFIG=' not in body or 'const NOTES=' not in body:
            return match.group(0)
        parts = re.split(EDITABLE, body)
        if len(parts) != 5:
            raise SystemExit('CONFIG/NOTES regions in the deck script changed shape (expected 5 parts)')
        engine = minify_js(ENGINE_SOURCE).replace('\n', newline)
        found.append(True)
        return (match.group(1) + ''.join(parts[:4])
                + newline + engine + newline + match.group(3))

    html = _SCRIPT_RE.sub(rewrite_script, html)
    if not found:
        raise SystemExit('could not find the deck script (const CONFIG=/const NOTES=)')
    return html


def main(argv):
    check = '--check' in argv
    current = _read(HTML_PATH)
    updated = build(current)
    if check:
        if updated == current:
            print('HIT-HTML.html is in sync with src/')
            return 0
        at = next((i for i, (a, b) in enumerate(zip(current, updated)) if a != b), min(len(current), len(updated)))
        print('HIT-HTML.html is OUT OF SYNC with src/ (first difference at char %d)' % at)
        print('run `python tools/build_html.py` and commit the result')
        return 1
    if updated != current:
        HTML_PATH.write_bytes(updated.encode('utf-8'))
        print('rewrote HIT-HTML.html (%d -> %d bytes)' % (len(current.encode('utf-8')), len(updated.encode('utf-8'))))
    else:
        print('HIT-HTML.html already up to date')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
