import { describe, test, expect } from 'vitest';
import { reduce, blank, ORDER } from '../../src/main/state';
import type { Session, SourceEvent } from '../../src/shared/types';

const T0 = 1_000_000;
const hook = (event: string, payload: any = {}, at = T0): SourceEvent => ({ kind: 'hook', event, sessionId: 's1', at, payload });
const run = (s: Session, ...evs: SourceEvent[]) => evs.reduce((x, e) => reduce(x, e, ['Test fixer A']), s);
const TRADES = 'Three calls before I build the rest:\n1. Use the shorter wording on the cards?\n2. Retry the import once?\n3. Keep Northwind unticked as a past tie?';
const git = (pushed: boolean): SourceEvent => ({ kind: 'git', sessionId: 's1', at: T0, branch: 'fix/x', diff: { added: 132, removed: 8, files: 6 }, pushed });

describe('reduce', () => {
  test('a prompt means working', () => {
    const s = run(blank('s1', T0), hook('UserPromptSubmit', { prompt: 'go' }));
    expect(s.state).toBe('work');
    expect(s.turnActive).toBe(true);
  });
  test('Stop with numbered questions needs you', () => {
    const s = run(blank('s1', T0), hook('UserPromptSubmit'), hook('Stop', { last_assistant_message: TRADES }));
    expect(s.state).toBe('ask');
    expect(s.askKind).toBe('question');
    expect(s.questions).toHaveLength(3);
    expect(s.turnActive).toBe(false);
  });
  test('finished, pushed, no helpers → ready to close', () => {
    const s = run(blank('s1', T0), git(true), hook('Stop', { last_assistant_message: 'Pushed, 412 tests passed, live on dev.' }));
    expect(s.state).toBe('ready');
    expect(s.checks.every(c => c.ok)).toBe(true);
    expect(s.checks.map(c => c.label)).toEqual(['No open question', 'Helpers stopped', 'Pushed']);
  });
  test('finished statement but not pushed → your turn (Review Focus 1)', () => {
    const s = run(blank('s1', T0), git(false), hook('Stop', { last_assistant_message: 'Pushed, 412 tests passed, live on dev.' }));
    expect(s.state).toBe('idle');
  });
  test('announcing more work without asking → waiting (said it would continue)', () => {
    const s = run(blank('s1', T0), hook('Stop', { last_assistant_message: "Next I'm running the full suite in the cloud." }));
    expect(s.state).toBe('wait');
  });
  test('waiting on another session → waiting on it', () => {
    const s = run(blank('s1', T0), hook('Stop', { last_assistant_message: 'Waiting for the shared test lock, held by Test fixer A.' }));
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toBe('Test fixer A');
  });
  test('silent for over 10 minutes mid-turn → stalled', () => {
    const s = run(blank('s1', T0), hook('PreToolUse', { tool_name: 'Read', tool_input: {} }), { kind: 'tick', at: T0 + 11 * 60_000 });
    expect(s.state).toBe('stall');
  });
  test('idle notification changes nothing; permission prompt needs you', () => {
    const w = run(blank('s1', T0), hook('UserPromptSubmit'));
    expect(run(w, hook('Notification', { notification_type: 'idle_prompt', message: 'idle' })).state).toBe('work');
    const p = run(w, hook('Notification', { notification_type: 'permission_prompt', message: 'Claude needs permission' }));
    expect(p.state).toBe('ask');
    expect(p.status).toBe('Claude needs permission');
  });
  test('since only changes when the state changes', () => {
    const a = run(blank('s1', T0), hook('UserPromptSubmit', {}, T0 + 1000));
    const b = run(a, hook('PreToolUse', { tool_name: 'Read' }, T0 + 5000));
    expect(b.since).toBe(a.since);
  });
  test('helpers count up and down, never below zero', () => {
    const s = run(blank('s1', T0), hook('SubagentStart'), hook('SubagentStart'), hook('SubagentStop'), hook('SubagentStop'), hook('SubagentStop'));
    expect(s.helpers).toBe(0);
  });
  test('phase follows tool calls and transcript usage gives context %', () => {
    const s = run(blank('s1', T0),
      hook('PreToolUse', { tool_name: 'Edit', tool_input: {} }),
      { kind: 'transcript', sessionId: 's1', entry: { t: 'assistant', text: '', tools: [{ name: 'Bash', input: { command: 'git push' } }], usageTokens: 100_000, at: T0 } });
    expect(s.phase).toBe(3);
    expect(s.ctxPct).toBe(50);
  });
  test('status prefers the newest away summary', () => {
    const s = run(blank('s1', T0), { kind: 'transcript', sessionId: 's1', entry: { t: 'away', text: 'Fixing 12 photo tests.', at: T0 } });
    expect(s.status).toBe('Fixing 12 photo tests.');
  });
  test('a transcript branch of HEAD (no repo / detached) is not shown as a branch', () => {
    const s = run(blank('s1', T0), { kind: 'transcript', sessionId: 's1', entry: { t: 'meta', sessionId: 's1', cwd: '/x', gitBranch: 'HEAD', at: T0 } });
    expect(s.branch).toBeNull();
  });
  test('a fresh session with no prompt yet is idle, not working', () => {
    const s = run(blank('s1', T0), hook('SessionStart', { source: 'startup' }));
    expect(s.state).toBe('idle');
    expect(s.status).toBe('Waiting for a first prompt');
  });
  test('a git update does not turn a fresh session (no turn yet) into ready', () => {
    const s = run(blank('s1', T0), hook('SessionStart', { source: 'startup' }), { kind: 'git', sessionId: 's1', at: T0, branch: null, diff: null, pushed: null });
    expect(s.state).toBe('idle');
  });
  test('a statement with no code changes is idle, not ready (review 3)', () => {
    const s = run(blank('s1', T0), hook('UserPromptSubmit'), hook('Stop', { last_assistant_message: "Here's the plan." }));
    expect(s.state).toBe('idle');
  });
  test('the final assistant line read after Stop does not restart the turn (review 4)', () => {
    const s = run(blank('s1', T0), hook('UserPromptSubmit', {}, T0), hook('Stop', { last_assistant_message: 'Done here. Anything else?' }, T0 + 5000),
      { kind: 'transcript', sessionId: 's1', entry: { t: 'assistant', text: 'Done here. Anything else?', tools: [], usageTokens: 1000, at: T0 + 4900 } });
    expect(s.state).toBe('ask');
    expect(s.turnActive).toBe(false);
    expect(s.ctxPct).toBe(1);
  });
  test('ORDER is the board order', () => {
    expect(ORDER).toEqual(['ask', 'stall', 'work', 'wait', 'ready', 'idle']);
  });
});
