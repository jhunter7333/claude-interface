import { displayName, openDecisions } from '../shared/names';
import { boxAtBottom, promptWords, reviewOpen, showsQuestion, trustOpen } from './screens';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Action, ActionResult, ChoiceAnswer, Session, SessionMeta } from '../shared/types';
import { answerKeys, answerProblem } from './answer';
import type { Registry } from './registry';
import type { Store } from './store';
import { Tmux } from './tmux';

export interface ActionDeps {
  tmux: Pick<Tmux, 'sendText' | 'kill' | 'newSession' | 'list' | 'attachArgs'> & Partial<Pick<Tmux, 'keys' | 'capture'>>;
  registry: Pick<Registry, 'get' | 'setMeta' | 'snapshot'>;
  store: Store;
  exec?: (file: string, args: string[]) => Promise<unknown>;
  waitForEnd?: (id: string, ms: number) => Promise<void>;
  now?: () => number;
}

const run = promisify(execFile);
const OK: ActionResult = { ok: true };

/** Everything a card button can do. Never types into an open permission or choice prompt. */
export class Actions {
  private exec: NonNullable<ActionDeps['exec']>;
  private waitForEnd: NonNullable<ActionDeps['waitForEnd']>;
  private now: () => number;
  /** Extra handlers added by later tasks (new session, setups). */
  extra: Partial<Record<Action['type'], (a: any) => Promise<ActionResult>>> = {};
  /** Messages waiting for a session's open prompt to close, chained per session so they go in the order sent. */
  held = new Map<string, Promise<void>>();
  /** Outside sessions waiting to end in Ghostty before they move into the app. */
  moving = new Set<string>();
  /** Called on every snapshot: a waiting session that has ended is resumed here. */
  async moves(): Promise<void> {
    for (const id of [...this.moving]) {
      const s = this.d.registry.get(id);
      if (!s || s.owned) { this.moving.delete(id); continue; }
      if (s.ended) { this.moving.delete(id); await this.reopen(id).catch(() => {}); }
    }
  }
  /** Starts the Decisions session when none is open (set by index.ts). */
  startDecisions?: () => Promise<ActionResult>;
  sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

  constructor(private d: ActionDeps) {
    this.exec = d.exec ?? ((f, a) => run(f, a));
    this.now = d.now ?? Date.now;
    this.waitForEnd = d.waitForEnd ?? (async (id, ms) => {
      const until = this.now() + ms;
      while (this.now() < until && !d.registry.get(id)?.closedAt) await new Promise(r => setTimeout(r, 200));
    });
  }

  /** Update the live session and its saved metadata together. */
  persist(id: string, patch: Partial<Session>): void {
    this.d.registry.setMeta(id, patch);
    const keys: (keyof SessionMeta)[] = ['name', 'kind', 'group', 'lead', 'tmuxName', 'closedAt'];
    const meta = Object.fromEntries(keys.filter(k => k in patch).map(k => [k, (patch as any)[k]]));
    if (Object.keys(meta).length) this.d.store.update(s => { s.sessions[id] = { ...s.sessions[id], ...meta }; });
  }

  async handle(a: Action): Promise<ActionResult> {
    const custom = this.extra[a.type];
    if (custom) return custom(a);
    switch (a.type) {
      case 'answer': return this.type(a.id, a.text, !!a.paste);
      case 'continue': return this.type(a.id, a.text);
      case 'choose': return this.choose(a.id, a.answers);
      case 'interrupt': return this.interrupt(a.id);
      case 'close': return this.close(a.id, a.force, a.stop);
      case 'closeAllReady': {
        const failed: string[] = [];
        for (const id of a.ids) if (!(await this.close(id, false)).ok) failed.push(id);
        return failed.length ? { ok: false, reason: 'some refused', failed } : OK;
      }
      case 'decisions': {
        // The Decisions session (owner 10 Dec): one at a time; an open one is reused.
        if (openDecisions(this.d.registry.snapshot().sessions)) return OK;
        return this.startDecisions ? this.startDecisions() : { ok: false, reason: 'unsupported: decisions' };
      }
      case 'reopen': return this.reopen(a.id);
      case 'moveIn': {
        // Move into the app (spec 9): never kills the Ghostty copy. Ended: resume it here now; else wait for its end.
        const s = this.d.registry.get(a.id);
        if (!s) return { ok: false, reason: 'unknown session' };
        if (s.owned) return OK;
        if (s.ended) return this.reopen(a.id);
        this.moving.add(a.id);
        return { ok: false, reason: 'Exit it in Ghostty first: it moves in once it ends' };
      }
      case 'openInGhostty': {
        const s = this.d.registry.get(a.id);
        if (s?.owned && s.tmuxName) await this.exec('open', ['-na', 'Ghostty', '--args', '-e', 'tmux', ...this.d.tmux.attachArgs(s.tmuxName)]);
        else await this.exec('open', ['-a', 'Ghostty']);
        return OK;
      }
      default: return { ok: false, reason: `unsupported: ${a.type}` };
    }
  }

