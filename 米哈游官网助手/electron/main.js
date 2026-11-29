'use strict';

const { app, BrowserWindow, ipcMain, nativeTheme, shell, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

const store = require('./services/store');
const { GAMES, getGame } = require('./services/games');
const { syncGame, fetchDetail } = require('./services/content');
const { saveArticle } = require('./services/downloader');
const { saveMedia, collectMedia } = require('./services/media');
const systemShell = require('./services/shell');
const { sizeOf } = require('./services/fetcher');

// 关掉 Chromium 进程级沙箱：部分安全软件/受限环境会直接阻断沙箱初始化，
// 表现就是双击后毫无反应。渲染进程本身仍是 contextIsolation + 无 node 注入，
// 且只加载本地打包页面，这里权衡后以“能启动”优先。
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');

const isDev = !app.isPackaged;
const args = process.argv.slice(1);
const smokeArg = args.find((a) => a.startsWith('--smoke'));
const SMOKE = Boolean(smokeArg);

let mainWindow = null;
let syncJob = null;
let downloadJob = null;
let scanJob = null;
let themeSource = 'system';

let startupLogWarned = false;

/** 启动日志：优先 %LOCALAPPDATA%，不行就退到程序目录/临时目录。 */
function writeStartupLog(parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}\n`;
  const candidates = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'MihoyoArchive', 'startup.log') : null,
    path.join(os.tmpdir(), 'MihoyoArchive-startup.log'),
    path.join(process.cwd(), 'startup.log'),
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, line);
      return;
    } catch (err) {
      if (!startupLogWarned) {
        startupLogWarned = true;
        console.error('[startup-log]', file, err.message);
      }
    }
  }
}

function log(...parts) {
  writeStartupLog(parts);
  if (!SMOKE) return;
  try {
    fs.appendFileSync(path.join(process.cwd(), 'smoke.log'), `${new Date().toISOString()} ${parts.join(' ')}\n`);
  } catch {}
}

process.on('uncaughtException', (err) => log('uncaught', err.stack || String(err)));
process.on('unhandledRejection', (err) => log('unhandledRejection', String(err)));

app.on('render-process-gone', (_e, _wc, details) => log('render-process-gone', JSON.stringify(details)));
app.on('child-process-gone', (_e, details) => log('child-process-gone', JSON.stringify(details)));

/* ------------------------------------------------------------------ */
/* 便携数据目录：在 app ready 之前把 Chromium 的用户数据也指到本地，      */
/* 避免 %APPDATA% 不可写时 Electron 初始化失败。                        */
/* ------------------------------------------------------------------ */

const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || (isDev ? path.join(__dirname, '..') : path.dirname(app.getPath('exe')));
try {
  const profileDir = path.join(exeDir, 'data', 'profile');
  fs.mkdirSync(profileDir, { recursive: true });
  app.setPath('userData', profileDir);
  app.setPath('sessionData', profileDir);
  log('profile', profileDir);
} catch (err) {
  log('profile-error', err.message);
}

/* ------------------------------------------------------------------ */
/* 工具                                                                 */
/* ------------------------------------------------------------------ */

function send(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function publicGames() {
  return GAMES.map((g) => ({
    id: g.id,
    name: g.name,
    short: g.short || g.name,
    en: g.en,
    tagline: g.tagline,
    site: g.site,
    newsPage: g.newsPage,
    accent: g.accent,
    accent2: g.accent2,
    motif: g.motif,
    support: g.kind !== 'none',
  }));
}

function themeState() {
  return {
    dark: nativeTheme.shouldUseDarkColors,
    source: themeSource,
  };
}

function applyTheme(theme) {
  if (['system', 'light', 'dark'].includes(theme)) {
    themeSource = theme;
    nativeTheme.themeSource = theme;
  }
  const { dark } = themeState();
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.setTitleBarOverlay({
        color: dark ? '#1b1b20' : '#f3f3f6',
        symbolColor: dark ? '#ffffff' : '#1b1b20',
        height: 40,
      });
    } catch {}
  }
  send('theme:changed', themeState());
}

/* ------------------------------------------------------------------ */
/* 窗口                                                                 */
/* ------------------------------------------------------------------ */

function createWindow() {
  const dark = nativeTheme.shouldUseDarkColors;
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: dark ? '#1b1b20' : '#f3f3f6',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: dark ? '#1b1b20' : '#f3f3f6',
      symbolColor: dark ? '#ffffff' : '#1b1b20',
      height: 40,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      webSecurity: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    log('ready-to-show');
    mainWindow.show();
  });

  // 极端情况下（显卡/主题服务异常）ready-to-show 可能不触发，兜底把窗口显示出来
  const showFallback = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      log('show-fallback');
      mainWindow.show();
    }
  }, 6000);
  mainWindow.on('closed', () => clearTimeout(showFallback));
  mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
    log('did-fail-load', String(code), desc, url);
    if (!SMOKE) dialog.showErrorBox('页面加载失败', `错误 ${code}：${desc}\n${url}`);
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) systemShell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (e, url) => {
    const current = mainWindow.webContents.getURL();
    if (url !== current) {
      e.preventDefault();
      if (/^https?:/i.test(url)) systemShell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('preload-error', (_e, p, err) => log('preload-error', p, err.message));
  mainWindow.webContents.on('console-message', (...a) => {
    try {
      const detail = a[1] && typeof a[1] === 'object' ? a[1] : { level: a[1], message: a[2], line: a[3], sourceId: a[4] };
      log('console', JSON.stringify(detail));
    } catch {
      log('console-raw', a.map(String).join(' '));
    }
  });

  if (SMOKE) {
    const outArg = smokeArg.includes('=') ? smokeArg.split('=')[1] : '';
    const outPath = outArg || path.join(process.cwd(), 'smoke.png');
    log('smoke-target', outPath);
    mainWindow.webContents.once('did-finish-load', async () => {
      log('did-finish-load');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(2500);
      const gameArg = args.find((a) => a.startsWith('--smoke-game='));
      try {
        if (!gameArg && !args.includes('--smoke-settings') && !args.includes('--smoke-downloads')) {
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('全部资料'));if(el)el.click();})()`,
          );
          await wait(900);
        }
        if (gameArg) {
          const id = gameArg.split('=')[1];
          const idx = Math.max(0, GAMES.findIndex((g) => g.id === id));
          const ret = await mainWindow.webContents.executeJavaScript(
            `(()=>{const all=[...document.querySelectorAll('.nav-item.game')];if(all[${idx}]){all[${idx}].click();return 'clicked#'+${idx}+':'+all.length;}return 'none:'+all.length;})()`,
          );
          log('smoke-game-result', ret);
          await wait(1800);
        }
        const searchB64 = args.find((a) => a.startsWith('--smoke-search-b64='));
        const searchDemo = args.includes('--smoke-search-demo') ? '生日' : searchB64 ? Buffer.from(searchB64.split('=')[1] || '', 'base64').toString('utf8') : '';
        if (searchDemo) {
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const input=document.querySelector('.searchbox input');if(!input)return;const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;setter.call(input,${JSON.stringify(
              searchDemo,
            )});input.dispatchEvent(new Event('input',{bubbles:true}));})()`,
          );
          await wait(1600);
        }
        const chipIdxArg = args.find((a) => a.startsWith('--smoke-chip-index='));
        if (chipIdxArg) {
          const idx = Number(chipIdxArg.split('=')[1] || 0);
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.chip')][${idx}];if(el)el.click();return el?el.textContent:'none';})()`,
          );
          await wait(1500);
        }
        const chipArg = args.find((a) => a.startsWith('--smoke-chip='));
        if (chipArg) {
          const chip = chipArg.split('=')[1];
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.chip')].find(e=>e.textContent.includes(${JSON.stringify(chip)}));if(el)el.click();})()`,
          );
          await wait(1200);
        }
        if (args.includes('--smoke-video')) {
          const waitArg = args.find((a) => a.startsWith('--smoke-video-wait='));
          const ms = Number(waitArg ? waitArg.split('=')[1] : 25000);
          const ret = await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('含视频'));if(el){el.click();return 'video-on';}return 'no-video-btn';})()`,
          );
          log('smoke-video', ret);
          await wait(ms);
        }
        const cardArg = args.find((a) => a.startsWith('--smoke-card='));
        if (cardArg) {
          const idx = Number(cardArg.split('=')[1] || 0);
          const ret = await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=document.querySelectorAll('.card')[${idx}];if(el){el.click();return 'card#'+${idx};}return 'no-card';})()`,
          );
          log('smoke-card', ret);
          await wait(3500);
        }
        if (args.includes('--smoke-detail')) {
          await mainWindow.webContents.executeJavaScript(`document.querySelector('.card')?.click()`);
          await wait(3000);
        }
        const mediaSmoke = args.find((a) => a.startsWith('--smoke-media='));
        if (mediaSmoke) {
          const want = mediaSmoke.split('=')[1] === 'video' ? '视频' : '图片';
          const ret = await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.modal-foot button')].find(e=>e.textContent.trim().startsWith(${JSON.stringify(
              want,
            )}));if(el){el.click();return 'media-clicked:'+el.textContent;}return 'no-media-btn:'+[...document.querySelectorAll('.modal-foot button')].map(e=>e.textContent).join('|');})()`,
          );
          log('smoke-media', ret);
          await wait(700);
          if (args.includes('--smoke-confirm')) {
            const c = await mainWindow.webContents.executeJavaScript(
              `(()=>{const el=document.querySelector('.confirm-dialog .btn.primary, .confirm-dialog .btn.danger-solid');if(el){el.click();return 'confirmed';}return 'no-dialog';})()`,
            );
            log('smoke-confirm', c);
          }
          const waitArg = args.find((a) => a.startsWith('--smoke-media-wait='));
          const ms = Number(waitArg ? waitArg.split('=')[1] : want === '视频' ? 30000 : 8000);
          await wait(ms);
        }
        if (args.includes('--smoke-select')) {          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('全选本页'));if(el)el.click();})()`,
          );
          await wait(600);
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('button')].find(e=>e.textContent.includes('下载媒体'));if(el)el.click();})()`,
          );
          await wait(400);
        }
        if (args.includes('--smoke-sync')) {
          const r = await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('button')].find(e=>/同步全部官网|全部重新同步/.test(e.textContent));if(el){el.click();return 'sync-clicked';}return 'sync-btn-missing';})()`,
          );
          log('smoke-sync', r);
          await wait(26000);
        }
        if (args.includes('--smoke-download')) {
          const r = await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=document.querySelector('.card .icon-action[title="下载归档"]');if(el){el.click();return 'download-clicked';}return 'no-card';})()`,
          );
          log('smoke-download', r);
          await wait(10000);
        }
        if (args.includes('--smoke-settings')) {
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('设置'));if(el)el.click();})()`,
          );
          await wait(800);
        }
        if (args.includes('--smoke-downloads')) {
          await mainWindow.webContents.executeJavaScript(`document.querySelector('.modal-head .icon-btn.close')?.click()`);
          await wait(400);
          await mainWindow.webContents.executeJavaScript(
            `(()=>{const el=[...document.querySelectorAll('.nav-item')].find(e=>e.textContent.includes('下载记录'));if(el)el.click();})()`,
          );
          await wait(900);
        }
      } catch (err) {
        log('smoke-action-error', err.message);
      }
      if (args.includes('--smoke-dom')) {
        try {
          const info = await mainWindow.webContents.executeJavaScript(
            `JSON.stringify({modal:!!document.querySelector('.modal'),confirm:!!document.querySelector('.confirm-dialog'),cards:document.querySelectorAll('.card').length})`,
          );
          log('dom', info);
        } catch (err) {
          log('dom-error', err.message);
        }
      }
      try {
        const img = await mainWindow.webContents.capturePage();
        fs.writeFileSync(outPath, img.toPNG());
        log('captured', outPath);
      } catch (err) {
        log('capture-fail', err.message);
      }
      setTimeout(() => app.exit(0), 300);
    });
  }
}

