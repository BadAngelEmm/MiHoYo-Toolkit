'use strict';

const { shell, clipboard } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/**
 * 打开外部链接 / 本地文件 / 所在文件夹。
 * Windows 上 Electron 的 shell.openPath / openExternal 依赖 ShellExecute，
 * 在部分权限受限、绑定失效或安全软件环境下会失败并弹「无法访问指定设备、路径或文件」，
 * 这里统一加 explorer / rundll32 兜底。
 */

function runDetached(cmd, args) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (r) => {
      if (!settled) {
        settled = true;
        resolve(r);
      }
    };
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', (err) => done({ ok: false, error: err.message }));
      child.once('spawn', () => {
        child.unref();
        setTimeout(() => done({ ok: true }), 150);
      });
    } catch (err) {
      done({ ok: false, error: err.message });
    }
  });
}

async function openExternal(url) {
  if (!/^https?:/i.test(url || '')) return { ok: false, error: '无效链接' };
  try {
    await shell.openExternal(url);
    return { ok: true, via: 'electron' };
  } catch (err) {
    const viaExplorer = await runDetached('explorer.exe', [url]);
    if (viaExplorer.ok) return { ok: true, via: 'explorer', detail: err.message };
    try {
      clipboard.writeText(url);
    } catch {}
    return { ok: false, copied: true, error: '系统没能打开浏览器，链接已复制到剪贴板' };
  }
}

async function openPath(target) {
  if (!target) return { ok: false, error: '路径为空' };
  const p = path.resolve(String(target));
  let stat;
  try {
    stat = fs.statSync(p);
  } catch {
    return { ok: false, error: `路径不存在：${p}` };
  }

  let electronError = '';
  try {
    electronError = await shell.openPath(p);
  } catch (err) {
    electronError = err.message;
  }
  if (!electronError) return { ok: true, via: 'electron' };

  if (stat.isDirectory()) {
    const r = await runDetached('explorer.exe', [p]);
    if (r.ok) return { ok: true, via: 'explorer', detail: electronError };
    try {
      clipboard.writeText(p);
    } catch {}
    return { ok: false, copied: true, error: electronError || r.error };
  }
  const r = await runDetached('rundll32.exe', ['url.dll,FileProtocolHandler', p]);
  if (r.ok) return { ok: true, via: 'rundll32', detail: electronError };
  try {
    clipboard.writeText(p);
  } catch {}
  return { ok: false, copied: true, error: electronError || r.error };
}

async function showInFolder(target) {
  if (!target) return { ok: false, error: '路径为空' };
  const p = path.resolve(String(target));
  if (!fs.existsSync(p)) return { ok: false, error: `路径不存在：${p}` };
  try {
    shell.showItemInFolder(p);
    return { ok: true, via: 'electron' };
  } catch (err) {
    const r = await runDetached('explorer.exe', [`/select,${p}`]);
    return r.ok ? { ok: true, via: 'explorer', detail: err.message } : { ok: false, error: err.message };
  }
}

module.exports = { openExternal, openPath, showInFolder };
