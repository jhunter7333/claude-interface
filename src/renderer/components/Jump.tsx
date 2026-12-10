import { displayName } from '../../shared/names';
import { useEffect, useState } from 'preact/hooks';
import type { Session } from '../../shared/types';
import { fuzzy } from '../keys';

const label = (s: Session) => displayName(s);

export function Jump({ sessions, onPick, onClose }: { sessions: Session[]; onPick: (s: Session) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const open = sessions.filter(s => !s.closedAt);
  const names = fuzzy(q, open.map(label));
  const hits = names.map(n => open.find(s => label(s) === n)!).slice(0, 12);
  useEffect(() => setI(0), [q]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setI(x => Math.min(x + 1, hits.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setI(x => Math.max(x - 1, 0)); }
    else if (e.key === 'Enter' && hits[i]) { e.preventDefault(); onPick(hits[i]); }
  };
  return (
    <div class="modal-bg" onClick={onClose}>
      <div class="modal jump" onClick={e => e.stopPropagation()}>
        <input class="inp" autoFocus placeholder="Jump to a session…" value={q} onInput={e => setQ((e.target as HTMLInputElement).value)} onKeyDown={key} />
        {hits.map((s, n) => (
          <div class={`jrow${n === i ? ' on' : ''}`} onMouseEnter={() => setI(n)} onClick={() => onPick(s)}>
            <span class={`led ${s.state}`} /><span>{label(s)}</span><span class="dim2">{s.project}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
