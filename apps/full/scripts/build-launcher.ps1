# Build the launcher exe with the csc compiler bundled with .NET Framework 4.x.
# Keep this file ASCII-only: Windows PowerShell 5.1 reads BOM-less files as ANSI.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$repo = Split-Path -Parent (Split-Path -Parent $root)
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $csc)) {
  throw "csc.exe not found (need .NET Framework 4.x): $csc"
}

$icon = Join-Path $repo 'shared\assets\icon.ico'
$out = Join-Path $root 'build\launcher.exe'
$src = Join-Path $root 'build\launcher.cs'

& $csc /nologo /target:winexe /optimize+ /codepage:65001 "/win32icon:$icon" /r:System.dll /r:System.Windows.Forms.dll "/out:$out" $src
if ($LASTEXITCODE -ne 0) {
  throw "launcher build failed (exit $LASTEXITCODE)"
}
Write-Host "build/launcher.exe generated"
