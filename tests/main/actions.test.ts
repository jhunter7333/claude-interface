import { test, expect, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Actions } from '../../src/main/actions';
import { Store } from '../../src/main/store';
import { blank } from '../../src/main/state';
import type { Session } from '../../src/shared/types';

function setup(extra: Partial<Session> = {}) {
  const s: Session = { ...blank('s1', 0), owned: true, tmuxName: 't1', cwd: '/p', turnActive: false, state: 'ask', ...extra };
  const sessions = new Map([['s1', s]]);
  const registry = { get: (id: string) => sessions.get(id), setMeta: vi.fn((id: string, p: Partial<Session>) => sessions.set(id, { ...sessions.get(id)!, ...p })), snapshot: () => ({ sessions: [...sessions.values()] }) };
  const tmux = { sendText: vi.fn(async () => {}), kill: vi.fn(async () => {}), newSession: vi.fn(async () => {}), list: vi.fn(async () => []), attachArgs: (n: string) => ['-L', 'dash', 'attach-session', '-t', n] };
  const exec = vi.fn(async () => {});
  const store = new Store(mkdtempSync(join(tmpdir(), 'act-')));
  const a = new Actions({ tmux: tmux as any, registry: registry as any, store, exec, waitForEnd: async () => {}, now: () => 500 });
  return { a, tmux, exec, registry, store, sessions };
}

test('a message while the session is working is sent: Claude Code queues it (owner 7 Dec: it sat on "sending" and was lost)', async () => {
  const { a, tmux } = setup({ turnActive: true, state: 'work', askKind: null });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'once the report is done, sum it up' })).toEqual({ ok: true });
  expect(tmux.sendText).toHaveBeenCalledWith('t1', 'once the report is done, sum it up', true, false);
});

test('a message during an open prompt waits, then goes in once the prompt is answered, in order (owner 7 Dec: send at all times)', async () => {
  const { a, tmux, sessions } = setup({ turnActive: true, state: 'ask', askKind: 'prompt' });
  let answer = () => {};
  const answered = new Promise<void>(r => { answer = r; });
  (a as any).sleep = () => answered;
  expect(await a.handle({ type: 'answer', id: 's1', text: 'first' })).toEqual({ ok: true });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'second' })).toEqual({ ok: true });
  await new Promise(r => setTimeout(r, 10));
  expect(tmux.sendText).not.toHaveBeenCalled(); // nothing typed into the open prompt
  sessions.set('s1', { ...sessions.get('s1')!, state: 'work', askKind: null });
  answer();
  await (a as any).held.get('s1');
  expect(tmux.sendText.mock.calls.map((c: any[]) => c[1])).toEqual(['first', 'second']);
});

test('an answer to an outside session is refused', async () => {
  const { a } = setup({ owned: false });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'x' })).toEqual({ ok: false, reason: 'outside session' });
});

test('an answer when idle is typed into its tmux session', async () => {
  const { a, tmux } = setup();
  expect(await a.handle({ type: 'answer', id: 's1', text: '1. yes 2. no 3. keep' })).toEqual({ ok: true });
  expect(tmux.sendText).toHaveBeenCalledWith('t1', '1. yes 2. no 3. keep', true, false);
});

test('close with a failing check and no force is refused with the failed checks', async () => {
  const { a, tmux } = setup({ checks: [{ label: 'Pushed', ok: false, value: 'not yet' }] });
  expect(await a.handle({ type: 'close', id: 's1', force: false })).toEqual({ ok: false, reason: 'checks', failed: ['Pushed'] });
  expect(tmux.sendText).not.toHaveBeenCalled();
});

