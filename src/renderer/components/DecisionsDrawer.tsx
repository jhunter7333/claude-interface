import { useEffect, useRef, useState } from 'preact/hooks';
import type { DecisionAnswer, DecisionsSnapshot, DecisionView } from '../../shared/types';

/** An option is filed as "<option> (<its cost>)": the label is what gets sent back, the cost shows under it. */
export function splitOption(o: string): { label: string; cost: string } {
  const m = /^(.*?)\s+\(([^()]*)\)$/.exec(o.trim());
  return m ? { label: m[1], cost: m[2] } : { label: o.trim(), cost: '' };
}
const norm = (t: string) => splitOption(t).label.toLowerCase();
/** The option that is the one done (went ahead) or the one recommended (skipped). */
export const recommended = (d: Pick<DecisionView, 'options' | 'recommend'>): number => d.options.findIndex(o => norm(o) === norm(d.recommend));

export function age(now: number, at: number): string {
  const m = Math.max(0, Math.round((now - at) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h >= 48 ? `${Math.round(h / 24)}d` : `${h}h`;
}
const clock = (t: number) => { const d = new Date(t), h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const LATE = 24 * 3_600_000;
export const UNDO_MS = 5000;

export interface DecisionsDrawerProps {
  data: DecisionsSnapshot; now?: number;
  onAnswer: (id: string, a: DecisionAnswer) => void; onOpenSession: () => void; onClose: () => void;
}
interface Pending { id: string; question: string; a: DecisionAnswer; timer: ReturnType<typeof setTimeout> }

/** Decisions (owner 10 Dec): the To do drawer's layout. Went-ahead items first, then skipped; a row opens in place. */
export function DecisionsDrawer({ data, now = Date.now(), onAnswer, onOpenSession, onClose }: DecisionsDrawerProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const held = useRef<Pending[]>([]);
  const send = useRef(onAnswer); send.current = onAnswer;
  const hidden = new Set(pending.map(p => p.id));
  const items = data.items.filter(d => !hidden.has(d.id));
  const went = items.filter(d => d.action === 'went-ahead'), skipped = items.filter(d => d.action === 'skipped');
  const number = (d: DecisionView) => items.indexOf(d) + 1;

  // Esc folds the open row first; the app leaves Esc alone while one is open (a second Esc closes the drawer).
  useEffect(() => {
    if (!openId) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpenId(null); } };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [openId]);
  // Closing the drawer sends what is still waiting out its 5 s, so no answer is lost.
  useEffect(() => () => { for (const p of held.current) { clearTimeout(p.timer); send.current(p.id, p.a); } held.current = []; }, []);

  const answer = (d: DecisionView, a: DecisionAnswer) => {
    const timer = setTimeout(() => {
      held.current = held.current.filter(x => x.id !== d.id);
      setPending(p => p.filter(x => x.id !== d.id));
      send.current(d.id, a);
    }, UNDO_MS);
    const p = { id: d.id, question: d.question, a, timer };
    held.current = [...held.current, p];
    setPending(x => [...x, p]);
    setOpenId(null);
  };
  const undo = (p: Pending) => { clearTimeout(p.timer); held.current = held.current.filter(x => x.id !== p.id); setPending(x => x.filter(y => y.id !== p.id)); };
  const last = pending[pending.length - 1];

  const row = (d: DecisionView) => {
    const open = openId === d.id, ahead = d.action === 'went-ahead', late = now - d.askedAt > LATE;
    const rec = splitOption(d.recommend).label;
    return (
      <>
        <div class={`ti${open ? ' open' : ''}`} key={d.id} role="button" tabIndex={0} aria-expanded={open}
          onClick={() => setOpenId(open ? null : d.id)} onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setOpenId(open ? null : d.id); } }}>
          <span class={`num ${ahead ? 'g' : 's'}`}>{number(d)}</span>
          <div class="body">
            <div class="tx"><span class="q">{d.question}</span><span class="ln">{ahead ? 'Did' : 'Recommends'}: {rec}</span></div>
            <span class="when">{d.askedBy.join(', ')} · <span class={late ? 'late' : ''}>{age(now, d.askedAt)}</span></span>
          </div>
          {!open && <div class="acts"><button class="ok" onClick={e => { e.stopPropagation(); answer(d, ahead ? { text: 'yes, keep it', rule: d.lasting, undo: false } : { text: rec, rule: d.lasting, undo: false }); }}>{ahead ? 'Keep' : 'Accept'}</button></div>}
          <span class="fold">{open ? '▾' : '▸'}</span>
        </div>
        {open && <Details d={d} onAnswer={a => answer(d, a)} />}
      </>
    );
  };

  return (
    <>
      <div class="todo-bg" onClick={onClose} />
      <aside class="todo dec" aria-label="Decisions">
        <div class="hd">
          <span class="lbl hi">Decisions</span>
          <span class="lbl">{data.counts.open} open{data.counts.oldestAt != null ? ` · oldest ${age(now, data.counts.oldestAt)}` : ''}</span>
          <span class="sp" />
          <button class="key talk" title="Open the Decisions session: answer them as a conversation" onClick={onOpenSession}>Talk them through</button>
          <button class="x" title="Close (D or Esc)" onClick={onClose}>✕</button>
        </div>
        <div class="scroll">
          {went.length > 0 && <section><span class="lbl g">Went ahead · {went.length}</span>{went.map(row)}</section>}
          {skipped.length > 0 && <section><span class="lbl">Skipped · {skipped.length} · waiting on you</span>{skipped.map(row)}</section>}
          {items.length === 0 && <p class="foot-note">Nothing waiting for you.</p>}
          {data.answeredToday.count > 0 && <section><button class="done" disabled><span class="fold">▸</span><span class="lbl">Answered today · {data.answeredToday.count}{data.answeredToday.rules ? ` · ${data.answeredToday.rules} became rules` : ''}</span></button></section>}
          <p class="foot-note">Questions that stop a session show on its card instead.</p>
        </div>
        {last && <div class="undo" role="status"><span>Sent “{last.question.slice(0, 40)}”</span><button class="key" onClick={() => undo(last)}>Undo</button></div>}
      </aside>
    </>
  );
}

