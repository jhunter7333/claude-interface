import { describe, test, expect } from 'vitest';
import { reduce, blank, ORDER } from '../../src/main/state';
import type { Session, SourceEvent, TranscriptEntry } from '../../src/shared/types';

const T0 = Date.UTC(2026, 11, 6, 8, 0, 0);
const MIN = 60_000;
const hook = (event: string, payload: any = {}, at = T0): SourceEvent => ({ kind: 'hook', event, sessionId: 's1', at, payload });
const tr = (entry: TranscriptEntry): SourceEvent => ({ kind: 'transcript', sessionId: 's1', entry });
const tool = (id: string, name: string, input: any, at = T0): SourceEvent => tr({ t: 'assistant', text: '', tools: [{ id, name, input }], usageTokens: null, at });
const result = (id: string, text: string, at = T0, bgPath?: string): SourceEvent => tr({ t: 'toolResult', toolUseId: id, text, isError: false, at, bgPath });
const notify = (id: string, status: string, at = T0): SourceEvent => tr({ t: 'notify', toolUseId: id, status, at });
const stop = (text: string, at = T0) => hook('Stop', { last_assistant_message: text }, at);
const tick = (at: number): SourceEvent => ({ kind: 'tick', at });
const live = (status: 'busy' | 'idle' | 'shell', at = T0): SourceEvent => ({ kind: 'live', sessionId: 's1', status, name: 'LEAD', at });
const run = (...evs: SourceEvent[]): Session => evs.reduce((x, e) => reduce(x, e, ['LEAD']), blank('s1', T0 - MIN));
const start = hook('UserPromptSubmit', { prompt: 'go' });

describe('states (spec §14)', () => {
  test('order', () => expect(ORDER).toEqual(['ask', 'stall', 'work', 'wait', 'ready', 'idle']));
  test('a statement with no question is idle, not your turn', () => {
    expect(run(start, stop('All three fixes are committed.')).state).toBe('idle');
  });
  test('a question is Needs you', () => {
    expect(run(start, stop('Want me to push it now?')).state).toBe('ask');
  });
  test('SessionStart with no prompt yet is idle', () => {
    const s = run(hook('SessionStart'));
    expect(s.state).toBe('idle');
    expect(s.status).toBe('Waiting for a first prompt');
  });
  test('ScheduleWakeup makes it Waiting with wakes ~HH:MM', () => {
    const s = run(start, tool('w1', 'ScheduleWakeup', { delaySeconds: 1800, reason: 'watching CI' }), stop('Checking back later.'));
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toMatch(/^wakes ~\d{2}:\d{2}$/);
  });
  test('a wake-up already past at turn end is not pending; tick re-decides (RF 3)', () => {
    const s = run(start, tool('w1', 'ScheduleWakeup', { delaySeconds: 60 }), stop('Back soon.', T0 + 5 * MIN));
    expect(s.state).toBe('idle');
    const t = run(start, tool('w1', 'ScheduleWakeup', { delaySeconds: 120 }), stop('Back soon.'), tick(T0 + 3 * MIN));
    expect(t.pending).toEqual([]);
    expect(t.state).toBe('idle');
  });
  test('a background Bash keeps it Waiting until its task-notification completes', () => {
    const evs = [start, tool('b1', 'Bash', { command: 'composer test', description: 'Full suite', run_in_background: true }), result('b1', 'Command running in background', T0, '/tmp/claude-501/x/tasks/b1.output'), stop('Suite is running.')];
    const s = run(...evs);
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toBe('background: Full suite');
    expect(s.pending[0].outputPath).toBe('/tmp/claude-501/x/tasks/b1.output');
    const done = run(...evs, notify('b1', 'completed', T0 + MIN));
    expect(done.pending).toEqual([]);
  });
  test('a repeated or unknown notification changes nothing (RF 1)', () => {
    const s = run(start, stop('Done here.'), notify('nope', 'completed'), notify('nope', 'completed'));
    expect(s.state).toBe('idle');
    expect(s.pending).toEqual([]);
  });
  test('Monitor and background Agent are pending', () => {
    const s = run(start, tool('m1', 'Monitor', { description: 'deploy finishes' }), tool('a1', 'Agent', { description: 'Plan review', subagent_type: 'general-purpose', run_in_background: true }), stop('Both are going.'));
    expect(s.pending.map(p => p.kind)).toEqual(['monitor', 'helper']);
    expect(s.agents).toMatchObject([{ id: 'a1', name: 'Plan review', type: 'general-purpose', background: true, endedAt: null }]);
    expect(s.state).toBe('wait');
  });
  test('a foreground Agent is listed and ends on its tool result', () => {
    const s = run(start, tool('a2', 'Agent', { description: 'Explore code' }), result('a2', 'found it', T0 + MIN));
    expect(s.agents[0]).toMatchObject({ name: 'Explore code', background: false, endedAt: T0 + MIN });
    expect(s.pending).toEqual([]);
  });
  test('"next I\'ll…" with nothing pending is Waiting, then Stalled after 10 quiet minutes', () => {
    const s = run(start, stop("Next I'll run the full suite."));
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toBe('said it would continue');
    expect(run(start, stop("Next I'll run the full suite."), tick(T0 + 11 * MIN)).state).toBe('stall');
  });
  test('waiting for LEAD is Waiting on LEAD', () => {
    const s = run(start, stop('Waiting for LEAD to reopen dev.'));
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toBe('LEAD');
  });
});