test('close with force sends /exit, kills, and records closedAt', async () => {
  const { a, tmux, sessions, store } = setup({ checks: [{ label: 'Pushed', ok: false, value: 'not yet' }] });
  expect(await a.handle({ type: 'close', id: 's1', force: true })).toEqual({ ok: true });
  expect(tmux.sendText).toHaveBeenCalledWith('t1', '/exit', true);
  expect(tmux.kill).toHaveBeenCalledWith('t1');
  expect(tmux.sendText.mock.invocationCallOrder[0]).toBeLessThan(tmux.kill.mock.invocationCallOrder[0]);
  expect(sessions.get('s1')!.closedAt).toBe(500);
  expect(store.get().sessions.s1.closedAt).toBe(500);
});

test('close all ready reports the ones that refused', async () => {
  const { a } = setup({ checks: [{ label: 'Pushed', ok: false, value: 'x' }] });
  expect(await a.handle({ type: 'closeAllReady', ids: ['s1'] })).toEqual({ ok: false, reason: 'some refused', failed: ['s1'] });
});

test('reopen resumes the conversation in a new tmux session', async () => {
  const { a, tmux, sessions } = setup({ owned: false, closedAt: 400 });
  expect(await a.handle({ type: 'reopen', id: 's1' })).toEqual({ ok: true });
  expect(tmux.newSession).toHaveBeenCalledWith('t1', '/p', ['claude', '--resume', 's1']);
  expect(sessions.get('s1')).toMatchObject({ owned: true, closedAt: null });
});

test('open in Ghostty attaches to the tmux session; outside sessions only focus Ghostty', async () => {
  const { a, exec } = setup();
  await a.handle({ type: 'openInGhostty', id: 's1' });
  expect(exec).toHaveBeenCalledWith('open', ['-na', 'Ghostty', '--args', '-e', 'tmux', '-L', 'dash', 'attach-session', '-t', 't1']);
  const o = setup({ owned: false });
  await o.a.handle({ type: 'openInGhostty', id: 's1' });
  expect(o.exec).toHaveBeenCalledWith('open', ['-a', 'Ghostty']);
});

test('close still succeeds when the tmux session already ended after /exit', async () => {
  const { a, tmux, sessions } = setup();
  tmux.kill.mockRejectedValueOnce(new Error("can't find session: t1"));
  expect(await a.handle({ type: 'close', id: 's1', force: true })).toEqual({ ok: true });
  expect(sessions.get('s1')!.closedAt).toBe(500);
});

test('stop and close: a working session the app runs is ended without typing into it (owner 7 Dec: no way to close a new one)', async () => {
  const { a, tmux, sessions } = setup({ turnActive: true, state: 'work' });
  expect(await a.handle({ type: 'close', id: 's1', force: true, stop: true })).toEqual({ ok: true });
  expect(tmux.sendText).not.toHaveBeenCalled();
  expect(tmux.kill).toHaveBeenCalledWith('t1');
  expect(sessions.get('s1')!.closedAt).toBe(500);
});

test('a plain close of a working session still types nothing', async () => {
  const { a, tmux } = setup({ turnActive: true, state: 'work' });
  await a.handle({ type: 'close', id: 's1', force: false });
  expect(tmux.sendText).not.toHaveBeenCalledWith('t1', '/exit', true);
});

test('Move into the app waits until the Ghostty copy ends, then resumes it in tmux; it never kills it (spec 9)', async () => {
  const { a, tmux, sessions } = setup({ owned: false, tmuxName: null, state: 'work', ended: false });
  expect(await a.handle({ type: 'moveIn', id: 's1' })).toEqual({ ok: false, reason: 'Exit it in Ghostty first: it moves in once it ends' });
  expect(tmux.kill).not.toHaveBeenCalled();
  await a.moves();
  expect(tmux.newSession).not.toHaveBeenCalled();
  sessions.set('s1', { ...sessions.get('s1')!, ended: true });
  await a.moves();
  expect(tmux.newSession).toHaveBeenCalledWith(expect.any(String), '/p', ['claude', '--resume', 's1']);
  expect(sessions.get('s1')!.owned).toBe(true);
  await a.moves();
  expect(tmux.newSession).toHaveBeenCalledTimes(1);
});

