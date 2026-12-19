<#
.SYNOPSIS
  卸载 Antigravity 中文更新日志插件 (antigravity-changelog-cn) 并清理 Windows 计划任务。
#>
param(
    [switch]$PurgeData
)

$ErrorActionPreference = 'Stop'

Write-Host '=== 正在卸载 Antigravity 中文更新日志 (antigravity-changelog-cn) ===' -ForegroundColor Cyan

# 1. Stop any running toast popup
try {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*scripts\toast-popup.ps1*' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
} catch { }

# 2. Remove Scheduled Tasks
foreach ($tn in @('AntigravityChangelogPopup', 'AntigravityChangelogOpen')) {
    & schtasks.exe /Query /TN $tn 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
        & schtasks.exe /Delete /TN $tn /F | Out-Null
        Write-Host "[已删除] 计划任务：$tn" -ForegroundColor Green
    }
}

# 3. Remove installed plugin directory
$pluginDir = Join-Path $env:USERPROFILE '.gemini\config\plugins\antigravity-changelog-cn'
if (Test-Path -LiteralPath $pluginDir) {
    Remove-Item -LiteralPath $pluginDir -Recurse -Force
    Write-Host "[已删除] 插件目录：$pluginDir" -ForegroundColor Green
} else {
    Write-Host "[跳过] 未找到插件目录：$pluginDir" -ForegroundColor Yellow
}

# 4. Optionally purge local cache & user preferences
$dataDir = Join-Path $env:LOCALAPPDATA 'antigravity-changelog-cn'
if ($PurgeData) {
    if (Test-Path -LiteralPath $dataDir) {
        Remove-Item -LiteralPath $dataDir -Recurse -Force
        Write-Host "[已清空] 本地缓存与偏好目录：$dataDir" -ForegroundColor Green
    }
} elseif (Test-Path -LiteralPath $dataDir) {
    Write-Host "[保留] 本地缓存与偏好目录：$dataDir（如需一并删除请加 -PurgeData）" -ForegroundColor Yellow
}

Write-Host '卸载完成！重启 Antigravity 后插件条目将完全移除。' -ForegroundColor Cyan