describe('tasks, progress, activity', () => {
  test("the active task's doing text is kept, like Claude Code's spinner (owner 7 Dec)", () => {
    const s = run(start, tool('t1', 'TodoWrite', { todos: [{ content: 'Push fix A', status: 'in_progress', activeForm: 'Pushing fix A to development' }, { content: 'B', status: 'pending' }] }));
    expect(s.tasks[0]).toMatchObject({ text: 'Push fix A', doing: 'Pushing fix A to development' });
    const t = run(start, tool('c', 'TaskCreate', { subject: 'Run tests', activeForm: 'Running the tests' }));
    expect(t.tasks[0]).toMatchObject({ text: 'Run tests', doing: 'Running the tests' });
  });

  test('TodoWrite gives tasks and progress', () => {
    const s = run(start, tool('t1', 'TodoWrite', { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'in_progress', activeForm: 'Doing B' }, { content: 'C', status: 'pending' }] }));
    expect(s.tasks.map(t => t.status)).toEqual(['completed', 'in_progress', 'pending']);
    expect(s.progress).toMatchObject({ done: 1, total: 3, label: 'B', source: 'tasks' });
  });
  test('TaskCreate/TaskUpdate number tasks 1, 2… and track status', () => {
    const s = run(start, tool('c1', 'TaskCreate', { subject: 'Write tests' }), tool('c2', 'TaskCreate', { subject: 'Implement' }), tool('u1', 'TaskUpdate', { taskId: '1', status: 'completed' }), tool('u2', 'TaskUpdate', { taskId: '2', status: 'in_progress' }));
    expect(s.tasks).toEqual([{ text: 'Write tests', status: 'completed' }, { text: 'Implement', status: 'in_progress' }]);
    expect(s.progress).toMatchObject({ done: 1, total: 2, label: 'Implement' });
  });
  test('test summaries set lastTest (Pest and Vitest forms)', () => {
    expect(run(start, tool('b', 'Bash', { command: 'composer test' }), result('b', '  Tests:    3 failed, 412 passed (900 assertions)')).lastTest).toEqual({ passed: 412, failed: 3 });
    expect(run(start, tool('b', 'Bash', { command: 'npm test' }), result('b', '      Tests  145 passed (145)')).lastTest).toEqual({ passed: 145, failed: 0 });
  });
  test('a progress line sets progress; tasks win', () => {
    const s = run(start, tool('b', 'Bash', { command: 'python3 journey.py' }), result('b', 'progress 18/40 Run signups\nok'));
    expect(s.progress).toMatchObject({ done: 18, total: 40, label: 'Run signups', source: 'line' });
    const t = run(start, tool('t1', 'TodoWrite', { todos: [{ content: 'A', status: 'pending' }] }), tool('b', 'Bash', { command: 'x' }), result('b', 'progress 18/40 Run'));
    expect(t.progress?.source).toBe('tasks');
  });
  test('activity names the file being edited or the command, cleared at turn end', () => {
    expect(run(start, tool('e', 'Edit', { file_path: '/a/b/LabelResolver.php' })).activity).toBe('editing LabelResolver.php');
    expect(run(start, tool('b', 'Bash', { command: 'git status', description: 'Show working tree status' })).activity).toBe('Show working tree status');
    expect(run(start, tool('e', 'Edit', { file_path: '/a/b/X.php' }), stop('Done.')).activity).toBe('');
  });
  test('SendMessage recipients are counted', () => {
    const s = run(start, tool('m', 'SendMessage', { to: 'LEAD', message: 'x' }), tool('m2', 'SendMessage', { to: 'LEAD', message: 'y' }), tool('m3', 'SendMessage', { to: 'PARTNERS', message: 'z' }));
    expect(s.messaged).toEqual({ LEAD: 2, PARTNERS: 1 });
  });
});

