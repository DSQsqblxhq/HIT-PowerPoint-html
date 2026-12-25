"""Write every downloadable file to dist/: one HTML per style and one launcher for all of them.

HIT-HTML.html is the only deck kept in git. The styles share its markup, CSS and script and
differ in the data-cover value of the <html> tag, so each download is that file with one word
changed. To publish another style, add it here, to the README and to the theme list in the
first script of HIT-HTML.html.
"""
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
# File names stay ASCII: GitHub rewrites other characters in the names of release files.
STYLES = {'tech': 'HIT-HTML.html', 'light': 'HIT-HTML-light.html', 'party': 'HIT-HTML-party.html'}
LAUNCHER = 'HIT-HTML-local.cmd'


def with_style(html, style):
    page, count = re.subn(r'(<html\b[^>]*\bdata-cover=")[a-z-]+(")',
                          lambda m: m.group(1) + style + m.group(2), html, count=1)
    if not count:
        raise SystemExit('HIT-HTML.html must declare its style as <html data-cover="...">')
    return page


def main():
    html = (ROOT / 'HIT-HTML.html').read_bytes().decode('utf-8')
    DIST.mkdir(exist_ok=True)
    for style, name in STYLES.items():
        (DIST / name).write_bytes(with_style(html, style).encode('utf-8'))
    subprocess.run([sys.executable, str(ROOT / 'tools' / 'package_local.py')],
                   check=True, stdout=subprocess.DEVNULL)
    for name in [*STYLES.values(), LAUNCHER]:
        print('dist/%s (%d bytes)' % (name, (DIST / name).stat().st_size))


if __name__ == '__main__':
    main()