const BOX = { questions: [
  { question: 'Which colour?', header: 'Colour', multi: false, options: [{ label: 'Red', description: '' }, { label: 'Blue', description: '' }] },
  { question: 'Which toppings?', header: 'Toppings', multi: true, options: [{ label: 'Cheese', description: '' }, { label: 'Olives', description: '' }] },
], at: 0 };
const SCREEN = '←  ☐ Colour  ☐ Toppings  ✔ Submit  →\nWhich colour?\n❯ 1. Red\n  2. Blue\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel';

test('choosing on the card checks the box is on screen, presses the keys, and submits once the review step shows (owner 7 Dec)', async () => {
  const { a, tmux } = setup({ state: 'ask', askKind: 'prompt', choice: BOX });
  const keys: string[] = [];
  Object.assign(tmux, { keys: vi.fn(async (_n: string, k: string) => { keys.push(k); }), capture: vi.fn(async () => (keys.includes('Tab') ? 'Review your answers\n❯ 1. Submit answers' : SCREEN)) });
  (a as any).sleep = async () => {};
  expect(await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [0, 1] }] })).toEqual({ ok: true });
  expect(keys).toEqual(['2', '1', '2', 'Tab', '1']);
});

test('nothing is pressed when the box is not on screen, or the review step does not appear; it says to use the Terminal tab', async () => {
  const { a, tmux } = setup({ state: 'ask', askKind: 'prompt', choice: BOX });
  const keys = vi.fn(async () => {});
  Object.assign(tmux, { keys, capture: vi.fn(async () => '❯ ') });
  (a as any).sleep = async () => {};
  const r = await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [0] }] });
  expect(r.ok).toBe(false);
  expect(keys).not.toHaveBeenCalled();
  Object.assign(tmux, { capture: vi.fn(async () => SCREEN) });
  const r2 = await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [0] }] });
  expect(r2).toEqual({ ok: false, reason: 'Not submitted: finish it in the Terminal tab' });
  expect(keys.mock.calls.map((c: any[]) => c[1])).toEqual(['2', '1', 'Tab']); // the answers, but never the final submit
});

test('a half-answered box, a closed box, or a Ghostty session is refused before anything is pressed', async () => {
  const { a, tmux } = setup({ state: 'ask', askKind: 'prompt', choice: BOX });
  Object.assign(tmux, { keys: vi.fn(async () => {}), capture: vi.fn(async () => SCREEN) });
  expect(await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }] })).toEqual({ ok: false, reason: 'Answer every question first' });
  const closed = setup({ state: 'work', choice: null });
  expect((await closed.a.handle({ type: 'choose', id: 's1', answers: [] })).ok).toBe(false);
  const outside = setup({ owned: false, tmuxName: undefined as any, state: 'ask', askKind: 'prompt', choice: BOX });
  expect(await outside.a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [0] }] })).toEqual({ ok: false, reason: 'Answer it in Ghostty' });
  expect((tmux as any).keys).not.toHaveBeenCalled();
});

test('choosing works with the real tmux helper\'s methods, which need their own object (7 Dec: pulled off loose, every capture failed)', async () => {
  const { a, tmux } = setup({ state: 'ask', askKind: 'prompt', choice: BOX });
  class FakeTmux { pressed: string[] = []; async keys(_n: string, k: string) { this.pressed.push(k); } async capture() { return this.pressed.includes('Tab') ? 'Review your answers' : SCREEN; } }
  const real = new FakeTmux();
  (a as any).d.tmux = Object.assign(Object.create(FakeTmux.prototype), real, { sendText: tmux.sendText });
  (a as any).sleep = async () => {};
  expect(await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [0] }, { picks: [1] }] })).toEqual({ ok: true });
  expect((a as any).d.tmux.pressed).toEqual(['1', '2', 'Tab', '1']);
});

