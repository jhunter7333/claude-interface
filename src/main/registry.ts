import { buildTestPrompt, parseTestStatus, readProgress } from './testing';
import { runners, staleHolders } from './tmuxNames';
import { parsePs, run, sessionPidsFrom, type Proc } from './lock';
import { markOf, sinceText, type SeenMark } from '../shared/since';
import { forecast, perSession } from './forecast';
import type { QueueView } from './queues';
import { EventEmitter } from 'node:events';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve, sep } from 'node:path';
import { planByLedgerName, ledgerPlan, planProgress } from './setups';
import type { TaskItem, BoardSnapshot, ConvoLine, LiveStatus, Session, SessionMeta, SourceEvent, TranscriptEntry, LockState, DecisionsSnapshot } from '../shared/types';
import { blank, ORDER, reduce } from './state';
import { readRecent, Tail } from './transcript';
import type { Store } from './store';

const CONVO_MAX = 60;
const RESUMMARY_MS = 5 * 60_000; // owner: refresh a working session's summary every 5 min, only if it said something new
const toolLine = (name: string, input: any): string => {
  const arg = input?.command ?? input?.file_path ?? input?.pattern ?? input?.description ?? input?.prompt ?? '';
  const a = String(arg).split('\n')[0];
  const short = input?.file_path ? a.split('/').pop()! : a;
  return (short ? `${name} · ${short}` : name).slice(0, 140);
};
const DEFAULT_PROJECT_NAMES: Record<string, string> = {};
import type { Tmux } from './tmux';
import { gitInfo as realGitInfo } from './git';

const DAY = 24 * 3600_000;
const GIT_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit', 'Bash']);
const PLAN_FILE = /plans\/[\w.-]+\.md/;
const LIVE_STATUS = new Set(['busy', 'idle', 'shell']);
const PROGRESS = /^progress (\d+)\/(\d+)(?: (.*))?$/gm;
/** Background output files are only read inside Claude's temp folders. */
const TEST_STATUS_MS = 120_000;
const TEMP_ROOTS = [realpathSync(tmpdir()) + sep, resolve(tmpdir()) + sep, '/private/tmp/claude-', '/tmp/claude-'];

export interface RegistryDeps {
  tmux: Pick<Tmux, 'list'>; store: Store; projectsDir: string; statusDir: string;
  /** Claude Code's live-session records (<pid>.json with pid + sessionId). Only those two fields are read; .key files are never opened. */
  liveDir?: string;
  /** The process list (ps); a test passes its own. */
  procs?: () => Promise<Proc[]>;
  /** Claude Code's saved task lists: <dir>/<sessionId>/<n>.json with subject and status. */
  tasksDir?: string;
  gitInfo?: typeof realGitInfo; now?: () => number;
  /** Where other working copies live, for plans named by file name only (8 Dec). Default ~/Developer. */ worktreeRoots?: string[];
  /** The summary model, for a running test's now / left line (owner 9 Dec). */ askTest?: (prompt: string) => Promise<string>;
}

/** Holds every session, feeds events through the reducer, emits board snapshots. */
export class Registry extends EventEmitter {
  private sessions = new Map<string, Session>();
  private tails = new Map<string, Tail>();
  private hidden = new Set<string>();
  private pending = new Map<string, SessionMeta>();
  private adopting = new Set<string>();
  private plans = new Map<string, string>(); // session → absolute plan path
  private gitTimers = new Map<string, NodeJS.Timeout>();
  private timers: NodeJS.Timeout[] = [];
  private emitTimer: NodeJS.Timeout | null = null;
  private limits: BoardSnapshot['limits'] = { fiveHour: null, sevenDay: null };
  /** When a limit was seen at 100%: the time it resets (ms). Status files go stale while no session runs. */
  private hitUntil: number | null = null;
  private weekResetsAt: number | null = null;
  private lock: LockState | undefined;
  /** The test lock and its queue (lock.ts); a snapshot goes out only when it changed. */
  private queues: QueueView[] = [];
  /** Shared queues (10 Dec); a snapshot goes out only when they changed. */
  private decisions: DecisionsSnapshot | undefined;
  /** The decisions pile (10 Dec); a snapshot goes out only when it changed. */
  setDecisions(d: DecisionsSnapshot): void { if (JSON.stringify(d) === JSON.stringify(this.decisions)) return; this.decisions = d; this.emitSoon(); }
  setQueues(q: QueueView[]): void { if (JSON.stringify(q) === JSON.stringify(this.queues)) return; this.queues = q; this.emitSoon(); }
  setLock(l: LockState): void { if (JSON.stringify(l) === JSON.stringify(this.lock)) return; this.lock = l; this.emitSoon(); }
  private readonly now: () => number;
  private readonly gitInfo: typeof realGitInfo;

