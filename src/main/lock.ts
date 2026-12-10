// Test lock and queue (owner 7 Dec, L2): who holds the heavy lock, who waits for it, who is pushing.
// Waiters poll and are registered nowhere, so they are found in the process list and traced up to their claude.
import { execFile } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { LockEntry, LockState } from '../shared/types';

export interface Proc { pid: number; ppid: number; secs: number; cmd: string }

/** ps etime: [[dd-]hh:]mm:ss → seconds. */
export function etimeSec(t: string): number {
  const [d, rest] = t.includes('-') ? t.split('-') : ['0', t];
  return rest.split(':').map(Number).reduce((a, n) => a * 60 + n, 0) + Number(d) * 86400;
}

/** `ps -axo pid=,ppid=,etime=,command=` lines. */
export function parsePs(out: string): Proc[] {
  return out.split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter((m): m is RegExpMatchArray => !!m)
    .map(m => ({ pid: +m[1], ppid: +m[2], secs: etimeSec(m[3]), cmd: m[4] }));
}

const WAITER = /tlock\.sh|heavy_lock_acquire/;
const PUSH = /\bgit\b(?:\s+-\S+(?:\s+\S+=\S+)?)*\s+push\b/;
const short = (t: string) => t.trim().replace(/\S*\/(?=[^/\s]+(\s|$))/g, '').slice(0, 70);
/** What the waiter will run: the words after tlock.sh and its folder, else after the function name. */
function labelOf(cmd: string): string {
  const t = cmd.match(/tlock\.sh\s+\S+\s+(.*)$/);
  if (t) return short(t[1]);
  const h = cmd.match(/heavy_lock_acquire\s*(.*)$/);
  return h ? short(h[1] || 'heavy lock') : short(cmd);
}

export interface LockInput { owner: string | null; ownerPid: number | null; lockAt: number | null; procs: Proc[]; sessionPids: Map<number, string>; now: number }

export function lockState({ owner, ownerPid, lockAt, procs, sessionPids, now }: LockInput): LockState {
  const byPid = new Map(procs.map(p => [p.pid, p]));
  const up = (pid: number): number[] => { const out: number[] = []; for (let p = byPid.get(pid); p && out.length < 40; p = byPid.get(p.ppid)) { out.push(p.pid); if (p.ppid <= 1) break; } return out; };
  const sessionOf = (pid: number) => { for (const p of up(pid)) { const s = sessionPids.get(p); if (s) return s; } return null; };
  const holdChain = ownerPid ? new Set(procs.filter(p => up(p.pid).includes(ownerPid)).map(p => p.pid)) : new Set<number>();
  const holder: LockEntry | null = owner == null && ownerPid == null ? null : {
    sessionId: ownerPid ? sessionOf(ownerPid) : null,
    label: owner ? labelOf(owner.replace(/^.*?tlock:\s*/, 'tlock.sh ')) : 'test lock',
    since: lockAt ?? now,
  };
  // One entry per waiting session (a zsh -c wrapper and its bash are the same wait), oldest first.
  const waits = new Map<string, LockEntry>();
  for (const p of procs) {
    if (!WAITER.test(p.cmd) || holdChain.has(p.pid)) continue;
    if (byPid.get(p.ppid) && WAITER.test(byPid.get(p.ppid)!.cmd)) continue; // the inner process of a wrapper already counted
    const sid = sessionOf(p.pid);
    const e: LockEntry = { sessionId: sid, label: labelOf(p.cmd), since: now - p.secs * 1000 };
    const k = sid ?? `pid:${p.pid}`;
    if (!waits.has(k) || waits.get(k)!.since > e.since) waits.set(k, e);
  }
  const pushes: LockEntry[] = procs.filter(p => PUSH.test(p.cmd) && !(byPid.get(p.ppid) && PUSH.test(byPid.get(p.ppid)!.cmd)))
    .map(p => ({ sessionId: sessionOf(p.pid), label: short(p.cmd.replace(/^.*?\bpush\b\s*/, '')) || 'push', since: now - p.secs * 1000 }));
  return { holder, waiting: [...waits.values()].sort((a, b) => a.since - b.since), pushes };
}

export const run = (cmd: string, args: string[]) => new Promise<string>(res => execFile(cmd, args, { timeout: 4000, maxBuffer: 4 << 20 }, (_e, out) => res(String(out ?? ''))));
const text = (p: string) => readFile(p, 'utf8').then(t => t.trim(), () => null);

/** One look: the lock folder, the process list and live session pids (`<pid>.json` only; .key files are never opened). */
export async function readLock(lockDir: string, liveDir: string, now = Date.now()): Promise<LockState> {
  const [owner, pidText, at, ps, files] = await Promise.all([
    text(join(lockDir, 'owner')), text(join(lockDir, 'pid')), stat(lockDir).then(s => s.mtimeMs, () => null),
    run('ps', ['-axo', 'pid=,ppid=,etime=,command=']), readdir(liveDir).catch(() => [] as string[]),
  ]);
  const sessionPids = await sessionPidsFrom(liveDir, files);
  const ownerPid = pidText && /^\d+$/.test(pidText) ? +pidText : null;
  return lockState({ owner: at == null ? null : owner, ownerPid: at == null ? null : ownerPid, lockAt: at, procs: parsePs(ps), sessionPids, now });
}

/** Live claude pids → session ids, from `<pid>.json` only (.key files are never opened). */
export async function sessionPidsFrom(liveDir: string, files: string[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  await Promise.all(files.filter(f => /^\d+\.json$/.test(f)).map(async f => {
    try { const { pid, sessionId } = JSON.parse(await readFile(join(liveDir, f), 'utf8')); if (typeof pid === 'number' && typeof sessionId === 'string') out.set(pid, sessionId); } catch { /* partial file */ }
  }));
  return out;
}

/** The claude session a process runs under: walks up its parents to a live session pid. Pure. */
export function claudeOf(procs: Proc[], sessionPids: Map<number, string>, pid: number): { sessionId: string | null; claudePid: number | null } {
  const byPid = new Map(procs.map(p => [p.pid, p]));
  for (let p = byPid.get(pid), n = 0; p && n < 40; p = byPid.get(p.ppid), n++) {
    const s = sessionPids.get(p.pid);
    if (s) return { sessionId: s, claudePid: p.pid };
    if (p.ppid <= 1) break;
  }
  return { sessionId: null, claudePid: null };
}

/** One look for one process (a `dq` call): ps and the live session files. */
export async function whoIs(pid: number, liveDir: string): Promise<{ sessionId: string | null; claudePid: number | null }> {
  const [ps, files] = await Promise.all([run('ps', ['-axo', 'pid=,ppid=,etime=,command=']), readdir(liveDir).catch(() => [] as string[])]);
  return claudeOf(parsePs(ps), await sessionPidsFrom(liveDir, files), pid);
}
