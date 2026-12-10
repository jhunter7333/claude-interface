import { test, expect } from 'vitest';
import { receipt, isFinished, yourTurn, stoppedShort, stoppedWhy } from '../../src/renderer/status';
import type { Session } from '../../src/shared/types';
import { P2 } from './p2';

const mk = (x: Partial<Session> = {}): Session => ({
  id: 's', name: 'n', kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: false, tmuxName: null, state: 'idle', askKind: null, since: 0, status: '', phase: null,
  questions: [], waitsOn: null, branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: false, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...x,
});
const sum = (x: any) => ({ about: '', headline: '', done: [], next: '', needs: '', at: 0, source: 'haiku' as const, ...x });

test('a session that says its work is complete reads as finished even when the summary gave no receipt (owner 7 Dec)', () => {
  const s = mk({ summary: sum({ now: 'Work is complete. The write-up is pushed and the health check is OK. Nothing is left on this side.', done: ['Write-up pushed', 'Health check OK'], next: '' }) });
  expect(isFinished(s)).toBe(true);
  expect(receipt(s)).toEqual({ did: ['Write-up pushed', 'Health check OK'], left: [], later: [] });
});
test('still-planned work is not finished, and a busy session never is', () => {
  expect(isFinished(mk({ summary: sum({ now: 'Work is complete for part 1.', next: 'Start part 2' }) }))).toBe(false);
  expect(isFinished(mk({ state: 'work', turnActive: true, summary: sum({ finished: { did: ['x'], left: [], later: [] } }) }))).toBe(false);
});
test("an idle session with something for you is your turn (corrections record waits for the owner's go)", () => {
  expect(yourTurn(mk({ summary: sum({ forYou: ['Say go, with tonight or tomorrow'] }) }))).toBe(true);
  expect(yourTurn(mk({ summary: sum({ forYou: [] }) }))).toBe(false);
  expect(yourTurn(mk({ state: 'work', turnActive: true, summary: sum({ forYou: ['x'] }) }))).toBe(false);
  expect(yourTurn(mk({ summary: sum({ forYou: ['x'], finished: { did: ['y'], left: ['x'], later: [] } }) }))).toBe(false); // finished shows Finished
});
test('"session complete" and "all done" read as finished too (PARTNERS, owner 7 Dec)', () => {
  expect(isFinished(mk({ summary: sum({ headline: 'Partners sync check pushed and deployed; session complete.', now: '' }) }))).toBe(true);
  expect(isFinished(mk({ summary: sum({ now: 'All done: write-up pushed.' }) }))).toBe(true);
  expect(isFinished(mk({ summary: sum({ now: 'Task 3 complete; starting Task 4.' }) }))).toBe(false);
});
test('a session whose turn is over with only a background shell attached can still be your turn (DOOR2 waits on one decision)', () => {
  expect(yourTurn(mk({ state: 'wait', liveStatus: 'shell', waitsOn: 'background job running', summary: sum({ forYou: ['Answer the open question'] }) }))).toBe(true);
  expect(yourTurn(mk({ state: 'wait', pending: [{ id: 'j', kind: 'job', label: 'cloud run', since: 0 }], summary: sum({ forYou: ['x'] }) }))).toBe(false); // really waiting on a job
});

test('Idle is gone once a session has worked: quiet, not finished and waiting on nothing means it is your turn (owner 9 Dec)', () => {
  const said = mk({ lastText: 'Built the fix. Tests pass.', since: 100, summary: sum({ at: 200, forYou: [] }) });
  expect(yourTurn(said)).toBe(true);
  expect(yourTurn(mk({ lastText: '', summary: null as any }))).toBe(false); // never given a prompt
  expect(yourTurn({ ...said, state: 'wait', waitsOn: 'acme-repo-0d' })).toBe(false);
  expect(yourTurn({ ...said, summary: sum({ at: 200, finished: { did: ['x'], left: [], later: [] } }) })).toBe(false);
});

test('while its turn-end summary is on its way, a stopped session still reads Working, never Idle (owner 9 Dec)', async () => {
  const { badgeText, toneOf } = await import('../../src/renderer/components/Card');
  const s = mk({ lastText: 'Built the fix.', since: Date.now() - 2000, summary: sum({ at: 1 }) });
  expect(badgeText(s)).toBe('Working');
  expect(toneOf(s)).toBe('busy');
  expect(badgeText(mk({ lastText: '' }))).toBe('Not started');
});

