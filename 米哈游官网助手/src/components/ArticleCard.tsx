import React from 'react';
import type { Article, GameConfig } from '../types';

interface Props {
  item: Article;
  game: GameConfig | undefined;
  selected: boolean;
  selectionMode: boolean;
  downloaded: boolean;
  onToggleSelect: (id: string) => void;
  onOpen: (item: Article, index: number, e: React.MouseEvent) => void;
  onOpenDetail: (item: Article) => void;
  onDownload: (item: Article) => void;
  index: number;
}

function fmtDate(s: string) {
  const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return s || '';
  return `${m[1]}.${m[2]}.${m[3]}`;
}

export function ArticleCard({ item, game, selected, selectionMode, downloaded, onToggleSelect, onOpen, onOpenDetail, onDownload, index }: Props) {
  return (
    <article
      className={`card ${selected ? 'selected' : ''}`}
      style={{ ['--card-accent' as string]: game?.accent || '#7c8cf8', animationDelay: `${Math.min(index, 12) * 18}ms` }}
      onClick={(e) => onOpen(item, index, e)}
    >
      <div className={`card-cover ${item.cover ? '' : 'empty'}`}>
        {item.cover ? <img src={item.cover} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <div className="cover-fallback">{item.title.slice(0, 1)}</div>}
        {item.kind === 'manga' && <span className="badge manga">漫画</span>}
        {downloaded && <span className="badge done">已存</span>}
        <button
          className={`pick ${selectionMode || selected ? 'visible' : ''} ${selected ? 'on' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect(item.id);
          }}
          title={selected ? '取消选择' : '选择'}
        >
          {selected ? '✓' : ''}
        </button>
      </div>

      <div className="card-body">
        <h3 title={item.title}>{item.title}</h3>
        {item.intro && <p>{item.intro}</p>}
        <div className="card-meta">
          {game && <span className="game-dot" style={{ background: game.accent }} title={game.name} />}
          <span className="date">{fmtDate(item.date)}</span>
          {item.cats.slice(0, 2).map((c) => (
            <span key={c} className="cat">
              {c}
            </span>
          ))}
        </div>
      </div>

      <div className="card-actions">
        <button
          className="icon-action"
          title="下载归档"
          onClick={(e) => {
            e.stopPropagation();
            onDownload(item);
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4v10.5" />
            <path d="M7.8 10.8L12 15l4.2-4.2" />
            <path d="M5 19.5h14" />
          </svg>
        </button>
        <button
          className="icon-action"
          title="查看详情"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail(item);
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </article>
  );
}
