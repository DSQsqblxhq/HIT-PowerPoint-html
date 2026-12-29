param(
    [ValidateRange(0, 65535)][int]$Port = $(if ($env:HIT_PRESENTATION_PORT) { $env:HIT_PRESENTATION_PORT } else { 8765 }),
    [string]$SelfPath = $env:HIT_PRESENTATION_SELF,
    [string]$DeckPath = $env:HIT_PRESENTATION_DECK,
    [string]$BrowserPath = $env:HIT_PRESENTATION_BROWSER,
    [switch]$NoBrowser = ($env:HIT_PRESENTATION_NO_BROWSER -eq '1'),
    [string]$ReadyFile = $env:HIT_PRESENTATION_READY_FILE
)

$ErrorActionPreference = 'Stop'
if (-not $SelfPath) { throw '请双击生成的 HIT-HTML-local.cmd。' }
$SelfPath = (Resolve-Path -LiteralPath $SelfPath).Path
# An HTML file dropped on the CMD replaces the embedded deck; nothing else is ever served.
if ($DeckPath) {
    if (-not (Test-Path -LiteralPath $DeckPath -PathType Leaf) -or [IO.Path]::GetExtension($DeckPath) -notin @('.html', '.htm')) {
        Write-Host '只能放映 HTML 文件。请把一份 .html 汇报拖到 HIT-HTML-local.cmd 上，或直接双击放映内置模板。'
        exit 1
    }
    $DeckPath = (Resolve-Path -LiteralPath $DeckPath).ProviderPath
}
$onWindows = [Environment]::OSVersion.Platform -eq [PlatformID]::Win32NT
$consoleInput = -not [Console]::IsInputRedirected
$launchBounds = $null
$launchSource = 0L
if ($onWindows -and (-not $NoBrowser -or $consoleInput)) {
    # Snapshot the source Explorer window before browser startup changes focus.
    $sourceWindows = @()
    $shell = $null
    try {
        $shell = New-Object -ComObject Shell.Application
        foreach ($window in $shell.Windows()) {
            try {
                foreach ($item in $window.Document.SelectedItems()) {
                    if ($item.Path -ieq $SelfPath -or ($DeckPath -and $item.Path -ieq $DeckPath)) { $sourceWindows += [long]$window.HWND; break }
                }
            } catch {}
        }
    } catch {} finally {
        if ($shell) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($shell) }
    }
    Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class HitLaunchWindow {
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Bounds, Work; public uint Flags; }
    delegate bool WindowCallback(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr data);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int count);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out Point point);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point, uint flags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowLong(IntPtr window, int index);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr key, IntPtr data);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    public static long SourceWindow;
    public static IntPtr EnterDpi() { try { return SetThreadDpiAwarenessContext(new IntPtr(-4)); } catch (EntryPointNotFoundException) { return IntPtr.Zero; } }
    public static void LeaveDpi(IntPtr old) { if (old != IntPtr.Zero) SetThreadDpiAwarenessContext(old); }
    public static int[] Capture(long[] candidates) {
        IntPtr old = EnterDpi();
        try {
            var sources = new HashSet<IntPtr>();
            foreach (long candidate in candidates ?? new long[0]) sources.Add(GetAncestor(new IntPtr(candidate), 2));
            IntPtr source = IntPtr.Zero;
            EnumWindows(delegate(IntPtr window, IntPtr unused) {
                if (sources.Contains(window) && IsWindowVisible(window)) { source = window; return false; }
                return true;
            }, IntPtr.Zero);
            SourceWindow = source.ToInt64();
            Point cursor;
            GetCursorPos(out cursor);
            IntPtr monitor = source != IntPtr.Zero ? MonitorFromWindow(source, 2) : MonitorFromPoint(cursor, 2);
            var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
            if (!GetMonitorInfo(monitor, ref info)) return null;
            Rect r = info.Work;
            return new[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
        } finally { LeaveDpi(old); }
    }
    public static long ConsoleWindow(string token) {
        IntPtr console = GetConsoleWindow();
        if (console != IntPtr.Zero && IsWindowVisible(console)) return console.ToInt64();
        // Windows Terminal exposes a hidden pseudoconsole. Match the visible host
        // using this console's temporary title, without moving another terminal.
        IntPtr host = IntPtr.Zero;
        EnumWindows(delegate(IntPtr window, IntPtr unused) {
            if (!IsWindowVisible(window)) return true;
            var title = new StringBuilder(1024);
            GetWindowText(window, title, title.Capacity);
            if (title.ToString().Contains(token)) { host = window; return false; }
            return true;
        }, IntPtr.Zero);
        return host.ToInt64();
    }
    public static int[] PlaceConsole(long handle, int[] work) {
        IntPtr old = EnterDpi();
        try {
            IntPtr window = new IntPtr(handle);
            if (!IsWindowVisible(window)) return null;
            if (IsIconic(window) || IsZoomed(window)) ShowWindow(window, 9);
            Rect r;
            if (!GetWindowRect(window, out r)) return null;
            int width = Math.Min(r.Right - r.Left, work[2]);
            int height = Math.Min(r.Bottom - r.Top, work[3]);
            int left = work[0] + (work[2] - width) / 2;
            int top = work[1] + (work[3] - height) / 2;
            if (!SetWindowPos(window, IntPtr.Zero, left, top, width, height, 0x14) || !GetWindowRect(window, out r)) return null;
            return new[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
        } finally { LeaveDpi(old); }
    }
    public static int[] Place(long handle, uint owner, int[] bounds) {
        IntPtr old = EnterDpi();
        try {
            IntPtr window = new IntPtr(handle);
            uint actualOwner;
            GetWindowThreadProcessId(window, out actualOwner);
            if (actualOwner != owner || !IsWindowVisible(window)) return null;
            Rect r;
            if (!GetWindowRect(window, out r)) return null;
            if (r.Left != bounds[0] || r.Top != bounds[1] || r.Right - r.Left != bounds[2] || r.Bottom - r.Top != bounds[3]) {
                SetWindowPos(window, IntPtr.Zero, bounds[0], bounds[1], bounds[2], bounds[3], 0x14);
                if (!GetWindowRect(window, out r)) return null;
            }
            return new[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top };
        } finally { LeaveDpi(old); }
    }
    // Put one of our windows over the one in front and give it the keyboard. Windows allows that
    // only while both share their input.
    public static void BringOver(long handle) {
        IntPtr window = new IntPtr(handle), front = GetForegroundWindow();
        uint process, own = GetCurrentThreadId(), other = GetWindowThreadProcessId(front, out process);
        Rect r;
        if (GetWindowRect(front, out r)) SetWindowPos(window, IntPtr.Zero, r.Left + (r.Right - r.Left) / 4, r.Top + (r.Bottom - r.Top) / 6, 0, 0, 0x15);
        bool shared = other != 0 && other != own && AttachThreadInput(own, other, true);
        SetForegroundWindow(window);
        if (shared) AttachThreadInput(own, other, false);
    }
    public static bool RestoreWindowed(long handle, uint owner) {
        IntPtr window = new IntPtr(handle);
        uint actualOwner;
        GetWindowThreadProcessId(window, out actualOwner);
        if (actualOwner != owner || !IsWindowVisible(window)) return false;
        // Exit only a remembered native fullscreen state of the initial app window.
        if ((GetWindowLong(window, -16) & 0x00c40000) != 0) return true;
        return PostMessage(window, 0x0100, new IntPtr(0x7a), new IntPtr(0x00570001)) &&
            PostMessage(window, 0x0101, new IntPtr(0x7a), new IntPtr(unchecked((int)0xc0570001)));
    }
}
'@
    $launchBounds = [HitLaunchWindow]::Capture([long[]]$sourceWindows)
    $launchSource = [HitLaunchWindow]::SourceWindow
}
# tools/package_local.py packs the built-in deck: its styles, scripts, drawings and presenter tools
# are one gzip block on the last line, and a numbered comment stands in for each of them.
$placeholder = '<!--HIT-(\d+)-->'
$packedAssets = '\r?\n<!--HIT-GZIP:([A-Za-z0-9+/=]+)-->\s*\z'
function Expand-Deck([string]$Deck) {
    $packed = [regex]::Match($Deck, $packedAssets)
    if ($packed.Success) {
        $parts = @()
        $gzip = $null
        try {
            $gzip = [System.IO.Compression.GZipStream]::new([System.IO.MemoryStream]::new([Convert]::FromBase64String($packed.Groups[1].Value)), [System.IO.Compression.CompressionMode]::Decompress)
            $parts = [System.IO.StreamReader]::new($gzip, [System.Text.Encoding]::UTF8).ReadToEnd().Split([char]0)
        } catch {
            # Damaged: the comments then stay in the page, which is reported below.
        } finally { if ($gzip) { $gzip.Dispose() } }
        $Deck = [regex]::Replace($Deck.Substring(0, $packed.Index), $placeholder, [System.Text.RegularExpressions.MatchEvaluator]{
            param($comment)
            $number = [int]$comment.Groups[1].Value
            if ($number -ge 1 -and $number -le $parts.Count) { $parts[$number - 1] } else { $comment.Value }
        })
    }
    if ($Deck -match '<!--HIT-(\d|GZIP:)') {
        # An edited comment (stray character, truncated payload) would otherwise silently lose the
        # styles/scripts it stands for.
        throw '内嵌资源标记不完整或已损坏，请恢复未被改动的 CMD，或重新下载完整的 HIT-HTML-local.cmd。'
    }
    return $Deck
}
function Read-Presentation {
    if ($DeckPath) {
        # Rethrow as plain text: the request loop reads an IOException as a closed connection.
        try { return ,([System.IO.File]::ReadAllBytes($DeckPath)) }
        catch { throw ('无法读取 {0}：{1}' -f $DeckPath, $_.Exception.GetBaseException().Message) }
    }
    $source = [System.IO.File]::ReadAllText($SelfPath, [System.Text.Encoding]::UTF8)
    $match = [regex]::Match($source, '(?s)\r?\n<!-- === HIT HTML START === -->\r?\n(.*)\z')
    if (-not $match.Success) { throw '未找到内嵌 HTML，请重新下载完整的 HIT-HTML-local.cmd。' }
    return ,([System.Text.Encoding]::UTF8.GetBytes((Expand-Deck $match.Groups[1].Value)))
}
# Latin-1 maps every byte to one character: files can be edited as text while all other bytes are
# written back unchanged.
$latin1 = [System.Text.Encoding]::GetEncoding(28591)
function Split-Launcher {
    # This CMD in two parts: the launcher itself, and the deck built into it.
    $text = $latin1.GetString([System.IO.File]::ReadAllBytes($SelfPath))
    $marker = [regex]::Match($text, '\r?\n<!-- === HIT HTML START === -->\r?\n')
    if (-not $marker.Success) { throw '未找到内嵌 HTML，请重新下载完整的 HIT-HTML-local.cmd。' }
    $end = $marker.Index + $marker.Length
    return $text.Substring(0, $end), $text.Substring($end)
}
function Compress-Deck([string]$Deck) {
    # Pack a dropped HTML the way tools/package_local.py packs the built-in deck. Slides, CONFIG and
    # NOTES stay as text. The parts are joined by a NUL character, which no real page contains.
    if ($Deck.IndexOf([char]0) -ge 0) { return $Deck }
    $parts = [System.Collections.Generic.List[string]]::new()
    $putAside = {
        param([string]$Text)
        if ($Text.Length -lt 100) { return $Text }
        $parts.Add($Text)
        return '<!--HIT-{0}-->' -f $parts.Count
    }
    $page = [regex]::Replace($Deck, '<style\b[^>]*>[\s\S]*?</style>|<div class="controls"[\s\S]*?(?=<script>)|<svg\b[^>]*>[\s\S]*?</svg>|<script\b[^>]*>[\s\S]*?</script>', [System.Text.RegularExpressions.MatchEvaluator]{
        param($match)
        $text = $match.Value
        if (-not $text.Contains('const CONFIG=') -or -not $text.Contains('const NOTES=')) { return & $putAside $text }
        $pieces = [regex]::Split($text, '(/\*(?:(?!\*/)[\s\S])*\*/\r?\nconst CONFIG=.*?;\r?\n|/\*(?:(?!\*/)[\s\S])*\*/\r?\nconst NOTES=\[[\s\S]*?\r?\n\];)')
        if ($pieces.Length -ne 5) { return $text }
        return (& $putAside $pieces[0]) + $pieces[1] + (& $putAside $pieces[2]) + $pieces[3] + (& $putAside $pieces[4])
    })
    $buffer = [System.IO.MemoryStream]::new()
    $gzip = [System.IO.Compression.GZipStream]::new($buffer, [System.IO.Compression.CompressionLevel]::Optimal)
    $bytes = $latin1.GetBytes($parts -join [char]0)
    try { $gzip.Write($bytes, 0, $bytes.Length) } finally { $gzip.Dispose() }
    return $page + "`n<!--HIT-GZIP:" + [Convert]::ToBase64String($buffer.ToArray()) + "-->`n"
}
function Set-DeckStyle([string]$Deck, [string]$Style) {
    $match = [regex]::Match($Deck, '(?i)<html\b[^>]*?\bdata-cover=["'']?([\w-]+)')
    if (-not $match.Success) { throw '文件开头的 <html> 标签里没有 data-cover。' }
    $value = $match.Groups[1]
    return $Deck.Substring(0, $value.Index) + $Style + $Deck.Substring($value.Index + $value.Length)
}
function Write-DeckFile([string]$Path, [string]$Text) {
    $bytes = $latin1.GetBytes($Text)
    # Write a complete copy first and swap it in, so a failure never leaves half a deck.
    $copy = $Path + '.hit.tmp'
    try {
        [System.IO.File]::WriteAllBytes($copy, $bytes)
        if (-not [System.IO.File]::Exists($Path)) { [System.IO.File]::Move($copy, $Path); return }
        try { [System.IO.File]::Replace($copy, $Path, [NullString]::Value, $true) }
        catch {
            # Another program has the file open, or the drive cannot swap files: overwrite it in
            # place, without emptying it first.
            $target = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Write, [System.IO.FileShare]::ReadWrite)
            try {
                $target.Write($bytes, 0, $bytes.Length)
                $target.SetLength($bytes.Length)
            } finally { $target.Dispose() }
        }
    } finally { [System.IO.File]::Delete($copy) }
}
function Save-PresentationStyle([string]$Style) {
    # The style chosen with T lives in the deck itself, so it follows the file to any computer.
    if ($DeckPath) {
        $launcher = ''
        $deck = $latin1.GetString([System.IO.File]::ReadAllBytes($DeckPath))
    } else { $launcher, $deck = Split-Launcher }
    $styled = Set-DeckStyle $deck $Style
    if ($styled -cne $deck) { Write-DeckFile $(if ($DeckPath) { $DeckPath } else { $SelfPath }) ($launcher + $styled) }
}
function Select-SavePath([string]$Folder, [string]$Name) {
    # Tests cannot answer a dialog: they name a folder instead.
    if ($env:HIT_PRESENTATION_SAVE_FOLDER) { return Join-Path $env:HIT_PRESENTATION_SAVE_FOLDER $Name }
    Add-Type -AssemblyName System.Windows.Forms
    $helper = 'HitLaunchWindow' -as [type]
    $dpi = if ($helper) { $helper::EnterDpi() }
    $dialog = [System.Windows.Forms.SaveFileDialog]::new()
    # The browser is in front. An invisible window that stays on top carries the dialog with it.
    $owner = [System.Windows.Forms.Form]::new()
    try {
        $owner.FormBorderStyle = 'None'
        $owner.StartPosition = 'Manual'
        $owner.Size = [System.Drawing.Size]::new(1, 1)
        $owner.Opacity = 0
        $owner.ShowInTaskbar = $false
        $owner.TopMost = $true
        $owner.Show()
        if ($helper) { $helper::BringOver($owner.Handle.ToInt64()) }
        $dialog.Title = '另存为'
        $dialog.Filter = '放映文件 (*.cmd)|*.cmd'
        $dialog.InitialDirectory = $Folder
        $dialog.FileName = $Name
        while ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
            if ([System.IO.Path]::GetExtension($dialog.FileName) -eq '.cmd') { return $dialog.FileName }
            # Another extension could overwrite the HTML with a CMD: ask again with the right one.
            $dialog.FileName = [System.IO.Path]::GetFileName($dialog.FileName) + '.cmd'
        }
    } finally {
        $dialog.Dispose()
        $owner.Dispose()
        if ($helper) { $helper::LeaveDpi($dpi) }
    }
}
function Save-PresentationAs([string]$Style, [string]$Query) {
    # A new CMD that presents this deck by double click. A dropped HTML takes the place of the
    # built-in deck, so one file is enough on another computer.
    $launcher, $deck = Split-Launcher
    if ($DeckPath) { $deck = Compress-Deck ($latin1.GetString([System.IO.File]::ReadAllBytes($DeckPath))) }
    $text = $launcher + (Set-DeckStyle $deck $Style)
    # The page sends the names of the styles, the current one first: 汇报-科技版 becomes 汇报-红色版.
    $names = @([Uri]::UnescapeDataString($Query).Split(',') | Where-Object { $_ })
    $source = if ($DeckPath) { $DeckPath } else { $SelfPath }
    $name = [System.IO.Path]::GetFileNameWithoutExtension($source)
    if ($names) {
        $name = $name -replace ('-(?:' + (($names | ForEach-Object { [regex]::Escape($_) }) -join '|') + ')$'), ''
        $name += '-' + $names[0]
    }
    foreach ($char in [System.IO.Path]::GetInvalidFileNameChars()) { $name = $name.Replace([string]$char, '') }
    $path = Select-SavePath ([System.IO.Path]::GetDirectoryName($source)) ($name + '.cmd')
    if (-not $path) { return }
    Write-DeckFile $path $text
    Write-Host ('已另存为：{0}' -f $path)
    return [System.IO.Path]::GetFileName($path)
}
[void](Read-Presentation)
$listener = $null
$lastPort = if ($Port -eq 0) { 0 } else { [Math]::Min($Port + 10, 65535) }
for ($candidate = $Port; $candidate -le $lastPort; $candidate++) {
    $attempt = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidate)
    try {
        $attempt.Start()
        $listener = $attempt
        break
    } catch [System.Net.Sockets.SocketException] {
        $attempt.Stop()
        if ($candidate -eq $lastPort) { throw }
    }
}
$boundPort = $listener.LocalEndpoint.Port
$url = 'http://127.0.0.1:{0}/HIT-HTML.html' -f $boundPort
$browserState = @{ Process = $null; Lock = $null; Path = $null; OwnerFile = $null; Temporary = $false; Window = 0L; WindowRect = $null; Placed = $false; PlaceUntil = $null; WindowSince = $null; PageServed = $false; WindowedRequested = $false }
$consoleWindow = 0L
$consoleRect = $null
$oldConsoleTitle = $null
$oldControlC = $null
$stdinStream = $null
$stdinTask = $null
$script:lastReadError = $null

