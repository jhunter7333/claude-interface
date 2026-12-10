import type { QState, QueueView } from '../main/queues';
import type { SeenMark } from './since';
// Shared types between main and renderer.

export type TranscriptEntry =
  | { t: 'meta'; sessionId: string; cwd: string; gitBranch?: string; entrypoint?: string; at: number }
  | { t: 'title'; title: string; at: number }
  | { t: 'user'; text: string; at: number }
  | { t: 'assistant'; text: string; tools: { id?: string; name: string; input: unknown }[]; usageTokens: number | null; at: number; model?: string; /** Cost weight of the reply, in input-token terms. */ cost?: number }
  | { t: 'toolResult'; toolUseId?: string; text: string; isError: boolean; at: number; bgPath?: string; bgId?: string }
  | { t: 'notify'; toolUseId?: string; taskId?: string; status: string; at: number }
  | { t: 'away'; text: string; at: number }
  | { t: 'turnEnd'; at: number };

export type SourceEvent =
  | { kind: 'hook'; event: string; sessionId: string; at: number; payload: any }
  | { kind: 'transcript'; sessionId: string; entry: TranscriptEntry }
  | { kind: 'git'; sessionId: string; at: number; branch: string | null; diff: { added: number; removed: number; files: number } | null; pushed: boolean | null }
  | { kind: 'tick'; at: number }
  | { kind: 'live'; sessionId: string; status: LiveStatus; name: string | null; named?: boolean; statusAt?: number; at: number }
  | { kind: 'plan'; sessionId: string; done: number; total: number; name: string; at: number; items?: PlanItem[] }
  | { kind: 'summary'; sessionId: string; summary: Summary; at: number }
  | { kind: 'tasks'; sessionId: string; tasks: TaskItem[]; at: number }
  | { kind: 'progressLine'; sessionId: string; done: number; total: number; label: string; at: number }
  | { kind: 'testProgress'; sessionId: string; pendingId: string; progress: TestProgress; at: number }
  | { kind: 'testStatus'; sessionId: string; pendingId: string; status: TestStatus; at: number };

export type LiveStatus = 'busy' | 'idle' | 'shell';
/** Testing mode (owner 7 Dec): a background job that is a test run, and how far through it is. */
export interface TestProgress { done?: number; total?: number; passed?: number; failed?: number; last?: string }
/** What a running test is doing and what is left, in plain words (owner 9 Dec), read from its log by the summary model. */
export interface TestStatus { now: string; left: string; at: number;
  /** The main thing being counted, e.g. 3 of 6 signups. */ count?: { done: number; total: number; unit: string };
  /** The run's stages in order, each ticked when done. */ stages?: { t: string; done: boolean }[] }
export interface Pending { id: string; taskId?: string; kind: 'wake' | 'job' | 'monitor' | 'helper' | 'cron'; label: string; since: number; until?: number; outputPath?: string; test?: 'live' | 'ci'; progress?: TestProgress; /** The file a test writes its own output to. */ logPath?: string; status?: TestStatus }
export interface Helper { id: string; taskId?: string; name: string; type: string; since: number; endedAt: number | null; background: boolean }
export interface TaskItem { text: string; status: 'pending' | 'in_progress' | 'completed'; /** Claude Code's spinner text (activeForm) */ doing?: string }
export interface Step { t: string; done: boolean }
/** Claude Code's question box (AskUserQuestion), shown on the card so it can be answered there (owner 7 Dec). */
export interface ChoiceQuestion { question: string; header: string; multi: boolean; options: { label: string; description: string }[] }
export interface Choice { questions: ChoiceQuestion[]; at: number; /** Its tool call, so its answer in the conversation file closes it. */ toolId?: string }
/** One answer per question: the options picked (0-based), or the owner's own words for a single-choice question. */
export interface ChoiceAnswer { picks: number[]; text?: string }
export interface Finished { did: string[]; left: string[]; later: { t: string; where: string }[] }
export interface Summary {
  about: string; headline: string; done: string[]; next: string; needs: string; at: number; source: 'haiku' | 'guess';
  // 7 Dec cards: optional so summaries cached before them still load
  now?: string; findings?: string[]; forYou?: string[]; due?: string; steps?: Step[]; finished?: Finished | null;
  /** 8 Dec: a short name for the current work, 2 to 4 words. */ short?: string;
}
export type ActivityKind = 'r' | 'e' | 't' | 'p';
export interface PlanItem { n: string; t: string; done: boolean }
export interface Progress { done: number; total: number; label: string; source: 'tasks' | 'plan' | 'line'; since: number; items?: PlanItem[] }

