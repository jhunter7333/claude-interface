import { displayName } from '../shared/names';
import type { Session } from '../shared/types';
import { isFinished } from './status';

// The left column's Recent, reworked (owner 7 Dec: "I don't really care when things start working"):
//  Right now — one line per busy session saying what it is doing, updated in place;
//  Lately    — only things that happened (a step done, a push, test results, a finding, a question), never state flips.

const who = (s: Session) => displayName(s);
const live = (s: Session) => !s.closedAt && !s.ended;
const firstSentence = (t: string) => (t.replace(/\*\*|`/g, '').trim().split(/(?<=[.!?])\s|\n/)[0] || '').slice(0, 140);

/** What Claude Code's spinner would say: the active task's doing text, else the current tool (owner 7 Dec). */
export function doingText(s: Session): string {
  if (s.state !== 'work' && !s.turnActive) return '';
  const t = s.tasks.find(x => x.status === 'in_progress');
  const d = t?.doing || s.activity || '';
  return d ? d.charAt(0).toUpperCase() + d.slice(1) : '';
}

export interface NowLine { id: string; who: string; what: string; detail: string; tone: string }

/** What each working or waiting session is doing right now. */
export function nowLines(sessions: Session[]): NowLine[] {
  return sessions.filter(s => live(s) && (s.state === 'work' || s.state === 'wait')).map(s => {
    const job = s.pending.find(p => p.kind === 'job' && p.test);
    if (job) {
      const pr = job.progress ?? {};
      const detail = [pr.total ? `${pr.done ?? 0}/${pr.total}` : '', pr.failed ? `${pr.failed} failed` : ''].filter(Boolean).join(' · ');
      return { id: s.id, who: who(s), what: `${job.test === 'ci' ? 'CI' : 'Testing'}: ${job.label}`, detail, tone: pr.failed ? 'bad' : 'testing' };
    }
    if (s.state === 'wait') return { id: s.id, who: who(s), what: s.waitsOn ? `Waiting: ${s.waitsOn}` : 'Waiting', detail: '', tone: 'waiting' };
    const p = s.progress;
    const what = firstSentence(s.summary?.now || s.summary?.headline || '') || s.activity || firstSentence(s.status) || 'Working';
    const doing = doingText(s);
    const detail = [doing.toLowerCase() === what.toLowerCase() ? '' : doing, p && p.total && p.source !== 'tasks' ? `step ${p.done} of ${p.total}` : ''].filter(Boolean).join(' · ');
    return { id: s.id, who: who(s), what, detail, tone: 'busy' };
  });
}

/** Things that happened between two snapshots, newest-first order not implied: one line each. */
export function milestones(before: Session[], after: Session[]): string[] {
  const prev = new Map(before.map(s => [s.id, s]));
  const byTmux = new Map(before.filter(s => s.tmuxName).map(s => [s.tmuxName!, s]));
  const out: string[] = [];
  for (const s of after) {
    const p = prev.get(s.id) ?? (s.tmuxName ? byTmux.get(s.tmuxName) : undefined);
    if (!p || !live(s)) continue; // a session appearing is not news
    const n = who(s);
    if (s.progress && p.progress && s.progress.done > p.progress.done && s.progress.total) out.push(`${n} finished step ${s.progress.done} of ${s.progress.total}`);
    if (s.pushed === true && p.pushed === false) out.push(`${n} pushed${s.branch ? ` ${s.branch}` : ''}`);
    const t = s.lastTest, pt = p.lastTest;
    if (t && (!pt || t.passed !== pt.passed || t.failed !== pt.failed)) out.push(`${n} tests: ${t.failed ? `${t.failed.toLocaleString('en-US')} failed` : `${t.passed.toLocaleString('en-US')} passed`}`);
    const seen = new Set(p.summary?.findings ?? []);
    const found = (s.summary?.findings ?? []).find(f => !seen.has(f));
    if (found && p.summary) out.push(`${n} found: ${firstSentence(found)}`);
    if (s.state === 'ask' && p.state !== 'ask') {
      const q = s.askKind === 'prompt' ? (s.choice ? firstSentence(s.choice.questions[0].question) : 'a permission prompt in its terminal') : firstSentence(s.questions[0]?.text || s.summary?.forYou?.[0] || s.summary?.needs || '') || 'your turn';
      out.push(`${n} asked you: ${q}`);
    }
    if (s.state === 'stall' && p.state !== 'stall') out.push(`${n} went quiet`);
    if (isFinished(s) && !isFinished(p)) out.push(`${n} finished`);
  }
  return out;
}
