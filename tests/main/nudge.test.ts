import { test, expect } from 'vitest';
import { Nudger, NUDGE_TEXT, NUDGE_TURN_TEXT, nudgeable } from '../../src/main/nudge';
import { blank } from '../../src/main/state';
import type { Session } from '../../src/shared/types';

const idle = (id: string, over: Partial<Session> = {}): Session => ({ ...blank(id, 1000), owned: true, tmuxName: id, state: 'idle', turnActive: false, summary: null, lastText: '', ...over });
// A finished session with nothing for the owner: idle at its prompt.
const quiet = (id: string, over: Partial<Session> = {}) => idle(id, { state: 'ready', ...over });

test('owner 10 Dec: an idle app-run session is nudged once with one line, then not again within 2 minutes', () => {
  const sent: [string, string][] = []; let t = 0;
  const n = new Nudger((id, text) => sent.push([id, text]), () => t);
  const ss = [quiet('a')];
  expect(n.nudge(['a'], ss)).toEqual(['a']);
  expect(sent).toEqual([['a', 'You have an answer in Decisions.']]);
  expect(NUDGE_TEXT).toBe('You have an answer in Decisions.');
  t = 60_000; expect(n.nudge(['a'], ss)).toEqual([]);
  t = 121_000; expect(n.nudge(['a'], ss)).toEqual(['a']);
});

test('owner 10 Dec: never nudges a working, closed, outside, asking or question-box session', () => {
  const bad: Session[] = [
    quiet('w', { turnActive: true, state: 'work' }), quiet('c', { closedAt: 5 }), quiet('o', { owned: false, tmuxName: null }),
    quiet('k', { state: 'ask', askKind: 'prompt' }), quiet('q', { choice: { questions: [], answers: [] } as any }),
    idle('p', { state: 'ask', askKind: 'permission' as any, lastText: 'Which do you want?' }),
  ];
  for (const s of bad) expect(nudgeable(s), s.id).toBe(false);
  expect(new Nudger(() => { throw new Error('sent'); }).nudge(bad.map(s => s.id), bad)).toEqual([]);
});

test('owner 10 Dec: a your-turn session (plain-text question, no box) is nudged, told to ask its question again', () => {
  const sent: [string, string][] = [];
  const n = new Nudger((id, text) => sent.push([id, text]), () => 0);
  const y = idle('y', { state: 'idle', lastText: 'I changed it. Which do you want?' });
  expect(nudgeable(y)).toBe(true);
  expect(n.nudge(['y'], [y])).toEqual(['y']);
  expect(sent[0][1]).toBe(NUDGE_TURN_TEXT);
  expect(NUDGE_TURN_TEXT).toMatch(/^You have an answer in Decisions\./);
  expect(NUDGE_TURN_TEXT).toMatch(/not a reply/);
  expect(NUDGE_TURN_TEXT).toMatch(/ask .* again/);
});
