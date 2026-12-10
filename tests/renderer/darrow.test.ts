import { test, expect } from 'vitest';
import { darrowLine, stateChanges } from '../../src/renderer/components/DarrowColumn';
import type { Session } from '../../src/shared/types';

const mk = (id: string, state: Session['state'], extra: Partial<Session> = {}) => ({ id, name: id, state, askKind: state === 'ask' ? 'question' : null, closedAt: null, pending: [], agents: [], turnActive: state === 'work', ...extra }) as Session;

test('the brief is short and plain, by real session names (owner 7 Dec: not acme-repo-29): who needs you, who is working, who is waiting', () => {
  expect(darrowLine([mk('a', 'ask'), mk('b', 'ask'), mk('c', 'ask'), mk('d', 'stall'), mk('e', 'work')])).toBe('a, b, c and 1 more need you. e is working.');
  expect(darrowLine([mk('a', 'ask'), mk('b', 'wait')])).toBe('a needs you. b is waiting.');
  expect(darrowLine([mk('a', 'work')])).toBe('Nothing needs you. a is working.');
  const door = mk('d', 'work', { name: 'Acme One Door Part 2', peerName: 'DOOR2', summary: { now: 'Fix is on dev (676d23989a).' } as any });
  expect(darrowLine([mk('s', 'ask', { name: 'Skins tab' }), door, mk('o', 'work', { peerName: 'OTHERS' }), mk('x', 'work'), mk('y', 'work')]))
    .toBe('Skins tab needs you. Acme One Door Part 2, o, x and 1 more are working.');
  expect(darrowLine([])).toBe('No sessions yet.');
});

test('state changes between snapshots become log lines', () => {
  const before = [mk('Fixer', 'work'), mk('Docs', 'work')];
  const after = [mk('Fixer', 'ask'), mk('Docs', 'work'), mk('New', 'work')];
  expect(stateChanges(before, after)).toEqual(['Fixer needs you', 'New started']);
  expect(stateChanges(after, [mk('Fixer', 'ask', { askKind: 'yourTurn' }), mk('Docs', 'ready')])).toEqual(['Fixer: your turn', 'Docs is ready to close']);
});

test('a placeholder swapping to its real id is not a second start', () => {
  const before = [mk('pending:probe', 'ask', { name: 'Probe', tmuxName: 'probe', askKind: 'yourTurn' })];
  const after = [mk('real-1', 'ask', { name: 'Probe', tmuxName: 'probe', askKind: 'yourTurn' })];
  expect(stateChanges(before, after)).toEqual([]);
});

test('ended sessions are not counted (owner 6 Dec: said 16 need you, 7 shown)', () => {
  expect(darrowLine([mk('a', 'ask'), mk('b', 'ask', { ended: true })])).toBe('a needs you.');
});

test('working and waiting are counted together', () => {
  expect(darrowLine([mk('a', 'ask'), mk('b', 'work'), mk('c', 'work'), mk('d', 'work'), mk('e', 'wait'), mk('f', 'wait'), mk('g', 'idle')])).toBe('a needs you. b, c and d are working. e and f are waiting.');
});

test('the counts line uses the same "needs you" as the Needs you list: your-turn sessions count, and not as waiting (owner 7 Dec)', () => {
  const yours = mk('y', 'idle', { turnActive: false, pending: [], summary: { forYou: ['Say go'] } as any });
  const yours2 = mk('z', 'idle', { turnActive: false, pending: [], summary: { forYou: ['Pick one'] } as any });
  expect(darrowLine([yours, yours2, mk('w', 'work', { pending: [] }), mk('v', 'wait', { pending: [] })])).toBe('y and z need you. w is working. v is waiting.');
});

test('Needs you tells a question box from a permission prompt (owner 7 Dec)', async () => {
  const { askText } = await import('../../src/renderer/components/DarrowColumn');
  const { blank } = await import('../../src/main/state');
  const q = { ...blank('a', 0), state: 'ask' as const, askKind: 'prompt' as const, choice: { at: 0, questions: [{ question: 'Which store rule?', header: 'Rule', multi: false, options: [] }] } };
  expect(askText(q)).toBe('question: Which store rule?');
  expect(askText({ ...q, choice: null })).toBe('permission prompt: answer in the Terminal tab');
});

test('a Stopped session in Needs you says why it stopped, not its last words', async () => {
  const { askText } = await import('../../src/renderer/components/DarrowColumn');
  const s = mk('DOOR2', 'idle', { interrupted: true, lastText: 'All pass. Moving to the tracker bug:', questions: [], since: 0, progress: { done: 5, total: 13, label: 'x', at: 0 } as any });
  expect(askText(s)).toBe('Stopped by Esc · 8 of 13 tasks left');
});
