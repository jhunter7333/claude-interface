import { fitFactor, isSmall, nextZoom } from './fit';
import { usedNames } from './tmuxNames';
import { appendFile, chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, Notification, powerMonitor, powerSaveBlocker, screen } from 'electron';
import { AlertWatcher, type Alert } from './alerts';
import webpush from 'web-push';
import { Phones } from './phone/devices';
import { startPhoneServer } from './phone/server';
import { phoneStatus } from './phone/status';
import { pushAll } from './phone/push';
import type { AlertLevel, DecisionAnswer, TodoOp } from '../shared/types';
import { answerDecision, namesMap, readAnswered, readDecisions } from './decisions';
import { Nudger } from './nudge';
import { recentDirs } from './recentDirs';
import { mkdirSync, watch as fsWatch } from 'node:fs';
import { applyTodo } from '../shared/todos';
import { AwayEngine } from './awayEngine';
import { readFileSync } from 'node:fs';
import { ghosttyUsesBackquote } from '../shared/ghostty';
import { fixPath, devRendererUrl } from './env';
import { devPlan } from './devMode';
import { buildDigest, digestDue, dayOf } from './digest';

fixPath();
import { homedir, tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Action, ActionResult, BoardSnapshot, Session } from '../shared/types';
import { saveDrop } from './drops';
import { Summarizer } from './summarize';
import { Tmux } from './tmux';
import { Store } from './store';
import { Registry } from './registry';
import { readLock, whoIs } from './lock';
import { promptWords } from './screens';
import { QueueKeeper, queueRoutes } from './queueKeeper';
import { startHookServer } from './hooks/server';
import { planInstall, applyInstall } from './hooks/install';
import { spawn as ptySpawn } from 'node-pty';
import { PtyHub } from './pty';
import { restoreTerminals } from './restore';
import { Actions } from './actions';
import { setupDarrow } from './darrow';
import { setupAccount } from './account';
import { countTasks, saveSetup, startNew, startSetup, supportRequest, type SetupDeps } from './setups';

// The dev copy (DASH_DEV=1) is fully separate from the live app: see devMode.ts. The data folder must change before anything reads it.
const plan = devPlan(process.env);
if (plan.dev) app.setPath('userData', plan.userData(app.getPath('userData')));
// One copy per data folder: a second launch just brings the first window forward. (app.quit() exits 0, so launchd's
// KeepAlive { SuccessfulExit = false } relaunches only after a crash, never after a normal Quit.)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.exit(0);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

const HOME = homedir();
const tmux = new Tmux(plan.tmuxServer);
const store = new Store(join(app.getPath('userData')));
/** One lean Haiku call (spec §15): no user settings (so no hooks), no MCP, no tools, not saved as a session. */
const runHaiku = (prompt: string) => new Promise<string>((ok, fail) => {
  const p = spawn('claude', ['-p', '--model', 'haiku', '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--no-session-persistence', '--output-format', 'json'], { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'ignore'] });
  let out = '';
  const timer = setTimeout(() => { p.kill(); fail(new Error('summary timed out')); }, 30_000);
  p.stdout.on('data', d => { out += d; });
  p.on('error', e => { clearTimeout(timer); fail(e); });
  p.on('close', code => { clearTimeout(timer); code === 0 ? ok(out) : fail(new Error(`claude exited ${code}`)); });
  p.stdin.end(prompt);
});
const summarizerRef: { current: Summarizer | null } = { current: null };
let darrow: { stop(): void } | null = null;
const registry = new Registry({ tmux, store, projectsDir: join(HOME, '.claude/projects'), statusDir: join(HOME, '.claude/dash/status'), liveDir: join(HOME, '.claude/sessions'), tasksDir: join(HOME, '.claude/tasks'), askTest: prompt => runHaiku(prompt) });
const pty = new PtyHub(ptySpawn, plan.tmuxServer);
let hookPort = 0;
let actions: Actions;
let away: AwayEngine | null = null;
let win: BrowserWindow | null = null;

/** Replaced by the action handler (Task 12). */
export let handleAction: (a: Action) => Promise<ActionResult> = async () => ({ ok: false, reason: 'not ready' });
export const setActionHandler = (h: typeof handleAction) => { handleAction = h; };

