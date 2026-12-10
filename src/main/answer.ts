// Answering Claude Code's question box (AskUserQuestion) from the card (owner 7 Dec). The keys were checked against the
// real box on a throwaway session:
// - single choice: the option's number picks it and moves on (a lone single-choice question submits at once);
//   "Type something" is the number after the options, then the words, then Enter
// - tick several: each option's number ticks it, then Tab moves on
// - more than one question, or any tick-several one: a review step, where 1 submits
// Only this box: permission prompts are never answered by the app (spec §2).
import type { ChoiceAnswer, ChoiceQuestion } from '../shared/types';

/** A key for tmux, literal text, or a pause to check the review step is on screen before submitting. */
export type Step = { key: string } | { text: string } | { review: true };

/** What is wrong with the answers, in plain words; empty when they can be sent. */
export function answerProblem(qs: ChoiceQuestion[], as: ChoiceAnswer[]): string {
  if (as.length !== qs.length) return 'Answer every question first';
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i], a = as[i];
    const own = !q.multi && !!a.text?.trim();
    if (a.picks.some(p => !Number.isInteger(p) || p < 0 || p >= q.options.length)) return 'Answer every question first';
    if (!a.picks.length && !own) return 'Answer every question first';
    if (!q.multi && a.picks.length + (own ? 1 : 0) > 1) return `Pick one answer for "${q.question}"`;
  }
  return '';
}

/** The keys that give these answers, in order. Call answerProblem first. */
export function answerKeys(qs: ChoiceQuestion[], as: ChoiceAnswer[]): Step[] {
  const out: Step[] = [];
  qs.forEach((q, i) => {
    const a = as[i];
    if (q.multi) { for (const p of a.picks) out.push({ key: String(p + 1) }); out.push({ key: 'Tab' }); }
    else if (a.picks.length) out.push({ key: String(a.picks[0] + 1) });
    else out.push({ key: String(q.options.length + 1) }, { text: a.text!.trim() }, { key: 'Enter' });
  });
  if (qs.length > 1 || qs.some(q => q.multi)) out.push({ review: true }, { key: '1' });
  return out;
}
