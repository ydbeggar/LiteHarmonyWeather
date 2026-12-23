<#
.SYNOPSIS
  一条命令跑完「冒烟测试 → 构建 hap → 打补丁包 + 组装 .app」。

.DESCRIPTION
  固定使用 DevEco Studio 自带的 node / jbr / hvigor（见 tools/deveco-env.ps1 自动探测），
  避免本机全局 Node 版本干扰。本机不需要另装 commandline-tools。
  产物落在 dist/unsigned/，签名的下一步见 docs/install.md 第 5 节。

.EXAMPLE
  tools\build.cmd                       # 推荐：自动绕过执行策略限制
  pwsh -ExecutionPolicy Bypass -File tools/build.ps1
  pwsh -ExecutionPolicy Bypass -File tools/build.ps1 -SkipSmoke
#>
[CmdletBinding()]
param(
  [switch]$SkipSmoke,
  [switch]$SkipPack
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# 工具链从 DevEco Studio 安装目录自动探测（见 tools/deveco-env.ps1），
# 本机无需另装 commandline-tools。
. (Join-Path $PSScriptRoot "deveco-env.ps1") -Apply -Quiet
$hvigor = $HvigorwBat

if (-not $SkipSmoke) {
  Write-Host "==> node tools/smoke.js" -ForegroundColor Cyan
  & node (Join-Path $root "tools\smoke.js")
  if ($LASTEXITCODE -ne 0) { throw "冒烟测试未通过，构建中止" }
}

Write-Host "==> hvigor assembleHap (release)" -ForegroundColor Cyan
& $hvigor --mode module -p product=default -p buildMode=release assembleHap --no-daemon
if ($LASTEXITCODE -ne 0) { throw "hvigor 构建失败（退出码 $LASTEXITCODE）" }

# 安装失败根因检查：hvigor 只有在单页 JS < 48KB 时才能成功生成同名 .bc；
# 这里在打包（默认去掉 .bc）之前先确认 10 个页面的 JS 都小于 48KB 且全部生成了 .bc。
Write-Host "==> 校验 hvigor 原始产物（页面 JS < 48KB 且 BC 转换全部成功）" -ForegroundColor Cyan
$rawHap = Join-Path $root "entry\build\default\outputs\default\entry-default-unsigned.hap"
if (-not (Test-Path -LiteralPath $rawHap)) { throw "找不到 hvigor 产物：$rawHap" }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$rawZip = [System.IO.Compression.ZipFile]::OpenRead($rawHap)
try {
  $rawEntries = @{}
  foreach ($e in $rawZip.Entries) { $rawEntries[$e.FullName] = $e.Length }
  $rawJs = @($rawEntries.Keys | Where-Object { $_ -match '^assets/js/MainAbility/pages/.+\.js$' })
  $rawMissingBc = @()
  $rawOver = @()
  foreach ($j in $rawJs) {
    if ($rawEntries[$j] -ge 48KB) { $rawOver += "$j ($($rawEntries[$j]) B)" }
    $bcName = $j.Substring(0, $j.Length - 3) + '.bc'
    if (-not $rawEntries.ContainsKey($bcName)) { $rawMissingBc += $bcName }
  }
  if ($rawJs.Count -ne 10) { throw "原始 HAP 页面 JS 数量应为 10，实际 $($rawJs.Count)" }
  if ($rawOver.Count -gt 0) { throw "页面 JS 超过 48KB：$($rawOver -join '; ')" }
  if ($rawMissingBc.Count -gt 0) { throw "以下页面未生成 .bc（BC 转换失败）：$($rawMissingBc -join '; ')" }
  Write-Host ("  10/10 页 JS < 48KB，10/10 页 .bc 转换成功，最大页面 {0:N0} B" -f (($rawJs | ForEach-Object { $rawEntries[$_] } | Measure-Object -Maximum).Maximum)) -ForegroundColor Green
} finally {
  $rawZip.Dispose()
}

if (-not $SkipPack) {
  Write-Host "==> tools/pack-app.ps1" -ForegroundColor Cyan
  & pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "tools\pack-app.ps1")
  if ($LASTEXITCODE -ne 0) { throw "打包失败（退出码 $LASTEXITCODE）" }

  Write-Host "==> tools/verify-build.ps1" -ForegroundColor Cyan
  & pwsh -NoLogo -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root "tools\verify-build.ps1")
  if ($LASTEXITCODE -ne 0) { throw "构建检查失败（退出码 $LASTEXITCODE）" }
}

Write-Host ""
Write-Host "完成。未签名产物见 dist/unsigned/，签名命令见 docs/install.md 第 5 节。" -ForegroundColor Green