  constructor(private deps: RegistryDeps) {
    super();
    this.now = deps.now ?? Date.now;
    this.gitInfo = deps.gitInfo ?? realGitInfo;
  }

  async start(): Promise<void> {
    const cutoff = this.now() - DAY;
    const files: string[] = [];
    for (const dir of await readdir(this.deps.projectsDir).catch(() => [])) {
      for (const f of await readdir(join(this.deps.projectsDir, dir)).catch(() => [])) {
        if (!f.endsWith('.jsonl')) continue;
        const p = join(this.deps.projectsDir, dir, f);
        if ((await stat(p)).mtimeMs >= cutoff) files.push(p);
      }
    }
    for (const p of files) await this.load(p);
    await this.claimRunningNames();
    // Records that still share a terminal name: the most recently active keeps it (owner 10 Dec).
    const meta = this.deps.store.get().sessions;
    const stale = staleHolders(Object.entries(meta).map(([id, m]) => ({ id, tmuxName: m.tmuxName, lastEventAt: this.sessions.get(id)?.lastEventAt ?? 0 })));
    for (const id of stale) this.releaseName(meta[id].tmuxName!, '', [id]);
    await this.syncTmux();
    await this.refreshTasks();
    this.ingest({ kind: 'tick', at: this.now() }); // wake-ups that passed while the app was closed
    for (const s of this.sessions.values()) if (!s.ended && !s.closedAt && !s.turnActive && s.lastText) this.askSummary(s);
    await this.readLimits();
    this.timers.push(
      setInterval(() => this.pollNow(), 2000), // the backup: hooks read at once (owner 10 Dec)
      setInterval(() => this.ingest({ kind: 'tick', at: this.now() }), 30_000),
      setInterval(() => { void this.syncTmux(); void this.readLimits(); void this.readJobOutputs(true); }, 5_000), // live busy/idle records: owner found 15 s too slow
      setInterval(() => { void this.readJobOutputs(); void this.refreshTasks(); }, 15_000),
      setInterval(() => { void this.refreshPlans(); this.refreshSummaries(); }, 60_000),
      setTimeout(() => void this.refreshPlans(), 3_000), // bars show soon after a start, not a minute later (8 Dec)
      setInterval(() => { for (const s of this.sessions.values()) if (s.turnActive) this.scheduleGit(s.id, 0); }, 60_000),
    );
    this.emitSoon();
  }

  stop(): void {
    this.timers.forEach(clearInterval); this.timers = [];
    this.gitTimers.forEach(clearTimeout); this.gitTimers.clear();
    if (this.emitTimer) clearTimeout(this.emitTimer);
  }

  private async load(path: string): Promise<void> {
    const id = basename(path, '.jsonl');
    const entries = await readRecent(path);
    const meta = entries.find(e => e.t === 'meta');
    if (meta && meta.t === 'meta' && meta.entrypoint?.startsWith('sdk')) { this.hidden.add(id); return; }
    let s = this.withMeta(blank(id, this.now()));
    for (const entry of entries) { this.noteSpend(id, entry); if (entry.t === 'user') this.notePlan(id, entry.text, s.cwd); if (entry.t === 'assistant') this.notePlanTools(id, entry.tools); s = reduce(s, { kind: 'transcript', sessionId: id, entry }, this.names()); }
    if (!this.convo.has(id)) for (const entry of entries) this.noteConvo(id, entry);
    this.sessions.set(id, s);
    this.tails.set(id, new Tail(path, (await stat(path)).size));
  }

  private withMeta(s: Session): Session {
    const m = this.deps.store.get().sessions[s.id];
    if (!m) return s;
    return { ...s, name: m.name ?? s.name, kind: m.kind ?? s.kind, group: m.group ?? s.group, lead: m.lead ?? s.lead, tmuxName: m.tmuxName ?? s.tmuxName, closedAt: m.closedAt ?? s.closedAt };
  }

  // Card names and the names sessions call each other by (acme-repo-29, PARTNERS…), for "waiting on X" (8 Dec).
  private names(): string[] { return [...this.sessions.values()].flatMap(s => [s.name, s.peerName ?? '']).filter(Boolean); }

  private misses = new Map<string, number>();
  private synced = false;

