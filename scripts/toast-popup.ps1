param(
    [Parameter(Mandatory = $true)]
    [string]$DataPath,
    [switch]$DebugLog
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $DataPath)) { exit 0 }

Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName PresentationCore
Add-Type -AssemblyName WindowsBase

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class AgyWin32 {
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public delegate void WinEventDelegate(
        IntPtr hWinEventHook, uint eventType, IntPtr hwnd,
        int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

    public const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
    public const uint WINEVENT_OUTOFCONTEXT = 0x0000;
    public const uint WINEVENT_SKIPOWNPROCESS = 0x0002;
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOZORDER = 0x0004;
    public const uint SWP_NOACTIVATE = 0x0010;
    public const uint SWP_ASYNCWINDOWPOS = 0x4000;

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern uint GetDpiForWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern IntPtr SetWinEventHook(
        uint eventMin, uint eventMax, IntPtr hmodWinEventProc,
        WinEventDelegate lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

    [DllImport("user32.dll")]
    public static extern bool UnhookWinEvent(IntPtr hWinEventHook);

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr WindowFromPoint(POINT Point);

    [DllImport("user32.dll")]
    public static extern IntPtr GetDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    public static extern uint GetPixel(IntPtr hdc, int nXPos, int nYPos);

    [DllImport("user32.dll")]
    public static extern int GetSystemMetrics(int nIndex);

    // Sample safe top-titlebar and bottom-left Antigravity chrome pixels (never under bottom-right popup)
    // and verify WindowFromPoint belongs to Antigravity's PID so overlapping windows never cause false flips.
    public static int DetectWindowThemeDark(IntPtr hWnd) {
        if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd) || IsIconic(hWnd)) return -1;
        RECT r;
        if (!GetWindowRect(hWnd, out r)) return -1;
        int w = r.Right - r.Left;
        int h = r.Bottom - r.Top;
        if (w < 300 || h < 200) return -1;

        uint agyPid;
        GetWindowThreadProcessId(hWnd, out agyPid);
        if (agyPid == 0) return -1;

        IntPtr hdc = GetDC(IntPtr.Zero);
        if (hdc == IntPtr.Zero) return -1;
        try {
            int[,] pts = new int[,] {
                { r.Left + 24, r.Top + 16 },
                { r.Left + 96, r.Top + 16 },
                { r.Left + w / 2, r.Top + 16 },
                { r.Right - 190, r.Top + 16 },
                { r.Left + 24, r.Bottom - 24 }
            };
            double[] lums = new double[pts.GetLength(0)];
            int valid = 0;
            for (int i = 0; i < pts.GetLength(0); i++) {
                int px = pts[i, 0];
                int py = pts[i, 1];
                POINT pt; pt.X = px; pt.Y = py;
                IntPtr hit = WindowFromPoint(pt);
                if (hit == IntPtr.Zero) continue;
                uint hitPid;
                GetWindowThreadProcessId(hit, out hitPid);
                if (hitPid != agyPid) continue;

                uint c = GetPixel(hdc, px, py);
                if (c == 0xFFFFFFFF) continue;
                int red = (int)(c & 0xFF);
                int green = (int)((c >> 8) & 0xFF);
                int blue = (int)((c >> 16) & 0xFF);
                lums[valid++] = 0.299 * red + 0.587 * green + 0.114 * blue;
            }
            if (valid < 1) return -1;
            Array.Sort(lums, 0, valid);
            double median = lums[valid / 2];
            return median < 128.0 ? 1 : 0;
        } finally {
            ReleaseDC(IntPtr.Zero, hdc);
        }
    }
}

public sealed class AgyPositionTracker : IDisposable {
    private IntPtr _agyHwnd;
    private IntPtr _myHwnd;
    private IntPtr _hook;
    private AgyWin32.WinEventDelegate _cb;
    public volatile bool IsDragging = false;
    public int InsetRightPx = 16;
    public int InsetBottomPx = 16;

    public void Attach(IntPtr agyHwnd, IntPtr myHwnd, int insetRightPx, int insetBottomPx) {
        _agyHwnd = agyHwnd;
        _myHwnd = myHwnd;
        InsetRightPx = insetRightPx;
        InsetBottomPx = insetBottomPx;
        if (_agyHwnd == IntPtr.Zero || _myHwnd == IntPtr.Zero) return;

        uint pid;
        AgyWin32.GetWindowThreadProcessId(_agyHwnd, out pid);
        if (pid == 0) return;

        _cb = new AgyWin32.WinEventDelegate(OnLocationChanged);
        _hook = AgyWin32.SetWinEventHook(
            AgyWin32.EVENT_OBJECT_LOCATIONCHANGE,
            AgyWin32.EVENT_OBJECT_LOCATIONCHANGE,
            IntPtr.Zero,
            _cb,
            pid,
            0,
            AgyWin32.WINEVENT_OUTOFCONTEXT | AgyWin32.WINEVENT_SKIPOWNPROCESS
        );
        SyncNow();
    }

    public void CaptureInsetFromCurrent() {
        if (_agyHwnd == IntPtr.Zero || _myHwnd == IntPtr.Zero) return;
        AgyWin32.RECT ar, mr;
        if (!AgyWin32.GetWindowRect(_agyHwnd, out ar)) return;
        if (!AgyWin32.GetWindowRect(_myHwnd, out mr)) return;
        InsetRightPx = ar.Right - mr.Right;
        InsetBottomPx = ar.Bottom - mr.Bottom;
    }

    public void SyncNow() {
        if (IsDragging || _agyHwnd == IntPtr.Zero || _myHwnd == IntPtr.Zero) return;
        if (!AgyWin32.IsWindow(_agyHwnd) || AgyWin32.IsIconic(_agyHwnd)) return;

        AgyWin32.RECT ar, mr;
        if (!AgyWin32.GetWindowRect(_agyHwnd, out ar)) return;
        if (ar.Right < -10000 || ar.Bottom < -10000) return; // Windows minimized sentinel
        if (!AgyWin32.GetWindowRect(_myHwnd, out mr)) return;

        int mw = mr.Right - mr.Left;
        int mh = mr.Bottom - mr.Top;
        if (mw <= 0 || mh <= 0) return;

        // Stay rigidly anchored to Antigravity's corner even when the main window is dragged partially off-screen
        int targetX = ar.Right - InsetRightPx - mw;
        int targetY = ar.Bottom - InsetBottomPx - mh;

        if (targetX != mr.Left || targetY != mr.Top) {
            AgyWin32.SetWindowPos(
                _myHwnd, IntPtr.Zero, targetX, targetY, 0, 0,
                AgyWin32.SWP_NOSIZE | AgyWin32.SWP_NOZORDER | AgyWin32.SWP_NOACTIVATE
            );
        }
    }

    private void OnLocationChanged(
        IntPtr hWinEventHook, uint eventType, IntPtr hwnd,
        int idObject, int idChild, uint dwEventThread, uint dwmsEventTime) {
        if (idObject != 0 || hwnd != _agyHwnd) return;
        SyncNow();
    }

    public void Dispose() {
        if (_hook != IntPtr.Zero) {
            AgyWin32.UnhookWinEvent(_hook);
            _hook = IntPtr.Zero;
        }
        _cb = null;
    }
}
"@ -ErrorAction SilentlyContinue

$jsonRaw = [System.IO.File]::ReadAllText($DataPath, [System.Text.Encoding]::UTF8)
$data = $jsonRaw | ConvertFrom-Json

# Singleton mutex so only one floating toast exists at a time
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\AntigravityChangelogToastWindow', [ref]$createdNew)
if (-not $createdNew) { exit 0 }

