import React, { useEffect, useMemo, useState } from 'react';
import type { GameConfig, HistoryEntry } from '../types';

interface Props {
  history: HistoryEntry[];
  games: GameConfig[];
  onOpenPath: (p: string) => void;
  onShowInFolder: (p: string) => void;
  onOpenDir: () => void;
  onRefresh: () => void;
  onRemove: (keys: string[], deleteFiles: boolean) => void;
  onClear: (deleteFiles: boolean) => void;
}

function fmt(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function fmtBytes(n?: number) {
  if (!n) return '0 B';
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

const STATUS_LABEL: Record<string, string> = {
  downloading: '下载中',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
  skipped: '已跳过',
};

const keyOf = (h: HistoryEntry) => `${h.gameId}:${h.id}:${h.at}`;

export function DownloadsPage({ history, games, onOpenPath, onShowInFolder, onOpenDir, onRefresh, onRemove, onClear }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const gameName = (id: string) => games.find((g) => g.id === id)?.name || id;
  const accent = (id: string) => games.find((g) => g.id === id)?.accent || '#888';

  useEffect(() => {
    setSelected((prev) => {
      const alive = new Set(history.map(keyOf));
      const next = new Set([...prev].filter((k) => alive.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [history]);

  const allSelected = history.length > 0 && selected.size === history.length;
  const chosenKeys = useMemo(() => [...selected], [selected]);

  const toggle = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>下载记录</h1>
          <p>归档文件保存在本地，按「游戏 / 日期_标题」分文件夹，含 content.html、content.md、images、meta.json。</p>
        </div>
        <div className="page-head-actions">
          <button className="btn ghost" onClick={onRefresh}>
            刷新
          </button>
          <button className="btn primary" onClick={onOpenDir}>
            打开下载目录
          </button>
        </div>
      </div>

      {history.length > 0 && (
        <div className="history-toolbar">
          <label className="check-line">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(allSelected ? new Set() : new Set(history.map(keyOf)))}
            />
            全选
          </label>
          <span className="history-count">
            共 {history.length} 条{selected.size > 0 ? ` · 已选 ${selected.size} 条` : ''}
          </span>
          <div className="history-tools">
            <button className="btn small ghost" disabled={!selected.size} onClick={() => onRemove(chosenKeys, false)}>
              删除记录
            </button>
            <button className="btn small ghost danger" disabled={!selected.size} onClick={() => onRemove(chosenKeys, true)}>
              删除记录和文件
            </button>
            <button className="btn small ghost danger" onClick={() => onClear(false)}>
              清空记录
            </button>
          </div>
        </div>
      )}

      {history.length === 0 ? (
        <div className="placeholder">
          <div className="placeholder-icon">⇩</div>
          <h3>还没有下载过内容</h3>
          <p>在资料列表里点右侧的下载按钮，或者多选后批量下载。</p>
        </div>
      ) : (
        <div className="history-list">
          {history.map((h) => {
            const key = keyOf(h);
            const downloading = h.status === 'downloading';
            const p = h.progress;
            const pct = p && p.bytesTotal > 0 ? Math.min(100, Math.round((p.bytes / p.bytesTotal) * 100)) : 0;
            const progressText =
              p && p.bytesTotal > 0
                ? `${pct}% · ${fmtBytes(p.bytes)} / ${fmtBytes(p.bytesTotal)}`
                : p && p.total > 0
                  ? `${p.done}/${p.total}`
                  : '准备中…';
            return (
              <div className={`history-row ${h.failed ? 'failed' : ''} ${selected.has(key) ? 'selected' : ''}`} key={key}>
                <input type="checkbox" className="row-check" checked={selected.has(key)} onChange={() => toggle(key)} />
                <span className="game-dot" style={{ background: accent(h.gameId) }} />
                <div className="history-main">
                  <div className="history-title">
                    {h.title}
                    {h.status && h.status !== 'done' && <span className={`state-tag ${h.status}`}>{STATUS_LABEL[h.status]}</span>}
                  </div>
                  <div className="history-sub">
                    <span>{gameName(h.gameId)}</span>
                    {h.kind === 'media' && <span className="media-tag">媒体</span>}
                    {h.date && <span>{h.date.slice(0, 10)}</span>}
                    <span>{fmt(h.at)}</span>
                    {typeof h.images === 'number' && h.images > 0 && <span>{h.images} 张图片</span>}
                    {typeof h.videos === 'number' && h.videos > 0 && <span>{h.videos} 个视频</span>}
                    {h.failed && <span className="fail-text">失败：{h.error || '未知错误'}</span>}
                    {h.status === 'skipped' && <span className="fail-text">{h.error || '没有对应媒体'}</span>}
                  </div>
                  {downloading && (
                    <div className="row-progress">
                      <div className="progress">
                        <i style={{ width: `${pct}%` }} />
                      </div>
                      <span>{progressText}</span>
                    </div>
                  )}
                </div>
                {!h.failed && !downloading && h.dir && (
                  <div className="history-actions">
                    <button className="link-btn" onClick={() => onOpenPath(h.dir)}>
                      打开
                    </button>
                    <button className="link-btn" onClick={() => onShowInFolder(h.dir)}>
                      所在位置
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