  private async syncTmux(): Promise<void> {
    const alive = new Set((await this.deps.tmux.list()).filter(t => !t.dead).map(t => t.name));
    const live = await this.liveSessions();
    for (const [id, s] of this.sessions) {
      if (id.startsWith('pending:') && s.tmuxName && !alive.has(s.tmuxName)) { this.sessions.delete(id); continue; }
      const owned = !!s.tmuxName && alive.has(s.tmuxName);
      // A record caught mid-write reads as missing: call it ended only after two misses in a row (one at startup, when nothing is being rewritten).
      const missing = !!live && !owned && !id.startsWith('pending:') && !live.has(id);
      const count = missing ? (this.misses.get(id) ?? 0) + 1 : 0;
      this.misses.set(id, count);
      const ended = missing && (count >= 2 || !this.synced || s.ended);
      let n = owned !== s.owned || ended !== s.ended ? { ...s, owned, ended } : s;
      const rec = live?.get(id);
      if (rec?.status) n = reduce(n, { kind: 'live', sessionId: id, status: rec.status, name: rec.name, named: rec.named, statusAt: rec.statusAt, at: this.now() }, this.names());
      if (n !== s) this.sessions.set(id, n);
    }
    this.synced = true;
    this.emitSoon();
  }

  /** Running claude sessions by id (name + status), or null when the folder can't be read (then nothing is marked ended). */
  private async liveSessions(): Promise<Map<string, { name: string | null; named: boolean; status: LiveStatus | null; statusAt?: number }> | null> {
    if (!this.deps.liveDir) return null;
    let files: string[];
    try { files = (await readdir(this.deps.liveDir)).filter(f => /^\d+\.json$/.test(f)); } catch { return null; }
    const ids = new Map<string, { name: string | null; named: boolean; status: LiveStatus | null; statusAt?: number }>();
    for (const f of files) {
      try {
        const { pid, sessionId, name, nameSource, status, statusUpdatedAt } = JSON.parse(await readFile(join(this.deps.liveDir, f), 'utf8'));
        if (typeof pid === 'number' && typeof sessionId === 'string') {
          process.kill(pid, 0);
          ids.set(sessionId, { name: typeof name === 'string' && name ? name : null, named: nameSource === 'user', status: LIVE_STATUS.has(status) ? status : null, ...(typeof statusUpdatedAt === 'number' ? { statusAt: statusUpdatedAt } : {}) });
        }
      } catch { /* dead process or partial file */ }
    }
    return ids;
  }

