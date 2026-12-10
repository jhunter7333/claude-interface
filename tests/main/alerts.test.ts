import { test, expect } from 'vitest';
import { alertsFor, usageAlert, gate, type Alert } from '../../src/main/alerts';
import type { Session } from '../../src/shared/types';
import { P2 } from '../renderer/p2';

const mk = (id: string, x: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: `t-${id}`, state: 'work', askKind: null, since: 0, status: '', phase: null,
  questions: [], waitsOn: null, branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...x,
});
const NOW = 10 * 60_000 + 5_000;
const working = (id: string) => mk(id, { state: 'work', turnActive: true });
const one = (prev: Session, next: Session) => alertsFor([prev], [next], NOW);

test('Mac alerts (10 Dec): a question box tells you what it asks', () => {
  const out = one(working('DOOR2'), mk('DOOR2', { state: 'ask', askKind: 'question', turnActive: true, questions: [{ text: 'Which wording, 1 or 2?', choices: [] }] }));
  expect(out).toEqual([{ id: 'DOOR2', kind: 'ask', title: 'DOOR2', body: 'Asks: Which wording, 1 or 2?', quiet: false }]);
});

test('Mac alerts (10 Dec): a permission prompt says a prompt is open', () => {
  const out = one(working('A'), mk('A', { state: 'ask', askKind: 'prompt', turnActive: true, questions: [{ text: 'Run npm test?', choices: [] }] }));
  expect(out[0]).toMatchObject({ kind: 'ask', body: 'Has a prompt open: Run npm test?' });
});

test('Mac alerts (10 Dec): your turn', () => {
  const out = one(working('Client corrections'), mk('Client corrections', { state: 'idle', turnActive: false, since: 0, lastText: 'Done the first half.', summary: { forYou: ['Pick a colour'], at: 1 } as any }));
  expect(out).toEqual([{ id: 'Client corrections', kind: 'turn', title: 'Client corrections', body: 'Your turn · Pick a colour', quiet: false }]);
});

test('Mac alerts (10 Dec): stopped short says why', () => {
  const out = one(working('DOOR2'), mk('DOOR2', { state: 'idle', turnActive: false, interrupted: true, progress: { done: 5, total: 13, label: 'x', source: 'tasks', since: 0 }, summary: { at: 1 } as any }));
  expect(out[0]).toMatchObject({ kind: 'stopped', body: 'Stopped by Esc · 8 of 13 tasks left' });
});

test('Mac alerts (10 Dec): stalled mid-step says how long it has been quiet', () => {
  const out = one(working('OTHERS'), mk('OTHERS', { state: 'stall', turnActive: true, lastEventAt: 0 }));
  expect(out[0]).toMatchObject({ kind: 'stall', title: 'OTHERS', body: 'Quiet mid-step for 10 min' });
});

test('Mac alerts (10 Dec): finished is a quiet alert', () => {
  const out = one(working('PARTNERS'), mk('PARTNERS', { state: 'idle', turnActive: false, summary: { at: 1, finished: { did: ['x'], left: [], later: [] } } as any }));
  expect(out).toEqual([{ id: 'PARTNERS', kind: 'finished', title: 'PARTNERS', body: 'Finished', quiet: true }]);
});

test('Mac alerts (10 Dec): only on the change, never on every snapshot, and never for closed sessions', () => {
  const asking = mk('A', { state: 'ask', askKind: 'question', questions: [{ text: 'Go?', choices: [] }] });
  expect(alertsFor([asking], [asking], NOW)).toEqual([]);
  expect(alertsFor([working('A')], [working('A')], NOW)).toEqual([]);
  expect(alertsFor([working('A')], [{ ...asking, closedAt: 1 }], NOW)).toEqual([]);
  expect(alertsFor([working('A')], [{ ...asking, ended: true }], NOW)).toEqual([]);
});

test('Mac alerts (10 Dec): a session that is new on the board alerts if it arrives needing you', () => {
  const asking = mk('B', { state: 'ask', askKind: 'question', questions: [{ text: 'Go?', choices: [] }] });
  expect(alertsFor([], [asking], NOW).map(a => a.kind)).toEqual(['ask']);
});

test('Mac alerts (10 Dec): the title is the card name, not Claude Code\'s own', () => {
  const out = one(working('x'), mk('x', { name: 'acme-repo-0d', titled: true, summary: { short: 'Signup Speed', at: 1 } as any, state: 'ask', askKind: 'question', questions: [{ text: 'Go?', choices: [] }] }));
  expect(out[0].title).toBe('Signup Speed');
});