export interface Question { text: string; choices: string[] }
export type Phase = 0 | 1 | 2 | 3 | 4; // Plan Build Test Push Verify

export type SessionState = 'ask' | 'stall' | 'work' | 'wait' | 'ready' | 'idle';
export interface ReadyCheck { label: string; ok: boolean; value: string }
export interface Session {
  id: string; name: string; kind: string; project: string; cwd: string;
  group: string | null; lead: boolean; owned: boolean; tmuxName: string | null;
  // askKind prompt = a permission/choice dialog in the terminal
  state: SessionState; askKind: 'question' | 'prompt' | 'yourTurn' | null; since: number;
  status: string; phase: Phase | null; questions: Question[]; waitsOn: string | null;
  /** The question box open in its terminal, if any. */
  choice?: Choice | null;
  branch: string | null; diff: { added: number; removed: number; files: number } | null; pushed: boolean | null;
  ctxPct: number | null; /** Its share of the week an hour, in percent (owner 10 Dec). */ weekPerHour?: number | null; helpers: number; turnActive: boolean; lastEventAt: number;
  checks: ReadyCheck[]; closedAt: number | null;
  ended: boolean; // no live claude process (outside) and not in the app's tmux
  lastText: string; // last assistant message, for re-classifying after git changes
  pending: Pending[]; agents: Helper[]; tasks: TaskItem[]; progress: Progress | null;
  activity: string; lastTest: { passed: number; failed: number } | null;
  promised: boolean; // said "next I'll…" with nothing pending
  /** Its last turn was stopped by Esc, not ended by itself (owner 10 Dec: sleep mode carries it on). */ interrupted?: boolean;
  /** The name came from Claude Code's own title, not from you (8 Dec). */ titled?: boolean; /** The model of its latest reply, e.g. claude-opus-5-5 (owner 8 Dec). */ model?: string;
  peerName: string | null; peerNamed: boolean; // peerNamed: the owner gave this session its name
  liveStatus: LiveStatus | null; messaged: Record<string, number>; // SendMessage counts by recipient name
  role: 'solo' | 'lead' | 'worker';
  /** What changed since the owner last looked at this card (8 Dec), with when they looked. */ looked?: { text: string; at: number } | null;
  summary: Summary | null; summaryAt?: number; /** context window in tokens, when known */ ctxWindow?: number; firstPrompt: string; recentTexts: string[]; // last 3 assistant messages, capped
  recent: { at: number; k: ActivityKind }[]; // tool calls in the last hour, for the activity strip
}
export interface LockEntry { sessionId: string | null; label: string; since: number }
export interface LockState { holder: LockEntry | null; waiting: LockEntry[]; pushes: LockEntry[] }
/** Decisions inbox (owner 10 Dec): one JSON file per question under ~/.claude/decisions/{open,answered}/. */
export interface Decision {
  id: string; askedAt: number; topic: string; question: string; recommend: string; options: string[];
  why?: string; cost?: string; /** How to undo a went-ahead item, or what was left undone for a skipped one. */ undo?: string; lasting: boolean;
  /** `logged` = a blocking question already answered in the question box. */ action: 'went-ahead' | 'skipped' | 'logged';
  askers: { sessionId: string | null; cwd: string; branch: string | null; at: number }[];
  answer?: { text: string; at: number; via: 'app' | 'phone' | 'session' | 'question-box'; rule: boolean; ruleAdded: boolean; undo: boolean; /** session ids */ delivered: string[] };
}
export interface DecisionCounts { open: number; wentAhead: number; skipped: number; /** Open over 24 h. */ stale: number; oldestAt: number | null }
export type DecisionView = Pick<Decision, 'id' | 'topic' | 'question' | 'recommend' | 'options' | 'action' | 'lasting' | 'why' | 'cost' | 'undo'> & { askedBy: string[]; /** Each asker's session now: working, idle at its prompt, or closed (10 Dec). */ askers?: { name: string; state: AskerState }[]; askedAt: number; /** The asking repo's folder name (no path). */ repo?: string };
export type AskerState = 'working' | 'idle' | 'closed';
export interface DecisionsSnapshot { counts: DecisionCounts; items: DecisionView[]; answeredToday: { count: number; rules: number } }
export interface DecisionAnswer { text: string; rule: boolean; undo: boolean }
/** Where an answer lands: written, or lost to someone who answered first (or a bad one). */
export interface BoardSnapshot { sessions: Session[]; /** open questions for the owner (10 Dec) */ decisions?: DecisionsSnapshot; limits: { fiveHour: number | null; sevenDay: number | null }; at: number; lock?: LockState; /** shared queues that are busy or paused (10 Dec) */ queues?: QueueView[]; /** weekly usage forecast, when known (8 Dec) */ forecast?: Forecast }

