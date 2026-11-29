'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { GAMES, getGame } = require('./games');

const DEFAULTS = {
  theme: 'system',
  downloadDir: '',
  pageSize: 100,
  concurrency: 4,
  includeVideo: false,
  lastGame: 'all',
  listDensity: 'comfortable',
};

class Store {
  constructor() {
    this.dataDir = '';
    this.settings = { ...DEFAULTS };
    this.caches = new Map(); // gameId -> { syncedAt, items }
    this.details = new Map(); // `${gameId}:${id}` -> detail
    this.history = [];
    this.ready = false;
  }

  init(baseDir, exeDir) {
    // 优先使用 exe 同级的 data 目录（免安装、便携）；不可写则退回用户数据目录
    const portable = path.join(exeDir || baseDir, 'data');
    let dir = portable;
    try {
      fs.mkdirSync(portable, { recursive: true });
      fs.accessSync(portable, fs.constants.W_OK);
    } catch {
      dir = path.join(baseDir, 'data');
      fs.mkdirSync(dir, { recursive: true });
    }
    this.dataDir = dir;
    for (const sub of ['cache', 'detail', 'downloads', 'logs']) {
      fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    this.settings = { ...DEFAULTS, ...this.readJSON(path.join(dir, 'settings.json'), {}) };
    if (!this.settings.downloadDir) {
      this.settings.downloadDir = path.join(dir, 'downloads');
    }
    fs.mkdirSync(this.settings.downloadDir, { recursive: true });
    this.history = this.readJSON(path.join(dir, 'downloads.json'), []);
    // 上次异常退出时残留的“下载中”记录，标记为中断
    let dirty = false;
    this.history = this.history.map((h) => {
      if (h.status === 'downloading') {
        dirty = true;
        return { ...h, status: 'failed', failed: true, error: '上次下载中断' };
      }
      return h;
    });
    if (dirty) this.writeJSON(path.join(dir, 'downloads.json'), this.history);
    this.ready = true;
  }

  readJSON(file, fallback) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return fallback;
    }
  }

  writeJSON(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value), 'utf8');
    fs.renameSync(tmp, file);
  }

  /* ------------------------------ 设置 ------------------------------ */

  getSettings() {
    return { ...this.settings };
  }

  updateSettings(patch) {
    this.settings = { ...this.settings, ...patch };
    if (patch.downloadDir) fs.mkdirSync(this.settings.downloadDir, { recursive: true });
    this.writeJSON(path.join(this.dataDir, 'settings.json'), this.settings);
    return this.getSettings();
  }

  /* ------------------------------ 索引 ------------------------------ */

  cacheFile(gameId) {
    return path.join(this.dataDir, 'cache', `${gameId}.json`);
  }

  loadCache(gameId) {
    if (this.caches.has(gameId)) return this.caches.get(gameId);
    const data = this.readJSON(this.cacheFile(gameId), { syncedAt: 0, items: [] });
    if (!Array.isArray(data.items)) data.items = [];
    this.caches.set(gameId, data);
    return data;
  }

  saveCache(gameId, payload) {
    this.caches.set(gameId, payload);
    this.writeJSON(this.cacheFile(gameId), payload);
  }

  clearCache(gameId) {
    this.caches.delete(gameId);
    try {
      fs.rmSync(this.cacheFile(gameId), { force: true });
    } catch {}
  }

  stats() {
    return GAMES.map((g) => {
      const c = this.loadCache(g.id);
      return {
        gameId: g.id,
        count: c.items.length,
        syncedAt: c.syncedAt || 0,
        mediaScannedAt: c.mediaScannedAt || 0,
      };
    });
  }

  /* ------------------------------ 查询 ------------------------------ */

  allItems(gameId) {
    if (gameId && gameId !== 'all') {
      const g = getGame(gameId);
      if (!g || g.kind === 'none') return [];
      return this.loadCache(gameId).items;
    }
    const out = [];
    for (const g of GAMES) {
      if (g.kind === 'none') continue;
      for (const it of this.loadCache(g.id).items) out.push({ ...it, gameId: g.id });
    }
    return out;
  }

  query({ gameId = 'all', keyword = '', cats = [], from = '', to = '', sort = 'new', offset = 0, limit = 60, videoOnly = false }) {
    const kw = String(keyword || '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const fromTs = from ? Date.parse(from) : 0;
    const toTs = to ? Date.parse(to) + 86399999 : 0;
    const catSet = new Set(cats || []);

    let items = this.allItems(gameId);
    const matchesText = (it) => {
      if (!kw.length) return true;
      const hay = `${it.title} ${it.intro || ''}`.toLowerCase();
      return kw.every((k) => hay.includes(k));
    };

    // 先做文本/时间/视频过滤（分类计数基于此）
    let base = items.filter((it) => {
      if (fromTs && it.ts < fromTs) return false;
      if (toTs && it.ts > toTs) return false;
      if (videoOnly && it.hasVideo !== true) return false;
      return matchesText(it);
    });

    const facetCounts = {};
    for (const it of base) {
      for (const c of it.cats || []) facetCounts[c] = (facetCounts[c] || 0) + 1;
    }

    let filtered = catSet.size ? base.filter((it) => (it.cats || []).some((c) => catSet.has(c))) : base;

    filtered.sort((a, b) => {
      if (sort === 'old') return a.ts - b.ts;
      if (sort === 'title') return a.title.localeCompare(b.title, 'zh-Hans-CN');
      return b.ts - a.ts;
    });

    const total = filtered.length;
    const page = filtered.slice(offset, offset + limit).map((it) => ({
      ...it,
      gameId: it.gameId || gameId,
    }));
    return { total, items: page, facets: facetCounts };
  }

  /* ------------------------------ 详情 ------------------------------ */

  detailKey(gameId, id) {
    return `${gameId}:${id}`;
  }

  detailFile(gameId, id) {
    return path.join(this.dataDir, 'detail', gameId, `${id}.json`);
  }

  getCachedDetail(gameId, id) {
    const key = this.detailKey(gameId, id);
    if (this.details.has(key)) return this.details.get(key);
    const d = this.readJSON(this.detailFile(gameId, id), null);
    if (d) this.details.set(key, d);
    return d;
  }

  setCachedDetail(gameId, id, detail) {
    const key = this.detailKey(gameId, id);
    this.details.set(key, detail);
    this.writeJSON(this.detailFile(gameId, id), detail);
  }

  /* ------------------------------ 下载记录 ------------------------------ */

  getHistory() {
    return this.history.slice(0, 500);
  }

  addHistory(entry) {
    this.history = [entry, ...this.history.filter((h) => !(h.gameId === entry.gameId && h.id === entry.id))].slice(0, 500);
    this.writeJSON(path.join(this.dataDir, 'downloads.json'), this.history);
    return entry;
  }

  updateHistory(gameId, id, at, patch, persist = false) {
    const idx = this.history.findIndex((h) => h.gameId === gameId && h.id === id && h.at === at);
    if (idx === -1) return null;
    const next = { ...this.history[idx], ...patch };
    if (patch.progress) next.progress = { ...patch.progress };
    this.history[idx] = next;
    if (persist) this.writeJSON(path.join(this.dataDir, 'downloads.json'), this.history);
    return next;
  }

  isDownloaded(gameId, id) {
    return this.history.some((h) => h.gameId === gameId && h.id === id && !h.failed);
  }

  historyKey(h) {
    return `${h.gameId}:${h.id}:${h.at}`;
  }

  removeHistory(keys) {
    const set = new Set(keys || []);
    const removed = this.history.filter((h) => set.has(this.historyKey(h)));
    this.history = this.history.filter((h) => !set.has(this.historyKey(h)));
    this.writeJSON(path.join(this.dataDir, 'downloads.json'), this.history);
    return removed;
  }

  clearHistory() {
    const removed = this.history;
    this.history = [];
    this.writeJSON(path.join(this.dataDir, 'downloads.json'), []);
    return removed;
  }
}

module.exports = new Store();
