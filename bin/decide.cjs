#!/usr/bin/env node
// decide: file, find and answer owner questions (owner 10 Dec 2026).
// Plain Node, no dependencies. Store: ~/.claude/decisions/{open,answered}/<id>.json (DECIDE_DIR overrides the root).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { execFileSync } = require('child_process');

const HELP = `decide: ask the owner without stopping work, and check what they already said.

  decide ask "<question>" --rec "<answer>" [--option "<text>"]… [--topic <word>] [--why "<text>"] [--cost "<text>"]
             [--undo "<text>"] [--lasting] (--went-ahead | --skipped)
  decide log "<question>" "<answer>" [--topic <word>] [--rule]     record a question-box answer
  decide join <id>                                                 you ask the same thing as an open question
  decide check <words…>                                            is it already open or answered?
  decide list [--open | --answered | --rules-pending] [--json]
  decide answer <id> "<text>" [--rule] [--rule-added] [--undo] [--delivered "<sessionId>"]…
  decide deliver                                                   (hook) hand answers to the asking session

Blocking questions go in your question box, not here.`;

const HOME = os.homedir();
const ROOT = process.env.DECIDE_DIR || path.join(HOME, '.claude/decisions');
const NAMES = process.env.DECIDE_NAMES || path.join(HOME, '.claude/dash-sessions.json');
const OPEN = path.join(ROOT, 'open'), ANSWERED = path.join(ROOT, 'answered');

const die = (code, msg) => { process.stderr.write(`decide: ${msg}\n`); process.exit(code); };

// ---- store ----
const uniq = () => `${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
function writeAtomic(file, obj) {
  const tmp = `${file}.${uniq()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}
const sleepMs = ms => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* */ } };
// A short per-item lock (mkdir is atomic). Waits up to ~3 s; a lock older than 10 s is a dead holder's and is broken.
function withLock(id, fn) {
  const dir = path.join(ROOT, '.locks');
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, id);
  const end = Date.now() + 3000;
  for (;;) {
    try { fs.mkdirSync(lock); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmdirSync(lock); continue; } } catch { /* gone: retry */ }
      if (Date.now() > end) throw new Error(`${id} is busy`);
      sleepMs(25);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(lock); } catch { /* */ } }
}
function readDir(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try {
      const d = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      if (d && typeof d === 'object' && typeof d.id === 'string' && typeof d.question === 'string') out.push(d);
    } catch { /* unparsable: skipped */ }
  }
  return out;
}
// An id that is also answered is answered: a leftover open copy is dropped.
const readOpen = () => readDir(OPEN).filter(d => {
  if (!fs.existsSync(path.join(ANSWERED, `${d.id}.json`))) return true;
  try { fs.unlinkSync(path.join(OPEN, `${d.id}.json`)); } catch { /* */ }
  return false;
});
const readAnswered = () => readDir(ANSWERED);
function readOne(dir, id) { try { return JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8')); } catch { return null; } }

function newId(now = new Date()) {
  const p = n => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}`;
  return `${stamp}-${crypto.randomBytes(2).toString('hex')}`;
}
// Exclusive create: tmp file, then a hard link that fails if the id is taken, so two askers never share an id.
function createItem(dir, make) {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 50; i++) {
    const id = newId();
    if (fs.existsSync(path.join(OPEN, `${id}.json`)) || fs.existsSync(path.join(ANSWERED, `${id}.json`))) continue;
    const item = make(id);
    const tmp = path.join(dir, `${id}.${uniq()}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(item, null, 2));
    try { fs.linkSync(tmp, path.join(dir, `${id}.json`)); fs.unlinkSync(tmp); return item; }
    catch (e) { try { fs.unlinkSync(tmp); } catch { /* */ } if (e.code !== 'EEXIST') throw e; }
  }
  die(1, 'could not find a free id');
}