export type SessionKind = 'Planning' | 'Build from a plan' | 'Fix tests' | 'Overseer + workers' | 'Plain' | 'Review' | 'Investigate' | 'Pick up a handoff' | 'Decisions';
export type ModelChoice = 'fable' | 'opus' | 'sonnet';
export interface NewSessionRequest {
  prompt: string; cwd: string; kind: SessionKind; name: string; planPath?: string; handoffPath?: string; workers?: number; group?: string;
  /** Explain the plan and wait for "go" first. */ explainFirst?: boolean; model?: ModelChoice; /** Start in a new git worktree on its own branch. */ worktree?: boolean;
}
export interface Setup {
  name: string;
  sessions: { name: string; cwd: string; kind: SessionKind; prompt: string; lead?: boolean; model?: ModelChoice; worktree?: { branch: string; base: string; path: string; afterCreate: string[]; repo?: string } }[];
}
export interface SessionMeta { /** The plan it works through, remembered across restarts (8 Dec). */ plan?: string; firstPrompt?: string; name?: string; kind?: string; group?: string | null; lead?: boolean; tmuxName?: string; expanded?: boolean; termHeight?: number; closedAt?: number | null }
export interface ConvoLine { who: 'you' | 'claude' | 'tool'; text: string; at: number }
export interface AppData { /** A lock folder other tools also take for heavy runs (default ~/.dash/heavy.lock). */ heavyLock?: string;
  projectNames?: Record<string, string>; // folder name → product name shown on cards and to Haiku
  summaries?: Record<string, { hash: string; summary: Summary }>; sessions: Record<string, SessionMeta>; setups: Setup[]; ui?: Record<string, { expanded?: boolean; termHeight?: number }>; notes?: Record<string, boolean>; hookToken?: string; /** for `dq` (shared queues, 10 Dec); separate from the hook token */ queueToken?: string; queues?: QState; kindTemplates?: Record<string, string>; window?: { x: number; y: number; width: number; height: number }; zoom?: number;
  /** Darrow's model (owner 7 Dec: Claude through the subscription until DeepSeek has credit). */ darrow?: { model?: 'claude' | 'deepseek' };
  /** Set while the owner is away (8 Dec). */ away?: AwayState | null;
  /** Weekly usage % samples, last 24 h, for the forecast (8 Dec). */ usage?: { at: number; pct: number }[];
  /** Each card when the owner last opened or closed it (8 Dec). */ seen?: Record<string, SeenMark>;
  /** Where the Decisions session starts (owner 10 Dec); default ~/Code/Milkcrate. */ decisionsCwd?: string;
  /** Mac and phone alerts (owner 10 Dec). Default: needs. */ alerts?: AlertLevel;
  /** Morning digest (owner 10 Dec): "HH:MM" local or "off"; default 08:00. */ digestAt?: string; /** Local day (YYYY-MM-DD) of the last digest, so it never goes twice a day. */ lastDigestDate?: string; lastDigestAt?: number;
  /** Paired phones and the push keys (owner 10 Dec). Never logged or shown. */ /** To do items (owner 10 Dec). */ todos?: Todo[]; /** Free notes under the to-do list (owner 10 Dec). */ todoNotes?: string;
  phone?: { vapid?: { publicKey: string; privateKey: string }; devices: { id: string; name: string; hash: string; at: number; sub?: { endpoint: string; keys: { p256dh: string; auth: string } } | null }[]; host?: string } }
