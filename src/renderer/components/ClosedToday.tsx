import { displayName } from '../../shared/names';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Action, Session } from '../../shared/types';

/** Closed today (spec 7.5): a button in the top bar opening a short list, each with Reopen (it resumes the
 *  conversation in a new terminal). A dropdown rather than a strip under the board, so no card row moves (my call). */
export function ClosedToday({ sessions, now, onAct }: { sessions: Session[]; now: number; onAct: (a: Action) => unknown }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const closed = sessions.filter(s => (s.closedAt ?? 0) >= midnight.getTime()).sort((a, b) => b.closedAt! - a.closedAt!);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  if (!closed.length) return null;
  return (
    <div class="closedtoday" ref={box}>
      <button class={`key${open ? ' on' : ''}`} onClick={() => setOpen(!open)}>Closed today ({closed.length})</button>
      {open && (
        <div class="closed pop" role="dialog" aria-label="Closed today">
          {closed.map(s => (
            <div class="crow" key={s.id}>
              <b>{displayName(s)}</b>
              <span class="dim2">{new Date(s.closedAt!).toTimeString().slice(0, 5)}</span>
              <button class="key" onClick={() => { onAct({ type: 'reopen', id: s.id }); setOpen(false); }}>Reopen</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
