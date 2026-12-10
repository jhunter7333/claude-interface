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