describe('live record (RF 2)', () => {
  test('busy starts a turn', () => {
    const s = run(start, stop('Done.'), live('busy', T0 + MIN));
    expect(s.state).toBe('work');
    expect(s.liveStatus).toBe('busy');
    expect(s.peerName).toBe('LEAD');
  });
  test('shell while idle is Waiting (background job running)', () => {
    const s = run(start, stop('Done.'), live('shell', T0 + MIN));
    expect(s.state).toBe('wait');
    expect(s.waitsOn).toBe('background job running');
  });
  test('idle after a seen Stop keeps the decided state', () => {
    expect(run(start, stop('Want me to push?'), live('idle', T0 + MIN)).state).toBe('ask');
  });
});

test('an idle record clears stale background jobs and monitors (record would say shell)', () => {
  const s = run(start, tool('b1', 'Bash', { command: 'x', run_in_background: true }), tool('m1', 'Monitor', { description: 'd' }), stop('Running.'), live('idle', T0 + MIN));
  expect(s.pending).toEqual([]);
  expect(s.state).toBe('idle');
});

test('a permission prompt keeps Needs you while the record says busy', () => {
  const s = run(start, hook('Notification', { notification_type: 'permission_prompt', message: 'Allow Bash?' }), live('busy', T0 + MIN));
  expect(s.state).toBe('ask');
  expect(s.askKind).toBe('prompt');
});

describe('review fixes', () => {
  const liveAt = (status: 'busy' | 'idle' | 'shell', at: number, statusAt: number): SourceEvent => ({ kind: 'live', sessionId: 's1', status, name: 'LEAD', at, statusAt });
  test('C1: a background helper ends on a notice that carries only its task id', () => {
    const s = run(start, tool('a1', 'Agent', { description: 'Review', run_in_background: true }),
      tr({ t: 'toolResult', toolUseId: 'a1', text: 'launched', isError: false, at: T0, bgId: 'ae96' }), stop('Reviewer is running.'),
      tr({ t: 'notify', taskId: 'ae96', status: 'completed', at: T0 + MIN }));
    expect(s.pending).toEqual([]);
    expect(s.agents[0].endedAt).toBe(T0 + MIN);
    expect(s.state).toBe('idle');
  });
  test('an Esc interrupt marks the session as stopped by Esc; its next turn clears it (owner 10 Dec: sleep mode left it stopped)', () => {
    const s = run(start, tr({ t: 'user', text: '[Request interrupted by user]', at: T0 + 1000 }));
    expect(s.interrupted).toBe(true);
    expect(run(start, tr({ t: 'user', text: '[Request interrupted by user]', at: T0 + 1000 }), hook('UserPromptSubmit', { prompt: 'go on' })).interrupted).toBe(false);
  });
  test('C2: an Esc interrupt ends the turn', () => {
    const s = run(start, tr({ t: 'user', text: '[Request interrupted by user]', at: T0 + 1000 }));
    expect(s.turnActive).toBe(false);
    expect(s.state).not.toBe('work');
  });
  test("a 'shell' record (turn over, a background shell still attached) ends a stale turn like 'idle' (PARTNERS stuck on Working, owner 7 Dec)", () => {
    const s = run(start, liveAt('shell', T0 - 5000, T0 - 5000), liveAt('shell', T0 + 15_000, T0 + 10_000));
    expect(s.turnActive).toBe(false);
    expect(s.state).not.toBe('work');
  });
  test('C2: a record that went idle after the last event ends a turn, even with no status change', () => {
    const s = run(start, liveAt('idle', T0 - 5000, T0 - 5000), liveAt('idle', T0 + 15_000, T0 + 10_000));
    expect(s.turnActive).toBe(false);
  });
  test('C2: a busy reading older than the last Stop is ignored', () => {
    const s = run(start, stop('Want me to push?', T0 + 5000), liveAt('busy', T0 + 6000, T0 + 4000));
    expect(s.state).toBe('ask');
  });
});

