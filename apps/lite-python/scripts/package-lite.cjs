'use strict';
// 组装 Python 精简版：C# 启动器 + Python 后端 + 前端 + Python embeddable（不含浏览器内核）。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repoRoot = path.join(__dirname, '..', '..', '..');
const appRoot = path.join(repoRoot, 'apps', 'lite-python');
const outDir = path.join(repoRoot, 'release', 'MiHoYo-Toolkit-Lite-win64');
const pkg = require(path.join(repoRoot, 'package.json'));
const icon = path.join(repoRoot, 'shared', 'assets', 'icon.ico');
const iconPng = path.join(repoRoot, 'shared', 'assets', 'icon.png');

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

function main() {
  const web = path.join(appRoot, 'web');
  const python = path.join(appRoot, 'runtime', 'python', 'pythonw.exe');
  const host = path.join(appRoot, 'build', 'Launcher.exe');
  if (!fs.existsSync(path.join(web, 'index.html'))) throw new Error('缺少 web/，请先运行 node tools/prepare-apps.cjs lite-python');
  if (!fs.existsSync(python)) throw new Error('缺少 runtime/python，请先运行 node apps/lite-python/scripts/fetch-python.cjs');
  if (!fs.existsSync(host)) {
    const csc = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const res = spawnSync(csc, ['/nologo', '/target:winexe', '/optimize+', '/codepage:65001', `/win32icon:${icon}`, '/r:System.dll', '/r:System.Windows.Forms.dll', `/out:${host}`, path.join(appRoot, 'host', 'Launcher.cs')], { stdio: 'inherit' });
    if (res.status !== 0) throw new Error('C# 启动器编译失败');
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  copyDir(web, path.join(outDir, 'web'));
  copyDir(path.join(appRoot, 'server'), path.join(outDir, 'server'));
  fs.rmSync(path.join(outDir, 'server', '__pycache__'), { recursive: true, force: true });
  copyDir(path.join(appRoot, 'runtime', 'python'), path.join(outDir, 'runtime', 'python'));
  fs.copyFileSync(host, path.join(outDir, '米哈游官网工具-精简版.exe'));
  fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(outDir, 'LICENSE.txt'));
  fs.copyFileSync(iconPng, path.join(outDir, 'icon.png'));

  const readme = `米哈游官网工具 · 精简版 v${pkg.version}
=====================================

这个版本不打包 Chromium/Electron 内核，改用系统自带的 Microsoft Edge（WebView2）
来显示界面，因此体积只有大约 22 MB。代价是：
  · 必须安装 Microsoft Edge（Windows 10/11 默认自带）；
  · 窗口是 Edge 的应用窗口，不是原生窗口，托盘/图标/标题栏略有不同；
  · 首次启动需要等 Python 后端起来（约 1 秒）。

用法：双击「米哈游官网工具-精简版.exe」，会先启动本地后端，再打开应用窗口。
关闭窗口后，后端会在约 2 分钟无访问后自动退出。

数据都在本文件夹的 data 目录：cache / detail / downloads / edge-profile。
如果 Edge 不在默认路径，程序会尝试调用系统默认浏览器打开。

代码协议：Unlicense（公共领域）。内容版权归米哈游及各游戏官方所有。
`;
  fs.writeFileSync(path.join(outDir, '使用说明.txt'), readme, 'utf8');

  console.log(`完成：${outDir}`);
  console.log(`大小：${(sizeOf(outDir) / 1024 / 1024).toFixed(1)} MB`);
}

main();
