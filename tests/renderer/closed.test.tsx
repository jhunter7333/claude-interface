// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import { ClosedToday } from '../../src/renderer/components/ClosedToday';
import type { Session } from '../../src/shared/types';

afterEach(cleanup);
const mk = (id: string, extra: Partial<Session>) => ({ id, name: id, project: 'p', state: 'idle', closedAt: null, ended: false, lastEventAt: 0, ...extra }) as Session;

test('Closed today lists sessions closed since midnight, newest first, and reopens one (spec 7.5)', () => {
  const now = new Date(2026, 11, 7, 14, 0).getTime();
  const today = new Date(2026, 11, 7, 9, 30).getTime(), later = new Date(2026, 11, 7, 11, 5).getTime(), yesterday = new Date(2026, 11, 6, 22, 0).getTime();
  const onAct = vi.fn();
  const { getByText, queryByText, container } = render(<ClosedToday now={now} onAct={onAct} sessions={[
    mk('Old one', { closedAt: yesterday }), mk('Morning', { closedAt: today }), mk('Late', { closedAt: later }), mk('Open', {}),
  ]} />);
  fireEvent.click(getByText(/Closed today/));
  expect(Array.from(container.querySelectorAll('.crow b')).map(b => b.textContent)).toEqual(['Late', 'Morning']);
  expect(queryByText('Old one')).toBeNull();
  fireEvent.click(container.querySelectorAll('.crow button')[1] as HTMLElement);
  expect(onAct).toHaveBeenCalledWith({ type: 'reopen', id: 'Morning' });
});

test('nothing closed today: no button', () => {
  const { container } = render(<ClosedToday now={Date.now()} onAct={() => {}} sessions={[mk('Open', {})]} />);
  expect(container.textContent).toBe('');
});
