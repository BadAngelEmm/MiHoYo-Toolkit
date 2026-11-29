import React, { useEffect } from 'react';

export interface ConfirmOptions {
  title?: string;
  message: string;
  detail?: string;
  okText?: string;
  cancelText?: string;
  danger?: boolean;
}

interface Props {
  open: boolean;
  options: ConfirmOptions | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, options, onConfirm, onCancel }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onConfirm, onCancel]);

  if (!open || !options) return null;

  return (
    <div className="modal-backdrop confirm-backdrop" onMouseDown={onCancel}>
      <div className="confirm-dialog" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <h3>{options.title || '请确认'}</h3>
        <p className="confirm-message">{options.message}</p>
        {options.detail && <p className="confirm-detail">{options.detail}</p>}
        <div className="confirm-actions">
          <button className="btn ghost" onClick={onCancel}>
            {options.cancelText || '取消'}
          </button>
          <button className={`btn ${options.danger ? 'danger-solid' : 'primary'}`} onClick={onConfirm}>
            {options.okText || '确定'}
          </button>
        </div>
      </div>
    </div>
  );
}
