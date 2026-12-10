// Queues (owner 10 Dec, in place of Lately): the shared queues sessions take turns on with `dq`. One lane per busy
// queue: the holder with its time and estimate bar, the waiters in order with their turn. The heavy lock or a push
// taken outside the queue shows in its lane, dimmed, so nothing that is really holding things up is hidden.
import { useEffect, useState } from 'preact/hooks';
import type { Action, LockEntry, LockState, Session } from '../../shared/types';
import type { QueueView } from '../../main/queues';
import { displayName } from '../../shared/names';

type Row = { id: string | null; who: Session | undefined; label: string; since: number; outside?: boolean };

const held = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const turnIn = (ms: number) => (ms < 60_000 ? 'next up' : `~${Math.round(ms / 60_000)} min`);

export function QueuePanel({ queues = [], lock, sessions, now = Date.now(), onOpen, onAct }: {
  queues?: QueueView[]; lock?: LockState; sessions: Session[]; now?: number; onOpen: (s: Session) => void; onAct: (a: Action) => unknown;
}) {
  // Held times move on even when nothing else changes.
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 30_000); return () => clearInterval(t); }, []);
  const find = (id: string | null) => (id ? sessions.find(s => s.id === id) : undefined);
  const lanes = queues.map(q => ({ ...q, out: [] as Row[], outWait: [] as Row[] }));
  const lane = (name: string) => {
    let l = lanes.find(x => x.name === name);
    if (!l) { l = { name, slots: 1, paused: false, blocks: [], holders: [], waiting: [], out: [], outWait: [] }; lanes.push(l); }
    return l;
  };
  const outside = (e: LockEntry): Row => ({ id: null, who: find(e.sessionId), label: e.label, since: e.since, outside: true });
  // The heavy lock is `tests`; one dq took itself is already its holder ("dq <ticket>: …").
  if (lock?.holder && !/^dq \S+:/.test(lock.holder.label)) lane('tests').out.push(outside(lock.holder));
  if (lock?.waiting.length) lane('tests').outWait.push(...lock.waiting.map(outside));
  for (const p of lock?.pushes ?? []) {
    const dep = lanes.find(x => x.name === 'deploy');
    if (!dep?.holders.some(h => h.sessionId && h.sessionId === p.sessionId)) lane('deploy').out.push(outside(p));
  }
  lanes.sort((a, b) => a.name.localeCompare(b.name));

  const name = (r: { who?: Session }) => (r.who ? displayName(r.who) : 'Outside a session');
  const open = (s?: Session) => () => { if (s) onOpen(s); };
  return (
    <div class="queues">
      <div class="nh"><span class="lbl">Queues</span>{lanes.length > 0 && <span class="n">{lanes.length}</span>}</div>
      {!lanes.length && <div class="none">All queues are free.<small>Sessions take turns with <code>dq run &lt;queue&gt; -- …</code></small></div>}
      <div class="qlanes">
        {lanes.map(q => (
          <section key={q.name} class={`qlane${q.paused ? ' paused' : ''}`}>
            <header>
              <span class="qname">{q.name}</span>
              {q.paused && <span class="qtag">paused</span>}
              {q.blocks.length > 0 && <span class="qtag dim" title={`While ${q.name} is held, ${q.blocks.join(' and ')} waits (and the reverse)`}>not with {q.blocks.join(', ')}</span>}
              <button class="qbtn" title={q.paused ? `Resume ${q.name}` : `Pause ${q.name}: nobody new gets a turn`} onClick={() => onAct({ type: 'queuePause', queue: q.name, on: !q.paused })}>{q.paused ? 'Resume' : 'Pause'}</button>
            </header>
            {q.holders.map(h => {
              const who = find(h.sessionId), pct = h.estMs ? Math.min(100, Math.round((100 * (now - h.since)) / h.estMs)) : null;
              return (
                <button key={h.id} class={`qhold${h.long ? ' long' : ''}`} onClick={open(who)} title={who ? `Open ${displayName(who)}` : h.label}>
                  <b><span class="qmark" /><span class="qwho">{name({ who })}</span><span class="qt">{h.long ? `running long · ${held(now - h.since)}` : held(now - h.since)}</span></b>
                  <span class="qlbl">{h.label}</span>
                  <span class={`qbar${pct == null ? ' open' : ''}`}><i style={pct == null ? undefined : { width: `${pct}%` }} /></span>
                </button>
              );
            })}
            {q.out.map((r, i) => (
              <button key={`o${i}`} class="qhold outside" onClick={open(r.who)} title="Took it without dq">
                <b><span class="qmark" /><span class="qwho">{name(r)}</span><span class="qt">{held(now - r.since)}</span></b>
                <span class="qlbl">{r.label} · outside the queue</span>
              </button>
            ))}
            {q.waiting.map(w => {
              const who = find(w.sessionId);
              return (
                <div key={w.id} class="qwait">
                  <button class="qrow" onClick={open(who)} title={who ? `Open ${displayName(who)}` : w.label}>
                    <span class="qn">{w.place}</span><span class="qwho">{name({ who })}</span><span class="qlbl">{w.label}</span>
                    {w.etaMs != null && <span class="qt">{turnIn(w.etaMs)}</span>}
                  </button>
                  {w.place > 1 && <button class="qbtn" title="Move up one place" onClick={() => onAct({ type: 'queueMove', id: w.id })}>Up</button>}
                  <button class="qbtn x" title="Take it out of the line" onClick={() => onAct({ type: 'queueCancel', id: w.id })}>×</button>
                </div>
              );
            })}
            {q.outWait.map((r, i) => (
              <div key={`w${i}`} class="qwait outside">
                <button class="qrow" onClick={open(r.who)} title="Waiting for the heavy lock without dq"><span class="qn">·</span><span class="qwho">{name(r)}</span><span class="qlbl">{r.label}</span></button>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
