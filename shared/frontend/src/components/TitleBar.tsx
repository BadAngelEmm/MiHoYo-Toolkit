import React, { useEffect, useRef } from 'react';

interface Props {
  query: string;
  onQuery: (q: string) => void;
  dark: boolean;
  onToggleTheme: () => void;
  placeholder?: string;
  focusSignal: number;
}

function SearchIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="10.5" cy="10.5" r="6.2" />
      <path d="M15.2 15.2L20 20" />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.1" />
      <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4L17 7M7 17l-1.6 1.6" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 14.4A8.2 8.2 0 019.6 4 8.4 8.4 0 1020 14.4z" />
    </svg>
  );
}

export function TitleBar({ query, onQuery, dark, onToggleTheme, placeholder, focusSignal }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusSignal > 0) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [focusSignal]);

  return (
    <header className="titlebar">
      <div className="titlebar-drag" />
      <div className="searchbox">
        <SearchIcon />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder={placeholder || '搜索标题、简介…'}
          spellCheck={false}
        />
        {query ? (
          <button className="search-clear" onClick={() => onQuery('')} title="清除">
            ×
          </button>
        ) : (
          <kbd className="search-kbd">Ctrl K</kbd>
        )}
      </div>
      <div className="titlebar-actions">
        <button className="icon-btn" onClick={onToggleTheme} title={dark ? '切换到浅色模式' : '切换到深色模式'}>
          {dark ? <SunIcon /> : <MoonIcon />}
        </button>
      </div>
    </header>
  );
}
