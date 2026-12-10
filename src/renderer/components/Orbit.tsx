import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Session } from '../../shared/types';
import { displayName } from '../../shared/names';
import { areaFor, step, withBoxes, type Body, type OrbitArea, type Rect } from '../orbit';
import { boltPath } from '../bolt';
import { badgeClass, toneOf } from './Card';
import { stoppedShort } from '../status';
import { askText } from './DarrowColumn';
import { MiniOrb } from './MiniOrb';
import { motionOf } from '../miniorb';
import { firstSentence } from './Parts';

/** The state word under each name, from the same classes as the card badges (and their colours). */
export const stateWord: Record<string, string> = { fin: 'finished', ask: 'needs you', testing: 'testing', work: 'working', wait: 'waiting', idle: 'stopped', stall: 'stopped', ready: 'ready' };

/** The one line under a session in orbit (owner 8 Dec: "only very key info"): what it asks, what it waits on, or
 *  the step it is on. Nothing for an idle one. */
export function nodeInfo(s: Session): string | null {
  const c = badgeClass(s);
  if (c === 'ask') return firstSentence(askText(s)) || null;
  if (c === 'stall') return 'went quiet after saying it would carry on';
  if (c === 'wait') return s.waitsOn ? (/^(wakes|until|after)\b|\d{1,2}[:.]\d{2}/i.test(s.waitsOn) ? s.waitsOn : `on ${s.waitsOn}`) : s.pending[0]?.label || null;
  if (c === 'idle') return null;
  if (c === 'fin' || c === 'ready') return s.summary?.finished?.did[0] ? firstSentence(s.summary.finished.did[0]) : null;
  return firstSentence(s.summary?.now || s.summary?.headline || s.status) || null;
}

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const BOLT_MS = 700, BOLT_GAP = 2000, FADE_MS = 700;

interface Bolt { key: number; d: string; cls: string; x: number; y: number; strong: boolean }

/** Sessions floating around Darrow (owner 8 Dec). One rAF loop moves the nodes by transform (no re-render), paused
 *  while the window is hidden; a state change sends a bolt from Darrow's edge to the node in the new colour. */