function Details({ d, onAnswer }: { d: DecisionView; onAnswer: (a: DecisionAnswer) => void }) {
  const ahead = d.action === 'went-ahead';
  const [rule, setRule] = useState(d.lasting);
  const [own, setOwn] = useState('');
  const did = recommended(d);
  const go = (text: string, undo: boolean) => onAnswer({ text, rule, undo });
  const sendOwn = () => { if (own.trim()) go(own.trim(), false); };
  return (
    <div class="dx">
      {d.why && <p class="why">{d.why}</p>}
      {d.options.length > 0 && <div class="ch">{d.options.map((o, i) => {
        const { label, cost } = splitOption(o);
        const tag = i === did ? (ahead ? 'did this' : 'recommended') : '';
        return <button class={ahead && i === did ? 'did' : ''} key={o} onClick={() => go(label, ahead && i !== did)}>
          <i /><span>{label}{cost && <small>{cost}</small>}</span>{tag && <em>{tag}</em>}
        </button>;
      })}</div>}
      <div class="own">
        <textarea class="inp" rows={1} placeholder="Or write your own answer…" value={own} onInput={e => setOwn((e.target as HTMLTextAreaElement).value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendOwn(); } }} />
        <button class="key" onClick={sendOwn}>Send</button>
      </div>
      <div class="foot">
        {ahead && <><button class="ok" onClick={() => go('yes, keep it', false)}>Keep</button><button onClick={() => go('undo it', true)}>Undo</button></>}
        <button class="rule" aria-pressed={rule} onClick={() => setRule(r => !r)}><span class={`tick${rule ? ' on' : ''}`} />Make it a rule</button>
      </div>
      <dl class="kv">
        {d.undo && <><dt>{ahead ? 'To undo' : 'Skipped'}</dt><dd>{d.undo}</dd></>}
        <dt>Asked by</dt><dd>{[d.askedBy.join(', '), d.repo, clock(d.askedAt)].filter(Boolean).join(' · ')}</dd>
      </dl>
    </div>
  );
}
