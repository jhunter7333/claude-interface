import { describe, test, expect } from 'vitest';
import { readFileSync, writeFileSync, appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLine, Tail, readRecent } from '../../src/main/transcript';

const lines = readFileSync('tests/fixtures/basic.jsonl', 'utf8').trim().split('\n');
const kinds = (l: string) => parseLine(l).map(e => e.t);

describe('parseLine', () => {
  test('ai-title gives a title', () => {
    expect(parseLine(lines[0])).toEqual([{ t: 'title', title: 'Fix photo tests', at: 0 }]);
  });
  test('typed prompt gives meta + user', () => {
    const e = parseLine(lines[1]);
    expect(e[0]).toMatchObject({ t: 'meta', sessionId: 'sess-1', cwd: '/tmp/proj', gitBranch: 'feat/x', entrypoint: 'cli' });
    expect(e[1]).toMatchObject({ t: 'user', text: 'please fix the photo tests' });
  });
  test('assistant gives text, tools and the usage sum', () => {
    const a = parseLine(lines[2]).find(e => e.t === 'assistant') as any;
    expect(a.text).toBe('Looking now.');
    expect(a.tools).toEqual([{ id: 'tu1', name: 'Bash', input: { command: 'composer test --filter Photo' } }]);
    expect(a.usageTokens).toBe(10 + 1000 + 49000);
  });
  test('tool result is not a typed prompt', () => {
    const r = parseLine(lines[3]).find(e => e.t === 'toolResult') as any;
    expect(r).toMatchObject({ text: 'Tests: 9 passed, 3 failed', isError: true });
    expect(kinds(lines[3])).not.toContain('user');
  });
  test('meta reminders and sidechain lines are skipped', () => {
    expect(kinds(lines[4])).not.toContain('user');
    expect(kinds(lines[5])).toEqual([]);
  });
  test('away summary and turn end', () => {
    expect(parseLine(lines[6]).find(e => e.t === 'away')).toMatchObject({ text: 'Fixing 12 photo tests; 9 pass so far.' });
    expect(kinds(lines[8])).toContain('turnEnd');
  });
  test('bad line gives nothing', () => {
    expect(parseLine('{bad')).toEqual([]);
    expect(parseLine('')).toEqual([]);
  });
});

describe('Tail', () => {
  test('returns only new entries and holds back a torn line', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tail-'));
    const p = join(dir, 't.jsonl');
    writeFileSync(p, lines.slice(0, 2).join('\n') + '\n');
    const tail = new Tail(p);
    expect((await tail.read()).some(e => e.t === 'user')).toBe(true);
    appendFileSync(p, lines[2].slice(0, 50));
    expect(await tail.read()).toEqual([]);
    appendFileSync(p, lines[2].slice(50) + '\n' + lines[6] + '\n');
    const got = (await tail.read()).map(e => e.t);
    expect(got).toContain('assistant');
    expect(got).toContain('away');
  });
});

describe('readRecent', () => {
  test('reads only the tail of a huge file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'big-'));
    const p = join(dir, 'big.jsonl');
    const pad = JSON.stringify({ type: 'progress', data: 'x'.repeat(1000) }) + '\n';
    writeFileSync(p, pad.repeat(25_000) + lines.join('\n') + '\n'); // ~25 MB
    const stats = { bytes: 0 };
    const got = await readRecent(p, 2_000_000, stats);
    expect(got.some(e => e.t === 'away')).toBe(true);
    expect(stats.bytes).toBeGreaterThan(0);
    expect(stats.bytes).toBeLessThanOrEqual(2_000_000);
  });
  test('torn final line is ignored', async () => {
    const got = await readRecent('tests/fixtures/torn.jsonl');
    expect(got.some(e => e.t === 'assistant')).toBe(true);
    expect(got.some(e => e.t === 'toolResult')).toBe(false);
  });
});

