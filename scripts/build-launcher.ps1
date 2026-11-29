# 用 .NET Framework 自带的 csc 编译启动器（Windows 上无需额外安装）
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
  throw "找不到 csc.exe（需要 .NET Framework 4.x）：$csc"
}

& $csc /nologo /target:winexe /optimize+ `
  /win32icon:"$root\build\icon.ico" `
  /r:System.dll /r:System.Windows.Forms.dll `
  /out:"$root\build\launcher.exe" `
  "$root\build\launcher.cs"

if ($LASTEXITCODE -ne 0) {
  throw "启动器编译失败（exit $LASTEXITCODE）"
}
Write-Host "已生成 build/launcher.exe"
