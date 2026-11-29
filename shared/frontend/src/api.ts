import type {
  Article,
  ArticleDetail,
  Bootstrap,
  DownloadProgress,
  HistoryEntry,
  MediaScanProgress,
  QueryParams,
  QueryResult,
  Settings,
  SyncProgress,
  ThemeState,
} from './types';

type Unsubscribe = () => void;

interface DesktopApi {
  bootstrap(): Promise<Bootstrap>;
  query(params: QueryParams): Promise<QueryResult>;
  detail(params: { gameId: string; item: Article; force?: boolean }): Promise<ArticleDetail>;
  sync(gameId: string): Promise<{ ok: boolean; count?: number; error?: string; ms?: number }>;
  cancelSync(): Promise<{ ok: boolean }>;
  onSyncProgress(cb: (p: SyncProgress) => void): Unsubscribe;
  download(params: { items: Article[]; options?: Partial<Settings> }): Promise<{
    ok: boolean;
    cancelled?: boolean;
    total?: number;
    succeeded?: number;
    failed?: number;
    images?: number;
    error?: string;
  }>;
  mediaDownload(params: { items: Article[]; types: Array<'image' | 'video'> }): Promise<{
    ok: boolean;
    cancelled?: boolean;
    total?: number;
    succeeded?: number;
    failed?: number;
    skipped?: number;
    images?: number;
    videos?: number;
    error?: string;
  }>;
  mediaScan(params: { gameId: string; force?: boolean }): Promise<{ ok: boolean; error?: string; summary?: Array<{ gameId: string; scanned: number; videos: number }> }>;
  cancelMediaScan(): Promise<{ ok: boolean; error?: string }>;
  onMediaScanProgress(cb: (p: MediaScanProgress) => void): Unsubscribe;
  cancelDownload(): Promise<{ ok: boolean }>;
  onDownloadProgress(cb: (p: DownloadProgress) => void): Unsubscribe;
  onDownloadHistory(cb: (h: HistoryEntry) => void): Unsubscribe;
  history(): Promise<HistoryEntry[]>;
  removeDownloads(params: { keys: string[]; deleteFiles: boolean }): Promise<{
    ok: boolean;
    removed: number;
    files: number;
    history: HistoryEntry[];
  }>;
  clearDownloads(params: { deleteFiles: boolean }): Promise<{
    ok: boolean;
    removed: number;
    files: number;
    history: HistoryEntry[];
  }>;
  relaunchAdmin(): Promise<{ ok: boolean; error?: string }>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  chooseDir(): Promise<string | null>;
  openPath(p: string): Promise<{ ok: boolean; error?: string; via?: string; copied?: boolean }>;
  showInFolder(p: string): Promise<{ ok: boolean; error?: string; via?: string; copied?: boolean }>;
  openExternal(url: string): Promise<{ ok: boolean; error?: string; via?: string; copied?: boolean }>;
  clearCache(gameId: string): Promise<{ ok: boolean; stats: Bootstrap['stats'] }>;
  onTheme(cb: (t: ThemeState) => void): Unsubscribe;
  devtools(): Promise<{ ok: boolean }>;
  platform: string;
  versions: { electron: string; chrome: string; node: string };
}

declare global {
  interface Window {
    api?: DesktopApi;
  }
}

export const isDesktop = typeof window !== 'undefined' && Boolean(window.api);

export const api: DesktopApi = window.api as DesktopApi;
