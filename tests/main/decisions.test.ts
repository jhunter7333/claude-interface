import { test, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readOpen, decisionCounts, toView, answerDecision, namesMap, readDecisions } from '../../src/main/decisions';
import type { Decision, Session } from '../../src/shared/types';

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const mk = (id: string, over: Partial<Decision> = {}): Decision => ({
  id, askedAt: NOW - 3_600_000, topic: 'menus', question: `Q ${id}?`, recommend: 'Daily', options: ['Daily', 'Weekly'], lasting: true, action: 'went-ahead',
  askers: [{ sessionId: 's1', cwd: '/Users/x/Code/Milkcrate', branch: 'main', at: NOW }], ...over,
});
const store = (items: Decision[]) => {
  const root = mkdtempSync(join(tmpdir(), 'dec-'));
  mkdirSync(join(root, 'open'), { recursive: true });
  for (const d of items) writeFileSync(join(root, 'open', `${d.id}.json`), JSON.stringify(d));
  return root;
};

test('owner 10 Dec: counts open, went-ahead, skipped and stale decisions', () => {
  const items = [mk('a'), mk('b'), mk('c', { action: 'skipped', askedAt: NOW - 25 * 3_600_000 })];
  expect(decisionCounts(items, NOW)).toMatchObject({ open: 3, wentAhead: 2, skipped: 1, stale: 1, oldestAt: NOW - 25 * 3_600_000 });
});

test('owner 10 Dec: a corrupt file is skipped', () => {
  const root = store([mk('a')]);
  writeFileSync(join(root, 'open', 'bad.json'), '{nope');
  writeFileSync(join(root, 'open', 'odd.json'), '{"id":1}');
  expect(readOpen(root).map(d => d.id)).toEqual(['a']);
  expect(readOpen(join(root, 'missing'))).toEqual([]);
});

test('owner 10 Dec: answering from the app moves the file once', () => {
  const root = store([mk('20261210-1200-ab12')]);
  const id = '20261210-1200-ab12';
  expect(answerDecision(root, id, { text: 'Weekly', via: 'app', rule: true, undo: false }, NOW)).toEqual({ ok: true });
  expect(existsSync(join(root, 'open', `${id}.json`))).toBe(false);
  const d = JSON.parse(readFileSync(join(root, 'answered', `${id}.json`), 'utf8'));
  expect(d.answer).toMatchObject({ text: 'Weekly', via: 'app', rule: true, ruleAdded: false, undo: false, delivered: [] });
  expect(answerDecision(root, id, { text: 'Other', via: 'phone', rule: false, undo: false }, NOW)).toEqual({ ok: false, reason: 'gone' });
  expect(JSON.parse(readFileSync(join(root, 'answered', `${id}.json`), 'utf8')).answer.text).toBe('Weekly');
  expect(readdirSync(join(root, 'answered')).filter(f => f.endsWith('.tmp'))).toEqual([]);
});

test('owner 10 Dec: an empty or over-long answer is refused', () => {
  const root = store([mk('a')]);
  expect(answerDecision(root, 'a', { text: '', via: 'app', rule: false, undo: false }, NOW)).toEqual({ ok: false, reason: 'bad' });
  expect(answerDecision(root, 'a', { text: 'x'.repeat(2001), via: 'app', rule: false, undo: false }, NOW)).toEqual({ ok: false, reason: 'bad' });
  expect(answerDecision(root, '../evil', { text: 'x', via: 'app', rule: false, undo: false }, NOW)).toEqual({ ok: false, reason: 'bad' });
  expect(existsSync(join(root, 'open', 'a.json'))).toBe(true);
});

test('owner 10 Dec: names map uses the board name and liveness', () => {
  const s = (id: string, over: object) => ({ id, name: 'raw-name', cwd: '/x/y', closedAt: null, ended: false, ...over }) as unknown as Session;
  const m = namesMap([s('s1', { name: 'Partners ticks' }), s('s2', { closedAt: 5 })]);
  expect(m.s1.live).toBe(true);
  expect(m.s2.live).toBe(false);
  expect(m.s1.name).toBeTruthy();
  expect(toView(mk('a'), { s1: { name: 'Partners ticks', live: true } }).askedBy).toEqual(['Partners ticks']);
  expect(toView(mk('a'), {}).askedBy).toEqual(['Milkcrate (main)']);
});

test('owner 10 Dec: the snapshot lists oldest first and counts what was answered today', () => {
  const root = store([mk('b', { askedAt: NOW - 100 }), mk('a', { askedAt: NOW - 5000 })]);
  answerDecision(root, 'b', { text: 'x', via: 'app', rule: true, undo: false }, NOW);
  const r = readDecisions(root, {}, NOW);
  expect(r.items.map(i => i.id)).toEqual(['a']);
  expect(r.answeredToday).toEqual({ count: 1, rules: 1 });
});

test('owner 10 Dec: toView carries each asker\'s status: working, idle or closed', () => {
  const d = mk('a', { askers: [
    { sessionId: 's1', cwd: '/x/A', branch: null, at: NOW }, { sessionId: 's2', cwd: '/x/B', branch: null, at: NOW }, { sessionId: 's3', cwd: '/x/C', branch: null, at: NOW }, { sessionId: null, cwd: '/x/D', branch: null, at: NOW }] });
  const v = toView(d, { s1: { name: 'One', live: true, state: 'working' }, s2: { name: 'Two', live: true, state: 'idle' }, s3: { name: 'Three', live: false, state: 'closed' } });
  expect(v.askers).toEqual([{ name: 'One', state: 'working' }, { name: 'Two', state: 'idle' }, { name: 'Three', state: 'closed' }, { name: 'D', state: 'closed' }]);
});

test('owner 10 Dec: an open copy of an answered id is dropped and deleted', () => {
  const root = store([mk('20261210-1200-ab12'), mk('20261210-1300-cd34')]);
  mkdirSync(join(root, 'answered'), { recursive: true });
  writeFileSync(join(root, 'answered', '20261210-1200-ab12.json'), JSON.stringify(mk('20261210-1200-ab12')));
  expect(readOpen(root).map(d => d.id)).toEqual(['20261210-1300-cd34']);
  expect(existsSync(join(root, 'open', '20261210-1200-ab12.json'))).toBe(false);
});

test('owner 10 Dec: the app answers under the same item lock decide uses', () => {
  const root = store([mk('20261210-1200-ab12')]);
  mkdirSync(join(root, '.locks', '20261210-1200-ab12'), { recursive: true });
  const t = Date.now();
  expect(answerDecision(root, '20261210-1200-ab12', { text: 'x', via: 'app', rule: false, undo: false }, NOW)).toEqual({ ok: false, reason: 'gone' });
  expect(Date.now() - t).toBeGreaterThan(2500); // waited for the holder
  expect(existsSync(join(root, 'open', '20261210-1200-ab12.json'))).toBe(true);
});
