import { Text } from './TodoDrawer';
import { displayName, nameMap, realNames } from '../../shared/names';
import { Words } from './Words';
import { toneOf } from './Card';
import { firstSentence } from './Parts';
import { DarrowAsk } from './DarrowAsk';
import { useDarrow, useMood } from '../darrow';
import { useEnter } from '../slide';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Action, DecisionsSnapshot, LockState, Session, Todo } from '../../shared/types';
import { age } from './DecisionsDrawer';
import type { QueueView } from '../../main/queues';
import { QueuePanel } from './QueuePanel';
import { createOrb } from '../orb.js';
import { yourTurn, stoppedShort, stoppedWhy } from '../status';
import { nowLines } from '../recent';

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

// Real session names first (owner 7 Dec: not acme-repo-29); the session's own peer name only when it has no name.
const who = (s: Session) => displayName(s);
/** "a", "a and b", "a, b and c", "a, b, c and 2 more". */
const list = (xs: string[], sep = ', ') => {
  const shown = xs.length > 3 ? [...xs.slice(0, 3), `${xs.length - 3} more`] : xs;
  return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(sep)} and ${shown[shown.length - 1]}`;
};
/** Darrow's brief (owner 7 Dec): short and plain, just who needs you, who is working and who is waiting. What each is
 *  doing is in Right now, just below, so it is not repeated here. Templates, no model. */
export function darrowLine(all: Session[], decisions = 0): string {
  const open = all.filter(s => !s.closedAt && !s.ended);
  const waiting = decisions > 0 ? ` ${n(decisions, 'decision is', 'decisions are')} waiting.` : '';
  if (!open.length) return decisions > 0 ? waiting.trim() : 'No sessions yet.';
  // Same rule as the Needs you list (owner 7 Dec: two Your turn cards, yet "Nothing needs you").
  const turn = (s: Session) => (yourTurn(s) || stoppedShort(s)) && s.state !== 'ask' && s.state !== 'stall';
  const needs = open.filter(s => s.state === 'ask' || s.state === 'stall' || turn(s));
  const work = open.filter(s => s.state === 'work' && !turn(s));
  const wait = open.filter(s => s.state === 'wait' && !turn(s));
  const say = (xs: Session[], one: string, many: string) => `${list(xs.map(who))} ${xs.length === 1 ? one : many}.`;
  return [
    needs.length ? say(needs, 'needs you', 'need you') : decisions > 0 ? `Nothing is blocked.${waiting}` : 'Nothing needs you.',
    work.length ? say(work, 'is working', 'are working') : '',
    wait.length ? say(wait, 'is waiting', 'are waiting') : '',
  ].filter(Boolean).join(' ');
}
const label = (s: Session) => displayName(s);
const PHRASE: Record<string, (s: Session) => string> = {
  ask: s => (s.askKind === 'yourTurn' ? `${label(s)}: your turn` : `${label(s)} needs you`),
  stall: s => `${label(s)} has stalled`, wait: s => `${label(s)} is waiting${s.waitsOn ? ` (${s.waitsOn})` : ''}`, idle: s => `${label(s)} has stopped`,
  work: s => `${label(s)} is working`, ready: s => `${label(s)} is ready to close`,
};

/** Plain-text lines for sessions whose state changed between two snapshots. */
export function stateChanges(before: Session[], after: Session[]): string[] {
  const prev = new Map(before.map(s => [s.id, s]));
  const byTmux = new Map(before.filter(s => s.tmuxName).map(s => [s.tmuxName!, s]));
  const out: string[] = [];
  for (const s of after) {
    const p = prev.get(s.id) ?? (s.tmuxName ? byTmux.get(s.tmuxName) : undefined);
    if (!p) out.push(`${label(s)} started`);
    else if (p.state !== s.state || p.askKind !== s.askKind) out.push(PHRASE[s.state](s));
  }
  return out;
}

/** What a session that needs you is asking, in a few words. */
export function askText(s: Session): string {
  if (s.state === 'stall') return 'stalled: said it would carry on, then went quiet';
  if (stoppedShort(s)) return stoppedWhy(s);
  if (s.askKind === 'prompt') return s.choice ? `question: ${s.choice.questions[0].question}` : 'permission prompt: answer in the Terminal tab';
  const q = s.summary?.needs || s.questions[0]?.text || s.summary?.forYou?.[0] || (s.lastText || s.status).trim().split(/(?<=[.!?])\s|\n/)[0] || '';
  return q.replace(/\*\*|`/g, '');
}

