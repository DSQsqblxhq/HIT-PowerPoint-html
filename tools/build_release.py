"""Write the two downloadable files to dist/: the deck and its Windows launcher.

One HTML carries every style. T switches between them and the choice is saved in the file itself,
as the data-cover value of its <html> tag, so no style needs a download of its own.
"""
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
# File names stay ASCII: GitHub rewrites other characters in the names of release files.
DECK = 'HIT-HTML.html'
LAUNCHER = 'HIT-HTML-local.cmd'


def main():
    DIST.mkdir(exist_ok=True)
    # Everything in dist/ gets published: drop what an earlier build left behind.
    for old in DIST.glob('HIT-HTML*'):
        old.unlink()
    shutil.copyfile(ROOT / DECK, DIST / DECK)
    subprocess.run([sys.executable, str(ROOT / 'tools' / 'package_local.py')],
                   check=True, stdout=subprocess.DEVNULL)
    for name in (DECK, LAUNCHER):
        print('dist/%s (%d bytes)' % (name, (DIST / name).stat().st_size))


if __name__ == '__main__':
    main()
