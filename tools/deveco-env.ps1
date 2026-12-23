<#
.SYNOPSIS
  定位本机 DevEco Studio 自带工具链（hvigor / node / jdk / hdc / ohpm），供本工程其它脚本复用。

.DESCRIPTION
  本机不需要单独安装 7 GB 的 commandline-tools：DevEco Studio 安装目录里
  tools\hvigor、tools\node、tools\ohpm、jbr 与 sdk\...\toolchains 已经覆盖
  构建 HAP、命令行装包、看日志、跑 ohpm 的全部需要。

  用法（点源，变量落在调用方作用域）：
    . tools\deveco-env.ps1                 # 只探测并打印
    . tools\deveco-env.ps1 -Apply          # 同时把 SDK / Node / JDK / hdc 注入当前会话
    . tools\deveco-env.ps1 -Apply -Quiet   # 静默（脚本内部调用用这个）

  探测后可用变量：
    $DevEcoHome   DevEco Studio 根目录
    $HvigorwBat   hvigor 构建入口（hvigorw.bat）
    $NodeExe      内置 node.exe
    $NodeHome     内置 node 目录（NODE_HOME）
    $JbrHome      内置 JDK（JAVA_HOME）
    $SdkHome      HarmonyOS SDK 根（DEVECO_SDK_HOME）
    $OhpmBat      ohpm 包管理入口
    $HdcExe       hdc 设备调试工具（找不到时为 $null）

.EXAMPLE
  . tools\deveco-env.ps1 -Apply
  & $HdcExe list targets
#>
[CmdletBinding()]
param(
  [switch]$Apply,
  [switch]$Quiet
)

$ErrorActionPreference = "Stop"

function Test-DevEcoHome {
  param([string]$Path)
  if ([string]::IsNullOrWhiteSpace($Path)) { return $false }
  return (Test-Path (Join-Path $Path "tools\hvigor\bin\hvigorw.bat"))
}

# 候选路径：环境变量优先，其次常见安装位置
$candidates = New-Object System.Collections.Generic.List[string]
foreach ($v in @($env:DEVECO_HOME, $env:DEVECO_STUDIO_HOME)) {
  if (-not [string]::IsNullOrWhiteSpace($v)) { $candidates.Add($v) }
}
$candidates.Add("C:\Program Files\Huawei\DevEco Studio")
$candidates.Add("D:\Program Files\Huawei\DevEco Studio")
$candidates.Add((Join-Path $env:LOCALAPPDATA "Huawei\DevEco Studio"))
$candidates.Add((Join-Path $env:ProgramFiles "Huawei\DevEco Studio"))

$DevEcoHome = $null
foreach ($c in $candidates) {
  if (Test-DevEcoHome -Path $c) { $DevEcoHome = (Resolve-Path $c).Path; break }
}

if (-not $DevEcoHome) {
  throw @"
未找到 DevEco Studio 安装目录。
已尝试：$($candidates -join ' | ')
请设置环境变量 DEVECO_HOME 指向安装目录（例如 C:\Program Files\Huawei\DevEco Studio），
或确认已用官方安装包装好 DevEco Studio。
"@
}

$HvigorwBat = Join-Path $DevEcoHome "tools\hvigor\bin\hvigorw.bat"
$NodeHome   = Join-Path $DevEcoHome "tools\node"
$NodeExe    = Join-Path $NodeHome "node.exe"
$JbrHome    = Join-Path $DevEcoHome "jbr"
$SdkHome    = Join-Path $DevEcoHome "sdk"
$OhpmBat    = Join-Path $DevEcoHome "tools\ohpm\bin\ohpm.bat"

foreach ($p in @($HvigorwBat, $NodeExe, $SdkHome)) {
  if (-not (Test-Path $p)) { throw "DevEco 工具链不完整，缺少：$p" }
}

# hdc 在 SDK 的两个 toolchains 目录之一
$HdcExe = $null
foreach ($rel in @("default\openharmony\toolchains\hdc.exe", "default\hms\toolchains\hdc.exe")) {
  $p = Join-Path $SdkHome $rel
  if (Test-Path $p) { $HdcExe = $p; break }
}

if ($Apply) {
  $env:DEVECO_SDK_HOME = $SdkHome
  $env:NODE_HOME = $NodeHome
  $env:JAVA_HOME = $JbrHome
  $extra = @((Join-Path $JbrHome "bin"), $NodeHome)
  if ($HdcExe) { $extra += (Split-Path $HdcExe -Parent) }
  $env:PATH = ($extra -join ";") + ";" + $env:PATH
}

if (-not $Quiet) {
  Write-Host "DevEco Studio : $DevEcoHome"
  Write-Host "hvigor        : $HvigorwBat"
  Write-Host "node          : $NodeExe"
  Write-Host "SDK           : $SdkHome"
  Write-Host "ohpm          : $OhpmBat"
  if ($HdcExe) { Write-Host "hdc           : $HdcExe" } else { Write-Host "hdc           : (未找到，装包/看日志需手动补 SDK toolchains)" }
  if ($Apply) { Write-Host "已注入当前会话：DEVECO_SDK_HOME / NODE_HOME / JAVA_HOME / PATH" }
}
