import { execFile, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { ActionResult, NewSessionRequest, Session, SessionKind, SessionMeta, Setup } from '../shared/types';
import type { Store } from './store';
import { Tmux } from './tmux';
import { hookCommand } from './hooks/install';
import { SUPPORT_NAME } from '../shared/names';

const run = promisify(execFile);

export const DEFAULT_TEMPLATES: Record<SessionKind, string> = {
  // Owner 10 Dec: the planning kind interviews the owner first, then writes a spec a fresh session builds from.
  Planning: "Interview me first; don't change code. Ask me about what I want one at a time, in plain words, each question with the answer you'd recommend, "
    + "until you could write the spec without guessing. Then write the spec to this repo's docs/specs/ folder (what it does, what's out of scope, "
    + "how we'll know it works, the risks), give me a short summary and stop, so a fresh session can build from it. ",
  'Build from a plan': 'Implement the plan at <planPath>. ',
  'Fix tests': "Find the failing tests and fix them. Run only the failing tests or their files, not the whole suite, unless asked. Fix the code rather than the test, unless the test itself is wrong; say which. ",
  'Overseer + workers': '',
  Plain: '',
  Review: 'Review only; change nothing, and run nothing that changes files, branches or data. Read what is named below, then report what you find, most serious first, each with its file and line and why it matters. ',
  Investigate: 'Find the cause before changing anything. Trace or reproduce it, then explain the cause, how sure you are, and the fix you would make, and wait for the owner\'s go before fixing. ',
  'Pick up a handoff': 'Read the handoff at <handoffPath> and the files it names, then carry on from where it stops. First say briefly what is done, what is left and what you will do next. ',
  // Owner 10 Dec: the Decisions session answers the pile as a conversation (shorthand replies, "explain 4").
  Decisions: 'You are the owner\'s Decisions session. First run `decide list --rules-pending --json`: add each of those answers to ~/Code/Milkcrate/docs/product-rules.md (right section, replacing any older rule, dated, "owner, Decisions inbox") and mark it with `decide answer <id> --rule-added`. Then run `decide list --open --json`. Merge items that ask the same thing. Show them oldest first, grouped by topic, as a numbered list in plain words, one or two lines each: who asked, the question, the recommendation, what each option costs; mark "went ahead" items as already done, needing only a yes or an undo. Take the owner\'s answers in their shorthand (for example "1 yes 2 b 3 explain") and explain any item they ask about. Number the items exactly as `decide list --open` numbers them (went ahead first, then skipped). For each answer, run `decide answer <id> "<answer>"`, with --undo when the owner overruled a "went ahead" item, and --rule plus --rule-added after you add a lasting answer to the rulebook. The asking session gets the answer by itself from its hook: never message another session, never use SendMessage, and never answer anything that is not in `decide list`. Finish with a short summary: answered, rules added, undos recorded, still open, and any whose asking session has closed (it will not act on the answer).',
};

const EXPLAIN_FIRST = 'First explain, simply and briefly, what you will do and the steps, in order, then stop and wait until the owner says "go". ';

/** ['claude', <kind template + prompt>]; no prompt argument when both are empty. */
export function claudeCommand(req: NewSessionRequest, templates: Partial<Record<SessionKind, string>> = {}): string[] {
  const t = (req.explainFirst ? EXPLAIN_FIRST : '') + (templates[req.kind] ?? DEFAULT_TEMPLATES[req.kind] ?? '').replace('<planPath>', req.planPath ?? '').replace('<handoffPath>', req.handoffPath ?? '');
  const text = (t + req.prompt).trim() ? t + req.prompt : '';
  return text ? ['claude', text] : ['claude'];
}

export interface SetupDeps {
  tmux: Pick<Tmux, 'newSession' | 'list'>;
  hookPort: number;
  hookToken: string;
  onCreated: (meta: SessionMeta & { tmuxName: string }) => void;
  exec?: (cmd: string, args: string[], opts: { cwd: string }) => Promise<unknown>;
  templates?: Partial<Record<SessionKind, string>>;
  /** Names past sessions held: never reused, or the old card would open the new session (owner 10 Dec). */
  usedNames?: () => string[];
}

/** Starts claude in a new tmux session; a one-run SessionStart hook carries the tmux name back so the board can bind it. */
export async function newSession(req: NewSessionRequest, d: SetupDeps, extra: { group?: string | null; lead?: boolean } = {}): Promise<string> {
  const taken = [...(await d.tmux.list()).map(t => t.name), ...(d.usedNames?.() ?? [])];
  // No name typed: Claude Code titles the session itself from the message (its ai-title), so don't pass -n.
  const tmuxName = Tmux.safeName(req.name || req.kind, taken);
  const bindHook = { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: hookCommand(d.hookPort, d.hookToken, tmuxName), timeout: 3 }] }] } };
  const [bin, ...prompt] = claudeCommand(req, d.templates);
  d.onCreated({ tmuxName, name: req.name || undefined, kind: req.kind, group: extra.group ?? req.group ?? null, lead: extra.lead ?? false, firstPrompt: req.prompt });
  await d.tmux.newSession(tmuxName, req.cwd, [bin, ...(req.name ? ['-n', req.name] : []), ...(req.model ? ['--model', req.model] : []), '--settings', JSON.stringify(bindHook), ...(prompt.length ? ['--', ...prompt] : [])]);
  return tmuxName;
}

