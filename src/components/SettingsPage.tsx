import React from 'react';
import type { GameConfig, Settings, StatsRow, ThemeState } from '../types';

interface Props {
  settings: Settings;
  theme: ThemeState;
  games: GameConfig[];
  stats: StatsRow[];
  dataDir: string;
  version: string;
  onChange: (patch: Partial<Settings>) => void;
  onChooseDir: () => void;
  onOpenPath: (p: string) => void;
  onClear: (gameId: string) => void;
  onClearAll: () => void;
  onRelaunchAdmin: () => void;
  electronVersion?: string;
}

const THEMES: Array<{ id: Settings['theme']; title: string; desc: string }> = [
  { id: 'system', title: '跟随系统', desc: '随 Windows 深浅色模式自动切换' },
  { id: 'light', title: '浅色', desc: '始终使用浅色界面' },
  { id: 'dark', title: '深色', desc: '始终使用深色界面' },
];

function fmt(ts: number) {
  if (!ts) return '未同步';
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function SettingsPage({
  settings,
  theme,
  games,
  stats,
  dataDir,
  version,
  onChange,
  onChooseDir,
  onOpenPath,
  onClear,
  onClearAll,
  onRelaunchAdmin,
  electronVersion,
}: Props) {
  return (
    <section className="page settings">
      <div className="page-head">
        <div>
          <h1>设置</h1>
          <p>外观、下载位置与本地数据管理。</p>
        </div>
      </div>

      <div className="settings-group">
        <h2>外观</h2>
        <div className="theme-options">
          {THEMES.map((t) => (
            <button key={t.id} className={`theme-card ${settings.theme === t.id ? 'on' : ''}`} onClick={() => onChange({ theme: t.id })}>
              <div className={`theme-preview ${t.id}`}>
                <span className="pv-sidebar" />
                <span className="pv-main">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
              <div className="theme-text">
                <strong>{t.title}</strong>
                <small>{t.desc}</small>
              </div>
              {settings.theme === t.id && <span className="theme-check">✓</span>}
            </button>
          ))}
        </div>
        <p className="hint">当前生效：{theme.dark ? '深色' : '浅色'}（来源：{theme.source === 'system' ? '跟随系统' : theme.source === 'dark' ? '手动深色' : '手动浅色'}）</p>
      </div>

      <div className="settings-group">
        <h2>下载</h2>
        <div className="setting-row">
          <div className="setting-label">
            <strong>保存位置</strong>
            <small>每篇内容会单独建档，图片一并保存到本地</small>
          </div>
          <div className="setting-control wide">
            <div className="path-box" title={settings.downloadDir}>
              {settings.downloadDir}
            </div>
            <button className="btn ghost" onClick={onChooseDir}>
              更改
            </button>
            <button className="btn ghost" onClick={() => onOpenPath(settings.downloadDir)}>
              打开
            </button>
          </div>
        </div>
      </div>

      <div className="settings-group">
        <h2>本地数据</h2>
        <div className="cache-table">
          {games.map((g) => {
            const s = stats.find((x) => x.gameId === g.id);
            return (
              <div className="cache-row" key={g.id}>
                <span className="game-dot" style={{ background: g.accent }} />
                <span className="cache-name">{g.name}</span>
                <span className="cache-count">{s?.count ? `${s.count.toLocaleString()} 篇` : g.support ? '未同步' : '—'}</span>
                <span className="cache-time">{s?.syncedAt ? fmt(s.syncedAt) : ''}</span>
                <button
                  className="link-btn"
                  disabled={!s?.count}
                  onClick={() => {
                    if (confirm(`清空「${g.name}」的本地索引？已下载的文件不会被删除。`)) onClear(g.id);
                  }}
                >
                  清空索引
                </button>
              </div>
            );
          })}
        </div>
        <div className="data-actions">
          <button
            className="btn ghost danger"
            onClick={() => {
              if (confirm('清空全部游戏的本地索引？已下载的文件不会被删除，之后可重新同步。')) onClearAll();
            }}
          >
            清空全部索引
          </button>
          <button className="btn ghost" onClick={() => onOpenPath(dataDir)}>
            打开数据目录
          </button>
        </div>
      </div>

      <div className="settings-group">
        <h2>兼容性</h2>
        <div className="setting-row">
          <div className="setting-label">
            <strong>以管理员身份重新启动</strong>
            <small>如果点「打开官网 / 打开文件夹」时提示没有权限，用管理员身份重启本程序即可正常跳转</small>
          </div>
          <div className="setting-control">
            <button className="btn ghost" onClick={onRelaunchAdmin}>
              以管理员身份重启
            </button>
          </div>
        </div>
      </div>

      <div className="settings-group about">
        <h2>关于</h2>
        <p>
          米哈游官网资料库 v{version}
          {electronVersion ? ` · Electron ${electronVersion}` : ''}
        </p>
        <p className="hint">
          内容版权归米哈游及其各游戏官方所有，本工具仅抓取官网公开的资讯/公告/活动信息，供个人检索与离线归档使用。请勿用于商业分发。
        </p>
        <p className="hint">代码协议：Unlicense（公共领域，随便用、随便改、商用也行，不提供任何担保，风险自负）。</p>
        <p className="hint">
          数据来源：
          {games
            .filter((g) => g.support)
            .map((g) => g.name)
            .join('、')}
          。崩坏：因缘精灵的官网暂未开放可抓取的资讯接口，可直接跳转官网。
        </p>
      </div>
    </section>
  );
}
