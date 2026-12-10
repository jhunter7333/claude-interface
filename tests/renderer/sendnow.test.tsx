// @vitest-environment happy-dom
import { test, expect, vi, afterEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/preact';
import { Conversation } from '../../src/renderer/components/Conversation';

afterEach(cleanup);
const type = (r: ReturnType<typeof render>, text: string) => {
  const box = r.getByPlaceholderText(/Message /) as HTMLTextAreaElement;
  fireEvent.input(box, { target: { value: text } });
  fireEvent.click(r.getByRole('button', { name: /Send/ }));
};

test('a message sent while it works offers Send now, which interrupts so it goes in at once (owner 8 Dec)', async () => {
  const onInterrupt = vi.fn(async () => ({ ok: true }));
  const r = render(<Conversation id="s1" name="x" load={async () => []} working onSend={async () => ({ ok: true })} onInterrupt={onInterrupt} />);
  type(r, 'stop and do this instead');
  const now = await r.findByRole('button', { name: /send now/i });
  fireEvent.click(now);
  expect(onInterrupt).toHaveBeenCalled();
  await waitFor(() => expect(r.queryByRole('button', { name: /send now/i })).toBeNull());
});

test('a message that starts the turn offers no Send now: that would interrupt its own reply', async () => {
  const r = render(<Conversation id="s1" name="x" load={async () => []} working={false} onSend={async () => ({ ok: true })} onInterrupt={async () => ({ ok: true })} />);
  type(r, 'please start');
  r.rerender(<Conversation id="s1" name="x" load={async () => []} working onSend={async () => ({ ok: true })} onInterrupt={async () => ({ ok: true })} />);
  await new Promise(res => setTimeout(res, 20));
  expect(r.queryByRole('button', { name: /send now/i })).toBeNull();
});

test('a refused Send now says why', async () => {
  const r = render(<Conversation id="s1" name="x" load={async () => []} working onSend={async () => ({ ok: true })} onInterrupt={async () => ({ ok: false, reason: 'A prompt is open: answer it in the Terminal tab' })} />);
  type(r, 'now please');
  fireEvent.click(await r.findByRole('button', { name: /send now/i }));
  expect(await r.findByText(/A prompt is open/)).toBeTruthy();
});

test('Send now goes once the session has taken the message in, though it is still working (owner 9 Dec: it stayed after the message went)', async () => {
  const lines: any[] = [];
  const r = render(<Conversation id="s1" name="x" load={async () => [...lines]} working onSend={async () => ({ ok: true })} onInterrupt={async () => ({ ok: true })} />);
  type(r, 'no start, do it all');
  await r.findByRole('button', { name: /send now/i });
  lines.push({ who: 'you', text: 'no start, do it all', at: Date.now() });
  await waitFor(() => expect(r.queryByRole('button', { name: /send now/i })).toBeNull(), { timeout: 2500 });
});

test('the conversation reloads as soon as the session changes, not on its 3-second timer (owner 10 Dec)', async () => {
  const lines: any[] = [];
  const load = async () => [...lines];
  const r = render(<Conversation id="s1" name="x" load={load} stamp={1} />);
  await new Promise(res => setTimeout(res, 50));
  lines.push({ who: 'claude', text: 'Just written.', at: Date.now() });
  r.rerender(<Conversation id="s1" name="x" load={load} stamp={2} />);
  await waitFor(() => expect(r.getByText('Just written.')).toBeTruthy(), { timeout: 500 });
});
