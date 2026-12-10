import { test, expect } from 'vitest';
import { applyTodo, parseCapture, todoView } from '../../src/shared/todos';
import type { Todo } from '../../src/shared/types';

const T0 = new Date(2026, 11, 10, 9, 0).getTime();
let n = 0;
const id = () => `t${++n}`;
const add = (list: Todo[], text: string, where?: 'today' | 'inbox') => applyTodo(list, { op: 'add', text, list: where }, T0, id);

test('adds to the inbox by default, newest first; blank text is ignored', () => {
  let l = add([], 'Weekly cost summary');
  l = add(l, 'Onboarding emails');
  l = add(l, '   ');
  expect(l.map(t => [t.text, t.list])).toEqual([['Onboarding emails', 'inbox'], ['Weekly cost summary', 'inbox']]);
});

test("today holds at most 3: a fourth goes to the inbox instead", () => {
  let l: Todo[] = [];
  for (const t of ['a', 'b', 'c', 'd']) l = add(l, t, 'today');
  expect(l.filter(t => t.list === 'today').map(t => t.text)).toEqual(['a', 'b', 'c']);
  expect(l.find(t => t.text === 'd')!.list).toBe('inbox');
  // Moving into a full today does nothing either.
  const d = l.find(t => t.text === 'd')!;
  expect(applyTodo(l, { op: 'move', id: d.id, list: 'today' }, T0, id).find(t => t.id === d.id)!.list).toBe('inbox');
});

test('move keeps order with an index; tick moves to done with a time, untick back to the inbox', () => {
  let l = add(add(add([], 'a', 'today'), 'b', 'today'), 'c', 'inbox');
  const c = l.find(t => t.text === 'c')!;
  l = applyTodo(l, { op: 'move', id: c.id, list: 'today', index: 0 }, T0, id);
  expect(todoView(l, T0).today.map(t => t.text)).toEqual(['c', 'a', 'b']);
  l = applyTodo(l, { op: 'tick', id: c.id, done: true }, T0 + 60_000, id);
  const done = l.find(t => t.id === c.id)!;
  expect([done.list, done.doneAt]).toEqual(['done', T0 + 60_000]);
  l = applyTodo(l, { op: 'tick', id: c.id, done: false }, T0, id);
  expect(l.find(t => t.id === c.id)!.list).toBe('inbox');
});

test('edit keeps dot points; remove deletes; sent records the session', () => {
  let l = add([], 'Plan launch');
  const t = l[0];
  l = applyTodo(l, { op: 'edit', id: t.id, text: 'Plan launch\n- email\n- logo' }, T0, id);
  expect(l[0].text).toBe('Plan launch\n- email\n- logo');
  l = applyTodo(l, { op: 'sent', id: t.id, name: 'Launch plan' }, T0 + 5, id);
  expect([l[0].sentTo, l[0].sentAt]).toEqual(['Launch plan', T0 + 5]);
  expect(applyTodo(l, { op: 'remove', id: t.id }, T0, id)).toEqual([]);
});

test('the view shows only done items from today; done items older than a week are dropped on the next change', () => {
  const yesterday = T0 - 24 * 3600_000, old = T0 - 8 * 24 * 3600_000;
  const l: Todo[] = [
    { id: 'x', text: 'today done', list: 'done', at: old, doneAt: T0 - 60_000 },
    { id: 'y', text: 'yesterday done', list: 'done', at: old, doneAt: yesterday },
    { id: 'z', text: 'old done', list: 'done', at: old, doneAt: old },
  ];
  expect(todoView(l, T0).done.map(t => t.text)).toEqual(['today done']);
  expect(todoView(l, T0).open).toBe(0);
  expect(add(l, 'new').map(t => t.id)).not.toContain('z');
});

test('capture tags pick the list or send to Claude, and are removed from the text', () => {
  expect(parseCapture('Promote speed build #today')).toEqual({ text: 'Promote speed build', list: 'today', send: false });
  expect(parseCapture('#now fix the logo')).toEqual({ text: 'fix the logo', list: 'today', send: false });
  expect(parseCapture('Onboarding emails #next')).toEqual({ text: 'Onboarding emails', list: 'inbox', send: false });
  expect(parseCapture('Draft 3 onboarding emails #claude')).toEqual({ text: 'Draft 3 onboarding emails', list: 'inbox', send: true });
  expect(parseCapture('Ticket #123 stays')).toEqual({ text: 'Ticket #123 stays', list: 'inbox', send: false });
});

test('undo puts a deleted item back in its place; a full today sends it to the inbox', () => {
  let l = add(add(add([], 'a', 'today'), 'b', 'today'), 'c', 'today');
  const b = l.find(t => t.text === 'b')!;
  const idx = l.filter(t => t.list === 'today').indexOf(b);
  l = applyTodo(l, { op: 'remove', id: b.id }, T0, id);
  l = applyTodo(l, { op: 'restore', todo: b, index: idx }, T0, id);
  expect(todoView(l, T0).today.map(t => t.text)).toEqual(['a', 'b', 'c']);
  expect(applyTodo(l, { op: 'restore', todo: b, index: 0 }, T0, id)).toEqual(l); // already there
  l = applyTodo(l, { op: 'remove', id: b.id }, T0, id);
  l = add(l, 'd', 'today');
  expect(applyTodo(l, { op: 'restore', todo: b, index: idx }, T0, id).find(t => t.id === b.id)!.list).toBe('inbox');
});
