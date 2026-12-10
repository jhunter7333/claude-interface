import { classifyTest, testLogOf } from './testing';
import { basename } from 'node:path';
import { KEEP, squeeze } from './squeeze';
import type { Pending, Phase, ReadyCheck, Session, SessionState, SourceEvent, TaskItem, TranscriptEntry, Choice } from '../shared/types';
import { detectUnfinished, detectWaitingOn, detectNextWait, parseQuestions, phaseFromTool } from './detect';

export const ORDER: SessionState[] = ['ask', 'stall', 'work', 'wait', 'ready', 'idle'];
const STALL_MS = 10 * 60_000;
const DAY_MS = 24 * 3_600_000;
const ENDED = new Set(['completed', 'failed', 'killed', 'stopped', 'error', 'cancelled']);
const CTX_MAX = 200_000;
/** The record doesn't say the window; past 200k tokens it must be the 1M one, and stays so (owner 7 Dec: 149%). */
const ctxOf = (s: Session, tokens: number) => {
  const ctxWindow = tokens > CTX_MAX || (s.ctxWindow ?? 0) > CTX_MAX ? 1_000_000 : CTX_MAX;
  return { ctxWindow, ctxPct: Math.round((tokens / ctxWindow) * 100) };
};
const NEEDS_YOU_NOTIFICATIONS = new Set(['permission_prompt', 'agent_needs_input', 'elicitation_dialog']);

export const blank = (id: string, at: number): Session => ({
  id, name: '', kind: 'Plain', project: '', cwd: '', group: null, lead: false, owned: false, tmuxName: null,
  state: 'work', askKind: null, since: at, status: '', phase: null, questions: [], waitsOn: null,
  branch: null, diff: null, pushed: null, ctxPct: null, helpers: 0, turnActive: false, lastEventAt: at,
  checks: [], closedAt: null, lastText: '', ended: false,
  pending: [], agents: [], tasks: [], progress: null, activity: '', lastTest: null, promised: false,
  peerName: null, peerNamed: false, liveStatus: null, messaged: {}, role: 'solo',
  summary: null, firstPrompt: '', recentTexts: [], recent: [],
});

const firstSentence = (t: string) => (t.trim().split(/(?<=[.!?])\s/)[0] ?? '').trim().slice(0, 160);

function withState(s: Session, state: SessionState, at: number, askKind: Session['askKind'] = null): Session {
  return { ...s, state, askKind: state === 'ask' ? askKind : null, since: state === s.state && s.askKind === askKind ? s.since : at };
}

function checksFor(s: Session, openQuestions: number): ReadyCheck[] {
  const c: ReadyCheck[] = [
    { label: 'No open question', ok: openQuestions === 0, value: openQuestions ? `${openQuestions} open` : 'none' },
    { label: 'Helpers stopped', ok: running(s) === 0, value: running(s) ? `${running(s)} running` : 'none' },
  ];
  if (s.diff && s.diff.files > 0) c.push({ label: 'Pushed', ok: s.pushed === true, value: s.pushed ? (s.branch ?? 'yes') : 'not yet' });
  return c;
}

const running = (s: Session) => Math.max(s.helpers, s.agents.filter(a => a.endedAt == null).length);
const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Pending work that will still wake the session at time `at`. */
const live = (p: Pending[], at: number) => p.filter(x => (x.until == null || x.until > at) && at - x.since < DAY_MS);

function describePending(p: Pending[]): string {
  const wake = p.find(x => x.kind === 'wake');
  if (wake) return `wakes ~${hhmm(wake.until!)}`;
  const first = p[0];
  const helpers = p.filter(x => x.kind === 'helper').length;
  if (first.kind === 'helper') return helpers > 1 ? `${helpers} helpers running` : `helper running: ${first.label}`;
  if (first.kind === 'monitor') return `watching: ${first.label}`;
  if (first.kind === 'cron') return `scheduled: ${first.label}`;
  return `background: ${first.label}`;
}

