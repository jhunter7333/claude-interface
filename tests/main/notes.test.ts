import { expect, test } from 'vitest';
import { notesIndent, notesTyped } from '../../src/shared/notes';

const typed = (before: string, after: string, inputType: string, data?: string) => notesTyped(before + after, before.length, inputType, data);

test('Notes dot points (10 Dec): "- " becomes a dot, a new line carries it on, an empty dot ends the list', () => {
  expect(typed('Plan\n- ', '', 'insertText', ' ')).toEqual({ v: 'Plan\n• ', caret: 7 });
  expect(typed('  * ', 'x', 'insertText', ' ')).toEqual({ v: '  • x', caret: 4 });
  expect(typed('a - ', '', 'insertText', ' ')).toBeNull(); // only at the start of a line
  expect(typed('• one\n', '', 'insertLineBreak')).toEqual({ v: '• one\n• ', caret: 8 });
  expect(typed('  • sub\n', 'tail', 'insertParagraph')).toEqual({ v: '  • sub\n  • tail', caret: 12 });
  expect(typed('• one\n• \n', '', 'insertLineBreak')).toEqual({ v: '• one\n', caret: 6 });
  expect(typed('plain\n', '', 'insertLineBreak')).toBeNull();
  expect(typed('x\n•  ', '', 'insertText', ' ')).toEqual({ v: 'x\n  • ', caret: 6 }); // space after a bare dot: in a level
  expect(typed('• a\n  • \n', '', 'insertLineBreak')).toEqual({ v: '• a\n• ', caret: 6 }); // empty sub-point: out a level
  // Deleting never brings a dot back.
  expect(typed('• one\n', '', 'deleteContentBackward')).toBeNull();
});

test('Notes dot points (10 Dec): Tab and Shift+Tab move a dot point in and out', () => {
  expect(notesIndent('x\n• one', 5, false)).toEqual({ v: 'x\n  • one', caret: 7 });
  expect(notesIndent('x\n  • one', 7, true)).toEqual({ v: 'x\n• one', caret: 5 });
  expect(notesIndent('• one', 3, true)).toBeNull();
  expect(notesIndent('plain', 2, false)).toBeNull();
});
