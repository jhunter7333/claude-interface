import { test, expect } from 'vitest';
import { blank } from '../../src/main/state';
import { decideAway, isContinueAsk, isUsageLimit, mentionsProd, startMarks, type AwayState } from '../../src/main/away';
import type { Session } from '../../src/shared/types';

const AT = 10_000_000;
const mk = (id: string, x: Partial<Session> = {}): Session => ({ ...blank(id, 0), owned: true, tmuxName: `t-${id}`, turnActive: false, state: 'idle', lastEventAt: AT, ...x });
const st = (x: Partial<AwayState> = {}): AwayState => ({ kind: 'out', since: AT - 3_600_000, sent: [], start: {}, week: null, woke: {}, ...x });
const LIMIT = "You've hit your weekly limit · resets Oct 14 at 8am (Australia/Melbourne)";

test('wakes a session when the one it waits on finishes, once', () => {
  const a = mk('A', { state: 'wait', waitsOn: 'acme-repo-29' });
  const prev = [a, mk('X', { peerName: 'acme-repo-29', state: 'work', turnActive: true })];
  const now = [a, mk('X', { peerName: 'acme-repo-29', state: 'idle' })];
  expect(decideAway(prev, now, st(), AT, false)).toEqual([{ id: 'A', words: 'acme-repo-29 has finished. Carry on with your plan.', rule: 'wake' }]);
  expect(decideAway(prev, now, st({ woke: { A: ['acme-repo-29'] } }), AT, false)).toEqual([]);
});

test('an ended or closed peer counts as finished', () => {
  const a = mk('A', { state: 'wait', waitsOn: 'acme-repo-29' });
  const prev = [a, mk('X', { peerName: 'acme-repo-29', state: 'work', turnActive: true })];
  expect(decideAway(prev, [a, mk('X', { peerName: 'acme-repo-29', ended: true, state: 'idle' })], st(), AT, false)).toHaveLength(1);
  expect(decideAway(prev, [a, mk('X', { peerName: 'acme-repo-29', closedAt: AT, state: 'idle' })], st(), AT, false)).toHaveLength(1);
  expect(decideAway(prev, [a], st(), AT, false)).toHaveLength(1); // gone from the board
});

test('a peer still working wakes nobody', () => {
  const a = mk('A', { state: 'wait', waitsOn: 'acme-repo-29' });
  const x = mk('X', { peerName: 'acme-repo-29', state: 'work', turnActive: true });
  expect(decideAway([a, x], [a, x], st(), AT, false)).toEqual([]);
});

test('nudges a stopped promise after 10 minutes', () => {
  const quiet = (ago: number) => mk('A', { promised: true, state: 'stall', lastEventAt: AT - ago });
  expect(decideAway([quiet(600_001)], [quiet(600_001)], st(), AT, false)).toEqual([{ id: 'A', words: 'Carry on.', rule: 'promise' }]);
  expect(decideAway([quiet(599_000)], [quiet(599_000)], st(), AT, false)).toEqual([]);
});

test('resumes after the usage limit resets', () => {
  const a = mk('A', { lastText: LIMIT, state: 'idle' });
  expect(decideAway([a], [a], st(), AT, true)).toEqual([{ id: 'A', words: 'Carry on.', rule: 'reset' }]);
  expect(decideAway([a], [a], st(), AT, false)).toEqual([]);
});

test('says yes to a plain shall-I-continue', () => {
  const a = mk('A', { state: 'ask', askKind: 'yourTurn', lastText: 'Task 4 done. Shall I continue?' });
  expect(decideAway([a], [a], st(), AT, false)).toEqual([{ id: 'A', words: 'Yes, continue.', rule: 'continue' }]);
});

test('isContinueAsk only takes plain permission to keep going', () => {
  for (const t of ['Shall I continue?', 'Want me to carry on?', 'Should I keep going with task 5?', 'Tests pass. Shall I proceed?']) expect(isContinueAsk(t)).toBe(true);
  for (const t of ['Continue, or switch to plan B?', 'Shall I continue or stop here?', '1. Continue 2. Stop\nShall I continue?', 'Shall I spend $40 on the run?', 'Should I push to production?', 'Shall I continue? It will delete the old rows.', 'What next?'])
    expect(isContinueAsk(t)).toBe(false);
});

