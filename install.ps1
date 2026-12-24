<#
.SYNOPSIS
  一键安装 Antigravity 中文更新日志插件 (antigravity-changelog-cn) 到本机用户目录并注册后台静默检测任务。
#>
param(
    [switch]$SkipTasks,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'

Write-Host '=== Antigravity 中文更新日志 (antigravity-changelog-cn) 安装向导 ===' -ForegroundColor Cyan

# 1. Check Node.js >= 18
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    throw '未检测到 Node.js，请先安装 Node.js >= 18（https://nodejs.org/）后再运行安装脚本。'
}
$nodeVerRaw = (& $nodeCmd.Source -v).Trim()
$nodeMajor = 0
if ($nodeVerRaw -match '^v(\d+)\.') { $nodeMajor = [int]$Matches[1] }
if ($nodeMajor -lt 18) {
    throw "检测到 Node.js $nodeVerRaw，插件需要 Node.js >= 18。"
}
Write-Host "[1/4] Node.js 检查通过：$nodeVerRaw" -ForegroundColor Green

# 2. Copy plugin files into ~/.gemini/config/plugins/antigravity-changelog-cn
$repoRoot = $PSScriptRoot
$pluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\antigravity-changelog-cn'

if ((Test-Path -LiteralPath $pluginDir) -and (-not $Force)) {
    Write-Host "[2/4] 检测到已有安装目录，将覆盖更新插件文件：$pluginDir" -ForegroundColor Yellow
} else {
    Write-Host "[2/4] 安装插件文件至：$pluginDir" -ForegroundColor Cyan
}

New-Item -ItemType Directory -Path $pluginDir -Force | Out-Null
$copyItems = @('plugin.json', 'hooks.json', 'mcp_config.json', 'README.md', 'CHANGELOG.md', 'assets', 'scripts', 'skills')
foreach ($item in $copyItems) {
    $srcPath = Join-Path $repoRoot $item
    if (-not (Test-Path -LiteralPath $srcPath)) {
        throw "缺少必需文件或目录：$srcPath"
    }
    $dstPath = Join-Path $pluginDir $item
    if (Test-Path -LiteralPath $dstPath) {
        Remove-Item -LiteralPath $dstPath -Recurse -Force
    }
    Copy-Item -LiteralPath $srcPath -Destination $dstPath -Recurse -Force
}
Write-Host '      插件核心文件复制完成。' -ForegroundColor Green

# 3. Initialize local Antigravity baseline version (non-fatal if Antigravity not installed yet)
Write-Host '[3/4] 初始化本机 Antigravity 版本基线...' -ForegroundColor Cyan
$coreScript = Join-Path $pluginDir 'scripts\changelog-core.mjs'
$stateFile = Join-Path $env:LOCALAPPDATA 'antigravity-changelog-cn\state.json'
if (-not (Test-Path -LiteralPath $stateFile)) {
    try {
        $initOut = & $nodeCmd.Source $coreScript init 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host '      已记录当前本机 Antigravity 版本作为基线。' -ForegroundColor Green
        } else {
            Write-Host '      未检测到 Antigravity.exe（稍后安装客户端后会自动初始化）。' -ForegroundColor Yellow
        }
    } catch {
        Write-Host '      跳过基线初始化（稍后启动客户端后自动建立）。' -ForegroundColor Yellow
    }
} else {
    Write-Host '      保留已有状态与历史记录。' -ForegroundColor Green
}

# 4. Register user-level Windows Scheduled Tasks
if ($SkipTasks) {
    Write-Host '[4/4] 已按 -SkipTasks 参数跳过计划任务注册。' -ForegroundColor Yellow
} else {
    Write-Host '[4/4] 注册 Windows 后台静默检测与预览计划任务...' -ForegroundColor Cyan
    $runVbs = Join-Path $pluginDir 'scripts\run-hidden.vbs'
    $openVbs = Join-Path $pluginDir 'scripts\open-popup-hidden.vbs'

    $popupCmd = "wscript.exe //B //Nologo `"$runVbs`""
    $openCmd = "wscript.exe //B //Nologo `"$openVbs`""

    & schtasks.exe /Create /TN 'AntigravityChangelogPopup' /TR $popupCmd /SC MINUTE /MO 5 /F | Out-Null
    & schtasks.exe /Create /TN 'AntigravityChangelogOpen' /TR $openCmd /SC ONCE /ST 00:00 /SD 2099/01/01 /F | Out-Null

    try {
        $taskSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
        Set-ScheduledTask -TaskName 'AntigravityChangelogPopup' -Settings $taskSettings | Out-Null
        Set-ScheduledTask -TaskName 'AntigravityChangelogOpen' -Settings $taskSettings | Out-Null
    } catch {
        Write-Host '      （提示：未能微调电池策略，但不影响基本计划任务运行）' -ForegroundColor Yellow
    }
    Write-Host '      已注册 AntigravityChangelogPopup（每 5 分钟静默检测）与 AntigravityChangelogOpen（手动预览）。' -ForegroundColor Green
}

Write-Host ''
Write-Host '安装完成！请重启 Antigravity（或在插件管理器中启用「Antigravity 中文更新日志」）。' -ForegroundColor Cyan
Write-Host '手动预览浮窗命令：schtasks /Run /TN "AntigravityChangelogOpen"' -ForegroundColor Gray
