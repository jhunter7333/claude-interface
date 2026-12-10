// @vitest-environment happy-dom
import { test, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/preact';
import { DarrowAsk } from '../../src/renderer/components/DarrowAsk';
import { _reset } from '../../src/renderer/darrow';

let api: any;
beforeEach(() => {
  api = {
    get: vi.fn(async () => ({ model: 'claude', muted: false, hasDeepseek: true })),
    setModel: vi.fn(async () => {}), setMuted: vi.fn(async () => {}),
    ask: vi.fn(async () => ({ say: 'Telling Skins tab.', draft: { id: 's1', name: 'Skins tab', text: 'Here is the screenshot' } })),
    explain: vi.fn(), onSay: vi.fn(() => () => {}), onHush: vi.fn(() => () => {}),
  };
  (globalThis as any).dash = { darrow: api };
  _reset();
});
afterEach(() => { cleanup(); delete (globalThis as any).dash; });

test('asking sends the question; a drafted message waits for Send, then goes as an answer (spec 7.4: owner confirms the words)', async () => {
  const onAct = vi.fn();
  const { getByPlaceholderText, findByText, getByText, container } = render(<DarrowAsk onAct={onAct} speak={false} />);
  const box = getByPlaceholderText(/Ask Darrow/);
  fireEvent.input(box, { target: { value: 'tell skins tab here is the screenshot' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  expect(api.ask).toHaveBeenCalledWith('tell skins tab here is the screenshot', false);
  await findByText(/Send to Skins tab/);
  expect(onAct).not.toHaveBeenCalled();
  fireEvent.click(getByText('Send'));
  expect(onAct).toHaveBeenCalledWith({ type: 'answer', id: 's1', text: 'Here is the screenshot' });
  expect(container.querySelector('.draft')).toBeNull();
});

test('the model switch flips between Claude and DeepSeek, and mute toggles (owner 7 Dec)', async () => {
  const { getByText } = render(<DarrowAsk onAct={() => {}} speak={false} />);
  fireEvent.click(getByText('DeepSeek'));
  expect(api.setModel).toHaveBeenCalledWith('deepseek');
  expect(getByText('DeepSeek').classList.contains('on')).toBe(true);
  fireEvent.click(getByText('Mute'));
  expect(api.setMuted).toHaveBeenCalledWith(true);
  expect(getByText('Unmute')).toBeTruthy();
});

test('a failed answer says why in plain words', async () => {
  api.ask = vi.fn(async () => ({ say: '', error: 'DeepSeek has no credit' }));
  const { getByPlaceholderText, findByText } = render(<DarrowAsk onAct={() => {}} speak={false} />);
  const box = getByPlaceholderText(/Ask Darrow/);
  fireEvent.input(box, { target: { value: 'hi' } });
  fireEvent.keyDown(box, { key: 'Enter' });
  await findByText(/DeepSeek has no credit/);
});
