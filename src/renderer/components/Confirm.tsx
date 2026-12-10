import type { ComponentChildren } from 'preact';

export function Confirm({ title, children, okLabel, onOk, onCancel }: { title: string; children?: ComponentChildren; okLabel: string; onOk: () => void; onCancel: () => void }) {
  return (
    <div class="modal-bg" onClick={onCancel}>
      <div class="modal" onClick={e => e.stopPropagation()}>
        <b>{title}</b>
        {children}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button class="key" onClick={onCancel}><kbd>esc</kbd>Cancel</button>
          <button class="key darrow" onClick={onOk}><kbd>↵</kbd>{okLabel}</button>
        </div>
      </div>
    </div>
  );
}
