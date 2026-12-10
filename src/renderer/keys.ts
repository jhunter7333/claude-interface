export type AppCommand = 'new' | 'all' | 'jump' | 'collapse' | 'collapseLast' | 'closeFocused' | 'nextPage' | 'prevPage' | 'blur' | 'todo' | 'decisions';
/** field: a text box on the board, like an open card's reply box. */
export type KeyFocus = 'board' | 'terminal' | 'dialog' | 'field';

/** Inside a terminal almost every key belongs to Claude Code; only ⌘K and ⌘W are the app's. */
export function routeKey(e: { key: string; meta: boolean; alt: boolean; shift: boolean }, focus: KeyFocus): AppCommand | null {
  if (focus === 'dialog') return null;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (e.meta && !e.alt && key === 'k') return 'jump';
  // In a reply box Esc first leaves the box (a second Esc then closes the card); everything else is typing (owner 7 Dec).
  if (focus === 'field') return key === 'Escape' ? 'blur' : null;
  if (focus === 'terminal') return e.meta && !e.alt && key === 'w' ? 'collapse' : null;
  if (e.meta || e.alt) return null;
  if (key === 'n') return 'new';
  if (key === 'g') return 'all';
  if (key === 't') return 'todo';
  if (key === 'd') return 'decisions';
  if (key === 'Escape') return 'collapseLast';
  if (key === 'x') return 'closeFocused';
  if (key === 'ArrowRight') return 'nextPage';
  if (key === 'ArrowLeft') return 'prevPage';
  return null;
}

export function focusOf(el: Element | null): KeyFocus {
  if (el?.closest('.modal-bg')) return 'dialog';
  if (el?.closest('.term')) return 'terminal';
  if (el?.closest('input, textarea, select')) return 'field';
  return 'board';
}

/** Letters of the query in order; earlier and tighter matches first. */
export function fuzzy(q: string, items: string[]): string[] {
  const query = q.toLowerCase().replace(/\s+/g, '');
  if (!query) return items;
  const scored: [string, number][] = [];
  for (const item of items) {
    const s = item.toLowerCase();
    let at = -1, score = 0, first = -1;
    for (const ch of query) {
      const i = s.indexOf(ch, at + 1);
      if (i < 0) { score = -1; break; }
      if (first < 0) first = i;
      score += i - at - 1;
      at = i;
    }
    if (score >= 0) scored.push([item, score + first * 2]);
  }
  return scored.sort((a, b) => a[1] - b[1]).map(x => x[0]);
}