/* ------------------------------------------------------------------ */
/* 同步                                                                 */
/* ------------------------------------------------------------------ */

async function startSync(gameId) {
  if (syncJob) return { ok: false, error: '已有同步任务正在进行，请稍候' };
  const game = getGame(gameId);
  if (!game) return { ok: false, error: '未知的游戏' };
  if (game.kind === 'none') return { ok: false, error: '该游戏官网暂未开放资讯接口' };

  const controller = new AbortController();
  syncJob = { gameId, controller, startedAt: Date.now() };
  try {
    const { items } = await syncGame(game, {
      signal: controller.signal,
      pageSize: store.getSettings().pageSize || 100,
      concurrency: 4,
      onProgress: (p) => send('sync:progress', { ...p, gameId }),
    });
    // 保留上次媒体扫描结果，避免每次同步都要重新扫视频
    const old = store.loadCache(gameId);
    const flags = new Map(old.items.filter((i) => i.hasVideo !== undefined).map((i) => [i.id, i.hasVideo]));
    for (const it of items) if (flags.has(it.id)) it.hasVideo = flags.get(it.id);
    store.saveCache(gameId, { syncedAt: Date.now(), items, mediaScannedAt: old.mediaScannedAt || 0 });
    send('sync:progress', { gameId, done: 1, total: 1, phase: '完成', finished: true });
    return { ok: true, count: items.length, ms: Date.now() - syncJob.startedAt };
  } catch (err) {
    const aborted = controller.signal.aborted;
    send('sync:progress', {
      gameId,
      done: 0,
      total: 1,
      phase: aborted ? '已取消' : `失败：${err.message}`,
      finished: true,
      error: aborted ? null : err.message,
    });
    return { ok: false, error: aborted ? '已取消' : err.message };
  } finally {
    syncJob = null;
  }
}

