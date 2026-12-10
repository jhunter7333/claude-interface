// @vitest-environment happy-dom
import { test, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/preact';
import { Grow } from '../../src/renderer/components/Grow';

test('Enter sends and lets go of the keyboard, so Esc and the arrows work on the board straight after (owner 8 Dec)', () => {
  const onSend = vi.fn();
  const { container } = render(<Grow value="hi" onValue={() => {}} onSend={onSend} />);
  const box = container.querySelector('textarea')!;
  box.focus();
  expect(document.activeElement).toBe(box);
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(onSend).toHaveBeenCalled();
  expect(document.activeElement).not.toBe(box);
  // Shift+Enter is a new line: it keeps the box.
  box.focus();
  fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
  expect(document.activeElement).toBe(box);
});
