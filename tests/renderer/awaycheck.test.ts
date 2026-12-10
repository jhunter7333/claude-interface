import { test, expect } from 'vitest';
import { awayCheck } from '../../src/renderer/awayCheck';
import type { Session } from '../../src/shared/types';
import { P2 } from './p2';

const mk = (id: string, x: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: `t-${id}`, state: 'idle', askKind: null, since: 0, status: '', phase: null,
  questions: [], waitsOn: null, branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: false, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...x,
});
const left = { done: 5, total: 13, label: 'x', at: 0 } as any;

test('before sleep: each session that will not just keep working says what happens overnight, and whether you need to act (owner 10 Dec)', () => {
  const out = awayCheck([
    mk('Working', { state: 'work', turnActive: true }),
    mk('Esc', { interrupted: true, progress: left, lastText: 'Moving to the tracker bug:' }),
    mk('Listed', { lastText: 'In order, from here:\n\n1. One.\n2. Two.' }),
    mk('Asks', { state: 'ask', askKind: 'question', lastText: 'Which wording, 1 or 2?', questions: [{ text: 'Which wording, 1 or 2?' } as any] }),
    mk('Prod', { interrupted: true, progress: left, lastText: 'Next I will promote to production:' }),
    mk('WaitsPeer', { state: 'wait', waitsOn: 'Working' }),
    mk('WaitsDev', { state: 'wait', waitsOn: 'dev to be free' }),
    mk('Ghost', { owned: false, tmuxName: null, interrupted: true, progress: left, lastText: 'Moving on:' }),
  ]);
  const by = Object.fromEntries(out.map(l => [l.name, l]));
  expect(by.Working).toBeUndefined();
  expect(by.Esc).toMatchObject({ ok: true, what: 'Stopped by Esc · 8 of 13 tasks left', then: "I'll tell it to carry on" });
  expect(by.Listed).toMatchObject({ ok: false, what: "Listed its next steps but didn't start them", then: 'Tell it to start before you go' });
  expect(by.Asks).toMatchObject({ what: 'Asks you: Which wording, 1 or 2?', then: 'It waits until you answer' });
  expect(by.Asks.ok).toBe(false);
  expect(by.Prod).toMatchObject({ ok: false });
  expect(by.Prod.then).toMatch(/production/);
  expect(by.WaitsPeer).toMatchObject({ ok: true, what: 'Waits on Working', then: "I'll wake it when that finishes" });
  expect(awayCheck([mk('Timed', { state: 'wait', waitsOn: 'wakes ~09:20' })])[0]).toMatchObject({ ok: true, then: 'It wakes itself' });
  expect(by.WaitsDev).toMatchObject({ ok: false });
  expect(by.Ghost.then).toMatch(/Ghostty/);
  expect(out.map(l => l.ok)).toEqual([...out.filter(l => !l.ok), ...out.filter(l => l.ok)].map(l => l.ok)); // act-now ones first
});

test('a usage limit before morning is said, with when it resets', () => {
  const runsOutAt = new Date(2026, 11, 10, 3, 0).getTime(), resetsAt = new Date(2026, 11, 10, 5, 0).getTime();
  const out = awayCheck([mk('A', { state: 'work', turnActive: true })], { runsOutAt, resetsAt, lasts: false }, new Date(2026, 11, 9, 23, 0).getTime());
  expect(out).toEqual([{ id: 'usage', name: 'Usage', ok: true, what: 'Runs out about 3:00 am, resets 5:00 am', then: "I'll tell stopped sessions to carry on then" }]);
});