export function DarrowColumn({ sessions, needs = [], onOpen = () => {}, onAct = () => {}, onDarrow = () => {}, screen = false, queues, lock, today, onTodo, onTick, decisions, onDecisions }: { /** Decisions waiting, under the blocking sessions (owner 10 Dec) */ decisions?: DecisionsSnapshot; onDecisions?: () => void; /** Today's 3 at the foot of the column (owner 10 Dec) */ today?: Todo[]; onTodo?: () => void; onTick?: (t: Todo) => void; sessions: Session[]; needs?: Session[]; queues?: QueueView[]; lock?: LockState; onOpen?: (s: Session) => void; onAct?: (a: Action) => unknown; onDarrow?: () => void; /** Darrow's screen is open: list the sessions */ screen?: boolean }) {
  const d = useDarrow();
  const mood = useMood();
  const orb = useRef<ReturnType<typeof createOrb> | null>(null);
  useEffect(() => { orb.current?.setState(mood); }, [mood]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const col = useRef<HTMLElement>(null);
  useEnter(col, '.needs > button, .rnow > button, .qlane');
  useEffect(() => { if (canvas.current?.getContext('2d')) orb.current = createOrb(canvas.current, { state: 'idle', palette: 'purple', size: 1000, density: 1, halo: true }); }, []);
  const now = nowLines(sessions);
  const waiting = decisions?.counts.open ?? 0;
  return (
    <aside class="bayc" ref={col}>
      {/* Pressing Darrow opens his screen (owner 7 Dec). */}
      <button class="bez" onClick={onDarrow} title="Talk to Darrow"><span class="corner" style={{ top: '10px', left: '12px' }}>DARROW</span><canvas ref={canvas} width={580} height={580} style={{ width: '290px', height: '290px' }} /></button>
      {/* What he last said stays three minutes, then the brief comes back. */}
      {/* On his screen the brief and Ask box move to the stage, so they are not repeated here. */}
      {!screen && <div class="say" key={d.busy ? 'busy' : d.saidAt}>{d.busy ? 'Thinking…' : d.said && Date.now() - d.saidAt < 180_000 ? <Words text={realNames(d.said, nameMap(sessions))} ms={d.talking ? d.sayMs : 0} /> : darrowLine(sessions, decisions?.counts.open ?? 0)}</div>}
      {!screen && <DarrowAsk onAct={onAct} speak={false} />}
      {screen ? <SessionList sessions={sessions} onOpen={onOpen} /> : <>
      <div class={`needs${needs.length ? ' on' : ''}`}>
        <div class="nh"><span class="lbl">Needs you</span>{needs.length > 0 && <span class="n">{needs.length}</span>}</div>
        {needs.length
          ? needs.map(s => (
            <button key={s.id} class={s.state} onClick={() => onOpen(s)}>
              <b><span class={`led ${s.state}`} />{label(s)}<em>Open ›</em></b><span>{askText(s)}</span>
            </button>
          ))
          : <div class="none">{waiting > 0 ? 'Nothing is blocked.' : 'Nothing needs you.'}</div>}
        {waiting > 0 && onDecisions && <DecisionsRow data={decisions!} now={Date.now()} onClick={onDecisions} />}
      </div>
      <div class="rnow">
        <div class="nh"><span class="lbl">Right now</span>{now.length > 0 && <span class="n">{now.length}</span>}</div>
        {now.length
          ? now.map(l => <button key={l.id} class={l.tone} onClick={() => { const s = sessions.find(x => x.id === l.id); if (s) onOpen(s); }}>
              <b><span class={`led ${l.tone}`} /><span class="nm">{l.who}</span><em>Open ›</em></b><span>{l.what}</span>{l.detail && <i key={l.detail}>{l.detail}</i>}
            </button>)
          : <div class="none">Nothing is working.</div>}
      </div>
      {/* Queues (owner 10 Dec): in place of Lately, which went unused. */}
      <QueuePanel queues={queues} lock={lock} sessions={sessions} onOpen={onOpen} onAct={onAct} />
      {today && <TodayPanel today={today} onTodo={onTodo} onTick={onTick} />}
      </>}
    </aside>
  );
}

/** Decisions in Needs you (owner 10 Dec): below the blocking sessions, grey while all are under 24 h, orange once one is over. */
export function DecisionsRow({ data, now, onClick }: { data: DecisionsSnapshot; now: number; onClick: () => void }) {
  const n = data.counts.open, oldest = data.counts.oldestAt, late = oldest != null && now - oldest > 24 * 3_600_000;
  const first = data.items[0];
  return (
    <button class={`dec${late ? ' late' : ''}`} onClick={onClick} title="Open Decisions (D)">
      <b><span class="led" />Decisions · {n} waiting{oldest != null ? ` · oldest ${age(now, oldest)}` : ''}<em>Open ›</em></b>
      {first && <span>{first.question}</span>}
    </button>
  );
}

/** Today's 3 (owner 10 Dec): pinned to the bottom-left corner, below Queues. Each item is folded to one line so all three fit
 *  at any zoom; a click opens its dot points (one at a time). Tick removes; "To do ›" opens the drawer. */
function TodayPanel({ today, onTodo = () => {}, onTick = () => {} }: { today: Todo[]; onTodo?: () => void; onTick?: (t: Todo) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div class="today3">
      <div class="nh"><span class="lbl o">Today's 3</span><span class="sp" /><button class="more" onClick={onTodo}><kbd>T</kbd>To do ›</button></div>
      {today.length
        ? today.slice(0, 3).map((t, i) => (
            <div class="t3" key={t.id}>
              <span class="num">{i + 1}</span>
              <button class="tick" title="Done: removes it" onClick={() => onTick(t)} />
              {(() => {
                const more = t.text.split('\n').slice(1).filter(l => l.trim()).length, isOpen = open === t.id && more > 0;
                return <button class={`tx${isOpen ? ' open' : ''}`} title={more ? (isOpen ? 'Fold' : 'Show the dot points') : t.text} onClick={() => more ? setOpen(isOpen ? null : t.id) : onTodo()}>
                  {isOpen ? <Text text={t.text} /> : <span class="tx"><span class="ttl">{t.text.split('\n')[0]}</span></span>}
                  {more > 0 && <span class="fold">{isOpen ? '▾' : `▸ ${more}`}</span>}
                </button>;
              })()}
            </div>))
        : <button class="none" onClick={onTodo}>Nothing for today yet. Press T to add one.</button>}
    </div>
  );
}

const WORD: Record<string, string> = { turn: 'Your turn', problem: 'Gone quiet', fin: 'Finished', testing: 'Testing', busy: 'Working', waiting: 'Waiting', '': 'Not started' };
const LED: Record<string, string> = { turn: 'ask', problem: 'stall', fin: 'ready', testing: 'testing', busy: 'work', waiting: 'wait', '': '' };

/** While Darrow's screen is open, the column lists every open session with a line about it (owner 7 Dec). */
function SessionList({ sessions, onOpen }: { sessions: Session[]; onOpen: (s: Session) => void }) {
  const open = sessions.filter(s => !s.closedAt && !s.ended);
  return (
    <div class="dlist">
      <div class="nh"><span class="lbl">Sessions</span><span class="n">{open.length}</span></div>
      {open.map(s => {
        const t = toneOf(s);
        return (
          <button key={s.id} class={`ds ${t}`} onClick={() => onOpen(s)}>
            <b><span class={`led ${LED[t]}`} /><span class="nm">{who(s)}</span><em>{WORD[t]}</em></b>
            <span>{firstSentence(s.summary?.headline || s.summary?.now || s.activity || '')}</span>
          </button>
        );
      })}
    </div>
  );
}
