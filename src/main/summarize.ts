import { tidyTitle } from '../shared/names';
// Turn-end summaries for the tiles (spec §15): one small Haiku call per finished turn, cached, throttled.
import { createHash } from 'node:crypto';
import type { Session, Summary } from '../shared/types';
import type { Store } from './store';
import { KEEP, squeeze } from './squeeze';

export type Runner = (prompt: string) => Promise<string>;
const GAP_MS = 120_000;
const cap = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '…' : t);
const words = (t: string, n: number) => { const w = t.trim().split(/\s+/); return w.length > n ? w.slice(0, n).join(' ') + '…' : t.trim(); };
const plain = (t: string) => t.replace(/^#{1,6}\s+/gm, '').replace(/\*\*|__|`/g, '').trim();

/** The prompt for one summary. Capped so a long session costs the same as a short one. */
export function buildPrompt(s: Session, prevAbout: string): string {
  let budget = 6000;
  const msgs: string[] = [];
  // The Stop hook's message can arrive before the transcript line, so make sure the latest text is in, once: the board
  // keeps messages squeezed, so compare in that form (7 Dec: it used to be sent twice, cut and whole).
  const last = s.lastText ? squeeze(s.lastText, KEEP) : '';
  const texts = last && !s.recentTexts.includes(last) ? [...s.recentTexts, last].slice(-3) : s.recentTexts;
  // Newest first: it gets up to 4,000 characters, start and end kept; older ones share what is left.
  for (const t of [...texts].reverse()) { if (budget <= 200) break; const c = squeeze(t, Math.min(msgs.length ? 1500 : 4000, budget)); msgs.unshift(c); budget -= c.length; }
  const tasks = s.tasks.map(t => `${t.status === 'completed' ? '[x]' : t.status === 'in_progress' ? '[>]' : '[ ]'} ${t.text}`).join('\n');
  return [
    'You summarise one Claude Code session for its owner\'s dashboard. Reply with JSON only, no other text:',
    '{"about": "", "short": "", "headline": "", "now": "", "done": [], "findings": [], "next": "", "needs": "", "forYou": [], "due": "", "steps": [], "finished": null}',
    'about: at most 14 words, what this session is for overall (its mission), so the owner understands it after time away. Keep the previous about unless the purpose changed.',
    'short: 2 to 4 words in Title Case naming the whole job it works on (the plan or goal, never the current step or task), to use as its name (e.g. "Dashboard Fixes", "Partner Label Audit"). Never "Claude Code" or "session". Keep the previous short unless the main work changed.',
    'headline: at most 10 words, what just happened.',
    'done: up to 3 items, at most 9 words each, concrete things finished in the latest turns.',
    'next: at most 12 words, what it will do next, or "" if nothing is planned.',
    'needs: the question it is asking the owner, at most 16 words, or "". Not a question it filed with `decide ask` (those wait in Decisions and never block it).',
    'now: up to 45 words, what it is doing and how far it has got, so the owner knows where it is up to without opening it.',
    'findings: up to 3 items, at most 16 words each, things it found out. Each must say what was found ("Billing hides when the setting loads slowly"), never just "found why". [] if none.',
    'forYou: up to 3 items, at most 20 words each, things the owner must do or decide, as instructions. Never the session\'s own remaining work ("40 signups not started" is not for the owner). [] if nothing. Never an item the session filed with `decide` (it carries on without them; they answer in Decisions).',
    'due: "HH:MM" if the owner must act before a stated time, else "".',
    'steps: only when there is no task list or plan below: up to 8 short steps (at most 3 words each) for the whole job so far and ahead, e.g. {"t": "Compared", "done": true}. Else [].',
    'finished: set when the latest request is fully done on the session\'s side: its last message reports what was asked as built, fixed or answered, nothing is still running or planned before it can finish. Judge only the latest request, not the whole mission: a long-running session can be finished many times. An optional offer to change what was done ("if you\'d rather X, say so") or the owner\'s optional follow-ups does not stop it being finished. But a proposal of new work waiting on the owner\'s go or choice ("say go when you want it", "shall I also…?") is the owner\'s turn: put it in forYou and leave finished null. null while it waits for another session or an event before it goes on ("I\'ll start when X says done"), while it is still doing or planning work, while a background job or helper it started is still running, or while it asks a question it needs answered first. Then {"did": up to 3 items, "left": up to 3 things only the owner can do (never the session\'s own unfinished work), "later": up to 3 {"t": item noted for later, "where": file or place it was written}}.',
    'Plain words, no markdown, no file paths or hashes unless essential.',
    'Call the product by the Project name below, never by a folder name seen in the messages.',
    '',
    `Session name: ${s.name || '(none)'}`,
    `Project: ${s.project}`,
    `First prompt: ${cap(s.firstPrompt || '(not seen)', 1500)}`,
    s.progress ? `Progress: ${s.progress.label} ${s.progress.done}/${s.progress.total}` : '',
    tasks ? `Task list:\n${tasks}` : '',
    `Previous about: ${prevAbout || '(none)'}`,
    `Previous short: ${s.summary?.short || '(none)'}`,
    'Latest messages, oldest first:',
    ...msgs.map(m => `---\n${m}`),
  ].filter(Boolean).join('\n');
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? words(plain(v), n) : null);
const list = (v: unknown, max: number, n: number): string[] => (Array.isArray(v) ? v.map(d => str(d, n)).filter((d): d is string => !!d).slice(0, max) : []);
function finishedOf(v: any): Summary['finished'] {
  if (!v || typeof v !== 'object') return null;
  const later = Array.isArray(v.later) ? v.later.map((l: any) => ({ t: str(l?.t, 16) ?? '', where: typeof l?.where === 'string' ? l.where.trim().slice(0, 80) : '' })).filter((l: { t: string }) => l.t).slice(0, 3) : [];
  const f = { did: list(v.did, 3, 16), left: list(v.left, 3, 20), later };
  return f.did.length || f.left.length || f.later.length ? f : null;
}

/** Haiku's reply (the CLI's JSON envelope, possibly with prose or a fence) → a Summary, or null. */
const WORD_SKIP = new Set(['a','an','the','for','of','to','and','in','on','with','at','by','from','it','its','is','now','this','that','from','into']);
const aboutWords = (t: string) => new Set(t.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 1 && !WORD_SKIP.has(w)).map(w => w.replace(/(ing|es|s)$/, '')));
/** The name follows the whole job, not each step (owner 8 Dec): the previous short name stays unless the About moved to
 *  other work, judged by the words the two Abouts share (the model rewords it every time). */