/** Creates any missing worktrees (running afterCreate in each), then starts every session in one group. */
export async function startSetup(setup: Setup, d: SetupDeps): Promise<ActionResult> {
  const exec = d.exec ?? ((c, a, o) => run(c, a, o));
  const home = setup.sessions.find(s => s.lead && !s.worktree)?.cwd ?? setup.sessions.find(s => !s.worktree)?.cwd;
  for (const s of setup.sessions) {
    const w = s.worktree;
    if (!w || existsSync(w.path)) continue;
    const repo = w.repo ?? home;
    if (!repo) return { ok: false, reason: `no repo to create ${w.path} from` };
    const branchExists = await run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${w.branch}`], { cwd: repo }).then(() => true, () => false);
    try { await run('git', ['worktree', 'add', ...(branchExists ? [w.path, w.branch] : ['-b', w.branch, w.path, w.base])], { cwd: repo }); }
    catch (e) { return { ok: false, reason: `git worktree add ${w.path} failed: ${(e as Error).message}` }; }
    for (const cmd of w.afterCreate) {
      try { await exec('/bin/sh', ['-c', cmd], { cwd: w.path }); }
      catch (e) { return { ok: false, reason: `"${cmd}" failed in ${w.path}: ${(e as Error).message}` }; }
    }
  }
  for (const s of setup.sessions) {
    await newSession({ prompt: s.prompt, cwd: s.cwd, kind: s.kind, name: s.name, ...(s.model ? { model: s.model } : {}) }, d, { group: setup.name, lead: !!s.lead });
  }
  return { ok: true };
}

/** "Overseer + workers N": a one-off group of a lead and N workers in the same folder. */
export function overseerSetup(req: NewSessionRequest, now = new Date()): Setup {
  const n = Math.max(1, req.workers ?? 2);
  const team = req.name || `Team ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const lead = `${team} lead`;
  const workers = Array.from({ length: n }, (_, i) => `${team} ${i + 1}`);
  const list = workers.map(w => `"${w}"`).join(', ');
  // The lead is told who its workers are and how to reach them; workers wait for it (7 Dec: they used to start with nothing to do).
  const leadPrompt = `You lead a team of ${n} Claude Code worker sessions in this folder: ${list}. They start idle and wait for you. `
    + 'Split the work below into tasks that don\'t touch the same files, send each worker its task with SendMessage (ListAgents shows them by name), '
    + 'check on their progress, and report back when it is all done. If you cannot message them, write out each worker\'s task so the owner can paste it. '
    + (req.prompt ? `The work: ${req.prompt}` : 'Ask the owner what the work is first.');
  const model = req.model ? { model: req.model } : {};
  return {
    name: team,
    sessions: [
      { name: lead, cwd: req.cwd, kind: 'Overseer + workers', prompt: (req.explainFirst ? EXPLAIN_FIRST : '') + leadPrompt, lead: true, ...model },
      ...workers.map(w => ({ name: w, cwd: req.cwd, kind: 'Plain' as SessionKind, ...model,
        prompt: `You are worker "${w}" on a team led by the session "${lead}". Wait for its task, then do it and report back to it. Don't start other work.` })),
    ],
  };
}

/** A new worktree beside the repo (`<repo>-worktrees/<slug>`) on branch `session/<slug>`, cut from the folder's current commit. */
export async function makeWorktree(cwd: string, label: string, now = new Date()): Promise<{ ok: true; path: string } | { ok: false; reason: string }> {
  let top: string;
  try { top = resolve(cwd, (await run('git', ['rev-parse', '--show-cdup'], { cwd })).stdout.toString().trim() || '.'); }
  catch { return { ok: false, reason: `${cwd} is not a git repository, so it can't have a worktree` }; }
  const p2 = (n: number) => String(n).padStart(2, '0');
  const slug = `${Tmux.safeName(label, [])}-${p2(now.getMonth() + 1)}${p2(now.getDate())}-${p2(now.getHours())}${p2(now.getMinutes())}`;
  const path = join(`${top}-worktrees`, slug);
  try { await run('git', ['worktree', 'add', '-q', '-b', `session/${slug}`, path, 'HEAD'], { cwd: top }); }
  catch (e) { return { ok: false, reason: `git worktree add ${path} failed: ${(e as Error).message}` }; }
  return { ok: true, path };
}

/** A fresh worktree's installs (owner 7 Dec): composer when there's a composer.json, npm ci when there's a
 *  package-lock.json. Never copies .env (it holds keys). Returns what failed, so the session can be told. */
export async function installDeps(path: string, exec: NonNullable<SetupDeps['exec']>): Promise<string[]> {
  const cmds = [
    existsSync(join(path, 'composer.json')) ? 'composer install --no-interaction' : '',
    existsSync(join(path, 'package-lock.json')) ? 'npm ci' : '',
  ].filter(Boolean);
  const failed: string[] = [];
  for (const cmd of cmds) {
    try { await exec('/bin/zsh', ['-lc', cmd], { cwd: path }); }
    catch (e) { failed.push(`${cmd} failed: ${((e as Error).message || '').split('\n')[0].slice(0, 160)}`); }
  }
  return failed;
}

/** The Support button's session: plain, in the dashboard's own repo, no prompt (the owner types the ask; CLAUDE.md there gives the context). */
export function supportRequest(repo: string): NewSessionRequest {
  return { kind: 'Plain', name: SUPPORT_NAME, cwd: repo, prompt: '' };
}

/** Everything "Start session" does: an optional new worktree, then one session or a lead and its workers. */
export async function startNew(req: NewSessionRequest, d: SetupDeps, now = new Date()): Promise<ActionResult> {
  let cwd = req.cwd;
  if (req.worktree) {
    const w = await makeWorktree(req.cwd, req.name || req.kind, now);
    if (!w.ok) return w;
    cwd = w.path;
    const failed = await installDeps(cwd, d.exec ?? ((c, a, o) => run(c, a, { ...o, maxBuffer: 32 * 1024 * 1024 })));
    if (failed.length) req = { ...req, prompt: `${req.prompt ? `${req.prompt}\n\n` : ''}Note: in this new worktree, ${failed.join('; ')}. Run it before anything that needs it.` };
  }
  const r = { ...req, cwd };
  if (r.kind === 'Overseer + workers') return startSetup(overseerSetup(r, now), d);
  await newSession(r, d);
  return { ok: true };
}

/** The git worktree a folder is in (not the main checkout), so a saved setup can re-create it. */
function worktreeOf(cwd: string): NonNullable<Setup['sessions'][number]['worktree']> | undefined {
  try {
    const [gitDir, common, top, branch] = execFileSync('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel', '--abbrev-ref', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n');
    if (!branch || branch === 'HEAD' || gitDir === common) return undefined;
    return { branch, base: branch, path: top, afterCreate: [], repo: dirname(common) };
  } catch { return undefined; }
}

/** Saves the open sessions the app owns (name, folder, kind, first prompt) as a named setup. */
export function saveSetup(name: string, sessions: Session[], store: Store): void {
  const meta = store.get().sessions;
  const captured = sessions.filter(s => s.owned && !s.closedAt).map(s => ({
    name: s.name, cwd: s.cwd, kind: s.kind as SessionKind, prompt: meta[s.id]?.firstPrompt ?? '', ...(s.lead ? { lead: true } : {}),
    ...((w => (w ? { worktree: w } : {}))(s.cwd ? worktreeOf(s.cwd) : undefined)),
  }));
  store.update(d => { d.setups = [...d.setups.filter(x => x.name !== name), { name, sessions: captured }]; });
}

/** Checkbox lines when present, else `### Task` headings. */
/** Plan progress that means something (spec §15): ledger completions against ### Task headings; else ticked boxes; else null. */
export function planProgress(path: string): { done: number; total: number; current?: string; items?: { n: string; t: string; done: boolean }[] } | null {
  let text: string;
  try { text = readFileSync(path, 'utf8'); } catch { return null; }
  const heads = [...text.matchAll(/^### Task (\d+[a-z]?)\b[:.\s-]*(.*)$/gm)].map(m => ({ n: m[1], title: m[2].trim() }));
  const headings = heads.length;
  const root = path.includes('/docs/') ? path.slice(0, path.lastIndexOf('/docs/')) : null;
  if (root) {
    const name = path.split('/').pop()!.replace(/\.md$/, '');
    try {
      const ledger = readFileSync(`${root}/.superpowers/sdd/${name}/progress.md`, 'utf8');
      // "Task 2: complete", also "- Task 1/2/17: complete" for a group done together (8 Dec).
      // Also "Task 0: done by controller", "Task 9: COMPLETE", "Task 8: DEPLOYED dev …" (owner 9 Dec: a finished plan sat on Task 0).
      const doneSet = new Set([...ledger.matchAll(/^(?:- )?Task (\d+[a-z]?(?:\/\d+[a-z]?)*): (?:complete|completed|done|finished|deployed)\b/gim)].flatMap(m => m[1].split('/')));
      const done = doneSet.size;
      const total = Math.max(headings, done);
      // Now is the first open task after the furthest done one; a step left open near the start is not where it is.
      const last = heads.reduce((i, h, j) => (doneSet.has(h.n) ? j : i), -1);
      const cur = heads.slice(last + 1).find(h => !doneSet.has(h.n)) ?? heads.find(h => !doneSet.has(h.n));
      const items = heads.map(h => ({ n: h.n, t: h.title || `Task ${h.n}`, done: doneSet.has(h.n) }));
      if (total) return { done, total, ...(items.length ? { items } : {}), ...(cur ? { current: cur.title ? `${cur.n} · ${cur.title}` : `Task ${cur.n}` } : {}) };
    } catch { /* no ledger */ }
  }
  const ticked = (text.match(/^\s*- \[x\]/gim) ?? []).length;
  const open = (text.match(/^\s*- \[ \]/gm) ?? []).length;
  return ticked ? { done: ticked, total: ticked + open } : null;
}

const LEDGER_HEAD = /^# SDD ledger — plan: (.+)$/m;
/** The plan an SDD run in this folder (or a parent, up to the repo root) is working through: the newest ledger's first line. */
/** A plan named by file name only, kept in another working copy: find the SDD ledger of the same name under these
 *  folders (one level down, e.g. ~/Developer/wt-*) and return the plan it names (8 Dec). Newest ledger wins. */
export function planByLedgerName(name: string, roots: string[]): string | null {
  let best: { path: string; at: number } | null = null;
  for (const r of roots) {
    let dirs: string[] = [];
    try { dirs = readdirSync(r); } catch { continue; }
    for (const d of dirs) {
      const f = join(r, d, '.superpowers', 'sdd', name, 'progress.md');
      try {
        const at = statSync(f).mtimeMs;
        const m = LEDGER_HEAD.exec(readFileSync(f, 'utf8').slice(0, 600));
        const p = m ? resolve(join(r, d), m[1].trim()) : null;
        if (p && existsSync(p) && (!best || at > best.at)) best = { path: p, at };
      } catch { /* no ledger here */ }
    }
  }
  return best?.path ?? null;
}

export function ledgerPlan(cwd: string): string | null {
  let dir = cwd;
  for (let i = 0; i < 4 && dir && dir !== '/'; i++, dir = dirname(dir)) {
    const sdd = join(dir, '.superpowers', 'sdd');
    let best: { path: string; at: number } | null = null;
    try {
      for (const d of readdirSync(sdd)) {
        const f = join(sdd, d, 'progress.md');
        try {
          const at = statSync(f).mtimeMs;
          const m = LEDGER_HEAD.exec(readFileSync(f, 'utf8').slice(0, 600));
          if (m && (!best || at > best.at)) best = { path: resolve(dir, m[1].trim().replace(/^~(?=\/)/, process.env.HOME ?? '~')), at };
        } catch { /* no ledger in this folder */ }
      }
    } catch { /* no sdd folder here */ }
    if (best) return best.path;
    if (existsSync(join(dir, '.git'))) break;
  }
  return null;
}

export function countTasks(path: string): { done: number; total: number } | null {
  let text: string;
  try { text = readFileSync(path, 'utf8'); } catch { return null; }
  const done = (text.match(/^\s*- \[x\]/gim) ?? []).length;
  const open = (text.match(/^\s*- \[ \]/gm) ?? []).length;
  if (done + open) return { done, total: done + open };
  return { done: 0, total: (text.match(/^### Task\b/gm) ?? []).length };
}
