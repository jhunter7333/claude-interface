/** Testing mode (owner 7 Dec): which background jobs are test runs, and how far through they are. Pure. */

export type TestKind = 'live' | 'ci';
import type { TestProgress, TestStatus } from '../shared/types';
export type { TestProgress };

const LIVE = /\b(pest|phpunit|vitest|jest|playwright|pytest|composer\s+test|npm\s+(run\s+)?test|affected-tests|journey\.py|replay-bench|tape-replay|speed-lab|signups?\.py|run\.sh|measure\.sh)\b/i;
// CI: the cloud gate and deploys, GitHub runs, and a push (its hook runs the affected tests before the upload).
const CI = /(cloud\s+deployment|deployment:list|gh\s+(run|pr\s+checks)|\bgit\b[^|;]*\bpush\b)/i;

// A session's own test script (owner 9 Dec: dish-live.sh read as plain waiting): a script named for a live run or a test…
const SCRIPT = /[\w-]*\b(live|tests?)\b[\w-]*\.(sh|py)\b/i;
// …or a description that says this job runs one ("Run the dish ranking live test", "Second live test round"), not one
// that only mentions a test ("Wait for … its test", "Read the test results").
// …or that runs signups, a replay or the bench (owner 10 Dec: "Run the three measured signups" showed waiting).
const SAYS = /^\s*(re-?)?run\b.*\b(tests?|signups?|replays?|bench)\b|^\s*(re-?)?play\b|^\s*replay\b|\blive[\s-]+tests?\b|\btest\s+(round|run|batch)\b/i;

export function classifyTest(command: string, description = ''): TestKind | null {
  const both = `${command} ${description}`;
  if (CI.test(both)) return 'ci';
  if (LIVE.test(both) || SCRIPT.test(command) || SAYS.test(description)) return 'live';
  return null;
}

const strip = (t: string) => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '\n');

/** The newest progress the output shows, or null when there is nothing to show. */
export function readProgress(raw: string): TestProgress | null {
  const text = strip(raw);
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const out: TestProgress = {};
  // Counters, newest first: "63 / 2400", "[12/40]", "3 of 8".
  for (let i = lines.length - 1; i >= 0 && out.total == null; i--) {
    const m = /(?:^|[\s[(])(\d{1,6})\s*(?:\/|of)\s*(\d{1,6})(?=[\s\]),:%]|$)/.exec(lines[i]);
    if (m && +m[2] > 0 && +m[1] <= +m[2]) { out.done = +m[1]; out.total = +m[2]; }
  }
  // Totals as runners print them: "Tests: 3 failed, 120 passed", "Tests  298 passed (298)".
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/\b(passed|failed)\b/i.test(lines[i])) continue;
    const p = /(\d+)\s+passed/i.exec(lines[i]), f = /(\d+)\s+failed/i.exec(lines[i]);
    if (p || f) { out.passed = p ? +p[1] : 0; out.failed = f ? +f[1] : 0; break; }
  }
  if (out.total == null && out.passed == null) out.last = lines[lines.length - 1].slice(0, 120);
  return out;
}

/** The file a test command writes its own output to (`> f`, `>> f`, `| tee f`), with `NAME=value` set earlier in the
 *  command filled in. Only absolute paths; null when there is none or it cannot be known (owner 9 Dec: a script that
 *  logs to its own file left the job output with one line, so the card had nothing to show). */
export function testLogOf(command: string): string | null {
  const vars = new Map<string, string>();
  for (const m of command.matchAll(/(?:^|[;&\s])([A-Za-z_]\w*)=("[^"]*"|'[^']*'|[^\s;&|]+)/g)) vars.set(m[1], m[2].replace(/^["']|["']$/g, ''));
  const fill = (t: string) => t.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (all, k) => vars.get(k) ?? all);
  let found: string | null = null;
  for (const m of command.matchAll(/(?:\d?>>?|\|\s*tee(?:\s+-a)?)\s*("[^"]+"|'[^']+'|[^\s;&|]+)/g)) {
    const t = fill(m[1].replace(/^["']|["']$/g, ''));
    if (t.startsWith('&') || t === '/dev/null' || !t.startsWith('/') || t.includes('$')) continue;
    found = t;
  }
  return found;
}

/** What a running test is doing and what is left, in two short lines (owner 9 Dec), from the session's own words about
 *  the test and the end of its log. Email addresses are dropped and the log is capped before it is sent. */
export function buildTestPrompt(plan: string, tail: string): string {
  const clean = (t: string) => t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
  const log = clean(strip(tail)).split('\n').filter(l => l.trim()).slice(-40).join('\n').slice(-3000);
  return [
    'A test run is going in the background. From what the session said about it and the end of its log, answer in JSON only:',
    '{"now": at most 10 words, what the test is doing right now (e.g. "Round 1 of 2 done, settling 5 min"),',
    ' "left": at most 14 words, what is still to run before it finishes (e.g. "Round 2: three venues again, then the menu check"), or "" if nothing,',
    ' "count": the main thing the run counts, as {"done": n, "total": n, "unit": "signups"} (e.g. 3 of 6 signups), or null if it has no such count,',
    ' "stages": the run\'s stages in order, up to 8, each {"t": at most 5 words, "done": true or false} (e.g. "Round 1", "Settle 5 min", "Menu check"), or []}',
    'Plain words. No ids, hashes, emails or file paths.',
    '',
    `What the session said: ${plan.slice(-1500)}`,
    '',
    `End of the log:\n${log}`,
  ].join('\n');
}

export function parseTestStatus(raw: string): Omit<TestStatus, 'at'> | null {
  let text = raw;
  try { const env = JSON.parse(raw); if (typeof env?.result === 'string') text = env.result; } catch { /* not an envelope */ }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) return null;
  try {
    const o = JSON.parse(m[0]);
    const now = typeof o.now === 'string' ? o.now.trim().slice(0, 90) : '';
    if (!now) return null;
    const out: Omit<TestStatus, 'at'> = { now, left: typeof o.left === 'string' ? o.left.trim().slice(0, 120) : '' };
    const c = o.count;
    if (c && Number.isInteger(c.done) && Number.isInteger(c.total) && c.total > 0 && c.done >= 0 && c.done <= c.total) out.count = { done: c.done, total: c.total, unit: typeof c.unit === 'string' ? c.unit.trim().slice(0, 20) : '' };
    if (Array.isArray(o.stages)) {
      const st = o.stages.filter((x: any) => x && typeof x.t === 'string' && x.t.trim()).slice(0, 8).map((x: any) => ({ t: x.t.trim().slice(0, 40), done: x.done === true }));
      if (st.length) out.stages = st;
    }
    return out;
  } catch { return null; }
}
