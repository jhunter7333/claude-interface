// @vitest-environment happy-dom
import { test, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/preact';
import { TopBar } from '../../src/renderer/components/TopBar';
afterEach(cleanup);

test('the session count is the sessions on the board: not closed and not ended (owner 7 Dec: said 13 with 4 open)', () => {
  const s = (o: object) => ({ closedAt: null, ended: false, ...o }) as any;
  const snapshot = { sessions: [s({}), s({}), s({ ended: true }), s({ closedAt: 5 })], limits: { fiveHour: null, sevenDay: null }, at: 1 } as any;
  const { container } = render(<TopBar snapshot={snapshot} onNew={() => {}} onJump={() => {}} />);
  expect(container.textContent).toContain('2 sessions');
});

test('Support opens a session that knows this dashboard (owner 9 Dec)', () => {
  const snapshot = { sessions: [], limits: { fiveHour: null, sevenDay: null }, at: 1 } as any;
  let asked = 0;
  const { getByText } = render(<TopBar snapshot={snapshot} onNew={() => {}} onJump={() => {}} onSupport={() => { asked++; }} />);
  getByText('Support').click();
  expect(asked).toBe(1);
});

test('owner 10 Dec: Decisions button shows the count and turns orange only when something is over a day old', () => {
  const snap = (open: number, stale: number) => ({ sessions: [], limits: { fiveHour: null, sevenDay: null }, at: 1,
    decisions: { counts: { open, wentAhead: open, skipped: 0, stale, oldestAt: 1 }, items: [], answeredToday: { count: 0, rules: 0 } } }) as any;
  const btn = (c: Element) => c.querySelector('.decbtn');
  let r = render(<TopBar snapshot={snap(6, 1)} onNew={() => {}} onJump={() => {}} onDecisions={() => {}} />);
  expect(btn(r.container)?.textContent).toContain('Decisions');
  expect(btn(r.container)?.textContent).toContain('6');
  expect(btn(r.container)?.classList.contains('stale')).toBe(true);
  cleanup();
  r = render(<TopBar snapshot={snap(3, 0)} onNew={() => {}} onJump={() => {}} onDecisions={() => {}} />);
  expect(btn(r.container)?.classList.contains('stale')).toBe(false);
  cleanup();
  r = render(<TopBar snapshot={snap(0, 0)} onNew={() => {}} onJump={() => {}} onDecisions={() => {}} />);
  expect(btn(r.container)).toBeNull();
});