/** Classify a session that is not mid-turn, from its last message and what is still pending. */
function decide(s: Session, at: number, names: string[]): Session {
  const t = s.lastText;
  const questions = parseQuestions(t);
  const pending = live(s.pending, at);
  const next: Session = { ...s, pending, questions, checks: checksFor({ ...s, pending }, questions.length), promised: false, waitsOn: null };
  if (questions.length) return withState(next, 'ask', at, 'question');
  if (pending.length) return { ...withState(next, 'wait', at), waitsOn: describePending(pending) };
  // Its own last words, else a summary written since it went quiet ("Next: push after acme-repo-0d's test ends", 9 Dec).
  const fresh = s.summary && s.summary.at >= s.since && s.summary.at >= s.lastEventAt;
  const waits = detectWaitingOn(t, names) ?? (fresh ? detectNextWait(s.summary!.next ?? '', names) : null);
  if (waits) return { ...withState(next, 'wait', at), waitsOn: waits };
  if (s.liveStatus === 'shell') return { ...withState(next, 'wait', at), waitsOn: 'background job running' };
  if (detectUnfinished(t)) return { ...withState(next, 'wait', at), waitsOn: 'said it would continue', promised: true };
  const shipped = !!next.diff && next.diff.files > 0;
  if (shipped && next.checks.every(c => c.ok)) return withState(next, 'ready', at);
  return withState(next, 'idle', at);
}

/** Decide the state after a finished turn, from its final message. */
function finishTurn(s: Session, text: string, at: number, names: string[]): Session {
  const base: Session = { ...s, turnActive: false, lastText: text || s.lastText, status: firstSentence(text || s.lastText) || s.status, activity: '', choice: null };
  return decide(base, at, names);
}

const base = (p: unknown) => String(p ?? '').split('/').pop() || '';
const TEST_LINE = /^\s*Tests:?\s+(.*\d+ passed.*)$/m;
const PROGRESS_LINE = /^progress (\d+)\/(\d+)(?: (.*))?$/gm;

function tasksProgress(s: Session, tasks: TaskItem[], at: number): Session {
  if (!tasks.length) return { ...s, tasks };
  const done = tasks.filter(t => t.status === 'completed').length;
  const cur = tasks.find(t => t.status === 'in_progress') ?? tasks.find(t => t.status === 'pending');
  const since = s.progress?.source === 'tasks' ? s.progress.since : at;
  return { ...s, tasks, progress: { done, total: tasks.length, label: cur?.text ?? 'All done', source: 'tasks', since } };
}

