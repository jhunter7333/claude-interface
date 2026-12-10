/**
 * Shortens a long message to about `n` characters by keeping its start and its end, where a reply's conclusion and
 * any question to the owner sit, and saying what was left out (owner 7 Dec: cutting the end lost the question).
 */
export function squeeze(t: string, n: number): string {
  if (t.length <= n) return t;
  const head = Math.floor(n * 0.4), tail = n - head;
  return `${t.slice(0, head)}\n[… ${t.length - head - tail} characters left out by the dashboard …]\n${t.slice(t.length - tail)}`;
}

/** How much of each message the board keeps: enough for any summary, small enough to hold three per session. */
export const KEEP = 12_000;