export function Orbit({ sessions, panelW, bottomH, boxes = [], onOpen }: { sessions: Session[]; panelW: number; bottomH: number; boxes?: Rect[]; onOpen: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1512, h: 949 });
  const area = useRef<OrbitArea>(areaFor(size.w, size.h, panelW, bottomH));
  area.current = withBoxes(areaFor(size.w, size.h, panelW, bottomH), boxes);
  const bodies = useRef(new Map<string, Body>());
  const els = useRef(new Map<string, HTMLElement>());
  const order = useRef<string[]>([]);
  const [bolts, setBolts] = useState<Bolt[]>([]);
  const prevCls = useRef(new Map<string, string>());
  const lastBolt = useRef(new Map<string, number>());
  const still = reduced();
  const prevLive = useRef<Session[]>([]);
  const leaving = useRef(new Map<string, { s: Session; at: number }>());

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height }); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // New sessions start at Darrow and fly out; gone ones fade where they are, then are dropped (owner 10 Dec: they
  // vanished). Stable order by id keeps home places stable.
  const live = sessions.filter(s => !s.closedAt && !s.ended);
  const ids = new Set(live.map(s => s.id));
  for (const s of prevLive.current) if (!ids.has(s.id) && !leaving.current.has(s.id) && bodies.current.has(s.id) && !still) leaving.current.set(s.id, { s, at: Date.now() });
  prevLive.current = live;
  for (const [id, l] of leaving.current) if (ids.has(id) || Date.now() - l.at > FADE_MS) leaving.current.delete(id);
  const [, redraw] = useState(0);
  useEffect(() => { if (!leaving.current.size) return; const t = setTimeout(() => redraw(n => n + 1), FADE_MS + 50); return () => clearTimeout(t); }, [leaving.current.size, sessions]);
  order.current = live.map(s => s.id).sort();
  for (const [i, id] of order.current.entries()) {
    if (!bodies.current.has(id)) bodies.current.set(id, { id, x: area.current.cx + Math.cos(i) * 4, y: area.current.cy + Math.sin(i) * 4, vx: 0, vy: 0, phase: (i * 2.399) % (2 * Math.PI), speed: 0.85 + ((i * 7) % 10) * 0.03 });
  }
  for (const id of [...bodies.current.keys()]) if (!order.current.includes(id) && !leaving.current.has(id)) bodies.current.delete(id);

  useEffect(() => {
    let raf = 0, last = performance.now();
    const t0 = last - 30_000, born = last;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const list = order.current.map(id => bodies.current.get(id)!).filter(Boolean);
      step(list, area.current, (now - t0) / 1000, (now - last) / 1000, still);
      last = now;
      const a = area.current;
      for (const b of list) {
        const el = els.current.get(b.id);
        if (!el) continue;
        el.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)`;
        // Seen only once clear of Darrow: a new session emerges from him rather than showing through his particles.
        // Held back until Darrow has nearly reached the middle (he flies in over 700 ms).
        const d = Math.hypot((b.x - a.cx) / 1.15, b.y - a.cy), ramp = Math.max(0, Math.min(1, (now - born - 380) / 300));
        el.style.setProperty('--vis', String(ramp * Math.max(0, Math.min(1, (d - a.orb * 1.1) / (a.orb * 0.5)))));
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Bolts: one per state change, at most one a node every 2 s; none with reduced motion (the colour just changes).
  useEffect(() => {
    const at = Date.now(), a = area.current, add: Bolt[] = [];
    for (const s of live) {
      const cls = badgeClass(s), was = prevCls.current.get(s.id);
      prevCls.current.set(s.id, cls);
      if (!was || was === cls || still || at - (lastBolt.current.get(s.id) ?? 0) < BOLT_GAP) continue;
      const b = bodies.current.get(s.id);
      if (!b) continue;
      lastBolt.current.set(s.id, at);
      const ang = Math.atan2(b.y - a.cy, b.x - a.cx);
      const from = { x: Math.round(a.cx + Math.cos(ang) * a.orb * 1.15), y: Math.round(a.cy + Math.sin(ang) * a.orb * 1.15) };
      // Land on the session's own orb, not the middle of its label.
      const orbEl = els.current.get(s.id)?.querySelector('.morb')?.getBoundingClientRect(), boxR = box.current?.getBoundingClientRect();
      const to = orbEl && boxR && orbEl.width ? { x: Math.round(orbEl.left + orbEl.width / 2 - boxR.left), y: Math.round(orbEl.top + orbEl.height / 2 - boxR.top) } : { x: Math.round(b.x), y: Math.round(b.y) };
      add.push({ key: at + Math.random(), d: boltPath(from, to, at % 100_000 + s.id.length), cls, x: to.x, y: to.y, strong: cls === 'ask' });
    }
    if (!add.length) return;
    setBolts(x => [...x, ...add]);
    const keys = new Set(add.map(b => b.key));
    setTimeout(() => setBolts(x => x.filter(b => !keys.has(b.key))), BOLT_MS);
  }, [sessions]);

  return (
    <div class={`orbit${live.length > 12 ? ' many' : ''}`} ref={box}>
      <svg class="bolts" width={size.w} height={size.h} aria-hidden="true">
        {bolts.map(b => (
          <g key={b.key} class={`bolt ${b.cls}${b.strong ? ' strong' : ''}`}>
            <path d={b.d} pathLength={1} />
            <circle class="r1" cx={b.x} cy={b.y} r={14} />
            {b.strong && <circle class="r2" cx={b.x} cy={b.y} r={14} />}
          </g>
        ))}
      </svg>
      {[...live, ...[...leaving.current.values()].map(l => l.s)].map(s => {
        const b = bodies.current.get(s.id)!, cls = badgeClass(s), gone = leaving.current.has(s.id);
        return (
          <button key={s.id} class={`anode ${cls}${gone ? ' gone' : ''}`} disabled={gone} aria-hidden={gone || undefined} ref={el => { if (el) els.current.set(s.id, el); else els.current.delete(s.id); }}
            style={{ transform: `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px)` }} onClick={() => onOpen(s.id)} title={`Open ${displayName(s)}`}>
            <span class="in" style={gone ? (still ? { opacity: 0 } : { animation: `nodeGone ${FADE_MS}ms ease forwards` }) : undefined}>
              <span class="morb"><MiniOrb style="motes" role={s.role} motion={motionOf(s.state)} size={54} tone={toneOf(s)} /></span>
              <b>{displayName(s)}</b><small>{stoppedShort(s) ? 'stopped' : stateWord[cls] ?? cls}</small>
              {(() => { const t = nodeInfo(s); return t ? <span class="info">{t}</span> : null; })()}
              {s.progress && s.progress.total > 0 && <span class="bar"><i><i style={{ width: `${(100 * s.progress.done) / s.progress.total}%` }} /></i><small>{s.progress.done}/{s.progress.total}</small></span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