/* ------------------------------------------------------------------ */
/* 下载                                                                 */
/* ------------------------------------------------------------------ */

async function startDownload({ items, options }) {
  if (downloadJob) return { ok: false, error: '已有下载任务正在进行' };
  if (!Array.isArray(items) || !items.length) return { ok: false, error: '没有选择要下载的内容' };

  const controller = new AbortController();
  const settings = { ...store.getSettings(), ...(options || {}) };
  downloadJob = { controller, total: items.length, done: 0 };

  const results = [];
  let okCount = 0;
  let failCount = 0;
  let images = 0;
  let index = 0;

  const task = async (item, at) => {
    const game = getGame(item.gameId);
    if (!game) throw new Error('未知的游戏');
    if (controller.signal.aborted) throw new Error('已取消');
    const myIndex = ++index;
    const entry = store.addHistory({
      id: item.id,
      gameId: item.gameId,
      title: item.title,
      date: item.date,
      dir: '',
      kind: 'archive',
      at,
      status: 'downloading',
      failed: false,
      progress: { done: 0, total: 0, bytes: 0, bytesTotal: 0 },
    });
    send('download:history:updated', entry);
    send('download:progress', {
      index: myIndex,
      total: items.length,
      title: item.title,
      status: 'start',
      kind: 'archive',
      at,
      gameId: item.gameId,
    });
    let detail = store.getCachedDetail(item.gameId, item.id);
    if (!detail) {
      detail = await fetchDetail(game, item, controller.signal);
      store.setCachedDetail(item.gameId, item.id, detail);
    }
    const saved = await saveArticle({
      game,
      item,
      detail,
      settings,
      signal: controller.signal,
      onProgress: (p) => {
        const updated = store.updateHistory(item.gameId, item.id, at, {
          status: 'downloading',
          progress: { done: p.done || 0, total: p.total || 0, bytes: p.bytes || 0, bytesTotal: 0 },
        });
        if (updated) send('download:history:updated', updated);
        send('download:progress', {
          index: myIndex,
          total: items.length,
          title: item.title,
          status: 'images',
          stage: p.stage,
          done: p.done,
          stageTotal: p.total,
          bytes: p.bytes || 0,
          kind: 'archive',
          at,
          gameId: item.gameId,
        });
      },
    });
    const doneEntry = store.updateHistory(
      item.gameId,
      item.id,
      at,
      {
        status: 'done',
        dir: saved.dir,
        images: saved.images,
        videos: 0,
        failed: false,
        progress: { done: 1, total: 1, bytes: saved.bytes || 0, bytesTotal: 0 },
      },
      true,
    );
    if (doneEntry) send('download:history:updated', doneEntry);
    results.push({ id: item.id, ok: true, dir: saved.dir });
    okCount++;
    images += saved.images;
    send('download:progress', {
      index: myIndex,
      total: items.length,
      title: item.title,
      status: 'done',
      kind: 'archive',
      at,
      dir: saved.dir,
      gameId: item.gameId,
    });
  };

  const queue = [...items];
  const worker = async () => {
    while (queue.length) {
      if (controller.signal.aborted) return;
      const item = queue.shift();
      const at = Date.now();
      try {
        await task(item, at);
      } catch (err) {
        const cancelled = controller.signal.aborted || /已取消/.test(err.message);
        failCount++;
        const failEntry = store.updateHistory(
          item.gameId,
          item.id,
          at,
          {
            status: cancelled ? 'cancelled' : 'failed',
            failed: !cancelled,
            error: cancelled ? '已取消' : err.message,
          },
          true,
        );
        if (failEntry) send('download:history:updated', failEntry);
        results.push({ id: item.id, ok: false, error: err.message });
        send('download:progress', {
          index: ++index,
          total: items.length,
          title: item.title,
          status: 'failed',
          kind: 'archive',
          at,
          error: err.message,
          gameId: item.gameId,
        });
      }
    }
  };

  try {
    await Promise.all([worker(), worker()]);
  } finally {
    downloadJob = null;
  }

  return {
    ok: true,
    cancelled: controller.signal.aborted,
    total: items.length,
    succeeded: okCount,
    failed: failCount,
    images,
    results,
  };
}

