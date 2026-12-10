// The decisions pile (owner 10 Dec): one JSON file per question under <root>/{open,answered}/, written by `decide`
// (bin/decide.cjs). The app reads the open ones, shows them, and writes answers into the same files.
// Unparsable files are skipped, never fatal. Pure apart from the file reads and the answer write.
import { existsSync, linkSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Decision, DecisionAnswer, DecisionCounts, DecisionsSnapshot, DecisionView, Session } from '../shared/types';
import { displayName } from '../shared/names';

export type NameMap = Record<string, { name: string; live: boolean }>;
const DAY = 24 * 3_600_000;
export const MAX_ANSWER = 2000;

function readDir(dir: string): Decision[] {
  let names: string[] = [];
  try { names = readdirSync(dir); } catch { return []; }
  const out: Decision[] = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try {
      const d = JSON.parse(readFileSync(join(dir, n), 'utf8'));
      if (d && typeof d === 'object' && typeof d.id === 'string' && typeof d.question === 'string' && Array.isArray(d.askers)) out.push(d as Decision);
    } catch { /* skipped */ }
  }
  return out;
}
export const readOpen = (root: string): Decision[] => readDir(join(root, 'open')).filter(d => d.action !== 'logged');
export const readAnswered = (root: string): Decision[] => readDir(join(root, 'answered'));

export function decisionCounts(items: Decision[], now: number): DecisionCounts {
  return {
    open: items.length,
    wentAhead: items.filter(d => d.action === 'went-ahead').length,
    skipped: items.filter(d => d.action === 'skipped').length,
    stale: items.filter(d => now - d.askedAt > DAY).length,
    oldestAt: items.length ? Math.min(...items.map(d => d.askedAt)) : null,
  };
}

export function toView(d: Decision, names: NameMap): DecisionView {
  const by: string[] = [];
  for (const a of d.askers) {
    const n = a.sessionId ? names[a.sessionId]?.name : '';
    const label = n || `${basename(a.cwd || '') || 'session'}${a.branch ? ` (${a.branch})` : ''}`;
    if (!by.includes(label)) by.push(label);
  }
  return { id: d.id, topic: d.topic, question: d.question, recommend: d.recommend, options: d.options, action: d.action, lasting: d.lasting,
    ...(d.why ? { why: d.why } : {}), ...(d.cost ? { cost: d.cost } : {}), ...(d.undo ? { undo: d.undo } : {}), askedBy: by, askedAt: d.askedAt,
    ...(d.askers[0]?.cwd ? { repo: basename(d.askers[0].cwd) } : {}) };
}

/** Session id → the board's name and whether it is still open. */
export function namesMap(sessions: Session[]): NameMap {
  const out: NameMap = {};
  for (const s of sessions) out[s.id] = { name: displayName(s), live: !s.closedAt && !s.ended };
  return out;
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

export function readDecisions(root: string, names: NameMap, now: number): DecisionsSnapshot {
  const open = readOpen(root).sort((a, b) => a.askedAt - b.askedAt);
  const today = readAnswered(root).filter(d => d.answer && sameDay(d.answer.at, now));
  return { counts: decisionCounts(open, now), items: open.map(d => toView(d, names)), answeredToday: { count: today.length, rules: today.filter(d => d.answer!.rule).length } };
}

/** The first answer wins: the hard link fails if answered/<id>.json already exists. */
export function answerDecision(root: string, id: string, a: DecisionAnswer & { via: 'app' | 'phone' }, now: number): { ok: true } | { ok: false; reason: 'gone' | 'bad' } {
  const text = typeof a.text === 'string' ? a.text.trim() : '';
  if (!/^[\w-]{1,40}$/.test(id) || !text || text.length > MAX_ANSWER) return { ok: false, reason: 'bad' };
  let item: Decision;
  try { item = JSON.parse(readFileSync(join(root, 'open', `${id}.json`), 'utf8')); } catch { return { ok: false, reason: 'gone' }; }
  const dir = join(root, 'answered');
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `${id}.${process.pid}.app.tmp`);
  writeFileSync(tmp, JSON.stringify({ ...item, answer: { text, at: now, via: a.via, rule: !!a.rule, ruleAdded: false, undo: !!a.undo, delivered: [] } }, null, 2));
  try { linkSync(tmp, join(dir, `${id}.json`)); }
  catch (e: any) { try { unlinkSync(tmp); } catch { /* */ } if (e?.code === 'EEXIST') return { ok: false, reason: 'gone' }; throw e; }
  try { unlinkSync(tmp); } catch { /* */ }
  try { unlinkSync(join(root, 'open', `${id}.json`)); } catch { /* */ }
  return { ok: true };
}

export const hasAnswered = (root: string, id: string) => existsSync(join(root, 'answered', `${id}.json`));
