import { test, expect } from 'vitest';
import { blank } from '../../src/main/state';
import { markOf, sinceText } from '../../src/shared/since';
import type { Session } from '../../src/shared/types';

const mk = (x: Partial<Session> = {}): Session => ({ ...blank('a', 0), state: 'work', ...x });
const plan = (done: number) => ({ done, total: 9, label: '', source: 'plan' as const, since: 0 });
const sum = (done: string[], findings: string[] = []) => ({ about: '', headline: '', done, next: '', needs: '', at: 0, source: 'haiku' as const, findings });

test('nothing changed: no strip', () => {
  const s = mk({ progress: plan(3) });
  expect(sinceText(markOf(s, 5), s)).toBeNull();
});

test('plan steps done, new findings and the new state, joined', () => {
  const m = markOf(mk({ progress: plan(3), summary: sum([], ['f1']) }), 5);
  expect(sinceText(m, mk({ progress: plan(5), summary: sum([], ['f1', 'f2']) }))).toBe('2 tasks done · 1 new finding');
  expect(sinceText(m, mk({ progress: plan(4), state: 'wait', waitsOn: 'acme-repo-29', summary: sum([], ['f1']) }))).toBe('1 task done · now waiting on acme-repo-29');
  expect(sinceText(m, mk({ progress: plan(3), state: 'ask', summary: sum([], ['f1']) }))).toBe('now needs you');
  expect(sinceText(m, mk({ progress: plan(3), state: 'ready', summary: sum([], ['f1']) }))).toBe('finished');
});

test('without a plan, new done items count as tasks', () => {
  const m = markOf(mk({ summary: sum(['a']) }), 5);
  expect(sinceText(m, mk({ summary: sum(['a', 'b', 'c']) }))).toBe('2 tasks done');
});

test('waiting on someone else than before counts as a change', () => {
  const m = markOf(mk({ state: 'wait', waitsOn: 'A' }), 5);
  expect(sinceText(m, mk({ state: 'wait', waitsOn: 'A' }))).toBeNull();
  expect(sinceText(m, mk({ state: 'wait', waitsOn: 'B' }))).toBe('now waiting on B');
});