  private async type(id: string, text: string, paste = false): Promise<ActionResult> {
    const s = this.d.registry.get(id);
    if (!s) return { ok: false, reason: 'unknown session' };
    if (!s.owned || !s.tmuxName) return { ok: false, reason: 'outside session' };
    // Messages can be sent at all times (owner 7 Dec). While it works Claude Code queues them itself. While a
    // permission or choice prompt is open, typed text could pick an option, so the app holds the message and types it
    // once the prompt is answered.
    // The card's prompt state can be stale (8 Dec: after a permission was allowed in the terminal, messages waited unsent),
    // so hold only while a prompt is really on its screen. Without a screen to read, hold to be safe.
    const t = this.d.tmux;
    const flagged = (x = this.d.registry.get(id)) => !!x && !x.closedAt && x.state === 'ask' && x.askKind === 'prompt';
    // A question box's own footer holds it whatever the card says: Enter there picks an answer (9 Dec: the card said Working).
    const prompt = async () => {
      if (!t.capture) return flagged();
      const screen = await t.capture(this.d.registry.get(id)?.tmuxName ?? s.tmuxName!, 30).catch(() => '');
      return boxAtBottom(screen) || (flagged() && promptWords(screen));
    };
    // The trust-this-folder screen opens on "No, exit": Enter there quits the session (owner 9 Dec: support closed twice).
    // The app never answers it, so refuse and say where to answer it.
    // Only the open screen counts: its options and footer are the last lines (9 Dec: the words further up, in a session
    // that was talking about it, held a message).
    const bottom = t.capture ? (await t.capture(s.tmuxName, 30).catch(() => '')).trimEnd().split('\n').slice(-6).join('\n') : '';
    if (trustOpen(bottom))
      return { ok: false, reason: 'It is asking whether to trust this folder: answer that in the Terminal tab first' };
    if (!this.held.has(id) && !(await prompt())) { await this.d.tmux.sendText(s.tmuxName, text, true, paste); return OK; }
    const tmuxName = s.tmuxName;
    const next = (this.held.get(id) ?? Promise.resolve()).then(async () => {
      while (await prompt()) await this.sleep(500);
      const now = this.d.registry.get(id);
      if (now && !now.closedAt) await this.d.tmux.sendText(now.tmuxName ?? tmuxName, text, true, paste);
    }).catch(() => {});
    this.held.set(id, next);
    void next.then(() => { if (this.held.get(id) === next) this.held.delete(id); });
    return OK;
  }

  /** Send now (owner 8 Dec): a message sent while it works waits in Claude Code's queue; Esc stops the turn and Claude Code
   *  sends the queued message at once (tried on a throwaway session). Only while it visibly works, never on a prompt. */
  private async interrupt(id: string): Promise<ActionResult> {
    const s = this.d.registry.get(id);
    if (!s?.owned || !s.tmuxName) return { ok: false, reason: 'Interrupt it in Ghostty' };
    const t = this.d.tmux;
    if (!t.keys || !t.capture) return { ok: false, reason: 'Press Esc in the Terminal tab' };
    const screen = await t.capture(s.tmuxName, 30).catch(() => '');
    if (promptWords(screen)) return { ok: false, reason: 'A prompt is open: answer it in the Terminal tab' };
    if (!/esc to interrupt/i.test(screen)) return { ok: false, reason: 'It is not working now, so the message goes in by itself' };
    await t.keys(s.tmuxName, 'Escape');
    return OK;
  }

