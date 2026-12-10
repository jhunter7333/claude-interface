// The app's side of the shared queues (owner 10 Dec): keeps the state, lets the next in, and answers `dq` over
// 127.0.0.1. Rules live in queues.ts; this file is the clock, the process checks and the http routes.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { canMove, empty, expire, grant, join, moveUp, place, release, setPaused, view, type QState, type QueueView } from './queues';

export interface KeeperDeps {
  now(): number;
  /** Is this process still running? */
  alive(pid: number): boolean;
  /** The claude session a process runs under. */
  who(pid: number): Promise<{ sessionId: string | null; claudePid: number | null }>;
  /** Queues held outside dq: a heavy.lock someone else took counts as `tests`. */
  external(): Promise<string[]>;
  sessions(): { id: string; lead: boolean; group: string | null }[];
  newId(): string;
  initial?: QState;
  /** After every change: write the read-only copy, tell the dashboard. */
  onChange?(st: QState): void;
}
export interface JoinBody { queue: string; label: string; pid: number; ppid?: number; mode: 'run' | 'join'; estMs?: number }
export interface WaitResult { place: number; granted: boolean; gone: boolean }

const NAME = /^[a-z0-9][a-z0-9-]{0,30}$/;

export class QueueKeeper {
  st: QState;
  private waiters = new Map<string, Set<(r: WaitResult) => void>>();
  constructor(private d: KeeperDeps) { this.st = d.initial ?? empty(); }

  private result(id: string): WaitResult {
    const p = place(this.st, id);
    return { place: p, granted: p === 0, gone: p === -1 };
  }

  /** Drops tickets whose process ended, lets the next in, wakes waiters whose turn came. */
  async tick(): Promise<void> {
    const before = this.st;
    let st = expire(this.st, this.d.alive);
    st = grant(st, this.d.now(), { external: await this.d.external().catch(() => []) });
    this.st = st;
    for (const [id, set] of this.waiters) {
      const r = this.result(id);
      if (r.granted || r.gone) { for (const f of set) f(r); this.waiters.delete(id); }
    }
    if (st !== before) this.d.onChange?.(st);
  }

  async join(b: JoinBody): Promise<{ id: string; place: number; watchPid: number }> {
    if (!NAME.test(String(b.queue))) throw new Error('bad queue name: use lowercase letters, digits and dashes');
    const pid = Number(b.pid);
    if (!Number.isInteger(pid) || pid <= 1) throw new Error('bad pid');
    const who = await this.d.who(pid).catch(() => ({ sessionId: null, claudePid: null }));
    // `run` lives as long as dq does; `join` holds until `dq done`, so it lives as long as the session (or the shell).
    const watchPid = b.mode === 'join' ? (who.claudePid ?? (Number(b.ppid) > 1 ? Number(b.ppid) : pid)) : pid;
    const id = this.d.newId();
    const estMs = Number(b.estMs) > 0 ? Number(b.estMs) : undefined;
    this.st = join(this.st, { id, queue: b.queue, pid: watchPid, sessionId: who.sessionId, label: String(b.label ?? '').slice(0, 120) || b.queue, estMs }, this.d.now());
    this.d.onChange?.(this.st);
    await this.tick();
    return { id, place: place(this.st, id), watchPid };
  }

  /** Resolves when the turn comes or the ticket is gone, else after `ms` with the current place. */
  wait(id: string, ms: number): Promise<WaitResult> {
    const now = this.result(id);
    if (now.granted || now.gone) return Promise.resolve(now);
    return new Promise(res => {
      const set = this.waiters.get(id) ?? new Set();
      this.waiters.set(id, set);
      const done = (r: WaitResult) => { clearTimeout(timer); set.delete(done); res(r); };
      const timer = setTimeout(() => done(this.result(id)), ms);
      set.add(done);
    });
  }

  done(id: string): void {
    const st = release(this.st, id);
    if (st.tickets.length === this.st.tickets.length) return;
    this.st = st;
    this.d.onChange?.(st);
    void this.tick();
  }

  /** `dq done <queue>`: releases what the caller's session (or the caller itself) holds or waits for in that queue. */
  async doneFor(queue: string, pid: number, ppid?: number): Promise<string[]> {
    const who = await this.d.who(pid).catch(() => ({ sessionId: null, claudePid: null }));
    const ids = this.st.tickets.filter(t => t.queue === queue && ((who.sessionId && t.sessionId === who.sessionId) || t.pid === pid || (ppid && ppid > 1 && t.pid === ppid) || (who.claudePid && t.pid === who.claudePid))).map(t => t.id);
    for (const id of ids) this.done(id);
    return ids;
  }

  /** The owner from the dashboard, or a session (by a pid of its own) that leads the ticket's team. */
  async move(id: string, by: 'owner' | { pid: number }): Promise<boolean> {
    const who = by === 'owner' ? 'owner' : (await this.d.who(by.pid).catch(() => ({ sessionId: null }))).sessionId;
    if (!who || !canMove(this.st, id, who, this.d.sessions())) return false;
    const st = moveUp(this.st, id);
    if (st === this.st) return false;
    this.st = st;
    this.d.onChange?.(st);
    await this.tick();
    return true;
  }

  pause(queue: string, on: boolean): void {
    if (!NAME.test(queue)) return;
    this.st = setPaused(this.st, queue, on);
    this.d.onChange?.(this.st);
    void this.tick();
  }

  views(): QueueView[] { return view(this.st, this.d.now()); }
}

const readBody = (req: IncomingMessage) => new Promise<any>((res, rej) => {
  let b = '';
  req.on('data', c => { b += c; if (b.length > 20_000) { req.destroy(); rej(new Error('too big')); } });
  req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } });
  req.on('error', rej);
});

/**
 * /q/* routes for `dq`. Only callers with the queue token and no browser Origin (a web page cannot reach in).
 * Returns false for any other path so the hook server keeps its own.
 */
export function queueRoutes(k: QueueKeeper, token: string) {
  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (!url.pathname.startsWith('/q/')) return false;
    const send = (code: number, body: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.headers['x-dash-queue'] !== token || req.headers.origin) { req.resume(); res.writeHead(403).end(); return true; }
    const fail = (e: unknown) => send(400, { error: e instanceof Error ? e.message : String(e) });
    const p = url.pathname, post = req.method === 'POST';
    if (!post && p === '/q/status') { send(200, { queues: k.views() }); return true; }
    if (!post && p === '/q/wait') {
      const ms = Math.min(25_000, Math.max(0, Number(url.searchParams.get('ms') ?? 20_000)));
      void k.wait(String(url.searchParams.get('id')), ms).then(r => send(200, r), fail);
      return true;
    }
    if (!post) { res.writeHead(404).end(); return true; }
    void readBody(req).then(async b => {
      if (p === '/q/join') return send(200, await k.join(b));
      if (p === '/q/done') {
        if (b.queue) return send(200, { released: await k.doneFor(String(b.queue), Number(b.pid), Number(b.ppid)) });
        k.done(String(b.id)); return send(200, { released: [String(b.id)] });
      }
      if (p === '/q/move') return send(200, { moved: await k.move(String(b.id), { pid: Number(b.pid) }) });
      send(404, {});
    }).catch(fail);
    return true;
  };
}