export function keepShort(prev: Pick<Summary, 'about' | 'short'> | null | undefined, next: Pick<Summary, 'about' | 'short'>): string | undefined {
  if (!prev?.short) return next.short;
  const a = aboutWords(prev.about), b = aboutWords(next.about);
  const shared = [...a].filter(w => b.has(w)).length;
  return shared / Math.max(1, Math.min(a.size, b.size)) >= 0.5 ? prev.short : next.short ?? prev.short;
}

export function parseSummary(stdout: string, at = Date.now()): Summary | null {
  let text = stdout;
  try { const env = JSON.parse(stdout); if (typeof env?.result === 'string') text = env.result; } catch { /* not an envelope */ }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const about = str(o.about, 16), headline = str(o.headline, 12);
    if (about == null || headline == null || !headline) return null;
    const done = Array.isArray(o.done) ? o.done.map((d: unknown) => str(d, 11)).filter((d: string | null): d is string => !!d).slice(0, 3) : [];
    const steps = Array.isArray(o.steps) ? o.steps.map((x: any) => ({ t: str(x?.t, 4) ?? '', done: x?.done === true })).filter((x: { t: string }) => x.t).slice(0, 8) : [];
    return {
      about, headline, done, next: str(o.next, 14) ?? '', needs: str(o.needs, 18) ?? '', at, source: 'haiku',
      now: str(o.now, 50) ?? '', findings: list(o.findings, 3, 18), forYou: list(o.forYou, 3, 22),
      ...(typeof o.short === 'string' && tidyTitle(o.short) ? { short: tidyTitle(o.short) } : {}),
      due: typeof o.due === 'string' && /^\d{1,2}:\d{2}$/.test(o.due.trim()) ? o.due.trim() : '', steps, finished: finishedOf(o.finished),
    };
  } catch { return null; }
}

