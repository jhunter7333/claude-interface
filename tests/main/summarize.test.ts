import { describe, test, expect, vi, afterEach } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPrompt, parseSummary, guessSummary, Summarizer } from '../../src/main/summarize';
import { blank } from '../../src/main/state';
import { Store } from '../../src/main/store';
import type { Session } from '../../src/shared/types';

const sess = (extra: Partial<Session> = {}): Session => ({
  ...blank('s1', 0), name: 'Partners sync', project: 'Acme Repo', firstPrompt: 'Make press_partner_both permanent if r6 is clean, then push.',
  lastText: "Kept it: r6 showed no wrong pairs.\n\n- Removed the switch in 09d264254b\n- Fixed the one wrong pair\n\nNext I'll run the full suite.", recentTexts: ['Started the replay.', 'Kept it: r6 showed no wrong pairs.'], ...extra,
});
const ENVELOPE = (result: string) => JSON.stringify({ type: 'result', is_error: false, result });
const GOOD = '{"about":"Make press_partner_both permanent and push P9","headline":"Switch kept and made permanent","done":["Removed the switch","Fixed the wrong pair"],"next":"Run the full suite","needs":""}';
afterEach(() => vi.useRealTimers());

describe('prompt and parsing', () => {
  test('prompt holds the first prompt, latest messages and previous about, capped', () => {
    const p = buildPrompt(sess({ recentTexts: ['x'.repeat(5000), 'Kept it.'] }), 'Old about');
    expect(p).toContain('Make press_partner_both permanent');
    expect(p).toContain('Kept it.');
    expect(p).toContain('Previous about: Old about');
    expect(p.length).toBeLessThan(9000);
  });
  test('owner 10 Dec: items a session filed with decide are not for you or needs', () => {
    const p = buildPrompt(sess({}), '');
    expect(p).toMatch(/Never an item the session filed with `decide`/);
    expect(p).toMatch(/Not a question it filed with `decide ask`/);
  });
  test('parses the CLI envelope, fenced JSON, and rejects garbage (RF 1)', () => {
    expect(parseSummary(ENVELOPE(GOOD))).toMatchObject({ headline: 'Switch kept and made permanent', done: ['Removed the switch', 'Fixed the wrong pair'], source: 'haiku' });
    expect(parseSummary(ENVELOPE('Sure! ```json\n' + GOOD + '\n```'))?.about).toBe('Make press_partner_both permanent and push P9');
    expect(parseSummary('not json at all')).toBeNull();
    expect(parseSummary(ENVELOPE('{"headline": 5}'))).toBeNull();
  });
  test('guess: headline from the first sentence, done from bullet lines, about from the first prompt', () => {
    const g = guessSummary(sess());
    expect(g.headline).toBe('Kept it: r6 showed no wrong pairs.');
    expect(g.done).toEqual(['Removed the switch in 09d264254b', 'Fixed the one wrong pair']);
    expect(g.about).toBe('Make press_partner_both permanent if r6 is clean, then push.');
    expect(g.source).toBe('guess');
  });
});

describe('Summarizer', () => {
  const setup = (run: (p: string) => Promise<string>) => {
    const store = new Store(mkdtempSync(join(tmpdir(), 'sum-')));
    const got: [string, any][] = [];
    let t = 1_000_000;
    const s = new Summarizer(run, store, (id, sum) => got.push([id, sum]), () => t);
    return { s, got, store, tick: (ms: number) => { t += ms; vi.advanceTimersByTime(ms); } };
  };
  test('calls Haiku once and reports its summary', async () => {
    const run = vi.fn(async (_p: string) => ENVELOPE(GOOD));
    const { s, got } = setup(run);
    await s.request(sess());
    expect(run).toHaveBeenCalledTimes(1);
    expect(got.at(-1)![1].headline).toBe('Switch kept and made permanent');
  });
  test('the same input is served from the cache without a call', async () => {
    const run = vi.fn(async (_p: string) => ENVELOPE(GOOD));
    const { s, got, store } = setup(run);
    await s.request(sess());
    const again = new Summarizer(run, store, (id, sum) => got.push([id, sum]), () => 9e12);
    await again.request(sess());
    expect(run).toHaveBeenCalledTimes(1);
    expect(got).toHaveLength(2);
  });
  test('at most one call per session per 2 minutes; the latest text wins (RF 2)', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async (_p: string) => ENVELOPE(GOOD));
    const { s, tick } = setup(run);
    await s.request(sess({ lastText: 'one.' }));
    await s.request(sess({ lastText: 'two.' }));
    await s.request(sess({ lastText: 'three.' }));
    expect(run).toHaveBeenCalledTimes(1);
    tick(121_000);
    await vi.runAllTimersAsync();
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1][0]).toContain('three.');
  });
  test('the summary at the end of a turn skips the 2-minute gap, once per turn end (owner 9 Dec: Working, Idle, then Your turn)', async () => {
    vi.useFakeTimers();
    const run = vi.fn(async (_p: string) => ENVELOPE(GOOD));
    const { s } = setup(run);
    await s.request(sess({ turnActive: true, since: 100, lastText: 'mid-turn.' }));
    await s.request(sess({ turnActive: false, since: 200, lastText: 'turn over.' }));
    expect(run).toHaveBeenCalledTimes(2);
    await s.request(sess({ turnActive: false, since: 200, lastText: 'turn over, again.' }));
    expect(run).toHaveBeenCalledTimes(2); // the same quiet spell keeps the gap
    vi.useRealTimers();
  });
  test('a failed or garbled call falls back to the guess (RF 1)', async () => {
    const { s, got } = setup(async () => { throw new Error('timeout'); });
    await s.request(sess());
    expect(got.at(-1)![1]).toMatchObject({ source: 'guess', headline: 'Kept it: r6 showed no wrong pairs.' });
    const b = setup(async () => 'garbage');
    await b.s.request(sess());
    expect(b.got.at(-1)![1].source).toBe('guess');
  });
});