function Set-PresentationBrowserPermissions {
    # Configure only this launcher's owned profile and exact loopback origin.
    # Screen-management consent remains a normal browser permission prompt.
    $folder = Join-Path $browserState.Path 'Default'
    [void][IO.Directory]::CreateDirectory($folder)
    $file = Join-Path $folder 'Preferences'
    $prefs = if (Test-Path -LiteralPath $file) {
        ConvertFrom-Json -InputObject ([IO.File]::ReadAllText($file, [Text.Encoding]::UTF8))
    } else { [pscustomobject]@{} }
    $node = $prefs
    foreach ($name in @('profile', 'content_settings', 'exceptions')) {
        if (-not $node.PSObject.Properties[$name] -or $null -eq $node.$name) {
            $node | Add-Member -NotePropertyName $name -NotePropertyValue ([pscustomobject]@{}) -Force
        }
        $node = $node.$name
    }
    $origin = ([Uri]$url).GetLeftPart([UriPartial]::Authority) + ',*'
    foreach ($name in @('automatic_fullscreen', 'popups')) {
        if (-not $node.PSObject.Properties[$name] -or $null -eq $node.$name) {
            $node | Add-Member -NotePropertyName $name -NotePropertyValue ([pscustomobject]@{}) -Force
        }
        $node.$name | Add-Member -NotePropertyName $origin -NotePropertyValue ([pscustomobject]@{ setting = 1 }) -Force
    }
    $json = ConvertTo-Json -InputObject $prefs -Depth 100 -Compress
    [IO.File]::WriteAllText($file + '.hit.tmp', $json, [Text.UTF8Encoding]::new($false))
    Move-Item -LiteralPath ($file + '.hit.tmp') -Destination $file -Force
}

