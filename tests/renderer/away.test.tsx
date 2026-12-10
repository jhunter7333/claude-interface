// @vitest-environment happy-dom
import { test, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, fireEvent, cleanup, waitFor } from '@testing-library/preact';
import type { AwayReport, AwayState, Session } from '../../src/shared/types';
import { P2 } from './p2';
import { AwayScreen } from '../../src/renderer/components/AwayScreen';
import { boltPath } from '../../src/renderer/bolt';

const mk = (id: string, x: Partial<Session> = {}): Session => ({
  id, name: id, kind: 'Plain', project: 'p', cwd: '/p', group: null, lead: false, owned: true, tmuxName: id,
  state: 'work', askKind: null, since: 0, status: 's', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: true, lastEventAt: 0, checks: [], closedAt: null, lastText: '', ended: false, ...P2, ...x,
});
const AT = new Date(2026, 11, 8, 23, 42).getTime();
const awayState = (kind: 'out' | 'sleep'): AwayState => ({ kind, since: AT, sent: [{ at: AT + 60_000, id: 'b', name: 'PARTNERS', words: 'Carry on.', rule: 'promise' }], start: {}, week: 20, woke: {} });
const report: AwayReport = {
  kind: 'sleep', since: AT, until: AT + 7 * 3_600_000,
  done: [{ id: 'a', name: 'DOOR2', items: ['Part 2 pushed'], gained: 2, finished: false }],
  needs: [{ id: 'c', name: 'Client corrections', what: 'Say go for tonight' }],
  left: [{ id: 'a', name: 'DOOR2', done: 18, total: 21 }],
  sent: awayState('sleep').sent, week: { from: 20, to: 31 },
};
let api: any;
let stateCb: ((s: AwayState | null) => void) | null = null;
beforeEach(() => {
  stateCb = null;
  api = {
    away: {
      state: vi.fn(async () => null),
      start: vi.fn(async (k: 'out' | 'sleep') => { const s = awayState(k); setTimeout(() => stateCb?.(s)); return s; }),
      back: vi.fn(async () => report),
      onState: (cb: any) => { stateCb = cb; return () => {}; },
    },
    darrow: { ask: vi.fn(async () => ({ say: 'DOOR2 got two steps further.' })), get: async () => ({ model: 'claude', muted: false, hasDeepseek: false }), onSay: () => () => {}, onHush: () => () => {} },
  };
  (window as any).dash = api;
  (window as any).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} });
});
afterEach(cleanup);

const sessions = [mk('a', { name: 'DOOR2' }), mk('b', { name: 'PARTNERS', state: 'wait', turnActive: false }), mk('c', { name: 'Client corrections', state: 'ask', askKind: 'yourTurn', turnActive: false })];
const screen = (x: Partial<Parameters<typeof AwayScreen>[0]> = {}) => {
  const p = { sessions, onClose: vi.fn(), onOpen: vi.fn(), ...x };
  return { p, ...render(<AwayScreen {...p} />) };
};

test('home: Going out and Sleeping under Darrow, and Before you go lists what needs you and the limits', () => {
  const { getByRole, container } = screen();
  expect(getByRole('button', { name: 'Going out' })).toBeTruthy();
  expect(getByRole('button', { name: 'Sleeping' })).toBeTruthy();
  const panel = container.querySelector('.acards')!;
  expect(panel.textContent).toContain('Before you go');
  expect(panel.textContent).toContain('Client corrections');
  expect(panel.textContent).toMatch(/3 messages a session/);
  expect(panel.textContent).toMatch(/Never anything about production/);
});

test('Sleeping starts away mode: since when, I’m back, What I’ve sent, and that the Mac stays awake', async () => {
  const { getByRole, findByText, container } = screen();
  fireEvent.click(getByRole('button', { name: 'Sleeping' }));
  expect(api.away.start).toHaveBeenCalledWith('sleep');
  expect(await findByText(/Sleeping since 11:42 pm/)).toBeTruthy();
  expect(getByRole('button', { name: 'I’m back' })).toBeTruthy();
  expect(container.querySelector('.acards')!.textContent).toContain('What I’ve sent');
  expect(container.querySelector('.acards')!.textContent).toContain('Carry on.');
  expect(container.textContent).toContain('Keeping the Mac awake');
});

test('already away when the screen opens (app restarted overnight): it shows away, not home', async () => {
  api.away.state = vi.fn(async () => awayState('out'));
  const { findByText } = screen();
  expect(await findByText(/Out since 11:42 pm/)).toBeTruthy();
});

test('I’m back shows the report and Darrow greets once, aloud, from the facts', async () => {
  api.away.state = vi.fn(async () => awayState('sleep'));
  const { findByRole, findByText, container, getByRole } = screen();
  fireEvent.click(await findByRole('button', { name: 'I’m back' }));
  expect(await findByText(/^Morning\./)).toBeTruthy();
  const panel = container.querySelector('.acards')!.textContent!;
  for (const h of ['Done while you were away', 'Needs you now', 'Still left', 'What I sent', 'Usage']) expect(panel).toContain(h);
  expect(panel).toContain('Part 2 pushed');
  expect(panel).toContain('20% → 31%');
  await waitFor(() => expect(api.darrow.ask).toHaveBeenCalledTimes(1));
  expect(api.darrow.ask.mock.calls[0][1]).toBe(true);
  expect(await findByText(/DOOR2 got two steps further\./)).toBeTruthy();
  fireEvent.click(getByRole('button', { name: 'Read it to me' }));
  expect(api.darrow.ask).toHaveBeenCalledTimes(2);
});

