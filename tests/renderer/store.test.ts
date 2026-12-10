import { test, expect } from 'vitest';
import { sections } from '../../src/renderer/store';
import type { Session } from '../../src/shared/types';
import { P2 } from './p2';

const mk = (id: string, state: Session['state'], since: number, extra: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: id,
  state, askKind: state === 'ask' ? 'question' : null, since, status: '', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: false, lastEventAt: 0,
  checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...extra,
});

const S = [
  mk('w1', 'work', 1), mk('st', 'stall', 5), mk('a-new', 'ask', 9), mk('a-old', 'ask', 2),
  mk('r1', 'ready', 1), mk('bl', 'wait', 1),
  mk('lead', 'work', 1, { group: 'Build team', lead: true }), mk('wk', 'ask', 1, { group: 'Build team' }),
  mk('gone', 'ready', 1, { closedAt: 100 }),
];

test('needs you (the left-column list) = asks then stalls, longest waiting first, team members included (review I2)', () => {
  expect(sections(S).needs.map(s => s.id)).toEqual(['wk', 'a-old', 'a-new', 'st']);
});
test('groups keep their lead apart from members', () => {
  const g = sections(S).groups;
  expect(g).toHaveLength(1);
  expect(g[0].name).toBe('Build team');
  expect(g[0].lead?.id).toBe('lead');
  expect(g[0].members.map(s => s.id)).toEqual(['wk']); // an asking member stays in its team; its card changes in place
});
test('other = every open solo session, asking ones included, by name so cards never jump (owner 6 Dec)', () => {
  expect(sections(S).other.map(s => s.id)).toEqual(['a-new', 'a-old', 'bl', 'r1', 'st', 'w1']);
});
test('closed sessions are listed separately', () => {
  expect(sections(S).closed.map(s => s.id)).toEqual(['gone']);
});

test('ended sessions leave the board for Closed today', () => {
  const s = sections([mk('live', 'work', 1), mk('gone', 'ready', 1, { ended: true })]);
  expect(s.other.map(x => x.id)).toEqual(['live']);
  expect(s.closed.map(x => x.id)).toEqual(['gone']);
});

test('a state change never reorders cards', () => {
  const before = sections([mk('Beta', 'work', 1), mk('alpha', 'idle', 1), mk('Gamma', 'wait', 1)]).other.map(x => x.id);
  const after = sections([mk('Beta', 'ask', 50), mk('alpha', 'work', 60), mk('Gamma', 'idle', 70)]).other.map(x => x.id);
  expect(before).toEqual(['alpha', 'Beta', 'Gamma']);
  expect(after).toEqual(before);
  expect(sections([mk('i', 'idle', 1), mk('a', 'ask', 1)]).needs.map(x => x.id)).toEqual(['a']);
});
test('team progress sums its members tasks', () => {
  const p = (done: number, total: number) => ({ done, total, label: 'x', source: 'tasks' as const, since: 0 });
  const g = sections([mk('L', 'work', 1, { group: 'T', lead: true, progress: p(1, 4) }), mk('W', 'work', 1, { group: 'T', progress: p(3, 5) }), mk('V', 'work', 1, { group: 'T' })]).groups[0];
  expect(g.progress).toEqual({ done: 4, total: 9 });
});