test('Resume on a session whose terminal is still running reconnects to it, never a second copy (7 Dec: three copies of one session)', async () => {
  const { a, tmux, sessions } = setup({ owned: false, tmuxName: 'plan' });
  tmux.list.mockResolvedValue([{ name: 'plan', pid: 1, cwd: '/p', dead: false }] as any);
  expect(await a.handle({ type: 'reopen', id: 's1' })).toEqual({ ok: true });
  expect(tmux.newSession).not.toHaveBeenCalled();
  expect(sessions.get('s1')).toMatchObject({ owned: true, tmuxName: 'plan', closedAt: null });
});

test('Resume after its terminal really ended starts it again under the same name', async () => {
  const { a, tmux } = setup({ owned: false, tmuxName: 'plan' });
  tmux.list.mockResolvedValue([{ name: 'plan', pid: 1, cwd: '/p', dead: true }] as any);
  expect(await a.handle({ type: 'reopen', id: 's1' })).toEqual({ ok: true });
  expect(tmux.kill).toHaveBeenCalledWith('plan');
  expect(tmux.newSession).toHaveBeenCalledWith('plan', '/p', ['claude', '--resume', 's1']);
});

test('a card stuck on "Needs permission" with no prompt on screen sends at once (8 Dec: sends that never went through)', async () => {
  const { a, tmux } = setup({ turnActive: false, state: 'ask', askKind: 'prompt' });
  Object.assign(tmux, { capture: vi.fn(async () => '⏺ Done. The tests pass.\n❯ \n  Acme Repo │ Opus 5.5') });
  (a as any).sleep = async () => {};
  expect(await a.handle({ type: 'answer', id: 's1', text: 'next please' })).toEqual({ ok: true });
  expect(tmux.sendText).toHaveBeenCalledWith('t1', 'next please', true, false);
});

test('a permission prompt on screen still holds the message until it is answered', async () => {
  const { a, tmux, sessions } = setup({ turnActive: false, state: 'ask', askKind: 'prompt' });
  let screen = 'Bash command\n  rm -rf build\nDo you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel';
  Object.assign(tmux, { capture: vi.fn(async () => screen) });
  let tick = () => {}; (a as any).sleep = () => new Promise<void>(r => { tick = r; });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'after' })).toEqual({ ok: true });
  await new Promise(r => setTimeout(r, 10));
  expect(tmux.sendText).not.toHaveBeenCalled();
  screen = '⏺ Removed build.\n❯ '; sessions.set('s1', { ...sessions.get('s1')!, state: 'work', askKind: null });
  tick();
  await (a as any).held.get('s1');
  expect(tmux.sendText).toHaveBeenCalledWith('t1', 'after', true, false);
});

test('Send now presses Esc so the queued message goes in at once, only while it is visibly working (owner 8 Dec)', async () => {
  const { a, tmux } = setup({ turnActive: true, state: 'work', askKind: null });
  const keys = vi.fn(async () => {});
  let screen = '❯ STOP and say banana\n✻ Brewing… (10s)\n❯ \n  ⏵⏵ auto mode on · esc to interrupt';
  Object.assign(tmux, { keys, capture: vi.fn(async () => screen) });
  expect(await a.handle({ type: 'interrupt', id: 's1' })).toEqual({ ok: true });
  expect(keys).toHaveBeenCalledWith('t1', 'Escape');
  // A prompt on screen: Esc would cancel it, so nothing is pressed.
  keys.mockClear(); screen = 'Do you want to proceed?\n❯ 1. Yes\nEsc to cancel';
  expect((await a.handle({ type: 'interrupt', id: 's1' })).ok).toBe(false);
  // Not working any more: nothing to interrupt.
  screen = '⏺ banana\n❯ ';
  expect((await a.handle({ type: 'interrupt', id: 's1' })).ok).toBe(false);
  expect(keys).not.toHaveBeenCalled();
});

