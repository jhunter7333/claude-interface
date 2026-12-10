// @vitest-environment happy-dom
import { test, expect } from 'vitest';
import { routeKey, fuzzy, focusOf } from '../../src/renderer/keys';
import { ghosttyUsesBackquote } from '../../src/shared/ghostty';

const k = (key: string, mods: Partial<{ meta: boolean; alt: boolean; shift: boolean }> = {}) => ({ key, meta: false, alt: false, shift: false, ...mods });

test('inside a terminal only ⌘K and ⌘W are taken; everything else reaches Claude Code', () => {
  expect(routeKey(k('n'), 'terminal')).toBeNull();
  expect(routeKey(k('Escape'), 'terminal')).toBeNull();
  expect(routeKey(k('x'), 'terminal')).toBeNull();
  expect(routeKey(k('k', { meta: true }), 'terminal')).toBe('jump');
  expect(routeKey(k('w', { meta: true }), 'terminal')).toBe('collapse');
});

test('on the board: N new, ⌘K jump, Esc collapse last, X close ready', () => {
  expect(routeKey(k('n'), 'board')).toBe('new');
  expect(routeKey(k('g'), 'board')).toBe('all');
  expect(routeKey(k('g'), 'terminal')).toBeNull();
  expect(routeKey(k('t'), 'board')).toBe('todo');
  expect(routeKey(k('t'), 'terminal')).toBeNull();
  expect(routeKey(k('t'), 'field')).toBeNull();
  expect(routeKey(k('k', { meta: true }), 'board')).toBe('jump');
  expect(routeKey(k('Escape'), 'board')).toBe('collapseLast');
  expect(routeKey(k('x'), 'board')).toBe('closeFocused');
  expect(routeKey(k('n', { meta: true }), 'board')).toBeNull();
});

test('in a dialog the dialog handles its own keys', () => {
  expect(routeKey(k('n'), 'dialog')).toBeNull();
  expect(routeKey(k('k', { meta: true }), 'dialog')).toBeNull();
});

test('the owner’s Ghostty quick-terminal line is detected', () => {
  expect(ghosttyUsesBackquote('font-size = 14\nkeybind = global:super+backquote=toggle_quick_terminal\n')).toBe(true);
  expect(ghosttyUsesBackquote('# keybind = global:super+backquote=toggle_quick_terminal\n')).toBe(false);
  expect(ghosttyUsesBackquote('keybind = super+t=new_tab\n')).toBe(false);
});

test('fuzzy matches letters in order, best first', () => {
  expect(fuzzy('ptf', ['Photo test fixer', 'Partners', 'Redis'])).toEqual(['Photo test fixer']);
  expect(fuzzy('part', ['Re-test trades', 'Partners'])[0]).toBe('Partners');
  expect(fuzzy('', ['a', 'b'])).toEqual(['a', 'b']);
});

test('← and → turn the page on the board, never inside a terminal or a text box', () => {
  const k = (key: string) => ({ key, meta: false, alt: false, shift: false });
  expect(routeKey(k('ArrowRight'), 'board')).toBe('nextPage');
  expect(routeKey(k('ArrowLeft'), 'board')).toBe('prevPage');
  expect(routeKey(k('ArrowRight'), 'terminal')).toBeNull();
  expect(routeKey(k('ArrowLeft'), 'dialog')).toBeNull();
});

test('in a text box on the board (the reply box), Esc leaves the box and ⌘K still jumps; letters type (owner 7 Dec: Esc and shortcuts stopped working)', () => {
  const k = (key: string, meta = false) => ({ key, meta, alt: false, shift: false });
  expect(routeKey(k('Escape'), 'field')).toBe('blur');
  expect(routeKey(k('k', true), 'field')).toBe('jump');
  expect(routeKey(k('n'), 'field')).toBeNull();
  expect(routeKey(k('ArrowLeft'), 'field')).toBeNull();
  expect(routeKey(k('Escape'), 'dialog')).toBeNull();
  const box = document.createElement('textarea'); document.body.appendChild(box);
  expect(focusOf(box)).toBe('field');
});

test('owner 10 Dec: D opens the Decisions drawer from the board only', () => {
  expect(routeKey(k('d'), 'board')).toBe('decisions');
  expect(routeKey(k('d'), 'field')).toBeNull();
  expect(routeKey(k('d', { meta: true }), 'board')).toBeNull();
});
