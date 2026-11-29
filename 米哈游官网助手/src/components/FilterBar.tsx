import React, { useState } from 'react';

interface Props {
  facets: Record<string, number>;
  cats: string[];
  onCats: (cats: string[]) => void;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  sort: 'new' | 'old' | 'title';
  onSort: (s: 'new' | 'old' | 'title') => void;
  videoOnly: boolean;
  onVideoOnly: (v: boolean) => void;
  scanning: boolean;
  scanDone: number;
  scanTotal: number;
  scanPhase: string;
  onCancelScan: () => void;
  onRescan: (force: boolean) => void;
  selectionCount: number;
  selectionMode: boolean;
  allVisibleSelected: boolean;
  onEnterSelection: () => void;
  onExitSelection: () => void;
  onToggleSelectVisible: () => void;
  onClearSelection: () => void;
  onDownloadSelected: () => void;
  onDownloadSelectedMedia: (types: Array<'image' | 'video'>) => void;
  downloading: boolean;
}

const SORTS: Array<{ id: 'new' | 'old' | 'title'; label: string }> = [
  { id: 'new', label: '最新' },
  { id: 'old', label: '最早' },
  { id: 'title', label: '标题' },
];

function PlayIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M8 5.5v13l10-6.5-10-6.5z" />
    </svg>
  );
}

export function FilterBar({
  facets,
  cats,
  onCats,
  from,
  to,
  onFrom,
  onTo,
  sort,
  onSort,
  videoOnly,
  onVideoOnly,
  scanning,
  scanDone,
  scanTotal,
  scanPhase,
  onCancelScan,
  onRescan,
  selectionCount,
  selectionMode,
  allVisibleSelected,
  onEnterSelection,
  onExitSelection,
  onToggleSelectVisible,
  onClearSelection,
  onDownloadSelected,
  onDownloadSelectedMedia,
  downloading,
}: Props) {
  const entries = Object.entries(facets).sort((a, b) => b[1] - a[1]);
  const [expanded, setExpanded] = useState(false);
  const [mediaMenu, setMediaMenu] = useState(false);
  const shown = expanded ? entries : entries.slice(0, 10);
  const hiddenCount = entries.length - shown.length;
  const toggle = (c: string) => {
    onCats(cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c]);
  };

  return (
    <div className="filterbar">
      <div className="chips">
        <button className={`chip ${cats.length === 0 ? 'on' : ''}`} onClick={() => onCats([])}>
          全部
        </button>
        {shown.map(([name, count]) => (
          <button key={name} className={`chip ${cats.includes(name) ? 'on' : ''}`} onClick={() => toggle(name)}>
            {name}
            <span className="chip-count">{count}</span>
          </button>
        ))}
        {(hiddenCount > 0 || expanded) && (
          <button className="chip more" onClick={() => setExpanded(!expanded)}>
            {expanded ? '收起' : `+${hiddenCount}`}
          </button>
        )}
      </div>

      <div className="media-row">
        <span className="filter-label">媒体</span>
        <button
          className={`chip video-chip ${videoOnly ? 'on' : ''}`}
          onClick={() => onVideoOnly(!videoOnly)}
          title="只显示正文里确实含有视频的内容；首次开启会逐篇检查当前游戏（需要几分钟）"
        >
          <PlayIcon />
          含视频（PV / 短片）
        </button>
        {videoOnly &&
          (scanning ? (
            <span className="scan-status">
              正在扫描 {scanDone}/{scanTotal}
              {scanPhase ? ` · ${scanPhase}` : ''}
              <button className="link-btn" onClick={onCancelScan}>
                取消
              </button>
            </span>
          ) : (
            <>
              <button className="link-btn" onClick={() => onRescan(false)} title="只检查还没判断过的新内容">
                增量扫描
              </button>
              <button className="link-btn" onClick={() => onRescan(true)} title="清空判断结果，逐篇重新检查">
                全量重扫
              </button>
            </>
          ))}
      </div>

      <div className="filter-tools">
        <div className="daterange">
          <span className="dr-label">从</span>
          <input type="date" value={from} onChange={(e) => onFrom(e.target.value)} title="起始日期" />
          <span className="dr-label">至</span>
          <input type="date" value={to} onChange={(e) => onTo(e.target.value)} title="结束日期" />
          {(from || to) && (
            <button
              className="link-btn"
              onClick={() => {
                onFrom('');
                onTo('');
              }}
            >
              清除
            </button>
          )}
        </div>

        <div className="segmented">
          {SORTS.map((s) => (
            <button key={s.id} className={sort === s.id ? 'on' : ''} onClick={() => onSort(s.id)}>
              {s.label}
            </button>
          ))}
        </div>

        <div className="bulk">
          {!selectionMode ? (
            <button className="btn small ghost" onClick={onEnterSelection}>
              多选
            </button>
          ) : (
            <>
              <span className="sel-count">已选 {selectionCount} 篇</span>
              <button className="link-btn" onClick={onToggleSelectVisible}>
                {allVisibleSelected ? '取消全选' : '全选本页'}
              </button>
              <button className="link-btn" onClick={onExitSelection}>
                退出多选
              </button>
              <div className="menu-wrap">
                <button
                  className="btn small ghost"
                  onClick={() => {
                    if (selectionCount === 0) return;
                    setMediaMenu((v) => !v);
                  }}
                  disabled={downloading || selectionCount === 0}
                >
                  下载媒体 ▾
                </button>
                {mediaMenu && (
                  <>
                    <div className="menu-backdrop" onClick={() => setMediaMenu(false)} />
                    <div className="menu">
                      <button
                        onClick={() => {
                          setMediaMenu(false);
                          onDownloadSelectedMedia(['image']);
                        }}
                      >
                        仅下载图片
                      </button>
                      <button
                        onClick={() => {
                          setMediaMenu(false);
                          onDownloadSelectedMedia(['video']);
                        }}
                      >
                        仅下载视频
                      </button>
                      <button
                        onClick={() => {
                          setMediaMenu(false);
                          onDownloadSelectedMedia(['image', 'video']);
                        }}
                      >
                        图片 + 视频
                      </button>
                    </div>
                  </>
                )}
              </div>
              <button
                className="btn small primary"
                onClick={onDownloadSelected}
                disabled={downloading || selectionCount === 0}
                title={selectionCount === 0 ? '先勾选要归档的内容' : '归档整篇（HTML + Markdown + 图片）'}
              >
                归档选中
              </button>
            </>
          )}
          {selectionMode && selectionCount > 0 && (
            <button className="link-btn" onClick={onClearSelection}>
              清空选择
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
