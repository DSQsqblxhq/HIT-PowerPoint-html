"""Build one CMD: the launcher plus the deck, with slide content and notes still editable.

The CMD has three parts:

    bootstrap    plain batch code that unpacks the launcher in memory and runs it
    launcher     tools/local/Start-Presentation.ps1 without comments and indentation, gzip + base64
    deck         HIT-HTML.html. Its styles, scripts, drawings and presenter tools are packed together
                 on the last line; a numbered comment, <!--HIT-1-->, stands in for each of them
"""
from pathlib import Path
import base64
import re
import struct
import sys
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_html import EDITABLE  # noqa: E402  (single definition of the editable regions)

root = Path(__file__).resolve().parents[1]
output = root / 'dist' / 'HIT-HTML-local.cmd'
launcher_source = root / 'tools/local/Start-Presentation.ps1'

# The launcher reads this format, and writes it when a dropped HTML is saved as a CMD. Both sides
# use the same expressions; a change on one side would ship a CMD that only fails at launch.
REGION_MARKER = '<!-- === HIT HTML START === -->'
PLACEHOLDER_RE = r'<!--HIT-(\d+)-->'
ASSETS_RE = r'\r?\n<!--HIT-GZIP:([A-Za-z0-9+/=]+)-->\s*\Z'
LAUNCHER_RE = r'<!--HIT-PS:([A-Za-z0-9+/=]+)-->'
# What nobody edits in the CMD. The control bar is followed by the presenter tools and the page
# templates, up to the deck script.
PACKED_RE = (r'<style\b[^>]*>[\s\S]*?</style>|<div class="controls"[\s\S]*?(?=<script>)'
             r'|<svg\b[^>]*>[\s\S]*?</svg>|<script\b[^>]*>[\s\S]*?</script>')
# Shorter pieces cost more as a comment than they save.
SHORTEST = 100

# The launcher script travels inside the file as a HIT-PS marker: the bootstrap inflates it in
# memory and runs it, so the batch file stays a single compact download.
bootstrap = r'''@echo off
setlocal DisableDelayedExpansion
set "HIT_PRESENTATION_SELF=%~f0"
if not "%~1"=="" set "HIT_PRESENTATION_DECK=%~f1"
if not defined HIT_PRESENTATION_POWERSHELL set "HIT_PRESENTATION_POWERSHELL=powershell.exe"
set "POWERSHELL_TELEMETRY_OPTOUT=1"
set "POWERSHELL_UPDATECHECK=Off"
"%HIT_PRESENTATION_POWERSHELL%" -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop';$s=[IO.File]::ReadAllText($env:HIT_PRESENTATION_SELF,[Text.Encoding]::UTF8);$m=[regex]::Match($s,'(?s)\r?\n# === HIT LOCAL START ===\r?\n<!--HIT-PS:([A-Za-z0-9+/=]+)-->\r?\n# === HIT LOCAL END ===(?:\r?\n|$)');if(-not $m.Success){throw 'Invalid HIT launcher'};$g=[IO.Compression.GZipStream]::new([IO.MemoryStream]::new([Convert]::FromBase64String($m.Groups[1].Value)),[IO.Compression.CompressionMode]::Decompress);$r=[IO.StreamReader]::new($g,[Text.Encoding]::UTF8);$t=$r.ReadToEnd();$r.Dispose();$g.Dispose();& ([scriptblock]::Create($t))"
if errorlevel 1 pause
exit /b
'''
intro = '''HIT HTML 单文件本地双屏放映（Windows）
双击本文件放映内置模板；把一份 HTML 汇报拖到本文件上，则放映那份汇报。
不需要其他文件、Python、管理员权限或公网连接。
请使用新版 Edge / Chrome，将系统显示设为扩展，并允许本机地址的屏幕管理请求。
终端和首页在选中此 CMD（或拖入的 HTML）的资源管理器所在屏幕打开；未找到对应窗口时使用鼠标所在屏幕。点击“演讲”并允许屏幕管理权限后，观众页面默认在所选副屏全屏。
放映时在页面或工作台按 T，依次切换科技版、浅色版和红色版；双屏时两个窗口一起变化。选好的风格保存在正在放映的文件里（拖入的 HTML，或本文件的内置模板），换电脑打开也不变。
按 Ctrl+S 另存为新的 CMD：正在放映的汇报会一起存进去，双击新文件即可放映，不用再带 HTML。
演示期间保持启动窗口打开；结束时在放映窗口或终端按 Q 或 Esc，一并关闭放映窗口与本地服务，无需输入 Y。全屏或双屏时，在放映窗口要连按两次。
启动器使用专用 Edge / Chrome 窗口，在该配置中为本机演示地址启用自动全屏和弹窗；屏幕管理权限仍需允许，权限与布局在本机保存。
编辑：拖入 HTML 时直接修改那份 HTML；使用内置模板时，修改下方 HTML 区域里的页面文字、CONFIG 章节和 NOTES 讲稿。保存后刷新浏览器即可，页面读取失败会显示提示页而不是结束放映。
样式、脚本和图形压缩成一段，放在文件最后一行，页面里用 <!--HIT-1--> 这样的编号注释占位，启动时在内存中还原。请保留这些注释、最后一行和启动代码。
样式及脚本的源码在仓库 src/ 中，修改后运行 python tools/build_html.py 重新生成 HTML，再构建 CMD。
服务仅监听 127.0.0.1，只提供正在放映的这一份 HTML，只在切换风格或另存时写文件；内置模板在内存中还原，不解压临时 HTML；浏览器配置保存在本机应用数据目录。
项目代码及参考项目的 MIT 许可见内嵌 HTML 开头；其他素材的来源与使用范围：
https://github.com/DSQsqblxhq/HIT-PowerPoint-html/blob/main/docs/THIRD_PARTY_NOTICES.md
'''


