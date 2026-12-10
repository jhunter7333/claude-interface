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
function writeAtomic(file, obj) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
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
const readOpen = () => readDir(OPEN);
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
    const tmp = path.join(dir, `${id}.${process.pid}.tmp`);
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
  const tmp = path.join(dir, 'answered', `${id}.${process.pid}.tmp`);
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
  const item = createItem(OPEN, id => ({
    id, askedAt: Date.now(), topic: f.topic || 'general', question, recommend: f.rec, options: f.option || [],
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
  const item = readOne(OPEN, id);
  if (!item) die(2, `no open question ${id}`);
  const m = me();
  if (!item.askers.some(a => a.sessionId && a.sessionId === m.sessionId)) item.askers.push(m);
  writeAtomic(path.join(OPEN, `${id}.json`), item);
  process.stdout.write(`Joined ${id}. Carry on; the answer reaches you by itself.\n`);
}

function cmdCheck(argv) {
  const words = argv.map(w => w.toLowerCase());
  if (!words.length) die(2, 'check needs some words');
  const hit = d => { const hay = `${d.question} ${d.topic} ${d.recommend}`.toLowerCase(); return words.every(w => hay.includes(w)); };
  const found = [...readOpen().filter(hit).map(d => ['open', d]), ...readAnswered().filter(hit).map(d => ['answered', d])];
  if (!found.length) { process.stdout.write('No match.\n'); return; }
  for (const [state, d] of found) {
    process.stdout.write(`${d.id} [${state}] ${d.question}\n`);
    if (state === 'answered' && d.answer) process.stdout.write(`  answer: ${d.answer.text}${d.answer.rule ? ' (a rule)' : ''}\n`);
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
  items.sort((a, b) => a.askedAt - b.askedAt);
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
  const open = readOne(OPEN, id);
  if (!open) {
    // A rule marking on an item that is already answered updates it in place.
    const done = readOne(ANSWERED, id);
    if (done && f['rule-added'] && !text) {
      done.answer = { ...done.answer, ruleAdded: true };
      writeAtomic(path.join(ANSWERED, `${id}.json`), done);
      process.stdout.write(`Marked ${id} as added to the rulebook.\n`);
      return;
    }
    die(done ? 4 : 2, done ? `${id} is already answered` : `no question ${id}`);
  }
  const code = answerItem(ROOT, id, {
    text, at: Date.now(), via: 'session', rule: !!(f.rule || f['rule-added']), ruleAdded: !!f['rule-added'], undo: !!f.undo, delivered: f.delivered || [],
  });
  if (code === 4) die(4, `${id} is already answered`);
  if (code) die(code, `no open question ${id}`);
  process.stdout.write(`Answered ${id}.\n`);
}


// ---- deliver (a Claude Code hook) ----
// Hook output shapes (Claude Code hooks docs): PostToolUse takes {"hookSpecificOutput":{"hookEventName":"PostToolUse",
// "additionalContext":"…"}}, which lands in the session's context mid-turn; Stop takes {"decision":"block","reason":"…"},
// which keeps the session going with the reason as its next instruction. Exit 0 either way; never fails the session.
// It never loops: an answer is marked delivered to this session before anything is printed, so the next Stop is silent.
function noteFor(d) {
  const a = d.answer;
  const lines = [`The owner answered a question you filed (${d.id}): "${d.question}"`];
  if (a.undo) lines.push(`They overruled what you did: undo what you did, then do this instead: ${a.text}`);
  else lines.push(`Answer: ${a.text}`);
  if (a.rule && !a.ruleAdded) lines.push(`This is a lasting rule: add it to ~/Code/Milkcrate/docs/product-rules.md (right section, replacing any older rule, dated, "owner, Decisions inbox"), then run: decide answer ${d.id} --rule-added`);
  return lines.join('\n');
}
function cmdDeliver() {
  try {
    let input = {};
    try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { /* no usable stdin */ }
    const sid = input && input.session_id, ev = input && input.hook_event_name;
    if (!sid || (ev !== 'PostToolUse' && ev !== 'Stop')) return;
    const mine = readAnswered().filter(d => d.answer && d.answer.via !== 'question-box'
      && (d.askers || []).some(a => a.sessionId === sid) && !(d.answer.delivered || []).includes(sid))
      .sort((a, b) => a.answer.at - b.answer.at);
    if (!mine.length) return;
    for (const d of mine) {
      d.answer.delivered = [...(d.answer.delivered || []), sid];
      writeAtomic(path.join(ANSWERED, `${d.id}.json`), d);
    }
    const text = mine.map(noteFor).join('\n\n');
    process.stdout.write(JSON.stringify(ev === 'Stop'
      ? { decision: 'block', reason: text }
      : { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } }) + '\n');
  } catch { /* a hook never fails the session */ }
}

const cmd = process.argv[2], rest = process.argv.slice(3);
const table = { ask: cmdAsk, log: cmdLog, join: cmdJoin, check: cmdCheck, list: cmdList, answer: cmdAnswer, deliver: cmdDeliver };
if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { process.stdout.write(HELP + '\n'); process.exit(cmd ? 0 : 2); }
if (!table[cmd]) die(2, `unknown command ${cmd}\n${HELP}`);
table[cmd](rest);