  /** The first prompt that names a plan file sets the session's plan. */
  private notePlan(id: string, text: string, cwd: string): void {
    if (this.plans.has(id)) return;
    const m = PLAN_FILE.exec(text);
    if (!m) return;
    // The path may be absolute and contain spaces ("…/Acme Repo/docs/plans/x.md"): try every start
    // on the line, longest first, and keep the first that exists; else the bare cwd-relative form.
    const left = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
    const starts = [...left].map((_, i) => i).filter(i => i === 0 || /[\s`'"(]/.test(left[i - 1]));
    const full = (i: number) => resolve(cwd || '/', (left.slice(i) + m[0]).replace(/^~(?=\/)/, process.env.HOME ?? '~'));
    // Not found here: it may live in another working copy, next to a ledger of the same name (8 Dec). Never keep a
    // path that does not exist.
    const hit = starts.map(full).find(p => existsSync(p)) ?? planByLedgerName(basename(m[0], '.md'), this.roots());
    if (hit) this.setPlan(id, hit);
  }

  /** A plan file the session writes or edits itself, or an SDD ledger in any working copy, becomes its plan; the latest
   *  wins, as sessions move from plan to plan. A plan only read is taken when it has none (owner 8 Dec: plans written in
   *  other working copies, and SDD ledgers there, gave no progress). */
  private notePlanTools(id: string, tools: { name: string; input: unknown }[]): void {
    for (const t of tools) {
      if (!['Write', 'Edit', 'MultiEdit', 'Read'].includes(t.name)) continue;
      const p = (t.input as { file_path?: unknown } | null)?.file_path;
      if (typeof p !== 'string' || !p.endsWith('.md') || !p.startsWith('/')) continue;
      const led = /^(.*)\/\.superpowers\/sdd\/[^/]+\/progress\.md$/.exec(p);
      const plan = led ? ledgerPlan(led[1]) : PLAN_FILE.test(p) ? p : null;
      if (!plan || this.plans.get(id) === plan || (t.name === 'Read' && this.plans.has(id))) continue;
      this.setPlan(id, plan);
    }
  }

  private roots(): string[] { return this.deps.worktreeRoots ?? [join(process.env.HOME ?? '/', 'Developer')]; }

  private setPlan(id: string, path: string): void {
    this.plans.set(id, path);
    this.deps.store.update(d => { d.sessions[id] = { ...d.sessions[id], plan: path }; });
  }

  /** Re-read each session's plan file for done/total. */
  async refreshPlans(): Promise<void> {
    // No plan named in a prompt: an SDD ledger in its working folder names one (7 Dec).
    for (const [id, s] of this.sessions) {
      if (this.plans.has(id) || s.closedAt || s.ended) continue;
      // Remembered from before a restart (8 Dec); else an SDD ledger in its working folder names one (7 Dec).
      const saved = this.deps.store.get().sessions[id]?.plan;
      const p = saved && existsSync(saved) ? saved : saved ? planByLedgerName(basename(saved, '.md'), this.roots()) ?? (s.cwd ? ledgerPlan(s.cwd) : null) : s.cwd ? ledgerPlan(s.cwd) : null;
      if (p) this.plans.set(id, p);
    }
    for (const [id, path] of this.plans) {
      const c = planProgress(path);
      if (c && c.total > 0) this.ingest({ kind: 'plan', sessionId: id, done: c.done, total: c.total, name: c.current ?? basename(path, '.md'), at: this.now(), ...(c.items ? { items: c.items } : {}) });
    }
  }

  /** Task lists from Claude Code's own saved files: complete even when the transcript tail missed TaskCreate (owner 7 Dec). */
  async refreshTasks(): Promise<void> {
    const dir = this.deps.tasksDir;
    if (!dir) return;
    for (const [id, s] of this.sessions) {
      if (s.closedAt || s.ended) continue;
      let names: string[];
      try { names = (await readdir(join(dir, id))).filter(n => /^\d+\.json$/.test(n)); } catch { continue; }
      if (!names.length) continue;
      const rows: { n: number; text: string; status: TaskItem['status'] }[] = [];
      for (const n of names) {
        try {
          const o = JSON.parse(await readFile(join(dir, id, n), 'utf8'));
          if (['pending', 'in_progress', 'completed'].includes(o.status)) rows.push({ n: parseInt(n, 10), text: String(o.subject || o.description || 'Task'), status: o.status });
        } catch { /* a file mid-write: next pass */ }
      }
      rows.sort((a, b) => a.n - b.n);
      this.ingest({ kind: 'tasks', sessionId: id, tasks: rows.map(({ text, status }) => ({ text, status })), at: this.now() });
    }
  }

  /** Last `progress N/M` line in each running background job's output (last 4 KB, temp folders only). */
  async readJobOutputs(testsOnly = false): Promise<void> {
    for (const [id, s] of this.sessions) {
      for (const p of s.pending) {
        if (!p.outputPath || (testsOnly && !p.test)) continue;
        try {
          // A test that writes its own log is read from there: its job output may hold one line (owner 9 Dec).
          const real = await realpath(p.test && p.logPath ? p.logPath : p.outputPath).catch(() => realpath(p.outputPath!));
          if (!TEMP_ROOTS.some(r => real.startsWith(r))) continue;
          const fh = await open(real, 'r');
          try {
            const size = (await fh.stat()).size;
            const len = Math.min(size, p.test ? 16_384 : 4096);
            const buf = Buffer.alloc(len);
            await fh.read(buf, 0, len, size - len);
            const lines = [...buf.toString('utf8').matchAll(PROGRESS)];
            const m = lines[lines.length - 1];
            if (p.test) { const tail = buf.toString('utf8'); const pr = readProgress(tail); if (pr) this.ingest({ kind: 'testProgress', sessionId: id, pendingId: p.id, progress: pr, at: this.now() }); this.askTestStatus(id, p.id, tail); }
            else if (m) this.ingest({ kind: 'progressLine', sessionId: id, done: Number(m[1]), total: Number(m[2]), label: (m[3] ?? '').trim(), at: this.now() });
          } finally { await fh.close(); }
        } catch { /* gone or unreadable */ }
      }
    }
  }

  /** Now / left for a running test (owner 9 Dec): at most every 2 minutes a job, only when its log changed, one at a time. */
  private testAsked = new Map<string, { at: number; tail: string; busy: boolean }>();
  private askTestStatus(sessionId: string, pendingId: string, tail: string): void {
    const ask = this.deps.askTest;
    if (!ask || !tail.trim()) return;
    const key = `${sessionId}:${pendingId}`, last = this.testAsked.get(key);
    if (last && (last.busy || last.tail === tail || this.now() - last.at < TEST_STATUS_MS)) return;
    const mark = { at: this.now(), tail, busy: true };
    this.testAsked.set(key, mark);
    void ask(buildTestPrompt(this.sessions.get(sessionId)?.lastText ?? '', tail)).then(raw => {
      const st = parseTestStatus(raw);
      if (st && this.sessions.get(sessionId)?.pending.some(p => p.id === pendingId)) this.ingest({ kind: 'testStatus', sessionId, pendingId, status: { ...st, at: this.now() }, at: this.now() });
    }).catch(() => undefined).finally(() => { mark.busy = false; });
  }

  private async readLimits(): Promise<void> {
    const dir = this.deps.statusDir;
    const files = await readdir(dir).catch(() => [] as string[]);
    let newest: { at: number; p: string } | null = null;
    for (const f of files.filter(f => f.endsWith('.json'))) {
      const at = (await stat(join(dir, f))).mtimeMs;
      if (!newest || at > newest.at) newest = { at, p: join(dir, f) };
    }
    if (!newest) return;
    try {
      const j = JSON.parse(await readFile(newest.p, 'utf8'));
      this.limits = { fiveHour: j.rate_limits?.five_hour?.used_percentage ?? null, sevenDay: j.rate_limits?.seven_day?.used_percentage ?? null };
      const hit = (['five_hour', 'seven_day'] as const).map(k => j.rate_limits?.[k]).filter(w => w?.used_percentage >= 100 && w.resets_at).map(w => w.resets_at * 1000);
      this.hitUntil = hit.length ? Math.max(...hit) : null;
      const r = j.rate_limits?.seven_day?.resets_at;
      this.weekResetsAt = typeof r === 'number' ? r * 1000 : null;
      this.sampleUsage();
    } catch { /* partial write; next poll */ }
  }

  /** One weekly-usage sample a minute at most, the last 24 h kept, for the forecast. */
  private sampleUsage(): void {
    const pct = this.limits.sevenDay, at = this.now();
    if (pct == null) return;
    const old = this.deps.store.get().usage ?? [];
    if (old.length && at - old[old.length - 1].at < 60_000) return;
    this.deps.store.update(d => { d.usage = [...old.filter(s => at - s.at <= 24 * 3_600_000), { at, pct }]; });
  }

  /** Away mode: Claude Code's usage limit has reset (the hit limit's reset time has passed, or usage is under 100%). */
  limitReset(): boolean {
    if (this.hitUntil != null) return this.now() >= this.hitUntil;
    const l = this.limits;
    return l.sevenDay != null && l.sevenDay < 100 && (l.fiveHour == null || l.fiveHour < 100);
  }

  // One read at a time (two at once would read the same lines twice); a call during a read reads again after it.
  private polling = false;
  private pollAgain = false;
  private pollNow(): void {
    if (this.polling) { this.pollAgain = true; return; }
    this.polling = true;
    void this.pollTails().catch(() => {}).finally(() => { this.polling = false; if (this.pollAgain) { this.pollAgain = false; this.pollNow(); } });
  }

  private async pollTails(): Promise<void> {
    for (const [id, tail] of this.tails) {
      const entries = await tail.read().catch(() => []);
      for (const entry of entries) {
        if (entry.t === 'meta' && entry.entrypoint?.startsWith('sdk')) { this.hidden.add(id); this.sessions.delete(id); }
        this.ingest({ kind: 'transcript', sessionId: id, entry });
      }
    }
  }

  private scheduleGit(id: string, delay = 3000): void {
    clearTimeout(this.gitTimers.get(id));
    this.gitTimers.set(id, setTimeout(async () => {
      const s = this.sessions.get(id);
      if (!s?.cwd) return;
      const g = await this.gitInfo(s.cwd).catch(() => null);
      if (g) this.ingest({ kind: 'git', sessionId: id, at: this.now(), ...g });
    }, delay));
  }

  /** A transcript first seen through a hook: read only its end, like start() does, then tail. Only files under projectsDir. */
  private async adopt(id: string, path: string): Promise<void> {
    const real = resolve(path);
    if (!real.startsWith(resolve(this.deps.projectsDir) + sep) || this.adopting.has(id)) return;
    this.adopting.add(id);
    try {
      const size = (await stat(real)).size;
      const entries = await readRecent(real);
      let s = this.sessions.get(id) ?? this.withMeta(blank(id, this.now()));
      for (const entry of entries) {
        if (entry.t === 'meta' && entry.entrypoint?.startsWith('sdk')) { this.hidden.add(id); this.sessions.delete(id); return; }
        if (entry.t === 'user') this.notePlan(id, entry.text, s.cwd);
        if (entry.t === 'assistant') this.notePlanTools(id, entry.tools);
        this.noteSpend(id, entry);
        s = reduce(s, { kind: 'transcript', sessionId: id, entry }, this.names());
      }
      if (!this.convo.has(id)) for (const entry of entries) this.noteConvo(id, entry);
      // Keep everything the history tells (helpers, tasks, teams…) but the state the live hooks already decided.
      const cur = this.sessions.get(id);
      this.sessions.set(id, cur ? { ...s, state: cur.state, askKind: cur.askKind, since: cur.since, turnActive: cur.turnActive, status: cur.status || s.status, questions: cur.questions, waitsOn: cur.waitsOn, choice: cur.choice, lastEventAt: Math.max(cur.lastEventAt, s.lastEventAt) } : s);
      this.tails.set(id, new Tail(real, size));
      this.emitSoon();
    } catch { /* file not there yet; the next hook retries */ } finally { this.adopting.delete(id); }
  }

  /** A session the app just started in tmux `tmuxName`; its bind hook will carry that name. */
  expectSession(tmuxName: string, meta: SessionMeta): void {
    this.pending.set(tmuxName, meta);
    const id = `pending:${tmuxName}`;
    const s = blank(id, this.now());
    this.sessions.set(id, {
      ...s, name: meta.name || 'New session', kind: meta.kind ?? s.kind, group: meta.group ?? null, lead: !!meta.lead,
      tmuxName, owned: true, state: 'ask', askKind: 'yourTurn', status: 'Starting — answer any question in its terminal',
    });
    this.emitSoon();
  }

  /** A terminal name has one owner: every other record holding it lets go and is closed, since its terminal now runs
   *  another session (owner 10 Dec: old cards opened, resumed into and could /exit the new session). */
  private releaseName(tmuxName: string, keep: string, ids?: string[]): void {
    const losers = ids ?? Object.entries(this.deps.store.get().sessions).filter(([id, m]) => id !== keep && m.tmuxName === tmuxName).map(([id]) => id);
    if (!losers.length) return;
    const at = this.now();
    this.deps.store.update(d => { for (const id of losers) { const m = d.sessions[id]; if (!m) continue; delete m.tmuxName; m.closedAt = m.closedAt ?? at; } });
    for (const id of losers) { const s = this.sessions.get(id); if (s) this.sessions.set(id, { ...s, tmuxName: null, owned: false, closedAt: s.closedAt ?? at }); }
  }

  /** The session actually running in each terminal owns its name and is open; any other holder lets go (owner 10 Dec:
   *  guessing by last activity closed the two new sessions and kept the old records). */
  private async claimRunningNames(): Promise<void> {
    if (!this.deps.liveDir) return;
    const [terms, procs, files] = await Promise.all([
      this.deps.tmux.list().catch(() => []), (this.deps.procs ?? (async () => parsePs(await run('ps', ['-axo', 'pid=,ppid=,etime=,command=']))))(),
      readdir(this.deps.liveDir).catch(() => [] as string[])]);
    const live = await sessionPidsFrom(this.deps.liveDir, files);
    for (const [name, id] of runners(terms.filter(t => !t.dead), procs, live)) {
      this.releaseName(name, id);
      this.deps.store.update(d => { d.sessions[id] = { ...d.sessions[id], tmuxName: name, closedAt: null }; });
      const s = this.sessions.get(id); if (s) this.sessions.set(id, { ...s, tmuxName: name, closedAt: null });
    }
  }

  private bind(id: string, tmuxName: string): void {
    this.releaseName(tmuxName, id);
    const meta = { ...this.pending.get(tmuxName), tmuxName };
    this.pending.delete(tmuxName);
    this.sessions.delete(`pending:${tmuxName}`);
    this.hidden.delete(id);
    this.deps.store.update(d => { d.sessions[id] = { ...d.sessions[id], ...meta }; });
    const s = this.sessions.get(id) ?? blank(id, this.now());
    this.sessions.set(id, { ...this.withMeta(s), owned: true });
  }

  /** Feed one event in; the board updates within ~250 ms. */
  ingest(e: SourceEvent): void {
    // Claude Code fires a hook at nearly every step: read its new lines now and again just after, so the Messages tab
    // shows them at once instead of on the next 2-second poll (owner 10 Dec: it felt slower than Claude).
    if (e.kind === 'hook') { this.pollNow(); setTimeout(() => this.pollNow(), 300); }
    if (e.kind === 'hook' && typeof e.payload?.dash_tmux === 'string') this.bind(e.sessionId, e.payload.dash_tmux);
    if (e.kind === 'tick') {
      for (const [id, s] of this.sessions) this.sessions.set(id, reduce(s, e, this.names()));
      this.emitSoon();
      return;
    }
    if (this.hidden.has(e.sessionId)) return;
    let s = this.sessions.get(e.sessionId);
    if (!s) {
      s = this.withMeta(blank(e.sessionId, this.now()));
    }
    const next = reduce(s, e, this.names());
    this.sessions.set(e.sessionId, next);
    if (s.turnActive && !next.turnActive && next.lastText) this.askSummary(next);
    if (e.kind === 'transcript') this.noteConvo(e.sessionId, e.entry);
    const cwd = this.sessions.get(e.sessionId)?.cwd ?? '';
    if (e.kind === 'hook' && e.event === 'UserPromptSubmit' && typeof e.payload?.prompt === 'string') this.notePlan(e.sessionId, e.payload.prompt, cwd);
    if (e.kind === 'transcript' && e.entry.t === 'user') this.notePlan(e.sessionId, e.entry.text, cwd);
    if (e.kind === 'transcript' && e.entry.t === 'assistant') { this.notePlanTools(e.sessionId, e.entry.tools); this.noteSpend(e.sessionId, e.entry); }
    if (e.kind === 'hook' && e.event === 'PreToolUse' && typeof e.payload?.tool_name === 'string') this.notePlanTools(e.sessionId, [{ name: e.payload.tool_name, input: e.payload.tool_input }]);
    const tp = e.kind === 'hook' ? e.payload?.transcript_path : undefined;
    if (typeof tp === 'string' && !this.tails.has(e.sessionId)) void this.adopt(e.sessionId, tp);
    if (e.kind === 'hook' && e.event === 'PostToolUse' && GIT_TOOLS.has(e.payload?.tool_name)) this.scheduleGit(e.sessionId);
    if (e.kind === 'hook' && e.event === 'SessionStart') this.scheduleGit(e.sessionId, 0);
    this.emitSoon();
  }

  /** Update the stored meta (name, group, tmuxName…) of a session and its live copy. */
  setMeta(id: string, patch: Partial<Session>): void {
    const s = this.sessions.get(id) ?? blank(id, this.now());
    this.sessions.set(id, { ...s, ...patch });
    this.emitSoon();
  }

  get(id: string): Session | undefined { return this.sessions.get(id); }

  private convo = new Map<string, ConvoLine[]>();
  private asked = new Map<string, { text: string; at: number }>();

  /** The recent conversation for the focus panel: prompts, replies, one short line per tool call. Fetched on demand, never in snapshots. */
  conversation(id: string): ConvoLine[] { return this.convo.get(id) ?? []; }

  private noteConvo(id: string, entry: TranscriptEntry): void {
    const add: ConvoLine[] = [];
    if (entry.t === 'user' && entry.text && !/^\s*<task-notification>|^\[Request interrupted/.test(entry.text)) add.push({ who: 'you', text: entry.text.slice(0, 60_000), at: entry.at });
    if (entry.t === 'assistant') {
      if (entry.text) add.push({ who: 'claude', text: entry.text.slice(0, 60_000), at: entry.at });
      for (const t of entry.tools) add.push({ who: 'tool', text: toolLine(t.name, t.input), at: entry.at });
    }
    if (add.length) this.convo.set(id, [...(this.convo.get(id) ?? []), ...add].slice(-CONVO_MAX));
  }

  private askSummary(s: Session): void {
    this.asked.set(s.id, { text: s.lastText, at: this.now() });
    this.emit('turnEnd', this.display(s));
  }

  /** Mid-turn refresh: a working session that has said something new since its last summary, at most every 5 minutes. */
  refreshSummaries(): void {
    for (const s of this.sessions.values()) {
      if (!s.turnActive || s.ended || s.closedAt || !s.lastText) continue;
      const a = this.asked.get(s.id);
      if (a && (a.text === s.lastText || this.now() - a.at < RESUMMARY_MS)) continue;
      this.askSummary(s);
    }
  }

  /** The project as the owner calls it, when its folder has another name (data.json projectNames: folder → name). */
  /** First sight of a session counts as looked at, so a card only shows changes after the app saw it (8 Dec). */
  private firstSeen = new Map<string, SeenMark>();
  /** Each session's reply costs over the last hour, for its share of the week (owner 10 Dec). */
  private spend = new Map<string, { at: number; w: number }[]>();
  private noteSpend(id: string, e: TranscriptEntry): void {
    if (e.t !== 'assistant' || !e.cost || e.at <= this.now() - 3_600_000) return;
    const xs = (this.spend.get(id) ?? []).filter(x => x.at > this.now() - 3_600_000);
    xs.push({ at: e.at, w: e.cost });
    this.spend.set(id, xs);
  }
  /** The owner opened or closed this card: what it shows now is what they saw. */
  markSeen(id: string): void {
    const s = this.sessions.get(id);
    if (s) this.deps.store.update(d => { (d.seen ??= {})[id] = markOf(s, this.now()); });
  }

  private display(s: Session): Session {
    const names = this.deps.store.get().projectNames ?? DEFAULT_PROJECT_NAMES;
    const shown = names[s.project];
    let m = this.deps.store.get().seen?.[s.id] ?? this.firstSeen.get(s.id);
    if (!m) { m = markOf(s, this.now()); this.firstSeen.set(s.id, m); }
    const t = sinceText(m, s);
    return { ...s, ...(shown ? { project: shown } : {}), looked: t ? { text: t, at: m.at } : null };
  }

  snapshot(): BoardSnapshot {
    const cutoff = this.now() - DAY;
    const sessions = [...this.sessions.values()]
      .filter(s => !s.closedAt || s.closedAt >= cutoff)
      .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.since - b.since);
    const fc = forecast(this.deps.store.get().usage ?? [], this.now(), this.weekResetsAt);
    const per = fc?.perHour ? perSession(Object.fromEntries(this.spend), fc.perHour, this.now()) : {};
    return { sessions: withTeams(sessions.map(s => ({ ...this.display(s), weekPerHour: per[s.id] ?? null }))), limits: this.limits, at: this.now(), ...(this.lock ? { lock: this.lock } : {}), ...(this.queues.length ? { queues: this.queues } : {}), ...(fc ? { forecast: fc } : {}), ...(this.decisions ? { decisions: this.decisions } : {}) };
  }

  private emitSoon(): void {
    if (this.emitTimer) return;
    this.emitTimer = setTimeout(() => { this.emitTimer = null; this.emit('snapshot', this.snapshot()); }, 250);
  }
}

const LINK_MIN = 3; // messages either way; one-off coordination pings don't make a team
const LEAD_WORD = /overseer|orchestrat|coordinator/i;

/**
 * Teams (spec §14, revised after first use): a saved setup's group wins. Otherwise sessions the owner named
 * himself (OVERSEER, LEAD…) that exchanged LINK_MIN+ messages form a team. Auto-named sessions stay separate:
 * they mostly receive broadcasts ("dev is frozen"). The lead is the member called overseer/orchestrator/
 * coordinator, else the one that messaged the most teammates. Works on copies; stored groups are untouched.
 */
export function withTeams(sessions: Session[]): Session[] {
  const out = sessions.map(s => ({ ...s, role: (s.group ? (s.lead ? 'lead' : 'worker') : 'solo') as Session['role'] }));
  const free = out.filter(s => !s.group && !s.ended && !s.closedAt && s.peerName && s.peerNamed);
  const between = (a: Session, b: Session) => (a.messaged[b.peerName!] ?? 0) + (b.messaged[a.peerName!] ?? 0);
  const links = new Map<Session, Session[]>(free.map(s => [s, free.filter(t => t !== s && between(s, t) >= LINK_MIN)]));
  const seen = new Set<Session>();
  for (const s of free) {
    if (seen.has(s) || !links.get(s)!.length) continue;
    const team: Session[] = []; const stack = [s];
    while (stack.length) { const x = stack.pop()!; if (seen.has(x)) continue; seen.add(x); team.push(x); stack.push(...links.get(x)!); }
    const reach = (m: Session) => team.filter(t => t !== m && (m.messaged[t.peerName!] ?? 0) > 0).length;
    const sent = (m: Session) => team.reduce((n, t) => n + (m.messaged[t.peerName!] ?? 0), 0);
    const named = team.filter(m => LEAD_WORD.test(m.peerName!) || LEAD_WORD.test(m.name));
    const pool = named.length ? named : team;
    const lead = pool.reduce((a, b) => (reach(b) > reach(a) || (reach(b) === reach(a) && sent(b) > sent(a)) ? b : a));
    for (const m of team) { m.group = `Team · ${lead.peerName}`; m.lead = m === lead; m.role = m === lead ? 'lead' : 'worker'; }
  }
  return out;
}