// The one place an answer is written. The first answer wins: the hard link fails if answered/<id>.json exists.
// Returns 0 ok, 2 unknown id, 4 already answered.
function answerItem(dir, id, answer) {
  const item = readOne(path.join(dir, 'open'), id);
  if (!item) return fs.existsSync(path.join(dir, 'answered', `${id}.json`)) ? 4 : 2;
  fs.mkdirSync(path.join(dir, 'answered'), { recursive: true });
  const tmp = path.join(dir, 'answered', `${id}.${uniq()}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify({ ...item, answer }, null, 2));
  try { fs.linkSync(tmp, path.join(dir, 'answered', `${id}.json`)); }
  catch (e) { try { fs.unlinkSync(tmp); } catch { /* */ } if (e.code === 'EEXIST') return 4; throw e; }
  try { fs.unlinkSync(tmp); } catch { /* */ }
  try { fs.unlinkSync(path.join(dir, 'open', `${id}.json`)); } catch { /* */ }
  return 0;
}

// ---- who ----
function branchOf(cwd) {
  try { return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).trim() || null; } catch { return null; }
}
const me = () => ({ sessionId: process.env.CLAUDE_CODE_SESSION_ID || null, cwd: process.cwd(), branch: branchOf(process.cwd()), at: Date.now() });
function names() { try { return JSON.parse(fs.readFileSync(NAMES, 'utf8')) || {}; } catch { return {}; } }
function askedBy(d, nm) {
  const out = [];
  for (const a of d.askers || []) {
    const n = a.sessionId && nm[a.sessionId] && nm[a.sessionId].name;
    const label = n || `${path.basename(a.cwd || '') || 'session'}${a.branch ? ` (${a.branch})` : ''}`;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

// ---- args ----
function parse(argv, { bool = [], multi = [] } = {}) {
  const pos = [], f = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (bool.includes(k)) f[k] = true;
      else {
        if (i + 1 >= argv.length) die(2, `--${k} needs a value`);
        const v = argv[++i];
        if (multi.includes(k)) (f[k] = f[k] || []).push(v); else f[k] = v;
      }
    } else pos.push(a);
  }
  return { pos, f };
}

// ---- commands ----
function cmdAsk(argv) {
  if (argv.includes('--blocking')) die(2, 'Blocking questions go in your question box; after the answer run: decide log "<question>" "<answer>"');
  const { pos, f } = parse(argv, { bool: ['lasting', 'went-ahead', 'skipped'], multi: ['option'] });
  const question = pos.join(' ').trim();
  if (!question) die(2, 'ask needs the question');
  if (!f.rec) die(2, 'ask needs --rec "<your recommendation>"');
  if (!!f['went-ahead'] === !!f.skipped) die(2, 'ask needs exactly one of --went-ahead, --skipped');
  const options = [...(f.option || [])];
  const key = t => String(t).trim().toLowerCase();
  const label = t => key(String(t).replace(/\s+\(.*$/, ''));
  if (options.length && !options.some(o => key(o) === key(f.rec) || label(o) === key(f.rec) || label(o) === label(f.rec))) options.unshift(f.rec);
  const item = createItem(OPEN, id => ({
    id, askedAt: Date.now(), topic: f.topic || 'general', question, recommend: f.rec, options,
    ...(f.why ? { why: f.why } : {}), ...(f.cost ? { cost: f.cost } : {}), ...(f.undo ? { undo: f.undo } : {}),
    lasting: !!f.lasting, action: f['went-ahead'] ? 'went-ahead' : 'skipped', askers: [me()],
  }));
  process.stdout.write(`id: ${item.id}\nFiled. Carry on; the owner answers in the app, on the phone or in the Decisions session.\n`);
}

function cmdLog(argv) {
  const { pos, f } = parse(argv, { bool: ['rule'] });
  if (pos.length < 2) die(2, 'log needs "<question>" "<answer>"');
  const [question, answer] = pos;
  const now = Date.now();
  const item = createItem(ANSWERED, id => ({
    id, askedAt: now, topic: f.topic || 'general', question, recommend: answer, options: [], lasting: !!f.rule,
    action: 'logged', askers: [me()],
    answer: { text: answer, at: now, via: 'question-box', rule: !!f.rule, ruleAdded: false, undo: false, delivered: [] },
  }));
  process.stdout.write(`id: ${item.id}\nLogged.\n`);
}

function cmdJoin(argv) {
  const id = argv[0];
  if (!id) die(2, 'join needs an id');
  const m = me();
  let out;
  try {
    out = withLock(id, () => {
      const add = item => { if (!item.askers.some(a => a.sessionId && a.sessionId === m.sessionId)) item.askers.push(m); };
      // Open only while open/<id>.json still exists (and is not also answered): inside the lock, so an answer can't slip past.
      const open = readOne(OPEN, id), done = readOne(ANSWERED, id);
      if (open && !done) { add(open); writeAtomic(path.join(OPEN, `${id}.json`), open); return `Joined ${id}. Carry on; the answer reaches you by itself.\n`; }
      if (done) {
        add(done); writeAtomic(path.join(ANSWERED, `${id}.json`), done);
        const a = done.answer;
        return `${id} was answered while you were joining. Answer: ${a ? a.text : '(none)'}${a && a.undo ? ' (the owner overruled the went-ahead option)' : ''}\n`;
      }
      return null;
    });
  } catch (e) { die(1, e.message); }
  if (out === null) die(2, `no open question ${id}`);
  process.stdout.write(out);
}

const STOP = new Set(['the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was', 'one', 'our', 'out', 'has', 'how', 'its', 'who', 'did', 'does', 'this', 'that', 'with', 'from', 'have', 'what', 'when', 'which', 'should', 'would', 'could', 'there', 'their', 'about', 'into', 'than', 'then', 'them', 'will', 'your', 'any', 'use', 'too']);
const tokens = t => [...new Set(String(t).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w)))];
const ageText = ms => { const h = Math.round(ms / 3600000); return h < 1 ? `${Math.max(0, Math.round(ms / 60000))}m` : h < 48 ? `${h}h` : `${Math.round(h / 24)}d`; };
function cmdCheck(argv) {
  const words = tokens(argv.join(' '));
  if (!words.length) die(2, 'check needs some words');
  const nm = names(), now = Date.now();
  const score = d => {
    const hay = [d.question, d.topic, d.recommend, ...(d.options || []), d.why || '', d.answer ? d.answer.text : ''].join(' ').toLowerCase();
    return words.filter(w => hay.includes(w)).length / words.length;
  };
  const found = [...readOpen().map(d => ['open', d]), ...readAnswered().map(d => ['answered', d])]
    .map(([st, d]) => [st, d, score(d)]).filter(x => x[2] >= 0.6).sort((a, b) => b[2] - a[2] || b[1].askedAt - a[1].askedAt);
  if (!found.length) { process.stdout.write('No match.\n'); return; }
  for (const [state, d] of found) {
    const who = askedBy(d, nm).join(', ') || 'unknown';
    process.stdout.write(`${d.id} [${state}] ${d.question}\n  asked ${ageText(now - d.askedAt)} ago by ${who}\n`);
    if (state === 'answered' && d.answer) process.stdout.write(`  answer: ${d.answer.text}${d.answer.rule ? ' (a rule)' : ''}${d.answer.at ? ` (${ageText(now - d.answer.at)} ago)` : ''}\n`);
    else process.stdout.write(`  recommended: ${d.recommend}. Run: decide join ${d.id}\n`);
  }
}

function cmdList(argv) {
  const { f } = parse(argv, { bool: ['open', 'answered', 'rules-pending', 'json'] });
  const nm = names(), now = Date.now();
  let items;
  if (f['rules-pending']) items = readAnswered().filter(d => d.answer && d.answer.rule && !d.answer.ruleAdded);
  else if (f.open) items = readOpen();
  else if (f.answered) items = readAnswered();
  else items = [...readOpen(), ...readAnswered()];
  // Display order, the same as the app and the phone: went ahead first, then skipped, oldest first in each; answered after.
  const rank = d => (d.answer ? 3 : d.action === 'went-ahead' ? 0 : d.action === 'skipped' ? 1 : 2);
  items.sort((a, b) => rank(a) - rank(b) || a.askedAt - b.askedAt);
  const rows = items.map(d => ({ ...d, askedBy: askedBy(d, nm), ageHours: Math.round(((now - d.askedAt) / 3600000) * 10) / 10 }));
  if (f.json) { process.stdout.write(JSON.stringify(rows, null, 2) + '\n'); return; }
  if (!rows.length) { process.stdout.write('Nothing.\n'); return; }
  rows.forEach((d, i) => {
    process.stdout.write(`${i + 1}. [${d.id}] ${d.question}\n   ${d.action}; recommends: ${d.recommend}; asked by ${d.askedBy.join(', ')}; ${d.ageHours}h ago\n`);
    if (d.answer) process.stdout.write(`   answer: ${d.answer.text}${d.answer.rule ? (d.answer.ruleAdded ? ' (rule added)' : ' (rule pending)') : ''}\n`);
  });
}

function cmdAnswer(argv) {
  const { pos, f } = parse(argv, { bool: ['rule', 'rule-added', 'undo'], multi: ['delivered'] });
  const [id, ...rest] = pos;
  const text = rest.join(' ').trim();
  if (!id) die(2, 'answer needs an id');
  if (!text && !f['rule-added']) die(2, 'answer needs the answer text');
  let res;
  try {
    res = withLock(id, () => {
      const open = readOne(OPEN, id), done = readOne(ANSWERED, id);
      if (!open || done) {
        // A rule marking or a delivery note on an item that is already answered updates it in place (re-read inside the lock).
        if (done && !text && (f['rule-added'] || (f.delivered || []).length)) {
          done.answer = { ...done.answer, ...(f['rule-added'] ? { ruleAdded: true } : {}), delivered: [...new Set([...(done.answer.delivered || []), ...(f.delivered || [])])] };
          writeAtomic(path.join(ANSWERED, `${id}.json`), done);
          return { msg: f['rule-added'] ? `Marked ${id} as added to the rulebook.\n` : `Noted delivery for ${id}.\n` };
        }
        return { code: done ? 4 : 2, msg: done ? `${id} is already answered` : `no question ${id}` };
      }
      const code = answerItem(ROOT, id, {
        text, at: Date.now(), via: 'session', rule: !!(f.rule || f['rule-added']), ruleAdded: !!f['rule-added'], undo: !!f.undo, delivered: f.delivered || [],
      });
      return code ? { code, msg: code === 4 ? `${id} is already answered` : `no open question ${id}` } : { msg: `Answered ${id}.\n` };
    });
  } catch (e) { die(1, e.message); }
  if (res.code) die(res.code, res.msg);
  process.stdout.write(res.msg);
}


// ---- deliver (a Claude Code hook) ----
// Hook output shapes (Claude Code hooks docs): PostToolUse and UserPromptSubmit take {"hookSpecificOutput":{"hookEventName":
// "<event>","additionalContext":"…"}}, which lands in the session's context; Stop takes {"decision":"block","reason":"…"},
// which keeps the session going with the reason as its next instruction. Exit 0 either way; never fails the session.
// An answer is claimed per session with an exclusive marker first, so two hooks at once never hand it over twice.

/** Same test as asksOwner in src/renderer/status.ts (a test keeps them equal). */
function asksOwner(text) {
  const last = (text || '').trim().split(/\n\s*\n/).pop().trim();
  return /\?["”’)]*$/.test(last) || /\b(say go|give me the go|your call|which (one|would you)|do you want me to)\b/i.test(last);
}
function lastAssistantText(file) {
  try {
    const st = fs.statSync(file), len = Math.min(st.size, 400000), fd = fs.openSync(file, 'r'), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      let r; try { r = JSON.parse(lines[i]); } catch { continue; }
      if (!r || r.type !== 'assistant' || !r.message) continue;
      const c = r.message.content;
      const t = typeof c === 'string' ? c : (c || []).filter(b => b && b.type === 'text').map(b => b.text).join('\n');
      if (t.trim()) return t;
    }
  } catch { /* none */ }
  return '';
}

function noteFor(d, sid) {
  const a = d.answer;
  const first = !!(d.askers && d.askers[0] && d.askers[0].sessionId === sid);
  const wentAhead = d.action === 'went-ahead' && first;
  const lines = [`The owner answered a question you filed (${d.id}): "${d.question}"`];
  if (wentAhead) lines.push(`You went ahead with: ${d.recommend}. To undo it: ${d.undo || 'not recorded'}.`);
  if (a.undo && wentAhead) {
    lines.push(`They overruled what you did: undo what you did, then do this instead: ${a.text}`);
    lines.push('If what you did is already pushed, promoted, or others built on it, ask the owner in your question box before undoing.');
  } else lines.push(`Answer: ${a.text}`);
  if (first && a.rule && !a.ruleAdded) lines.push(`This is a lasting rule: add it to ~/Code/Milkcrate/docs/product-rules.md (right section, replacing any older rule, dated, "owner, Decisions inbox"), then run: decide answer ${d.id} --rule-added`);
  return lines.join('\n');
}
const DELIVER_DAYS = 14;
function recentNames() {
  const c = new Date(Date.now() - DELIVER_DAYS * 86400000), p = n => String(n).padStart(2, '0');
  const from = `${c.getFullYear()}${p(c.getMonth() + 1)}${p(c.getDate())}`;
  let names = [];
  try { names = fs.readdirSync(ANSWERED); } catch { return []; }
  return names.filter(n => n.endsWith('.json') && /^\d{8}/.test(n) && n.slice(0, 8) >= from);
}
function cmdDeliver() {
  try {
    let input = {};
    try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* no usable stdin */ }
    const sid = input && input.session_id, ev = input && input.hook_event_name;
    if (!sid || !['PostToolUse', 'Stop', 'UserPromptSubmit'].includes(ev)) return;
    // Calls no model reads: a subagent's tool calls carry the parent's session id; a mod's own call has a plugin tool id.
    if (input.agent_id) return;
    if (typeof input.tool_use_id === 'string' && input.tool_use_id.startsWith('toolu_plugin_')) return;
    if (ev === 'Stop') {
      if (input.stop_hook_active) return;
      const text = typeof input.last_assistant_message === 'string' ? input.last_assistant_message : (input.transcript_path ? lastAssistantText(input.transcript_path) : '');
      if (asksOwner(text)) return; // the owner is about to answer; the next prompt or tool call hands it over
    }
    const mine = [];
    for (const n of recentNames()) {
      let d; try { d = JSON.parse(fs.readFileSync(path.join(ANSWERED, n), 'utf8')); } catch { continue; }
      if (d && d.answer && d.answer.via !== 'question-box' && (d.askers || []).some(a => a.sessionId === sid) && !(d.answer.delivered || []).includes(sid)) mine.push(d);
    }
    mine.sort((a, b) => a.answer.at - b.answer.at);
    const claimDir = path.join(ANSWERED, '.delivered');
    const won = [];
    for (const d of mine) {
      try { fs.mkdirSync(claimDir, { recursive: true }); fs.writeFileSync(path.join(claimDir, `${d.id}.${sid}`), String(Date.now()), { flag: 'wx' }); won.push(d); }
      catch (e) { if (e.code !== 'EEXIST') throw e; /* lost the race: the other hook prints it */ }
    }
    if (!won.length) return;
    const text = won.map(d => noteFor(d, sid)).join('\n\n');
    process.stdout.write(JSON.stringify(ev === 'Stop'
      ? { decision: 'block', reason: text }
      : { hookSpecificOutput: { hookEventName: ev, additionalContext: text } }) + '\n');
    for (const d of won) {
      try { withLock(d.id, () => { const cur = readOne(ANSWERED, d.id) || d; cur.answer.delivered = [...new Set([...(cur.answer.delivered || []), sid])]; writeAtomic(path.join(ANSWERED, `${d.id}.json`), cur); }); } catch { /* the marker still stops a repeat */ }
    }
  } catch (e) { try { fs.appendFileSync(path.join(ROOT, 'deliver.log'), `${new Date().toISOString()} deliver error: ${e && e.message}\n`); } catch { /* */ } }
}

const cmd = process.argv[2], rest = process.argv.slice(3);
const table = { ask: cmdAsk, log: cmdLog, join: cmdJoin, check: cmdCheck, list: cmdList, answer: cmdAnswer, deliver: cmdDeliver };
if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP + '\n'); process.exit(cmd ? 0 : 2); }
if (!table[cmd]) die(2, `unknown command ${cmd}\n${HELP}`);
table[cmd](rest);
