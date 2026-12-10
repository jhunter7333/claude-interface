// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/preact';
import { NewSession } from '../../src/renderer/components/NewSession';
afterEach(cleanup);

const props = (over = {}) => ({
  recentDirs: ['/Users/x/backend', '/Users/x/Acme Repo'], setups: ['Build team'],
  countTasks: vi.fn(async () => ({ done: 0, total: 9 })), pickFile: vi.fn(async () => '/p/plan.md'), pickFolder: vi.fn(async () => null),
  onStart: vi.fn(), onStartSetup: vi.fn(), onSaveSetup: vi.fn(), onClose: vi.fn(), ...over,
});

test('Enter starts a session with the typed prompt, chosen project, kind and name', () => {
  const p = props();
  render(<NewSession {...p} />);
  fireEvent.input(screen.getByPlaceholderText(/What should it do/), { target: { value: 'fix the photo tests' } });
  fireEvent.click(screen.getByRole('button', { name: 'Acme Repo' }));
  fireEvent.click(screen.getByRole('button', { name: /Fix tests/ }));
  fireEvent.input(screen.getByPlaceholderText(/Claude names it/), { target: { value: 'Photo fixer' } });
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart).toHaveBeenCalledWith({ prompt: 'fix the photo tests', cwd: '/Users/x/Acme Repo', kind: 'Fix tests', name: 'Photo fixer' });
});

test('owner 10 Dec: the planning button reads "Interview me" and still starts a Planning session', () => {
  const p = props();
  render(<NewSession {...p} />);
  expect(screen.queryByRole('button', { name: /^Planning/ })).toBeNull();
  fireEvent.input(screen.getByPlaceholderText(/What should it do/), { target: { value: 'partner page filters' } });
  fireEvent.click(screen.getByRole('button', { name: /Interview me/ }));
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'Planning', prompt: 'partner page filters' }));
});

test('Escape closes; a saved setup starts by name', () => {
  const p = props();
  render(<NewSession {...p} />);
  fireEvent.click(screen.getByText('Build team'));
  expect(p.onStartSetup).toHaveBeenCalledWith('Build team');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(p.onClose).toHaveBeenCalled();
});

test('Build from a plan shows the task count of the chosen plan', async () => {
  const p = props();
  render(<NewSession {...p} />);
  fireEvent.click(screen.getByRole('button', { name: /Build from a plan/ }));
  fireEvent.click(screen.getByRole('button', { name: /Choose plan/ }));
  expect(await screen.findByText('9 tasks found')).toBeTruthy();
});

test('no name typed: the name is left for Claude to choose (owner 7 Dec)', () => {
  const p = props();
  render(<NewSession {...p} />);
  fireEvent.input(screen.getByPlaceholderText(/What should it do/), { target: { value: 'plan the weekly report email' } });
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart.mock.calls[0][0].name).toBe('');
});

test('Enter in the setup name box saves the setup and does not start a session', () => {
  const p = props();
  render(<NewSession {...p} />);
  const box = screen.getByPlaceholderText('Setup name');
  fireEvent.input(box, { target: { value: 'Morning' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(p.onSaveSetup).toHaveBeenCalledWith('Morning');
  expect(p.onStart).not.toHaveBeenCalled();
});

test('options: explain first, model, new worktree and join a team go into the request (owner 7 Dec)', () => {
  const p = props({ teams: ['OVERSEER'] });
  render(<NewSession {...p} />);
  fireEvent.click(screen.getByRole('button', { name: /Review/ }));
  fireEvent.click(screen.getByRole('button', { name: /Explain first/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Fable' }));
  fireEvent.click(screen.getByRole('button', { name: /New worktree/ }));
  fireEvent.click(screen.getByRole('button', { name: 'OVERSEER' }));
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'Review', explainFirst: true, model: 'fable', worktree: true, group: 'OVERSEER' }));
});

test('Pick up a handoff needs a handoff file before it can start', async () => {
  const p = props({ pickFile: vi.fn(async () => '/p/HANDOFF.md') });
  render(<NewSession {...p} />);
  fireEvent.click(screen.getByRole('button', { name: /Pick up a handoff/ }));
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Choose handoff/ }));
  await screen.findByText('/p/HANDOFF.md');
  fireEvent.keyDown(window, { key: 'Enter', metaKey: true });
  expect(p.onStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'Pick up a handoff', handoffPath: '/p/HANDOFF.md' }));
});

test('owner 10 Dec: a Notes button opens To do and Notes beside New session, without closing it', () => {
  const onNotes = vi.fn(), p = props();
  render(<NewSession {...p} onNotes={onNotes} />);
  fireEvent.click(screen.getByRole('button', { name: 'Notes' }));
  expect(onNotes).toHaveBeenCalledTimes(1);
  expect(p.onClose).not.toHaveBeenCalled();
});