function Start-PresentationBrowser([string]$Executable) {
    # A dedicated profile gives this launcher ownership of its browser process,
    # and preserves permissions/layout between ordinary runs of the same CMD.
    $profileRoot = if ($env:HIT_PRESENTATION_PROFILE_ROOT) { $env:HIT_PRESENTATION_PROFILE_ROOT } else {
        Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HIT-HTML'
    }
    [void][IO.Directory]::CreateDirectory($profileRoot)
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $key = [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($SelfPath.ToLowerInvariant()))).Replace('-', '').Substring(0, 16) }
    finally { $hash.Dispose() }
    $browserState.Path = Join-Path $profileRoot ('browser-' + $key)
    $browserState.OwnerFile = $browserState.Path + '.pid'
    try {
        $browserState.Lock = [IO.File]::Open($browserState.Path + '.lock', [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        if (Test-Path -LiteralPath $browserState.OwnerFile) {
            $oldBrowserId = 0
            if ([int]::TryParse([IO.File]::ReadAllText($browserState.OwnerFile), [ref]$oldBrowserId) -and (Get-Process -Id $oldBrowserId -ErrorAction SilentlyContinue)) { throw [IO.IOException]::new('Profile still in use') }
        }
    } catch [IO.IOException] {
        if ($browserState.Lock) { $browserState.Lock.Dispose(); $browserState.Lock = $null }
        $browserState.Path += '-' + [Guid]::NewGuid().ToString('N')
        $browserState.OwnerFile = $null
        $browserState.Temporary = $true
    }
    # Quotes belong in ArgumentList on Windows PowerShell, including paths with spaces.
    $arguments = @('--no-first-run', '--no-default-browser-check', '--disable-background-mode', ('--user-data-dir="{0}"' -f $browserState.Path), ('--app="{0}"' -f $url))
    if ($launchBounds) {
        $arguments += ('--window-position={0},{1}' -f $launchBounds[0], $launchBounds[1])
        $arguments += ('--window-size={0},{1}' -f $launchBounds[2], $launchBounds[3])
        $browserState.PlaceUntil = [DateTime]::UtcNow.AddSeconds(15)
    }
    if ($env:HIT_PRESENTATION_BROWSER_ARGUMENTS) {
        foreach ($argument in (ConvertFrom-Json -InputObject $env:HIT_PRESENTATION_BROWSER_ARGUMENTS)) { $arguments += [string]$argument }
    }
    Set-PresentationBrowserPermissions
    $browserState.Process = Start-Process -FilePath $Executable -ArgumentList $arguments -RedirectStandardOutput (Join-Path $browserState.Path 'hit-launcher.out.log') -RedirectStandardError (Join-Path $browserState.Path 'hit-launcher.err.log') -PassThru
    if ($browserState.OwnerFile) { [IO.File]::WriteAllText($browserState.OwnerFile, [string]$browserState.Process.Id) }
}

function Write-ReadyInfo {
    if (-not $ReadyFile) { return }
    @{ url = $url; port = $boundPort; address = '127.0.0.1'; browserPid = $(if ($browserState.Process) { $browserState.Process.Id } else { 0 }); profile = $browserState.Path; launchBounds = $launchBounds; launchSource = $launchSource; consoleWindow = $consoleWindow; consoleRect = $consoleRect; windowPlaced = $browserState.Placed; windowRect = $browserState.WindowRect } |
        ConvertTo-Json -Compress | Set-Content -LiteralPath ($ReadyFile + '.tmp') -Encoding UTF8
    Move-Item -LiteralPath ($ReadyFile + '.tmp') -Destination $ReadyFile -Force
}

function Update-LaunchWindow {
    if (-not $browserState.PlaceUntil -or -not $browserState.Process) { return }
    if ([DateTime]::UtcNow -gt $browserState.PlaceUntil) {
        $browserState.PlaceUntil = $null
        if (-not $browserState.Placed) {
            Write-Host '未能在 15 秒内定位放映窗口，已按浏览器默认位置显示；可自行把窗口拖到目标屏幕。'
        }
        return
    }
    if (-not $browserState.Window) {
        $browserState.Process.Refresh()
        $browserState.Window = $browserState.Process.MainWindowHandle.ToInt64()
        if (-not $browserState.Window) { return }
        $browserState.WindowSince = [DateTime]::UtcNow
    }
    # Pin only the initial app window; never reposition a later audience popup.
    $browserState.WindowRect = [HitLaunchWindow]::Place($browserState.Window, [uint32]$browserState.Process.Id, [int[]]$launchBounds)
    if (-not $browserState.WindowedRequested -and $browserState.PageServed -and ([DateTime]::UtcNow - $browserState.WindowSince).TotalSeconds -ge 0.25) {
        $browserState.WindowedRequested = [HitLaunchWindow]::RestoreWindowed($browserState.Window, [uint32]$browserState.Process.Id)
    }
    if ($browserState.WindowRect -and $browserState.WindowedRequested -and ([DateTime]::UtcNow - $browserState.WindowSince).TotalSeconds -ge 1) {
        $browserState.Placed = (@(0..3 | Where-Object { $browserState.WindowRect[$_] -ne $launchBounds[$_] }).Count -eq 0)
        if ($browserState.Placed) { $browserState.PlaceUntil = $null; Write-ReadyInfo }
    }
}

function Stop-PresentationBrowser {
    if ($browserState.Process) {
        # Refresh lets CloseMainWindow find each remaining presentation window.
        $deadline = [DateTime]::UtcNow.AddSeconds(2)
        while (-not $browserState.Process.HasExited -and [DateTime]::UtcNow -lt $deadline) {
            try {
                $browserState.Process.Refresh()
                if (-not $browserState.Process.HasExited) { [void]$browserState.Process.CloseMainWindow() }
            } catch [InvalidOperationException] { if (-not $browserState.Process.HasExited) { throw } }
            Start-Sleep -Milliseconds 100
        }
        if (-not $browserState.Process.HasExited) {
            if ($onWindows) {
                try { & "$env:SystemRoot/System32/taskkill.exe" /PID $browserState.Process.Id /T /F > $null 2>&1 }
                catch { if (-not $browserState.Process.HasExited) { throw } }
            }
            else { $browserState.Process.Kill($true) }
            [void]$browserState.Process.WaitForExit(3000)
        }
        $browserState.Process.Dispose()
    }
    if ($browserState.OwnerFile) { Remove-Item -LiteralPath $browserState.OwnerFile -ErrorAction SilentlyContinue }
    if ($browserState.Lock) { $browserState.Lock.Dispose() }
    if ($browserState.Temporary -and $browserState.Path) {
        for ($attempt = 0; $attempt -lt 10 -and (Test-Path -LiteralPath $browserState.Path); $attempt++) {
            Remove-Item -LiteralPath $browserState.Path -Recurse -Force -ErrorAction SilentlyContinue
            if (Test-Path -LiteralPath $browserState.Path) { Start-Sleep -Milliseconds 100 }
        }
    }
}

function New-PresentationErrorPage([string]$Reason) {
    # A damaged CMD must not end the talk: answer with a fixable page instead.
    $hint = if ($DeckPath) {
        '请确认拖入的 HTML 没有被移动或改名，也没有被其他程序占用。'
    } else {
        '文件末尾的 HTML 区域可能保存不完整：请确认 <!--HIT-1--> 这样的注释、最后一行和启动代码未被改动，并按 UTF-8 重新保存。'
    }
    $body = @"
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>HIT 本地演示：页面读取失败</title>
<style>body{margin:0;padding:48px;font:16px/1.7 "Microsoft YaHei",system-ui,sans-serif;color:#162b43;background:#f4f7fb}h1{font-size:22px;margin:0 0 12px}p{margin:0 0 10px}code{background:#e6eef8;padding:1px 5px;border-radius:3px}</style></head>
<body><h1>页面读取失败，放映服务仍在运行</h1>
<p>$([System.Net.WebUtility]::HtmlEncode($Reason))</p>
<p>$([System.Net.WebUtility]::HtmlEncode($hint))</p>
<p>修复文件后按 F5 刷新即可恢复，无需重新启动或重新打开浏览器。</p></body></html>
"@
    return [System.Text.Encoding]::UTF8.GetBytes($body)
}

function Send-Response($Stream, [int]$Status, [string]$Reason, [byte[]]$Body, [bool]$HeadOnly) {
    $headers = "HTTP/1.1 $Status $Reason`r`nContent-Type: text/html; charset=utf-8`r`nContent-Length: $($Body.Length)`r`nCache-Control: no-store`r`nPermissions-Policy: window-management=(self)`r`nCross-Origin-Resource-Policy: same-origin`r`nConnection: close`r`n`r`n"
    $bytes = [System.Text.Encoding]::ASCII.GetBytes($headers)
    $Stream.Write($bytes, 0, $bytes.Length)
    if (-not $HeadOnly -and $Body.Length) { $Stream.Write($Body, 0, $Body.Length) }
    $Stream.Flush()
}

try {
    if ($onWindows -and $consoleInput -and $launchBounds) {
        $oldConsoleTitle = [Console]::Title
        $consoleToken = 'HIT-' + [Guid]::NewGuid().ToString('N')
        [Console]::Title = $consoleToken
        $consoleDeadline = [DateTime]::UtcNow.AddSeconds(2)
        do {
            $consoleWindow = [HitLaunchWindow]::ConsoleWindow($consoleToken)
            if ($consoleWindow) {
                $consoleRect = [HitLaunchWindow]::PlaceConsole($consoleWindow, [int[]]$launchBounds)
                break
            }
            Start-Sleep -Milliseconds 50
        } while ([DateTime]::UtcNow -lt $consoleDeadline)
        [Console]::Title = 'HIT 本地演示'
    }
    Write-Host ''
    Write-Host 'HIT 本地演示已启动（无需联网）。'
    Write-Host $url
    Write-Host '请保持此窗口打开。'
    Write-Host '结束放映 [Q] [Esc]：放映窗口和此窗口都可以按，一并关闭放映窗口和本地服务。'
    Write-Host '双屏：系统设为扩展 -> 点击演讲 -> 允许本机地址的屏幕管理权限。'
    if ($DeckPath) {
        Write-Host ('正在放映：{0}' -f $DeckPath)
        Write-Host '切换风格 [T]：选好的风格会保存到这份 HTML。'
        Write-Host '另存 [Ctrl+S]：连同这份汇报存成一个新的 CMD，双击即可放映。'
        Write-Host '修改内容：用文本编辑器修改这份 HTML，按 UTF-8 保存后刷新。'
    } else {
        Write-Host '正在放映内置模板；放映自己的汇报：退出后把 HTML 文件拖到此 CMD 上。'
        Write-Host '切换风格 [T]：依次为科技版、浅色版、红色版，选好的风格会保存到此 CMD。'
        Write-Host '另存 [Ctrl+S]：存成一个新的 CMD。'
        Write-Host '修改内容：编辑此 CMD 末尾的页面文字、CONFIG 和 NOTES，按 UTF-8 保存后刷新。'
    }
    if ($consoleInput) {
        # Read Ctrl+C as a key, so CMD never receives a batch-break event.
        $oldControlC = [Console]::TreatControlCAsInput
        [Console]::TreatControlCAsInput = $true
    } else {
        $stdinStream = [Console]::OpenStandardInput()
        $stdinByte = [byte[]]::new(1)
        $stdinTask = $stdinStream.ReadAsync($stdinByte, 0, 1)
    }
    if (-not $NoBrowser) {
        $browserPaths = @(
            "${env:ProgramFiles(x86)}/Microsoft/Edge/Application/msedge.exe",
            "$env:ProgramFiles/Microsoft/Edge/Application/msedge.exe",
            "$env:ProgramFiles/Google/Chrome/Application/chrome.exe",
            "${env:ProgramFiles(x86)}/Google/Chrome/Application/chrome.exe",
            "$env:LOCALAPPDATA/Google/Chrome/Application/chrome.exe",
            "$env:LOCALAPPDATA/Microsoft/Edge/Application/msedge.exe"
        )
        $browser = if ($BrowserPath) { $BrowserPath } else { $browserPaths | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1 }
        try {
            if ($browser) { Start-PresentationBrowser $browser }
            else { Write-Host '未找到 Edge / Chrome，请手动打开上方地址；手动打开的页面需自行关闭。' }
        } catch {
            Write-Host '未能自动打开浏览器，请复制上方地址到 Chrome 或 Edge。'
            Write-Host $_.Exception.Message
        }
    }
    Write-ReadyInfo
    while ($true) {
        if ($consoleInput -and [Console]::KeyAvailable) {
            $key = [Console]::ReadKey($true)
            if ($key.Key -in @([ConsoleKey]::Q, [ConsoleKey]::Escape) -or [int]$key.KeyChar -eq 3) { break }
        } elseif ($stdinTask -and $stdinTask.IsCompleted) {
            if ($stdinTask.GetAwaiter().GetResult() -eq 0) { $stdinTask = $null }
            elseif ($stdinByte[0] -in @(81, 113, 27, 3)) { break }
            else { $stdinTask = $stdinStream.ReadAsync($stdinByte, 0, 1) }
        }
        if ($browserState.Process -and $browserState.Process.HasExited) { break }
        Update-LaunchWindow
        if (-not $listener.Pending()) { Start-Sleep -Milliseconds 50; continue }
        $client = $null
        try {
            $client = $listener.AcceptTcpClient()
        } catch [System.Net.Sockets.SocketException] {
            # A browser can drop a speculative connection between Pending() and Accept().
            Start-Sleep -Milliseconds 20
        } catch [System.ObjectDisposedException] {
            break
        }
        if (-not $client) { continue }
        $stream = $null
        $reader = $null
        try {
            $stream = $client.GetStream()
            $stream.ReadTimeout = 1500
            $stream.WriteTimeout = 5000
            $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
            $line = $reader.ReadLine()
            if (-not $line -or $line.Length -gt 2048 -or $line -notmatch '^(GET|HEAD|POST) (/[^ ]*) HTTP/1\.[01]$') {
                Send-Response $stream 405 'Method Not Allowed' ([byte[]]@()) $false
                continue
            }
            $headOnly = $Matches[1] -eq 'HEAD'
            $posted = $Matches[1] -eq 'POST'
            $requestPath, $query = $Matches[2] -split '\?', 2
            $headerLength = 0
            $hostAllowed = $false
            $fromDeck = $false
            while ($null -ne ($line = $reader.ReadLine()) -and $line -ne '') {
                $headerLength += $line.Length
                if ($headerLength -gt 16384) { throw 'Request headers too large' }
                if ($line -match '^Host:\s*(.+?)\s*$') {
                    $hostAllowed = $Matches[1] -in @("127.0.0.1:$boundPort", "localhost:$boundPort")
                } elseif ($line -match '^Origin:\s*(.+?)\s*$') {
                    # Browsers set this header themselves, so another site cannot pose as the deck.
                    $fromDeck = $Matches[1] -in @("http://127.0.0.1:$boundPort", "http://localhost:$boundPort")
                }
            }
            if (-not $hostAllowed) {
                Send-Response $stream 400 'Bad Request' ([byte[]]@()) $headOnly
            } elseif ($fromDeck -and $posted -and $requestPath -ceq '/quit') {
                # Q or Esc in a presentation window does the same as in this terminal.
                Send-Response $stream 204 'No Content' ([byte[]]@()) $false
                break
            } elseif ($posted) {
                if (-not $fromDeck -or $requestPath -cnotmatch '^/(theme|save-as)/([a-z][a-z0-9-]{0,31})$') {
                    Send-Response $stream 405 'Method Not Allowed' ([byte[]]@()) $false
                    continue
                }
                $action, $style = $Matches[1], $Matches[2]
                $saveError = $null
                $savedName = $null
                try {
                    # The dialog holds up this loop; the pages are loaded already and go on by themselves.
                    if ($action -eq 'theme') { Save-PresentationStyle $style }
                    else { $savedName = Save-PresentationAs $style $query }
                } catch { $saveError = $_.Exception.GetBaseException().Message }
                if ($saveError) {
                    Write-Host ''
                    Write-Host '没能保存到文件，本次放映不受影响。'
                    Write-Host $saveError
                    Send-Response $stream 500 'Internal Server Error' ([byte[]]@()) $false
                } elseif ($savedName) {
                    Send-Response $stream 200 'OK' ([System.Text.Encoding]::UTF8.GetBytes($savedName)) $false
                } else {
                    Send-Response $stream 204 'No Content' ([byte[]]@()) $false
                }
            } elseif ($requestPath -in @('/', '/HIT-HTML.html')) {
                Send-Response $stream 200 'OK' (Read-Presentation) $headOnly
                if (-not $headOnly) { $browserState.PageServed = $true }
            } elseif ($requestPath -eq '/favicon.ico') {
                Send-Response $stream 204 'No Content' ([byte[]]@()) $headOnly
            } else {
                Send-Response $stream 404 'Not Found' ([byte[]]@()) $headOnly
            }
        } catch [System.IO.IOException] {
            # A browser may close a speculative connection without sending a request.
        } catch {
            # A damaged CMD (edited marker, truncated save) must not end the presentation:
            # answer with a page that explains the fix and keep serving.
            $readError = $_.Exception.Message
            if ($readError -ne $script:lastReadError) {
                $script:lastReadError = $readError
                Write-Host ''
                Write-Host '页面读取失败，放映服务继续运行；修复文件后刷新即可恢复。'
                Write-Host $readError
            }
            if ($stream) {
                try {
                    Send-Response $stream 500 'Internal Server Error' (New-PresentationErrorPage $readError) ($headOnly -eq $true)
                } catch {}
            }
        } finally {
            if ($reader) { $reader.Dispose() }
            if ($stream) { $stream.Dispose() }
            $client.Close()
        }
    }
} finally {
    $listener.Stop()
    try { Stop-PresentationBrowser } finally {
        if ($null -ne $oldConsoleTitle) { [Console]::Title = $oldConsoleTitle }
        if ($null -ne $oldControlC) { [Console]::TreatControlCAsInput = $oldControlC }
        if ($stdinStream) { $stdinStream.Dispose() }
        if ($ReadyFile) { Remove-Item -LiteralPath $ReadyFile -ErrorAction SilentlyContinue }
        if ($ReadyFile) { Remove-Item -LiteralPath ($ReadyFile + '.tmp') -ErrorAction SilentlyContinue }
    }
    Write-Host '放映已结束。'
}
