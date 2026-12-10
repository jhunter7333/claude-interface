import { test, expect, vi } from 'vitest';
import { Voice, alertsFor } from '../../src/main/voice';
import { blank } from '../../src/main/state';
import type { Session } from '../../src/shared/types';

const deps = (over: Partial<ConstructorParameters<typeof Voice>[0]> = {}) => ({
  keys: () => ({ elevenlabs: 'el' }),
  fetch: vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) })) as any,
  play: vi.fn(async () => {}), say: vi.fn(async () => {}), write: vi.fn(), muted: () => false, tmp: '/t', ...over,
});

test('speaks one line at a time with ElevenLabs, in order', async () => {
  const d = deps();
  const v = new Voice(d);
  const a = v.speak('one'), b = v.speak('two');
  await Promise.all([a, b]);
  expect(d.play).toHaveBeenCalledTimes(2);
  const body = JSON.parse((d.fetch.mock.calls[0] as any)[1].body);
  expect(body.text).toBe('one');
  expect((d.fetch.mock.calls[0] as any)[0]).toContain('/text-to-speech/8HgDouPz4yI9mKigQKEG');
  expect((d.fetch.mock.calls[0] as any)[1].headers['xi-api-key']).toBe('el');
});

test('falls back to the Mac voice when ElevenLabs fails or has no key; silent when muted', async () => {
  const d1 = deps({ fetch: vi.fn(async () => ({ ok: false, status: 401 })) as any });
  await new Voice(d1).speak('hi');
  expect(d1.say).toHaveBeenCalledWith('hi');
  const d2 = deps({ keys: () => ({}) });
  await new Voice(d2).speak('hi');
  expect(d2.say).toHaveBeenCalledWith('hi');
  expect(d2.fetch).not.toHaveBeenCalled();
  const d3 = deps({ muted: () => true });
  await new Voice(d3).speak('hi');
  expect(d3.say).not.toHaveBeenCalled();
  expect(d3.play).not.toHaveBeenCalled();
});

test('alerts: a session newly needing you or stalling, and a team finishing; routine changes stay quiet', () => {
  const s = (id: string, state: Session['state'], extra: Partial<Session> = {}): Session => ({ ...blank(id, 0), name: id, state, ...extra });
  const before = [s('a', 'work'), s('b', 'work'), s('c', 'work', { group: 'g' }), s('d', 'work', { group: 'g' })];
  const after = [s('a', 'ask'), s('b', 'stall'), s('c', 'ready', { group: 'g' }), s('d', 'ready', { group: 'g' })];
  expect(alertsFor(before, after)).toBe('a needs you. b has gone quiet. Team g has finished.');
  expect(alertsFor([s('a', 'work')], [s('a', 'wait')])).toBe('');
  expect(alertsFor([s('a', 'ask')], [s('a', 'ask')])).toBe('');
});

test('tells when the voice really starts, with how long it lasts, and when it ends (owner 7 Dec: the words ran ahead of him)', async () => {
  const order: string[] = [];
  const d = deps({ fetch: vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(32000) })) as any, play: vi.fn(async () => { order.push('play'); }) });
  await new Voice(d).speak('hello there', { start: ms => order.push(`start ${ms}`), end: () => order.push('end') });
  expect(order).toEqual(['start 2000', 'play', 'end']); // 32,000 bytes at 128 kbit/s = 2 s
  const order2: string[] = [];
  await new Voice(deps({ keys: () => ({}) })).speak('one two three four', { start: ms => order2.push(`start ${ms}`), end: () => order2.push('end') });
  expect(order2).toEqual(['start 1600', 'end']); // the Mac voice: about 400 ms a word
  const order3: string[] = [];
  await new Voice(deps({ muted: () => true })).speak('hi', { start: () => order3.push('start'), end: () => order3.push('end') });
  expect(order3).toEqual([]);
});