test('closing an overseer closes its finished workers too; working ones stay open and are named (owner 8 Dec)', async () => {
  const { a, tmux, sessions } = setup({ group: 'Night team', role: 'lead', state: 'idle' });
  const add = (id: string, x: Partial<Session>) => sessions.set(id, { ...blank(id, 0), owned: true, tmuxName: `t-${id}`, cwd: '/p', group: 'Night team', role: 'worker', turnActive: false, state: 'idle', ...x });
  add('w1', { name: 'DOOR2' });
  add('w2', { name: 'PARTNERS', turnActive: true, state: 'work' });
  add('w3', { name: 'OLD', closedAt: 100 }); // already closed: untouched
  sessions.set('o1', { ...blank('o1', 0), owned: true, tmuxName: 't-o1', group: 'Other team', role: 'worker', turnActive: false, state: 'idle' });
  const r = await a.handle({ type: 'close', id: 's1', force: false });
  expect(r).toMatchObject({ ok: true, closed: ['s1', 'w1'], left: ['PARTNERS'] });
  expect(sessions.get('w1')!.closedAt).toBe(500);
  expect(sessions.get('w2')!.closedAt).toBeFalsy();
  expect(sessions.get('o1')!.closedAt).toBeFalsy(); // another team
  expect(tmux.sendText).toHaveBeenCalledWith('t-w1', '/exit', true);
  // Stop and close on the overseer stops the whole team.
  const r2 = await a.handle({ type: 'close', id: 'w2', force: false });
  expect(r2.ok).toBe(false); // a working worker alone still refuses
  sessions.set('s1', { ...sessions.get('s1')!, closedAt: null, owned: true, tmuxName: 't1', turnActive: true, state: 'work' });
  const r3 = await a.handle({ type: 'close', id: 's1', force: true, stop: true });
  expect(r3).toMatchObject({ ok: true, closed: ['s1', 'w2'] });
  expect(tmux.kill).toHaveBeenCalledWith('t-w2');
});

test('an answer carrying files goes as a paste (owner 9 Dec)', async () => {
  const { a, tmux } = setup({ turnActive: false, state: 'idle', askKind: null });
  expect(await a.handle({ type: 'answer', id: 's1', text: '/tmp/a.png', paste: true })).toEqual({ ok: true });
  expect(tmux.sendText).toHaveBeenCalledWith('t1', '/tmp/a.png', true, true);
});

test('a question box on screen holds the message even when the card wrongly says Working (9 Dec: Enter could pick an answer)', async () => {
  const { a, tmux } = setup({ turnActive: true, state: 'work', askKind: null });
  let screen = SCREEN;
  Object.assign(tmux, { capture: vi.fn(async () => screen) });
  let tick = () => {}; (a as any).sleep = () => new Promise<void>(r => { tick = r; });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'please do these' })).toEqual({ ok: true });
  await new Promise(r => setTimeout(r, 10));
  expect(tmux.sendText).not.toHaveBeenCalled();
  screen = '⏺ Thanks, carrying on.\n❯ ';
  tick();
  await (a as any).held.get('s1');
  expect(tmux.sendText).toHaveBeenCalledWith('t1', 'please do these', true, false);
});

test('nothing is typed into the trust-this-folder screen: Enter there picks "No, exit" and the session quits (owner 9 Dec: support closed twice)', async () => {
  const { a, tmux } = setup({ state: 'idle' });
  const TRUST = ' Accessing workspace:\n /Users/x/Developer/session-dashboard\n Quick safety check: Is this a project you created or one you trust?\n ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel';
  Object.assign(tmux, { capture: vi.fn(async () => TRUST) });
  const r = await a.handle({ type: 'answer', id: 's1', text: 'review how states work' });
  expect(r).toEqual({ ok: false, reason: 'It is asking whether to trust this folder: answer that in the Terminal tab first' });
  expect(tmux.sendText).not.toHaveBeenCalled();
});

