import type { Phase, Question } from '../shared/types';

const NUM = /^\s*(\d+)[.)]\s+(.*\S)\s*$/;
const paragraphs = (t: string) => t.trim().split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

/** "Leave it, delete now or keep 1 day?" → three choices; only for one short sentence of short options (7 Dec). */
function inlineChoices(item: string): string[] | null {
  if (/[.!?]\s/.test(item.replace(/\?$/, ''))) return null; // more than one sentence: an explanation, not a menu
  const m = item.replace(/\?$/, '').match(/^(.+?),\s*(.+?)\s+or\s+(.+)$/);
  const parts = m ? [m[1], m[2], m[3]].map(s => s.trim()) : null;
  return parts && parts.every(x => x.split(/\s+/).length <= 4) ? parts : null;
}

/** What/which/how… questions want an answer in words, not Yes / No. */
const OPEN = /^(what|which|where|when|who|whom|whose|why|how)\b/i;
const choicesFor = (item: string) => inlineChoices(item) ?? (OPEN.test(item) ? [] : ['Yes', 'No']);

/** Markdown marks read badly as plain text: **bold**, `code`. */
const plainText = (t: string) => t.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');

/** The first clause of an option line: "Leave it. Saved pages expire…" → "Leave it". */
const optionLabel = (item: string) => item.split(/(?<=[.!])\s|:\s/)[0].replace(/[.!:]$/, '').trim();

/** Questions the owner is being asked at the end of a turn. Leans towards finding one. */
export function parseQuestions(raw: string): Question[] {
  // Code blocks are text for the owner to copy (prompts, commands), never questions to them (7 Dec).
  const text = raw.replace(/```[\s\S]*?(```|$)/g, '');
  const lines = text.split('\n');
  const items: string[] = [];
  let groupEnd = -1, groupStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(NUM);
    if (m) { if (!items.length) groupStart = i; items.push(plainText(m[2])); groupEnd = i; }
    else if (items.length && lines[i].trim() && !/^\s{2,}/.test(lines[i])) {
      if (items.length >= 2) break; // keep the first real list
      items.length = 0;
    }
  }
  if (items.length >= 2 && items.filter(i => i.endsWith('?')).length >= Math.ceil(items.length / 2)) {
    return items.map(i => ({ text: i, choices: choicesFor(i) }));
  }
  // A list is the answers only when it sits right next to its question (the paragraph just before or just after it)
  // and reads like options, not steps (owner 7 Dec: a plan's steps, sections away, showed up as the answers).
  const lastQ = (t: string) => [...plainText(t).matchAll(/[^.!?\n]*\?/g)].map(m => m[0].trim()).filter(Boolean).pop();
  const short = items.length >= 2 && items.every(i => optionLabel(i).split(/\s+/).length <= 10);
  const askedAfter = lastQ(paragraphs(lines.slice(groupEnd + 1).join('\n'))[0] ?? '');
  const askedBefore = lastQ(paragraphs(lines.slice(0, Math.max(0, groupStart)).join('\n')).pop() ?? '');
  const asked = askedAfter ?? askedBefore;
  if (short && asked) return [{ text: asked, choices: items.map(optionLabel) }];
  const last = plainText(paragraphs(text).pop() ?? '');
  if (last.endsWith('?')) {
    const sentence = last.split(/(?<=[.!])\s+/).pop()!.trim();
    return [{ text: sentence, choices: inlineChoices(sentence) ?? [] }];
  }
  return [];
}

/** Who or what the session says it is waiting for, or null. */
const VERB = '(?:says|confirms|finishes|is done|is free|frees|replies|reports|completes|has finished|tells me|lands|deploys|is deployed|pushes|ends|is over)';
/** A session or a thing of one: "acme-repo-29", "the deploy", "acme-repo-0d's test". */
const WHO = "(?:the\\s+)?[\\w.-]+(?:['’]s)?(?:\\s+[\\w.-]+){0,2}?";

/** The summary's Next line: what it does next is held on something else ("Push after acme-repo-0d's test ends"). */
export function detectNextWait(next: string, names: string[]): string | null {
  const m = next.match(new RegExp(`\\b(?:as soon as|once|when|after)\\s+(${WHO})\\s+${VERB}\\b`, 'i'));
  if (!m || /^(?:you|your\b.*|the owner|I|we)$/i.test(m[1])) return null;
  return names.find(n => n.toLowerCase() === m[1].toLowerCase()) ?? m[1];
}

