'use strict';
// 组装 C# 版：单 exe + web/ + 说明文件（不打包浏览器内核，也不用 Python）。
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.join(__dirname, '..', '..', '..');
const appRoot = path.join(repoRoot, 'apps', 'lite-cs');
const outDir = path.join(repoRoot, 'release', 'MiHoYo-Toolkit-CS-win64');
const pkg = require(path.join(repoRoot, 'package.json'));

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function sizeOf(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    total += entry.isDirectory() ? sizeOf(p) : fs.statSync(p).size;
  }
  return total;
}

const exe = path.join(appRoot, 'build', 'MiHoyoLite.exe');
const web = path.join(appRoot, 'web');
if (!fs.existsSync(exe)) throw new Error('缺少 build/MiHoyoLite.exe，请先运行 node apps/lite-cs/scripts/build-cs.cjs');
if (!fs.existsSync(path.join(web, 'index.html'))) throw new Error('缺少 web/，请先运行 node tools/prepare-apps.cjs lite-cs');

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

copyDir(web, path.join(outDir, 'web'));
fs.copyFileSync(exe, path.join(outDir, '米哈游官网工具-C#版.exe'));
fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(outDir, 'LICENSE.txt'));
fs.copyFileSync(path.join(repoRoot, 'shared', 'assets', 'icon.png'), path.join(outDir, 'icon.png'));

const readme = `米哈游官网工具 · C# 版 v${pkg.version}
=====================================

这是三个版本里体积最小的一个：不打包浏览器内核，也不带 Python。
  · 界面：系统 Microsoft Edge 的 --app 应用窗口；
  · 后端：单个 C# exe（.NET Framework 4.x，Windows 10/11 自带），内置 HTTP 服务；
  · 体积：约 0.5 MB。

用法：双击「米哈游官网工具-C#版.exe」，会启动本地后端并打开应用窗口。
关闭窗口后，后端约 2 分钟无访问会自动退出。

数据都在本文件夹的 data 目录：cache / detail / downloads / edge-profile。

要求：Windows 10 1809+ / Windows 11，且装有 Microsoft Edge。
如果没有 Edge，会退回默认浏览器打开（就不是应用窗口了）。

代码协议：Unlicense（公共领域）。内容版权归米哈游及各游戏官方所有。
`;
fs.writeFileSync(path.join(outDir, '使用说明.txt'), readme, 'utf8');

console.log(`完成：${outDir}`);
console.log(`大小：${(sizeOf(outDir) / 1024 / 1024).toFixed(2)} MB`);