def compact(script):
    """The launcher without comments, blank lines and indentation."""
    if '<#' in script:
        raise ValueError('use # comments in the launcher: block comments are not removed from the CMD')
    lines, closing = [], None
    for line in script.split('\n'):
        text = line.strip()
        if closing is None:
            if text and not text.startswith('#'):
                lines.append(text)
                quote = re.search(r'''@(["'])$''', text)
                closing = quote and quote[1] + '@'
        elif line.startswith(closing):
            lines.append(text)
            closing = None
        elif text and not text.startswith('//'):  # C# or HTML inside a here-string
            lines.append(text)
    return '\n'.join(lines)


def pack(text):
    """Base64 of one gzip stream (fixed header, so equal input gives equal output).

    Styles, drawings, scripts and the base64 of the font have little in common, so each starts a
    block with its own codes: the text is cut at every NUL and around the font.
    """
    cuts = {0, len(text), *(match.start() for match in re.finditer('\0', text))}
    for font in re.finditer(r'(?<=base64,)[A-Za-z0-9+/=]+', text):
        cuts.update(font.span())
    cuts = sorted(cuts)
    stream = zlib.compressobj(9, zlib.DEFLATED, -zlib.MAX_WBITS)
    body = b''
    for start, end in zip(cuts, cuts[1:]):
        body += stream.compress(text[start:end].encode('utf-8')) + stream.flush(zlib.Z_BLOCK)
    raw = text.encode('utf-8')
    return base64.b64encode(b'\x1f\x8b\x08\0\0\0\0\0\2\xff' + body + stream.flush()
                            + struct.pack('<II', zlib.crc32(raw), len(raw))).decode('ascii')


def unpack(payload):
    return zlib.decompress(base64.b64decode(payload), zlib.MAX_WBITS | 16).decode('utf-8')


