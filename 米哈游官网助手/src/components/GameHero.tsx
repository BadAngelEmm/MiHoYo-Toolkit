import React from 'react';
import type { GameConfig } from '../types';
import { Seal } from './Motif';

interface Props {
  game: GameConfig | null;
  total: number;
  syncedAt: number;
  syncing: boolean;
  progressText?: string;
  onSync: () => void;
  onOpenSite: () => void;
  gameCount?: number;
}

function fmtTime(ts: number) {
  if (!ts) return '尚未同步';
  const d = new Date(ts);
  const now = Date.now();
  const diff = now - ts;
  if (diff < 60_000) return '刚刚同步';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前同步`;
  if (diff < 86400_000) return `${Math.floor(diff / 3600_000)} 小时前同步`;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 同步`;
}

export function GameHero({ game, total, syncedAt, syncing, progressText, onSync, onOpenSite, gameCount }: Props) {
  const accent = game?.accent || '#7c8cf8';
  const accent2 = game?.accent2 || '#c9a063';
  const style = {
    ['--hero-accent' as string]: accent,
    ['--hero-accent2' as string]: accent2,
  } as React.CSSProperties;

  const syncedOnlyOnce = !game && !syncedAt;

  return (
    <section className={`hero ${game ? `hero-${game.motif}` : 'hero-all'}`} style={style}>
      <div className="hero-bg" />
      <div className="hero-seal">{game ? <Seal motif={game.motif} /> : <Seal motif="starrail" />}</div>
      <div className="hero-inner">
        <div className="hero-eyebrow">
          <span className="dot" />
          {game ? game.en : 'ALL GAMES · OFFICIAL ARCHIVE'}
        </div>
        <h1>{game ? game.name : '全站资料库'}</h1>
        <p>
          {game
            ? game.tagline
            : gameCount
              ? `${gameCount} 个官网数据源，一处检索`
              : '把散落在各个官网的资料收进一个地方'}
        </p>
        <div className="hero-meta">
          <span>
            <b>{total.toLocaleString()}</b> 篇收录
          </span>
          <span className="sep" />
          <span>
            {game && !game.support
              ? '官网暂未开放资讯接口'
              : syncing
                ? progressText || '同步中…'
                : fmtTime(syncedAt)}
          </span>
        </div>
      </div>
      <div className="hero-actions">
        {game ? (
          game.support ? (
            <>
              <button className={`btn primary ${syncing ? 'loading' : ''}`} onClick={onSync} disabled={syncing}>
                {syncing ? <span className="spinner" /> : null}
                {syncing ? '同步中' : '同步官网'}
              </button>
              <button className="btn ghost" onClick={onOpenSite}>
                打开官网
              </button>
            </>
          ) : (
            <button className="btn ghost" onClick={onOpenSite}>
              打开官网
            </button>
          )
        ) : (
          <button className={`btn primary ${syncing ? 'loading' : ''}`} onClick={onSync} disabled={syncing}>
            {syncing ? <span className="spinner" /> : null}
            {syncing ? '同步中' : syncedOnlyOnce ? '同步全部官网' : '全部重新同步'}
          </button>
        )}
      </div>
    </section>
  );
}
