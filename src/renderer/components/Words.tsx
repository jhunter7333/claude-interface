import { WORD_MS } from '../darrow';

/** Darrow's words come in one by one (owner 7 Dec): spread across his voice when he speaks (ms = its length), else
 *  quickly. CSS delays, no timers. */
export function Words({ text, ms = 0 }: { text: string; ms?: number }) {
  const words = text.split(/\s+/).filter(Boolean);
  const step = ms > 0 ? ms / words.length : WORD_MS;
  return <>{words.map((w, i) => <span class="dw" style={{ animationDelay: `${Math.round(i * step)}ms` }}>{w} </span>)}</>;
}