test('Mac alerts (10 Dec): usage runs out within an hour', () => {
  const now = new Date(2026, 11, 10, 2, 15).getTime();
  const f = { runsOutAt: new Date(2026, 11, 10, 3, 0).getTime(), resetsAt: new Date(2026, 11, 10, 5, 0).getTime(), lasts: false };
  expect(usageAlert(f, now)).toEqual({ id: 'usage', kind: 'usage', title: 'Usage', body: 'Runs out about 3:00 am, resets 5:00 am', quiet: false });
  expect(usageAlert({ ...f, runsOutAt: now + 2 * 3_600_000 }, now)).toBeNull();
  expect(usageAlert({ ...f, lasts: true }, now)).toBeNull();
  expect(usageAlert(null, now)).toBeNull();
});

const a = (id: string, kind: Alert['kind']): Alert => ({ id, kind, title: id, body: kind, quiet: kind === 'finished' });

test('Mac alerts (10 Dec): don\'t repeat the same alert for a session within 2 minutes', () => {
  const mem = new Map();
  const opts = (now: number) => ({ level: 'needs' as const, now, mem, viewing: () => false });
  expect(gate([a('A', 'ask')], opts(0))).toHaveLength(1);
  expect(gate([a('A', 'ask')], opts(60_000))).toHaveLength(0); // flicked away and back within 2 min
  expect(gate([a('A', 'turn')], opts(70_000))).toHaveLength(1); // a different state does send
  expect(gate([a('A', 'turn')], opts(70_000 + 120_000))).toHaveLength(1); // the same one again after 2 min
  expect(gate([a('B', 'ask')], opts(61_000))).toHaveLength(1); // other sessions are separate
});

test('Mac alerts (10 Dec): the Alerts setting: off, needs you only, everything', () => {
  const all = [a('A', 'ask'), a('B', 'finished'), a('usage', 'usage')];
  const run = (level: 'off' | 'needs' | 'all') => gate(all, { level, now: 0, mem: new Map(), viewing: () => false }).map(x => x.kind);
  expect(run('off')).toEqual([]);
  expect(run('needs')).toEqual(['ask', 'usage']);
  expect(run('all')).toEqual(['ask', 'finished', 'usage']);
});

test('Mac alerts (10 Dec): quiet while you are looking at that session', () => {
  const mem = new Map();
  expect(gate([a('A', 'ask'), a('B', 'ask')], { level: 'needs', now: 0, mem, viewing: id => id === 'A' })).toEqual([a('B', 'ask')]);
});

import { AlertWatcher } from '../../src/main/alerts';
const snap = (sessions: Session[], forecast?: any) => ({ sessions, limits: { fiveHour: null, sevenDay: null }, at: 0, forecast });
const asking = (id: string) => mk(id, { state: 'ask', askKind: 'question', questions: [{ text: 'Go?', choices: [] }] });

test('Mac alerts (10 Dec): a restart never alerts for sessions that were already waiting', () => {
  const w = new AlertWatcher({ startedAt: 0, level: () => 'needs', viewing: () => false });
  expect(w.step(snap([asking('A')]), 1_000)).toEqual([]);
  expect(w.step(snap([asking('A'), working('B')]), 30_000)).toEqual([]);
  expect(w.step(snap([asking('A'), asking('B')]), 30_500)).toEqual([]); // still the quiet first minute: only learns
  expect(w.step(snap([asking('A'), working('B')]), 61_000)).toEqual([]);
  expect(w.step(snap([asking('A'), asking('B')]), 62_000).map(x => x.id)).toEqual(['B']);
});

test('Mac alerts (10 Dec): usage alerts once as it enters the last hour, again only after it left it', () => {
  const w = new AlertWatcher({ startedAt: 0, level: () => 'needs', viewing: () => false });
  const t0 = 120_000, soon = { runsOutAt: t0 + 30 * 60_000, resetsAt: t0 + 3 * 3_600_000, lasts: false };
  w.step(snap([]), 100_000);
  expect(w.step(snap([], soon), t0).map(x => x.kind)).toEqual(['usage']);
  expect(w.step(snap([], soon), t0 + 5 * 60_000)).toEqual([]);
  expect(w.step(snap([], { ...soon, lasts: true }), t0 + 6 * 60_000)).toEqual([]);
  expect(w.step(snap([], soon), t0 + 7 * 60_000).map(x => x.kind)).toEqual(['usage']);
});

test('Mac alerts (10 Dec): the setting is read at each change', () => {
  let level: 'off' | 'needs' = 'off';
  const w = new AlertWatcher({ startedAt: 0, level: () => level, viewing: () => false });
  w.step(snap([working('A')]), 61_000);
  expect(w.step(snap([asking('A')]), 62_000)).toEqual([]);
  level = 'needs';
  w.step(snap([working('A')]), 63_000);
  expect(w.step(snap([asking('A')]), 64_000)).toHaveLength(1);
});
