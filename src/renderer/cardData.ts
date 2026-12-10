// The board card's contents as plain data (owner 10 Dec): the chips, progress and the rest, worked out once and used by
// the board's cards and the phone's (main side). Pure: no components, no DOM.
import { displayName } from '../shared/names';
import type { LockState, Session } from '../shared/types';
import { isFinished, receipt, settling, stoppedShort, stoppedWhy, yourTurn } from './status';
import type { Tone } from './miniorb';

const testJob = (s: Session) => s.pending.find(p => p.kind === 'job' && p.test);


export const plain = (t: string) => t.replace(/^#{1,6}\s+/gm, '').replace(/\*\*|__|`/g, '').replace(/(^|\s)\*(\S[^*]*\S)\*(?=\s|$)/g, '$1$2');
export const firstSentence = (t: string) => (plain(t).trim().split(/(?<=[.!?])\s|\n/)[0] ?? '').trim();
export const ago = (ms: number) => { const m = Math.max(0, Math.round(ms / 60_000)); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`; };
const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th'];
const OWN_WORDS = /^(wakes|background|watching|helper|\d+ helpers|scheduled|said)\b/;

export interface View { s: Session; now: number; team: Session[]; lock?: LockState; names: Record<string, string> }


/** "~N min left" from the task rate; only with 2+ done. */
export function eta(p: Session['progress'], now: number): string | null {
  if (!p || p.source !== 'tasks' || p.done < 2 || p.done >= p.total) return null;
  const left = ((p.total - p.done) * (now - p.since)) / p.done;
  return `~${Math.max(1, Math.round(left / 60_000))} min left`;
}

// ---------- chips ----------
export interface Chip { c: '' | 'b' | 'o' | 'g'; i: string; t: string }
export function chipsOf({ s, now, lock }: View): Chip[] {
  const out: Chip[] = [];
  const fin = isFinished(s);
  if (s.state === 'ask') out.push({ c: 'o', i: 'you', t: `Waiting on you · ${ago(now - s.since)}` });
  if (lock?.holder?.sessionId === s.id) out.push({ c: '', i: 'lock', t: `Holds the test lock · ${ago(now - lock.holder.since)}` });
  const w = lock?.waiting.findIndex(x => x.sessionId === s.id) ?? -1;
  if (w >= 0) out.push({ c: '', i: 'hourglass', t: `${ORD[w + (lock!.holder ? 1 : 0)] ?? `${w + 2}th`} for the test lock · ${ago(now - lock!.waiting[w].since)}` });
  const push = lock?.pushes.find(x => x.sessionId === s.id);
  if (push) out.push({ c: 'b', i: 'up', t: `Pushing · ${ago(now - push.since)}` });
  const stopped = stoppedShort(s);
  if (stopped) out.push({ c: 'o', i: 'you', t: stoppedWhy(s) });
  if (s.state === 'wait' && s.waitsOn && !stopped) out.push({ c: 'b', i: 'clock', t: OWN_WORDS.test(s.waitsOn) ? s.waitsOn : `Waits on ${s.waitsOn === 'lock' ? 'a lock' : s.waitsOn}` });
  if (s.summary?.due && !fin) out.push({ c: 'o', i: 'clock', t: `For you before ${s.summary.due}` });
  if (fin) out.push(s.pushed === false ? { c: 'o', i: 'up', t: 'Not pushed' } : { c: 'g', i: 'check', t: 'Safe to close' });
  return out;
}
export type Seg = 'd' | 'c' | 'y' | 'o';
export interface Row { k: 'd' | 'c' | 'y' | 'o' | 'fold' | 'more'; n: string; t: string; note?: string }
export type Prog =
  | { kind: 'team'; meta: string; rows: { name: string; pct: number; fin: boolean; label: string; meta: string }[] }
  | { kind: 'count'; title: string; icon: string; meta: string; n: number; of: number; cur: string; segs: Seg[]; est: boolean; rows: Row[] }
  | { kind: 'none' };

const TASK_ORDER = { completed: 0, in_progress: 1, pending: 2 } as const;
export function progressOf({ s, now, team }: View): Prog {
  const p = s.progress;
  if (s.role === 'lead' && team.length) {
    const rows = team.map(m => {
      const fin = isFinished(m) || m.state === 'ready';
      const st = m.summary?.steps ?? [];
      // Real progress first; else the summary's worked-out steps (marked ~ as an estimate), like the card itself.
      const pp = m.progress ?? (st.length ? { done: st.filter(x => x.done).length, total: st.length, label: st.find(x => !x.done)?.t ?? '', source: 'steps' as const, since: 0 } : null);
      const est = !m.progress && !!pp;
      return { name: displayName(m), pct: fin ? 100 : pp ? Math.round(pp.done / pp.total * 100) : 0, fin,
        label: fin ? `Finished: ${receipt(m)?.did[0] || m.summary?.headline || 'done'}` : (m.progress?.label || m.summary?.headline || (m.summary?.now && firstSentence(m.summary.now)) || pp?.label || m.status || '—'),
        meta: fin ? 'done' : pp ? `${est ? '~' : ''}${pp.done}/${pp.total}${eta(m.progress, now) ? ` · ${eta(m.progress, now)}` : ''}` : '' };
    });
    const working = team.filter(m => m.state === 'work').length, done = rows.filter(r => r.fin).length;
    return { kind: 'team', meta: [working && `${working} working`, done && `${done} finished`].filter(Boolean).join(' · '), rows };
  }
  if (isFinished(s)) {
    const n = p?.total ?? s.tasks.length;
    return { kind: 'count', title: 'Finished', icon: 'check', meta: n ? `${n} of ${n}` : 'done', n: n || 1, of: n || 1, cur: p?.label && p.source !== 'plan' ? p.label : 'All done', segs: Array(Math.min(n || 1, 40)).fill('d'), est: false,
      rows: n ? [{ k: 'fold', n: n > 1 ? `1–${n}` : '1', t: `All ${n} ${p?.source === 'plan' ? 'plan tasks' : 'tasks'} done` }] : [] };
  }
  const working = s.turnActive || s.state === 'work';
  if (s.tasks.length) {
    const ts = [...s.tasks].sort((a, b) => TASK_ORDER[a.status] - TASK_ORDER[b.status]);
    const done = ts.filter(t => t.status === 'completed').length;
    const cur = ts.find(t => t.status === 'in_progress') ?? ts.find(t => t.status === 'pending');
    return { kind: 'count', title: 'Tasks', icon: 'steps', meta: eta(p, now) ?? '', n: done, of: ts.length, cur: cur?.text ?? 'All done', est: false,
      segs: ts.map(t => t.status === 'completed' ? 'd' : t.status === 'in_progress' ? 'c' : 'o'),
      rows: ts.map((t, i) => ({ k: t.status === 'completed' ? 'd' : t.status === 'in_progress' ? 'c' : 'o', n: String(i + 1), t: t.text })) };
  }
  if (p) {
    const items = p.items ?? [];
    // The open step after the furthest done one; a step left open near the start is not where it is (owner 9 Dec).
    const lastDone = items.reduce((i, x, j) => (x.done ? j : i), -1);
    const after = items.findIndex((x, j) => j > lastDone && !x.done);
    const curIdx = after >= 0 ? after : items.findIndex(x => !x.done);
    return { kind: 'count', title: p.source === 'plan' ? 'Plan' : 'Progress', icon: 'steps', meta: '', n: p.done, of: p.total, cur: p.label, est: false,
      segs: items.length ? items.map((x, i) => x.done ? 'd' : i === curIdx && working ? 'c' : 'o') : Array.from({ length: Math.min(p.total, 41) }, (_, i) => i < p.done ? 'd' : i === p.done && working ? 'c' : 'o'),
      rows: items.map((x, i) => ({ k: x.done ? 'd' : i === curIdx ? 'c' : 'o', n: x.n, t: x.t, note: i === curIdx && working ? 'now' : '' })) };
  }
  // A test running with no plan of its own (owner 9 Dec): the panel is the run, counted (3 of 6 signups) and staged.
  const tst = s.pending.find(x => x.kind === 'job' && x.test && x.status && (x.status.count || x.status.stages?.length))?.status;
  if (tst) {
    const stg = tst.stages ?? [], curIdx = stg.findIndex(x => !x.done), c = tst.count;
    const n = c ? c.done : stg.filter(x => x.done).length, of = c ? c.total : stg.length;
    return { kind: 'count', title: 'Test run', icon: 'steps', meta: c ? `${c.done} of ${c.total}${c.unit ? ` ${c.unit}` : ''}` : '', n, of, cur: tst.now, est: false,
      segs: stg.length ? stg.map((x, i) => x.done ? 'd' : i === curIdx ? 'c' : 'o') : Array.from({ length: Math.min(of, 41) }, (_, i) => i < n ? 'd' : i === n ? 'c' : 'o'),
      rows: stg.map((x, i) => ({ k: x.done ? 'd' : i === curIdx ? 'c' : 'o', n: String(i + 1), t: x.t, note: i === curIdx ? 'now' : '' })) };
  }
  const st = s.summary?.steps ?? [];
  if (st.length) {
    const curIdx = st.findIndex(x => !x.done);
    const yours = s.state === 'ask';
    return { kind: 'count', title: 'Steps', icon: 'steps', meta: 'estimated', n: st.filter(x => x.done).length, of: st.length, cur: curIdx >= 0 ? st[curIdx].t : 'All done', est: true,
      segs: st.map((x, i) => x.done ? 'd' : i === curIdx ? (yours ? 'y' : working ? 'c' : 'o') : 'o'),
      rows: st.map((x, i) => ({ k: x.done ? 'd' : i === curIdx ? (yours ? 'y' : 'c') : 'o', n: String(i + 1), t: x.t, note: i === curIdx && yours ? 'you' : '' })) };
  }
  return { kind: 'none' };
}

/** Long lists fold the least useful first: early done rows to one line, far-ahead rows to "and N more". The current row always shows. */
export function foldRows(rows: Row[], keepDone = 3, ahead = 5): Row[] {
  const at = rows.findIndex(r => r.k === 'c');
  const cur = at >= 0 ? at : rows.findIndex(r => r.k !== 'd');
  if (cur < 0) return rows.length > keepDone + 1 ? [{ k: 'fold', n: `1–${rows.length}`, t: `${rows.length} done` }] : rows;
  const out: Row[] = [];
  const from = Math.max(0, cur - keepDone);
  if (from > 1) out.push({ k: 'fold', n: `${rows[0].n}–${rows[from - 1].n}`, t: `${from} done` }); else out.push(...rows.slice(0, from));
  out.push(...rows.slice(from, cur + 1 + ahead));
  const left = rows.length - (cur + 1 + ahead);
  if (left > 0) out.push({ k: 'more', n: '', t: `and ${left} more` });
  return out;
}


/** Which box is open in its terminal (owner 7 Dec: say plainly when it's a permission to answer in the Terminal tab). */
const promptBadge = (s: Session) => (s.choice ? 'Question for you' : /permission/i.test(s.status) ? 'Needs permission' : 'Waiting on you');
const BADGE: Record<string, string> = { stall: 'Stalled', work: 'Working', wait: 'Waiting', ready: 'Ready to close' };
export const badgeText = (s: Session, now = Date.now()) =>
  isFinished(s) ? 'Finished'
    : s.state === 'ask' ? (s.askKind === 'yourTurn' ? 'Your turn' : s.askKind === 'prompt' ? promptBadge(s) : 'Waiting on you')
      : stoppedShort(s) ? 'Stopped'
      : yourTurn(s) ? 'Your turn'
      : testJob(s) ? (testJob(s)!.test === 'ci' ? 'CI running' : 'Testing')
      : s.state === 'idle' ? (!s.lastText ? 'Not started' : settling(s) ? 'Working' : 'Just stopped') : BADGE[s.state];
export const badgeClass = (s: Session) => isFinished(s) ? 'fin' : yourTurn(s) || stoppedShort(s) ? 'ask' : s.state !== 'ask' && testJob(s) ? 'testing' : s.state === 'idle' && !!s.lastText && settling(s) ? 'work' : s.state;

export const roleLine = (s: Session) => `${s.role === 'lead' ? 'Overseer' : s.role === 'worker' ? 'Worker' : 'Solo'}${s.group ? ` · ${s.group}` : ''} · ${s.project}${s.owned ? '' : ' · in Ghostty'}`;

/** The card's state colour: your turn orange, problem red, finished green, testing yellow, working violet, waiting blue. */
export const toneOf = (s: Session): Tone => isFinished(s) ? 'fin' : stoppedShort(s) ? 'turn' : s.state === 'stall' ? 'problem' : (s.state === 'ask' || yourTurn(s)) ? 'turn' : testJob(s) ? 'testing' : s.state === 'work' || (s.state === 'idle' && !!s.lastText && settling(s)) ? 'busy' : s.state === 'wait' ? 'waiting' : '';


// ---------- read-only card parts, for the phone (owner 10 Dec) ----------

/** "For you" as the card shows it, without anything to type or press: what the session wants from the owner. */
export interface ForYouData { title: string; items: string[]; questions?: { q: string; options: { label: string; description: string }[] }[]; note?: string }
export function forYouOf(s: Session): ForYouData {
  const sum = s.summary;
  if (isFinished(s)) return { title: 'Left for you', items: receipt(s)!.left };
  if (s.state === 'ask' && s.askKind === 'prompt' && s.choice)
    return { title: s.choice.questions.length > 1 ? 'Questions for you' : 'Question for you', items: [], note: 'Answer on the Mac',
      questions: s.choice.questions.map(q => ({ q: q.question, options: q.options.map(o => ({ label: o.label, description: o.description })) })) };
  if (s.state === 'ask' && s.askKind === 'prompt') return { title: 'For you', items: [s.status || 'A permission or choice prompt is waiting'], note: 'Answer on the Mac' };
  if (s.state === 'ask') return { title: 'For you', note: 'Answer on the Mac',
    items: s.askKind === 'question' && s.questions.length ? s.questions.map(q => q.text) : sum?.forYou?.length ? sum.forYou : [sum?.needs || firstSentence(s.lastText || s.status)] };
  if (s.state === 'stall') return { title: 'For you', items: [sum?.next ? `Said it would ${sum.next.charAt(0).toLowerCase()}${sum.next.slice(1)}, then went quiet.` : 'Said it would carry on, then went quiet.'] };
  return { title: 'For you', items: sum?.forYou ?? [] };
}

/** The two panels under progress: Done / Found / What it did, and Next / Noted for later (no file paths). */
export interface PairData { left: { title: string; items: string[] }; right: { title: string; items?: string[]; text?: string } }
export function pairOf(s: Session, doing: string): PairData {
  const sum = s.summary, fin = isFinished(s);
  const left = fin ? { title: 'What it did', items: receipt(s)!.did } : sum?.findings?.length ? { title: 'Found', items: sum.findings } : { title: 'Done', items: sum?.done ?? [] };
  const right = fin ? { title: 'Noted for later', items: receipt(s)!.later.map(l => l.t) }
    : { title: 'Next', text: sum?.next || s.tasks.find(t => t.status === 'pending')?.text || (s.state === 'idle' || s.state === 'ready' ? 'Nothing planned' : doing ? `Now: ${doing}` : '—') };
  return { left, right };
}

/** The card's Details as label and value (and 'w' for a warning, 'g' for good); no folder. */
export function detailsOf(s: Session, now: number): [string, string, string?][] {
  const running = s.agents.filter(a => a.endedAt == null).length;
  return [
    ...(s.model ? [['model', s.model] as [string, string]] : []),
    ['helpers', s.agents.length ? `${s.agents.length}${running ? ` · ${running} running` : ''}` : 'none'],
    ...(s.branch ? [['branch', s.branch] as [string, string]] : []),
    ...(s.diff ? [['changes', `+${s.diff.added} −${s.diff.removed} · ${s.diff.files} files`] as [string, string]] : []),
    ...(s.pushed != null ? [['pushed', s.pushed ? 'yes' : 'no', s.pushed ? '' : 'w'] as [string, string, string]] : []),
    ...(s.lastTest ? [['tests', `${s.lastTest.passed.toLocaleString()} passed${s.lastTest.failed ? `, ${s.lastTest.failed} failed` : ''}`, s.lastTest.failed ? 'w' : 'g'] as [string, string, string]] : []),
    ...(s.ctxPct != null ? [['context', `${s.ctxPct}%`, s.ctxPct >= 100 ? 'w' : ''] as [string, string, string]] : []),
    ['in state', ago(now - s.since)],
    ...(s.weekPerHour != null && s.weekPerHour >= 0.05 ? [['usage', `${s.weekPerHour < 10 ? s.weekPerHour.toFixed(1) : Math.round(s.weekPerHour)}% of your week an hour`] as [string, string]] : []),
  ];
}
