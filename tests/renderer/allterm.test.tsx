// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import type { Session } from '../../src/shared/types';

vi.mock('../../src/renderer/components/Terminal', () => ({ Terminal: ({ sessionId }: { sessionId: string }) => <div class="term" data-id={sessionId} />, useTermTitle: () => '' }));
const { AllTerminals } = await import('../../src/renderer/components/AllTerminals');
afterEach(() => { cleanup(); delete (globalThis as any).dash; });
const mk = (id: string, extra: Partial<Session> = {}) => ({ id, name: id, project: 'p', state: 'work', owned: true, tmuxName: `t-${id}`, closedAt: null, ended: false, pending: [], agents: [], ...extra }) as Session;

test('every session the app runs gets a terminal tile; needs-you tiles are outlined; outside sessions are left out (spec 7.5)', async () => {
  (globalThis as any).dash = { shells: { list: vi.fn(async () => ['shell-1']), add: vi.fn(async () => 'shell-2'), close: vi.fn(async () => {}) } };
  const { container, findByText } = render(<AllTerminals sessions={[mk('a'), mk('b', { state: 'ask' }), mk('c', { owned: false, tmuxName: null }), mk('d', { closedAt: 5 })]} onClose={() => {}} />);
  await findByText('shell-1');
  expect(Array.from(container.querySelectorAll('.term')).map(t => (t as HTMLElement).dataset.id)).toEqual(['t-a', 't-b', 'shell-1']);
  expect(container.querySelector('.atile.turn')?.textContent).toContain('b');
});

test('clicking a tile enlarges it; + Shell opens a plain shell; G or Esc returns', async () => {
  const add = vi.fn(async () => 'shell-1');
  (globalThis as any).dash = { shells: { list: vi.fn(async () => []), add, close: vi.fn() } };
  const onClose = vi.fn();
  const { container, getByText, findByText } = render(<AllTerminals sessions={[mk('a'), mk('b')]} onClose={onClose} />);
  fireEvent.click(container.querySelectorAll('.atile .ah')[1] as HTMLElement);
  expect(container.querySelector('.atile.big')?.textContent).toContain('b');
  fireEvent.click(getByText('+ Shell'));
  await findByText('shell-1');
  expect(add).toHaveBeenCalled();
  fireEvent.keyDown(window, { key: 'g' });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(2);
});
