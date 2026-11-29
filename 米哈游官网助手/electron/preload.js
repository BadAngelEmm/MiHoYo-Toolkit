'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const handler = (_e, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
};

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },

  bootstrap: () => ipcRenderer.invoke('app:bootstrap'),

  query: (params) => ipcRenderer.invoke('articles:query', params),
  detail: (params) => ipcRenderer.invoke('articles:detail', params),

  sync: (gameId) => ipcRenderer.invoke('sync:start', { gameId }),
  cancelSync: () => ipcRenderer.invoke('sync:cancel'),
  onSyncProgress: on('sync:progress'),

  download: (params) => ipcRenderer.invoke('download:start', params),
  mediaDownload: (params) => ipcRenderer.invoke('media:download', params),
  mediaScan: (params) => ipcRenderer.invoke('media:scan', params),
  cancelMediaScan: () => ipcRenderer.invoke('media:scan:cancel'),
  onMediaScanProgress: on('media:scan:progress'),
  cancelDownload: () => ipcRenderer.invoke('download:cancel'),
  onDownloadProgress: on('download:progress'),
  onDownloadHistory: on('download:history:updated'),
  history: () => ipcRenderer.invoke('download:history'),
  removeDownloads: (params) => ipcRenderer.invoke('download:remove', params),
  clearDownloads: (params) => ipcRenderer.invoke('download:clear', params),
  relaunchAdmin: () => ipcRenderer.invoke('app:relaunchAdmin'),

  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  chooseDir: () => ipcRenderer.invoke('dialog:chooseDir'),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  showInFolder: (p) => ipcRenderer.invoke('shell:showInFolder', p),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  clearCache: (gameId) => ipcRenderer.invoke('app:clearCache', { gameId }),

  onTheme: on('theme:changed'),
  devtools: () => ipcRenderer.invoke('app:devtools'),
});
