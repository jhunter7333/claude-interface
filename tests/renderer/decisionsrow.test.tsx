// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import { DarrowColumn, darrowLine } from '../../src/renderer/components/DarrowColumn';
import type { DecisionsSnapshot, Session } from '../../src/shared/types';

afterEach(cleanup);
const H = 3_600_000;
const snap = (ages: number[]): DecisionsSnapshot => {
  const now = Date.now();
  const items = ages.map((a, i) => ({ id: `d${i}`, topic: 't', question: `Question ${i}?`, recommend: 'x', options: [], action: 'went-ahead' as const, lasting: false, askedBy: ['S'], askedAt: now - a * H }));
  return { counts: { open: items.length, wentAhead: items.length, skipped: 0, stale: items.filter(i => now - i.askedAt > 24 * H).length, oldestAt: items.length ? Math.min(...items.map(i => i.askedAt)) : null }, items: items.sort((a, b) => a.askedAt - b.askedAt), answeredToday: { count: 0, rules: 0 } };
};
const ask = { id: 'a', name: 'Skins tab', state: 'ask', askKind: 'question', closedAt: null, ended: false, pending: [], agents: [], questions: [], summary: null, lastText: 'Which?', status: '', turnActive: false } as unknown as Session;

test('owner 10 Dec: Decisions row sits below the blocking sessions, grey while all are under 24 h', () => {
  const onDecisions = vi.fn();
  const { container } = render(<DarrowColumn sessions={[ask]} needs={[ask]} decisions={snap([2, 5, 1, 3])} onDecisions={onDecisions} />);
  const btns = Array.from(container.querySelectorAll('.needs > button'));
  expect(btns).toHaveLength(2);
  expect(btns[0].classList.contains('dec')).toBe(false);
  const row = btns[1];
  expect(row.classList.contains('dec')).toBe(true);
  expect(row.classList.contains('late')).toBe(false);
  expect(row.textContent).toContain('Decisions · 4 waiting · oldest 5h');
  expect(row.textContent).toContain('Question 1?'); // the oldest one's question
  fireEvent.click(row);
  expect(onDecisions).toHaveBeenCalled();
  expect(container.querySelector('.needs .nh .n')!.textContent).toBe('1'); // the count is blocking sessions only
});

test('owner 10 Dec: the Decisions row turns orange when one is over 24 h', () => {
  const { container } = render(<DarrowColumn sessions={[]} needs={[]} decisions={snap([30, 2])} onDecisions={() => {}} />);
  const row = container.querySelector('.needs > button.dec')!;
  expect(row.classList.contains('late')).toBe(true);
  expect(row.textContent).toContain('oldest 30h');
  expect(container.querySelector('.needs .none')!.textContent).toBe('Nothing is blocked.');
});

test('owner 10 Dec: no Decisions row when nothing waits', () => {
  const { container } = render(<DarrowColumn sessions={[]} needs={[]} decisions={snap([])} onDecisions={() => {}} />);
  expect(container.querySelector('.needs > button.dec')).toBeNull();
  expect(container.querySelector('.needs .none')!.textContent).toBe('Nothing needs you.');
});

test('owner 10 Dec: Darrow says nothing is blocked but decisions wait', () => {
  const work = { ...ask, id: 'w', name: 'Worker', state: 'work', askKind: null, turnActive: true } as Session;
  expect(darrowLine([work], 4)).toBe('Nothing is blocked. 4 decisions are waiting. Worker is working.');
  expect(darrowLine([work], 1)).toBe('Nothing is blocked. 1 decision is waiting. Worker is working.');
  expect(darrowLine([ask], 4)).toBe('Skins tab needs you.');
  expect(darrowLine([work], 0)).toBe('Nothing needs you. Worker is working.');
});
