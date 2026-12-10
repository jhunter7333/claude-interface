// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import type { BoardSnapshot, Session } from '../../src/shared/types';
import { P2 } from './p2';

vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    options: any = {}; el: HTMLElement | null = null;
    open(host: HTMLElement) { this.el = document.createElement('textarea'); this.el.className = 'xterm-fake'; host.appendChild(this.el); }
    loadAddon() {} write() {} focus() { this.el?.focus(); } dispose() {}
    onData() { return { dispose() {} }; } onSelectionChange() { return { dispose() {} }; }
    getSelection() { return ''; } get cols() { return 80; } get rows() { return 24; }
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: class { fit() {} } }));
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class { onContextLoss() {} dispose() {} } }));

const { Board } = await import('../../src/renderer/app');
afterEach(cleanup);

const mk = (id: string, state: Session['state'] = 'work'): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: id,
  state, askKind: state === 'ask' ? 'yourTurn' : null, since: 0, status: 's', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2,
});
const { AlertsSwitch } = await import('../../src/renderer/components/TopBar');
const { act } = await import('preact/test-utils');

test('Mac alerts (10 Dec): clicking a notification opens that session, and clicking again keeps it open', async () => {
  let opener: (id: string) => void = () => {};
  (globalThis as any).dash = { onSnapshot: () => () => {}, onOpen: (cb: any) => { opener = cb; return () => {}; }, term: { attach: async () => {}, input() {}, resize() {}, detach() {}, onData: () => () => {} } };
  const snapshot: BoardSnapshot = { sessions: [mk('a'), mk('b')], limits: { fiveHour: null, sevenDay: null }, at: 1 };
  const { container } = render(<Board snapshot={snapshot} initialExpanded={[]} onUi={() => {}} />);
  const open = () => (container.querySelector('.k7.xp') as HTMLElement | null)?.dataset.key;
  await act(() => opener('b'));
  expect(open()).toBe('b');
  await act(() => opener('b'));
  expect(open()).toBe('b');
  delete (globalThis as any).dash;
});

test('Mac alerts (10 Dec): the Alerts switch shows the setting and saves a new one', async () => {
  const set = vi.fn(async () => {});
  (globalThis as any).dash = { onSnapshot: () => () => {}, alerts: { get: async () => 'needs', set } };
  const { container, findByText } = render(<AlertsSwitch />);
  expect((await findByText('Needs you')).className).toBe('on');
  fireEvent.click(await findByText('Everything'));
  expect(set).toHaveBeenCalledWith('all');
  expect(container.querySelector('button.on')?.textContent).toBe('Everything');
  delete (globalThis as any).dash;
});

test('Add phone (10 Dec): shows a one-time code and the paired phones, each removable', async () => {
  const remove = vi.fn(async (_id: string) => {});
  let list = [{ id: 'p1', name: 'iPhone', at: 1, push: true }];
  (globalThis as any).dash = { onSnapshot: () => () => {}, alerts: { get: async () => 'needs', set: async () => {} },
    phone: { code: async () => '123456', list: async () => list, remove: async (id: string) => { await remove(id); list = []; } } };
  const { findByText, container } = render(<AlertsSwitch />);
  fireEvent.click(await findByText('Add phone'));
  expect((await findByText('123 456')).className).toBe('paircode');
  expect(container.textContent).toContain('alerts on');
  fireEvent.click(await findByText('Remove'));
  await vi.waitFor(() => expect(container.textContent).not.toContain('alerts on'));
  expect(remove).toHaveBeenCalledWith('p1');
  delete (globalThis as any).dash;
});
