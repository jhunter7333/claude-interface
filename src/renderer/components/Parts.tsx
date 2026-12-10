import { modelLabel, displayName } from '../../shared/names';
// The parts every card is built from (owner 7 Dec, round 16): one order, one panel, one row style.
// The tile shows them compact (fixed slots, clamped); the open card shows them whole (folded, then scrolled).
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Action, LockState, Session } from '../../shared/types';
import { Icon } from './Icon';
import { doingText } from '../recent';
import { isFinished, receipt } from '../status';
import { ago, chipsOf, eta, firstSentence, foldRows, plain, progressOf, type Chip, type Prog, type Row, type Seg, type View } from '../cardData';
export { ago, chipsOf, eta, firstSentence, foldRows, plain, progressOf };
export type { Chip, Prog, Row, Seg, View };

/** Finished (F1): the summary says the work is complete, and nothing is running or asking. */
export { isFinished };

export const Chips = ({ v }: { v: View }) => <div class="chips">{chipsOf(v).map(c => <span class={`chp ${c.c}`}><Icon n={c.i} />{c.t}</span>)}</div>;

// ---------- panel ----------
export function Panel({ cls = '', icon, title, meta, tone = '', children }: { cls?: string; icon: string; title: ComponentChildren; meta?: ComponentChildren; tone?: '' | 't'; children?: ComponentChildren }) {
  return <div class={`pn ${cls}`}><div class={`ph ${tone}`}><Icon n={icon} /><span>{title}</span>{meta != null && meta !== '' && <em>{meta}</em>}</div>{children}</div>;
}

export { Grow } from './Grow';
import { Grow } from './Grow';
import { ChoiceBox } from './ChoiceBox';

// ---------- for you ----------
export function ForYou({ v, onAct, full, onOpen }: { v: View; onAct: (a: Action) => unknown; full: boolean; onOpen?: () => void }) {
  const { s } = v;
  const [reply, setReply] = useState('');
  const busy = s.turnActive || !s.owned;
  const sum = s.summary;
  const fin = isFinished(s);
  const stop = (e: Event) => e.stopPropagation();
  let title = 'For you', items: string[] = [], extra: ComponentChildren = null;
  if (fin) { title = 'Left for you'; items = receipt(s)!.left; }
  else if (s.state === 'ask' && s.askKind === 'prompt' && s.choice) {
    // Claude Code's question box, answered here on the open card (owner 7 Dec); a closed card offers Answer.
    title = s.choice.questions.length > 1 ? 'Questions for you' : 'Question for you';
    // The app's own sessions answer it below the conversation, where the message box is; a Ghostty one shows it read-only here.
    if (full && !(s.owned && s.tmuxName)) extra = <ChoiceBox key={s.choice.at} id={s.id} choice={s.choice} owned={false} onAct={onAct} />;
    else {
      items = s.choice.questions.map(q => q.question);
      extra = full ? <div class="yrow">Answer below.</div>
        : onOpen ? <div class="yrow"><button class="key" onClick={e => { e.stopPropagation(); onOpen(); }}>Answer</button></div> : null;
    }
  } else if (s.state === 'ask' && s.askKind === 'prompt') {
    items = [s.status || 'A permission or choice prompt is waiting'];
    extra = <div class="yrow">Answer it in {s.owned ? 'the Terminal tab' : 'Ghostty'}.{s.owned && !full && onOpen && <button class="key" onClick={onOpen}>Open</button>}</div>;
  } else if (s.state === 'ask') {
    // Questions read as the same numbered list as For you, answered in the reply box (owner 7 Dec: no answer blocks).
    items = s.askKind === 'question' && s.questions.length ? s.questions.map(q => q.text)
      : sum?.forYou?.length ? sum.forYou : [sum?.needs || firstSentence(s.lastText || s.status)];
    const typeHere = full && s.owned && !!s.tmuxName;
    if (s.owned && !typeHere) extra = <div class="yrow" onClick={stop}>
      <Grow class="inp" placeholder={`reply to ${displayName(s)}…`} value={reply} onValue={setReply} max={160}
        onSend={() => { if (reply.trim() && !busy) { onAct({ type: 'answer', id: s.id, text: reply }); setReply(''); } }} />
      <button class="key" disabled={!reply.trim() || busy} onClick={() => { onAct({ type: 'answer', id: s.id, text: reply }); setReply(''); }}>Send</button></div>;
  } else if (s.state === 'stall') {
    items = [sum?.next ? `Said it would ${sum.next.charAt(0).toLowerCase()}${sum.next.slice(1)}, then went quiet.` : 'Said it would carry on, then went quiet.'];
    extra = <div class="yrow"><button class="key" disabled={busy} onClick={() => onAct({ type: 'continue', id: s.id, text: 'continue' })}>Continue</button></div>;
  } else items = sum?.forYou ?? [];
  const on = items.length > 0 || extra != null;
  if (!on) return <Panel cls="yb none" icon="you" title="Nothing for you" />;
  const still = s.turnActive && s.owned && (s.state === 'ask' || s.state === 'stall');
  return (
    <Panel cls="yb" icon="you" title={title} meta={items.length > 1 ? items.length : ''}>
      {items.length > 0 && <ol>{items.map(x => <li>{x}</li>)}</ol>}
      {extra}
      {still && <div class="yrow dim2">still working; replies wait until its turn ends</div>}
    </Panel>
  );
}