test('the trust words further up the screen (a session talking about it) do not hold the message; only the open screen at the bottom does', async () => {
  const { a, tmux } = setup({ state: 'idle' });
  const PAST = ' ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel\n' + 'That is the cause.\n'.repeat(14) + '────\n❯ \n────\n  ? for shortcuts';
  Object.assign(tmux, { capture: vi.fn(async () => PAST) });
  expect(await a.handle({ type: 'answer', id: 's1', text: 'go on' })).toEqual({ ok: true });
});

// Claude Code 2.1.341 (10 Dec): lowercase footers, a "│" border on the question, no "Review your answers" heading.
const NEW_SCREEN = '  Ask  Colour   Toppings   Submit\n  │ Which colour?\n  ❯ 1. Red\n    2. Blue\n    3. Type something else\n  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel';
const NEW_REVIEW = '  Ask  Colour ✔   Toppings ✔   Submit\n  Colour:    Blue\n  ❯ 1. Submit answers\n    2. Cancel\n  ↑/↓ to navigate · ←/→ to switch · enter to select · esc to cancel';

test('answering works with the new Claude Code box (owner 10 Dec: "not showing in its terminal" when it was)', async () => {
  const { a, tmux } = setup({ state: 'ask', askKind: 'prompt', choice: BOX });
  const keys: string[] = [];
  Object.assign(tmux, { keys: vi.fn(async (_n: string, k: string) => { keys.push(k); }), capture: vi.fn(async () => (keys.includes('Tab') ? NEW_REVIEW : NEW_SCREEN)) });
  (a as any).sleep = async () => {};
  expect(await a.handle({ type: 'choose', id: 's1', answers: [{ picks: [1] }, { picks: [0, 1] }] })).toEqual({ ok: true });
  expect(keys).toEqual(['2', '1', '2', 'Tab', '1']);
});

test('a message is held while a new-style box is open, and the new trust screen is refused', async () => {
  const { a, tmux } = setup({ state: 'work' });
  let screen = NEW_SCREEN;
  Object.assign(tmux, { capture: vi.fn(async () => screen) });
  (a as any).sleep = () => new Promise(r => setTimeout(r, 5));
  void a.handle({ type: 'answer', id: 's1', text: 'hello' });
  await new Promise(r => setTimeout(r, 30));
  expect(tmux.sendText).not.toHaveBeenCalled();
  screen = '❯ \n  ? for shortcuts';
  await new Promise(r => setTimeout(r, 30));
  expect(tmux.sendText).toHaveBeenCalled();
  const t2 = setup({ state: 'idle' });
  Object.assign(t2.tmux, { capture: vi.fn(async () => ' ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel') });
  expect((await t2.a.handle({ type: 'answer', id: 's1', text: 'go' })).ok).toBe(false);
});

test('owner 10 Dec: the decisions action reuses an open Decisions session', async () => {
  const { a, sessions } = setup();
  const start = vi.fn(async () => ({ ok: true as const }));
  a.startDecisions = start;
  expect(await a.handle({ type: 'decisions' })).toEqual({ ok: true });
  expect(start).toHaveBeenCalledTimes(1); // none open: it starts one
  sessions.set('d1', { ...sessions.get('s1')!, id: 'd1', name: 'Decisions', closedAt: null, ended: false } as Session);
  expect(await a.handle({ type: 'decisions' })).toEqual({ ok: true });
  expect(start).toHaveBeenCalledTimes(1); // one is open: reused
  sessions.set('d1', { ...sessions.get('d1')!, closedAt: 5 });
  await a.handle({ type: 'decisions' });
  expect(start).toHaveBeenCalledTimes(2);
});

test('reopen never takes a terminal name another session holds or held (owner 10 Dec)', async () => {
  const { a, tmux, store } = setup({ owned: false, closedAt: 400 });
  store.update(d => { d.sessions.s1 = { ...d.sessions.s1, tmuxName: 't1' }; d.sessions.other = { tmuxName: 't1' }; });
  expect(await a.handle({ type: 'reopen', id: 's1' })).toEqual({ ok: true });
  expect((tmux.newSession.mock.calls[0] as any)[0]).not.toBe('t1');
});