test('a node for each open session with its state word; clicking one opens it', () => {
  const { container, p } = screen();
  const nodes = container.querySelectorAll('.anode');
  expect(nodes).toHaveLength(3);
  expect(nodes[1].textContent).toContain('PARTNERS');
  expect(nodes[1].textContent).toContain('waiting');
  fireEvent.click(nodes[1]);
  expect(p.onOpen).toHaveBeenCalledWith('b');
});

test('a state change sends one bolt to that node in the new colour, not two within 2 s', () => {
  const { container, rerender, p } = screen();
  const next = sessions.map(s => (s.id === 'b' ? { ...s, state: 'ask' as const, askKind: 'yourTurn' as const } : s));
  rerender(<AwayScreen {...p} sessions={next} />);
  expect(container.querySelectorAll('.bolt')).toHaveLength(1);
  expect(container.querySelector('.bolt')!.classList.contains('ask')).toBe(true);
  rerender(<AwayScreen {...p} sessions={sessions} />);
  expect(container.querySelectorAll('.bolt')).toHaveLength(1);
});

test('reduced motion: no bolts, the node just changes colour', () => {
  (window as any).matchMedia = (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} });
  const { container, rerender, p } = screen();
  rerender(<AwayScreen {...p} sessions={sessions.map(s => (s.id === 'b' ? { ...s, state: 'ask' as const, askKind: 'yourTurn' as const } : s))} />);
  expect(container.querySelectorAll('.bolt')).toHaveLength(0);
});

test('Esc closes on home and on the report, but not while away', async () => {
  const a = screen();
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(a.p.onClose).toHaveBeenCalled());
  cleanup();
  api.away.state = vi.fn(async () => awayState('out'));
  const b = screen();
  await b.findByRole('button', { name: 'I’m back' });
  fireEvent.keyDown(window, { key: 'Escape' });
  await new Promise(r => setTimeout(r, 700));
  expect(b.p.onClose).not.toHaveBeenCalled();
});

test('boltPath is a jagged line from start to end, 6 to 9 segments, never far off the straight line', () => {
  for (let seed = 1; seed < 20; seed++) {
    const d = boltPath({ x: 0, y: 0 }, { x: 300, y: 0 }, seed);
    const pts = d.replace(/^M/, '').split(/L/).map(p => p.trim().split(/[ ,]+/).map(Number));
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([300, 0]);
    expect(pts.length - 1).toBeGreaterThanOrEqual(6);
    expect(pts.length - 1).toBeLessThanOrEqual(9);
    for (const [, y] of pts) expect(Math.abs(y)).toBeLessThanOrEqual(36); // 12% of 300
  }
});

test('more than 12 sessions: smaller labels (spec)', () => {
  const many = Array.from({ length: 14 }, (_, i) => mk(`s${i}`, { name: `Session ${i}` }));
  const { container } = screen({ sessions: many });
  expect(container.querySelector('.orbit.many')).toBeTruthy();
  cleanup();
  const few = screen();
  expect(few.container.querySelector('.orbit.many')).toBeNull();
});

test('each session shows one line of key info and its plan progress (owner 8 Dec: "quite bare")', () => {
  const plan = { done: 16, total: 18, label: '17 · Part 2 proof and close', source: 'plan' as const, since: 0 };
  const sum = (now: string) => ({ about: '', headline: '', done: [], next: '', needs: '', at: 0, source: 'haiku' as const, now });
  const list = [
    mk('a', { name: 'DOOR2', progress: plan, summary: sum('Closing out Part 2. The final review is clean.') }),
    mk('b', { name: 'PARTNERS', state: 'wait', turnActive: false, waitsOn: 'acme-repo-29' }),
    mk('c', { name: 'Client corrections', state: 'ask', askKind: 'yourTurn', turnActive: false, questions: [{ text: 'Say go for tonight?', choices: [] }] }),
  ];
  const { container } = screen({ sessions: list });
  const node = (id: string) => Array.from(container.querySelectorAll('.anode')).find(n => n.textContent!.includes(id))!;
  expect(node('DOOR2').querySelector('.info')!.textContent).toBe('Closing out Part 2.');
  expect(node('DOOR2').querySelector('.bar small')!.textContent).toBe('16/18');
  expect(node('PARTNERS').querySelector('.info')!.textContent).toBe('on acme-repo-29');
  expect(node('PARTNERS').querySelector('.bar')).toBeNull();
  expect(node('Client corrections').querySelector('.info')!.textContent).toBe('Say go for tonight?');
  expect(node('DOOR2').querySelector('.morb, canvas')).toBeTruthy(); // the card's own small orb, not a plain dot
});

test('a wait for a time reads as the time, not "on …"', () => {
  const { container } = screen({ sessions: [mk('o', { name: 'OVERSEER', state: 'wait', turnActive: false, waitsOn: 'wakes ~09:20' })] });
  expect(container.querySelector('.anode .info')!.textContent).toBe('wakes ~09:20');
});

test('no column on the right: the panel content floats in boxes, two a screen (owner 8 Dec)', async () => {
  const { container, getByRole } = screen();
  expect(container.querySelector('.apanel')).toBeNull();
  const boxes = container.querySelectorAll('.acards .acard');
  expect(boxes.length).toBe(2);
  expect(boxes[0].textContent).toContain('Before you go');
  expect(boxes[1].textContent).toContain('While you’re away I may');
  expect((container.querySelector('.stage') as HTMLElement).style.right).toBe('');
  fireEvent.click(getByRole('button', { name: 'Going out' }));
  await waitFor(() => expect(container.querySelectorAll('.acards .acard').length).toBe(2));
});