// ---------- progress ----------
function Segs({ segs, est, n, of }: { segs: Seg[]; est: boolean; n: number; of: number }) {
  if (of > 40) return <div class={`segs cont${n >= of ? ' full' : ''}`}><i style={{ width: `${Math.round(n / Math.max(1, of) * 100)}%` }} /></div>;
  // Complete: every segment full and green (owner 7 Dec).
  return <div class={`segs${est ? ' est' : ''}${of > 0 && n >= of ? ' full' : ''}`}>{segs.map(x => <s class={x} />)}</div>;
}

export function Progress({ v, full }: { v: View; full: boolean }) {
  const p = progressOf(v);
  if (p.kind === 'none') return <Panel cls="pg none" icon="steps" title="Progress" tone="t"><div class="empty">No plan or steps yet</div></Panel>;
  if (p.kind === 'team') {
    const rows = full ? p.rows : p.rows.slice(0, p.rows.length > 5 ? 4 : 5); // a card shows five teammates; the open view shows all
    return (
      <Panel cls="pg" icon="users" title="Sessions" meta={p.meta} tone="t">
        <div class="team">{rows.map(r => <div class="tm"><b>{r.name}</b><span class="bar"><i class={r.fin || r.pct >= 100 ? 'f' : ''} style={{ width: `${r.pct}%` }} /></span><span class="tl">{r.label}</span><em>{r.meta}</em></div>)}
          {rows.length < p.rows.length && <div class="tm more">and {p.rows.length - rows.length} more</div>}</div>
      </Panel>
    );
  }
  const rows = full ? foldRows(p.rows) : [];
  return (
    <Panel cls="pg" icon={p.icon} title={p.title} meta={p.meta} tone="t">
      <div class="big"><b>{p.n}<small> / {p.of}</small></b><span>{p.cur}</span></div>
      <Segs segs={p.segs} est={p.est} n={p.n} of={p.of} />
      {rows.length > 0 && <div class="rows">{rows.map(r => <div class={`r ${r.k}`}><i /><b>{r.n}</b><span>{r.t}</span><em>{r.note ?? ''}</em></div>)}</div>}
    </Panel>
  );
}