describe('Plan 3 data', () => {
  test('owner 10 Dec: a message from another session is not the owner writing', () => {
    const s = run(tr({ t: 'user', text: '<cross-session-message from="x">hi</cross-session-message>', at: T0 }), tr({ t: 'user', text: '<agent-message>hey</agent-message>', at: T0 + 1 }),
      tr({ t: 'user', text: 'Real prompt', at: T0 + 2 }));
    expect(s.firstPrompt).toBe('Real prompt');
  });
  test('first prompt kept; notices and interrupts are not prompts', () => {
    const s = run(tr({ t: 'user', text: '<task-notification><task-id>x</task-id><status>completed</status></task-notification>', at: T0 }),
      tr({ t: 'user', text: 'Build the P9 plan', at: T0 + 1 }), tr({ t: 'user', text: 'and push it', at: T0 + 2 }));
    expect(s.firstPrompt).toBe('Build the P9 plan');
    expect(run(hook('UserPromptSubmit', { prompt: 'From the hook' })).firstPrompt).toBe('From the hook');
  });
  test('the last 3 assistant messages are kept, capped', () => {
    const say = (text: string, at: number) => tr({ t: 'assistant', text, tools: [], usageTokens: null, at });
    const s = run(start, say('one', T0), say('two', T0 + 1), say('three', T0 + 2), say('x'.repeat(3000), T0 + 3));
    expect(s.recentTexts.slice(0, 2)).toEqual(['two', 'three']);
    expect(s.recentTexts[2]).toBe('x'.repeat(3000)); // kept whole now (owner 7 Dec)
    const long = run(start, say('start ' + 'y'.repeat(20_000) + ' Want me to push?', T0));
    expect(long.recentTexts[0].startsWith('start ')).toBe(true);
    expect(long.recentTexts[0].endsWith('Want me to push?')).toBe(true);
    expect(long.recentTexts[0]).toContain('left out by the dashboard');
    expect(long.recentTexts[0].length).toBeLessThan(12_200);
  });
  test('tool calls feed the activity strip by kind, last hour only', () => {
    const s = run(start, tool('a', 'Read', { file_path: '/x' }, T0 - 2 * 3_600_000), tool('b', 'Edit', { file_path: '/x' }, T0),
      tool('c', 'Bash', { command: 'composer test' }, T0 + 1), tool('d', 'Bash', { command: 'git push origin x' }, T0 + 2), tool('e', 'Grep', {}, T0 + 3));
    expect(s.recent.map(r => r.k)).toEqual(['e', 't', 'p', 'r']);
  });
  test('a summary event sets the summary', () => {
    const sum = { about: 'a', headline: 'h', done: [], next: '', needs: '', at: T0, source: 'haiku' as const };
    expect(run({ kind: 'summary', sessionId: 's1', summary: sum, at: T0 }).summary).toEqual(sum);
  });
});