/* ------------------------------------------------------------------ */
/* 只下载媒体（图片 / 视频）                                              */
/* ------------------------------------------------------------------ */

async function startMediaDownload({ items, types }) {
  if (downloadJob) return { ok: false, error: '已有下载任务正在进行' };
  if (!Array.isArray(items) || !items.length) return { ok: false, error: '没有选择要下载的内容' };
  const mediaTypes = (Array.isArray(types) ? types : ['image', 'video']).filter((t) => t === 'image' || t === 'video');
  if (!mediaTypes.length) return { ok: false, error: '请选择要下载的媒体类型' };

  const controller = new AbortController();
  const settings = { ...store.getSettings() };
  downloadJob = { controller, total: items.length };
  let index = 0;
  let okCount = 0;
  let failCount = 0;
  let skippedCount = 0;
  let imageCount = 0;
  let videoCount = 0;
  const results = [];

  const queue = [...items];
  const worker = async () => {
    while (queue.length) {
      if (controller.signal.aborted) return;
      const item = queue.shift();
      const myIndex = ++index;
      const at = Date.now();
      const entry = store.addHistory({
        id: item.id,
        gameId: item.gameId,
        title: item.title,
        date: item.date,
        dir: '',
        kind: 'media',
        at,
        status: 'downloading',
        failed: false,
        progress: { done: 0, total: 0, bytes: 0, bytesTotal: 0 },
      });
      send('download:history:updated', entry);
      send('download:progress', {
        mode: 'media',
        index: myIndex,
        total: items.length,
        title: item.title,
        status: 'start',
        kind: 'media',
        at,
        gameId: item.gameId,
      });
      try {
        const game = getGame(item.gameId);
        if (!game) throw new Error('未知的游戏');
        let detail = store.getCachedDetail(item.gameId, item.id);
        if (!detail) {
          detail = await fetchDetail(game, item, controller.signal);
          store.setCachedDetail(item.gameId, item.id, detail);
        }
        const saved = await saveMedia({
          game,
          item,
          detail,
          settings,
          types: mediaTypes,
          signal: controller.signal,
          onProgress: (p) => {
            const updated = store.updateHistory(item.gameId, item.id, at, {
              status: 'downloading',
              progress: { done: p.done || 0, total: p.total || 0, bytes: p.bytes || 0, bytesTotal: p.bytesTotal || 0 },
            });
            if (updated) send('download:history:updated', updated);
            send('download:progress', {
              mode: 'media',
              index: myIndex,
              total: items.length,
              title: item.title,
              status: 'stage',
              stage: p.stage,
              done: p.done,
              stageTotal: p.total,
              bytes: p.bytes || 0,
              bytesTotal: p.bytesTotal || 0,
              kind: p.kind,
              at,
              gameId: item.gameId,
            });
          },
        });
        if (saved.skipped) {
          skippedCount++;
          const skipEntry = store.updateHistory(
            item.gameId,
            item.id,
            at,
            { status: 'skipped', failed: false, error: saved.reason },
            true,
          );
          if (skipEntry) send('download:history:updated', skipEntry);
          send('download:progress', {
            mode: 'media',
            index: myIndex,
            total: items.length,
            title: item.title,
            status: 'skipped',
            at,
            error: saved.reason,
            gameId: item.gameId,
          });
          continue;
        }
        const doneEntry = store.updateHistory(
          item.gameId,
          item.id,
          at,
          {
            status: 'done',
            dir: saved.dir,
            images: saved.images,
            videos: saved.videos,
            failed: false,
            progress: { done: 1, total: 1, bytes: saved.bytes || 0, bytesTotal: 0 },
          },
          true,
        );
        if (doneEntry) send('download:history:updated', doneEntry);
        okCount++;
        imageCount += saved.images;
        videoCount += saved.videos;
        results.push({ id: item.id, ok: true, dir: saved.dir });
        send('download:progress', {
          mode: 'media',
          index: myIndex,
          total: items.length,
          title: item.title,
          status: 'done',
          at,
          dir: saved.dir,
          images: saved.images,
          videos: saved.videos,
          gameId: item.gameId,
        });
      } catch (err) {
        const cancelled = controller.signal.aborted || /已取消/.test(err.message);
        failCount++;
        const failEntry = store.updateHistory(
          item.gameId,
          item.id,
          at,
          { status: cancelled ? 'cancelled' : 'failed', failed: !cancelled, error: cancelled ? '已取消' : err.message },
          true,
        );
        if (failEntry) send('download:history:updated', failEntry);
        results.push({ id: item.id, ok: false, error: err.message });
        send('download:progress', {
          mode: 'media',
          index: myIndex,
          total: items.length,
          title: item.title,
          status: 'failed',
          at,
          error: err.message,
          gameId: item.gameId,
        });
      }
    }
  };

  try {
    await Promise.all([worker(), worker()]);
  } finally {
    downloadJob = null;
  }

  return {
    ok: true,
    cancelled: controller.signal.aborted,
    total: items.length,
    succeeded: okCount,
    failed: failCount,
    skipped: skippedCount,
    images: imageCount,
    videos: videoCount,
    results,
  };
}