/** To do (owner 10 Dec): today's 3, an inbox, and what got done. Text may hold "- " dot points on new lines. */
export type TodoList = 'today' | 'inbox' | 'done';
export interface Todo { id: string; text: string; list: TodoList; at: number; doneAt?: number; /** Sent to a new Claude session */ sentAt?: number; sentTo?: string }
export type TodoOp =
  | { op: 'add'; text: string; list?: 'today' | 'inbox' } | { op: 'edit'; id: string; text: string }
  | { op: 'move'; id: string; list: TodoList; index?: number } | { op: 'tick'; id: string; done: boolean }
  | { op: 'remove'; id: string } | { op: 'sent'; id: string; name: string }
  /** Undo a tick (ticking deletes, owner 10 Dec): puts the item back where it was. */ | { op: 'restore'; todo: Todo; index: number };
/** Off, needs you only, or everything (finished too). */
export type AlertLevel = 'off' | 'needs' | 'all';

export type Action =
  | { type: 'answer'; id: string; text: string; /** Carries file paths: sent as a paste so they attach (owner 9 Dec). */ paste?: boolean } | { type: 'continue'; id: string; text: string }
  | { type: 'interrupt'; id: string }
  | { type: 'choose'; id: string; answers: ChoiceAnswer[] }
  | { type: 'close'; id: string; force: boolean; /** end a working session the app runs, without typing into it */ stop?: boolean } | { type: 'closeAllReady'; ids: string[] }
  | { type: 'reopen'; id: string } | { type: 'moveIn'; id: string } | { type: 'openInGhostty'; id: string } | { type: 'new'; req: NewSessionRequest } | { type: 'support' } | { type: 'decisions' } | { type: 'queueMove'; id: string } | { type: 'queueCancel'; id: string } | { type: 'queuePause'; queue: string; on: boolean }
  | { type: 'startSetup'; name: string } | { type: 'saveSetup'; name: string }
  | { type: 'ui'; id: string; expanded?: boolean; termHeight?: number };
export type ActionResult = { ok: true; /** Closing an overseer: every session it closed, and workers left open (8 Dec). */ closed?: string[]; left?: string[] } | { ok: false; reason: string; failed?: string[] };
/** Weekly usage forecast (owner 8 Dec, option A): when it runs out at the recent rate, and when it resets. */
export interface Forecast { runsOutAt: number | null; resetsAt: number; lasts: boolean; /** How fast the week is going: percent an hour. */ perHour?: number }
/** Away mode (owner 8 Dec; spec docs/superpowers/specs/2026-12-08-away-mode-design.md). */
export type AwayRule = 'wake' | 'promise' | 'reset' | 'continue' | 'interrupted';
export interface AwaySent { at: number; id: string; name: string; words: string; rule: AwayRule }
export interface StartMark { state: SessionState; done: string[]; progress: { done: number; total: number } | null; findings: number }
export interface AwayState {
  kind: 'out' | 'sleep'; since: number; sent: AwaySent[]; start: Record<string, StartMark>; week: number | null;
  /** id → names of sessions it was already woken for */ woke: Record<string, string[]>;
}
export interface AwayReport {
  kind: 'out' | 'sleep'; since: number; until: number;
  done: { id: string; name: string; items: string[]; gained: number; finished: boolean }[];
  needs: { id: string; name: string; what: string }[];
  left: { id: string; name: string; done: number; total: number }[];
  sent: AwaySent[]; week: { from: number | null; to: number | null };
}
export interface InstallChange { file: string; before: string; after: string }

