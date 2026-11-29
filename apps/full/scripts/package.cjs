'use strict';
/**
 * 免安装打包：
 *   release/MiHoYo-Toolkit-win64/
 *     米哈游官网工具.exe        ← 启动器（把内核以 --no-sandbox 拉起，规避中文/受限路径问题）
 *     runtime/                    ← Electron 内核 + 应用代码
 *     使用说明.txt
 *   启动器与内核的图标用 resedit / csc 写入，纯本地、不依赖 electron-builder。
 */
const fs = require('node:fs');
const path = require('node:path');
const { NtExecutable, NtExecutableResource, Resource, Data } = require('resedit');

const repoRoot = path.join(__dirname, '..', '..', '..');
const appRoot = path.join(repoRoot, 'apps', 'full');
const root = repoRoot;
const distDir = path.join(appRoot, 'dist');
const iconIco = path.join(repoRoot, 'shared', 'assets', 'icon.ico');
const iconPng = path.join(repoRoot, 'shared', 'assets', 'icon.png');
const electronDist = path.join(repoRoot, 'node_modules', 'electron', 'dist');
const releaseRoot = path.join(repoRoot, 'release');
const outDir = path.join(releaseRoot, 'MiHoYo-Toolkit-win64');
const runtimeDir = path.join(outDir, 'runtime');
const appDir = path.join(runtimeDir, 'resources', 'app');
const pkgJson = require(path.join(repoRoot, 'package.json'));

function rm(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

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
    if (entry.isDirectory()) total += sizeOf(p);
    else total += fs.statSync(p).size;
  }
  return total;
}

function patchExe(exePath, icoPath, version) {
  const exe = NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
  const res = NtExecutableResource.from(exe);

  const iconFile = Data.IconFile.from(fs.readFileSync(icoPath));
  Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    1,
    1033,
    iconFile.icons.map((i) => i.data),
  );

  try {
    const vi = Resource.VersionInfo.fromEntries(res.entries)[0];
    if (vi) {
      vi.setStringValues(
        { lang: 1033, codepage: 1200 },
        {
          ProductName: '米哈游官网工具',
          FileDescription: '米哈游官网工具',
          CompanyName: 'QAQ',
          LegalCopyright: '个人使用',
          OriginalFilename: 'MiHoYo-Toolkit.exe',
          InternalName: 'mihoyo-hub',
          ProductVersion: version,
          FileVersion: version,
        },
      );
      vi.outputToResourceEntries(res.entries);
    }
  } catch (err) {
    console.warn('版本信息改写失败（不影响使用）：', err.message);
  }

  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

function main() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('缺少 dist，请先运行 npm run build && npm run prepare');
  }
  const launcherSrc = path.join(appRoot, 'build', 'launcher.exe');
  if (!fs.existsSync(launcherSrc)) {
    throw new Error('缺少 build/launcher.exe，请先运行 npm run launcher（或 scripts/build-launcher.ps1）');
  }

  rm(releaseRoot);
  fs.mkdirSync(releaseRoot, { recursive: true });

  console.log('复制 Electron 运行时…');
  copyDir(electronDist, runtimeDir);
  fs.rmSync(path.join(runtimeDir, 'resources', 'default_app.asar'), { force: true });

  console.log('写入应用文件…');
  fs.mkdirSync(appDir, { recursive: true });
  copyDir(path.join(appRoot, 'electron'), path.join(appDir, 'electron'));
  copyDir(distDir, path.join(appDir, 'dist'));
  fs.copyFileSync(iconIco, path.join(appDir, 'icon.ico'));
  fs.writeFileSync(
    path.join(appDir, 'package.json'),
    JSON.stringify(
      {
        name: 'mihoyo-hub',
        productName: '米哈游官网工具',
        version: pkgJson.version,
        description: '米哈游官网资讯聚合、检索与离线归档',
        main: 'electron/main.js',
        author: 'QAQ',
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log('替换内核图标…');
  const coreExe = path.join(runtimeDir, 'MiHoYo-Toolkit.exe');
  fs.renameSync(path.join(runtimeDir, 'electron.exe'), coreExe);
  patchExe(coreExe, iconIco, pkgJson.version);

  console.log('放置启动器…');
  fs.copyFileSync(launcherSrc, path.join(outDir, '米哈游官网工具.exe'));
  fs.copyFileSync(iconPng, path.join(outDir, 'icon.png'));
  fs.copyFileSync(path.join(repoRoot, 'LICENSE'), path.join(outDir, 'LICENSE.txt'));
  fs.copyFileSync(path.join(repoRoot, 'README.md'), path.join(outDir, 'README.txt'));

  const readme = `米哈游官网工具 v${pkgJson.version}
=====================================

免安装：把整个文件夹放到任意位置（含中文、空格的路径也可以），双击「米哈游官网工具.exe」即可。
（这个 exe 是启动器，真正的主程序在 runtime 目录里，请勿分开拷贝。）

· 第一次使用：进入某个游戏后点「同步官网」，或点「全部资料」→「同步全部官网」，约 10~15 秒。
· 所有数据保存在本文件夹的 data 目录（缓存、详情、下载的文件）；换电脑时连同 data 一起拷走。
· 多选：点「多选」后可勾选，或 Ctrl+点击 点选、Shift+点击 连选、Ctrl+A 全选本页。
· 下载：列表右侧按钮整篇归档；勾选多篇可批量归档（会二次确认）。详情底部可以直接下载这篇里的图片/视频；
  多选后工具栏「下载媒体 ▾」可批量只下图片或只下视频（视频是官网原始文件，单个可能几百 MB~1GB）。
· 快速找视频：筛选条「媒体」一行里的「含视频（PV / 短片）」——与分类是“并且”关系。
  第一次开启会逐篇检查正文（可能需要几分钟），之后用「增量扫描」只查新内容、「全量重扫」才全部重来。
· 下载记录：支持勾选、全选、删除记录、删除记录和文件、清空记录。
· 网络：需要能访问 mihoyo.com 相关域名。
· 系统：Windows 10 1809+ / Windows 11。
· 如果点「打开官网/打开文件夹」提示没有权限：在「设置 → 兼容性」里点「以管理员身份重启」即可。
· 启动异常时看日志：%LOCALAPPDATA%\\MihoyoArchive\\startup.log

下载的每篇内容在 data\\downloads\\<游戏名>\\<日期_标题>\\：
  content.html  图文排版（浏览器直接打开）
  content.md    Markdown 版
  images/       正文图片
  meta.json     标题、日期、原文链接等
只下载媒体时统一放在 data\\downloads\\<游戏名>\\媒体\\ 下的 images、videos、logs；
图片/视频文件名带「日期_标题」，同一游戏的媒体不会按子网页拆散。

如果杀毒软件误报，请把整个文件夹加入信任区（Electron 应用常见误报）。
代码采用 Unlicense（公共领域）：随便用、随便改、商用也行，不提供任何担保，风险自负。详见 LICENSE.txt。
内容版权归米哈游及各游戏官方所有，本工具仅供个人检索与离线归档。
`;
  fs.writeFileSync(path.join(outDir, '使用说明.txt'), readme, 'utf8');

  const mb = (sizeOf(outDir) / 1024 / 1024).toFixed(0);
  console.log(`\n完成：${outDir}`);
  console.log(`大小：${mb} MB`);
}

main();
