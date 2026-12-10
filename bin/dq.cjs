#!/usr/bin/env node
// dq: take a turn on a shared queue kept by the Session Dashboard (owner 10 Dec 2026).
// Plain Node, no dependencies. See docs/handoffs/2026-12-10-shared-queues.md.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { spawn } = require('child_process');

const HELP = `dq: take turns on shared things (suites, live tests, dev deploys, CI…) with the other sessions.

  dq run <queue> [--label "what"] [--est 20m] -- <command…>   wait for the turn, run, let go when it ends
  dq join <queue> ["what"] [--est 20m]                          wait for the turn, then hold it until \`dq done\`
  dq done <queue>                                               let go of (or stop waiting for) that queue
  dq status [<queue>] [--json]                                  who holds what, who waits, ETAs
  dq up <ticket>                                                move a waiter up (lead sessions, own team only)

Queues: tests, live, deploy, ci, flip, dast, db-push, pg, or any lowercase name.
deploy and live never overlap; nor do flip and live, or dast and tests.
Waits can be long: in Claude Code run dq with run_in_background, and you are woken when it returns.`;

const HOME = os.homedir();
const ACCESS = process.env.DQ_ACCESS || path.join(HOME, '.claude/dash-queue-access.json');
// The heavy lock's folder: DQ_HEAVY_LOCK, else the one the dashboard uses (its access file), else the default.
const LOCK = process.env.DQ_HEAVY_LOCK || (() => { try { return JSON.parse(fs.readFileSync(ACCESS, 'utf8')).heavyLock; } catch { return ''; } })() || path.join(HOME, '.dash/heavy.lock');
// Commands that take the heavy lock themselves (as in tlock.sh): dq only waits for it to be free.
const SELF_LOCK = / git push |\/git push | composer test | composer test:affected |full-suite\.sh|affected-tests\.sh|local-ci\.sh/;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const die = (code, msg) => { process.stderr.write(`dq: ${msg}\n`); process.exit(code); };
const offline = () => die(3, 'the Session Dashboard is not running, so the queues are not kept. Ask the live sessions before going ahead, as before.');

function access() { try { return JSON.parse(fs.readFileSync(ACCESS, 'utf8')); } catch { return null; } }
function call(method, p, body) {
  const a = access();
  if (!a) return Promise.reject(Object.assign(new Error('offline'), { offline: true }));
  return new Promise((res, rej) => {
    const data = body ? JSON.stringify(body) : undefined;
    const req = http.request({ host: '127.0.0.1', port: a.port, path: p, method, timeout: 30_000,
      headers: { 'x-dash-queue': a.token, ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) } }, r => {
      let b = ''; r.on('data', c => { b += c; }); r.on('end', () => {
        let j = {}; try { j = b ? JSON.parse(b) : {}; } catch { /* keep {} */ }
        r.statusCode === 200 ? res(j) : rej(new Error(j.error || `keeper answered ${r.statusCode}`));
      });
    });
    req.on('error', e => rej(Object.assign(e, { offline: true })));
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { offline: true })));
    req.end(data);
  });
}