test('idle in Claude Code and silent for over a minute: the turn is over, even if the idle reading looks older than our last event (owner: Working while idle in Ghostty)', () => {
  let s = run(hook('UserPromptSubmit', { prompt: 'go' }));
  expect(s.turnActive).toBe(true);
  s = reduce(s, { kind: 'live', sessionId: 's1', status: 'idle', name: null, statusAt: s.lastEventAt - 5_000, at: s.lastEventAt + 30_000 }, []);
  expect(s.turnActive).toBe(true); // half a minute: could still be a stale reading
  s = reduce(s, { kind: 'live', sessionId: 's1', status: 'idle', name: null, statusAt: s.lastEventAt - 5_000, at: s.lastEventAt + 61_000 }, []);
  expect(s.turnActive).toBe(false);
  expect(s.state).not.toBe('work');
});

describe('background tool calls on an idle session (owner: corrections and skins said Working while idle)', () => {
  const idle = () => reduce(reduce(blank('s1', T0), hook('SessionStart'), []), live('idle', T0 + 1000), []);
  test('a tool hook while the live record says idle does not start a turn', () => {
    const s = reduce(idle(), hook('PreToolUse', { tool_name: 'RemoteTrigger' }, T0 + 5000), []);
    expect(s.state).toBe('idle');
    expect(s.turnActive).toBe(false);
  });
  test("the same while it says 'shell' (turn over, background shells attached): no flipping between Working and Finished (owner 7 Dec)", () => {
    const shell = reduce(reduce(blank('s1', T0), hook('SessionStart'), []), live('shell', T0 + 1000), []);
    const s = reduce(shell, hook('PreToolUse', { tool_name: 'RemoteTrigger' }, T0 + 5000), []);
    expect(s.state).not.toBe('work');
    expect(s.turnActive).toBe(false);
  });
  test('a typed prompt still starts a turn straight away', () => {
    const s = reduce(idle(), hook('UserPromptSubmit', { prompt: 'go' }, T0 + 5000), []);
    expect(s.state).toBe('work');
  });
  test('the live record turning busy starts the turn the tool hook did not', () => {
    const s0 = reduce(idle(), hook('PreToolUse', { tool_name: 'Bash' }, T0 + 5000), []);
    const s = reduce(s0, { kind: 'live', sessionId: 's1', status: 'busy', name: 'LEAD', at: T0 + 9000, statusAt: T0 + 8000 }, []);
    expect(s.state).toBe('work');
  });
  test('without a live record a tool hook still starts a turn, as before', () => {
    const s = reduce(reduce(blank('s1', T0), hook('SessionStart'), []), hook('PreToolUse', { tool_name: 'Bash' }, T0 + 5000), []);
    expect(s.state).toBe('work');
  });
});

describe('answered For you items (owner 7 Dec: answered, card still showed three questions)', () => {
  const sum = { about: '', headline: 'h', now: '', done: [], findings: [], next: '', needs: 'pick one', forYou: ['Pick A or B', 'Say yes to deploy'], due: '', steps: [], finished: null } as any;
  test('a message from the owner after the summary clears its For you list', () => {
    const s = run(start, stop('A or B?', T0 + MIN), { kind: 'summary', sessionId: 's1', summary: sum, at: T0 + 2 * MIN }, hook('UserPromptSubmit', { prompt: 'A' }, T0 + 3 * MIN));
    expect(s.summary?.forYou).toEqual([]);
    expect(s.summary?.needs).toBe('');
    expect(s.summary?.headline).toBe('h');
  });
  test('the same message in the transcript clears it too; a background-task notice does not', () => {
    const base = [start, stop('A or B?', T0 + MIN), { kind: 'summary', sessionId: 's1', summary: sum, at: T0 + 2 * MIN } as SourceEvent];
    expect(run(...base, tr({ t: 'user', text: 'A', at: T0 + 3 * MIN } as any)).summary?.forYou).toEqual([]);
    expect(run(...base, tr({ t: 'user', text: '<task-notification>done</task-notification>', at: T0 + 3 * MIN } as any)).summary?.forYou).toHaveLength(2);
  });
  test('an older message replayed after the summary loaded leaves it alone', () => {
    const s = run({ kind: 'summary', sessionId: 's1', summary: sum, at: T0 + 5 * MIN }, tr({ t: 'user', text: 'old', at: T0 + MIN } as any));
    expect(s.summary?.forYou).toHaveLength(2);
  });
});

