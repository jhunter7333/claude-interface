import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Session } from '../../shared/types';

export function TeamFrame({ name, lead, progress, onTalk, children }: { name: string; lead: Session | null; progress?: { done: number; total: number } | null; onTalk: () => void; children: ComponentChildren }) {
  const [open, setOpen] = useState(true);
  return (
    <div class="team7">
      <div class="th">
        <span class="lbl">{name}{lead ? ` · led by ${lead.name || lead.project}` : ''}</span>
        {progress && <span class="prog team"><span>{progress.done} of {progress.total} tasks</span><span class="tr"><i style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} /></span></span>}
        <span style={{ flex: 1 }} />
        {lead && <button class="key" onClick={onTalk}>Talk to overseer</button>}
        <button class="key" onClick={() => setOpen(o => !o)}>{open ? 'Collapse' : 'Expand'}</button>
      </div>
      {open && <div class="g7">{children}</div>}
    </div>
  );
}