async function saveUi(a: Extract<Action, { type: 'ui' }>): Promise<ActionResult> {
  store.update(d => {
    const m = ((d.ui ??= {})[a.id] ??= {});
    if (a.expanded !== undefined) m.expanded = a.expanded;
    if (a.termHeight !== undefined) m.termHeight = a.termHeight;
  });
  // Opening or closing a card is looking at it: its "since you looked" strip starts again (8 Dec).
  if (a.expanded !== undefined) registry.markSeen(a.id);
  return { ok: true };
}

function createWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const saved = store.get().window;
  const onScreen = saved && screen.getAllDisplays().some(d => saved.x < d.workArea.x + d.workArea.width && saved.x + saved.width > d.workArea.x && saved.y < d.workArea.y + d.workArea.height && saved.y + saved.height > d.workArea.y);
  const w = new BrowserWindow({
    ...(onScreen ? saved : workArea), title: plan.windowTitle, backgroundColor: '#0b0b0b', titleBarStyle: 'hiddenInset', show: false,
    webPreferences: { preload: join(__dirname, '../preload/index.mjs'), contextIsolation: true, sandbox: false },
  });
  w.once('ready-to-show', () => w.show());
  w.on('page-title-updated', e => e.preventDefault()); // keep "(dev)" in the title
  // The board fits the window (owner 7 Dec): a window smaller than 1600 × 1000 zooms the whole page out. The owner's
  // own ⌘+ ⌘− ⌘0 sits on top of that and is remembered between launches as a zoom level.
  let fit = 1;
  const fitNow = () => { const [cw, ch] = w.getContentSize(); return fitFactor(cw, ch); };
  const layout = () => { const [cw, ch] = w.getContentSize(); return { fit: fitFactor(cw, ch), small: isSmall(cw, ch) }; };
  ipcMain.removeHandler('ui:fit'); ipcMain.handle('ui:fit', () => layout());
  let wasSmall: boolean | null = null;
  w.webContents.on('did-finish-load', () => { fit = fitNow(); w.webContents.setZoomFactor(fit * 1.2 ** (store.get().zoom ?? 0)); w.webContents.send('ui:fit', layout()); });
  w.on('resize', () => {
    const l = layout();
    if (l.fit !== fit) { w.webContents.setZoomFactor(nextZoom(w.webContents.getZoomFactor(), fit, l.fit)); fit = l.fit; }
    if (l.fit !== fit || l.small !== wasSmall) { wasSmall = l.small; w.webContents.send('ui:fit', l); }
  });
  // The board never navigates or opens windows (a dropped HTML file would otherwise run with the bridge).
  w.webContents.on('will-navigate', e => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.on('close', () => store.update(d => { d.window = w.getBounds(); d.zoom = Math.log(w.webContents.getZoomFactor() / fit) / Math.log(1.2); }));
  const dev = devRendererUrl(app.isPackaged, process.env);
  if (dev) w.loadURL(dev);
  else w.loadFile(join(__dirname, '../renderer/index.html'));
  return w;
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  // Darrow's orb as the dock icon (owner 7 Dec). The built app takes it from build/icon.icns; the dev run sets it here.
  if (!app.isPackaged && process.platform === 'darwin') app.dock?.setIcon(join(app.getAppPath(), 'build', 'icon.png'));
  if (!store.get().hookToken) store.update(d => { d.hookToken = randomBytes(18).toString('base64url'); });
  const hookToken = store.get().hookToken!;
  // Opt-in trace for state bugs: DASH_HOOK_LOG=<file> appends one line per hook event (event, session, tool; no payload text).
  const hookLog = process.env.DASH_HOOK_LOG;
  // Shared queues (owner 10 Dec): sessions take turns through `dq`; the keeper answers on this same port under /q/.
  if (!store.get().queueToken) store.update(d => { d.queueToken = randomBytes(18).toString('base64url'); });
  const HEAVY_LOCK = process.env.DASH_LOCK_DIR ?? store.get().heavyLock ?? plan.heavyLock(HOME);
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === 'EPERM'; } };
  const keeper = new QueueKeeper({
    now: () => Date.now(), alive, who: pid => whoIs(pid, join(HOME, '.claude/sessions')),
    // A heavy.lock that dq did not take (tlock.sh, heavy-lock.sh) counts as `tests` being held.
    external: async () => { const o = await readFile(join(HEAVY_LOCK, 'owner'), 'utf8').catch(() => null); return o != null && !o.startsWith('dq ') ? ['tests'] : []; },
    sessions: () => registry.snapshot().sessions.map(s => ({ id: s.id, lead: !!s.lead, group: s.group ?? null })),
    newId: () => randomBytes(4).toString('hex'), initial: store.get().queues,
    onChange: st => { store.update(d => { d.queues = st; }); publishQueues(); },
  });
  const publishQueues = () => {
    const v = keeper.views();
    registry.setQueues(v);
    if (!plan.writeQueueFiles) return; // the dev copy never touches the files `dq` reads
    // A read-only copy any session can read (no token in it).
    void writeFile(join(HOME, '.claude/dash-queues.json'), JSON.stringify({ at: new Date().toISOString(), queues: v }, null, 1)).catch(() => {});
  };
  setInterval(() => { void keeper.tick().then(publishQueues); }, 2000);
  const srv = await startHookServer(e => {
    if (hookLog && e.kind === 'hook') appendFile(hookLog, `${new Date(e.at).toISOString()} ${e.event} ${e.sessionId} ${String((e.payload as any)?.tool_name ?? (e.payload as any)?.notification_type ?? '')} cwd=${String((e.payload as any)?.cwd ?? '')} pid=${String((e.payload as any)?.dash_pid ?? '')}\n`).catch(() => {});
    registry.ingest(e);
  }, plan.hookPort, hookToken, queueRoutes(keeper, store.get().queueToken!));
  hookPort = srv.port;
  // Where `dq` finds the keeper: owner-only file (the token lets a caller join or leave queues, nothing else).
  if (plan.writeQueueFiles) void writeFile(join(HOME, '.claude/dash-queue-access.json'), JSON.stringify({ port: srv.port, token: store.get().queueToken, heavyLock: HEAVY_LOCK }), { mode: 0o600 }).then(() => chmod(join(HOME, '.claude/dash-queue-access.json'), 0o600)).catch(() => {});
  // With the trace on, also write the board's sessions every 10 s (ids, names, states; no message text) for state bugs.
  // Each state change also appends one line, so a wrong card can be traced afterwards.
  const lastRow = new Map<string, string>();
  if (hookLog) setInterval(() => {
    const at = new Date().toISOString();
    const rows = registry.snapshot().sessions.map(s => ({ id: s.id, name: s.name, tmux: s.tmuxName, owned: s.owned, state: s.state, ask: s.askKind, turn: s.turnActive, live: s.liveStatus, ended: s.ended, closedAt: s.closedAt, choice: !!s.choice, waitsOn: s.waitsOn,
      progress: s.progress ? `${s.progress.source} ${s.progress.done}/${s.progress.total}` : null, tasks: s.tasks.length, steps: s.summary?.steps?.length ?? 0, agents: s.agents.filter(a => a.endedAt == null).length, pending: s.pending.map(p => p.kind).join(',') }));
    void writeFile(`${hookLog}.state.json`, JSON.stringify({ at, rows }, null, 1)).catch(() => {});
    for (const r of rows) {
      if (r.closedAt || r.ended) continue;
      const k = `${r.state}/${r.ask}/${r.turn}/${r.live}/${r.waitsOn}`;
      if (lastRow.get(r.id) !== k) { lastRow.set(r.id, k); void appendFile(`${hookLog}.changes`, `${at} ${r.id.slice(0, 8)} ${r.name.slice(0, 30)} ${k}\n`).catch(() => {}); }
    }
  }, 5_000);
  registry.on('snapshot', s => win?.webContents.send('board', s));
  darrow = setupDarrow({ ipc: ipcMain, store, home: HOME, tmp: tmpdir(), claude: runHaiku, snapshot: () => registry.snapshot(),
    onSnapshot: cb => registry.on('snapshot', cb), conversation: async id => registry.conversation(id), send: (c, v) => win?.webContents.send(c, v),
    quiet: () => !!store.get().away, dev: plan.dev });
  // Test lock and queue (owner 7 Dec): every 5 s, one ps and the lock folder.
  const LOCK_DIR = HEAVY_LOCK;
  setInterval(() => void readLock(LOCK_DIR, join(HOME, '.claude/sessions')).then(l => registry.setLock(l)).catch(() => {}), 5000);
  const summarizer = summarizerRef.current = new Summarizer(runHaiku, store, (id, summary) => registry.ingest({ kind: 'summary', sessionId: id, summary, at: Date.now() }));
  registry.on('turnEnd', (s: Session) => void summarizer.request(s));
  // A long turn refreshes too (owner 7 Dec: steps showed up an hour late, because messages typed mid-turn keep one turn
  // going). Every 4 min, sessions mid-turn with something new since the last look; unchanged prompts hit the cache.
  const lastLook = new Map<string, number>();
  setInterval(() => {
    for (const s of registry.snapshot().sessions) {
      if (!s.turnActive || s.closedAt || s.ended || s.lastEventAt <= (lastLook.get(s.id) ?? 0)) continue;
      lastLook.set(s.id, s.lastEventAt);
      void summarizer.request(s);
    }
  }, 4 * 60_000);
  ipcMain.handle('conversation', (_e, id: string) => registry.conversation(id));
  ipcMain.on('board:ready', () => win?.webContents.send('board', registry.snapshot()));
  ipcMain.handle('act', (_e, a: Action) => (a.type === 'ui' ? saveUi(a) : handleAction(a)));
  ipcMain.handle('ui', () => {
    const d = store.get();
    const ui = d.ui ?? {};
    const expanded = Object.entries(ui).filter(([, m]) => m.expanded).map(([k]) => k);
    const heights = Object.fromEntries(Object.entries(ui).filter(([, m]) => m.termHeight).map(([k, m]) => [k, m.termHeight!]));
    return { expanded, heights, setups: d.setups.map(s => s.name), recentDirs: recentDirs(registry.snapshot().sessions.map(s => s.cwd)) };
  });
  // Terminals are keyed by tmux name (stable across the pending → real id swap); outside sessions have none.
  // Plain shell tabs (spec 7.5): tmux sessions named shell-N running the login shell, not Claude.
  const shells = new Set<string>();
  const listShells = async () => { const n = (await tmux.list()).map(t => t.name).filter(x => /^shell-\d+$/.test(x)); shells.clear(); n.forEach(x => shells.add(x)); return n.sort((a, b) => +a.slice(6) - +b.slice(6)); };
  ipcMain.handle('shell:list', () => listShells());
  ipcMain.handle('shell:new', async () => {
    const have = await listShells();
    let i = 1; while (have.includes(`shell-${i}`)) i++;
    await tmux.newSession(`shell-${i}`, HOME, [process.env.SHELL || '/bin/zsh', '-l']);
    shells.add(`shell-${i}`);
    return `shell-${i}`;
  });
  ipcMain.handle('shell:close', async (_e, name: string) => { if (!shells.has(name)) return; pty.detach(name); shells.delete(name); await tmux.kill(name).catch(() => {}); });
  const loginTerms = new Set<string>();
  setupAccount({ ipc: ipcMain, tmux, allow: loginTerms });
  ipcMain.handle('term:attach', (_e, key: string, cols: number, rows: number, fresh?: boolean) => {
    if (shells.has(key) || loginTerms.has(key) || registry.snapshot().sessions.some(s => s.owned && s.tmuxName === key)) pty.attach(key, key, cols, rows, !!fresh);
  });
  ipcMain.on('term:input', (_e, id: string, d: string) => pty.input(id, d));
  ipcMain.on('term:resize', (_e, id: string, c: number, r: number) => pty.resize(id, c, r));
  ipcMain.on('term:detach', (_e, id: string) => pty.detach(id));
  pty.on('data', (id, d) => win?.webContents.send(`term:data:${id}`, d));
  // The dev copy never installs or edits Claude Code hooks or settings.
  ipcMain.handle('install:plan', () => (plan.installHooks ? planInstall(hookPort, hookToken) : null));
  ipcMain.handle('install:apply', async () => (plan.installHooks ? applyInstall(await planInstall(hookPort, hookToken)) : null));
  // Show each session's last saved summary right away (before start's turn-end requests queue fresh ones).
  await registry.start();
  for (const s of registry.snapshot().sessions) { const c = !s.summary && summarizerRef.current?.cached(s.id); if (c) registry.ingest({ kind: 'summary', sessionId: s.id, summary: c, at: Date.now() }); }
  restoreTerminals(registry, store, pty);
  actions = new Actions({ tmux, registry, store });
  actions.extra.queueMove = async ({ id }) => (await keeper.move(id, 'owner') ? { ok: true } : { ok: false, reason: 'Already first in line, or holding' });
  actions.extra.queueCancel = async ({ id }) => { keeper.done(id); return { ok: true }; };
  actions.extra.queuePause = async ({ queue, on }) => { keeper.pause(queue, !!on); return { ok: true }; };
  registry.on('snapshot', () => void actions?.moves());
  // Away mode (owner 8 Dec): the Mac stays awake (the screen may sleep) until I'm back; rules run at most every 5 s.
  let blocker: number | null = null;
  const keepAwake = {
    start: () => { if (blocker == null || !powerSaveBlocker.isStarted(blocker)) blocker = powerSaveBlocker.start('prevent-app-suspension'); },
    stop: () => { if (blocker != null && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker); blocker = null; },
  };
  const acts = actions;
  away = new AwayEngine({ store, act: a => acts.handle(a), snapshot: () => registry.snapshot(), keepAwake,
    limitReset: () => registry.limitReset(), onChange: s => win?.webContents.send('away:state', s),
    onBack: () => { for (const s of registry.snapshot().sessions) registry.markSeen(s.id); },
    promptOnScreen: async id => {
      const s = registry.get(id);
      if (!s?.tmuxName) return true;
      const screen = await tmux.capture(s.tmuxName, 30).catch(() => null);
      return screen == null || promptWords(screen);
    } });
  away.resume();
  let awayAt = 0;
  registry.on('snapshot', (s: BoardSnapshot) => { const t = Date.now(); if (t - awayAt >= 5000) { awayAt = t; void away?.onSnapshot(s); } });
  ipcMain.handle('away:state', () => away?.state() ?? null);
  ipcMain.handle('away:start', (_e, kind: 'out' | 'sleep') => away!.start(kind === 'sleep' ? 'sleep' : 'out'));
  ipcMain.handle('away:back', () => away!.back());
  // To do (owner 10 Dec): one list in the app data; every window hears each change, from the Mac or the phone.
  const todoOp = (o: TodoOp) => {
    let next = store.get().todos ?? [];
    store.update(d => { d.todos = next = applyTodo(d.todos ?? [], o, Date.now(), () => randomUUID().slice(0, 8)); });
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('todo:changed', next);
    return next;
  };
  const setNotes = (t: string, from?: Electron.WebContents) => {
    store.update(d => { d.todoNotes = t.slice(0, 100_000); });
    for (const w of BrowserWindow.getAllWindows()) if (w.webContents !== from) w.webContents.send('todo:notes', store.get().todoNotes);
  };
  ipcMain.handle('todo:list', () => store.get().todos ?? []);
  ipcMain.handle('todo:op', (_e, o: TodoOp) => todoOp(o));
  ipcMain.handle('todo:notes', () => store.get().todoNotes ?? '');
  ipcMain.handle('todo:notes:set', (e, t: string) => setNotes(String(t), e.sender));
  // Decisions inbox (owner 10 Dec): the pile under ~/.claude/decisions is watched (plus a 30 s fallback), shown on the
  // board and the phone, and answered from either. Session names go to dash-sessions.json for `decide` (live copy only).
  const DECISIONS = process.env.DECIDE_DIR || plan.decisionsDir(HOME);
  const NAMES_FILE = process.env.DECIDE_NAMES || join(HOME, '.claude/dash-sessions.json');
  let lastNames = '';
  const refreshDecisions = () => {
    try {
      const names = namesMap(registry.snapshot().sessions);
      registry.setDecisions(readDecisions(DECISIONS, names, Date.now()));
      if (plan.writeSessionNames) {
        const text = JSON.stringify(names);
        if (text !== lastNames) {
          lastNames = text;
          void writeFile(`${NAMES_FILE}.tmp`, text).then(() => rename(`${NAMES_FILE}.tmp`, NAMES_FILE)).catch(() => {});
        }
      }
    } catch { /* a bad pile never breaks the board */ }
  };
  let decisionsTimer: NodeJS.Timeout | null = null;
  const refreshSoon = () => { if (decisionsTimer) return; decisionsTimer = setTimeout(() => { decisionsTimer = null; refreshDecisions(); }, 500); };
  for (const sub of ['open', 'answered']) {
    try { mkdirSync(join(DECISIONS, sub), { recursive: true }); fsWatch(join(DECISIONS, sub), refreshSoon).on('error', () => {}); } catch { /* the interval still runs */ }
  }
  setInterval(refreshDecisions, 30_000);
  refreshDecisions();
  // An answer for a session that sits idle gets one line typed in so it wakes and its hook hands the answer over (owner 10 Dec).
  const nudger = new Nudger((id, text) => actions.handle({ type: 'continue', id, text }));
  const afterAnswer = (id: string, r: { ok: boolean }) => {
    refreshDecisions();
    if (!r.ok) return;
    try {
      const ids = (readAnswered(DECISIONS).find(d => d.id === id)?.askers ?? []).map(a => a.sessionId).filter((x): x is string => !!x);
      nudger.nudge(ids, registry.snapshot().sessions);
    } catch { /* a nudge is a courtesy */ }
  };
  ipcMain.handle('decisions:answer', (_e, id: string, a: DecisionAnswer) => {
    const r = answerDecision(DECISIONS, String(id), { text: String(a?.text ?? ''), rule: !!a?.rule, undo: !!a?.undo, via: 'app' }, Date.now());
    afterAnswer(String(id), r);
    return r;
  });
  // Quick capture asked for a new session: the board comes to the front with New session filled in.
  ipcMain.on('todo:send', (_e, text: string, id?: string) => {
    capture?.hide();
    if (!win) return;
    win.show(); app.focus({ steal: true }); win.focus();
    win.webContents.send('todo:send', { text: String(text), ...(id ? { id: String(id) } : {}) });
  });
  ipcMain.on('capture:close', () => capture?.hide());
  // Mac alerts (owner 10 Dec): a notification when a session starts needing you; quiet while you are looking at it.
  const level = (): AlertLevel => store.get().alerts ?? 'needs';
  ipcMain.handle('alerts:get', () => level());
  ipcMain.handle('alerts:set', (_e, l: AlertLevel) => { if (l === 'off' || l === 'needs' || l === 'all') store.update(d => { d.alerts = l; }); });
  // Away or asleep (owner 10 Dec): always alert on the phone and the Mac, even with the window in front and the card open.
  const viewing = (id: string) => { if (store.get().away) return false; const s = registry.get(id); return !!win?.isFocused() && !!s && !!store.get().ui?.[s.tmuxName ?? s.id]?.expanded; };
  const watcher = new AlertWatcher({ startedAt: Date.now(), level, viewing });
  const shown = new Set<Notification>(); // held until clicked or closed, or macOS drops the click
  // Phone alerts and the widget (owner 10 Dec): a read-only listener on 127.0.0.1:47822, reached through `tailscale serve`.
  const phones = new Phones({ get: () => store.get().phone ?? { devices: [] }, set: f => store.update(d => { f(d.phone ??= { devices: [] }); }) });
  if (!store.get().phone?.vapid) store.update(d => { (d.phone ??= { devices: [] }).vapid = webpush.generateVAPIDKeys(); });
  const vapid = store.get().phone!.vapid!;
  void startPhoneServer({ port: plan.phonePort, phones, publicKey: vapid.publicKey,
    status: () => phoneStatus(registry.snapshot(), Date.now()),
    decisions: { answer: op => { const r = answerDecision(DECISIONS, op.id, { ...op, via: 'phone' }, Date.now()); afterAnswer(op.id, r); return r; } },
    todo: { get: () => ({ todos: (store.get().todos ?? []).filter(t => t.list !== 'done'), notes: store.get().todoNotes ?? '' }), op: o => { todoOp(o); }, notes: t => setNotes(t) },
    onHost: h => { if (h && store.get().phone?.host !== h) store.update(d => { d.phone!.host = h; }); } })
    .catch(e => console.warn(`phone listener not started: ${e?.code ?? e}`));
  const push = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) =>
    webpush.sendNotification(sub, payload, { TTL: 3600, urgency: 'high', vapidDetails: { subject: `https://${store.get().phone?.host || 'localhost'}`, ...vapid } });
  ipcMain.handle('phone:code', () => phones.newCode());
  ipcMain.handle('phone:list', () => phones.list());
  ipcMain.handle('phone:remove', (_e, id: string) => phones.remove(String(id)));
  // One line per alert in userData/alerts.log: kind, session, and whether the Mac and the phones took it. No message text.
  const alertLog = join(app.getPath('userData'), 'alerts.log');
  const note = (line: string) => void appendFile(alertLog, `${new Date().toISOString()} ${line}\n`).catch(() => {});
  const deliver = async (a: Alert) => {
    let mac = 'unsupported';
    if (Notification.isSupported()) {
      try {
        const n = new Notification({ title: plan.notifyTitle(a.title), body: a.body, silent: a.quiet });
        shown.add(n);
        n.on('click', () => { shown.delete(n); if (!win) return; win.show(); win.focus(); if (a.id !== 'usage' && a.id !== 'digest') win.webContents.send('open', a.id); });
        n.on('close', () => shown.delete(n));
        n.on('failed', (_e, err) => note(`mac failed ${a.kind} ${a.id.slice(0, 8)}: ${String(err).slice(0, 120)}`));
        n.show(); mac = 'shown';
      } catch (e) { mac = `error ${String((e as Error)?.message ?? e).slice(0, 80)}`; }
    }
    const p = plan.pushPhones ? await pushAll(phones, a, push) : { sent: 0, failed: [] as string[] };
    note(`${a.kind} ${a.id.slice(0, 8)} mac=${mac} phone=${p.sent} sent${p.failed.length ? ` failed=${p.failed.join(',')}` : ''}`);
  };
  registry.on('snapshot', (b: BoardSnapshot) => { for (const a of watcher.step(b, Date.now())) void deliver(a); });
  ipcMain.handle('alerts:test', async () => { await deliver({ id: 'test', kind: 'turn', title: 'Claude Interface', body: 'Test alert from the Mac', quiet: false }); });
  // Morning digest (owner 10 Dec): once a day at `digestAt` (default 08:00, "off" to stop); a Mac asleep then sends at the
  // first check after waking, the same day. Checked every minute and on wake. The dev copy only shows a local notification.
  ipcMain.handle('digest:get', () => store.get().digestAt ?? '08:00');
  ipcMain.handle('digest:set', (_e, v: string) => { const t = String(v).trim(); if (t === 'off' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) store.update(d => { d.digestAt = t; }); });
  const digestCheck = () => {
    const now = Date.now(), d = store.get();
    if (!digestDue({ now, at: d.digestAt, lastDigestDate: d.lastDigestDate })) return;
    const b = registry.snapshot();
    const alert = buildDigest({ sessions: b.sessions, queues: keeper.views(), forecast: b.forecast, decisions: b.decisions?.counts, since: d.lastDigestAt ?? now - 24 * 3_600_000, now });
    store.update(x => { x.lastDigestDate = dayOf(now); x.lastDigestAt = now; });
    void deliver(alert);
  };
  setInterval(digestCheck, 60_000);
  powerMonitor.on('resume', () => setTimeout(digestCheck, 15_000));
  setTimeout(digestCheck, 90_000);
  note(`started; phones with alerts: ${phones.list().filter(d => d.push).length}`);
  const setupDeps = (): SetupDeps => ({
    tmux, hookPort, hookToken, templates: store.get().kindTemplates, usedNames: () => usedNames(store.get().sessions),
    onCreated: ({ tmuxName, ...meta }) => registry.expectSession(tmuxName, meta),
  });
  actions.extra.new = async ({ req }) => startNew(req, setupDeps());
  // Support (owner 9 Dec): a session in this app's own repo; DASH_REPO overrides where that is.
  // Decisions session (owner 10 Dec): answers the pile as a conversation; starts in decisionsCwd (default ~/Code/Milkcrate).
  actions.startDecisions = async () => startNew({ kind: 'Decisions', name: 'Decisions', cwd: store.get().decisionsCwd ?? join(HOME, 'Code/Milkcrate'), prompt: '' }, setupDeps());
  actions.extra.support = async () => startNew(supportRequest(process.env.DASH_REPO || join(HOME, 'Code/Claude Interface')), setupDeps());
  actions.extra.startSetup = async ({ name }) => {
    const s = store.get().setups.find(x => x.name === name);
    return s ? startSetup(s, setupDeps()) : { ok: false, reason: 'no such setup' };
  };
  actions.extra.saveSetup = async ({ name }) => { saveSetup(name, registry.snapshot().sessions, store); return { ok: true }; };
  ipcMain.handle('pick:folder', async () => (await dialog.showOpenDialog(win!, { properties: ['openDirectory'] })).filePaths[0] ?? null);
  // Pasted screenshots (owner 9 Dec): saved to the temp folder, then sent to the session as a path.
  ipcMain.handle('drop:save', (_e, data: ArrayBuffer, type: string) => saveDrop(join(tmpdir(), 'claude-interface-drops'), data, String(type)));
  ipcMain.handle('pick:file', async () => (await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Plans', extensions: ['md'] }] })).filePaths[0] ?? null);
  ipcMain.handle('countTasks', (_e, path: string) => countTasks(path));
  setActionHandler(a => actions.handle(a));
  setMenu();
  win = createWindow();
  win.once('ready-to-show', setHotkey);
});
/** ⌘W belongs to the board (collapse a card), so the menu's Close Window moves to ⇧⌘W. Edit roles keep ⌘C/⌘V working. */
function setMenu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CmdOrCtrl+=', visible: false }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Window', submenu: [{ role: 'minimize' }, { role: 'zoom' }, { label: 'Close Window', accelerator: 'Shift+CmdOrCtrl+W', click: () => win?.close() }] },
  ]));
}

