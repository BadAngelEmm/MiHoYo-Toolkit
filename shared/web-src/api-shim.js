/* 精简版前端桥接：把 Electron IPC 的 window.api 换成对本地 Python 服务的 fetch 调用。 */
(function () {
  const listeners = {
    sync: [],
    download: [],
    history: [],
    scan: [],
    theme: [],
  };
  let seq = 0;
  let lastTheme = null;
  let pendingDownloadDone = null;
  let pendingDownloadMode = null;

  function emit(type, payload) {
    (listeners[type] || []).forEach((fn) => {
      try {
        fn(payload);
      } catch (e) {
        console.error(e);
      }
    });
  }

  function on(type) {
    return (cb) => {
      listeners[type].push(cb);
      return () => {
        listeners[type] = listeners[type].filter((f) => f !== cb);
      };
    };
  }

  async function apiFetch(url, options) {
    const res = await fetch(url, Object.assign({ cache: 'no-store' }, options || {}));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function post(path, body) {
    return apiFetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
  }

  async function poll() {
    try {
      const data = await apiFetch('/api/state?since=' + seq);
      seq = data.seq || seq;
      for (const ev of data.events || []) {
        const payload = ev.payload;
        if (ev.type === 'sync') emit('sync', payload);
        else if (ev.type === 'download') emit('download', payload);
        else if (ev.type === 'history') emit('history', payload);
        else if (ev.type === 'scan') emit('scan', payload);
        else if (ev.type === 'theme') emit('theme', payload);
        else if (ev.type === 'download:done') {
          if (pendingDownloadDone) {
            const resolve = pendingDownloadDone;
            pendingDownloadDone = null;
            resolve(Object.assign({ ok: true }, payload));
          }
        }
      }
      if (data.theme && JSON.stringify(data.theme) !== JSON.stringify(lastTheme)) {
        lastTheme = data.theme;
        emit('theme', data.theme);
      }
      // 页面存活心跳，服务端据此判断是否退出
      fetch('/api/ping').catch(() => {});
    } catch (e) {
      /* 服务还没起来时忽略 */
    } finally {
      setTimeout(poll, 400);
    }
  }

  function waitDownload(mode) {
    pendingDownloadMode = mode;
    return new Promise((resolve) => {
      pendingDownloadDone = resolve;
      // 兜底：60 分钟没有完成事件就直接返回，避免永远挂起
      setTimeout(() => {
        if (pendingDownloadDone === resolve) {
          pendingDownloadDone = null;
          resolve({ ok: false, error: '下载超时或服务中断' });
        }
      }, 60 * 60 * 1000);
    });
  }

  const api = {
    platform: 'win32',
    versions: { electron: '', chrome: 'WebView2', node: '' },

    bootstrap: () => apiFetch('/api/bootstrap'),
    query: (p) => {
      const q = new URLSearchParams();
      q.set('gameId', p.gameId || 'all');
      q.set('keyword', p.keyword || '');
      q.set('cats', (p.cats || []).join(','));
      q.set('from', p.from || '');
      q.set('to', p.to || '');
      q.set('sort', p.sort || 'new');
      q.set('offset', String(p.offset || 0));
      q.set('limit', String(p.limit || 60));
      q.set('videoOnly', p.videoOnly ? '1' : '0');
      return apiFetch('/api/query?' + q.toString());
    },
    detail: (p) => apiFetch('/api/detail?gameId=' + encodeURIComponent(p.gameId) + '&id=' + encodeURIComponent(p.item.id)),

    sync: (gameId) => {
      post('/api/sync', { gameId }).catch(() => {});
      return Promise.resolve({ ok: true });
    },
    cancelSync: () => post('/api/sync/cancel'),
    onSyncProgress: on('sync'),

    download: (p) => {
      const promise = waitDownload('archive');
      post('/api/download', { items: p.items }).catch((e) => {
        if (pendingDownloadDone) {
          const resolve = pendingDownloadDone;
          pendingDownloadDone = null;
          resolve({ ok: false, error: String(e) });
        }
      });
      return promise;
    },
    mediaDownload: (p) => {
      const promise = waitDownload('media');
      post('/api/media', { items: p.items, types: p.types }).catch((e) => {
        if (pendingDownloadDone) {
          const resolve = pendingDownloadDone;
          pendingDownloadDone = null;
          resolve({ ok: false, error: String(e) });
        }
      });
      return promise;
    },
    cancelDownload: () => post('/api/download/cancel'),
    onDownloadProgress: on('download'),
    onDownloadHistory: on('history'),
    history: () => apiFetch('/api/history'),
    removeDownloads: (p) => post('/api/history/remove', p),
    clearDownloads: (p) => post('/api/history/clear', p),

    mediaScan: (p) => {
      post('/api/media/scan', p).catch(() => {});
      return Promise.resolve({ ok: true });
    },
    cancelMediaScan: () => post('/api/media/scan/cancel'),
    onMediaScanProgress: on('scan'),

    setSettings: (patch) => post('/api/settings', patch),
    chooseDir: () => post('/api/choose-dir').then((r) => r.path),
    openPath: (p) => post('/api/open', { path: p }),
    showInFolder: (p) => post('/api/show', { path: p }),
    openExternal: (url) => post('/api/open', { url }),
    clearCache: (gameId) => post('/api/clear-cache', { gameId }),
    onTheme: on('theme'),
    devtools: () => Promise.resolve({ ok: false }),
    relaunchAdmin: () => Promise.resolve({ ok: false, error: '精简版不支持' }),
  };

  window.api = api;
  setTimeout(poll, 200);
})();
