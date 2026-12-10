import { test, expect } from 'vitest';
import { blank } from '../../src/main/state';
import { buildReport } from '../../src/main/report';
import type { AwayState } from '../../src/main/away';
import type { Session, Summary } from '../../src/shared/types';

const sum = (x: Partial<Summary>): Summary => ({ about: '', headline: '', done: [], next: '', needs: '', at: 0, source: 'haiku', ...x });
const mk = (id: string, x: Partial<Session> = {}): Session => ({ ...blank(id, 0), name: id.toUpperCase(), state: 'idle', ...x });
const plan = (done: number, total: number) => ({ done, total, label: '', source: 'plan' as const, since: 0 });
const st = (x: Partial<AwayState> = {}): AwayState => ({ kind: 'sleep', since: 100, sent: [], start: {}, week: 20, woke: {}, ...x });

test('done lists only what is new since leaving, with plan steps gained', () => {
  const s = st({ start: { a: { state: 'work', done: ['old'], progress: { done: 3, total: 9 }, findings: 0 } } });
  const r = buildReport(s, [mk('a', { state: 'work', summary: sum({ done: ['old', 'new one'] }), progress: plan(5, 9) })], 900, 31);
  expect(r.done).toEqual([{ id: 'a', name: 'A', items: ['new one'], gained: 2, finished: false }]);
  expect(r.left).toEqual([{ id: 'a', name: 'A', done: 5, total: 9 }]);
  expect(r).toMatchObject({ kind: 'sleep', since: 100, until: 900, week: { from: 20, to: 31 } });
});

test('a session that finished while away is marked finished; one with nothing new is left out', () => {
  const s = st({ start: { a: { state: 'work', done: [], progress: null, findings: 0 }, b: { state: 'idle', done: ['x'], progress: null, findings: 0 } } });
  const r = buildReport(s, [mk('a', { state: 'ready' }), mk('b', { summary: sum({ done: ['x'] }) })], 900, null);
  expect(r.done).toEqual([{ id: 'a', name: 'A', items: [], gained: 0, finished: true }]);
});

test('a session started while away shows all its done items', () => {
  const r = buildReport(st(), [mk('n', { summary: sum({ done: ['one', 'two'] }) })], 900, null);
  expect(r.done[0]).toMatchObject({ id: 'n', items: ['one', 'two'] });
});

test('needs lists sessions asking, with their question or what they need', () => {
  const r = buildReport(st(), [mk('q', { state: 'ask', questions: [{ text: 'Which plan?', choices: [] }] }), mk('w', { state: 'ask', summary: sum({ needs: 'Say go' }) })], 900, null);
  expect(r.needs).toEqual([{ id: 'q', name: 'Q', what: 'Which plan?' }, { id: 'w', name: 'W', what: 'Say go' }]);
});

test('closed and ended sessions are not listed as left or needing you', () => {
  const r = buildReport(st(), [mk('c', { state: 'ask', closedAt: 5, progress: plan(1, 4) }), mk('e', { state: 'ask', ended: true })], 900, null);
  expect(r.needs).toEqual([]); expect(r.left).toEqual([]);
});