/* ------------------------------------------------------------------ */
/* 视频扫描：逐篇拉详情确认是否真的含视频                                */
/* ------------------------------------------------------------------ */

async function startMediaScan({ gameId = 'all', force = false }) {
  if (scanJob) return { ok: false, error: '已有扫描任务正在进行' };
  const targets =
    gameId === 'all'
      ? GAMES.filter((g) => g.kind === 'content-v2').map((g) => g.id)
      : [gameId].filter((id) => {
          const g = getGame(id);
          return g && g.kind === 'content-v2';
        });
  if (!targets.length) return { ok: false, error: '没有可扫描的游戏' };

  const controller = new AbortController();
  scanJob = { controller, gameId };
  const summary = [];
  try {
    for (const gid of targets) {
      if (controller.signal.aborted) throw new Error('已取消');
      const game = getGame(gid);
      const cache = store.loadCache(gid);
      if (force) for (const it of cache.items) delete it.hasVideo;
      // 增量：只处理还没判断过的条目（新同步进来的自动包含在内）
      const pending = cache.items.filter((it) => it.hasVideo === undefined);
      const known = cache.items.filter((it) => it.hasVideo === true).length;
      send('media:scan:progress', {
        gameId: gid,
        done: 0,
        total: pending.length,
        phase: `扫描 ${game.name}`,
        videos: known,
        finished: false,
      });

      let done = 0;
      let failed = 0;
      const queue = [...pending];
      const worker = async () => {
        while (queue.length) {
          if (controller.signal.aborted) throw new Error('已取消');
          const item = queue.shift();
          try {
            // 只用详情判断，不落盘，避免扫描几千篇时把磁盘塞满
            const detail = await fetchDetail(game, item, controller.signal);
            item.hasVideo = collectMedia(detail).videos.length > 0;
          } catch {
            failed++;
          }
          done++;
          if (done % 10 === 0 || done === pending.length) {
            send('media:scan:progress', {
              gameId: gid,
              done,
              total: pending.length,
              phase: `扫描 ${game.name}`,
              videos: cache.items.filter((it) => it.hasVideo === true).length,
              finished: false,
            });
          }
        }
      };
      await Promise.all(new Array(Math.min(8, pending.length || 1)).fill(0).map(worker));

      cache.mediaScannedAt = Date.now();
      store.saveCache(gid, cache);
      const videos = cache.items.filter((it) => it.hasVideo === true).length;
      summary.push({ gameId: gid, scanned: done, videos, failed });
      send('media:scan:progress', {
        gameId: gid,
        done,
        total: pending.length,
        phase: `${game.name} 完成`,
        videos,
        finished: true,
      });
    }
    return { ok: true, summary };
  } catch (err) {
    const aborted = controller.signal.aborted;
    send('media:scan:progress', {
      gameId: scanJob?.gameId || gameId,
      done: 0,
      total: 0,
      phase: aborted ? '已取消' : `扫描失败：${err.message}`,
      finished: true,
      error: aborted ? null : err.message,
    });
    return { ok: false, error: aborted ? '已取消' : err.message };
  } finally {
    scanJob = null;
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                  */
/* ------------------------------------------------------------------ */

/** 只允许删除下载目录内部的条目，避免误删。 */
function removeEntryDirs(entries) {
  const root = path.resolve(store.getSettings().downloadDir);
  let count = 0;
  for (const h of entries || []) {
    if (!h.dir) continue;
    const p = path.resolve(h.dir);
    if (p === root || !p.startsWith(root + path.sep)) continue;
    try {
      fs.rmSync(p, { recursive: true, force: true });
      count++;
    } catch {}
  }
  return count;
}

function registerIpc() {
  ipcMain.handle('app:bootstrap', () => ({
    games: publicGames(),
    settings: store.getSettings(),
    stats: store.stats(),
    theme: themeState(),
    history: store.getHistory().slice(0, 60),
    dataDir: store.dataDir,
    version: app.getVersion(),
    platform: process.platform,
  }));

  ipcMain.handle('articles:query', (_e, params) => store.query(params || {}));

  ipcMain.handle('articles:detail', async (_e, { gameId, item, force }) => {
    const game = getGame(gameId);
    if (!game) throw new Error('未知的游戏');
    let detail = force ? null : store.getCachedDetail(gameId, item.id);
    const cached = Boolean(detail);
    if (!detail) {
      detail = await fetchDetail(game, item, undefined);
      store.setCachedDetail(gameId, item.id, detail);
    }
    const media = collectMedia(detail);
    const probed = media.videos.slice(0, 6);
    const sizes = await Promise.all(probed.map((u) => sizeOf(u)));
    const videoBytes = sizes.reduce((a, b) => a + b, 0);
    return {
      ...detail,
      cached,
      downloaded: store.isDownloaded(gameId, item.id),
      media: { images: media.images.length, videos: media.videos.length, videoBytes },
    };
  });

  ipcMain.handle('sync:start', (_e, { gameId }) => startSync(gameId));
  ipcMain.handle('sync:cancel', () => {
    if (syncJob) {
      syncJob.controller.abort();
      return { ok: true };
    }
    return { ok: false, error: '没有正在进行的同步' };
  });

  ipcMain.handle('download:start', (_e, params) => startDownload(params || {}));
  ipcMain.handle('download:cancel', () => {
    if (downloadJob) {
      downloadJob.controller.abort();
      return { ok: true };
    }
    return { ok: false, error: '没有正在进行的下载' };
  });
  ipcMain.handle('download:history', () => store.getHistory());
  ipcMain.handle('media:download', (_e, params) => startMediaDownload(params || {}));
  ipcMain.handle('media:scan', (_e, params) => startMediaScan(params || {}));
  ipcMain.handle('media:scan:cancel', () => {
    if (scanJob) {
      scanJob.controller.abort();
      return { ok: true };
    }
    return { ok: false, error: '没有正在进行的扫描' };
  });

  ipcMain.handle('download:remove', (_e, { keys, deleteFiles }) => {
    const removed = store.removeHistory(keys || []);
    const files = deleteFiles ? removeEntryDirs(removed) : 0;
    return { ok: true, removed: removed.length, files, history: store.getHistory() };
  });

  ipcMain.handle('download:clear', (_e, { deleteFiles }) => {
    const removed = store.clearHistory();
    const files = deleteFiles ? removeEntryDirs(removed) : 0;
    return { ok: true, removed: removed.length, files, history: store.getHistory() };
  });

  ipcMain.handle('app:relaunchAdmin', async () => {
    const exe = process.env.PORTABLE_EXECUTABLE_DIR
      ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, '米哈游官网资料库.exe')
      : process.execPath;
    const cmd = `Start-Process -FilePath '${exe.replace(/'/g, "''")}' -Verb RunAs`;
    try {
      spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', cmd], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      setTimeout(() => app.quit(), 300);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('settings:set', (_e, patch) => {
    const next = store.updateSettings(patch || {});
    if (patch && patch.theme) applyTheme(patch.theme);
    return next;
  });

  ipcMain.handle('dialog:chooseDir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: '选择下载保存位置',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('shell:openPath', async (_e, p) => {
    const r = await systemShell.openPath(p);
    log('openPath', JSON.stringify(r));
    return r;
  });
  ipcMain.handle('shell:showInFolder', async (_e, p) => {
    const r = await systemShell.showInFolder(p);
    log('showInFolder', JSON.stringify(r));
    return r;
  });
  ipcMain.handle('shell:openExternal', async (_e, url) => {
    const r = await systemShell.openExternal(url);
    log('openExternal', JSON.stringify(r));
    return r;
  });

  ipcMain.handle('app:clearCache', (_e, { gameId }) => {
    store.clearCache(gameId);
    return { ok: true, stats: store.stats() };
  });

  ipcMain.handle('app:devtools', () => {
    mainWindow?.webContents.toggleDevTools();
    return { ok: true };
  });
}

/* ------------------------------------------------------------------ */
/* 启动                                                                 */
/* ------------------------------------------------------------------ */

log('before-ready');

app.whenReady().then(() => {
  log('when-ready');
  const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || (isDev ? path.join(__dirname, '..') : path.dirname(app.getPath('exe')));
  store.init(app.getPath('userData'), exeDir);
  log('store-init', store.dataDir);
  const themeArg = args.find((a) => a.startsWith('--smoke-theme='));
  const initialTheme = themeArg ? themeArg.split('=')[1] : store.getSettings().theme || 'system';
  nativeTheme.themeSource = initialTheme;
  log('theme', initialTheme, 'dark=', nativeTheme.shouldUseDarkColors, 'argv=', process.argv.join(' '));

  Menu.setApplicationMenu(null);
  app.setAppUserModelId('com.qaq.mihoyo-hub');

  registerIpc();
  createWindow();
  applyTheme(initialTheme);

  if (args.includes('--shell-check')) {
    setTimeout(async () => {
      const dir = path.join(exeDir, 'data', 'downloads');
      fs.mkdirSync(dir, { recursive: true });
      const r1 = await systemShell.openPath(dir);
      log('shell-check openPath', JSON.stringify(r1));
      const r2 = await systemShell.openExternal('https://ys.mihoyo.com/main/');
      log('shell-check openExternal', JSON.stringify(r2));
      setTimeout(() => app.exit(0), 1200);
    }, 1200);
  }

  nativeTheme.on('updated', () => {
    applyTheme(themeSource);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  syncJob?.controller.abort();
  downloadJob?.controller.abort();
});