test('isUsageLimit knows the real limit messages and not the spend limit', () => {
  expect(isUsageLimit(LIMIT)).toBe(true);
  expect(isUsageLimit("You've hit your session limit · resets 3pm (Australia/Melbourne)")).toBe(true);
  expect(isUsageLimit('Claude AI usage limit reached|1765000000')).toBe(true);
  expect(isUsageLimit("You've hit your monthly spend limit · raise it at https://claude.ai/settings/usage")).toBe(false);
  expect(isUsageLimit('All done.')).toBe(false);
});

test('never messages a prompt, a question, a choice, an outside session, production, or past the cap', () => {
  const ask = 'Task 4 done. Shall I continue?';
  const cases: Partial<Session>[] = [
    { state: 'ask', askKind: 'prompt', lastText: ask },
    { state: 'ask', askKind: 'question', lastText: ask },
    { state: 'ask', askKind: 'yourTurn', lastText: ask, choice: { questions: [] } as any },
    { state: 'ask', askKind: 'yourTurn', lastText: ask, owned: false },
    { state: 'ask', askKind: 'yourTurn', lastText: ask, tmuxName: null },
    { state: 'ask', askKind: 'yourTurn', lastText: ask, summary: { about: 'Promote to production', headline: '', done: [], next: '', needs: '', at: 0, source: 'haiku' } },
  ];
  for (const c of cases) { const a = mk('A', c); expect(decideAway([a], [a], st(), AT, false)).toEqual([]); }
  const a = mk('A', { state: 'ask', askKind: 'yourTurn', lastText: ask });
  const sent = [1, 2, 3].map(i => ({ at: AT - i, id: 'A', name: 'A', words: 'Carry on.', rule: 'promise' as const }));
  expect(decideAway([a], [a], st({ sent }), AT, false)).toEqual([]);
});

test('a prompt on screen wins over a wake', () => {
  const a = mk('A', { state: 'ask', askKind: 'prompt', waitsOn: 'acme-repo-29' });
  const prev = [a, mk('X', { peerName: 'acme-repo-29', state: 'work', turnActive: true })];
  expect(decideAway(prev, [a, mk('X', { peerName: 'acme-repo-29', state: 'idle' })], st(), AT, false)).toEqual([]);
});

test('mentionsProd reads the last message and the summary, by whole word', () => {
  expect(mentionsProd(mk('A', { lastText: 'Ready to deploy to prod.' }))).toBe(true);
  expect(mentionsProd(mk('A', { lastText: 'The product page is done.' }))).toBe(false);
});

test('startMarks keeps state, done items, plan progress and findings', () => {
  const m = startMarks([mk('A', { state: 'work', progress: { done: 3, total: 9, label: '', source: 'plan', since: 0 }, summary: { about: '', headline: '', done: ['a'], next: '', needs: '', at: 0, source: 'haiku', findings: ['f'] } })]);
  expect(m.A).toEqual({ state: 'work', done: ['a'], progress: { done: 3, total: 9 }, findings: 1 });
});

test('waits two minutes after a send before sending that session anything again', () => {
  const a = mk('A', { promised: true, state: 'stall', lastEventAt: AT - 700_000 });
  const sent = [{ at: AT - 60_000, id: 'A', name: 'A', words: 'Carry on.', rule: 'promise' as const }];
  expect(decideAway([a], [a], st({ sent }), AT, false)).toEqual([]);
  expect(decideAway([a], [a], st({ sent: [{ ...sent[0], at: AT - 121_000 }] }), AT, false)).toHaveLength(1);
});

test('sleep mode restarts a session stopped by Esc partway through its list, after 10 quiet minutes (owner 10 Dec: nothing ran overnight)', () => {
  const stopped = (x: Partial<Session>) => mk('A', { interrupted: true, state: 'idle', lastEventAt: AT - 600_001, ...x });
  const left = { done: 5, total: 13, label: 'Tracker bug', at: AT } as any;
  expect(decideAway([], [stopped({ progress: left })], st(), AT, false)).toEqual([{ id: 'A', words: 'Carry on.', rule: 'interrupted' }]);
  expect(decideAway([], [stopped({ progress: left, lastEventAt: AT - 60_000 })], st(), AT, false)).toEqual([]); // not quiet long enough
  expect(decideAway([], [stopped({ progress: { ...left, done: 13 } })], st(), AT, false)).toEqual([]); // nothing left to do
  expect(decideAway([], [stopped({ progress: null, lastText: 'All pass.' })], st(), AT, false)).toEqual([]); // no list, no plan
  expect(decideAway([], [stopped({ progress: null, lastText: 'All pass. Committing option 2 and moving to the tracker bug:' })], st(), AT, false)).toEqual([{ id: 'A', words: 'Carry on.', rule: 'interrupted' }]);
});
