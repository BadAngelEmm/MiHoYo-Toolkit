export interface GameConfig {
  id: string;
  name: string;
  short: string;
  en: string;
  tagline: string;
  site: string;
  newsPage: string;
  accent: string;
  accent2: string;
  motif: string;
  support: boolean;
}

export interface Article {
  id: string;
  title: string;
  intro: string;
  date: string;
  ts: number;
  cats: string[];
  cover: string | null;
  kind: 'article' | 'manga';
  channels: string[];
  gameId: string;
}

export interface ArticleDetail {
  id: string;
  title: string;
  intro: string;
  date: string;
  ts: number;
  html: string;
  images: string[];
  cover: string | null;
  url: string;
  fetchedAt: number;
  cached?: boolean;
  downloaded?: boolean;
  media?: { images: number; videos: number; videoBytes?: number };
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  downloadDir: string;
  pageSize: number;
  concurrency: number;
  includeVideo: boolean;
  lastGame: string;
}

export interface StatsRow {
  gameId: string;
  count: number;
  syncedAt: number;
  mediaScannedAt?: number;
}

export interface MediaScanProgress {
  gameId: string;
  done: number;
  total: number;
  phase: string;
  videos?: number;
  finished?: boolean;
  error?: string | null;
}

export interface QueryResult {
  total: number;
  items: Article[];
  facets: Record<string, number>;
}

export interface HistoryEntry {
  id: string;
  gameId: string;
  title: string;
  date: string;
  dir: string;
  images?: number;
  videos?: number;
  kind?: 'archive' | 'media';
  status?: 'downloading' | 'done' | 'failed' | 'cancelled' | 'skipped';
  progress?: { done: number; total: number; bytes: number; bytesTotal: number };
  at: number;
  failed?: boolean;
  error?: string;
}

export interface ThemeState {
  dark: boolean;
  source: 'system' | 'light' | 'dark';
}

export interface Bootstrap {
  games: GameConfig[];
  settings: Settings;
  stats: StatsRow[];
  theme: ThemeState;
  history: HistoryEntry[];
  dataDir: string;
  version: string;
  platform: string;
}

export interface SyncProgress {
  gameId: string;
  done: number;
  total: number;
  phase: string;
  finished?: boolean;
  error?: string | null;
}

export interface DownloadProgress {
  index: number;
  total: number;
  title: string;
  status: 'start' | 'images' | 'stage' | 'done' | 'failed' | 'skipped';
  mode?: 'archive' | 'media';
  stage?: string;
  done?: number;
  stageTotal?: number;
  bytes?: number;
  bytesTotal?: number;
  kind?: 'archive' | 'media';
  at?: number;
  dir?: string;
  error?: string;
  images?: number;
  videos?: number;
  gameId: string;
}

export interface QueryParams {
  gameId: string;
  keyword: string;
  cats: string[];
  from: string;
  to: string;
  sort: 'new' | 'old' | 'title';
  offset: number;
  limit: number;
  videoOnly?: boolean;
}
