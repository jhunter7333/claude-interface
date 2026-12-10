import { displayName } from '../../shared/names';
import { useEffect, useState } from 'preact/hooks';
import type { Session } from '../../shared/types';
import { Terminal, useTermTitle } from './Terminal';
import { toneOf } from './Card';

const WORD: Record<string, string> = { turn: 'Your turn', problem: 'Gone quiet', fin: 'Finished', testing: 'Testing', busy: 'Working', waiting: 'Waiting', '': 'Not started' };
const LED: Record<string, string> = { turn: 'ask', problem: 'stall', fin: 'ready', testing: 'testing', busy: 'work', waiting: 'wait', '': '' };
const api = () => (globalThis as { dash?: import('../../shared/types').DashApi }).dash;

/** All terminals (spec 7.5): every session the app runs as a live terminal tile, plus plain shell tabs. Needs-you tiles
 *  are outlined. Click a tile's bar to enlarge it while the rest shrink to a strip. G or Esc returns (not while typing
 *  in a terminal, where those keys are Claude Code's). */
export function AllTerminals({ sessions, onClose }: { sessions: Session[]; onClose: () => void }) {
  const [shells, setShells] = useState<string[]>([]);
  const [big, setBig] = useState<string | null>(null);
  const [vh, setVh] = useState(typeof innerHeight === 'number' ? innerHeight : 900);
  useEffect(() => { void api()?.shells.list().then(setShells).catch(() => {}); }, []);
  useEffect(() => { const r = () => setVh(innerHeight); addEventListener('resize', r); return () => removeEventListener('resize', r); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      if (el?.closest('.term-host, input, textarea')) return;
      if (e.key === 'Escape' || (e.key.toLowerCase() === 'g' && !e.metaKey && !e.altKey)) { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, [onClose]);

  const tiles = [
    ...sessions.filter(s => s.owned && s.tmuxName && !s.closedAt && !s.ended).map(s => ({ key: s.tmuxName!, name: displayName(s), tone: toneOf(s), shell: false })),
    ...shells.map(n => ({ key: n, name: n, tone: '' as const, shell: true })),
  ];
  const n = tiles.length, cols = Math.max(1, Math.ceil(Math.sqrt(n))), rows = Math.max(1, Math.ceil(n / cols));
  const bar = 30, top = 56, gap = 8;
  const focused = big && tiles.some(t => t.key === big) ? big : null;
  const hFor = (key: string) => focused ? (key === focused ? vh - top - 200 - bar - gap * 2 : 150 - bar) : Math.max(140, (vh - top - gap * (rows + 1)) / rows - bar);
  const addShell = async () => { const name = await api()?.shells.add(); if (name) { setShells(x => (x.includes(name) ? x : [...x, name])); setBig(name); } };
  const closeShell = async (name: string) => { await api()?.shells.close(name); setShells(x => x.filter(s => s !== name)); };

  return (
    <div class="allterm" role="dialog" aria-label="All terminals">
      <div class="atop">
        <button class="key" onClick={onClose}><kbd>G</kbd>Board</button>
        <span class="lbl">All terminals</span><span class="dim2">{n}</span>
        <span class="sp" />
        <button class="key" onClick={() => void addShell()}>+ Shell</button>
      </div>
      <div class={`agrid${focused ? ' focus' : ''}`} style={{ '--ac': cols } as any}>
        {tiles.map(t => (
          <div key={t.key} class={`atile ${t.tone}${t.key === focused ? ' big' : ''}`}>
            <div class="ah" onClick={() => setBig(t.key === focused ? null : t.key)}>
              <span class={`led ${LED[t.tone]}`} /><b>{t.name}</b><em>{t.shell ? <Title id={t.key} /> : WORD[t.tone]}</em>
              {t.shell && <button class="key x" title="Close this shell" onClick={e => { e.stopPropagation(); void closeShell(t.key); }}>×</button>}
            </div>
            <Terminal sessionId={t.key} height={hFor(t.key)} />
          </div>
        ))}
        {!n && <p class="dim2">No terminals yet. Sessions the app runs show here; + Shell opens a plain one.</p>}
      </div>
    </div>
  );
}

/** A shell tile shows what its shell titles itself (the folder or the running command). */
function Title({ id }: { id: string }) { return <>{useTermTitle(id) || 'Shell'}</>; }
