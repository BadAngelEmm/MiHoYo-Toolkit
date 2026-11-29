import React, { useEffect, useRef } from 'react';
import type { Article, ArticleDetail, GameConfig } from '../types';

interface Props {
  item: Article | null;
  game: GameConfig | undefined;
  detail: ArticleDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onDownload: (item: Article) => void;
  onDownloadMedia: (item: Article, types: Array<'image' | 'video'>) => void;
  downloading: boolean;
  downloaded: boolean;
  onOpenExternal: (url: string) => void;
}

function fmtDate(s: string) {
  const m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s || '';
}

function fmtSize(bytes?: number) {
  if (!bytes) return '';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ArticleDetail({
  item,
  game,
  detail,
  loading,
  error,
  onClose,
  onDownload,
  onDownloadMedia,
  downloading,
  downloaded,
  onOpenExternal,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [item?.id]);

  if (!item) return null;

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()} style={{ ['--modal-accent' as string]: game?.accent || '#7c8cf8' }}>
        <header className="modal-head">
          <div className="modal-head-main">
            <div className="modal-eyebrow">
              {game && <span className="game-tag">{game.name}</span>}
              <span>{fmtDate(item.date)}</span>
              {item.cats.map((c) => (
                <span key={c} className="cat">
                  {c}
                </span>
              ))}
              {detail?.cached && <span className="subtle-tag">已缓存</span>}
            </div>
            <h2>{detail?.title || item.title}</h2>
          </div>
          <button className="icon-btn close" onClick={onClose} title="关闭 (Esc)">
            ×
          </button>
        </header>

        <div className="modal-body" ref={scrollRef}>
          {loading && (
            <div className="loading-block">
              <span className="spinner big" />
              <p>正在从官网获取正文…</p>
            </div>
          )}
          {error && (
            <div className="error-block">
              <strong>加载失败</strong>
              <p>{error}</p>
            </div>
          )}
          {!loading && !error && detail && (
            <>
              {detail.images.length > 0 ? (
                <div className="manga-reader">
                  {detail.images.map((src, i) => (
                    <img key={src + i} src={src} alt={`第 ${i + 1} 页`} loading="lazy" referrerPolicy="no-referrer" />
                  ))}
                </div>
              ) : detail.html ? (
                <div className="article-content" dangerouslySetInnerHTML={{ __html: detail.html }} />
              ) : (
                <div className="empty-block">
                  <p>这篇内容在官网只有标题和封面，没有正文。</p>
                  {detail.cover && <img className="empty-cover" src={detail.cover} alt="" referrerPolicy="no-referrer" />}
                </div>
              )}
            </>
          )}
        </div>

        <footer className="modal-foot">
          <span className="foot-meta">ID {item.id}</span>
          <div className="foot-actions">
            {detail?.media && detail.media.images > 0 && (
              <button className="btn ghost" onClick={() => onDownloadMedia(item, ['image'])} disabled={downloading}>
                图片 {detail.media.images}
              </button>
            )}
            {detail?.media && detail.media.videos > 0 && (
              <button className="btn ghost" onClick={() => onDownloadMedia(item, ['video'])} disabled={downloading}>
                视频 {detail.media.videos}
                {detail.media.videoBytes ? ` · ${fmtSize(detail.media.videoBytes)}` : ''}
              </button>
            )}
            {detail?.url && (
              <button className="btn ghost" onClick={() => onOpenExternal(detail.url)}>
                官网原文
              </button>
            )}
            <button className="btn primary" onClick={() => onDownload(item)} disabled={downloading}>
              {downloaded ? '重新归档' : '下载归档'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
