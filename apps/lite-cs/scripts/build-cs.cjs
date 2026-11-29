'use strict';
// 用 Roslyn csc 编译 C# 版（单 exe）。Roslyn 包放在 build/roslyn，缺失时自动下载。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const appRoot = path.join(__dirname, '..');
const repoRoot = path.join(appRoot, '..', '..');
const cscDir = path.join(appRoot, 'build', 'roslyn');
const csc = path.join(cscDir, 'tools', 'csc.exe');
const cache = path.join(appRoot, 'build', 'cache', 'roslyn.nupkg');
const url = 'https://api.nuget.org/v3-flatcontainer/microsoft.net.compilers/3.11.0/microsoft.net.compilers.3.11.0.nupkg';
const icon = path.join(repoRoot, 'shared', 'assets', 'icon.ico');

async function fetchRoslyn() {
  fs.mkdirSync(path.dirname(cache), { recursive: true });
  if (!fs.existsSync(cache)) {
    console.log('下载 Roslyn 编译器…');
    const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    fs.writeFileSync(cache, Buffer.from(await res.arrayBuffer()));
  }
  fs.mkdirSync(cscDir, { recursive: true });
  const res = spawnSync('tar', ['-xf', cache, '-C', cscDir], { stdio: 'inherit' });
  if (res.status !== 0) throw new Error('解压 Roslyn 失败');
}

(async () => {
  if (!fs.existsSync(csc)) await fetchRoslyn();
  const fw = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const args = [
    '/nologo', '/target:winexe', '/optimize+', '/codepage:65001',
    `/win32icon:${icon}`,
    `/r:${path.join(fw, 'System.dll')}`,
    `/r:${path.join(fw, 'System.Core.dll')}`,
    `/r:${path.join(fw, 'System.Web.Extensions.dll')}`,
    `/r:${path.join(fw, 'System.Windows.Forms.dll')}`,
    `/r:${path.join(fw, 'System.Drawing.dll')}`,
    `/out:${path.join(appRoot, 'build', 'MiHoyoLite.exe')}`,
    path.join(appRoot, 'cs', 'Games.cs'),
    path.join(appRoot, 'cs', 'Util.cs'),
    path.join(appRoot, 'cs', 'Core.cs'),
    path.join(appRoot, 'cs', 'Program.cs'),
  ];
  const res = spawnSync(csc, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error('C# 编译失败');
    process.exit(1);
  }
  console.log('build/MiHoyoLite.exe 已生成');
})();