export function detectWaitingOn(text: string, names: string[]): string | null {
  const m = text.match(/\b(waiting (?:for|on)|blocked (?:on|by)|held by)\b([\s\S]{0,160})/i);
  if (m) {
    const rest = m[0].toLowerCase();
    const name = names.find(n => rest.includes(n.toLowerCase()));
    if (name) return name;
    if (/\block\b/i.test(rest)) return 'lock';
    // "still waiting for its 'all done' message": the session named before it (owner 9 Dec: showed your turn).
    if (/^\s*(?:its|their|it|them)\b/i.test(m[2])) {
      const before = text.slice(0, m.index).toLowerCase();
      const named = names.filter(n => n.length > 2 && before.includes(n.toLowerCase())).sort((x, y) => before.lastIndexOf(y.toLowerCase()) - before.lastIndexOf(x.toLowerCase()))[0];
      if (named) return named;
    }
  }
  // "I'll start as soon as acme-repo-29 says dev is free", "it starts when PARTNERS confirms…" (owner 8 Dec: a session
  // holding for another session's word showed Idle). Only its own start held on something else, never on the owner.
  // "it", "they", "their deploy": the session the message names (8 Dec: "it starts right after their deploy").
  const low = text.toLowerCase();
  const mentioned = () => names.filter(n => n.length > 2 && low.includes(n.toLowerCase())).sort((x, y) => low.indexOf(x.toLowerCase()) - low.indexOf(y.toLowerCase()))[0];
  const who = (w: string): string | null => {
    if (/^(?:you|your\b.*|the owner|I|we)$/i.test(w)) return null;
    const exact = names.find(n => n.toLowerCase() === w.toLowerCase());
    if (exact) return exact;
    if (/^(?:it|they|them)$/i.test(w)) return mentioned() ?? null;
    if (/^(?:their|its)\s/i.test(w)) return mentioned() ?? w;
    return w;
  };
  // "waiting to push once acme-repo-0d's test ends" (owner 9 Dec: Launch Readiness said Idle).
  const START = "\\b(?:I'll|I will|I'm going to|it (?:will )?starts?|starts|resume|continue|run it|waiting to \\w+)\\b[^.\\n]{0,60}?";
  for (const m of text.matchAll(new RegExp(`${START}\\b(?:as soon as|once|when|after)\\s+(${WHO})\\s+${VERB}\\b`, 'gi'))) { const w = who(m[1]); if (w) return w; }
  for (const m of text.matchAll(new RegExp(`${START}\\b(?:right |straight )?after\\s+((?:their|the|its|[\\w.-]+'s)\\s+[\\w-]+)`, 'gi'))) { const w = who(m[1]); if (w) return w; }
  const until = text.match(/\b(?:can't|cannot|won't)\s+(?:run|start|begin|go)\s+(until\s+[^.\n,;]{3,40})/i);
  return until ? until[1].trim() : null;
}

/** The turn ended announcing more work, without asking anything. */
export function detectUnfinished(text: string): boolean {
  const last = paragraphs(text).pop() ?? '';
  if (last.includes('?')) return false;
  // "Committing it and moving to the tracker bug:" — its last words lead into a step that never came (owner 10 Dec).
  if (/:\s*$/.test(last)) return true;
  return /\b(next|now),? I('ll| will| am|'m)\b|\bI'll (now|next)\b|^Next:/im.test(last);
}

const TEST_CMD = /\b(composer test|pest|phpunit|vitest|npm (run )?test|pytest|affected-tests|full-suite)\b/;

/** Best-guess phase from a tool call; `current` lets Verify count only after a Push. */
export function phaseFromTool(name: string, input: unknown, current: Phase | null = null): Phase | null {
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return 1;
  if (name !== 'Bash') return null;
  const cmd = String((input as any)?.command ?? '');
  if (/\bgit push\b/.test(cmd)) return 3;
  if (TEST_CMD.test(cmd)) return 2;
  if ((current ?? 0) >= 3 && /\b(deploy|curl|smoke|verify)\b/.test(cmd)) return 4;
  return null;
}
