import { test, expect } from 'vitest';
import { buildDigest, digestDue, parseAt, dayOf } from '../../src/main/digest';
import type { Session } from '../../src/shared/types';

const at = (h: number, m = 0, day = 10) => new Date(2026, 11, day, h, m).getTime();
const sess = (o: Partial<Session>): Session => ({ id: 'x', name: 'Alpha', state: 'work', lastEventAt: 0, tasks: [], questions: [], pending: [], agents: [], ...o } as unknown as Session);

test('owner 10 Dec: the digest time reads as HH:MM, off or nonsense means never', () => {
  expect(parseAt(undefined)).toBe(480);
  expect(parseAt('07:30')).toBe(450);
  expect(parseAt('off')).toBeNull();
  expect(parseAt('25:99')).toBeNull();
});
test('owner 10 Dec: the digest is not due before the set time, is due after it, and only once a day', () => {
  expect(digestDue({ now: at(7, 59), at: '08:00', lastDigestDate: undefined })).toBe(false);
  expect(digestDue({ now: at(8, 0), at: '08:00', lastDigestDate: undefined })).toBe(true);
  expect(digestDue({ now: at(8, 1), at: '08:00', lastDigestDate: dayOf(at(8, 0)) })).toBe(false);
  expect(digestDue({ now: at(12), at: 'off', lastDigestDate: undefined })).toBe(false);
});
test('owner 10 Dec: a Mac asleep at 08:00 sends the digest at the first check later that day, and the next day sends again', () => {
  // slept 07:50 to 14:20: the first check on waking sends
  expect(digestDue({ now: at(14, 20), at: '08:00', lastDigestDate: dayOf(at(8, 0, 9)) })).toBe(true);
  // then nothing more that day
  expect(digestDue({ now: at(14, 21), at: '08:00', lastDigestDate: dayOf(at(14, 20)) })).toBe(false);
  expect(digestDue({ now: at(8, 0, 11), at: '08:00', lastDigestDate: dayOf(at(14, 20)) })).toBe(true);
});
test('owner 10 Dec: the digest names who needs you, what finished, stalls, queue holds and the week, with no transcript text', () => {
  const now = at(8);
  const sessions = [
    sess({ id: 'a', name: 'Alpha', state: 'ask', askKind: 'question', questions: [{ text: 'SECRET QUESTION in /Users/x/file.ts' }] } as any),
    sess({ id: 'b', name: 'Beta', state: 'stall', lastEventAt: now }),
    sess({ id: 'c', name: 'Gamma', state: 'ready', lastEventAt: now - 1000, summary: { finished: true, done: ['x'] } } as any),
    sess({ id: 'd', name: 'Old', state: 'work', closedAt: 5 }),
  ];
  const d = buildDigest({ sessions, queues: [{ name: 'tests', slots: 1, paused: false, blocks: [], holders: [{ id: 'h', label: 'secret label', sessionId: null, since: now - 12 * 60_000, long: false }], waiting: [] }],
    forecast: { runsOutAt: null, resetsAt: at(20), lasts: true }, since: now - 3_600_000, now });
  expect(d.title).toBe('Morning · 1 need you');
  expect(d.body).toContain('Needs you: Alpha');
  expect(d.body).toContain('Stalled: Beta');
  expect(d.body).toContain('tests 12 min');
  expect(d.body).toContain('Week usage');
  expect(d.body).not.toMatch(/SECRET|secret|\/Users/);
  expect(d.body).not.toContain('Old');
});
test('owner 10 Dec: a quiet board still gets a short digest', () => {
  const d = buildDigest({ sessions: [], queues: [], since: 0, now: at(8) });
  expect(d.title).toBe('Morning · nothing needs you');
  expect(d.body).toBe('Quiet overnight');
});

test('owner 10 Dec: the digest says how many decisions wait', () => {
  const base = { sessions: [], queues: [], since: 0, now: at(8) };
  const d = (open: number, stale: number) => buildDigest({ ...base, decisions: { open, wentAhead: open, skipped: 0, stale, oldestAt: 1 } }).body;
  expect(d(6, 1)).toContain('Decisions: 6 waiting (1 over a day)');
  expect(d(3, 0)).toContain('Decisions: 3 waiting');
  expect(d(3, 0)).not.toContain('over a day');
  expect(d(0, 0)).not.toContain('Decisions');
  expect(JSON.stringify(buildDigest({ ...base, decisions: { open: 2, wentAhead: 2, skipped: 0, stale: 0, oldestAt: 1 } }))).not.toMatch(/\/Users\//);
});