/** No model: first sentence, the message's own bullet lines, the first prompt. */
export function guessSummary(s: Session, at = Date.now()): Summary {
  const text = plain(s.lastText || s.status);
  const first = (text.split(/(?<=[.!?])\s|\n/)[0] ?? '').trim();
  const done = text.split('\n').map(l => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*\S)/)?.[1]).filter((l): l is string => !!l && !l.endsWith('?')).slice(0, 3).map(l => words(l, 11));
  const next = text.split(/(?<=[.!?])\s+/).find(x => /\b(next|then I'll|I'll now)\b/i.test(x)) ?? '';
  return { about: words(s.firstPrompt || s.name || s.project, 16), headline: words(first, 14), done, next: words(next, 14), needs: s.questions[0]?.text ?? '', at, source: 'guess' };
}

/** One call at a time, ≤ 1 per session per 2 min (the latest request wins), cached by prompt hash. */
export class Summarizer {
  private last = new Map<string, number>();
  private waiting = new Map<string, Session>();
  private timers = new Map<string, NodeJS.Timeout>();
  /** The quiet spell (its `since`) each session last had a turn-end call for. */
  private ended = new Map<string, number>();
  private chain: Promise<void> = Promise.resolve();

  constructor(private run: Runner, private store: Store, private onSummary: (id: string, s: Summary) => void, private now: () => number = Date.now) {}

  async request(s: Session): Promise<void> {
    const prompt = buildPrompt(s, s.summary?.about ?? '');
    const hash = createHash('sha1').update(prompt).digest('hex');
    const hit = this.store.get().summaries?.[s.id];
    if (hit?.hash === hash) { this.onSummary(s.id, hit.summary); return; }
    const since = this.now() - (this.last.get(s.id) ?? -Infinity);
    // The summary right after a turn ends decides Finished or Your turn, so it skips the gap, once per turn end (9 Dec).
    const turnEnd = !s.turnActive && this.ended.get(s.id) !== s.since;
    if (!s.turnActive) this.ended.set(s.id, s.since);
    if (since < GAP_MS && !turnEnd) {
      this.waiting.set(s.id, s);
      if (!this.timers.has(s.id)) this.timers.set(s.id, setTimeout(() => { this.timers.delete(s.id); const w = this.waiting.get(s.id); this.waiting.delete(s.id); if (w) void this.request(w); }, GAP_MS - since));
      return;
    }
    this.last.set(s.id, this.now());
    const job = this.chain.then(async () => {
      let sum: Summary | null = null;
      try { sum = parseSummary(await this.run(prompt), this.now()); } catch { /* fall back */ }
      if (sum && s.summary?.short) { const short = keepShort(s.summary, sum); sum = short ? { ...sum, short } : sum; }
      if (sum) this.store.update(d => { d.summaries = { ...d.summaries, [s.id]: { hash, summary: sum! } }; });
      this.onSummary(s.id, sum ?? guessSummary(s, this.now()));
    });
    this.chain = job.catch(() => undefined);
    return job;
  }

  /** The last saved summary, shown at startup until a fresh one arrives. */
  cached(id: string): Summary | null { return this.store.get().summaries?.[id]?.summary ?? null; }

  stop(): void { this.timers.forEach(clearTimeout); this.timers.clear(); }
}
