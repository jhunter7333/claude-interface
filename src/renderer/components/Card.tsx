import { displayName } from '../../shared/names';
import { useEnter, useSlide } from '../slide';
// Session card (owner 7 Dec, rounds 14 to 16): Panels design. Every card has the same slots in the same order:
// head, About, Now, chips, For you, Progress, Found/Done beside Next, details, footer.
// Opening grows the card in place (two columns, whole rows) with the same parts shown whole beside the conversation.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Action, LockState, Session } from '../../shared/types';
import { explainSession } from '../darrow';
import { ChoiceBox } from './ChoiceBox';
import { MiniOrb } from './MiniOrb';
import { motionOf, type Tone } from '../miniorb';
import { doingText } from '../recent';
import { Chips, ForYou, Pair, Progress, ago, detailBits, firstSentence, isFinished, plain, type View } from './Parts';
import { Conversation, type LoadConversation } from './Conversation';
import { Terminal, useTermTitle } from './Terminal';
import { Icon } from './Icon';
import { settling, yourTurn, stoppedShort } from '../status';
import { TestBar } from './TestBar';
import { badgeClass, badgeText, roleLine, toneOf } from '../cardData';
export { badgeClass, badgeText, roleLine, toneOf };

export { plain, eta } from './Parts';

/** "40 min", "3 h", "2 d" since the owner looked (8 Dec). */
const lookedAgo = (ms: number) => { const m = Math.max(1, Math.round(ms / 60_000)); return m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };

export function Head({ s, now, size = 44, children, about, tone }: { s: Session; now: number; size?: number; children?: ComponentChildren; about?: ComponentChildren; tone?: Tone }) {
  return (
    <div class="hd">
      <MiniOrb style="motes" role={s.role} motion={isFinished(s) ? 'idle' : motionOf(s.state)} size={size} tone={tone ?? toneOf(s)} />
      <div class="who"><div class="nm">{displayName(s)}</div><div class="rl">{roleLine(s)}</div></div>
      {about != null && <div class="about hab"><span class="lbl">About</span>{about}</div>}
      <span class={`badge ${badgeClass(s)}`}>{badgeText(s, now)}</span>
      {children}
    </div>
  );
}


export interface CardProps {
  session: Session; now: number; onToggle: () => void; onAct: (a: Action) => unknown;
  team?: Session[]; lock?: LockState; names?: Record<string, string>;
  /** Open in place: two columns, whole rows. */
  open?: boolean; style?: Record<string, string>;
  /** The open card's natural height, so the board can give it enough rows. */
  onNeed?: (h: number) => void;
  loadConversation?: LoadConversation;
  focused?: boolean;
  /** Shares the screen open with up to three others; there is no focusing in it (owner 7 Dec). */ shared?: boolean;
}

/** 2.4, 0.3, 12: one decimal under 10. */
export const weekPct = (p: number) => (p < 10 ? p.toFixed(1) : String(Math.round(p)));

function Footer({ s, now, children }: { s: Session; now: number; children?: ComponentChildren }) {
  const ctxCls = s.ctxPct == null ? '' : s.ctxPct >= 150 ? 'cb' : s.ctxPct >= 100 ? 'cw' : '';
  return (
    <div class="mt">
      {s.lastTest && <span class={s.lastTest.failed ? 'cb' : 'pl'}>{`${s.lastTest.passed.toLocaleString()} passed${s.lastTest.failed ? `, ${s.lastTest.failed} failed` : ''}`}</span>}
      {s.ctxPct != null && <span class={`ctx ${ctxCls}`}>ctx <span class="tr"><i style={{ width: `${Math.min(100, s.ctxPct / 2)}%` }} /></span>{s.ctxPct}%</span>}
      {s.state !== 'idle' && <span>{ago(now - s.since)} in state</span>}
      {s.weekPerHour != null && s.weekPerHour >= 0.05 && <span title="Its share of your weekly usage over the last hour">{weekPct(s.weekPerHour)}% of week/h</span>}
      <span class="keys">{children}</span>
    </div>
  );
}

const canClose = (s: Session) => s.state === 'ready' || isFinished(s) || (!s.turnActive && s.state !== 'work');

