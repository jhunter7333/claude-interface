import { test, expect, vi } from 'vitest';
import { askPrompt, explainPrompt, parseKeys, parseReply, think } from '../../src/main/brain';
import { blank } from '../../src/main/state';
import type { Session } from '../../src/shared/types';

test('only the two keys are taken from the env file, quotes and export stripped', () => {
  const k = parseKeys('# c\nexport DEEPSEEK_API_KEY="ds-1"\nELEVENLABS_API_KEY=el-2\nOTHER=x\n');
  expect(k).toEqual({ deepseek: 'ds-1', elevenlabs: 'el-2' });
});

test('Claude goes through the subscription runner and the envelope is unwrapped', async () => {
  const claude = vi.fn(async () => JSON.stringify({ result: 'hello' }));
  expect(await think('q', 'claude', { claude, fetch: vi.fn() as any, keys: () => ({}) })).toBe('hello');
  expect(claude).toHaveBeenCalledWith('q');
});

test('DeepSeek uses its API with the key; no credit and no key give plain errors', async () => {
  const ok = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hi' } }] }) }));
  expect(await think('q', 'deepseek', { claude: vi.fn(), fetch: ok as any, keys: () => ({ deepseek: 'k' }) })).toBe('hi');
  const [url, init] = (ok.mock.calls[0] as unknown) as [string, any];
  expect(url).toBe('https://api.deepseek.com/chat/completions');
  expect(init.headers.Authorization).toBe('Bearer k');
  const broke = vi.fn(async () => ({ ok: false, status: 402, json: async () => ({}) }));
  await expect(think('q', 'deepseek', { claude: vi.fn(), fetch: broke as any, keys: () => ({ deepseek: 'k' }) })).rejects.toThrow('DeepSeek has no credit');
  await expect(think('q', 'deepseek', { claude: vi.fn(), fetch: ok as any, keys: () => ({}) })).rejects.toThrow('No DeepSeek key');
});

test('the ask prompt lists each open session briefly; the reply can carry a draft for one session', () => {
  const s: Session = { ...blank('s1', 0), name: 'Skins tab', state: 'ask', summary: { now: 'Waiting on a screenshot.', needs: 'Send a screenshot?' } as any };
  const p = askPrompt('what needs me?', [s, { ...blank('s2', 0), name: 'Gone', closedAt: 5 }]);
  expect(p).toContain('Skins tab');
  expect(p).toContain('Send a screenshot?');
  expect(p).not.toContain('Gone');
  expect(p).toContain('what needs me?');
  expect(parseReply('{"say":"Skins tab wants a screenshot.","draft":{"session":"Skins tab","text":"Here it is"}}', [s]))
    .toEqual({ say: 'Skins tab wants a screenshot.', draft: { id: 's1', name: 'Skins tab', text: 'Here it is' } });
  expect(parseReply('just words', [s])).toEqual({ say: 'just words' });
});

test('Explain simply gives him the whole card and asks for a proper plain explanation, not a one-liner (owner 7 Dec)', () => {
  const s = { ...blank('x', 0), name: 'Signup flow review plan', state: 'work' as const,
    summary: { about: 'Read-only review of the signup flow', headline: 'Pulling short log slices', done: ['Found timings', 'Narrowed the slow run'],
      next: 'Find the build', needs: '', at: 0, source: 'haiku' as const, now: 'Pulling log slices', findings: ['Second run was slow'] } };
  const p = explainPrompt(s, ['owner: go', 'claude: pulling logs'], 'simple');
  for (const t of ['Read-only review of the signup flow', 'Found timings', 'Find the build', 'Second run was slow', 'claude: pulling logs']) expect(p).toContain(t);
  expect(p).toMatch(/80 to 140 plain spoken words/);
  expect(p).not.toMatch(/at most 50/);
});

test("Ask what's wrong leads with the cause and what to send, and is told what the board knows: stopped by Esc, how long quiet (owner 10 Dec)", () => {
  const s = { ...blank('s1', 0), name: 'Client Corrections', state: 'idle', interrupted: true, lastEventAt: Date.now() - 40 * 60_000 } as any;
  const p = explainPrompt(s, ['Committing option 2 and moving to the tracker bug:'], 'wrong');
  expect(p).toMatch(/first sentence/i);
  expect(p).toMatch(/exact words/i);
  expect(p).toContain('It was stopped by Esc');
  expect(p).toMatch(/Quiet for 40 min/);
});