test('context: a session past 200k tokens has the 1M window, from then on (owner 7 Dec: meters read 149%)', () => {
  const said = (n: number, at: number) => tr({ t: 'assistant', text: 'x', tools: [], usageTokens: n, at } as any);
  expect(run(start, said(100_000, T0 + 1)).ctxPct).toBe(50);
  const big = run(start, said(100_000, T0 + 1), said(293_000, T0 + 2));
  expect(big.ctxPct).toBe(29);
  expect(run(start, said(293_000, T0 + 1), said(150_000, T0 + 2)).ctxPct).toBe(15);
});

test('testing mode: a background test run is marked live or CI, and its progress lands on it (owner 7 Dec)', () => {
  const s = run(start, tool('b1', 'Bash', { command: './vendor/bin/pest tests/Unit', description: 'Unit tests', run_in_background: true }),
    { kind: 'testProgress', sessionId: 's1', pendingId: 'b1', progress: { done: 63, total: 2400 }, at: T0 + 1 });
  expect(s.pending[0]).toMatchObject({ kind: 'job', test: 'live', progress: { done: 63, total: 2400 } });
  expect(run(start, tool('b2', 'Bash', { command: 'sleep 600', run_in_background: true })).pending[0].test).toBeUndefined();
});

test('a test that logs to its own file keeps the log path, and its now / left status lands on it (owner 9 Dec)', () => {
  const cmd = 'S=/private/tmp/claude-501/s/1/scratchpad; bash $S/dish-live.sh > $S/dish-live.log 2>&1';
  const s = run(start, tool('b1', 'Bash', { command: cmd, description: 'Run the dish ranking live test', run_in_background: true }),
    { kind: 'testStatus', sessionId: 's1', pendingId: 'b1', status: { now: 'Round 1 of 2 done', left: 'Round 2', at: T0 + 1 }, at: T0 + 1 });
  expect(s.pending[0]).toMatchObject({ test: 'live', logPath: '/private/tmp/claude-501/s/1/scratchpad/dish-live.log', status: { now: 'Round 1 of 2 done', left: 'Round 2' } });
});

const ASK = { questions: [
  { question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Red', description: 'Warm' }, { label: 'Blue', description: 'Cool' }] },
  { question: 'Which toppings?', header: 'Toppings', multiSelect: true, options: [{ label: 'Cheese', description: '' }, { label: 'Olives', description: '' }] },
] };

test('a question box (AskUserQuestion) is Waiting on you with its questions on the card; answering clears it (owner 7 Dec)', () => {
  const s = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }));
  expect(s.state).toBe('ask');
  expect(s.askKind).toBe('prompt');
  expect(s.status).toBe('Which colour?');
  expect(s.choice?.questions.map(q => [q.header, q.multi, q.options.map(o => o.label)])).toEqual([['Colour', false, ['Red', 'Blue']], ['Toppings', true, ['Cheese', 'Olives']]]);
  // Busy while the box is open keeps it; the answer (PostToolUse) puts it back to working.
  expect(run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), live('busy', T0 + MIN)).choice).toBeTruthy();
  const a = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), hook('PostToolUse', { tool_name: 'AskUserQuestion' }, T0 + MIN));
  expect(a.state).toBe('work');
  expect(a.choice ?? null).toBeNull();
});

test('a permission prompt for another tool carries no question box (its PreToolUse comes first)', () => {
  const s = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), hook('PreToolUse', { tool_name: 'Bash', tool_input: {} }), hook('Notification', { notification_type: 'permission_prompt', message: 'Allow Bash?' }));
  expect(s.choice ?? null).toBeNull();
  expect(s.status).toBe('Allow Bash?');
});

