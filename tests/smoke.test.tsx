// @vitest-environment happy-dom
import { render, screen } from '@testing-library/preact';
import { Board } from '../src/renderer/app';
import { blank } from '../src/main/state';
import { test, expect } from 'vitest';

test('board lists what needs you in the left column, and has the New session button', () => {
  const s = { ...blank('s1', 0), name: 'Fixer', state: 'ask' as const, askKind: 'yourTurn' as const, owned: true, tmuxName: 's1' };
  render(<Board snapshot={{ sessions: [s], limits: { fiveHour: null, sevenDay: null }, at: 0 }} initialExpanded={[]} onUi={() => {}} />);
  expect(document.querySelector('.bayc .needs')!.textContent).toContain('Fixer');
  expect(document.querySelector('.k7[data-id="s1"]')).toBeTruthy(); // its card stays on the board
  expect(screen.getByRole('button', { name: /\+ New session/ })).toBeTruthy();
});
