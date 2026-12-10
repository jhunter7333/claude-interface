import { test, expect } from 'vitest';
import { nowLines, milestones } from '../../src/renderer/recent';
import type { Session } from '../../src/shared/types';

const mk = (x: Partial<Session> = {}): Session => ({
  id: 's1', name: 'DOOR2', kind: 'Build', project: 'backend', cwd: '/p', group: null, lead: false, owned: true, tmuxName: 's1',
  state: 'work', askKind: null, since: 0, status: 'Working', phase: null, questions: [], waitsOn: null, branch: 'feat/x', diff: null, pushed: false,
  ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, ended: false, lastText: '', pending: [], agents: [], tasks: [],
  progress: null, activity: '', lastTest: null, promised: false, peerName: null, peerNamed: false, liveStatus: null, messaged: {}, role: 'solo',
  summary: null, firstPrompt: '', recentTexts: [], recent: [], ...x,
});

test('Right now: one line per working or waiting session, saying what it is doing (owner 7 Dec)', () => {
  const lines = nowLines([
    mk({ summary: { now: 'Closing out Part 2. The final review is clean.' } as any, activity: 'editing Partners.php', progress: { done: 16, total: 18, label: 'Part 2 proof', source: 'plan', since: 0 } }),
    mk({ id: 's2', name: 'OTHERS', pending: [{ id: 'j', kind: 'job', label: 'python3 tape-replay.py', since: 0, test: 'live', progress: { done: 12, total: 26 } }] as any }),
    mk({ id: 's3', name: 'IDLE', state: 'idle', turnActive: false }),
    mk({ id: 's4', name: 'LOCKED', state: 'wait', turnActive: false, waitsOn: 'the test lock' }),
    mk({ id: 's5', name: 'GONE', closedAt: 1 }),
  ]);
  expect(lines.map(l => l.who)).toEqual(['DOOR2', 'OTHERS', 'LOCKED']);
  expect(lines[0]).toMatchObject({ what: 'Closing out Part 2.', detail: 'Editing Partners.php · step 16 of 18' });
  expect(lines[1]).toMatchObject({ what: 'Testing: python3 tape-replay.py', detail: '12/26' });
  expect(lines[2]).toMatchObject({ what: 'Waiting: the test lock' });
});

test('Lately: milestones only, never plain working/waiting flips (owner 7 Dec)', () => {
  const a = mk({ summary: { findings: ['Late partners come from search timing'] } as any, progress: { done: 15, total: 18, label: 'Map', source: 'plan', since: 0 } });
  expect(milestones([a], [{ ...a, state: 'wait' }, mk({ id: 'new', name: 'NEW' })])).toEqual([]);
  const b = { ...a, pushed: true, lastTest: { passed: 55229, failed: 0 },
    summary: { findings: ['Late partners come from search timing', 'Archie Rose waited 18.8 s'] } as any,
    progress: { done: 16, total: 18, label: 'B1 measure', source: 'plan' as const, since: 0 } };
  expect(milestones([a], [b])).toEqual([
    'DOOR2 finished step 16 of 18',
    'DOOR2 pushed feat/x',
    'DOOR2 tests: 55,229 passed',
    'DOOR2 found: Archie Rose waited 18.8 s',
  ]);
  const failing = { ...b, lastTest: { passed: 10, failed: 2 } };
  expect(milestones([b], [failing])).toEqual(['DOOR2 tests: 2 failed']);
  const asks = { ...b, state: 'ask' as const, askKind: 'question' as const, turnActive: false, questions: [{ text: 'Run the live check?', choices: [] }] };
  expect(milestones([b], [asks])).toEqual(['DOOR2 asked you: Run the live check?']);
  expect(milestones([b], [{ ...b, state: 'stall' as const }])).toEqual(['DOOR2 went quiet']);
});

test("doingText: the active task's doing text, else the current tool, else nothing", async () => {
  const { doingText } = await import('../../src/renderer/recent');
  expect(doingText(mk({ tasks: [{ text: 'A', status: 'completed' }, { text: 'Push', status: 'in_progress', doing: 'Pushing fix A to development' }] as any, activity: 'running git push' }))).toBe('Pushing fix A to development');
  expect(doingText(mk({ activity: 'editing Partners.php' }))).toBe('Editing Partners.php');
  expect(doingText(mk({ state: 'idle', turnActive: false, activity: 'editing x' }))).toBe('');
  expect(nowLines([mk({ summary: { now: 'Closing out.' } as any, tasks: [{ text: 'P', status: 'in_progress', doing: 'Pushing fix A' }] as any, activity: 'git push' })])[0].detail).toBe('Pushing fix A');
});