/** The open card's left column: every part, whole. Scrolls when even the grown card is too short, with a fade and a "more" label. */
const FIT_STEPS = 4;
function Column({ v, onAct, onNeed, extra }: { v: View; onAct: (a: Action) => unknown; onNeed?: (h: number) => void; extra: number }) {
  const inner = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState<string[]>([]);
  const look = () => {
    const el = inner.current;
    if (!el) return;
    const bottom = el.scrollTop + el.clientHeight;
    const next = Array.from(el.querySelectorAll<HTMLElement>(':scope > .pn, :scope > .two')).filter(p => p.offsetTop + 12 > bottom)
      .map(p => Array.from(p.querySelectorAll('.ph span')).map(x => x.textContent ?? '').join(' and ')).filter(Boolean);
    if (next.join('|') !== below.join('|')) setBelow(next);
  };
  // Fit the column like the closed cards do, losing nothing (owner 7 Dec: it was cut off with "2 more panels"): step
  // down until it fits — slimmer empty panels and gaps, then smaller type. Only if even the last step overflows does
  // it scroll with the "more" label.
  const fit = () => {
    const el = inner.current;
    if (!el || !el.clientHeight) return;
    for (let lvl = 0; lvl <= FIT_STEPS; lvl++) { el.dataset.fit = String(lvl); if (el.scrollHeight <= el.clientHeight + 1) break; }
  };
  useLayoutEffect(() => { const el = inner.current; if (el) { fit(); onNeed?.(el.scrollHeight + extra); look(); } });
  useEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => { fit(); look(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useSlide(inner, ':scope > *');
  useEnter(inner, ':scope > * > *');
  const { s } = v;
  return (
    <div class="xcol">
      <div class="inner" ref={inner} onScroll={look}>
        {/* About sits at the top of the column (owner 7 Dec: in the header it looked odd; the column fits now). */}
        <div class="about about-n"><span class="lbl">About</span>{s.summary?.about || plain(s.firstPrompt).slice(0, 200) || s.name || <span class="empty">No summary yet</span>}</div>
        <div class="now">{s.summary?.now || s.summary?.headline || firstSentence(s.lastText || s.status)}</div>
        <Chips v={v} />
        <TestBar s={s} now={Date.now()} />
        <ForYou v={v} onAct={onAct} full />
        <Progress v={v} full />
        <Pair v={v} full />
        {/* Helpers and Details as one line, like the closed card (owner 7 Dec: they pushed panels out of sight). */}
        <div class="dl">{[...detailBits(s), s.cwd.split('/').slice(-2).join('/')].map(b => <span>{b}</span>)}</div>
      </div>
      {below.length > 0 && <div class="morepill"><span><Icon n="down" size={12} />{below.length} more {below.length === 1 ? 'panel' : 'panels'} · {below.join(', ')}</span></div>}
    </div>
  );
}

function Right({ s, loadConversation, onAct }: { s: Session; loadConversation?: LoadConversation; onAct: (a: Action) => unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const name = displayName(s);
  const termTitle = useTermTitle(s.owned ? s.tmuxName : null);
  const [h, setH] = useState(400);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => setH(Math.max(200, b.clientHeight - 8)));
    ro.observe(b);
    return () => ro.disconnect();
  }, []);
  const key = s.tmuxName ?? s.id;
  return (
    <div class="xright" ref={box}>
      {s.owned && s.tmuxName && loadConversation
        // The app's own sessions read like Ghostty ones (owner 7 Dec): conversation + reply box, terminal behind a tab.
        ? <Conversation id={s.id} name={name} load={loadConversation} stamp={s.lastEventAt} termTitle={termTitle} prompt={s.state === 'ask' && s.askKind === 'prompt' && !s.choice} working={s.turnActive && s.state === 'work'} doing={doingText(s)}
            onSend={(text, o) => onAct({ type: 'answer', id: s.id, text, ...(o?.files ? { paste: true } : {}) })}
            onInterrupt={() => onAct({ type: 'interrupt', id: s.id })}
            choice={s.state === 'ask' && s.askKind === 'prompt' && s.choice ? <ChoiceBox key={s.choice.at} id={s.id} choice={s.choice} owned onAct={onAct} /> : undefined}
            terminal={<Terminal sessionId={key} height={h} onHeight={hh => onAct({ type: 'ui', id: key, termHeight: hh })} />} />
        : s.owned && s.tmuxName
        ? <Terminal sessionId={key} height={h} onHeight={hh => onAct({ type: 'ui', id: key, termHeight: hh })} />
        : s.tmuxName
          ? <div class="term gone"><span class="dim2">This session’s terminal has closed.</span><button class="key" onClick={() => onAct({ type: 'reopen', id: s.id })}>Resume</button></div>
          : loadConversation ? <Conversation id={s.id} name={name} load={loadConversation} stamp={s.lastEventAt} working={s.turnActive && s.state === 'work'} doing={doingText(s)} /> : <div class="cv"><div class="msgs dim2">Conversation not available.</div></div>}
    </div>
  );
}