test('task notifications, tool ids and background output paths (Plan 2)', () => {
  const n = parseLine(JSON.stringify({ type: 'user', message: { role: 'user', content: '<task-notification>\n<task-id>x</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n<status>completed</status>\n</task-notification>' } }));
  expect(n.map(e => e.t)).toEqual(['user', 'notify']);
  expect(n[1]).toMatchObject({ toolUseId: 'toolu_1', status: 'completed' });
  const a = parseLine(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_2', name: 'Bash', input: {} }] } }));
  expect((a[0] as any).tools[0].id).toBe('toolu_2');
  const r = parseLine(JSON.stringify({ type: 'user', toolUseResult: { backgroundOutputPath: '/tmp/claude-501/t/b.output' }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_2', content: 'running' }] } }));
  expect(r[0]).toMatchObject({ t: 'toolResult', bgPath: '/tmp/claude-501/t/b.output' });
});

test('review C1: notices as attachment lines and by task id; background ids kept', () => {
  const att = parseLine(JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', prompt: '<task-notification>\n<task-id>bj1</task-id>\n<tool-use-id>toolu_9</tool-use-id>\n<status>completed</status>\n</task-notification>' } }));
  expect(att).toEqual([{ t: 'notify', toolUseId: 'toolu_9', taskId: 'bj1', status: 'completed', at: 0 }]);
  const tid = parseLine(JSON.stringify({ type: 'user', message: { content: '<task-notification>\n<task-id>ae96</task-id>\n<status>completed</status>\n</task-notification>' } }));
  expect(tid[1]).toMatchObject({ t: 'notify', taskId: 'ae96', status: 'completed' });
  const r = parseLine(JSON.stringify({ type: 'user', toolUseResult: { isAsync: true, agentId: 'ae96' }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_3', content: 'launched' }] } }));
  expect(r[0]).toMatchObject({ bgId: 'ae96' });
});

test('a message typed while the session works (a queued command) is the owner\'s message too (owner 7 Dec: messages missing)', () => {
  const line = JSON.stringify({ type: 'attachment', sessionId: 's', cwd: '/p', timestamp: '2026-12-07T01:27:38.460Z', attachment: { type: 'queued_command', prompt: 'make working violet', commandMode: 'prompt', origin: { kind: 'human' } } });
  expect(parseLine(line).filter(e => e.t === 'user')).toEqual([{ t: 'user', text: 'make working violet', at: Date.parse('2026-12-07T01:27:38.460Z') }]);
  const bot = JSON.stringify({ type: 'attachment', timestamp: '2026-12-07T01:27:38.460Z', attachment: { type: 'queued_command', prompt: '<task-notification>x</task-notification>', origin: { kind: 'task' } } });
  expect(parseLine(bot).filter(e => e.t === 'user')).toEqual([]);
});

test('a reply Claude Code shows as a summary (saved as thinking text) is read like any reply; hidden reasoning, saved empty, is not (owner 10 Dec: missed replies)', () => {
  const line = (content: any[]) => JSON.stringify({ type: 'assistant', sessionId: 's', cwd: '/p', timestamp: '2026-12-10T09:00:00Z', message: { role: 'assistant', content } });
  const [, a] = parseLine(line([{ type: 'thinking', thinking: 'Remaining work: the services page, publicist cards and a dev push.\n\n', signature: 'x' }, { type: 'tool_use', id: 't1', name: 'Bash', input: {} }]));
  expect((a as any).text).toBe('Remaining work: the services page, publicist cards and a dev push.');
  const [, b] = parseLine(line([{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'Done.' }]));
  expect((b as any).text).toBe('Done.');
  const [, c] = parseLine(line([{ type: 'thinking', thinking: 'x'.repeat(2000), signature: 'x' }]));
  expect((c as any).text).toBe(''); // long reasoning, if it is ever saved, stays out
});

test('each reply carries its cost weight: cache reads cheap, writes and output dear', () => {
  const l = JSON.stringify({ type: 'assistant', sessionId: 's', cwd: '/p', timestamp: '2026-12-10T09:00:00Z', message: { role: 'assistant', content: [{ type: 'text', text: 'Hi' }], usage: { input_tokens: 100, cache_read_input_tokens: 10_000, cache_creation_input_tokens: 400, output_tokens: 50 } } });
  expect((parseLine(l)[1] as any).cost).toBe(100 + 1000 + 500 + 250);
});
