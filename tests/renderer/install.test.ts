import { test, expect } from 'vitest';
import { diffLines } from '../../src/renderer/components/InstallScreen';

test('shows added lines in place with context, including repeated lines', () => {
  const before = 'a\n]\nb\nc\nd\ne';
  const after = 'a\n]\nb\nx\n]\nc\nd\ne';
  expect(diffLines(before, after)).toBe('  ]\n  b\n+ x\n+ ]\n  c\n  d');
});

test('removed lines are marked and far-apart changes are split', () => {
  expect(diffLines('1\n2\n3\n4\n5\n6\n7\n8', '1\n3\n4\n5\n6\n7\n9\n8')).toBe('  1\n− 2\n  3\n  4\n…\n  6\n  7\n+ 9\n  8');
});