export function Card({ session: s, now, onToggle, onAct, team = [], lock, names = {}, open = false, style, onNeed, loadConversation, focused = false, shared = false }: CardProps) {
  const v: View = { s, now, team, lock, names };
  const fin = isFinished(s);
  // The whole tile opens the session; only real controls keep their own click.
  const click = (e: MouseEvent) => { if (!open && !(e.target as HTMLElement).closest('button, input, textarea, select, a, label')) onToggle(); };
  // tone: the card's coloured edge, matching its badge (owner 7 Dec): turn orange, problem red, finished green.
  const t = toneOf(s), tone = t ? ` ${t}` : '';
  // A change of state sweeps the new colour along the top edge, with the orb spinning up (owner 7 Dec).
  const [explaining, setExplaining] = useState(false);
  const [moving, setMoving] = useState(false);
  // His answer shows in his column and is spoken (owner 7 Dec: no second copy on the card); an error shows there too.
  const explain = async () => { setExplaining(true); await explainSession(s.id, 'wrong'); setExplaining(false); };
  const was = useRef(t);
  const [sweep, setSweep] = useState(0);
  useEffect(() => { if (was.current !== t) { was.current = t; setSweep(Date.now()); } }, [t]);
  const cls = `k7 tile ${s.state} ${s.role}${tone}${open ? ' xp' : ''}${focused ? ' focused' : ''}`;
  // A change of state on a closed card: panels pushed by a growing one slide, new rows fade in (owner 8 Dec: it jumped).
  const body = useRef<HTMLDivElement>(null);
  useSlide(body, ':scope > *');
  useEnter(body, ':scope > * > *');
  // A working session the app runs can still be closed (owner 7 Dec): two clicks, then it is stopped, not typed into.
  const [arm, setArm] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 4000); return () => clearTimeout(t); }, [arm]);
  const closeBtn = canClose(s)
    ? <button class={`key quiet${s.state === 'ready' || fin ? ' go' : ''}`} onClick={() => onAct({ type: 'close', id: s.id, force: false })}>{open ? 'Close session' : 'Close'}</button>
    : s.owned && s.tmuxName
      ? <button class={`key quiet${arm ? ' warn' : ''}`} title="It is working: this stops it, then closes it" onClick={() => arm ? onAct({ type: 'close', id: s.id, force: true, stop: true }) : setArm(true)}>{arm ? 'Sure? Stop it' : 'Stop & close'}</button>
      : null;

  if (open) return (
    <div class={cls} data-id={s.id} data-key={s.tmuxName ?? s.id} style={style} tabIndex={0}
      onClick={shared ? (e: MouseEvent) => { const t = e.target as HTMLElement; if (t.closest('.hd') && !t.closest('button, input, textarea, select, a, label')) onToggle(); } : undefined}>
      {sweep > 0 && <span class="edgefx" key={sweep} aria-hidden="true" />}
      <div class="xin">
        <Head s={s} now={now}>
          <span class="fkeys">
            {/* Darrow says why a quiet one stopped (spec 7.4). One call, on press. Explain simply went (owner 9 Dec: never used). */}
            {(s.state === 'stall' || stoppedShort(s)) && <button class="key" disabled={explaining} onClick={explain}>{explaining ? 'Asking Darrow…' : "Ask what's wrong"}</button>}
            {!s.owned && <button class="key" onClick={() => onAct({ type: 'openInGhostty', id: s.id })}><Icon n="ext" size={12} />Open in Ghostty</button>}
            {!s.owned && <button class="key" disabled={moving} title={moving ? 'It moves in by itself once you exit it in Ghostty' : 'Resume this session inside the app'}
              onClick={() => void Promise.resolve(onAct({ type: 'moveIn', id: s.id })).then(r => setMoving(!!r && (r as { ok?: boolean }).ok === false))}>
              {moving ? 'Exit it in Ghostty first…' : 'Move into the app'}</button>}
            {!shared && <button class="key x" title="Back to the board (Esc)" onClick={onToggle}><Icon n="x" size={12} /></button>}
          </span>
        </Head>
        <div class="xbody">
          <Column v={v} onAct={onAct} onNeed={onNeed} extra={130} />
          <Right s={s} loadConversation={loadConversation} onAct={onAct} />
        </div>
        <Footer s={s} now={now}>{closeBtn}</Footer>
      </div>
    </div>
  );

  return (
    <div class={cls} data-id={s.id} data-key={s.tmuxName ?? s.id} style={style} tabIndex={0} onClick={click}>
      {sweep > 0 && <span class="edgefx" key={sweep} aria-hidden="true" />}
      <div class="xin" ref={body}>
        <Head s={s} now={now} />
        {s.looked && <div class="looked"><span class="lbl">Since you looked · {lookedAgo(now - s.looked.at)}</span>{s.looked.text}</div>}
        <div class="about"><span class="lbl">About</span>{s.summary?.about || plain(s.firstPrompt).slice(0, 140) || s.name || <span class="empty">No summary yet</span>}</div>
        <div class="now">{s.summary?.now || s.summary?.headline || firstSentence(s.lastText || s.status)}</div>
        <Chips v={v} />
        <TestBar s={s} now={now} />
        <ForYou v={v} onAct={onAct} full={false} onOpen={onToggle} />
        <Progress v={v} full={false} />
        <Pair v={v} full={false} />
        <div class="dl">{detailBits(s).map(b => <span>{b}</span>)}</div>
        <Footer s={s} now={now}>
          <button class="key quiet" onClick={onToggle}>Open</button>
          {closeBtn}
        </Footer>
      </div>
    </div>
  );
}
