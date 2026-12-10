// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/preact';
import { AccountButton } from '../../src/renderer/components/AccountButton';

afterEach(cleanup);

test('the top bar names the account in use and switches it through Claude Code\'s sign-in (owner 8 Dec)', async () => {
  let running = true;
  let who = { email: 'one@x.co', org: 'One', plan: 'max' };
  const api = {
    status: vi.fn(async () => who),
    login: vi.fn(async () => {}),
    poll: vi.fn(async () => (running ? { running: true } : { running: false, account: who })),
    cancel: vi.fn(async () => {}),
  };
  const r = render(<AccountButton api={api} pollMs={10} terminal={name => <div data-testid="term">{name}</div>} />);
  const btn = await r.findByRole('button', { name: /one@/ });
  fireEvent.click(btn);
  expect(api.login).toHaveBeenCalled();
  expect(await r.findByTestId('term')).toBeTruthy();
  expect(r.getByText(/browser/i)).toBeTruthy();
  // Signed in to the other account in the browser: the sign-in ends, the panel closes, the button shows the new one.
  who = { email: 'two@x.co', org: 'Two', plan: 'max' }; running = false;
  await waitFor(() => expect(r.queryByTestId('term')).toBeNull());
  expect(await r.findByRole('button', { name: /two@/ })).toBeTruthy();
});

test('Cancel stops the sign-in and keeps the account', async () => {
  const api = { status: vi.fn(async () => ({ email: 'one@x.co', org: '', plan: '' })), login: vi.fn(async () => {}), poll: vi.fn(async () => ({ running: true })), cancel: vi.fn(async () => {}) };
  const r = render(<AccountButton api={api} pollMs={10} terminal={() => <div data-testid="term" />} />);
  fireEvent.click(await r.findByRole('button', { name: /one@/ }));
  fireEvent.click(await r.findByRole('button', { name: /Cancel/ }));
  expect(api.cancel).toHaveBeenCalled();
  await waitFor(() => expect(r.queryByTestId('term')).toBeNull());
});