test('the last saved summary is available at startup, before any new call (owner: raw text after a restart)', async () => {
  const store = new Store(mkdtempSync(join(tmpdir(), 'sum-')));
  const a = new Summarizer(async () => ENVELOPE(GOOD), store, () => {}, () => 1);
  await a.request(sess());
  const b = new Summarizer(async () => { throw new Error('not called'); }, store, () => {}, () => 2);
  expect(b.cached('s1')?.headline).toBe('Switch kept and made permanent');
  expect(b.cached('nope')).toBeNull();
});

describe('richer summary fields (7 Dec cards)', () => {
  const RICH = JSON.stringify({
    about: 'Find why a colleague misses Skins', headline: 'Answered', done: ['Compared rows'], next: '', needs: '',
    now: 'Answered: it is not their account. Skins is scrolled out of view, and Billing hides when one setting loads slowly.',
    findings: ['Skins: five Platform rows sit below the fold', 'Billing hides when the setting loads slowly'],
    forYou: ['Ask them to scroll the sidebar', 'Still no Billing? Hard refresh', 'Decide on a fade hint'],
    due: '13:56', steps: [{ t: 'Asked', done: true }, { t: 'Your check', done: false }],
    finished: { did: ['Billboard fix live on dev'], left: ['Confirm two calls'], later: [{ t: 'Prod promote note', where: 'MORNING-partners.md' }] },
  });
  test('reads the new fields', () => {
    const s = parseSummary(ENVELOPE(RICH))!;
    expect(s.now).toMatch(/^Answered: it is not their account/);
    expect(s.findings).toHaveLength(2);
    expect(s.forYou).toEqual(['Ask them to scroll the sidebar', 'Still no Billing? Hard refresh', 'Decide on a fade hint']);
    expect(s.due).toBe('13:56');
    expect(s.steps).toEqual([{ t: 'Asked', done: true }, { t: 'Your check', done: false }]);
    expect(s.finished).toEqual({ did: ['Billboard fix live on dev'], left: ['Confirm two calls'], later: [{ t: 'Prod promote note', where: 'MORNING-partners.md' }] });
  });
  test('old summaries without the fields still parse, with empty defaults', () => {
    const s = parseSummary(ENVELOPE(GOOD))!;
    expect(s.findings).toEqual([]); expect(s.forYou).toEqual([]); expect(s.steps).toEqual([]); expect(s.finished).toBeNull(); expect(s.due).toBe('');
  });
  test('drops a bad due time and caps lists', () => {
    const s = parseSummary(ENVELOPE(JSON.stringify({ about: 'a', headline: 'b', due: 'soon', forYou: ['1', '2', '3', '4', '5'], steps: Array.from({ length: 12 }, (_, i) => ({ t: `s${i}`, done: false })) })))!;
    expect(s.due).toBe(''); expect(s.forYou).toHaveLength(3); expect(s.steps).toHaveLength(8);
  });
  test('finished is judged on the latest request, not the whole mission (owner 9 Dec: a done turn showed idle)', () => {
    const p = buildPrompt(sess(), "");
    expect(p).toMatch(/latest request/);
    expect(p).toMatch(/long-running session can be finished many times/i);
    expect(p).toMatch(/offer[^.]*does not stop it being finished/i);
    expect(p).toMatch(/proposal of new work waiting on the owner.s go[^.]*forYou/i);
    expect(p).toMatch(/still running|background job/);
  });
  test('waiting on another session is not finished, and its own remaining work is never Left for you (owner 10 Dec)', () => {
    const p = buildPrompt(sess(), "");
    expect(p).toMatch(/null while it waits for another session/i);
    expect(p).toMatch(/never the session.s own (remaining|unfinished) work/i);
  });
  test('the prompt asks for them', () => {
    const p = buildPrompt(sess(), "");
    for (const k of ['"now"', '"findings"', '"forYou"', '"due"', '"steps"', '"finished"']) expect(p).toContain(k);
  });
});

test('a long last message keeps its end (where the question is) and is sent once (owner 7 Dec)', () => {
  const last = 'Here is what I found. ' + 'detail '.repeat(1500) + 'Want me to run that live check once the bench finishes?';
  const p = buildPrompt(sess({ recentTexts: ['Earlier message.', last], lastText: last }), '');
  expect(p).toContain('Want me to run that live check once the bench finishes?');
  expect(p).toContain('Here is what I found.');
  expect(p).toContain('left out by the dashboard');
  expect(p.split('Here is what I found.').length - 1).toBe(1);
  expect(p).toContain('Earlier message.');
});
