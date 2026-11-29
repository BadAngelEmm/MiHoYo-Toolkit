// 下载并解压 Python embeddable 到 apps/lite-python/runtime/python（已存在则跳过）。
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.join(__dirname, '..');
const cacheDir = path.join(root, 'build', 'cache');
const runtimeDir = path.join(root, 'runtime', 'python');
const version = '3.12.10';
const url = `https://www.python.org/ftp/python/${version}/python-${version}-embed-amd64.zip`;
const zipPath = path.join(cacheDir, `python-${version}-embed-amd64.zip`);

async function download(url, dest) {
  const res = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
}

(async () => {
  if (fs.existsSync(path.join(runtimeDir, 'pythonw.exe'))) {
    console.log('runtime/python 已存在，跳过下载');
    return;
  }
  if (!fs.existsSync(zipPath)) {
    console.log('下载 Python embeddable…');
    await download(url, zipPath);
  }
  fs.rmSync(runtimeDir, { recursive: true, force: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  console.log('解压 Python…');
  const res = spawnSync('tar', ['-xf', zipPath, '-C', runtimeDir], { stdio: 'inherit' });
  if (res.status !== 0) throw new Error('解压 Python 失败');
  console.log('Python runtime 就绪：', runtimeDir);
})();