export interface DashApi {
  onSnapshot(cb: (s: BoardSnapshot) => void): () => void;
  /** How far the board is shrunk to fit the window (1 = full size), and whether the window is smaller than the big screen. */
  onFit?(cb: (l: { fit: number; small: boolean }) => void): () => void;
  act(a: Action): Promise<ActionResult>;
  /** A notification was clicked: open that session (owner 10 Dec). */ onOpen?(cb: (id: string) => void): () => void;
  alerts?: { get(): Promise<AlertLevel>; set(l: AlertLevel): Promise<void>; /** Sends a test alert to the Mac and every phone. */ test?(): Promise<void> };
  /** Pairing phones for alerts and the widget (owner 10 Dec). */
  /** To do (owner 10 Dec). onSend: quick capture asked for a new session with this text. */
  todo?: { list(): Promise<Todo[]>; op(o: TodoOp): Promise<Todo[]>; onChange(cb: (l: Todo[]) => void): () => void; onSend(cb: (t: { text: string; id?: string }) => void): () => void; send(text: string, id?: string): void; closeCapture(): void; onCaptureShow(cb: () => void): () => void;
    notes(): Promise<string>; setNotes(t: string): Promise<void>; onNotes(cb: (t: string) => void): () => void };
  /** Decisions inbox (owner 10 Dec). */ decisions?: { answer(id: string, a: DecisionAnswer): Promise<{ ok: true } | { ok: false; reason: 'gone' | 'bad' }> };
  phone?: { code(): Promise<string>; list(): Promise<{ id: string; name: string; at: number; push: boolean }[]>; remove(id: string): Promise<void> };
  ui(): Promise<{ expanded: string[]; heights: Record<string, number>; setups: string[]; recentDirs: string[] }>;
  term: {
    attach(id: string, cols: number, rows: number, fresh?: boolean): Promise<void>;
    input(id: string, data: string): void;
    resize(id: string, cols: number, rows: number): void;
    detach(id: string): void;
    onData(id: string, cb: (d: string) => void): () => void;
  };
  install: { plan(): Promise<InstallChange[]>; apply(): Promise<void> };
  pathForFile(f: File): string;
  /** Saves a pasted image to a temporary file and gives its path (owner 9 Dec: paste a screenshot into the chat). */
  saveDrop?(data: ArrayBuffer, type: string): Promise<string>;
  pickFolder(): Promise<string | null>;
  pickFile(): Promise<string | null>;
  conversation(id: string): Promise<ConvoLine[]>;
  countTasks(path: string): Promise<{ done: number; total: number } | null>;
  shells: { list(): Promise<string[]>; add(): Promise<string>; close(name: string): Promise<void> };
  /** Switch account: Claude Code's own sign-in in a terminal (owner 8 Dec). */
  account: { status(): Promise<Account | null>; login(): Promise<void>; poll(): Promise<{ running: boolean; account?: Account | null }>; cancel(): Promise<void> };
  /** Away mode (owner 8 Dec). */
  away: { state(): Promise<AwayState | null>; start(kind: 'out' | 'sleep'): Promise<AwayState>; back(): Promise<AwayReport>; onState(cb: (s: AwayState | null) => void): () => void };
  darrow: {
    get(): Promise<{ model: 'claude' | 'deepseek'; muted: boolean; hasDeepseek: boolean }>;
    setModel(m: 'claude' | 'deepseek'): Promise<void>;
    setMuted(on: boolean): Promise<void>;
    ask(q: string, speak: boolean): Promise<DarrowReply>;
    explain(id: string, kind: 'simple' | 'wrong'): Promise<DarrowReply>;
    /** His words: when his voice really starts (ms = how long it lasts), or at once with ms 0 when nothing is spoken. */
    onSay(cb: (s: { text: string; ms: number }) => void): () => void;
    /** His voice has finished. */
    onHush(cb: () => void): () => void;
  };
}
/** The Claude account in use: only these three fields leave `claude auth status` (8 Dec). */
export interface Account { email: string; org: string; plan: string }
export interface DarrowReply { say: string; error?: string; draft?: { id: string; name: string; text: string } }