test('Claude Code\'s own permission notice for the question box keeps the box on the card (owner 7 Dec: it moved to Terminal)', () => {
  const s = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), hook('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use AskUserQuestion' }));
  expect(s.choice).toBeTruthy();
  expect(s.status).toBe(ASK.questions[0].question);
  expect([s.state, s.askKind]).toEqual(['ask', 'prompt']);
  // A different tool after the box closes is a real permission again.
  const b = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), hook('PostToolUse', { tool_name: 'AskUserQuestion' }), hook('PreToolUse', { tool_name: 'Bash', tool_input: {} }), hook('Notification', { notification_type: 'permission_prompt', message: 'Claude needs your permission to use Bash' }));
  expect(b.choice ?? null).toBeNull();
  expect(b.status).toBe('Claude needs your permission to use Bash');
});

test('a background agent finishing while the question box is open keeps the box (7 Dec: plain lost its box)', () => {
  const s = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }),
    tr({ t: 'user', text: '<task-notification><task-id>a1</task-id><status>completed</status></task-notification>', at: T0 + MIN }));
  expect(s.choice).toBeTruthy();
  expect([s.state, s.askKind]).toEqual(['ask', 'prompt']);
});

test('after an app restart the box comes back from the conversation file, and its answer there clears it', () => {
  const asked = tr({ t: 'assistant', text: '', tools: [{ id: 'tu1', name: 'AskUserQuestion', input: ASK }], usageTokens: null, at: T0 });
  const open = run(asked);
  expect(open.choice?.questions[0].question).toBe(ASK.questions[0].question);
  expect([open.state, open.askKind]).toEqual(['ask', 'prompt']);
  const done = run(asked, tr({ t: 'toolResult', toolUseId: 'tu1', text: 'answered', isError: false, at: T0 + MIN }));
  expect(done.choice ?? null).toBeNull();
  // The live hook and the file both report it: picks already made are kept (the box is not replaced).
  const both = run(hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }, T0), tr({ t: 'assistant', text: '', tools: [{ id: 'tu1', name: 'AskUserQuestion', input: ASK }], usageTokens: null, at: T0 + 5 }));
  expect(both.choice?.at).toBe(T0);
});

test("an Idle session whose fresh summary says what it waits for shows Waiting (owner 9 Dec: Launch Readiness said Idle)", () => {
  const idle = { ...blank('lr', 0), state: 'idle' as const, since: 1000, lastEventAt: 1000, lastText: 'Three local commits are ready.', turnActive: false };
  const sum = { about: '', headline: '', done: [], next: "Push after acme-repo-0d's test ends, then clean up.", needs: '', at: 2000, source: 'haiku' as const };
  const s = reduce(reduce(idle, { kind: 'summary', summary: sum, at: 2000 } as any, []), { kind: 'tick', at: 3000 } as any, []);
  expect(s.state).toBe('wait');
  expect(s.waitsOn).toBe("acme-repo-0d's test");
  // A summary from before this quiet spell is out of date and never moves it.
  const old = reduce(reduce(idle, { kind: 'summary', summary: { ...sum, at: 500 }, at: 500 } as any, []), { kind: 'tick', at: 3000 } as any, []);
  expect(old.state).toBe('idle');
});

test("Claude Code's own background RemoteTrigger checks while a question box is open keep the box (9 Dec: Client Corrections went back to Working)", () => {
  const rt = (ev: string, at: number) => hook(ev, { tool_name: 'RemoteTrigger', tool_input: {} }, at);
  const s = run(start, hook('PreToolUse', { tool_name: 'AskUserQuestion', tool_input: ASK }), live('busy', T0 + 1000),
    rt('PreToolUse', T0 + 2 * MIN), rt('PostToolUse', T0 + 2 * MIN + 400), live('busy', T0 + 2 * MIN + 5000));
  expect([s.state, s.askKind]).toEqual(['ask', 'prompt']);
  expect(s.choice).toBeTruthy();
  // The same for a permission prompt.
  const p = run(start, hook('PreToolUse', { tool_name: 'Bash', tool_input: {} }), hook('Notification', { notification_type: 'permission_prompt', message: 'Allow Bash?' }), rt('PreToolUse', T0 + MIN));
  expect([p.state, p.askKind]).toEqual(['ask', 'prompt']);
});
