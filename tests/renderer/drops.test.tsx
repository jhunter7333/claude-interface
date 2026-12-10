// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/preact';
import { Conversation, attachText } from '../../src/renderer/components/Conversation';

afterEach(cleanup);
const png = (name: string) => new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });
const setup = (x: Record<string, unknown> = {}) => {
  const onSend = vi.fn(async (_t: string) => ({ ok: true }));
  const filePath = vi.fn((f: File) => (f.name === 'nopath.png' ? '' : `/Users/me/Desktop/${f.name}`));
  let n = 0;
  const saveImage = vi.fn(async () => `/private/tmp/dash-drops/paste-${++n}.png`);
  const r = render(<Conversation id="s1" name="x" load={async () => []} onSend={onSend} filePath={filePath} saveImage={saveImage} {...x} />);
  return { r, onSend, filePath, saveImage, reply: r.container.querySelector('.reply') as HTMLElement };
};

test('paths go after the text, escaped the way a terminal drop is (owner 9 Dec)', () => {
  expect(attachText('look at this', ['/tmp/Screen Shot 1.png', '/a/b(2).txt'])).toBe('look at this\n\n/tmp/Screen\\ Shot\\ 1.png /a/b\\(2\\).txt');
  expect(attachText('', ['/a/b.png'])).toBe('/a/b.png');
  expect(attachText('just text', [])).toBe('just text');
});

test('a screenshot dropped on the message box shows as a chip and goes with the message (owner 9 Dec)', async () => {
  const { r, onSend, reply } = setup();
  fireEvent.drop(reply, { dataTransfer: { files: [png('Screen Shot.png')], types: ['Files'] } });
  expect(await r.findByText('Screen Shot.png')).toBeTruthy();
  fireEvent.input(r.getByPlaceholderText(/Message /), { target: { value: 'what is wrong here?' } });
  fireEvent.click(r.getByRole('button', { name: /Send/ }));
  expect(onSend).toHaveBeenCalledWith('what is wrong here?\n\n/private/tmp/dash-drops/paste-1.png', { files: true });
  await waitFor(() => expect(r.queryByText('Screen Shot.png')).toBeNull());
});

test('a file alone can be sent, and × takes one off before sending', async () => {
  const { r, onSend, reply } = setup();
  fireEvent.drop(reply, { dataTransfer: { files: [png('a.png'), png('b.png')], types: ['Files'] } });
  await r.findByText('b.png');
  fireEvent.click(r.getByRole('button', { name: 'Remove a.png' }));
  fireEvent.click(r.getByRole('button', { name: /Send/ }));
  expect(onSend).toHaveBeenCalledWith('/private/tmp/dash-drops/paste-2.png', { files: true });
});

test('a pasted screenshot (no file behind it) is saved first, then attached', async () => {
  const { r, saveImage } = setup();
  const box = r.getByPlaceholderText(/Message /);
  const file = png('nopath.png');
  fireEvent.paste(box, { clipboardData: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }], files: [file], getData: () => '' } });
  await waitFor(() => expect(saveImage).toHaveBeenCalled());
  expect(await r.findByText('nopath.png')).toBeTruthy();
});

test('pasting plain text is left to the box as before', () => {
  const { r, saveImage } = setup();
  const box = r.getByPlaceholderText(/Message /);
  const ev = fireEvent.paste(box, { clipboardData: { items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }], files: [], getData: () => 'hi' } });
  expect(ev).toBe(true); // not prevented
  expect(saveImage).not.toHaveBeenCalled();
});

test('a dropped image is always copied by the app first (the screenshot thumbnail file vanishes), and files go as a paste (owner 9 Dec)', async () => {
  const { r, onSend, reply, saveImage } = setup();
  fireEvent.drop(reply, { dataTransfer: { files: [png('Screenshot 2026-12-09 at 2.50.11 pm.png')], types: ['Files'] } });
  await waitFor(() => expect(saveImage).toHaveBeenCalled());
  expect(await r.findByText(/^Screenshot 2026-12-09 at 2.50.11/)).toBeTruthy();
  fireEvent.click(r.getByRole('button', { name: /Send/ }));
  expect(onSend).toHaveBeenCalledWith('/private/tmp/dash-drops/paste-1.png', { files: true });
});

test('a dropped file that is not an image keeps its own path', async () => {
  const { r, onSend, reply, saveImage } = setup();
  fireEvent.drop(reply, { dataTransfer: { files: [new File(['x'], 'notes.md', { type: 'text/markdown' })], types: ['Files'] } });
  await r.findByText('notes.md');
  fireEvent.click(r.getByRole('button', { name: /Send/ }));
  expect(onSend).toHaveBeenCalledWith('/Users/me/Desktop/notes.md', { files: true });
  expect(saveImage).not.toHaveBeenCalled();
});

test('files can be dropped anywhere on the conversation, not only the message box; it shows where they will go (owner 9 Dec)', async () => {
  const { r } = setup();
  const cv = r.container.querySelector('.cv') as HTMLElement;
  const msgs = cv.querySelector('.msgs') as HTMLElement;
  fireEvent.dragOver(msgs, { dataTransfer: { types: ['Files'], files: [] } });
  expect(cv.classList.contains('over')).toBe(true);
  expect(r.getByText('Drop to attach')).toBeTruthy();
  fireEvent.drop(msgs, { dataTransfer: { files: [new File(['x'], 'notes.md', { type: 'text/markdown' })], types: ['Files'] } });
  expect(await r.findByText('notes.md')).toBeTruthy();
  expect(cv.classList.contains('over')).toBe(false);
});