function parseEst(t) {
  const m = String(t || '').match(/^(\d+(?:\.\d+)?)\s*(s|m|h)?$/i);
  return m ? Math.round(+m[1] * { s: 1e3, m: 6e4, h: 36e5 }[(m[2] || 'm').toLowerCase()]) : undefined;
}
const ord = n => n + (n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th');
const mins = ms => (ms < 60_000 ? 'under a minute' : `~${Math.round(ms / 60_000)} min`);

// ── heavy.lock, the same folder tlock.sh and heavy-lock.sh use (`pid` and `owner` inside; a dead holder's is cleared)
const lockPid = () => { try { return +fs.readFileSync(path.join(LOCK, 'pid'), 'utf8').trim(); } catch { return 0; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const stale = () => { const p = lockPid(); return p > 0 && !alive(p); };
async function takeLock(pid, owner) {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  for (let said = false; ; await sleep(2000)) {
    try { fs.mkdirSync(LOCK); break; } catch { /* held */ }
    if (stale()) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; }
    if (!said) { process.stderr.write('dq: waiting for the heavy lock someone took outside the queue…\n'); said = true; }
  }
  fs.writeFileSync(path.join(LOCK, 'pid'), String(pid));
  fs.writeFileSync(path.join(LOCK, 'owner'), owner);
}
async function waitLockFree() {
  while (fs.existsSync(LOCK)) { if (stale()) { fs.rmSync(LOCK, { recursive: true, force: true }); break; } await sleep(2000); }
}
function dropLockIf(prefix) {
  try { if (fs.readFileSync(path.join(LOCK, 'owner'), 'utf8').startsWith(prefix)) fs.rmSync(LOCK, { recursive: true, force: true }); } catch { /* not ours or gone */ }
}

async function waitTurn(id, queue) {
  let last = null;
  for (;;) {
    let r;
    try { r = await call('GET', `/q/wait?id=${encodeURIComponent(id)}&ms=20000`); }
    catch (e) { if (e.offline) { await sleep(3000); continue; } throw e; } // the app restarting: it keeps the line
    if (r.gone) die(4, `the ticket for ${queue} was dropped (cancelled on the dashboard).`);
    if (r.granted) return;
    if (r.place !== last) {
      last = r.place;
      const st = await call('GET', '/q/status').catch(() => null);
      const w = st && st.queues.flatMap(q => q.waiting).find(x => x.id === id);
      process.stderr.write(`dq: ${ord(r.place)} for ${queue}${w && w.etaMs != null ? `, turn in ${mins(w.etaMs)}` : ''}\n`);
    }
  }
}

function parseFlags(args) {
  const out = { rest: [] };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--est') out.est = parseEst(args[++i]);
    else if (args[i] === '--label') out.label = args[++i];
    else if (args[i] === '--json') out.json = true;
    else out.rest.push(args[i]);
  }
  return out;
}

async function run(queue, args) {
  const dash = args.indexOf('--');
  if (!queue || dash < 0 || dash === args.length - 1) die(2, 'usage: dq run <queue> [--label "what"] [--est 20m] -- <command…>');
  const f = parseFlags(args.slice(0, dash)), cmd = args.slice(dash + 1);
  const label = f.label || cmd.join(' ').replace(/\S*\//g, '').slice(0, 80);
  const self = SELF_LOCK.test(` ${cmd.join(' ')} `);
  let id = null;
  try {
    const j = await call('POST', '/q/join', { queue, label, pid: process.pid, ppid: process.ppid, mode: 'run', estMs: f.est });
    id = j.id;
    if (j.place > 0) await waitTurn(id, queue);
  } catch (e) {
    if (!e.offline) die(2, e.message);
    if (queue !== 'tests') offline();
    process.stderr.write('dq: the Session Dashboard is not running; using the heavy lock alone.\n');
  }
  const owner = `dq ${id || 'offline'}: ${label}`;
  if (queue === 'tests') { if (self) await waitLockFree(); else await takeLock(process.pid, owner); }
  const letGo = () => { if (queue === 'tests' && !self) dropLockIf(`dq ${id || 'offline'}:`); if (id) return call('POST', '/q/done', { id }).catch(() => {}); };
  const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit' });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => child.kill(sig));
  child.on('error', async e => { await letGo(); die(127, `could not start ${cmd[0]}: ${e.message}`); });
  child.on('exit', async (code, sig) => { await letGo(); process.exit(code ?? (sig ? 128 : 1)); });
}

async function join(queue, args) {
  if (!queue) die(2, 'usage: dq join <queue> ["what"] [--est 20m]');
  const f = parseFlags(args);
  const label = f.label || f.rest.join(' ') || queue;
  let j;
  try { j = await call('POST', '/q/join', { queue, label, pid: process.pid, ppid: process.ppid, mode: 'join', estMs: f.est }); }
  catch (e) { if (e.offline) offline(); die(2, e.message); }
  if (j.place > 0) await waitTurn(j.id, queue);
  if (queue === 'tests') await takeLock(j.watchPid, `dq ${j.id}: ${label}`);
  process.stdout.write(`Your turn for ${queue} (ticket ${j.id}). Let go with: dq done ${queue}\n`);
}

async function done(queue) {
  if (!queue) die(2, 'usage: dq done <queue>');
  let r;
  try { r = await call('POST', '/q/done', { queue, pid: process.pid, ppid: process.ppid }); }
  catch (e) { if (e.offline) offline(); die(2, e.message); }
  if (queue === 'tests') for (const id of r.released) dropLockIf(`dq ${id}:`);
  process.stdout.write(r.released.length ? `Let go of ${queue}.\n` : `Nothing of yours in ${queue}.\n`);
}

async function status(args) {
  const f = parseFlags(args);
  let st;
  try { st = await call('GET', '/q/status'); } catch (e) { if (e.offline) offline(); die(2, e.message); }
  const qs = f.rest[0] ? st.queues.filter(q => q.name === f.rest[0]) : st.queues;
  if (f.json) return process.stdout.write(JSON.stringify({ queues: qs }, null, 1) + '\n');
  if (!qs.length) return process.stdout.write('All queues are free.\n');
  const ago = t => mins(Date.now() - t).replace('~', '');
  for (const q of qs) {
    process.stdout.write(`${q.name}${q.paused ? ' (paused)' : ''}\n`);
    for (const h of q.holders) process.stdout.write(`  holding  ${h.label}  · ${ago(h.since)}${h.long ? '  · running long' : ''}  [${h.id}]\n`);
    for (const w of q.waiting) process.stdout.write(`  ${ord(w.place).padEnd(7)}  ${w.label}${w.etaMs != null ? `  · turn in ${mins(w.etaMs)}` : ''}  [${w.id}]\n`);
  }
}

async function up(id) {
  if (!id) die(2, 'usage: dq up <ticket>');
  try { const r = await call('POST', '/q/move', { id, pid: process.pid }); process.stdout.write(r.moved ? 'Moved up.\n' : 'Not moved: only a lead can move its own team, and not past the holder.\n'); }
  catch (e) { if (e.offline) offline(); die(2, e.message); }
}

const [cmd, queue, ...rest] = process.argv.slice(2);
({ run: () => run(queue, rest), join: () => join(queue, rest), done: () => done(queue), leave: () => done(queue),
   status: () => status([queue, ...rest].filter(x => x != null)), up: () => up(queue) }[cmd] || (() => { process.stdout.write(HELP + '\n'); process.exit(cmd ? 2 : 0); }))()
  .catch(e => die(2, e.message));