$tracker = $null
try {
    $releases = @($data.releases)
    $newModels = @()
    if ($data.newModels) { $newModels = @($data.newModels) }
    $proxyHealth = $data.proxyHealth
    # Pin core script strictly to this plugin's own scripts directory (never trust arbitrary paths from JSON)
    $coreScriptPath = Join-Path $PSScriptRoot 'changelog-core.mjs'
    $nodeExePath = if ($data.nodeExePath -and ([string]$data.nodeExePath -match '(?i)node\.exe$') -and (Test-Path -LiteralPath ([string]$data.nodeExePath))) {
        [string]$data.nodeExePath
    } else {
        $nc = Get-Command node -ErrorAction SilentlyContinue
        if ($nc) { $nc.Source } elseif (Test-Path 'C:\Program Files\nodejs\node.exe') { 'C:\Program Files\nodejs\node.exe' } else { 'node' }
    }
    function Open-SafeHttpsUrl([string]$u) {
        if ($u -and ($u -match '^https://[^\s"<>]+$')) {
            Start-Process $u
        }
    }
    $kind = if ($data.kind) { [string]$data.kind } else { 'app_update' }

    $impTotal = 0
    $fixTotal = 0
    foreach ($r in $releases) {
        if ($r.improvements) { $impTotal += @($r.improvements).Count }
        if ($r.fixes) { $fixTotal += @($r.fixes).Count }
    }

    $fromVer = [string]$data.fromVersion
    $toVer = [string]$data.toVersion
    $rangeText = "v$fromVer → v$toVer"

    if ($kind -eq 'proxy_alert') {
        $titleText = '检测到代理补丁缺失'
        $subText = if ($proxyHealth -and $proxyHealth.summary) { [string]$proxyHealth.summary } else { '客户端更新后 version.dll 或 config.json 异常，建议立即修复' }
    } elseif ($kind -eq 'pre_update') {
        $titleText = "官网已发布新版本 v$toVer"
        $subText = "本机当前 v$fromVer · 点击抢先预览中文更新摘要"
    } elseif ($kind -eq 'model_launch' -and $newModels.Count -gt 0) {
        $firstM = $newModels[0]
        $titleText = "新模型上线 · $($firstM.name)"
        $subText = if ($newModels.Count -gt 1) { "官网共发布 $($newModels.Count) 个新模型（$($firstM.date)）" } else { "发布日期：$($firstM.date) · 点击查看中文介绍" }
    } elseif ($kind -eq 'combined' -and $newModels.Count -gt 0) {
        $titleText = "Antigravity 更新至 v$toVer + 新模型上线"
        $subText = "$rangeText · 新模型 $($newModels[0].name)"
    } else {
        $titleText = "Antigravity 已更新至 v$toVer"
        if ($releases.Count -eq 0) {
            $subText = "官网暂未同步 v$toVer 日志，同步后自动提醒"
        } else {
            $parts = @()
            if ($impTotal -gt 0) { $parts += "+$impTotal 项改进" }
            if ($fixTotal -gt 0) { $parts += "$fixTotal 项修复" }
            $statStr = if ($parts.Count -gt 0) { $parts -join ' · ' } else { "$($releases.Count) 个版本变更" }
            $subText = "$rangeText · $statStr"
        }
    }

    $proxyNeedsRepair = ($proxyHealth -and $proxyHealth.supported -and $proxyHealth.needsRepair)
    $proxyBannerText = if ($proxyNeedsRepair) { "⚠ 检测到代理补丁异常：$($proxyHealth.summary)" } else { '' }

    function Find-AntigravityHwnd {
        try {
            $procs = Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero }
            foreach ($p in $procs) {
                if ([AgyWin32]::IsWindow($p.MainWindowHandle) -and [AgyWin32]::IsWindowVisible($p.MainWindowHandle)) {
                    return $p.MainWindowHandle
                }
            }
        } catch { }
        return [IntPtr]::Zero
    }

    $script:agyHwnd = Find-AntigravityHwnd

    # Theme helpers: support live switching when user toggles Antigravity Light/Dark theme
    $themeSnapPath = Join-Path (Split-Path -Parent $DataPath) 'theme-snapshot.json'
    $script:lastSnapTicks = [long]0

    function Read-ThemeSnapshot {
        if (-not (Test-Path -LiteralPath $themeSnapPath)) { return $null }
        try {
            $fi = Get-Item -LiteralPath $themeSnapPath -ErrorAction Stop
            $script:lastSnapTicks = $fi.LastWriteTimeUtc.Ticks
            return ([System.IO.File]::ReadAllText($themeSnapPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json)
        } catch { return $null }
    }

    function Pick-Hex([string]$val, [string]$fallback) {
        if ($val -match '^#([0-9a-fA-F]{6})$') { return "#FF$($Matches[1].ToUpperInvariant())" }
        return $fallback
    }

    function Get-ThemePalette([bool]$dark, $snap) {
        $pal = if ($dark) {
            @{
                Bg          = '#FF1E2227'
                Card        = '#FF23272E'
                Border      = '#FF323840'
                Divider     = '#FF2E343D'
                Text        = '#FFD7DAE0'
                Muted       = '#FFA2A9B4'
                Subtle      = '#FF7D8590'
                Accent      = '#FF5AA2FF'
                Dot         = '#FF5AA2FF'
                BtnBg       = '#FF5AA2FF'
                BtnHover    = '#FF74B2FF'
                BtnFg       = '#FF0B1220'
                SubBtnBg    = '#FF2C313A'
                SubBtnHover = '#FF363C47'
                SubBtnFg    = '#FFD7DAE0'
                IconHover   = '#FF2C313A'
                SegBg       = '#FF181B20'
                ImpBg       = '#243DDC97'
                ImpFg       = '#FF3DDC97'
                ChangeBg    = '#265AA2FF'
                DigestBg    = '#175AA2FF'
                FixBg       = '#24F5B454'
                FixFg       = '#FFF5B454'
                ScrollThumb = '#FF454C58'
                ScrollHover = '#FF5C6575'
                ShadowOp    = '0.45'
            }
        } else {
            @{
                Bg          = '#FFFFFFFF'
                Card        = '#FFF6F7F9'
                Border      = '#FFD0D7DE'
                Divider     = '#FFE3E6EA'
                Text        = '#FF1F2328'
                Muted       = '#FF59636E'
                Subtle      = '#FF818B98'
                Accent      = '#FF2A78D6'
                Dot         = '#FF2A78D6'
                BtnBg       = '#FF2A78D6'
                BtnHover    = '#FF2366B8'
                BtnFg       = '#FFFFFFFF'
                SubBtnBg    = '#FFEEF0F3'
                SubBtnHover = '#FFE3E6EA'
                SubBtnFg    = '#FF1F2328'
                IconHover   = '#FFEEF0F3'
                SegBg       = '#FFEEF0F3'
                ImpBg       = '#201A7F5A'
                ImpFg       = '#FF1A7F5A'
                ChangeBg    = '#1E2A78D6'
                DigestBg    = '#102A78D6'
                FixBg       = '#20B45309'
                FixFg       = '#FFB45309'
                ScrollThumb = '#FFC5CCD6'
                ScrollHover = '#FF9AA4B2'
                ShadowOp    = '0.18'
            }
        }
        $snapMatches = ($snap -and (($dark -and $snap.theme -eq 'dark') -or ((-not $dark) -and $snap.theme -eq 'light')))
        if ($snapMatches -and $snap.variables) {
            $v = $snap.variables
            if ($v.'--color-background-primary')   { $pal.Bg      = Pick-Hex $v.'--color-background-primary'   $pal.Bg }
            if ($v.'--color-background-secondary') { $pal.Card    = Pick-Hex $v.'--color-background-secondary' $pal.Card }
            if ($v.'--color-background-tertiary')  { $pal.SubBtnBg= Pick-Hex $v.'--color-background-tertiary'  $pal.SubBtnBg }
            if ($v.'--color-border-primary')       { $pal.Border  = Pick-Hex $v.'--color-border-primary'       $pal.Border }
            if ($v.'--color-text-primary')         { $pal.Text    = Pick-Hex $v.'--color-text-primary'         $pal.Text }
            if ($v.'--color-text-secondary')       { $pal.Muted   = Pick-Hex $v.'--color-text-secondary'       $pal.Muted }
            if ($v.'--color-text-tertiary')        { $pal.Subtle  = Pick-Hex $v.'--color-text-tertiary'        $pal.Subtle }
        }
        return $pal
    }

    $themeSnap = Read-ThemeSnapshot
    $sampledInit = [AgyWin32]::DetectWindowThemeDark($script:agyHwnd)
    $script:isDark = $true
    $themeSource = 'default'
    if ($sampledInit -ge 0) {
        $script:isDark = ($sampledInit -eq 1)
        $snapMatchesInit = ($themeSnap -and (($script:isDark -and $themeSnap.theme -eq 'dark') -or ((-not $script:isDark) -and $themeSnap.theme -eq 'light')))
        $themeSource = if ($snapMatchesInit) { 'mcp-host+pixel' } else { 'window-pixel' }
    } elseif ($themeSnap -and ($themeSnap.theme -eq 'dark' -or $themeSnap.theme -eq 'light')) {
        $script:isDark = ($themeSnap.theme -eq 'dark')
        $themeSource = 'mcp-host'
    } else {
        try {
            $regTheme = Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -Name 'AppsUseLightTheme' -ErrorAction Stop
            $script:isDark = ($regTheme.AppsUseLightTheme -ne 1)
            $themeSource = 'windows-reg'
        } catch { }
    }
    $script:C = Get-ThemePalette $script:isDark $themeSnap
    $C = $script:C

    function New-Brush([string]$hex) {
        $b = ([System.Windows.Media.BrushConverter]::new()).ConvertFromString($hex)
        if ($b -and $b.CanFreeze) { $b.Freeze() }
        return $b
    }

    $TOAST_W  = 396
    $DETAIL_W = 500
    $DETAIL_H = 580

    [xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        WindowStyle="None"
        AllowsTransparency="True"
        Background="Transparent"
        ShowInTaskbar="False"
        ShowActivated="False"
        WindowStartupLocation="Manual"
        SizeToContent="Height"
        Topmost="False"
        ResizeMode="NoResize"
        Width="$TOAST_W"
        Opacity="0"
        UseLayoutRounding="True"
        SnapsToDevicePixels="True"
        TextOptions.TextFormattingMode="Display"
        TextOptions.TextRenderingMode="ClearType"
        Title="Antigravity 更新提醒">
  <Window.Resources>
    <SolidColorBrush x:Key="BgBrush" Color="$($C.Bg)"/>
    <SolidColorBrush x:Key="BorderBrush" Color="$($C.Border)"/>
    <SolidColorBrush x:Key="DividerBrush" Color="$($C.Divider)"/>
    <SolidColorBrush x:Key="TextBrush" Color="$($C.Text)"/>
    <SolidColorBrush x:Key="MutedBrush" Color="$($C.Muted)"/>
    <SolidColorBrush x:Key="SubtleBrush" Color="$($C.Subtle)"/>
    <SolidColorBrush x:Key="AccentBrush" Color="$($C.Accent)"/>
    <SolidColorBrush x:Key="DotBrush" Color="$($C.Dot)"/>
    <SolidColorBrush x:Key="BtnBgBrush" Color="$($C.BtnBg)"/>
    <SolidColorBrush x:Key="BtnHoverBrush" Color="$($C.BtnHover)"/>
    <SolidColorBrush x:Key="BtnFgBrush" Color="$($C.BtnFg)"/>
    <SolidColorBrush x:Key="SubBtnBgBrush" Color="$($C.SubBtnBg)"/>
    <SolidColorBrush x:Key="SubBtnHoverBrush" Color="$($C.SubBtnHover)"/>
    <SolidColorBrush x:Key="SubBtnFgBrush" Color="$($C.SubBtnFg)"/>
    <SolidColorBrush x:Key="IconHoverBrush" Color="$($C.IconHover)"/>
    <SolidColorBrush x:Key="SegBgBrush" Color="$($C.SegBg)"/>
    <SolidColorBrush x:Key="DigestBgBrush" Color="$($C.DigestBg)"/>
    <SolidColorBrush x:Key="FixBgBrush" Color="$($C.FixBg)"/>
    <SolidColorBrush x:Key="FixFgBrush" Color="$($C.FixFg)"/>
    <SolidColorBrush x:Key="ImpFgBrush" Color="$($C.ImpFg)"/>
    <SolidColorBrush x:Key="ScrollThumbBrush" Color="$($C.ScrollThumb)"/>
    <SolidColorBrush x:Key="ScrollHoverBrush" Color="$($C.ScrollHover)"/>

    <Style x:Key="PrimaryBtn" TargetType="Button">
      <Setter Property="Background" Value="{DynamicResource BtnBgBrush}"/>
      <Setter Property="Foreground" Value="{DynamicResource BtnFgBrush}"/>
      <Setter Property="FontFamily" Value="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="MinHeight" Value="30"/>
      <Setter Property="Padding" Value="14,5"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="7" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center" RecognizesAccessKey="False"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="{DynamicResource BtnHoverBrush}"/>
              </Trigger>
              <Trigger Property="IsPressed" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="SubtleBtn" TargetType="Button">
      <Setter Property="Background" Value="{DynamicResource SubBtnBgBrush}"/>
      <Setter Property="Foreground" Value="{DynamicResource SubBtnFgBrush}"/>
      <Setter Property="FontFamily" Value="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"/>
      <Setter Property="FontSize" Value="12.5"/>
      <Setter Property="MinHeight" Value="30"/>
      <Setter Property="Padding" Value="12,5"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="7" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center" RecognizesAccessKey="False"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="{DynamicResource SubBtnHoverBrush}"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="SegBtn" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Foreground" Value="{DynamicResource SubtleBrush}"/>
      <Setter Property="FontFamily" Value="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="MinHeight" Value="24"/>
      <Setter Property="Padding" Value="10,3"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="5" Padding="{TemplateBinding Padding}">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Opacity" Value="0.88"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="IconBtn" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Foreground" Value="{DynamicResource SubtleBrush}"/>
      <Setter Property="Width" Value="26"/>
      <Setter Property="Height" Value="26"/>
      <Setter Property="FontSize" Value="15"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="bd" Background="{TemplateBinding Background}" CornerRadius="6">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center" Margin="0,-1,0,0"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="bd" Property="Background" Value="{DynamicResource IconHoverBrush}"/>
                <Setter Property="Foreground" Value="{DynamicResource TextBrush}"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style x:Key="LinkBtn" TargetType="Button">
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Foreground" Value="{DynamicResource AccentBrush}"/>
      <Setter Property="FontFamily" Value="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="BorderThickness" Value="0"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <TextBlock x:Name="txt" Text="{TemplateBinding Content}" Foreground="{TemplateBinding Foreground}"
                       FontFamily="{TemplateBinding FontFamily}" FontSize="{TemplateBinding FontSize}" FontWeight="{TemplateBinding FontWeight}"/>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="txt" Property="TextDecorations" Value="Underline"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>

    <Style TargetType="{x:Type ScrollBar}">
      <Setter Property="Width" Value="7"/>
      <Setter Property="MinWidth" Value="7"/>
      <Setter Property="Background" Value="Transparent"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="{x:Type ScrollBar}">
            <Grid Background="Transparent" Margin="1,4,1,4">
              <Track x:Name="PART_Track" IsDirectionReversed="True">
                <Track.Thumb>
                  <Thumb>
                    <Thumb.Template>
                      <ControlTemplate TargetType="Thumb">
                        <Border x:Name="thumbBd" Background="{DynamicResource ScrollThumbBrush}" CornerRadius="3.5" Margin="0.5,0"/>
                        <ControlTemplate.Triggers>
                          <Trigger Property="IsMouseOver" Value="True">
                            <Setter TargetName="thumbBd" Property="Background" Value="{DynamicResource ScrollHoverBrush}"/>
                          </Trigger>
                        </ControlTemplate.Triggers>
                      </ControlTemplate>
                    </Thumb.Template>
                  </Thumb>
                </Track.Thumb>
              </Track>
            </Grid>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>

  <Border x:Name="RootBorder" Margin="12" CornerRadius="12" BorderThickness="1"
          Background="{DynamicResource BgBrush}" BorderBrush="{DynamicResource BorderBrush}">
    <Border.RenderTransform>
      <TranslateTransform x:Name="RootSlide" Y="10"/>
    </Border.RenderTransform>
    <Border.Effect>
      <DropShadowEffect x:Name="RootShadow" BlurRadius="22" ShadowDepth="4" Opacity="$($C.ShadowOp)" Color="#000000"/>
    </Border.Effect>
    <Grid>
      <!-- Stage 1: Compact Toast (Auto-height: zero clipping!) -->
      <StackPanel x:Name="ToastView" Margin="16,14,14,14">
        <Grid x:Name="ToastDragBar" Background="Transparent" Cursor="SizeAll">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="Auto"/>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <Ellipse Grid.Column="0" Width="8" Height="8" Fill="{DynamicResource DotBrush}" VerticalAlignment="Center" Margin="0,0,9,0"/>
          <TextBlock Grid.Column="1" x:Name="ToastTitle" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"
                     FontSize="13.5" FontWeight="SemiBold" Foreground="{DynamicResource TextBrush}" VerticalAlignment="Center" TextTrimming="CharacterEllipsis"/>
          <Button Grid.Column="2" x:Name="ToastCloseX" Content="×" Style="{StaticResource IconBtn}"/>
        </Grid>
        <TextBlock x:Name="ToastSub" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI" FontSize="12"
                   Foreground="{DynamicResource MutedBrush}" Margin="17,4,6,8" TextTrimming="CharacterEllipsis"/>
        <Border x:Name="ToastDigestBox" Visibility="Collapsed" Background="{DynamicResource DigestBgBrush}" BorderBrush="{DynamicResource AccentBrush}" BorderThickness="2.5,0,0,0" CornerRadius="5" Padding="9,6,9,6" Margin="17,0,0,10">
          <TextBlock x:Name="ToastDigestText" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI" FontSize="11.5"
                     Foreground="{DynamicResource TextBrush}" TextWrapping="Wrap" LineHeight="17"/>
        </Border>
        <Border x:Name="ToastProxyWarn" Visibility="Collapsed" Background="{DynamicResource FixBgBrush}" CornerRadius="6" Padding="9,5" Margin="17,0,0,10">
          <TextBlock x:Name="ToastProxyWarnText" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI" FontSize="11.5"
                     Foreground="{DynamicResource FixFgBrush}" TextWrapping="Wrap"/>
        </Border>
        <StackPanel Orientation="Horizontal" HorizontalAlignment="Right">
          <Button x:Name="BtnToastRepair" Content="一键修复代理" Visibility="Collapsed" Style="{StaticResource SubtleBtn}" Margin="0,0,8,0"/>
          <Button x:Name="BtnDismiss" Content="稍后" Style="{StaticResource SubtleBtn}" Margin="0,0,8,0"/>
          <Button x:Name="BtnExpand" Content="查看更新详情" Style="{StaticResource PrimaryBtn}"/>
        </StackPanel>
      </StackPanel>

      <!-- Stage 2: Expanded Detail Card (2-row spacious header: zero crowding!) -->
      <Grid x:Name="DetailView" Visibility="Collapsed">
        <Grid.RowDefinitions>
          <RowDefinition Height="Auto"/>
          <RowDefinition Height="*"/>
          <RowDefinition Height="Auto"/>
        </Grid.RowDefinitions>

        <Border Grid.Row="0" x:Name="DetailDragBar" Padding="16,12,12,11" BorderThickness="0,0,0,1" BorderBrush="{DynamicResource DividerBrush}" Cursor="SizeAll" Background="Transparent">
          <StackPanel>
            <Grid>
              <Grid.ColumnDefinitions>
                <ColumnDefinition Width="Auto"/>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
              </Grid.ColumnDefinitions>
              <Ellipse Grid.Column="0" Width="8" Height="8" Fill="{DynamicResource DotBrush}" VerticalAlignment="Center" Margin="0,0,9,0"/>
              <TextBlock Grid.Column="1" x:Name="DetailTitle" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"
                         FontSize="14" FontWeight="SemiBold" Foreground="{DynamicResource TextBrush}" VerticalAlignment="Center" TextTrimming="CharacterEllipsis"/>
              <StackPanel Grid.Column="2" Orientation="Horizontal" VerticalAlignment="Center">
                <Button x:Name="BtnCollapse" Content="收起" Style="{StaticResource SubtleBtn}" MinHeight="26" Padding="10,3" FontSize="12" Margin="8,0,4,0"/>
                <Button x:Name="DetailCloseX" Content="×" Style="{StaticResource IconBtn}"/>
              </StackPanel>
            </Grid>
            <Grid Margin="17,8,0,0">
              <Grid.ColumnDefinitions>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
              </Grid.ColumnDefinitions>
              <TextBlock Grid.Column="0" x:Name="DetailSub" FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"
                         FontSize="11.5" Foreground="{DynamicResource SubtleBrush}" VerticalAlignment="Center" TextTrimming="CharacterEllipsis"/>
              <Border Grid.Column="1" Background="{DynamicResource SegBgBrush}" CornerRadius="7" Padding="2" BorderThickness="1" BorderBrush="{DynamicResource DividerBrush}">
                <StackPanel Orientation="Horizontal">
                  <Button x:Name="BtnLangZh" Content="中文" Style="{StaticResource SegBtn}"/>
                  <Button x:Name="BtnLangBi" Content="双语" Style="{StaticResource SegBtn}"/>
                  <Button x:Name="BtnLangEn" Content="原文" Style="{StaticResource SegBtn}"/>
                </StackPanel>
              </Border>
            </Grid>
          </StackPanel>
        </Border>

        <ScrollViewer x:Name="DetailScroll" Grid.Row="1" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled" Padding="14,12,8,12">
          <StackPanel x:Name="ReleasesPanel" Margin="0,0,6,0"/>
        </ScrollViewer>

        <Border Grid.Row="2" Padding="14,9,14,9" BorderThickness="0,1,0,0" BorderBrush="{DynamicResource DividerBrush}">
          <Grid>
            <Grid.ColumnDefinitions>
              <ColumnDefinition Width="*"/>
              <ColumnDefinition Width="Auto"/>
            </Grid.ColumnDefinitions>
            <StackPanel Grid.Column="0" Orientation="Horizontal" VerticalAlignment="Center">
              <Ellipse x:Name="ProxyDot" Width="7" Height="7" Fill="{DynamicResource ImpFgBrush}" VerticalAlignment="Center" Margin="0,0,6,0"/>
              <TextBlock x:Name="ProxyStatusText" Text="代理补丁检测中..." FontFamily="Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI"
                         FontSize="11.5" Foreground="{DynamicResource SubtleBrush}" VerticalAlignment="Center" TextTrimming="CharacterEllipsis"/>
            </StackPanel>
            <StackPanel Grid.Column="1" Orientation="Horizontal" VerticalAlignment="Center" Margin="8,0,0,0">
              <Button x:Name="BtnDetailProxy" Content="代理体检" Style="{StaticResource LinkBtn}" Margin="0,0,12,0" VerticalAlignment="Center"/>
              <Button x:Name="BtnOpenWeb" Content="官网日志 ↗" Style="{StaticResource LinkBtn}" VerticalAlignment="Center"/>
            </StackPanel>
          </Grid>
        </Border>
      </Grid>
    </Grid>
  </Border>
</Window>
"@

    $reader = New-Object System.Xml.XmlNodeReader $xaml
    $win = [Windows.Markup.XamlReader]::Load($reader)

    $ToastView     = $win.FindName('ToastView')
    $DetailView    = $win.FindName('DetailView')
    $ToastTitle    = $win.FindName('ToastTitle')
    $ToastSub      = $win.FindName('ToastSub')
    $DetailTitle   = $win.FindName('DetailTitle')
    $DetailSub     = $win.FindName('DetailSub')
    $ReleasesPanel = $win.FindName('ReleasesPanel')
    $ToastDragBar  = $win.FindName('ToastDragBar')
    $DetailDragBar = $win.FindName('DetailDragBar')
    $ToastCloseX   = $win.FindName('ToastCloseX')
    $DetailCloseX  = $win.FindName('DetailCloseX')
    $BtnDismiss    = $win.FindName('BtnDismiss')
    $BtnExpand     = $win.FindName('BtnExpand')
    $BtnCollapse   = $win.FindName('BtnCollapse')
    $BtnOpenWeb    = $win.FindName('BtnOpenWeb')
    $BtnLangZh     = $win.FindName('BtnLangZh')
    $BtnLangBi     = $win.FindName('BtnLangBi')
    $BtnLangEn     = $win.FindName('BtnLangEn')
    $RootSlide          = $win.FindName('RootSlide')
    $RootShadow         = $win.FindName('RootShadow')
    $DetailScroll       = $win.FindName('DetailScroll')
    $ToastProxyWarn     = $win.FindName('ToastProxyWarn')
    $ToastProxyWarnText = $win.FindName('ToastProxyWarnText')
    $ToastDigestBox     = $win.FindName('ToastDigestBox')
    $ToastDigestText    = $win.FindName('ToastDigestText')
    $BtnToastRepair     = $win.FindName('BtnToastRepair')
    $ProxyDot           = $win.FindName('ProxyDot')
    $ProxyStatusText    = $win.FindName('ProxyStatusText')
    $BtnDetailProxy     = $win.FindName('BtnDetailProxy')

    $ToastTitle.Text  = $titleText
    $ToastSub.Text    = $subText
    $DetailTitle.Text = $titleText
    $DetailSub.Text   = if ($kind -eq 'model_launch') { '官网模型发布动态 · 对齐官网简体中文词典' } elseif ($kind -eq 'proxy_alert') { '代理补丁体检 · 客户端更新守护' } else { "$rangeText · 对齐官网简体中文词典" }
    if ($kind -eq 'proxy_alert' -and $releases.Count -eq 0 -and $newModels.Count -eq 0) {
        $BtnExpand.Visibility = 'Collapsed'
    }

    # Show top 2 core digest highlights right in Stage 1 compact toast
    if ($releases.Count -gt 0 -and $releases[0].digest -and $releases[0].digest.items) {
        $previewLeads = @()
        foreach ($di in @($releases[0].digest.items)) {
            $lbl = if ($di.lead) { [string]$di.lead } else { [string]$di.body }
            if ($lbl) {
                if ($lbl.Length -gt 24) { $lbl = $lbl.Substring(0, 23) + '…' }
                $previewLeads += "⚡ [$($di.tag)] $lbl"
            }
            if ($previewLeads.Count -ge 2) { break }
        }
        if ($previewLeads.Count -gt 0) {
            $ToastDigestText.Text = ($previewLeads -join "`n")
            $ToastDigestBox.Visibility = 'Visible'
        }
    }

    $script:curProxyHealth = $proxyHealth
    function Update-ProxyUi {
        $C = $script:C
        $ph = $script:curProxyHealth
        if (-not $ph -or -not $ph.supported) {
            $ProxyDot.Fill = New-Brush $C.Subtle
            $ProxyStatusText.Text = '按 Esc 关闭 · 左侧栏随时翻阅历史'
            $BtnDetailProxy.Visibility = 'Collapsed'
            $ToastProxyWarn.Visibility = 'Collapsed'
            $BtnToastRepair.Visibility = 'Collapsed'
            return
        }
        if ($ph.healthy) {
            $ProxyDot.Fill = New-Brush $C.ImpFg
            $ProxyStatusText.Text = [string]$ph.summary
            $BtnDetailProxy.Content = '代理体检'
            $ToastProxyWarn.Visibility = 'Collapsed'
            $BtnToastRepair.Visibility = 'Collapsed'
        } elseif ($ph.status -eq 'proxy_down') {
            $ProxyDot.Fill = New-Brush $C.FixFg
            $ProxyStatusText.Text = [string]$ph.summary
            $BtnDetailProxy.Content = '重新体检'
            $ToastProxyWarnText.Text = "⚠ $($ph.summary)"
            $ToastProxyWarn.Visibility = 'Visible'
            $BtnToastRepair.Visibility = 'Collapsed'
        } elseif ($ph.needsRepair -or ((-not $ph.healthy) -and $ph.canRepair)) {
            $ProxyDot.Fill = New-Brush $C.FixFg
            $ProxyStatusText.Text = [string]$ph.summary
            $BtnDetailProxy.Content = '一键修复代理'
            $ToastProxyWarnText.Text = "⚠ $($ph.summary)"
            $ToastProxyWarn.Visibility = 'Visible'
            $BtnToastRepair.Visibility = 'Visible'
        } else {
            $ProxyDot.Fill = New-Brush $C.Subtle
            $ProxyStatusText.Text = [string]$ph.summary
            $BtnDetailProxy.Content = '重新检测'
            $ToastProxyWarn.Visibility = 'Collapsed'
            $BtnToastRepair.Visibility = 'Collapsed'
        }
    }

    function Invoke-ProxyAction([bool]$repair) {
        if (-not $coreScriptPath -or -not (Test-Path -LiteralPath $coreScriptPath)) {
            $ProxyStatusText.Text = '未找到核心体检脚本，请重新加载插件'
            return
        }
        $cmd = if ($repair) { 'proxy-repair' } else { 'proxy-check' }
        $ProxyStatusText.Text = if ($repair) { '正在执行代理补丁修复...' } else { '正在体检代理补丁...' }
        $BtnDetailProxy.IsEnabled = $false
        $BtnToastRepair.IsEnabled = $false
        try {
            # Use explicit UTF-8 StandardOutputEncoding so hidden Task Scheduler (CP936/GBK) never corrupts Chinese JSON
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $nodeExePath
            $psi.Arguments = "`"$coreScriptPath`" $cmd"
            $psi.UseShellExecute = $false
            $psi.CreateNoWindow = $true
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
            $psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8

            $proc = [System.Diagnostics.Process]::Start($psi)
            $stdout = $proc.StandardOutput.ReadToEnd()
            $stderr = $proc.StandardError.ReadToEnd()
            [void]$proc.WaitForExit(25000)

            $joined = [string]$stdout
            $joined = $joined.Trim()
            if (-not $joined) {
                throw "无输出 ($($stderr.Trim()))"
            }
            $parsed = $joined | ConvertFrom-Json
            $ts = Get-Date -Format 'HH:mm:ss'
            if ($repair -and $parsed.health) {
                $script:curProxyHealth = $parsed.health
                Update-ProxyUi
                if ($parsed.summary) { $ProxyStatusText.Text = [string]$parsed.summary }
            } elseif ($parsed.status) {
                $script:curProxyHealth = $parsed
                Update-ProxyUi
                $ProxyStatusText.Text = "$($parsed.summary)（$ts 已体检）"
            } else {
                throw '返回格式异常'
            }
        } catch {
            $msg = $_.Exception.Message
            if ($msg.Length -gt 48) { $msg = $msg.Substring(0, 48) + '…' }
            $ProxyStatusText.Text = "体检异常：$msg"
        } finally {
            $BtnDetailProxy.IsEnabled = $true
            $BtnToastRepair.IsEnabled = $true
        }
    }

    Update-ProxyUi

    $script:isClosing = $false

    # Bind Owner to Antigravity.exe so Z-order, Alt+Tab, minimize, and close follow natively
    if ($script:agyHwnd -ne [IntPtr]::Zero) {
        $helper = New-Object System.Windows.Interop.WindowInteropHelper $win
        $helper.Owner = $script:agyHwnd
    } else {
        $win.Topmost = $true
    }

    # Initial rough placement before HWND exists (tracker snaps exact physical px on SourceInitialized)
    $wa = [System.Windows.SystemParameters]::WorkArea
    $win.Left = $wa.Right - $TOAST_W - 20
    $win.Top  = $wa.Bottom - 150

    $tracker = New-Object AgyPositionTracker

    function Close-Smooth {
        if ($script:isClosing) { return }
        $script:isClosing = $true
        try {
            $anim = New-Object System.Windows.Media.Animation.DoubleAnimation
            $anim.To = 0.0
            $anim.Duration = [System.Windows.Duration]::new([TimeSpan]::FromMilliseconds(130))
            $anim.Add_Completed({ try { $win.Close() } catch { } })
            $win.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $anim)
        } catch {
            $win.Close()
        }
    }

    $defaultMode = 'zh'
    if ($data.settings -and ($data.settings.defaultMode -in @('zh', 'bi', 'en'))) {
        $defaultMode = [string]$data.settings.defaultMode
    }
    $script:langMode = $defaultMode
    function Update-LangButtons {
        $C = $script:C
        foreach ($pair in @(@($BtnLangZh, 'zh'), @($BtnLangBi, 'bi'), @($BtnLangEn, 'en'))) {
            $btn = $pair[0]; $m = $pair[1]
            if ($script:langMode -eq $m) {
                $btn.Background = New-Brush $C.BtnBg
                $btn.Foreground = New-Brush $C.BtnFg
                $btn.FontWeight = 'SemiBold'
            } else {
                $btn.Background = [System.Windows.Media.Brushes]::Transparent
                $btn.Foreground = New-Brush $C.Subtle
                $btn.FontWeight = 'Normal'
            }
        }
    }

    function Render-Releases {
        $C = $script:C
        $ReleasesPanel.Children.Clear()
        $mode = $script:langMode

        # Render new model launches first if present
        foreach ($m in $newModels) {
            $mCard = New-Object System.Windows.Controls.Border
            $mCard.Background = New-Brush $C.Card
            $mCard.BorderBrush = New-Brush $C.Accent
            $mCard.BorderThickness = '1'
            $mCard.CornerRadius = '10'
            $mCard.Padding = '13,11,13,11'
            $mCard.Margin = '0,0,0,10'

            $msp = New-Object System.Windows.Controls.StackPanel
            $mhdr = New-Object System.Windows.Controls.DockPanel

            $mRow = New-Object System.Windows.Controls.StackPanel
            $mRow.Orientation = 'Horizontal'

            $mPill = New-Object System.Windows.Controls.Border
            $mPill.Background = New-Brush $C.ImpBg
            $mPill.CornerRadius = '5'
            $mPill.Padding = '6,1,6,1'
            $mPill.Margin = '0,0,7,0'
            $mPillTxt = New-Object System.Windows.Controls.TextBlock
            $mPillTxt.Text = '新模型上线'
            $mPillTxt.FontSize = 10.5
            $mPillTxt.FontWeight = 'SemiBold'
            $mPillTxt.Foreground = New-Brush $C.ImpFg
            $mPill.Child = $mPillTxt
            [void]$mRow.Children.Add($mPill)

            $mName = New-Object System.Windows.Controls.TextBlock
            $mName.Text = [string]$m.name
            $mName.FontSize = 13.5
            $mName.FontWeight = 'Bold'
            $mName.Foreground = New-Brush $C.Accent
            $mName.VerticalAlignment = 'Center'
            [void]$mRow.Children.Add($mName)

            if ($m.date) {
                $mDate = New-Object System.Windows.Controls.TextBlock
                $mDate.Text = "  $($m.date)"
                $mDate.FontSize = 11.5
                $mDate.Foreground = New-Brush $C.Subtle
                $mDate.VerticalAlignment = 'Center'
                [void]$mRow.Children.Add($mDate)
            }
            [void]$mhdr.Children.Add($mRow)

            $mUrl = if ($m.blogUrl) { [string]$m.blogUrl } else { [string]$m.url }
            if ($mUrl) {
                $mLink = New-Object System.Windows.Controls.Button
                $mLink.Content = '官方公告 ↗'
                $mLink.Style = $win.FindResource('LinkBtn')
                $mLink.HorizontalAlignment = 'Right'
                $mLink.Tag = $mUrl
                $mLink.Add_Click({ param($s, $e) if ($s.Tag) { Open-SafeHttpsUrl ([string]$s.Tag) } })
                [System.Windows.Controls.DockPanel]::SetDock($mLink, 'Right')
                [void]$mhdr.Children.Add($mLink)
            }
            [void]$msp.Children.Add($mhdr)

            if ($m.surfaces -and @($m.surfaces).Count -gt 0) {
                $sfTxt = New-Object System.Windows.Controls.TextBlock
                $sfTxt.Text = '支持平台：' + (@($m.surfaces) -join ' / ')
                $sfTxt.FontSize = 11.5
                $sfTxt.Foreground = New-Brush $C.Subtle
                $sfTxt.Margin = '0,5,0,4'
                [void]$msp.Children.Add($sfTxt)
            }

            if ($mode -eq 'zh' -or $mode -eq 'bi') {
                $mt = New-Object System.Windows.Controls.TextBlock
                $mt.Text = if ($m.zhSummary) { [string]$m.zhSummary } else { [string]$m.summary }
                $mt.TextWrapping = 'Wrap'
                $mt.FontSize = 12.5
                $mt.LineHeight = 19
                $mt.Foreground = New-Brush $C.Text
                $mt.Margin = '0,2,0,4'
                [void]$msp.Children.Add($mt)
            }
            if (($mode -eq 'en' -or $mode -eq 'bi') -and $m.summary) {
                $mt2 = New-Object System.Windows.Controls.TextBlock
                $mt2.Text = [string]$m.summary
                $mt2.TextWrapping = 'Wrap'
                $mt2.FontSize = if ($mode -eq 'bi') { 11.5 } else { 12.5 }
                $mt2.LineHeight = 18
                $mt2.Foreground = New-Brush $(if ($mode -eq 'bi') { $C.Subtle } else { $C.Text })
                $mt2.Margin = '0,1,0,2'
                [void]$msp.Children.Add($mt2)
            }

            $mCard.Child = $msp
            [void]$ReleasesPanel.Children.Add($mCard)
        }

        if ($releases.Count -eq 0 -and $newModels.Count -eq 0) {
            $tb = New-Object System.Windows.Controls.TextBlock
            $tb.Text = "官网暂未发布 v$toVer 的更新日志条目（官网最新为 v$($data.latestSiteVersion)）。后台将自动重试并在同步后再次提醒。"
            $tb.TextWrapping = 'Wrap'
            $tb.Foreground = New-Brush $C.Muted
            $tb.Margin = '4,8,4,8'
            $tb.FontSize = 12.5
            [void]$ReleasesPanel.Children.Add($tb)
            return
        }

        for ($idx = 0; $idx -lt $releases.Count; $idx++) {
            $r = $releases[$idx]
            $card = New-Object System.Windows.Controls.Border
            $card.Background = New-Brush $C.Card
            $card.BorderBrush = New-Brush $C.Divider
            $card.BorderThickness = '1'
            $card.CornerRadius = '10'
            $card.Padding = '13,11,13,11'
            $card.Margin = '0,0,0,10'

            $sp = New-Object System.Windows.Controls.StackPanel

            $hdr = New-Object System.Windows.Controls.DockPanel
            $verRow = New-Object System.Windows.Controls.StackPanel
            $verRow.Orientation = 'Horizontal'

            $verLbl = New-Object System.Windows.Controls.TextBlock
            $verLbl.Text = "v$($r.version)"
            $verLbl.FontSize = 14
            $verLbl.FontWeight = 'Bold'
            $verLbl.Foreground = New-Brush $C.Accent
            $verLbl.VerticalAlignment = 'Center'
            [void]$verRow.Children.Add($verLbl)

            if ($r.date) {
                $dateLbl = New-Object System.Windows.Controls.TextBlock
                $dateLbl.Text = "  $($r.date)"
                $dateLbl.FontSize = 11.5
                $dateLbl.Foreground = New-Brush $C.Subtle
                $dateLbl.VerticalAlignment = 'Center'
                [void]$verRow.Children.Add($dateLbl)
            }
            if ($r.zhSource -eq 'official' -or $r.zhSource -eq 'machine') {
                $srcPill = New-Object System.Windows.Controls.Border
                $srcPill.Background = New-Brush $(if ($r.zhSource -eq 'official') { $C.ImpBg } else { $C.SubBtnBg })
                $srcPill.CornerRadius = '4'
                $srcPill.Padding = '5,1,5,1'
                $srcPill.Margin = '7,0,0,0'
                $srcPill.VerticalAlignment = 'Center'
                $srcTxt = New-Object System.Windows.Controls.TextBlock
                $srcTxt.Text = if ($r.zhSource -eq 'official') { '官方中文' } else { '机翻兜底' }
                $srcTxt.FontSize = 10
                $srcTxt.FontWeight = 'SemiBold'
                $srcTxt.Foreground = New-Brush $(if ($r.zhSource -eq 'official') { $C.ImpFg } else { $C.Subtle })
                $srcPill.Child = $srcTxt
                [void]$verRow.Children.Add($srcPill)
            }
            [void]$hdr.Children.Add($verRow)

            $linkBtn = New-Object System.Windows.Controls.Button
            $linkBtn.Content = '官网原文 ↗'
            $linkBtn.Style = $win.FindResource('LinkBtn')
            $linkBtn.HorizontalAlignment = 'Right'
            $linkBtn.VerticalAlignment = 'Center'
            $linkBtn.Tag = [string]$r.url
            $linkBtn.Add_Click({ param($s, $e) if ($s.Tag) { Open-SafeHttpsUrl ([string]$s.Tag) } })
            [System.Windows.Controls.DockPanel]::SetDock($linkBtn, 'Right')
            [void]$hdr.Children.Add($linkBtn)
            [void]$sp.Children.Add($hdr)

            function Add-TextPair($parent, [string]$zh, [string]$en, [double]$size, [bool]$bold, [string]$fg, [string]$margin) {
                if ($mode -eq 'zh' -or $mode -eq 'bi') {
                    $t = New-Object System.Windows.Controls.TextBlock
                    $t.Text = if ($zh) { $zh } else { $en }
                    $t.TextWrapping = 'Wrap'
                    $t.FontSize = $size
                    $t.FontFamily = 'Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI'
                    $t.LineHeight = [Math]::Round($size * 1.52)
                    if ($bold) { $t.FontWeight = 'SemiBold' }
                    $t.Foreground = New-Brush $fg
                    $t.Margin = $margin
                    [void]$parent.Children.Add($t)
                }
                if ($mode -eq 'en' -or $mode -eq 'bi') {
                    if ($en) {
                        $t2 = New-Object System.Windows.Controls.TextBlock
                        $t2.Text = $en
                        $t2.TextWrapping = 'Wrap'
                        $t2.FontSize = if ($mode -eq 'bi') { [Math]::Max(11, $size - 1) } else { $size }
                        $t2.FontFamily = 'Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI'
                        $t2.LineHeight = [Math]::Round($t2.FontSize * 1.48)
                        if ($bold -and $mode -eq 'en') { $t2.FontWeight = 'SemiBold' }
                        $t2.Foreground = New-Brush $(if ($mode -eq 'bi') { $C.Subtle } else { $fg })
                        $t2.Margin = if ($mode -eq 'bi') { '0,1,0,6' } else { $margin }
                        [void]$parent.Children.Add($t2)
                    }
                }
            }

            if ($r.headline -or $r.zhHeadline) {
                Add-TextPair $sp ([string]$r.zhHeadline) ([string]$r.headline) 13 $true $C.Text '0,6,0,4'
            }

            # Prominent Highlighted Digest Box (always visible at top of each release card)
            $dg = $r.digest
            if ($dg -and (($dg.items -and @($dg.items).Count -gt 0) -or $dg.tldr)) {
                $dBox = New-Object System.Windows.Controls.Border
                $dBox.Background = New-Brush $C.DigestBg
                $dBox.BorderBrush = New-Brush $C.Accent
                $dBox.BorderThickness = '3,1,1,1'
                $dBox.CornerRadius = '8'
                $dBox.Padding = '11,9,11,9'
                $dBox.Margin = '0,4,0,8'

                $dSp = New-Object System.Windows.Controls.StackPanel
                $dHdr = New-Object System.Windows.Controls.DockPanel
                $dHdr.Margin = '0,0,0,5'

                $dTitle = New-Object System.Windows.Controls.TextBlock
                $dTitle.Text = '⚡ 本版核心变化'
                $dTitle.FontSize = 12
                $dTitle.FontWeight = 'Bold'
                $dTitle.Foreground = New-Brush $C.Accent
                [void]$dHdr.Children.Add($dTitle)

                $totAll = (@($r.improvements).Count + @($r.fixes).Count + @($r.patches).Count)
                if ($totAll -gt 0) {
                    $dMeta = New-Object System.Windows.Controls.TextBlock
                    $dMeta.Text = "精选 $(@($dg.items).Count) 条 · 共 $totAll 项明细"
                    $dMeta.FontSize = 10.5
                    $dMeta.Foreground = New-Brush $C.Subtle
                    $dMeta.HorizontalAlignment = 'Right'
                    $dMeta.VerticalAlignment = 'Center'
                    [System.Windows.Controls.DockPanel]::SetDock($dMeta, 'Right')
                    [void]$dHdr.Children.Add($dMeta)
                }
                [void]$dSp.Children.Add($dHdr)

                if ($dg.tldr -or $dg.tldrEn) {
                    Add-TextPair $dSp ([string]$dg.tldr) ([string]$dg.tldrEn) 11.8 $false $C.Muted '0,0,0,6'
                }

                foreach ($di in @($dg.items)) {
                    $row = New-Object System.Windows.Controls.DockPanel
                    $row.Margin = '0,2,0,5'

                    $tagWrap = New-Object System.Windows.Controls.StackPanel
                    $tagWrap.Orientation = 'Horizontal'
                    $tagWrap.VerticalAlignment = 'Top'
                    $tagWrap.Margin = '0,2,7,0'

                    $tBg = if ($di.kind -eq 'fix') { $C.FixBg } elseif ($di.kind -eq 'change') { $C.ChangeBg } else { $C.ImpBg }
                    $tFg = if ($di.kind -eq 'fix') { $C.FixFg } elseif ($di.kind -eq 'change') { $C.Accent } else { $C.ImpFg }

                    $tPill = New-Object System.Windows.Controls.Border
                    $tPill.Background = New-Brush $tBg
                    $tPill.CornerRadius = '4'
                    $tPill.Padding = '5,1,5,1'
                    $tTxt = New-Object System.Windows.Controls.TextBlock
                    $tTxt.Text = [string]$di.tag
                    $tTxt.FontSize = 10
                    $tTxt.FontWeight = 'SemiBold'
                    $tTxt.Foreground = New-Brush $tFg
                    $tPill.Child = $tTxt
                    [void]$tagWrap.Children.Add($tPill)

                    if ($di.platformTag) {
                        $wPill = New-Object System.Windows.Controls.Border
                        $wPill.Background = New-Brush $C.SubBtnBg
                        $wPill.CornerRadius = '4'
                        $wPill.Padding = '4,1,4,1'
                        $wPill.Margin = '3,0,0,0'
                        $wTxt = New-Object System.Windows.Controls.TextBlock
                        $wTxt.Text = [string]$di.platformTag
                        $wTxt.FontSize = 9.5
                        $wTxt.FontWeight = 'SemiBold'
                        $wTxt.Foreground = New-Brush $C.Muted
                        $wPill.Child = $wTxt
                        [void]$tagWrap.Children.Add($wPill)
                    }

                    [System.Windows.Controls.DockPanel]::SetDock($tagWrap, 'Left')
                    [void]$row.Children.Add($tagWrap)

                    $txtSp = New-Object System.Windows.Controls.StackPanel
                    if ($mode -eq 'zh' -or $mode -eq 'bi') {
                        $tb = New-Object System.Windows.Controls.TextBlock
                        $tb.TextWrapping = 'Wrap'
                        $tb.FontSize = 12
                        $tb.FontFamily = 'Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI'
                        $tb.LineHeight = 18
                        if ($di.lead) {
                            $runLead = New-Object System.Windows.Documents.Run ([string]$di.lead)
                            $runLead.FontWeight = 'SemiBold'
                            $runLead.Foreground = New-Brush $C.Text
                            [void]$tb.Inlines.Add($runLead)
                            if ($di.body) {
                                $runBody = New-Object System.Windows.Documents.Run (" — " + [string]$di.body)
                                $runBody.Foreground = New-Brush $C.Muted
                                [void]$tb.Inlines.Add($runBody)
                            }
                        } else {
                            $runOnly = New-Object System.Windows.Documents.Run ([string]$di.body)
                            $runOnly.Foreground = New-Brush $C.Text
                            [void]$tb.Inlines.Add($runOnly)
                        }
                        [void]$txtSp.Children.Add($tb)
                    }
                    if (($mode -eq 'en' -or $mode -eq 'bi') -and $di.en) {
                        $tbEn = New-Object System.Windows.Controls.TextBlock
                        $tbEn.Text = [string]$di.en
                        $tbEn.TextWrapping = 'Wrap'
                        $tbEn.FontSize = if ($mode -eq 'bi') { 11 } else { 12 }
                        $tbEn.LineHeight = 17
                        $tbEn.Foreground = New-Brush $(if ($mode -eq 'bi') { $C.Subtle } else { $C.Text })
                        $tbEn.Margin = if ($mode -eq 'bi') { '0,1,0,0' } else { '0' }
                        [void]$txtSp.Children.Add($tbEn)
                    }
                    [void]$row.Children.Add($txtSp)
                    [void]$dSp.Children.Add($row)
                }

                $dBox.Child = $dSp
                [void]$sp.Children.Add($dBox)
            } elseif ($r.summary -or $r.zhSummary) {
                Add-TextPair $sp ([string]$r.zhSummary) ([string]$r.summary) 12 $false $C.Muted '0,0,0,6'
            }

            # Collapsed-by-default Expander for full detailed items
            function Add-Section($parent, [string]$title, $enArr, $zhArr, [string]$pillBg, [string]$pillFg) {
                if (-not $enArr -or @($enArr).Count -eq 0) { return }
                $arr = @($enArr)
                $zArr = @($zhArr)

                $expBorder = New-Object System.Windows.Controls.Border
                $expBorder.Background = New-Brush $C.Bg
                $expBorder.BorderBrush = New-Brush $C.Divider
                $expBorder.BorderThickness = '1'
                $expBorder.CornerRadius = '7'
                $expBorder.Padding = '8,5,8,5'
                $expBorder.Margin = '0,5,0,0'

                $exp = New-Object System.Windows.Controls.Expander
                $exp.IsExpanded = $false
                $exp.Foreground = New-Brush $C.Muted
                $exp.FontFamily = 'Segoe UI Variable Text, Segoe UI, Microsoft YaHei UI'
                $exp.FontSize = 11.5

                $hdrSp = New-Object System.Windows.Controls.StackPanel
                $hdrSp.Orientation = 'Horizontal'
                $hTxt = New-Object System.Windows.Controls.TextBlock
                $hTxt.Text = "查看全部$title"
                $hTxt.FontSize = 11.5
                $hTxt.FontWeight = 'SemiBold'
                $hTxt.Foreground = New-Brush $C.Muted
                $hTxt.VerticalAlignment = 'Center'
                [void]$hdrSp.Children.Add($hTxt)

                $cntPill = New-Object System.Windows.Controls.Border
                $cntPill.Background = New-Brush $pillBg
                $cntPill.CornerRadius = '4'
                $cntPill.Padding = '6,1,6,1'
                $cntPill.Margin = '7,0,0,0'
                $cntTxt = New-Object System.Windows.Controls.TextBlock
                $cntTxt.Text = "$($arr.Count) 项"
                $cntTxt.FontSize = 10.5
                $cntTxt.FontWeight = 'SemiBold'
                $cntTxt.Foreground = New-Brush $pillFg
                $cntPill.Child = $cntTxt
                [void]$hdrSp.Children.Add($cntPill)

                $exp.Header = $hdrSp

                $itemsSp = New-Object System.Windows.Controls.StackPanel
                $itemsSp.Margin = '4,7,0,2'
                for ($i = 0; $i -lt $arr.Count; $i++) {
                    $enItem = [string]$arr[$i]
                    $zhItem = if ($i -lt $zArr.Count -and $zArr[$i]) { [string]$zArr[$i] } else { $enItem }
                    Add-TextPair $itemsSp ("• $zhItem") ("• $enItem") 11.8 $false $C.Text '2,0,0,5'
                }
                $exp.Content = $itemsSp
                $expBorder.Child = $exp
                [void]$parent.Children.Add($expBorder)
            }

            Add-Section $sp '新增与改进' $r.improvements $r.zhImprovements $C.ImpBg $C.ImpFg
            Add-Section $sp '问题修复' $r.fixes $r.zhFixes $C.FixBg $C.FixFg
            Add-Section $sp '补丁' $r.patches $r.zhPatches $C.SubBtnBg $C.Subtle

            $card.Child = $sp
            [void]$ReleasesPanel.Children.Add($card)
        }
    }

    # Auto-dismiss Stage 1 toast according to user preference (0 = never auto-dismiss)
    $autoCloseSec = 60
    if ($data.settings -and $null -ne $data.settings.autoCloseSeconds) {
        $autoCloseSec = [int]$data.settings.autoCloseSeconds
    }
    $dismissTimer = New-Object System.Windows.Threading.DispatcherTimer
    if ($autoCloseSec -gt 0) {
        $dismissTimer.Interval = [TimeSpan]::FromSeconds($autoCloseSec)
        $dismissTimer.Add_Tick({ $dismissTimer.Stop(); Close-Smooth })
        $dismissTimer.Start()
        $win.Add_MouseEnter({ $dismissTimer.Stop() })
    }

    function Apply-LiveTheme([bool]$dark, $snap) {
        $script:isDark = $dark
        $script:C = Get-ThemePalette $dark $snap
        $C = $script:C
        $resMap = @{
            BgBrush          = $C.Bg
            BorderBrush      = $C.Border
            DividerBrush     = $C.Divider
            TextBrush        = $C.Text
            MutedBrush       = $C.Muted
            SubtleBrush      = $C.Subtle
            AccentBrush      = $C.Accent
            DotBrush         = $C.Dot
            BtnBgBrush       = $C.BtnBg
            BtnHoverBrush    = $C.BtnHover
            BtnFgBrush       = $C.BtnFg
            SubBtnBgBrush    = $C.SubBtnBg
            SubBtnHoverBrush = $C.SubBtnHover
            SubBtnFgBrush    = $C.SubBtnFg
            IconHoverBrush   = $C.IconHover
            SegBgBrush       = $C.SegBg
            DigestBgBrush    = $C.DigestBg
            FixBgBrush       = $C.FixBg
            FixFgBrush       = $C.FixFg
            ImpFgBrush       = $C.ImpFg
            ScrollThumbBrush = $C.ScrollThumb
            ScrollHoverBrush = $C.ScrollHover
        }
        foreach ($kv in $resMap.GetEnumerator()) {
            $win.Resources[$kv.Key] = New-Brush $kv.Value
        }
        if ($RootShadow) { $RootShadow.Opacity = [double]$C.ShadowOp }
        Update-ProxyUi
        Update-LangButtons
        if ($DetailView.Visibility -eq 'Visible') {
            $prevOffset = if ($DetailScroll) { $DetailScroll.VerticalOffset } else { 0 }
            Render-Releases
            if ($DetailScroll -and $prevOffset -gt 0) {
                $DetailScroll.ScrollToVerticalOffset($prevOffset)
            }
        }
    }

    # Fast lightweight lifecycle + theme watcher (150ms native pixel check: <0.1ms/tick, near-instant theme sync)
    $aliveTimer = New-Object System.Windows.Threading.DispatcherTimer
    $aliveTimer.Interval = [TimeSpan]::FromMilliseconds(150)
    $aliveTimer.Add_Tick({
        if ($script:agyHwnd -ne [IntPtr]::Zero -and -not [AgyWin32]::IsWindow($script:agyHwnd)) {
            $aliveTimer.Stop()
            $win.Close()
            return
        }
        try {
            $snapUpdated = $false
            $freshSnap = $null
            if (Test-Path -LiteralPath $themeSnapPath) {
                $ticks = (Get-Item -LiteralPath $themeSnapPath -ErrorAction SilentlyContinue).LastWriteTimeUtc.Ticks
                if ($ticks -and $ticks -ne $script:lastSnapTicks) {
                    $freshSnap = Read-ThemeSnapshot
                    $snapUpdated = ($null -ne $freshSnap)
                }
            }
            if ($snapUpdated -and ($freshSnap.theme -eq 'dark' -or $freshSnap.theme -eq 'light')) {
                $nextDark = ($freshSnap.theme -eq 'dark')
                Apply-LiveTheme $nextDark $freshSnap
                return
            }
            if ($script:agyHwnd -ne [IntPtr]::Zero -and -not $tracker.IsDragging) {
                $sampledNow = [AgyWin32]::DetectWindowThemeDark($script:agyHwnd)
                if ($sampledNow -ge 0) {
                    $nextDark = ($sampledNow -eq 1)
                    if ($nextDark -ne $script:isDark) {
                        $snapNow = Read-ThemeSnapshot
                        Apply-LiveTheme $nextDark $snapNow
                    }
                }
            }
        } catch { }
    })
    $aliveTimer.Start()

    function Start-CustomDrag {
        $tracker.IsDragging = $true
        try {
            $win.DragMove()
            $tracker.CaptureInsetFromCurrent()
        } catch { } finally {
            $tracker.IsDragging = $false
        }
    }

    $BtnExpand.Add_Click({
        $dismissTimer.Stop()
        $win.SizeToContent = [System.Windows.SizeToContent]::Manual
        $ToastView.Visibility = 'Collapsed'
        $DetailView.Visibility = 'Visible'
        Update-LangButtons
        Render-Releases
        $win.Width = $DETAIL_W
        $win.Height = $DETAIL_H
        $win.UpdateLayout()
        $tracker.SyncNow()
    })

    $BtnCollapse.Add_Click({
        $DetailView.Visibility = 'Collapsed'
        $ToastView.Visibility = 'Visible'
        $win.Width = $TOAST_W
        $win.SizeToContent = [System.Windows.SizeToContent]::Height
        $win.UpdateLayout()
        $tracker.SyncNow()
    })

    $BtnLangZh.Add_Click({ $script:langMode = 'zh'; Update-LangButtons; Render-Releases })
    $BtnLangBi.Add_Click({ $script:langMode = 'bi'; Update-LangButtons; Render-Releases })
    $BtnLangEn.Add_Click({ $script:langMode = 'en'; Update-LangButtons; Render-Releases })

    $BtnDismiss.Add_Click({ Close-Smooth })
    $ToastCloseX.Add_Click({ Close-Smooth })
    $DetailCloseX.Add_Click({ Close-Smooth })
    $BtnOpenWeb.Add_Click({ Open-SafeHttpsUrl 'https://antigravity.google/docs/changelog?tab=hub' })
    $BtnToastRepair.Add_Click({ $dismissTimer.Stop(); Invoke-ProxyAction $true })
    $BtnDetailProxy.Add_Click({
        $needsRepair = ($script:curProxyHealth -and $script:curProxyHealth.needsRepair)
        Invoke-ProxyAction $needsRepair
    })

    $ToastDragBar.Add_MouseLeftButtonDown({ Start-CustomDrag })
    $DetailDragBar.Add_MouseLeftButtonDown({ Start-CustomDrag })

    $win.Add_KeyDown({
        param($s, $e)
        if ($e.Key -eq [System.Windows.Input.Key]::Escape) { Close-Smooth }
    })

    $logFile = Join-Path (Split-Path -Parent $DataPath) 'toast-debug.log'

    # Attach native C# WinEventHook immediately when HWND is created
    $win.Add_SourceInitialized({
        try {
            $myHwnd = (New-Object System.Windows.Interop.WindowInteropHelper $win).Handle
            $dpi = 96.0
            try {
                $d = [AgyWin32]::GetDpiForWindow($myHwnd)
                if ($d -gt 0) { $dpi = [double]$d }
            } catch { }
            $scale = $dpi / 96.0
            $insetPx = [int][Math]::Round(14.0 * $scale)
            $tracker.Attach($script:agyHwnd, $myHwnd, $insetPx, $insetPx)
        } catch { }
    })

    # Re-snap whenever WPF auto-resizes (e.g. SizeToContent layout pass)
    $win.Add_SizeChanged({ $tracker.SyncNow() })

    # Override STARTF_USESHOWWINDOW=SW_HIDE + play subtle slide-in animation
    $showTimer = New-Object System.Windows.Threading.DispatcherTimer
    $showTimer.Interval = [TimeSpan]::FromMilliseconds(50)
    $showTimer.Add_Tick({
        $showTimer.Stop()
        try {
            $hwnd = (New-Object System.Windows.Interop.WindowInteropHelper $win).Handle
            $tracker.SyncNow()
            if ($hwnd -ne [IntPtr]::Zero) {
                [void][AgyWin32]::ShowWindow($hwnd, 4) # SW_SHOWNOACTIVATE
            }
            $ease = New-Object System.Windows.Media.Animation.CubicEase
            $ease.EasingMode = [System.Windows.Media.Animation.EasingMode]::EaseOut

            $fade = New-Object System.Windows.Media.Animation.DoubleAnimation(0.0, 1.0, [System.Windows.Duration]::new([TimeSpan]::FromMilliseconds(160)))
            $fade.EasingFunction = $ease
            $win.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $fade)

            $slide = New-Object System.Windows.Media.Animation.DoubleAnimation(10.0, 0.0, [System.Windows.Duration]::new([TimeSpan]::FromMilliseconds(180)))
            $slide.EasingFunction = $ease
            $RootSlide.BeginAnimation([System.Windows.Media.TranslateTransform]::YProperty, $slide)
        } catch { }
    })
    $showTimer.Start()

    $win.Add_ContentRendered({
        try {
            $tracker.SyncNow()
            if ($DebugLog) {
                $info = "$(Get-Date -Format 'HH:mm:ss') RENDERED Theme=$(if($script:isDark){'dark'}else{'light'})($themeSource) Owner=$($script:agyHwnd) Left=$([Math]::Round($win.Left)) Top=$([Math]::Round($win.Top)) W=$([Math]::Round($win.ActualWidth)) H=$([Math]::Round($win.ActualHeight)) Vis=$($win.IsVisible)"
                [System.IO.File]::WriteAllText($logFile, $info + "`r`n", [System.Text.Encoding]::UTF8)
            }
        } catch { }
    })

    [void]$win.ShowDialog()
} catch {
    try {
        $logFile = Join-Path (Split-Path -Parent $DataPath) 'toast-debug.log'
        [System.IO.File]::WriteAllText($logFile, "ERROR: $($_.Exception.ToString())`r`n", [System.Text.Encoding]::UTF8)
    } catch { }
} finally {
    if ($tracker) { try { $tracker.Dispose() } catch { } }
    try { $mutex.ReleaseMutex() } catch { }
    $mutex.Dispose()
}