/** Quick capture (owner 10 Dec): a one-line box over any app. A panel, so it floats without bringing the board forward. */
let capture: BrowserWindow | null = null;
const CAPTURE_W = 600, CAPTURE_H = 118;
function toggleCapture(): void {
  if (capture?.isVisible()) { capture.hide(); return; }
  if (!capture) {
    const c = new BrowserWindow({
      width: CAPTURE_W, height: CAPTURE_H, frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      skipTaskbar: true, alwaysOnTop: true, type: 'panel', show: false, backgroundColor: '#121212', hasShadow: true,
      webPreferences: { preload: join(__dirname, '../preload/index.mjs'), contextIsolation: true, sandbox: false },
    });
    c.on('blur', () => c.hide());
    c.on('closed', () => { capture = null; });
    c.webContents.on('will-navigate', e => e.preventDefault());
    c.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const dev = devRendererUrl(app.isPackaged, process.env);
    if (dev) void c.loadURL(`${dev}#capture`);
    else void c.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'capture' });
    capture = c;
  }
  const c = capture;
  const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  c.setPosition(Math.round(a.x + (a.width - CAPTURE_W) / 2), Math.round(a.y + a.height * 0.26));
  const show = () => { c.show(); c.focus(); c.webContents.send('capture:show'); };
  if (c.webContents.isLoading()) c.webContents.once('did-finish-load', show); else show();
}