test('Stopped: its turn is over partway through, for no reason it gave, and it asks nothing (owner 10 Dec)', () => {
  const left = { done: 5, total: 13, label: 'Tracker bug', at: 0 } as any;
  // Esc'd partway through its list
  expect(stoppedShort(mk({ interrupted: true, progress: left, lastText: 'All pass. Committing option 2 and moving to the tracker bug:' }))).toBe(true);
  // said it would carry on, then nothing (shows Waiting, then Stalled, today)
  expect(stoppedShort(mk({ state: 'wait', promised: true, waitsOn: 'said it would continue', lastText: 'Next, I\'ll run the batch.' }))).toBe(true);
  expect(stoppedShort(mk({ state: 'stall', promised: true, lastText: 'Next, I\'ll run the batch.' }))).toBe(true);
  // listed what it would do, then ended its turn without starting
  expect(stoppedShort(mk({ lastText: 'I\'ve told acme-repo-63 to wait. In order, from here:\n\n1. Staff wording.\n2. Tracker bug.\n3. Finalists.' }))).toBe(true);
  // its task list still has steps
  expect(stoppedShort(mk({ progress: left, lastText: 'Done with the staff tests.' }))).toBe(true);
  expect(yourTurn(mk({ progress: left, lastText: 'Done with the staff tests.' }))).toBe(false); // Stopped, not Your turn
});

test('not Stopped: a question, something for you, finished, working, or waiting on something real', () => {
  const left = { done: 5, total: 13, label: 'x', at: 0 } as any;
  expect(stoppedShort(mk({ interrupted: true, progress: left, lastText: 'Which wording do you want, 1 or 2?' }))).toBe(false);
  expect(stoppedShort(mk({ progress: left, lastText: 'Done.', summary: sum({ forYou: ['Approve the three test signups'] }) }))).toBe(false);
  expect(stoppedShort(mk({ progress: { ...left, done: 13 }, lastText: 'All 13 done.' }))).toBe(false);
  expect(stoppedShort(mk({ state: 'work', turnActive: true, progress: left }))).toBe(false);
  expect(stoppedShort(mk({ state: 'wait', waitsOn: 'Client Corrections', progress: left, lastText: 'Waiting for Client Corrections.' }))).toBe(false);
  expect(stoppedShort(mk({ lastText: 'Here is the report. Nothing else to do.' }))).toBe(false);
});

test('a Stopped card says why in plain words', () => {
  const left = { done: 5, total: 13, label: 'x', at: 0 } as any;
  expect(stoppedWhy(mk({ interrupted: true, progress: left, lastText: 'Moving on:' }))).toBe('Stopped by Esc · 8 of 13 tasks left');
  expect(stoppedWhy(mk({ state: 'wait', promised: true, lastText: "Next, I'll run it." }))).toBe('Said it would carry on, then stopped');
  expect(stoppedWhy(mk({ lastText: 'In order, from here:\n\n1. One.\n2. Two.' }))).toBe("Listed its next steps but didn't start them");
  expect(stoppedWhy(mk({ progress: left, lastText: 'Done with that.' }))).toBe('Stopped with 8 of 13 tasks left');
});

test('not Finished while its last words say it carries on once you have done your part (owner 10 Dec: Phone Alerts Rollout)', () => {
  const s = mk({ state: 'idle', turnActive: false, lastText: 'How to test it: open the alert.\n\nThen I\'ll do the 30-minute test that sends one push to your phone, before building the phone page and the widget.',
    summary: sum({ forYou: ['Owner tests Mac alert banner', 'Owner sets up Tailscale'], finished: { did: ['Built Mac alerts'], left: ['Owner tests Mac alert banner', 'Owner sets up Tailscale'], later: ['Phone push test after Tailscale'] } }) });
  expect(isFinished(s)).toBe(false);
  expect(yourTurn(s)).toBe(true);
  // A plain wrap-up with something left for the owner is still Finished.
  expect(isFinished(mk({ state: 'idle', turnActive: false, lastText: 'All done. You may want to restart the app.', summary: sum({ finished: { did: ['x'], left: ['Restart the app'], later: [] } }) }))).toBe(true);
});

test('not Finished while it waits on another session to go on (owner 10 Dec: Acme Signup Test)', () => {
  const fin = { did: ['Prep done'], left: ['40 signups not started'], later: [] };
  const last = 'Nothing\'s changed on the run. Prep is done, and I\'ll start the signups when Client Corrections says "all done".';
  expect(isFinished(mk({ state: 'wait', turnActive: false, waitsOn: 'Client Corrections', lastText: last, summary: sum({ finished: fin }) }))).toBe(false);
  expect(isFinished(mk({ state: 'idle', turnActive: false, lastText: last, summary: sum({ finished: fin }) }))).toBe(false);
});
