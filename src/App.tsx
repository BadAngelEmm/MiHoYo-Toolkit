import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isDesktop } from './api';
import type {
  Article,
  ArticleDetail,
  Bootstrap,
  DownloadProgress,
  HistoryEntry,
  MediaScanProgress,
  QueryResult,
  Settings,
  SyncProgress,
} from './types';
import { Sidebar, type View } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { GameHero } from './components/GameHero';
import { FilterBar } from './components/FilterBar';
import { ArticleCard } from './components/ArticleCard';
import { ArticleDetail as DetailModal } from './components/ArticleDetail';
import { DownloadsPage } from './components/DownloadsPage';
import { SettingsPage } from './components/SettingsPage';
import { ConfirmDialog, type ConfirmOptions } from './components/ConfirmDialog';

const PAGE_SIZE = 60;

function luminance(hex: string) {
  const m = String(hex).replace('#', '');
  if (m.length !== 6) return 0.5;
  const rgb = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** 选对比度更高的文字颜色，避免浅色主题按钮上的白字看不清。 */
function inkFor(hex: string) {
  const L = luminance(hex);
  const white = 1.05 / (L + 0.05);
  const black = (L + 0.05) / 0.05;
  return white >= black ? '#ffffff' : '#141418';
}

function fmtBytes(n?: number) {
  const v = n || 0;
  if (v >= 1024 ** 3) return `${(v / 1024 ** 3).toFixed(2)} GB`;
  if (v >= 1024 ** 2) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  if (v >= 1024) return `${Math.round(v / 1024)} KB`;
  return `${v} B`;
}

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

const keyOfArticle = (it: Article) => `${it.gameId}:${it.id}`;
const keyOfHistory = (h: HistoryEntry) => `${h.gameId}:${h.id}:${h.at}`;

export default function App() {
  const [boot, setBoot] = useState<Bootstrap | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ kind: 'all' });
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [cats, setCats] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'new' | 'old' | 'title'>('new');
  const [videoOnly, setVideoOnly] = useState(false);
  const [result, setResult] = useState<QueryResult>({ total: 0, items: [], facets: {} });
  const [offset, setOffset] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
  const [detailItem, setDetailItem] = useState<Article | null>(null);
  const [detailData, setDetailData] = useState<ArticleDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [sync, setSync] = useState<{ gameId: string; progress: SyncProgress } | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [scan, setScan] = useState<MediaScanProgress | null>(null);
  const [download, setDownload] = useState<{
    mode: 'archive' | 'media';
    total: number;
    done: number;
    title: string;
    bytes?: number;
    bytesTotal?: number;
  } | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [dark, setDark] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const [downloadedKeys, setDownloadedKeys] = useState<Set<string>>(new Set());
  const [confirmOpts, setConfirmOpts] = useState<ConfirmOptions | null>(null);
  const confirmResolver = useRef<((v: boolean) => void) | null>(null);
  const autoSyncTried = useRef<Set<string>>(new Set());
  const scanTried = useRef<Set<string>>(new Set());
  const requestId = useRef(0);
  const itemMap = useRef<Map<string, Article>>(new Map());
  const anchorRef = useRef<{ key: string; index: number } | null>(null);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const askConfirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve;
      setConfirmOpts(opts);
    });
  }, []);

  const closeConfirm = useCallback((value: boolean) => {
    confirmResolver.current?.(value);
    confirmResolver.current = null;
    setConfirmOpts(null);
  }, []);

  const openExternalSafe = useCallback(
    async (url: string) => {
      try {
        const r = await api.openExternal(url);
        if (!r.ok) toast(r.error || '打开链接失败', r.copied ? 'info' : 'err');
      } catch (err) {
        toast(`打开链接失败：${String(err)}`, 'err');
      }
    },
    [toast],
  );

  const openPathSafe = useCallback(
    async (p: string) => {
      try {
        const r = await api.openPath(p);
        if (!r.ok) toast(r.error || '打开失败', r.copied ? 'info' : 'err');
      } catch (err) {
        toast(`打开失败：${String(err)}`, 'err');
      }
    },
    [toast],
  );

  /* ------------------------------ 启动 ------------------------------ */

  useEffect(() => {
    (async () => {
      if (!isDesktop) {
        setBootError('请在桌面应用里打开（当前是浏览器预览模式）。');
        return;
      }
      try {
        const b = await api.bootstrap();
        setBoot(b);
        setDark(b.theme.dark);
        document.documentElement.dataset.theme = b.theme.dark ? 'dark' : 'light';
        setHistory(b.history || []);
        setDownloadedKeys(new Set((b.history || []).filter((h) => !h.failed).map((h) => `${h.gameId}:${h.id}`)));
        if (b.settings.lastGame && b.settings.lastGame !== 'all') {
          const g = b.games.find((x) => x.id === b.settings.lastGame);
          if (g) setView({ kind: 'game', gameId: g.id });
        } else {
          setView({ kind: 'all' });
        }
      } catch (err) {
        setBootError(String(err));
      }
    })();
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    return api.onTheme((t) => {
      setDark(t.dark);
      document.documentElement.dataset.theme = t.dark ? 'dark' : 'light';
    });
  }, []);

  const refreshStats = useCallback(async () => {
    try {
      const b = await api.bootstrap();
      setBoot((cur) => (cur ? { ...cur, stats: b.stats, settings: b.settings } : b));
      setHistory(b.history || []);
      setDownloadedKeys(new Set((b.history || []).filter((h) => !h.failed).map((h) => `${h.gameId}:${h.id}`)));
    } catch {}
  }, []);

  /* ------------------------------ 事件订阅 ------------------------------ */

  useEffect(() => {
    if (!isDesktop) return;
    const offSync = api.onSyncProgress((p) => {
      setSync((cur) => (p.finished ? null : { gameId: p.gameId, progress: p }));
      if (p.finished) {
        if (p.error) toast(`同步失败：${p.error}`, 'err');
        else toast('同步完成', 'ok');
        refreshStats();
      }
    });
    const offDl = api.onDownloadProgress((p: DownloadProgress) => {
      if (p.status === 'start') {
        setDownload({ mode: p.mode === 'media' ? 'media' : 'archive', total: p.total, done: p.index - 1, title: p.title });
      } else if (p.status === 'stage' || p.status === 'images') {
        setDownload((cur) => (cur ? { ...cur, bytes: p.bytes || 0, bytesTotal: p.bytesTotal || 0 } : cur));
      } else if (p.status === 'done' || p.status === 'failed' || p.status === 'skipped') {
        setDownload((cur) => (cur ? { ...cur, done: p.index, title: p.title, bytes: 0, bytesTotal: 0 } : cur));
        if (p.status === 'failed') toast(`下载失败：${p.title}`, 'err');
      }
    });
    const offHistory = api.onDownloadHistory((entry) => {
      setHistory((prev) => {
        const k = keyOfHistory(entry);
        const idx = prev.findIndex((h) => keyOfHistory(h) === k);
        if (idx === -1) return [entry, ...prev].slice(0, 500);
        const next = [...prev];
        next[idx] = entry;
        return next;
      });
      if (entry.status === 'done') {
        setDownloadedKeys((prev) => new Set(prev).add(`${entry.gameId}:${entry.id}`));
      }
    });
    const offScan = api.onMediaScanProgress((p) => {
      setScan(p.finished ? null : p);
      if (p.finished) {
        if (p.error) toast(`视频扫描失败：${p.error}`, 'err');
        else if (p.total > 0) toast(`扫描完成：${p.videos || 0} 篇含视频`, 'ok');
        refreshStats();
        setRefreshToken((t) => t + 1);
      }
    });
    return () => {
      offSync();
      offDl();
      offHistory();
      offScan();
    };
  }, [toast, refreshStats]);

  /* ------------------------------ 查询 ------------------------------ */

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 220);
    return () => clearTimeout(t);
  }, [query]);

  const gameId = view.kind === 'game' ? view.gameId : 'all';
  const activeGame = useMemo(() => boot?.games.find((g) => g.id === gameId) || null, [boot, gameId]);

  const fetchList = useCallback(
    async (reset: boolean) => {
      if (!isDesktop) return;
      if (view.kind === 'downloads' || view.kind === 'settings') return;
      const myId = ++requestId.current;
      setListLoading(true);
      const nextOffset = reset ? 0 : offset;
      try {
        const res = await api.query({
          gameId: view.kind === 'game' ? view.gameId : 'all',
          keyword: debouncedQuery,
          cats,
          from,
          to,
          sort,
          offset: nextOffset,
          limit: PAGE_SIZE,
          videoOnly,
        });
        if (myId !== requestId.current) return;
        setResult((prev) => {
          if (reset) return res;
          const merged = [...prev.items, ...res.items];
          return { ...res, items: merged };
        });
        for (const it of res.items) itemMap.current.set(keyOfArticle(it), it);
        setOffset(nextOffset + res.items.length);
      } catch (err) {
        if (myId === requestId.current) toast(`读取失败：${String(err)}`, 'err');
      } finally {
        if (myId === requestId.current) setListLoading(false);
      }
    },
    [view, debouncedQuery, cats, from, to, sort, offset, videoOnly, toast],
  );

  useEffect(() => {
    setOffset(0);
    setSelection(new Set());
    setSelectionMode(false);
    anchorRef.current = null;
    if (view.kind === 'downloads' || view.kind === 'settings') return;
    fetchList(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.kind, gameId, debouncedQuery, JSON.stringify(cats), from, to, sort, videoOnly, refreshToken]);

  // 首次进入空游戏时自动同步
  useEffect(() => {
    if (!boot || view.kind !== 'game') return;
    const g = boot.games.find((x) => x.id === view.gameId);
    const st = boot.stats.find((s) => s.gameId === view.gameId);
    if (g?.support && st && st.count === 0 && !autoSyncTried.current.has(g.id) && !sync) {
      autoSyncTried.current.add(g.id);
      doSync(g.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot, view.kind, gameId]);

  /* ------------------------------ 动作 ------------------------------ */

  const doSync = useCallback(
    async (gid: string) => {
      if (!isDesktop || sync) return;
      setSync({ gameId: gid, progress: { gameId: gid, done: 0, total: 1, phase: '准备中' } });
      try {
        const res = await api.sync(gid);
        if (!res.ok && res.error && res.error !== '已取消') toast(`同步失败：${res.error}`, 'err');
        await refreshStats();
        setRefreshToken((t) => t + 1);
      } catch (err) {
        toast(`同步失败：${String(err)}`, 'err');
      } finally {
        setSync(null);
      }
    },
    [sync, refreshStats, toast],
  );

  const syncAll = useCallback(async () => {
    if (!boot || sync || syncingAll) return;
    setSyncingAll(true);
    let failed = 0;
    try {
      for (const g of boot.games.filter((x) => x.support)) {
        setSync({ gameId: g.id, progress: { gameId: g.id, done: 0, total: 1, phase: '准备中' } });
        const res = await api.sync(g.id);
        if (!res.ok) {
          failed++;
          if (res.error && res.error !== '已取消') toast(`「${g.name}」同步失败：${res.error}`, 'err');
        }
      }
      await refreshStats();
      setRefreshToken((t) => t + 1);
      if (!failed) toast('全部官网同步完成', 'ok');
    } catch (err) {
      toast(`同步失败：${String(err)}`, 'err');
    } finally {
      setSyncingAll(false);
      setSync(null);
    }
  }, [boot, sync, syncingAll, refreshStats, toast]);

  const runMediaScan = useCallback(
    async (scope: string, force = false) => {
      try {
        const r = await api.mediaScan({ gameId: scope, force });
        if (!r.ok && r.error && r.error !== '已取消') toast(`视频扫描失败：${r.error}`, 'err');
        await refreshStats();
        setRefreshToken((t) => t + 1);
      } catch (err) {
        toast(`视频扫描失败：${String(err)}`, 'err');
      }
    },
    [refreshStats, toast],
  );

  const cancelMediaScan = useCallback(async () => {
    await api.cancelMediaScan();
    setScan(null);
  }, []);

  useEffect(() => {
    if (!videoOnly || !boot) return;
    const scope = view.kind === 'game' ? view.gameId : 'all';
    const need =
      view.kind === 'game'
        ? (() => {
            const st = boot.stats.find((s) => s.gameId === scope);
            return Boolean(st && st.count > 0 && !st.mediaScannedAt);
          })()
        : boot.stats.some((s) => s.count > 0 && !s.mediaScannedAt);
    if (need && !scanTried.current.has(scope) && !scan) {
      scanTried.current.add(scope);
      runMediaScan(scope, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoOnly, boot, view.kind, gameId, runMediaScan, scan]);

  const openDetail = useCallback(async (item: Article) => {
    setDetailItem(item);
    setDetailData(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const d = await api.detail({ gameId: item.gameId, item });
      setDetailData(d);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : String(err));
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const runDownload = useCallback(
    async (items: Article[]) => {
      if (!isDesktop || !items.length) return;
      if (download) {
        toast('已有下载任务在进行', 'info');
        return;
      }
      if (items.length > 1) {
        const ok = await askConfirm({
          title: '批量归档',
          message: `确定要归档选中的 ${items.length} 篇内容吗？`,
          detail: '每篇会保存正文 HTML、Markdown、正文图片和 meta.json。',
          okText: '开始归档',
        });
        if (!ok) return;
      }
      setDownload({ mode: 'archive', total: items.length, done: 0, title: items[0].title });
      try {
        const res = await api.download({ items });
        if (res.ok) {
          toast(
            res.cancelled
              ? `已取消（成功 ${res.succeeded} / ${res.total}）`
              : `已归档 ${res.succeeded} 篇${res.failed ? `，失败 ${res.failed} 篇` : ''}`,
            res.failed ? 'info' : 'ok',
          );
          await refreshStats();
        } else {
          toast(`下载失败：${res.error || '未知错误'}`, 'err');
        }
      } catch (err) {
        toast(`下载失败：${String(err)}`, 'err');
      } finally {
        setDownload(null);
        setSelection(new Set());
        setSelectionMode(false);
      }
    },
    [download, refreshStats, toast, askConfirm],
  );

  const runMediaDownload = useCallback(
    async (items: Article[], types: Array<'image' | 'video'>) => {
      if (!isDesktop || !items.length) return;
      if (download) {
        toast('已有下载任务在进行', 'info');
        return;
      }
      if (types.includes('video')) {
        const ok = await askConfirm({
          title: '下载视频',
          message: `将下载 ${items.length} 篇内容里的视频。`,
          detail: '视频是官网原始文件，单个通常有几百 MB 到 1 GB，请确认磁盘空间充足。没有视频的篇目会自动跳过。',
          okText: '开始下载',
        });
        if (!ok) return;
      } else if (items.length > 10) {
        const ok = await askConfirm({
          title: '批量下载图片',
          message: `将下载选中的 ${items.length} 篇内容里的图片。`,
          detail: '没有图片的篇目会自动跳过。',
          okText: '开始下载',
        });
        if (!ok) return;
      }
      setDownload({ mode: 'media', total: items.length, done: 0, title: items[0].title });
      try {
        const res = await api.mediaDownload({ items, types });
        if (res.ok) {
          const what = [types.includes('image') ? `${res.images} 张图片` : '', types.includes('video') ? `${res.videos} 个视频` : '']
            .filter(Boolean)
            .join(' / ');
          const skipped = res.skipped ? `，${res.skipped} 篇没有对应媒体已跳过` : '';
          toast(
            res.cancelled
              ? `已取消（成功 ${res.succeeded} / ${res.total}）`
              : `已保存 ${res.succeeded} 篇的媒体：${what}${res.failed ? `，${res.failed} 篇失败` : ''}${skipped}`,
            res.failed ? 'info' : 'ok',
          );
          await refreshStats();
        } else {
          toast(`媒体下载失败：${res.error || '未知错误'}`, 'err');
        }
      } catch (err) {
        toast(`媒体下载失败：${String(err)}`, 'err');
      } finally {
        setDownload(null);
        setSelection(new Set());
        setSelectionMode(false);
      }
    },
    [download, refreshStats, toast, askConfirm],
  );

  const toggleSelect = useCallback((key: string) => {
    setSelection((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setSelectionMode(true);
  }, []);

  const selectRange = useCallback(
    (fromIdx: number, toIdx: number) => {
      const start = Math.min(fromIdx, toIdx);
      const end = Math.max(fromIdx, toIdx);
      setSelection((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i++) {
          const it = result.items[i];
          if (it) next.add(keyOfArticle(it));
        }
        return next;
      });
      setSelectionMode(true);
    },
    [result.items],
  );

  const handleCardClick = useCallback(
    (item: Article, index: number, e: React.MouseEvent) => {
      const key = keyOfArticle(item);
      if (e.shiftKey) {
        if (anchorRef.current) selectRange(anchorRef.current.index, index);
        else {
          anchorRef.current = { key, index };
          toggleSelect(key);
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || selectionMode) {
        toggleSelect(key);
        anchorRef.current = { key, index };
        return;
      }
      openDetail(item);
    },
    [selectionMode, toggleSelect, selectRange, openDetail],
  );

  const allVisibleSelected = result.items.length > 0 && result.items.every((it) => selection.has(keyOfArticle(it)));

  const toggleSelectVisible = useCallback(() => {
    if (allVisibleSelected) {
      setSelection(new Set());
    } else {
      setSelection(new Set(result.items.map((it) => keyOfArticle(it))));
    }
    setSelectionMode(true);
    anchorRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allVisibleSelected, result.items]);

  const exitSelection = useCallback(() => {
    setSelection(new Set());
    setSelectionMode(false);
    anchorRef.current = null;
  }, []);

  const selectedItems = useMemo(
    () => [...selection].map((k) => itemMap.current.get(k)).filter(Boolean) as Article[],
    [selection],
  );

  const changeSettings = useCallback(
    async (patch: Partial<Settings>) => {
      try {
        const next = await api.setSettings(patch);
        setBoot((cur) => (cur ? { ...cur, settings: next } : cur));
        if (patch.theme) setDark(next.theme === 'dark' ? true : next.theme === 'light' ? false : document.documentElement.dataset.theme === 'dark');
      } catch (err) {
        toast(String(err), 'err');
      }
    },
    [toast],
  );

  const toggleTheme = useCallback(() => {
    changeSettings({ theme: dark ? 'light' : 'dark' });
  }, [dark, changeSettings]);

  /* ------------------------------ 快捷键 ------------------------------ */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setFocusSignal((n) => n + 1);
        return;
      }
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing) {
        if (view.kind === 'all' || view.kind === 'game') {
          e.preventDefault();
          toggleSelectVisible();
        }
        return;
      }
      if (e.key === 'Escape' && !detailItem) {
        setSelection(new Set());
        setSelectionMode(false);
        anchorRef.current = null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailItem, view.kind, toggleSelectVisible]);

  /* ------------------------------ 渲染 ------------------------------ */

  if (bootError) {
    return (
      <div className="boot-error">
        <h1>无法启动</h1>
        <p>{bootError}</p>
      </div>
    );
  }

  if (!boot) {
    return (
      <div className="boot-loading">
        <span className="spinner big" />
        <p>正在准备资料库…</p>
      </div>
    );
  }

  const totalCount = boot.stats.reduce((a, s) => a + s.count, 0);
  const activeStat = boot.stats.find((s) => s.gameId === gameId);

  const selectGame = (v: View) => {
    setView(v);
    setQuery('');
    setCats([]);
    setFrom('');
    setTo('');
    setVideoOnly(false);
    if (v.kind === 'game') changeSettings({ lastGame: v.gameId });
    else if (v.kind === 'all') changeSettings({ lastGame: 'all' });
  };

  const headerPlaceholder =
    view.kind === 'game' && activeGame ? `在「${activeGame.name}」里搜索…` : '搜索所有游戏官网的资讯、公告、活动…';

  const accent = view.kind === 'game' && activeGame ? activeGame.accent : '#5b8def';
  const accent2 = view.kind === 'game' && activeGame ? activeGame.accent2 : '#c9a063';
  const accentInk = inkFor(accent);

  return (
    <div className="app" style={{ ['--accent' as string]: accent, ['--accent2' as string]: accent2, ['--accent-ink' as string]: accentInk }}>
      <Sidebar
        games={boot.games}
        stats={Object.fromEntries(boot.stats.map((s) => [s.gameId, s]))}
        view={view}
        onSelect={selectGame}
        total={totalCount}
        downloading={download ? 1 : 0}
        version={boot.version}
      />

      <div className="main">
        <TitleBar
          query={query}
          onQuery={setQuery}
          dark={dark}
          onToggleTheme={toggleTheme}
          placeholder={headerPlaceholder}
          focusSignal={focusSignal}
        />

        <div className="scroll-area">
          {(view.kind === 'all' || view.kind === 'game') && (
            <>
              <GameHero
                game={view.kind === 'game' ? activeGame : null}
                total={view.kind === 'game' ? activeStat?.count || 0 : totalCount}
                syncedAt={view.kind === 'game' ? activeStat?.syncedAt || 0 : Math.max(0, ...boot.stats.map((s) => s.syncedAt))}
                syncing={view.kind === 'game' ? sync?.gameId === gameId : Boolean(sync) || syncingAll}
                progressText={sync?.progress.phase}
                onSync={() => {
                  if (view.kind === 'game') doSync(gameId);
                  else syncAll();
                }}
                gameCount={boot.games.filter((g) => g.support).length}
                onOpenSite={() => {
                  const url = view.kind === 'game' ? activeGame?.site : boot.games.find((g) => g.id === 'ys')?.site;
                  if (url) openExternalSafe(url);
                }}
              />

              {view.kind === 'game' && activeGame && !activeGame.support ? (
                <div className="placeholder">
                  <div className="placeholder-icon">◎</div>
                  <h3>{activeGame.name} 的官网目前没有可抓取的资讯接口</h3>
                  <p>这款游戏（或它的官网）还没开放公告/新闻的数据入口，可以先直接去官网看看。</p>
                  <button className="btn primary" onClick={() => openExternalSafe(activeGame.site)}>
                    打开 {activeGame.name} 官网
                  </button>
                </div>
              ) : (
                <>
                  <FilterBar
                    facets={result.facets}
                    cats={cats}
                    onCats={setCats}
                    from={from}
                    to={to}
                    onFrom={setFrom}
                    onTo={setTo}
                    sort={sort}
                    onSort={setSort}
                    videoOnly={videoOnly}
                    onVideoOnly={setVideoOnly}
                    scanning={Boolean(scan)}
                    scanDone={scan?.done || 0}
                    scanTotal={scan?.total || 0}
                    scanPhase={scan?.phase || ''}
                    onCancelScan={cancelMediaScan}
                    onRescan={(force) => {
                      const scope = view.kind === 'game' ? view.gameId : 'all';
                      scanTried.current.delete(scope);
                      runMediaScan(scope, force);
                    }}
                    selectionCount={selection.size}
                    selectionMode={selectionMode}
                    allVisibleSelected={allVisibleSelected}
                    onEnterSelection={() => setSelectionMode(true)}
                    onExitSelection={exitSelection}
                    onToggleSelectVisible={toggleSelectVisible}
                    onClearSelection={exitSelection}
                    onDownloadSelected={() => runDownload(selectedItems)}
                    onDownloadSelectedMedia={(types) => runMediaDownload(selectedItems, types)}
                    downloading={Boolean(download)}
                  />

                  <div className="list-head">
                    <span>
                      共 <b>{result.total.toLocaleString()}</b> 篇
                      {listLoading && <span className="mini-spinner" />}
                    </span>
                    {(cats.length > 0 || videoOnly) && (
                      <button
                        className="link-btn"
                        onClick={() => {
                          setCats([]);
                          setVideoOnly(false);
                        }}
                      >
                        清除筛选
                      </button>
                    )}
                  </div>

                  {result.items.length === 0 && !listLoading ? (
                    <div className="placeholder">
                      <div className="placeholder-icon">{debouncedQuery || cats.length || from || to || videoOnly ? '⌕' : '↻'}</div>
                      <h3>{debouncedQuery || cats.length || from || to || videoOnly ? '没有找到符合条件的内容' : '这里还是空的'}</h3>
                      <p>
                        {debouncedQuery || cats.length || from || to || videoOnly
                          ? '换个关键词，或者放宽日期与分类条件试试。'
                          : view.kind === 'game'
                            ? '点上面的「同步官网」把这款游戏的资料抓下来。'
                            : '先去左侧某个游戏里同步一次，全部资料就会汇总到这里。'}
                      </p>
                      {(debouncedQuery || cats.length || from || to || videoOnly) && (
                        <button
                          className="btn ghost"
                          onClick={() => {
                            setQuery('');
                            setCats([]);
                            setFrom('');
                            setTo('');
                            setVideoOnly(false);
                          }}
                        >
                          清除全部筛选
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="card-list">
                      {result.items.map((it, i) => (
                        <ArticleCard
                          key={keyOfArticle(it)}
                          item={it}
                          game={boot.games.find((g) => g.id === it.gameId)}
                          selected={selection.has(keyOfArticle(it))}
                          selectionMode={selectionMode}
                          downloaded={downloadedKeys.has(keyOfArticle(it))}
                          onToggleSelect={() => toggleSelect(keyOfArticle(it))}
                          onOpen={handleCardClick}
                          onOpenDetail={openDetail}
                          onDownload={(x) => runDownload([x])}
                          index={i}
                        />
                      ))}
                    </div>
                  )}

                  {result.items.length < result.total && (
                    <div className="load-more">
                      <button className="btn ghost" onClick={() => fetchList(false)} disabled={listLoading}>
                        {listLoading ? '加载中…' : `加载更多（还有 ${(result.total - result.items.length).toLocaleString()} 篇）`}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {view.kind === 'downloads' && (
            <DownloadsPage
              history={history}
              games={boot.games}
              onOpenPath={(p) => openPathSafe(p)}
              onShowInFolder={async (p) => {
                const r = await api.showInFolder(p);
                if (!r.ok) toast(`定位失败：${r.error || ''}`, 'err');
              }}
              onOpenDir={() => openPathSafe(boot.settings.downloadDir)}
              onRefresh={async () => setHistory(await api.history())}
              onRemove={async (keys, deleteFiles) => {
                const ok = await askConfirm({
                  title: deleteFiles ? '删除记录和文件' : '删除记录',
                  message: `确定删除选中的 ${keys.length} 条${deleteFiles ? '记录及其本地文件' : '下载记录'}吗？`,
                  detail: deleteFiles ? '本地文件夹会被永久删除，无法恢复。' : '只删除记录，已经下载的文件会保留在磁盘上。',
                  okText: '删除',
                  danger: deleteFiles,
                });
                if (!ok) return;
                const r = await api.removeDownloads({ keys, deleteFiles });
                setHistory(r.history);
                setDownloadedKeys(new Set(r.history.filter((h) => !h.failed).map((h) => `${h.gameId}:${h.id}`)));
                toast(`已删除 ${r.removed} 条记录${deleteFiles ? `、${r.files} 个文件夹` : ''}`, 'ok');
              }}
              onClear={async (deleteFiles) => {
                const ok = await askConfirm({
                  title: '清空下载记录',
                  message: `确定清空全部 ${history.length} 条下载记录吗？`,
                  detail: deleteFiles ? '本地文件也会一并删除。' : '只清空记录，已经下载的文件会保留在磁盘上。',
                  okText: '清空',
                  danger: true,
                });
                if (!ok) return;
                const r = await api.clearDownloads({ deleteFiles });
                setHistory(r.history);
                setDownloadedKeys(new Set());
                toast(`已清空 ${r.removed} 条记录`, 'ok');
              }}
            />
          )}

          {view.kind === 'settings' && (
            <SettingsPage
              settings={boot.settings}
              theme={{ dark, source: boot.settings.theme }}
              games={boot.games}
              stats={boot.stats}
              dataDir={boot.dataDir}
              version={boot.version}
              electronVersion={api.versions?.electron}
              onChange={changeSettings}
              onChooseDir={async () => {
                const dir = await api.chooseDir();
                if (dir) changeSettings({ downloadDir: dir });
              }}
              onOpenPath={(p) => openPathSafe(p)}
              onClear={async (gid) => {
                const res = await api.clearCache(gid);
                setBoot((cur) => (cur ? { ...cur, stats: res.stats } : cur));
                toast('已清空索引', 'ok');
                setRefreshToken((t) => t + 1);
              }}
              onClearAll={async () => {
                for (const g of boot.games) {
                  if (g.support) await api.clearCache(g.id);
                }
                await refreshStats();
                toast('已清空全部索引', 'ok');
                setRefreshToken((t) => t + 1);
              }}
              onRelaunchAdmin={async () => {
                const r = await api.relaunchAdmin();
                if (!r.ok) toast(`重启失败：${r.error || '未知错误'}`, 'err');
              }}
            />
          )}
        </div>

        <footer className="statusbar">
          <div className="status-left">
            <span className="status-dot" />
            <span>内容来自各游戏官网公开页面</span>
            <span className="status-sep">·</span>
            <span>{boot.games.filter((g) => g.support).length} 个数据源</span>
          </div>
          {sync && (
            <div className="status-progress">
              <span>同步 {boot.games.find((g) => g.id === sync.gameId)?.name}</span>
              <div className="progress">
                <i style={{ width: `${Math.max(4, Math.min(100, (sync.progress.done / Math.max(1, sync.progress.total)) * 100))}%` }} />
              </div>
              <span className="status-phase">{sync.progress.phase}</span>
              <button className="link-btn" onClick={() => api.cancelSync()}>
                取消
              </button>
            </div>
          )}
          {download && (
            <div className="status-progress">
              <span>
                {download.mode === 'media' ? '媒体' : '下载'} {download.done}/{download.total}
                {download.bytesTotal
                  ? ` · ${Math.min(100, Math.round(((download.bytes || 0) / download.bytesTotal) * 100))}% · ${fmtBytes(
                      download.bytes,
                    )}/${fmtBytes(download.bytesTotal)}`
                  : ''}
              </span>
              <div className="progress">
                <i
                  style={{
                    width: `${
                      download.bytesTotal
                        ? Math.min(100, ((download.bytes || 0) / download.bytesTotal) * 100)
                        : Math.max(4, (download.done / Math.max(1, download.total)) * 100)
                    }%`,
                  }}
                />
              </div>
              <span className="status-phase ellipsis">{download.title}</span>
              <button className="link-btn" onClick={() => api.cancelDownload()}>
                取消
              </button>
            </div>
          )}
        </footer>
      </div>

      <DetailModal
        item={detailItem}
        game={detailItem ? boot.games.find((g) => g.id === detailItem.gameId) : undefined}
        detail={detailData}
        loading={detailLoading}
        error={detailError}
        onClose={() => {
          setDetailItem(null);
          setDetailData(null);
          setDetailError(null);
        }}
        onDownload={(it) => runDownload([it])}
        onDownloadMedia={(it, types) => runMediaDownload([it], types)}
        downloading={Boolean(download)}
        downloaded={Boolean(detailData?.downloaded)}
        onOpenExternal={(u) => openExternalSafe(u)}
      />

      <ConfirmDialog open={Boolean(confirmOpts)} options={confirmOpts} onConfirm={() => closeConfirm(true)} onCancel={() => closeConfirm(false)} />

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
