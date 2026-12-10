// Dot points in Notes (owner 10 Dec). Both functions are self-contained on purpose: the phone page pastes their source
// into its script, so they must not reach for anything outside themselves.

/** After typing in Notes: "- " or "* " at the start of a line becomes "• "; a space straight after a bare "• " moves it in a
 *  level (phones have no Tab); a new line after a dot point starts with one too, at the same depth; Return on an empty
 *  sub-point steps it out a level, and on an empty top-level dot ends the list. Only typing triggers it, never deleting.
 *  Returns the new text and caret, or null when nothing changes. */
export function notesTyped(v: string, caret: number, inputType: string, data?: string | null): { v: string; caret: number } | null {
  const NL = String.fromCharCode(10);
  const start = v.lastIndexOf(NL, caret - 1) + 1;
  if (inputType === 'insertText' && data === ' ') {
    const line = v.slice(start, caret);
    const m = /^(\s*)[-*] $/.exec(line);
    if (m) return { v: v.slice(0, start) + m[1] + '• ' + v.slice(caret), caret };
    const b = /^(\s*)•  $/.exec(line);
    return b ? { v: v.slice(0, start) + b[1] + '  • ' + v.slice(caret), caret: start + b[1].length + 4 } : null;
  }
  const newline = inputType === 'insertLineBreak' || inputType === 'insertParagraph' || (inputType === 'insertText' && data === NL);
  if (!newline || caret !== start || start === 0) return null;
  const pStart = v.lastIndexOf(NL, start - 2) + 1;
  const m = /^(\s*)• (.*)$/.exec(v.slice(pStart, start - 1));
  if (!m) return null;
  if (!m[2].trim()) {
    if (m[1].length < 2) return { v: v.slice(0, pStart) + v.slice(start), caret: pStart };
    const up = m[1].slice(2) + '• ';
    return { v: v.slice(0, pStart) + up + v.slice(start), caret: pStart + up.length };
  }
  const pre = m[1] + '• ';
  return { v: v.slice(0, start) + pre + v.slice(start), caret: start + pre.length };
}

/** Tab / Shift+Tab on a dot point: one level in or out (two spaces). Returns null when the line isn't a dot point. */
export function notesIndent(v: string, caret: number, out: boolean): { v: string; caret: number } | null {
  const start = v.lastIndexOf(String.fromCharCode(10), caret - 1) + 1;
  const m = /^(\s*)• /.exec(v.slice(start));
  if (!m) return null;
  if (!out) return { v: v.slice(0, start) + '  ' + v.slice(start), caret: caret + 2 };
  const cut = Math.min(2, m[1].length);
  return cut ? { v: v.slice(0, start) + v.slice(start + cut), caret: Math.max(start, caret - cut) } : null;
}
