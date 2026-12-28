"""Draw the README's first picture: one main building, cut into the three styles.

    python tools/build_hero.py  -> docs/screenshots/hero.svg and hero-phone.svg

Run it after changing the artwork in HIT-HTML.html, the colors of a style in src/deck.css or the
words below; publishing a release does not. The words are drawn as outlines, so they look the same
on every computer. That needs `pip install fonttools` and the Noto Sans CJK fonts (`fonts-noto-cjk`
on Debian and Ubuntu).
"""
from copy import deepcopy
from functools import lru_cache
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET

try:
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTCollection
except ImportError:
    sys.exit('fonttools is not installed. Run `pip install fonttools` first.')

ROOT = Path(__file__).resolve().parents[1]
FONTS = Path('/usr/share/fonts/opentype/noto')

# In every style the building stands on the same spot of the 1920x1080 cover, so the parts line up.
BUILDING, HORIZON = 1500, 906

# `building` and `horizon` place that spot in the picture. `cuts` are where the slanted cuts cross
# the horizon. Words: x, baseline, font size, font, color, text.
PICTURES = {
    'hero': {
        'size': (1280, 640), 'scale': 0.92, 'building': 900, 'horizon': 530, 'cuts': (760, 1036), 'slope': 0.2126,
        'words': [
            (60.6, 152, 84, 'Bold', '#fff', '哈工大'),
            (60.6, 258, 84, 'Bold', '#fff', '学术汇报模板'),
            (64, 318, 30, 'Regular', '#cfe2ff', '一个 HTML 文件，浏览器打开就能放映'),
        ],
    },
    'hero-phone': {
        'size': (640, 640), 'scale': 0.66, 'building': 458, 'horizon': 556, 'cuts': (350, 546), 'slope': 0.16,
        'words': [
            (32.8, 112, 80, 'Bold', '#fff', '哈工大'),
            (32.8, 210, 80, 'Bold', '#fff', '学术汇报'),
            (32.8, 308, 80, 'Bold', '#fff', '模板'),
            (36, 358, 29, 'Regular', '#cfe2ff', '浏览器打开就能放映'),
        ],
    },
}

html = (ROOT / 'HIT-HTML.html').read_text(encoding='utf-8')
css = (ROOT / 'src' / 'deck.css').read_text(encoding='utf-8')
artwork = ET.fromstring(re.search(r'<svg id="hit-artwork".*?</svg>', html, re.S).group())
parts = {element.get('id'): element for element in artwork.iter() if element.get('id')}
colored = dict(re.findall(r'^\.(cv-\w+) \{(.*?)\}', css, re.M | re.S))


def palette(selector):
    """Return the --cv-* colors of one style."""
    for block in re.findall(re.escape(selector) + r' \{(.*?)\}', css, re.S):
        colors = dict(re.findall(r'(--cv-[\w-]+):(#\w+)', block))
        if colors:
            return colors
    sys.exit('src/deck.css has no --cv- colors for %s' % selector)


def artwork_of(name, style, colors=None):
    """Return the artwork `name` and all it refers to, in the colors of a style and with its own ids."""
    needed, markup = [name], ''
    for part in needed:
        copy = deepcopy(parts[part])
        for element in copy.iter():
            rule = colored.get(element.attrib.pop('class', ''), '')
            for attribute, variable in re.findall(r'([\w-]+):var\((--cv-[\w-]+)\)', rule):
                element.set(attribute, colors[variable])
        text = ET.tostring(copy, encoding='unicode')
        needed += [other for other in dict.fromkeys(re.findall(r'#([\w-]+)', text)) if other in parts and other not in needed]
        markup += re.sub(r'(id="|#)(?=art-)', r'\g<1>%s-' % style, text)
    return markup


@lru_cache
def font(weight):
    for face in TTCollection(FONTS / ('NotoSansCJK-%s.ttc' % weight)).fonts:
        if 'Noto Sans CJK SC' in (face['name'].getDebugName(1), face['name'].getDebugName(16)):
            return face
    sys.exit('NotoSansCJK-%s.ttc has no Simplified Chinese face' % weight)


def outline(x, baseline, size, weight, color, text):
    """Return `text` as one path."""
    face = font(weight)
    glyphs, characters, scale = face.getGlyphSet(), face.getBestCmap(), size / face['head'].unitsPerEm
    path = ''
    for character in text:
        glyph = characters[ord(character)]
        pen = SVGPathPen(glyphs, ntos=lambda number: ('%.1f' % number).rstrip('0').rstrip('.'))
        glyphs[glyph].draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
        path += pen.getCommands()
        x += face['hmtx'][glyph][0] * scale
    return '<path fill="%s" d="%s"/>' % (color, path)


def draw(size, scale, building, horizon, cuts, slope, words):
    width, height = size
    place = 'transform="translate(%.2f %.2f) scale(%s)"' % (building - BUILDING * scale, horizon - HORIZON * scale, scale)

    def cut_at(cut, y):
        return cut + (horizon - y) * slope

    def right_of(cut):
        return 'M%.1f 0H%dV%dH%.1fz' % (cut_at(cut, 0), width, height, cut_at(cut, height))

    return ''.join([
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d" role="img" ' % (*size, *size),
        'aria-label="哈工大学术汇报模板：同一座主楼从左到右分成科技版、红色版和浅色版三段">',
        '<defs>',
        artwork_of('art-tech', 'tech', palette(':root')),
        artwork_of('art-red', 'red'),
        artwork_of('art-tech', 'light', palette(':root[data-cover=light]')),
        '<clipPath id="cut-1"><path d="%s"/></clipPath><clipPath id="cut-2"><path d="%s"/></clipPath>' % tuple(map(right_of, cuts)),
        '</defs>',
        '<use href="#tech-art-tech" %s/>' % place,
        '<g clip-path="url(#cut-1)"><use href="#red-art-red" %s/></g>' % place,
        '<g clip-path="url(#cut-2)"><use href="#light-art-tech" %s/></g>' % place,
        # A white part would have no edge on a white page.
        '<path fill="none" stroke="#c9d6e6" stroke-width="2" d="M%.1f 1H%dV%dH%.1f"/>'
        % (cut_at(cuts[1], 1), width - 1, height - 1, cut_at(cuts[1], height - 1)),
        *(outline(*word) for word in words),
        '</svg>\n',
    ])


if __name__ == '__main__':
    for name, picture in PICTURES.items():
        path = ROOT / 'docs' / 'screenshots' / ('%s.svg' % name)
        path.write_text(draw(**picture), encoding='utf-8')
        print('%s (%d bytes)' % (path.relative_to(ROOT), path.stat().st_size))
