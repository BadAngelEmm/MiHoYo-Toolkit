'use strict';
// 把共享前端分发给三个版本：
//   apps/full/dist          —— Electron 直接 loadFile
//   apps/lite-*/web         —— 两个精简版加 api-shim 后由本地 HTTP 服务提供
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const sharedDist = path.join(root, 'shared', 'frontend', 'dist');
const shim = path.join(root, 'shared', 'web-src', 'api-shim.js');
const icon = path.join(root, 'shared', 'assets', 'icon.png');

const targets = {
  full: { dir: path.join(root, 'apps', 'full', 'dist'), shim: false },
  'lite-python': { dir: path.join(root, 'apps', 'lite-python', 'web'), shim: true },
  'lite-cs': { dir: path.join(root, 'apps', 'lite-cs', 'web'), shim: true },
};

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function injectShim(dir) {
  const assets = path.join(dir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(shim, path.join(assets, 'api-shim.js'));
  if (fs.existsSync(icon)) fs.copyFileSync(icon, path.join(dir, 'icon.png'));

  const indexPath = path.join(dir, 'index.html');
  let html = fs.readFileSync(indexPath, 'utf8');
  if (!html.includes('api-shim.js')) {
    html = html.replace(
      '<script src="./assets/app.js"></script>',
      '<script src="./assets/api-shim.js"></script>\n    <script src="./assets/app.js"></script>',
    );
    html = html.replace(
      '</head>',
      '    <link rel="icon" href="./icon.png" />\n    <style>.titlebar{padding-right:24px !important}</style>\n  </head>',
    );
    fs.writeFileSync(indexPath, html, 'utf8');
  }
}

function main() {
  if (!fs.existsSync(path.join(sharedDist, 'index.html'))) {
    throw new Error('缺少 shared/frontend/dist，请先运行 npm run build');
  }
  const only = process.argv.slice(2);
  for (const [name, target] of Object.entries(targets)) {
    if (only.length && !only.includes(name)) continue;
    fs.rmSync(target.dir, { recursive: true, force: true });
    copyDir(sharedDist, target.dir);
    if (target.shim) injectShim(target.dir);
    console.log(`${name}: ${path.relative(root, target.dir)} 已就绪`);
  }
}

main();
