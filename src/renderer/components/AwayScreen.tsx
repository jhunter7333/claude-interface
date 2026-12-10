import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AwayReport, AwayState, Forecast, Session } from '../../shared/types';
import { displayName, forecastLine } from '../../shared/names';
import { createOrb } from '../orb.js';
import { useMood } from '../darrow';
import { askText, darrowLine } from './DarrowColumn';
import { Orbit } from './Orbit';
import { awayCheck } from '../awayCheck';
import type { Rect } from '../orbit';

const BOTTOM = 200, EASE = 'cubic-bezier(.45,0,.25,1)';

const clock = (t: number) => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const span = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} m`; };
const dash = () => (window as unknown as { dash: import('../../shared/types').DashApi }).dash;

/** The facts Darrow speaks from (names and counts only). */
function facts(r: AwayReport): string {
  const done = r.done.map(d => `${d.name}${d.finished ? ' finished' : ''}${d.items.length ? `: ${d.items.slice(0, 3).join('; ')}` : ''}${d.gained ? ` (+${d.gained} plan steps)` : ''}`).join('. ');
  const needs = r.needs.map(n => `${n.name}: ${n.what}`).join('. ');
  return `Away ${span(r.until - r.since)}. Done: ${done || 'nothing new'}. Needs the owner: ${needs || 'nothing'}. Messages sent: ${r.sent.length}.`;
}

/** Darrow's screen is the away screen (owner 8 Dec; spec docs/superpowers/specs/2026-12-08-away-mode-design.md).
 *  Home: Going out / Sleeping under Darrow. Away: since when, what was sent, I'm back. Back: the report. The small
 *  Darrow in the left column moves to the middle and grows as it opens, and shrinks back as it closes. */
export function AwayScreen({ sessions, needs: needsIn, onClose, onOpen, forecast }: { sessions: Session[]; needs?: Session[]; onClose: () => void; onOpen: (id: string) => void; forecast?: Forecast | null }) {
  const [mode, setMode] = useState<'home' | 'away' | 'back'>('home');
  const [st, setSt] = useState<AwayState | null>(null);
  const [report, setReport] = useState<AwayReport | null>(null);
  const [said, setSaid] = useState('');
  const [, tick] = useState(0);
  const root = useRef<HTMLElement>(null);
  const orbBox = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const orb = useRef<ReturnType<typeof createOrb> | null>(null);
  const mood = useMood();
  const closing = useRef(false);
  const live = sessions.filter(s => !s.closedAt && !s.ended);
  // The board's own "needs you" list and words, so these boxes never disagree with the column.
  const needs = needsIn ?? live.filter(s => s.state === 'ask');
  const check = awayCheck(sessions, forecast);
  const cards = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Rect[]>([]);
  // The boxes' places, so sessions steer round them; re-read when their content or the window changes.
  useLayoutEffect(() => {
    const el = cards.current;
    if (!el) return;
    const read = () => {
      const base = el.getBoundingClientRect();
      const next = Array.from(el.querySelectorAll('.acard')).map(c => { const r = c.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; }).filter(r => r.w > 0);
      setBoxes(prev => JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    el.querySelectorAll('.acard').forEach(c => ro.observe(c));
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, report, st?.sent.length, needs.length]);
  const modeRef = useRef(mode); modeRef.current = mode;

  useEffect(() => {
    const api = dash().away;
    void api.state().then(s => { if (s) { setSt(s); setMode('away'); } });
    const off = api.onState(s => { if (s) { setSt(s); setMode('away'); } });
    const t = setInterval(() => tick(x => x + 1), 30_000); // "since …" keeps counting
    return () => { off(); clearInterval(t); };
  }, []);

  useEffect(() => {
    if (canvas.current?.getContext('2d')) orb.current = createOrb(canvas.current, { state: 'idle', palette: 'purple', size: 1800, density: 1, halo: true });
    return () => orb.current?.stop();
  }, []);
  useEffect(() => { orb.current?.setState(mood); }, [mood]);

  // One Darrow (owner 8 Dec): the big orb starts where the small one is and moves and grows to the middle.
  const fromColumn = () => {
    const small = document.querySelector('.bayc .bez canvas')?.getBoundingClientRect(), big = orbBox.current?.getBoundingClientRect();
    if (!small || !big || !small.width || !big.width) return null;
    const s = small.width / big.width;
    return `translate(${small.left + small.width / 2 - (big.left + big.width / 2)}px, ${small.top + small.height / 2 - (big.top + big.height / 2)}px) scale(${s})`;
  };
  useLayoutEffect(() => {
    const from = fromColumn();
    if (from && !matchMedia?.('(prefers-reduced-motion: reduce)').matches) orbBox.current!.animate([{ transform: from }, { transform: 'none' }], { duration: 700, easing: EASE });
  }, []);

  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const from = fromColumn();
    root.current?.classList.add('closing');
    if (from && orbBox.current?.animate && !matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      orbBox.current.animate([{ transform: 'none' }, { transform: from }], { duration: 560, easing: EASE, fill: 'forwards' });
      setTimeout(onClose, 560);
    } else onClose();
  };

  // Esc returns to the board, except while away: the screen stays up until I'm back.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (modeRef.current !== 'away') close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const go = async (kind: 'out' | 'sleep') => { const s = await dash().away.start(kind); setSt(s); setMode('away'); };
  const back = async () => {
    const r = await dash().away.back();
    setReport(r); setMode('back'); setSaid('');
    const reply = await dash().darrow.ask(`The owner is back. ${facts(r)} In one short sentence (under 25 words), say the most important thing to know. No greeting.`, true).catch(() => null);
    if (reply?.say) setSaid(reply.say);
  };
  const readAll = () => { if (report) void dash().darrow.ask(`Read the owner this report in under 60 words, plainly: ${facts(report)}`, true); };

  const kindWord = (st?.kind ?? report?.kind) === 'sleep' ? 'Sleeping' : 'Out';
  return (
    <section class={`away ${mode}`} ref={root} role="dialog" aria-label="Darrow">
      <div class="stage">
        <Orbit sessions={sessions} panelW={0} bottomH={BOTTOM} boxes={boxes} onOpen={id => { close(); onOpen(id); }} />
        <div class="orbbox" ref={orbBox}><canvas ref={canvas} width={1040} height={1040} /></div>
        <div class="below">
          {mode === 'home' && <>
            <p class="line">{darrowLine(live)}</p>
            <div class="go"><button class="key big" onClick={() => void go('out')}>Going out</button><button class="key big" onClick={() => void go('sleep')}>Sleeping</button></div>
          </>}
          {mode === 'away' && st && <>
            <p class="line">{kindWord} since {clock(st.since)} · {span(Date.now() - st.since)}</p>
            <p class="small">Keeping the Mac awake · sending only the messages you approved</p>
            <div class="go"><button class="key big" onClick={() => void back()}>I’m back</button></div>
          </>}
          {mode === 'back' && report && <>
            <p class="line">{report.kind === 'sleep' ? 'Morning.' : 'Welcome back.'}{said ? ` ${said}` : ''}</p>
            <div class="go"><button class="key big" onClick={readAll}>Read it to me</button><button class="key big" onClick={close}>Back to the board</button></div>
          </>}
        </div>
      </div>
      {mode !== 'away' && <button class="key back" onClick={close}><kbd>esc</kbd>Board</button>}
      {/* No column (owner 8 Dec): two boxes float in the bottom corners beside Darrow's line; sessions steer round them. */}
      <div class="acards" ref={cards}>
        {mode === 'home' && <>
          <div class="acard l"><h3>Before you go</h3>
          {/* What happens to each session overnight: act-now ones first, in orange (owner 10 Dec). */}
          {check.length ? <ul class="aneeds">{check.map(l => <li key={l.id} class={l.ok ? 'ok' : ''} onClick={l.id === 'usage' ? undefined : () => { close(); onOpen(l.id); }}><b>{l.name}</b><span>{l.what}</span><small class="then">{l.then}</small></li>)}</ul>
            : <p class="empty">Everything will keep going.</p>}</div>
          <div class="acard r"><h3>While you’re away I may</h3>
          <ul class="rules">
            <li>Wake a session when what it waits on finishes</li>
            <li>Nudge one that said it would carry on, then stopped</li>
            <li>Carry on one stopped by Esc with its list unfinished</li>
            <li>Resume after the usage limit resets</li>
            <li>Say yes to a plain “shall I continue?”</li>
          </ul>
          <p class="note">Up to 3 messages a session. Never anything about production. Never a permission prompt or a question.</p></div>
        </>}
        {mode === 'away' && st && <>
          <div class="acard l"><h3>What I’ve sent</h3>
          {st.sent.length ? <ul class="sent">{st.sent.map(m => <li key={m.at + m.id}><time>{clock(m.at)}</time><b>{m.name}</b><q>{m.words}</q></li>)}</ul> : <p class="empty">Nothing yet.</p>}</div>
          <div class="acard r"><h3>Waiting for you</h3>{needs.length ? <ul class="aneeds">{needs.map(s => <li key={s.id}><b>{displayName(s)}</b><span>{askText(s)}</span></li>)}</ul> : <p class="empty">Nothing waits on you.</p>}</div>
        </>}
        {mode === 'back' && report && <>
          <div class="acard l"><h3>Done while you were away</h3>
          {report.done.length ? <ul class="done">{report.done.map(d => <li key={d.id}><b>{d.name}{d.finished ? ' · finished' : ''}{d.gained ? ` · +${d.gained} steps` : ''}</b>{d.items.map(i => <span key={i}>{i}</span>)}</li>)}</ul> : <p class="empty">Nothing new.</p>}
          <h3>Needs you now</h3>
          {report.needs.length ? <ul class="aneeds">{report.needs.map(n => <li key={n.id}><b>{n.name}</b><span>{n.what}</span></li>)}</ul> : <p class="empty">Nothing.</p>}
          <h3>Usage</h3>
          <p class="usage-line">{report.week.from ?? '—'}% → {report.week.to ?? '—'}%{forecast ? ` · ${forecastLine(forecast, Date.now())}` : ''}</p></div>
          <div class="acard r"><h3>Still left</h3>
          {report.left.length ? <ul class="left">{report.left.map(l => <li key={l.id}><b>{l.name}</b><i><i style={{ width: `${(100 * l.done) / l.total}%` }} /></i><small>{l.done}/{l.total}</small></li>)}</ul> : <p class="empty">Nothing in progress.</p>}
          <h3>What I sent</h3>
          {report.sent.length ? <ul class="sent">{report.sent.map(m => <li key={m.at + m.id}><time>{clock(m.at)}</time><b>{m.name}</b><q>{m.words}</q></li>)}</ul> : <p class="empty">Nothing.</p>}
</div>
        </>}
      </div>
    </section>
  );
}
