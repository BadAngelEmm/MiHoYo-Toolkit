import React from 'react';

const PATHS: Record<string, React.ReactNode> = {
  anemo: (
    <>
      <path d="M12 3c3.2 0 5 2 5 4.4 0 2.3-1.9 3.9-4.2 3.9H4" />
      <path d="M4 11.3h9.6c2.4 0 4.4 1.6 4.4 4 0 2.5-1.9 4.4-4.5 4.4-2 0-3.4-1-4.2-2.4" />
      <path d="M7.4 7.6c-1.2.8-2 2-2 3.6" />
    </>
  ),
  valkyrie: (
    <>
      <path d="M12 3l2.4 5.4 5.6.7-4.2 3.9 1.1 5.7-4.9-2.9-4.9 2.9L8.2 13 4 9.1l5.6-.7L12 3z" />
      <path d="M12 8.4l1 2.3 2.4.3" />
    </>
  ),
  starrail: (
    <>
      <path d="M12 2.5c.6 4.6 2.9 6.9 7.5 7.5-4.6.6-6.9 2.9-7.5 7.5-.6-4.6-2.9-6.9-7.5-7.5 4.6-.6 6.9-2.9 7.5-7.5z" />
      <circle cx="18.6" cy="17.8" r="2.2" />
      <path d="M5.2 17.4h5.1" />
    </>
  ),
  zzz: (
    <>
      <path d="M3 6.5h9.5l-5 7H12" />
      <path d="M11.5 14.5H20l-4.6 6.2" />
      <path d="M13.5 3.5L11 8" />
    </>
  ),
  themis: (
    <>
      <path d="M12 3.2v16.3M5 7.4h14" />
      <path d="M8.4 7.4L5 14h6.8L8.4 7.4zM15.6 7.4L12.2 14H19l-3.4-6.6z" />
      <path d="M7.5 20.8h9" />
    </>
  ),
  gakuen: (
    <>
      <path d="M12 20.2S4.6 15.6 4.6 10.1A4.1 4.1 0 0112 7.2a4.1 4.1 0 017.4 2.9c0 5.5-7.4 10.1-7.4 10.1z" />
      <path d="M8.4 3.6l.8 2.2M15.6 3.6l-.8 2.2" />
    </>
  ),
  planet: (
    <>
      <circle cx="12" cy="12" r="4.6" />
      <ellipse cx="12" cy="12" rx="9.2" ry="3.4" transform="rotate(-22 12 12)" />
      <path d="M17.8 5.4l1.6-1.4M6.3 18.6l-1.6 1.4" />
    </>
  ),
  sprite: (
    <>
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
      <path d="M18.4 16.2l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />
    </>
  ),
  knot: (
    <>
      <circle cx="9" cy="9.2" r="4.4" />
      <circle cx="15" cy="14.8" r="4.4" />
      <path d="M12.1 12L11 12M8.4 13.6l2.4 1.2" />
    </>
  ),
};

export function Motif({ motif, size = 20, className }: { motif: string; size?: number; className?: string }) {
  const node = PATHS[motif] || PATHS.starrail;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {node}
    </svg>
  );
}

export function Seal({ motif, className }: { motif: string; className?: string }) {
  const node = PATHS[motif] || PATHS.starrail;
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="0.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {node}
    </svg>
  );
}
