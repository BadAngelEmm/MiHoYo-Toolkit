import React from 'react';
import type { GameConfig } from '../types';
import { Motif } from './Motif';

export type View = { kind: 'all' } | { kind: 'game'; gameId: string } | { kind: 'downloads' } | { kind: 'settings' };

interface Props {
  games: GameConfig[];
  stats: Record<string, { count: number; syncedAt: number }>;
  view: View;
  onSelect: (view: View) => void;
  total: number;
  downloading: number;
  version: string;
}

function GridIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3.5v11" />
      <path d="M7.5 10L12 14.5 16.5 10" />
      <path d="M4.5 19.5h15" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 13.5a7.8 7.8 0 000-3l1.7-1.4-1.9-3.3-2 .8a7.6 7.6 0 00-2.6-1.5L14.2 3h-3.8l-.3 2.1a7.6 7.6 0 00-2.6 1.5l-2-.8L3.6 9.1l1.7 1.4a7.8 7.8 0 000 3l-1.7 1.4 1.9 3.3 2-.8a7.6 7.6 0 002.6 1.5l.3 2.1h3.8l.3-2.1a7.6 7.6 0 002.6-1.5l2 .8 1.9-3.3-1.6-1.4z" />
    </svg>
  );
}

export function Sidebar({ games, stats, view, onSelect, total, downloading, version }: Props) {
  const activeId = view.kind === 'game' ? view.gameId : '';
  return (
    <aside className="sidebar">
      <div className="sidebar-drag" />
      <div className="brand">
        <div className="brand-mark">
          <span />
          <span />
          <span />
        </div>
        <div className="brand-text">
          <strong>米哈游官网资料库</strong>
          <small>miHoYo Archive</small>
        </div>
      </div>

      <nav className="nav">
        <button className={`nav-item ${view.kind === 'all' ? 'active' : ''}`} onClick={() => onSelect({ kind: 'all' })}>
          <span className="nav-icon">
            <GridIcon />
          </span>
          <span className="nav-label">全部资料</span>
          <span className="nav-count">{total.toLocaleString()}</span>
        </button>

        <div className="nav-group">游戏</div>
        {games.map((g) => {
          const s = stats[g.id] || { count: 0 };
          return (
            <button
              key={g.id}
              className={`nav-item game ${activeId === g.id ? 'active' : ''} ${g.support ? '' : 'unsupported'}`}
              style={{ ['--g-accent' as string]: g.accent }}
              onClick={() => onSelect({ kind: 'game', gameId: g.id })}
              title={g.support ? g.tagline : '官网暂未开放资讯接口'}
            >
              <span className="nav-icon game-icon">
                <Motif motif={g.motif} size={17} />
              </span>
              <span className="nav-label">{g.name}</span>
              {g.support ? <span className="nav-count">{s.count ? s.count.toLocaleString() : '—'}</span> : <span className="nav-tag">官网</span>}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <button className={`nav-item ${view.kind === 'downloads' ? 'active' : ''}`} onClick={() => onSelect({ kind: 'downloads' })}>
          <span className="nav-icon">
            <DownloadIcon />
          </span>
          <span className="nav-label">下载记录</span>
          {downloading > 0 && <span className="nav-count live">{downloading}</span>}
        </button>
        <button className={`nav-item ${view.kind === 'settings' ? 'active' : ''}`} onClick={() => onSelect({ kind: 'settings' })}>
          <span className="nav-icon">
            <GearIcon />
          </span>
          <span className="nav-label">设置</span>
        </button>
        <div className="version">v{version}</div>
      </div>
    </aside>
  );
}