def pack_deck(html):
    """The deck with its fixed parts moved to the last line. Returns the text and their number."""
    parts = []

    def put_aside(text):
        if len(text.encode('utf-8')) < SHORTEST:
            return text
        parts.append(text)
        return f'<!--HIT-{len(parts)}-->'

    def replace(match):
        text = match[0]
        if 'const CONFIG=' not in text or 'const NOTES=' not in text:
            return put_aside(text)
        pieces = re.split(EDITABLE, text)
        if len(pieces) != 5:
            raise ValueError('CONFIG and NOTES must stay directly editable')
        return ''.join(piece if index % 2 else put_aside(piece) for index, piece in enumerate(pieces))

    page = re.sub(PACKED_RE, replace, html)
    return page + '\n<!--HIT-GZIP:' + pack('\0'.join(parts)) + '-->\n', len(parts)


def unpack_deck(text):
    """What the launcher does."""
    packed = re.search(ASSETS_RE, text)
    parts = unpack(packed[1]).split('\0')
    return re.sub(PLACEHOLDER_RE, lambda match: parts[int(match[1]) - 1], text[:packed.start()])


def check_sources(html):
    project_license = (root / 'LICENSE').read_text(encoding='utf-8').rstrip('\n')
    license_block = f'<!-- HIT-HTML project code license (repository LICENSE)\n{project_license}\n-->'
    if html.replace('\r\n', '\n').count(license_block) != 1:
        raise ValueError('Update the HIT-HTML project license comment to match the repository LICENSE.')
    # The upstream projects use the same license text; the deck names their copyright holders below it.
    terms = lambda text: re.sub(r'\s+', ' ', text.split('Permission is hereby granted', 1)[1]).strip()
    for name in ('open-design-fs-notebook-tabs-MIT.txt', 'html-ppt-skill-MIT.txt'):
        text = (root / 'licenses' / name).read_text(encoding='utf-8')
        holder = re.search(r'Copyright .+', text)[0]
        if terms(text) != terms(project_license) or holder not in html:
            raise ValueError(f'HIT-HTML.html must carry the terms and the copyright line of licenses/{name}')
    launcher = launcher_source.read_text(encoding='utf-8-sig')
    for literal in (REGION_MARKER, PLACEHOLDER_RE, ASSETS_RE.replace(r'\Z', r'\z'), PACKED_RE):
        if literal not in launcher:
            raise ValueError(f'tools/local/Start-Presentation.ps1 no longer contains {literal!r}; '
                             'update both sides together')
    if LAUNCHER_RE not in bootstrap:
        raise ValueError(f'the bootstrap must still match {LAUNCHER_RE!r}')
    if not launcher_source.read_bytes().startswith(b'\xef\xbb\xbf'):
        raise ValueError('tools/local/Start-Presentation.ps1 must keep its UTF-8 BOM: powershell.exe '
                         'would read the Chinese messages with the ANSI code page otherwise')


def main():
    html = (root / 'HIT-HTML.html').read_bytes().decode('utf-8')
    check_sources(html)
    script = compact(launcher_source.read_text(encoding='utf-8-sig'))
    head = (bootstrap + '# === HIT LOCAL START ===\n<!--HIT-PS:' + pack(script)
            + '-->\n# === HIT LOCAL END ===\n\n' + intro + REGION_MARKER + '\n')
    deck, count = pack_deck(html)
    # Only the ASCII bootstrap requires CRLF; retain the editable HTML's existing line endings.
    output.parent.mkdir(exist_ok=True)
    output.write_bytes(head.replace('\n', '\r\n').encode('utf-8') + deck.encode('utf-8'))

    # Read the new file the way the launcher does.
    before, _, after = output.read_bytes().decode('utf-8').partition(REGION_MARKER + '\r\n')
    if unpack_deck(after) != html:
        raise ValueError('unpacking the CMD did not reproduce HIT-HTML.html')
    if unpack(re.search(LAUNCHER_RE, before)[1]) != script:
        raise ValueError('the embedded launcher script does not round-trip')
    print(f'{output} ({output.stat().st_size} bytes; {count} parts packed)')


if __name__ == '__main__':
    main()