/** ⌘` shows the board at the front, or hides it. Tells the owner once if Ghostty also uses it or it is taken. */
function setHotkey(): void {
  const ok = globalShortcut.register('CommandOrControl+`', () => {
    if (!win) return;
    if (win.isVisible() && win.isFocused()) win.hide();
    else { win.show(); win.focus(); }
  });
  // ⌃T (owner 10 Dec): quick capture from any app. Told once if another app has it.
  if (!globalShortcut.register('Control+T', toggleCapture) && !store.get().notes?.captureTaken) {
    store.update(d => { (d.notes ??= {}).captureTaken = true; });
    void dialog.showMessageBox(win!, { message: '⌃T is taken by another app, so quick capture has no shortcut. The To do button on the board still works.' });
  }
  const configs = [join(HOME, '.config/ghostty/config'), join(HOME, 'Library/Application Support/com.mitchellh.ghostty/config')];
  const ghostty = configs.some(p => { try { return ghosttyUsesBackquote(readFileSync(p, 'utf8')); } catch { return false; } });
  const note = !ok ? 'hotkeyTaken' : ghostty ? 'ghosttyBackquote' : null;
  if (!note || store.get().notes?.[note]) return;
  store.update(d => { (d.notes ??= {})[note] = true; });
  void dialog.showMessageBox(win!, { message: ok ? 'Ghostty also uses ⌘`. Turn it off in Ghostty once you switch.' : '⌘` is taken by another app, so the board has no global hotkey. Ghostty also uses ⌘`; turn it off in Ghostty once you switch.' });
}

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { pty.detachAll(); registry.stop(); darrow?.stop(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