const same = (a: TaskItem[], b: TaskItem[]) => a.length === b.length && a.every((t, i) => t.text === b[i].text && t.status === b[i].status);
const TASK_STATUS = new Set(['pending', 'in_progress', 'completed']);
const HOUR = 3_600_000;
const IDLE_QUIET_MS = 60_000;
const kindOf = (name: string, input: any): 'r' | 'e' | 't' | 'p' | null => {
  if (name === 'Edit' || name === 'Write' || name === 'NotebookEdit') return 'e';
  if (name === 'Bash') { const c = String(input?.command ?? ''); return /\bgit push\b/.test(c) ? 'p' : TEST_CMD_RE.test(c) ? 't' : 'r'; }
  return name === 'Read' || name === 'Grep' || name === 'Glob' || name === 'WebFetch' || name === 'WebSearch' ? 'r' : null;
};
const TEST_CMD_RE = /\b(composer test|pest|phpunit|vitest|npm (run )?test|pytest|affected-tests|full-suite)\b/;
// A message from another session (<cross-session-message>, <agent-message>) is not the owner writing (owner 10 Dec).
const isPrompt = (t: string) => !/^\s*<task-notification>|^\s*<cross-session-message|^\s*<agent-message|^\[Request interrupted/.test(t);

/** One tool call: what it says about activity, pending work, helpers, tasks and teams. */
function applyTool(s: Session, tool: { id?: string; name: string; input: unknown }, at: number): Session {
  const i: any = tool.input ?? {};
  const id = tool.id ?? `${tool.name}-${at}`;
  switch (tool.name) {
    case 'Edit': case 'Write': case 'NotebookEdit': return { ...s, activity: `editing ${base(i.file_path ?? i.notebook_path)}` };
    case 'Read': return { ...s, activity: `reading ${base(i.file_path)}` };
    case 'Bash': {
      const label = String(i.description || i.command || 'command').slice(0, 80);
      const n = { ...s, activity: label };
      const test = classifyTest(String(i.command ?? ''), String(i.description ?? ''));
      const logPath = test ? testLogOf(String(i.command ?? '')) : null;
      return i.run_in_background ? { ...n, pending: [...n.pending, { id, kind: 'job', label, since: at, ...(test ? { test } : {}), ...(logPath ? { logPath } : {}) }] } : n;
    }
    case 'Monitor': {
      const label = String(i.description || 'a condition').slice(0, 80);
      return { ...s, activity: `watching: ${label}`, pending: [...s.pending, { id, kind: 'monitor', label, since: at }] };
    }
    case 'Agent': case 'Task': {
      const name = String(i.description || i.subagent_type || 'helper').slice(0, 80);
      const bg = !!i.run_in_background;
      const agents = [...s.agents, { id, name, type: String(i.subagent_type || 'general-purpose'), since: at, endedAt: null, background: bg }].slice(-30);
      return { ...s, agents, activity: `helper: ${name}`, pending: bg ? [...s.pending, { id, kind: 'helper', label: name, since: at }] : s.pending };
    }
    case 'ScheduleWakeup': {
      const secs = Number(i.delaySeconds);
      if (i.stop || !Number.isFinite(secs)) return { ...s, pending: s.pending.filter(p => p.kind !== 'wake') };
      return { ...s, pending: [...s.pending.filter(p => p.kind !== 'wake'), { id, kind: 'wake', label: String(i.reason || 'wake-up'), since: at, until: at + secs * 1000 }] };
    }
    case 'CronCreate': return { ...s, pending: [...s.pending, { id, kind: 'cron', label: String(i.cron || i.schedule || 'cron job').slice(0, 40), since: at }] };
    case 'TodoWrite': {
      const todos = Array.isArray(i.todos) ? i.todos : [];
      return tasksProgress(s, todos.map((t: any) => ({ text: String(t.content ?? ''), status: TASK_STATUS.has(t.status) ? t.status : 'pending', ...(t.activeForm ? { doing: String(t.activeForm).slice(0, 120) } : {}) })), at);
    }
    case 'TaskCreate': return tasksProgress(s, [...s.tasks, { text: String(i.subject || i.description || 'Task'), status: 'pending', ...(i.activeForm ? { doing: String(i.activeForm).slice(0, 120) } : {}) }], at);
    case 'TaskUpdate': {
      const k = parseInt(String(i.taskId), 10) - 1;
      if (!(k >= 0 && k < s.tasks.length) || !TASK_STATUS.has(i.status)) return s;
      return tasksProgress(s, s.tasks.map((t, j) => (j === k ? { ...t, status: i.status, ...(i.activeForm ? { doing: String(i.activeForm).slice(0, 120) } : {}) } : t)), at);
    }
    case 'SendMessage': {
      const to = typeof i.to === 'string' ? i.to.trim() : '';
      if (!to || (!(to in s.messaged) && Object.keys(s.messaged).length >= 30)) return s;
      return { ...s, messaged: { ...s.messaged, [to]: (s.messaged[to] ?? 0) + 1 } };
    }
    default: return s;
  }
}

function applyResult(s: Session, e: Extract<TranscriptEntry, { t: 'toolResult' }>): Session {
  let n = s;
  const id = e.toolUseId;
  if (id) {
    n = { ...n, agents: n.agents.map(a => (a.id === id && !a.background && a.endedAt == null ? { ...a, endedAt: e.at } : a)) };
    if (e.bgPath) n = { ...n, pending: n.pending.map(p => (p.id === id ? { ...p, outputPath: e.bgPath } : p)) };
    if (e.bgId) n = { ...n, pending: n.pending.map(p => (p.id === id ? { ...p, taskId: e.bgId } : p)), agents: n.agents.map(a => (a.id === id ? { ...a, taskId: e.bgId } : a)) };
  }
  const t = e.text.match(TEST_LINE);
  if (t) {
    const passed = Number(t[1].match(/(\d+) passed/)?.[1] ?? 0);
    const failed = Number(t[1].match(/(\d+) failed/)?.[1] ?? 0);
    n = { ...n, lastTest: { passed, failed } };
  }
  const lines = [...e.text.matchAll(PROGRESS_LINE)];
  const last = lines[lines.length - 1];
  if (last && n.progress?.source !== 'tasks') {
    n = progressLine(n, Number(last[1]), Number(last[2]), (last[3] ?? '').trim(), e.at);
  }
  return n;
}

function progressLine(s: Session, done: number, total: number, label: string, at: number): Session {
  if (s.progress?.source === 'tasks' || !(total > 0)) return s;
  const since = s.progress?.source === 'line' ? s.progress.since : at;
  return { ...s, progress: { done: Math.min(done, total), total, label: label || 'Running', source: 'line', since } };
}

const TOOL_HOOKS = new Set(['PreToolUse', 'PostToolUse', 'PostToolUseFailure']);
/** Tools Claude Code runs by itself, outside any turn. */
const BACKGROUND_TOOLS = new Set(['RemoteTrigger']);

/** The owner wrote after the summary was made: what it listed for them is answered or out of date (owner 7 Dec). */
function answered(s: Session, at: number): Session {
  return s.summary && s.summaryAt != null && at > s.summaryAt && (s.summary.forYou?.length || s.summary.needs)
    ? { ...s, summary: { ...s.summary, forYou: [], needs: '' } } : s;
}

/** The question box's questions from AskUserQuestion's input, tidied; null when there are none. */
function choiceOf(input: any, at: number): Choice | null {
  const qs = Array.isArray(input?.questions) ? input.questions : [];
  const questions = qs.filter((q: any) => q && typeof q.question === 'string' && Array.isArray(q.options)).map((q: any) => ({
    question: q.question, header: typeof q.header === 'string' ? q.header : '', multi: !!q.multiSelect,
    options: q.options.map((o: any) => ({ label: String(o?.label ?? ''), description: String(o?.description ?? '') })),
  }));
  return questions.length ? { questions, at } : null;
}

function startTurn(s: Session, at: number): Session {
  return { ...withState(s, 'work', at), turnActive: true, questions: [], waitsOn: null, promised: false, interrupted: false, choice: null };
}

function fromTranscript(s: Session, e: TranscriptEntry, names: string[]): Session {
  const at = e.at || s.lastEventAt;
  const seen = { ...s, lastEventAt: Math.max(s.lastEventAt, at) };
  switch (e.t) {
    case 'meta': return { ...seen, cwd: s.cwd || e.cwd, project: s.project || basename(e.cwd), branch: s.branch ?? (e.gitBranch && e.gitBranch !== 'HEAD' ? e.gitBranch : null) };
    // Claude Code's title: a later one replaces an earlier one, never a name you gave (8 Dec).
    case 'title': return !s.name || s.titled ? { ...s, name: e.title, titled: true } : s;
    case 'user':
      // Esc writes this line and fires no Stop hook.
      if (/^\[Request interrupted by user/.test(e.text)) return s.turnActive || s.choice ? { ...finishTurn(seen, s.lastText, at, names), interrupted: true } : seen;
      // A notice (a background agent finished) is not you answering: an open question box stays (7 Dec: plain lost its box).
      if (s.choice && !isPrompt(e.text)) return seen;
      return startTurn(isPrompt(e.text) ? answered(seen.firstPrompt ? seen : { ...seen, firstPrompt: e.text.slice(0, 1500) }, at) : seen, at);
    case 'assistant': {
      // Only a prompt or a hook starts a turn: the final assistant line is often read after Stop already ended it.
      let w = seen;
      let phase = w.phase;
      for (const tool of e.tools) {
        phase = maxPhase(phase, phaseFromTool(tool.name, tool.input, phase)); w = applyTool(w, tool, at);
        const k = kindOf(tool.name, tool.input);
        if (k) w = { ...w, recent: [...w.recent.filter(r => r.at > at - HOUR), { at, k }].slice(-400) };
      }
      if (e.text) w = { ...w, recentTexts: [...w.recentTexts, squeeze(e.text, KEEP)].slice(-3) };
      // Its question box, from the file too, so it survives an app restart; the live hook's box (and its picks) is kept.
      const ask = e.tools.find(t => t.name === 'AskUserQuestion');
      const c = ask ? choiceOf(ask.input, at) : null;
      if (c && !w.choice) w = { ...withState(w, 'ask', at, 'prompt'), turnActive: false, status: c.questions[0].question, choice: { ...c, toolId: ask!.id } };
      else if (c && w.choice && !w.choice.toolId && ask!.id) w = { ...w, choice: { ...w.choice, toolId: ask!.id } };
      return {
        ...w, phase, lastText: e.text || s.lastText, ...(e.model ? { model: e.model } : {}),
        ...(e.usageTokens != null ? ctxOf(s, e.usageTokens) : {}),
      };
    }
    case 'away': return { ...seen, status: e.text };
    // Its answer in the file closes the question box (the live PostToolUse usually already did).
    case 'toolResult': return s.choice?.toolId && e.toolUseId === s.choice.toolId ? startTurn(applyResult(seen, e), at) : applyResult(seen, e);
    case 'notify': {
      const hit = (x: { id: string; taskId?: string }) => (!!e.toolUseId && x.id === e.toolUseId) || (!!e.taskId && x.taskId === e.taskId);
      if (!ENDED.has(e.status.toLowerCase()) || !s.pending.some(hit) && !s.agents.some(a => hit(a) && a.endedAt == null)) return seen;
      const n = { ...seen, pending: seen.pending.filter(p => !hit(p)), agents: seen.agents.map(a => (hit(a) && a.endedAt == null ? { ...a, endedAt: at } : a)) };
      return !n.turnActive && n.state === 'wait' ? decide(n, at, names) : n;
    }
    case 'turnEnd': return s.turnActive ? finishTurn(seen, s.lastText, at, names) : seen;
    default: return seen;
  }
}

const maxPhase = (a: Phase | null, b: Phase | null): Phase | null => (b == null ? a : a == null ? b : (Math.max(a, b) as Phase));

/** Pure reducer: one source event → the session's new state. */
export function reduce(s: Session, e: SourceEvent, names: string[]): Session {
  if (e.kind === 'tick') {
    if (s.turnActive) return e.at - s.lastEventAt > STALL_MS && s.state !== 'stall' ? withState(s, 'stall', e.at) : s;
    // Worked out before the other sessions' names were known (at startup the transcripts load first): look again, so
    // "their deploy" becomes acme-repo-29 and an Idle that is really waiting says so (8 Dec). Keeps its time in state.
    if (s.lastText && (s.state === 'idle' || (s.state === 'wait' && !s.pending.length && !s.promised && !!s.waitsOn && !names.includes(s.waitsOn)))) {
      const d = decide(s, e.at, names);
      if (d.state !== s.state || d.waitsOn !== s.waitsOn) return d.state === s.state ? { ...d, since: s.since } : d;
    }
    if (s.state !== 'wait') return s;
    if (s.promised) return e.at - s.lastEventAt > STALL_MS ? withState(s, 'stall', e.at) : s;
    const kept = live(s.pending, e.at);
    return kept.length !== s.pending.length ? decide({ ...s, pending: kept }, e.at, names) : s;
  }
  if (e.kind === 'live') {
    const named = e.named ?? s.peerNamed;
    // When the record last changed; a reading older than our last event is stale.
    const statusAt = e.statusAt ?? e.at - 30_000;
    const changed = !(e.status === s.liveStatus && (e.name ?? s.peerName) === s.peerName && named === s.peerNamed);
    let n: Session = changed ? { ...s, liveStatus: e.status, peerName: e.name ?? s.peerName, peerNamed: named } : s;
    // Claude Code says 'shell' while background shells run, so 'idle' means stale jobs/monitors ended unseen.
    if (changed && e.status === 'idle') n = { ...n, pending: n.pending.filter(p => p.kind !== 'job' && p.kind !== 'monitor') };
    // Went idle after the last event we saw: the turn ended without a Stop (Esc, missed hook). Checked every poll.
    // Also when idle and silent for over a minute: a working session either sends events or reads busy (long commands stay busy).
    // 'shell' is not busy either: the turn is over and a background shell is still attached (owner 7 Dec).
    if ((e.status === 'idle' || e.status === 'shell') && n.turnActive && (statusAt > n.lastEventAt || e.at - n.lastEventAt > IDLE_QUIET_MS)) return finishTurn(n, n.lastText, e.at, names);
    if (!changed) return n;
    // Busy after a question means it was answered; a permission prompt stays busy while it waits, so it keeps the card.
    if (e.status === 'busy') return !n.turnActive && n.askKind !== 'prompt' && statusAt > n.lastEventAt ? startTurn(n, e.at) : n;
    if (n.turnActive) return n;
    return n.state === 'idle' || n.state === 'wait' ? decide(n, e.at, names) : n;
  }
  if (e.kind === 'plan') {
    return s.progress?.source === 'tasks' || !(e.total > 0) ? s : { ...s, progress: { done: e.done, total: e.total, label: e.name, source: 'plan', since: s.progress?.source === 'plan' ? s.progress.since : e.at, ...(e.items ? { items: e.items } : {}) } };
  }
  if (e.kind === 'tasks') return same(s.tasks, e.tasks) ? s : tasksProgress(s, e.tasks, e.at);
  if (e.kind === 'progressLine') return progressLine(s, e.done, e.total, e.label, e.at);
  if (e.kind === 'summary') return { ...s, summary: e.summary, summaryAt: e.at };
  if (e.kind === 'testProgress') return { ...s, pending: s.pending.map(p => (p.id === e.pendingId ? { ...p, progress: e.progress } : p)) };
  if (e.kind === 'testStatus') return { ...s, pending: s.pending.map(p => (p.id === e.pendingId ? { ...p, status: e.status } : p)) };
  if (e.kind === 'transcript') return fromTranscript(s, e.entry, names);
  if (e.kind === 'git') {
    const g = { ...s, branch: e.branch, diff: e.diff, pushed: e.pushed };
    const reclassify = !s.turnActive && !!s.lastText && (s.state === 'ready' || s.state === 'idle');
    return reclassify ? decide(g, s.since, names) : { ...g, checks: s.checks.length ? checksFor(g, s.questions.length) : s.checks };
  }
  // Claude Code runs some tools in the background on an idle session (e.g. RemoteTrigger checks, about two a second),
  // firing tool hooks with no turn. While the live record says idle, a tool hook alone is not a turn: a typed prompt
  // still starts one at once, and any other real turn turns the live record busy within a sync (5 s).
  // 'shell' too: the turn is over and only background shells are attached (owner 7 Dec: cards flipped Working/Finished).
  if (!s.turnActive && (s.liveStatus === 'idle' || s.liveStatus === 'shell') && TOOL_HOOKS.has(e.event)) return s;
  // While a box waits on the owner the live record reads busy, so the check above misses Claude Code's own RemoteTrigger polls
  // (every 2 minutes for a cloud run it started): they never answer the box (9 Dec: Client Corrections went back to Working).
  if (s.state === 'ask' && s.askKind === 'prompt' && TOOL_HOOKS.has(e.event) && BACKGROUND_TOOLS.has(String(e.payload?.tool_name))) return s;
  const p = e.payload ?? {};
  const s1 = { ...s, lastEventAt: Math.max(s.lastEventAt, e.at), cwd: s.cwd || p.cwd || '', project: s.project || (p.cwd ? basename(p.cwd) : '') };
  switch (e.event) {
    case 'UserPromptSubmit': return startTurn(answered(!s1.firstPrompt && typeof p.prompt === 'string' ? { ...s1, firstPrompt: p.prompt.slice(0, 1500) } : s1, e.at), e.at);
    case 'PreToolUse': {
      const w = s1.turnActive ? s1 : startTurn(s1, e.at);
      // Its question box is about to open: Waiting on you, with the questions on the card (owner 7 Dec).
      const c = p.tool_name === 'AskUserQuestion' ? choiceOf(p.tool_input, e.at) : null;
      const same = s1.choice && s1.choice.questions[0]?.question === c?.questions[0].question;
      if (c) return { ...withState(w, 'ask', e.at, 'prompt'), turnActive: false, status: c.questions[0].question, choice: same ? s1.choice : { ...c, ...(typeof p.tool_use_id === 'string' ? { toolId: p.tool_use_id } : {}) } };
      return { ...w, phase: maxPhase(w.phase, phaseFromTool(p.tool_name, p.tool_input, w.phase)) };
    }
    // The box was answered: back to work.
    case 'PostToolUse': return p.tool_name === 'AskUserQuestion' && s1.choice ? startTurn(s1, e.at) : s1;
    case 'SubagentStart': return { ...s1, helpers: s1.helpers + 1 };
    case 'SubagentStop': return { ...s1, helpers: Math.max(0, s1.helpers - 1) };
    case 'Notification':
      // Claude Code sends its own permission notice for the question box (owner 7 Dec: the box moved to Terminal). Any other
      // tool's PreToolUse closes the box first, so a notice while the box is still open is about the box: keep it.
      if (p.notification_type === 'permission_prompt' && s1.choice) return { ...withState(s1, 'ask', e.at, 'prompt'), turnActive: false };
      return NEEDS_YOU_NOTIFICATIONS.has(p.notification_type)
        ? { ...withState(s1, 'ask', e.at, 'prompt'), status: p.message || s1.status, turnActive: false, ...(p.notification_type === 'permission_prompt' ? { choice: null } : {}) }
        : s;
    case 'Stop': return finishTurn(s1, String(p.last_assistant_message ?? ''), e.at, names);
    case 'SessionStart':
      return s1.turnActive ? s1 : { ...withState(s1, 'idle', e.at), status: s1.status || 'Waiting for a first prompt' };
    case 'SessionEnd': return { ...s1, closedAt: e.at, turnActive: false };
    default: return s1;
  }
}