// ---------- found / done, next ----------
export function Pair({ v, full }: { v: View; full: boolean }) {
  const { s } = v;
  const sum = s.summary;
  const fin = isFinished(s);
  const list = (xs: string[], cap: number) => {
    const c = full ? cap : 3; // a card shows three; the open view shows the rest
    const shown = xs.length > c + 1 ? xs.slice(0, c) : xs;
    return xs.length ? <ul class="sq">{shown.map(x => <li>{x}</li>)}{shown.length < xs.length && <li class="more">and {xs.length - shown.length} more</li>}</ul> : <div class="empty">—</div>;
  };
  const left = fin ? <Panel cls="pl" icon="check" title="What it did">{list(receipt(s)!.did, 8)}</Panel>
    : sum?.findings?.length ? <Panel cls="pl" icon="search" title="Found">{list(sum.findings, 8)}</Panel>
      : <Panel cls="pl" icon="check" title="Done">{list(sum?.done ?? [], 5)}</Panel>;
  const right = fin
    ? <Panel cls="pr" icon="bookmark" title="Noted for later">{receipt(s)!.later.length
      ? <ul class="sq">{receipt(s)!.later.map(l => <li>{l.t}{l.where && <code>{l.where}</code>}</li>)}</ul> : <div class="empty">Nothing noted</div>}</Panel>
    : <Panel cls="pr" icon="arrow" title="Next">
      {/* No "next" in the summary (owner 7 Dec: a dash and a stray tool line): the next task on its list, else what it is
          doing now. The tool line shows only under a real next. */}
      <div class="nx">{sum?.next || s.tasks.find(t => t.status === 'pending')?.text || (s.state === 'idle' || s.state === 'ready' ? 'Nothing planned' : doingText(s) ? `Now: ${doingText(s)}` : '—')}</div>
      {sum?.next && s.turnActive && s.activity && <div class="act">{s.activity}</div>}
    </Panel>;
  return <div class="two">{left}{right}</div>;
}

// ---------- helpers, details ----------
export function Helpers({ s, now }: { s: Session; now: number }) {
  const running = s.agents.filter(a => a.endedAt == null);
  const done = s.agents.filter(a => a.endedAt != null).reverse();
  if (!s.agents.length) return <Panel cls="hp none" icon="users" title="Helpers" meta="none" />;
  return (
    <Panel icon="users" title="Helpers" meta={`${s.agents.length}${running.length ? ` · ${running.length} running` : ' · all done'}`}>
      <div class="hl">
        {running.map(a => <div class="h"><span class="sp" /><span>{a.name}</span><em>running · {ago(now - a.since)}</em></div>)}
        {done.slice(0, 3).map(a => <div class="h"><span class="sp ok" /><span>{a.name}</span><em>done</em></div>)}
        {done.length > 3 && <div class="h more"><span /><span>and {done.length - 3} more done</span><em /></div>}
      </div>
    </Panel>
  );
}

export function detailBits(s: Session): string[] {
  const running = s.agents.filter(a => a.endedAt == null).length;
  return [
    modelLabel(s.model),
    s.agents.length ? `helpers ${s.agents.length}${running ? ` · ${running} running` : ''}` : 'helpers none',
    s.branch ?? '',
    s.diff ? `+${s.diff.added} −${s.diff.removed}${s.diff.files ? ` · ${s.diff.files} files` : ''}` : '',
    s.pushed === false ? 'not pushed' : '',
  ].filter(Boolean);
}

export function Details({ s, now }: { s: Session; now: number }) {
  const kv: [string, string, string?][] = [
    ['folder', s.cwd.split('/').slice(-2).join('/')],
    ...(modelLabel(s.model) ? [['model', modelLabel(s.model)] as [string, string]] : []),
    ['branch', s.branch ?? '—'],
    ...(s.diff ? [['changes', `+${s.diff.added} −${s.diff.removed} · ${s.diff.files} files`] as [string, string]] : []),
    ...(s.pushed != null ? [['pushed', s.pushed ? 'yes' : 'no', s.pushed ? '' : 'w'] as [string, string, string]] : []),
    ...(s.lastTest ? [['tests', `${s.lastTest.passed.toLocaleString()} passed${s.lastTest.failed ? `, ${s.lastTest.failed} failed` : ''}`, s.lastTest.failed ? 'w' : 'g'] as [string, string, string]] : []),
    ...(s.ctxPct != null ? [['context', `${s.ctxPct}%`, s.ctxPct >= 100 ? 'w' : ''] as [string, string, string]] : []),
    ['in state', ago(now - s.since)],
    ...(s.weekPerHour != null && s.weekPerHour >= 0.05 ? [['usage', `${s.weekPerHour < 10 ? s.weekPerHour.toFixed(1) : Math.round(s.weekPerHour)}% of your week an hour`] as [string, string]] : []),
  ];
  return <Panel icon="branch" title="Details"><div class="kv">{kv.map(([k, val, c]) => <><span>{k}</span><span class={c ?? ''}>{val}</span></>)}</div></Panel>;
}