  /** Answers the question box from the card (owner 7 Dec). Checks the box is on screen first and the review step before
   *  submitting; anything unexpected stops it and the owner finishes in the Terminal tab. */
  private async choose(id: string, answers: ChoiceAnswer[]): Promise<ActionResult> {
    const s = this.d.registry.get(id);
    if (!s) return { ok: false, reason: 'unknown session' };
    if (!s.owned || !s.tmuxName) return { ok: false, reason: 'Answer it in Ghostty' };
    const c = s.choice;
    if (!c || s.state !== 'ask' || s.askKind !== 'prompt') return { ok: false, reason: 'That question has already closed' };
    const bad = answerProblem(c.questions, answers);
    if (bad) return { ok: false, reason: bad };
    // Called on the helper itself: its methods use their own object (pulled off loose, every capture failed).
    const t = this.d.tmux;
    if (!t.keys || !t.capture) return { ok: false, reason: 'Answer it in the Terminal tab' };
    const keys = (n: string, k: string) => t.keys!(n, k), capture = (n: string, l: number) => t.capture!(n, l);
    const name = s.tmuxName;
    const screen = await capture(name, 80).catch(() => '');
    // Its first question, as far as a narrow terminal shows it in one piece.
    if (!showsQuestion(screen, c.questions[0].question)) {
      return { ok: false, reason: 'The question is not showing in its terminal: answer it in the Terminal tab' };
    }
    for (const step of answerKeys(c.questions, answers)) {
      if ('review' in step) {
        await this.sleep(400);
        if (!reviewOpen(await capture(name, 80).catch(() => ''))) return { ok: false, reason: 'Not submitted: finish it in the Terminal tab' };
        continue;
      }
      if ('text' in step) await this.d.tmux.sendText(name, step.text, false);
      else await keys(name, step.key);
      await this.sleep(150);
    }
    return OK;
  }

  /** Closing a team's overseer closes its workers too (owner 8 Dec). Workers still working are left open and named;
   *  Stop and close on the overseer stops them as well. A worker whose checks fail is left open, never forced. */
  private async close(id: string, force: boolean, stop = false): Promise<ActionResult> {
    const lead = this.d.registry.get(id);
    const r = await this.closeOne(id, force, stop);
    if (!r.ok || lead?.role !== 'lead' || !lead.group) return r;
    const workers = this.d.registry.snapshot().sessions.filter(w => w.id !== id && w.group === lead.group && w.role === 'worker' && !w.closedAt && !w.ended);
    const closed = [id], left: string[] = [];
    for (const w of workers) {
      const name = w.peerName || w.name || w.id.slice(0, 8);
      if (!stop && w.owned && w.turnActive) { left.push(name); continue; }
      if ((await this.closeOne(w.id, false, stop)).ok) closed.push(w.id); else left.push(name);
    }
    return { ok: true, closed, ...(left.length ? { left } : {}) };
  }

  private async closeOne(id: string, force: boolean, stop = false): Promise<ActionResult> {
    const s = this.d.registry.get(id);
    if (!s) return { ok: false, reason: 'unknown session' };
    // Stop and close (owner 7 Dec): a working session the app runs is ended outright; nothing is typed into it, and
    // Claude Code has already saved the conversation as it went.
    if (stop && s.owned && s.tmuxName) {
      await this.d.tmux.kill(s.tmuxName).catch(() => undefined);
      this.persist(id, { closedAt: this.now(), owned: false, turnActive: false });
      return OK;
    }
    if (s.owned && s.turnActive) return { ok: false, reason: 'still working' }; // never type /exit into a working session
    const failed = s.checks.filter(c => !c.ok).map(c => c.label);
    if (!force && failed.length) return { ok: false, reason: 'checks', failed };
    if (s.owned && s.tmuxName) {
      await this.d.tmux.sendText(s.tmuxName, '/exit', true);
      await this.waitForEnd(id, 5000);
      await this.d.tmux.kill(s.tmuxName).catch(() => undefined); // already gone once claude exits
    }
    this.persist(id, { closedAt: this.now(), owned: false, turnActive: false });
    return OK;
  }

  private async reopen(id: string): Promise<ActionResult> {
    const s = this.d.registry.get(id);
    if (!s?.cwd) return { ok: false, reason: 'unknown session' };
    const all = await this.d.tmux.list();
    const mine = s.tmuxName ? all.find(t => t.name === s.tmuxName) : undefined;
    // Its terminal is still running (7 Dec: each Resume started another copy of one live session): reconnect to it.
    if (mine && !mine.dead) { this.persist(id, { tmuxName: mine.name, owned: true, closedAt: null }); return OK; }
    if (mine?.dead) await this.d.tmux.kill(mine.name).catch(() => undefined);
    // Names other sessions hold or held count as taken too (owner 10 Dec: a shared name opened the wrong session).
    const others = Object.entries(this.d.store.get().sessions).filter(([k]) => k !== id).map(([, m]) => m.tmuxName).filter((n): n is string => !!n);
    const taken = [...all.filter(t => t !== mine).map(t => t.name), ...others];
    const name = s.tmuxName && !taken.includes(s.tmuxName) ? s.tmuxName : Tmux.safeName(displayName(s), taken);
    await this.d.tmux.newSession(name, s.cwd, ['claude', '--resume', id]);
    this.persist(id, { tmuxName: name, owned: true, closedAt: null });
    return OK;
  }
}
