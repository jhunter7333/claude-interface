// Darrow in the main process: questions, explains, spoken alerts, mute and the model switch (spec 7.4, owner 7 Dec).
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { ipcMain as IpcMain } from 'electron';
import type { BoardSnapshot, ConvoLine, Session } from '../shared/types';
import type { Store } from './store';
import { askPrompt, explainPrompt, parseKeys, parseReply, think, type Model } from './brain';
import { Voice, alertsFor } from './voice';

interface Deps {
  ipc: typeof IpcMain; store: Store; home: string; tmp: string;
  claude: (prompt: string) => Promise<string>;
  snapshot: () => BoardSnapshot;
  onSnapshot: (cb: (s: BoardSnapshot) => void) => void;
  conversation: (id: string) => Promise<ConvoLine[]>;
  send: (channel: string, v: unknown) => void;
  /** No spoken alerts while the owner is away (8 Dec): nobody is there, or they are asleep. */
  quiet?: () => boolean;
  /** The dev copy never claims the live app's running marker (10 Dec). */
  dev?: boolean;
}

const run = (file: string, args: string[]) => new Promise<void>(ok => execFile(file, args, () => ok()));

export function setupDarrow(d: Deps): { stop(): void } {
  const envFile = join(d.home, '.claude', '.darrow.env');
  const muteFile = join(d.home, '.claude', 'orb.muted');
  // While this file exists, speak-on-stop.sh stays quiet: the app speaks instead (spec 9, owner 6 Dec).
  const runningFile = join(d.home, '.claude', 'dashboard.running');
  if (!d.dev) try { writeFileSync(runningFile, String(process.pid)); } catch { /* the hook just keeps speaking */ }
  // Read at the moment of use only; never logged, shown or copied.
  const keys = () => { try { return parseKeys(readFileSync(envFile, 'utf8')); } catch { return {}; } };
  const model = (): Model => d.store.get().darrow?.model ?? 'claude';
  const brain = { claude: d.claude, fetch, keys };
  const voice = new Voice({
    keys, fetch, tmp: d.tmp, muted: () => existsSync(muteFile),
    play: f => run('afplay', [f]), say: t => run('say', [t]), write: (f, b) => writeFileSync(f, b),
  });
  // His words go to the window when his voice really starts, with its length, so the subtitles and the orb move with
  // him (owner 7 Dec); unspoken words go at once. Resolves once the words are on screen.
  const say = (text: string, speak: boolean) => new Promise<void>(done => {
    if (!speak || !text.trim() || existsSync(muteFile)) { d.send('darrow:say', { text, ms: 0 }); return done(); }
    let shown = false;
    void voice.speak(text, {
      start: ms => { shown = true; d.send('darrow:say', { text, ms }); done(); },
      end: () => { if (!shown) d.send('darrow:say', { text, ms: 0 }); d.send('darrow:hush', null); done(); },
    });
  });

  d.ipc.handle('darrow:get', () => ({ model: model(), muted: existsSync(muteFile), hasDeepseek: !!keys().deepseek }));
  d.ipc.handle('darrow:model', (_e, m: Model) => { d.store.update(s => { s.darrow = { ...s.darrow, model: m === 'deepseek' ? 'deepseek' : 'claude' }; }); });
  d.ipc.handle('darrow:mute', (_e, on: boolean) => { try { if (on) writeFileSync(muteFile, ''); else rmSync(muteFile, { force: true }); } catch { /* read-only */ } });
  d.ipc.handle('darrow:ask', async (_e, q: string, speak: boolean) => {
    const sessions = d.snapshot().sessions;
    try {
      const r = parseReply(await think(askPrompt(q, sessions), model(), brain), sessions);
      await say(r.say, speak); // he keeps thinking until his voice starts
      return r;
    } catch (e) { return { say: '', error: (e as Error).message }; }
  });
  d.ipc.handle('darrow:explain', async (_e, id: string, kind: 'simple' | 'wrong') => {
    const s = d.snapshot().sessions.find(x => x.id === id);
    if (!s) return { say: '', error: 'unknown session' };
    const recent = (await d.conversation(id).catch(() => [] as ConvoLine[])).filter(l => l.who !== 'tool').slice(-12).map(l => `${l.who}: ${l.text}`);
    // Said aloud as well (owner 7 Dec: he wrote it but did not speak).
    try { const t = await think(explainPrompt(s, recent, kind), model(), brain); await say(t, true); return { say: t }; }
    catch (e) { return { say: '', error: (e as Error).message }; }
  });

  // Spoken alerts, batched over 3 s; the first snapshot only sets the baseline.
  let prev: Session[] | null = null, pending: string[] = [], timer: ReturnType<typeof setTimeout> | null = null;
  d.onSnapshot(snap => {
    if (prev && !d.quiet?.()) { const a = alertsFor(prev, snap.sessions); if (a) pending.push(a); }
    prev = snap.sessions;
    if (pending.length && !timer) timer = setTimeout(() => { timer = null; const t = pending.join(' '); pending = []; void say(t, true); }, 3000);
  });
  return { stop: () => { try { if (readFileSync(runningFile, 'utf8') === String(process.pid)) rmSync(runningFile); } catch { /* gone */ } } };
}
