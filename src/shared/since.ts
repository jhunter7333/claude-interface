// "Since you looked" (owner 8 Dec, option A): what changed on a card since the owner last opened or closed it.
import type { Session, SessionState } from './types';

export interface SeenMark { at: number; state: SessionState; waitsOn: string | null; done: string[]; progressDone: number; findings: number }

export function markOf(s: Session, at: number): SeenMark {
  return { at, state: s.state, waitsOn: s.waitsOn, done: [...(s.summary?.done ?? [])], progressDone: s.progress?.done ?? 0, findings: s.summary?.findings?.length ?? 0 };
}

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;

export function sinceText(m: SeenMark, s: Session): string | null {
  const parts: string[] = [];
  const tasks = s.progress ? s.progress.done - m.progressDone : (s.summary?.done ?? []).filter(d => !m.done.includes(d)).length;
  if (tasks > 0) parts.push(`${n(tasks, 'task', 'tasks')} done`);
  const found = (s.summary?.findings?.length ?? 0) - m.findings;
  if (found > 0) parts.push(n(found, 'new finding', 'new findings'));
  const moved = s.state !== m.state || (s.state === 'wait' && s.waitsOn !== m.waitsOn);
  if (moved && s.state === 'wait') parts.push(s.waitsOn ? `now waiting on ${s.waitsOn}` : 'now waiting');
  else if (moved && s.state === 'ask') parts.push('now needs you');
  else if (moved && s.state === 'ready') parts.push('finished');
  return parts.length ? parts.join(' · ') : null;
}
