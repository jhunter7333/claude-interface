// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, screen } from '@testing-library/preact';
import { Questions } from '../../src/renderer/components/Questions';
afterEach(cleanup);

const open = [{ text: 'What should I test? For example, a branch or a PR. A short description is enough.', choices: [] }];

test('on the board, an open question shows its question in bold and an Answer button, not a reply box (owner 7 Dec)', () => {
  const onOpen = vi.fn();
  const { container } = render(<Questions questions={open} compact onOpen={onOpen} onSend={() => {}} />);
  expect(container.querySelector('input')).toBeNull();
  expect(container.querySelector('.qa b')!.textContent).toBe('What should I test?');
  fireEvent.click(screen.getByRole('button', { name: /Answer/ }));
  expect(onOpen).toHaveBeenCalled();
});

test('open in focus, the reply box is there; quick choices still answer from the board', () => {
  const onSend = vi.fn();
  render(<Questions questions={open} onSend={onSend} />);
  expect(screen.getByPlaceholderText('Reply…')).toBeTruthy();
  cleanup();
  render(<Questions questions={[{ text: 'Should I push it?', choices: ['Yes', 'No'] }]} compact onOpen={() => {}} onSend={onSend} />);
  fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
  fireEvent.click(screen.getByRole('button', { name: /Send/ }));
  expect(onSend).toHaveBeenCalledWith('Yes');
});
