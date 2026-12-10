import { test, expect } from 'vitest';
import { displayName, tidyTitle } from '../../src/shared/names';
import { blank, reduce } from '../../src/main/state';
import { parseSummary, buildPrompt } from '../../src/main/summarize';
import { alertsFor } from '../../src/main/voice';
import type { Session } from '../../src/shared/types';

const S = (extra: Partial<Session>): Session => ({ ...blank('s1', 0), project: 'Acme Repo', ...extra });

test('Claude Code\'s own titles are tidied: no "Claude Code", Title Case, at most four words (owner 8 Dec)', () => {
  expect(tidyTitle('Claude Code session dashboard planning')).toBe('Session Dashboard Planning');
  expect(tidyTitle('fix the partner label audit for creator accounts')).toBe('Fix Partner Label Audit');
  expect(tidyTitle('')).toBe('');
});

test('a name you gave wins; otherwise the summary\'s short current name; otherwise the tidied title', () => {
  const titled = reduce(S({}), { kind: 'transcript', sessionId: 's1', entry: { t: 'title', title: 'Claude Code session dashboard planning', at: 0 } }, []);
  expect(displayName(titled)).toBe('Session Dashboard Planning');
  const summed = { ...titled, summary: { about: '', headline: 'h', done: [], next: '', needs: '', at: 0, source: 'haiku' as const, short: 'Dashboard Fixes' } };
  expect(displayName(summed)).toBe('Dashboard Fixes');
  expect(displayName({ ...summed, name: 'Client Corrections', titled: false })).toBe('Client Corrections'); // typed in New session
  expect(displayName({ ...summed, peerName: 'Overseer', peerNamed: true })).toBe('Overseer');               // renamed by you
  // A later Claude Code title replaces an earlier one, never a name you gave.
  const retitled = reduce(titled, { kind: 'transcript', sessionId: 's1', entry: { t: 'title', title: 'Dashboard terminal fixes', at: 1 } }, []);
  expect(displayName(retitled)).toBe('Dashboard Terminal Fixes');
  const mine = reduce(S({ name: 'Client Corrections' }), { kind: 'transcript', sessionId: 's1', entry: { t: 'title', title: 'Other', at: 1 } }, []);
  expect(displayName(mine)).toBe('Client Corrections');
});

test('the summary asks for a short current name and keeps it unless the main work changed', () => {
  const p = buildPrompt(S({ summary: { about: 'a', headline: 'h', done: [], next: '', needs: '', at: 0, source: 'haiku', short: 'Dashboard Planning' } }), 'a');
  expect(p).toMatch(/short: 2 to 4 words/);
  expect(p).toContain('Previous short: Dashboard Planning');
  const out = parseSummary(JSON.stringify({ about: 'Builds the dashboard', headline: 'Fixing terminals', short: 'Dashboard Fixes for the terminal view', done: [], next: '', needs: '' }));
  expect(out?.short).toBe('Dashboard Fixes Terminal View');
});

test('Darrow says what a session needs you for, not just that it does (owner 8 Dec)', () => {
  const was = S({ state: 'work' });
  const box = S({ state: 'ask', askKind: 'prompt', name: 'Plain', choice: { at: 0, questions: [{ question: 'Where should a delivery app rank in the dish order?', header: 'Delivery', multi: false, options: [] }] } });
  expect(alertsFor([was], [box])).toBe('Plain needs you. It asks: Where should a delivery app rank in the dish order?');
  const perm = S({ state: 'ask', askKind: 'prompt', name: 'Plain', status: 'Claude needs your permission to use Bash' });
  expect(alertsFor([was], [perm])).toBe('Plain needs you. It wants permission to use Bash.');
  const q = S({ state: 'ask', askKind: 'question', name: 'Plain', summary: { about: '', headline: 'h', done: [], next: '', needs: 'Should the old drafts be kept?', at: 0, source: 'haiku' } });
  expect(alertsFor([was], [q])).toBe('Plain needs you. It asks: Should the old drafts be kept?');
  expect(alertsFor([was], [S({ state: 'ask', name: 'Plain' })])).toBe('Plain needs you.');
});

test('the name follows the whole job, not each step: a new short name is taken only when the About changes (owner 8 Dec)', async () => {
  const { keepShort } = await import('../../src/main/summarize');
  const prev = { about: 'Builds the corrections report from the plan', short: 'Corrections Report' };
  expect(keepShort(prev, { about: 'Builds the corrections report from the plan', short: 'Task 4 Machine Jobs' })).toBe('Corrections Report');
  expect(keepShort(prev, { about: 'Reviews the signup flow for speed', short: 'Signup Speed Review' })).toBe('Signup Speed Review');
  expect(keepShort(undefined, { about: 'x', short: 'New Job' })).toBe('New Job');
  expect(buildPrompt(S({}), '')).toMatch(/whole job/);
});

test('a reworded About for the same job keeps the name', async () => {
  const { keepShort } = await import('../../src/main/summarize');
  expect(keepShort({ about: 'Builds the corrections report from the plan', short: 'Corrections Report' }, { about: 'Building the corrections report plan, now on task 4', short: 'Task 4 Machine Jobs' })).toBe('Corrections Report');
});

test('each card names the model in use, from the transcript (owner 8 Dec)', async () => {
  const { modelLabel } = await import('../../src/shared/names');
  const { parseLine } = await import('../../src/main/transcript');
  const { detailBits } = await import('../../src/renderer/components/Parts');
  expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5');
  expect(modelLabel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
  expect(modelLabel('claude-sonnet-4-20250514')).toBe('Sonnet 4');
  expect(modelLabel('claude-fable-5-2[1m]')).toBe('Fable 5.2');
  expect(modelLabel('<synthetic>')).toBe('');
  expect(modelLabel(undefined)).toBe('');
  const line = JSON.stringify({ type: 'assistant', timestamp: '2026-12-08T00:00:00Z', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'hi' }] } });
  const [e] = parseLine(line);
  let s = reduce(S({}), { kind: 'transcript', sessionId: 's1', entry: e }, []);
  expect(s.model).toBe('claude-opus-5-5');
  // A synthetic line (an interrupt or an error) never wipes it.
  const syn = parseLine(JSON.stringify({ type: 'assistant', timestamp: '2026-12-08T00:00:01Z', message: { model: '<synthetic>', content: [{ type: 'text', text: 'x' }] } }))[0];
  s = reduce(s, { kind: 'transcript', sessionId: 's1', entry: syn }, []);
  expect(s.model).toBe('claude-opus-5-5');
  expect(detailBits(s)[0]).toBe('Opus 5.5');
});

test('a wait worked out before the other session\'s name was known is named on the next tick (8 Dec)', () => {
  const text = 'acme-repo-29 is fixing them in their push. Pre-pilot round: it starts right after their deploy.';
  const s = S({ state: 'wait', waitsOn: 'their deploy', turnActive: false, lastText: text, since: 5, pending: [] });
  const t = reduce(s, { kind: 'tick', at: 1000 }, ['acme-repo-29']);
  expect(t).toMatchObject({ state: 'wait', waitsOn: 'acme-repo-29', since: 5 });
  // An idle one that now reads as a wait becomes one.
  const i = reduce(S({ state: 'idle', turnActive: false, lastText: text, since: 5 }), { kind: 'tick', at: 1000 }, ['acme-repo-29']);
  expect(i).toMatchObject({ state: 'wait', waitsOn: 'acme-repo-29' });
});
