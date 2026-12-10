import { describe, test, expect } from 'vitest';
import { parseQuestions, detectWaitingOn, detectUnfinished, phaseFromTool } from '../../src/main/detect';

const trades = `Built 4 of 7 fixes from the re-test.

Three calls before I build the rest:
1. Use the shorter wording on the cards?
2. Retry the import once?
3. Keep Northwind unticked as a past tie?

Reply like "1. yes 2. no 3. keep".`;

const redis = `Almost all of it is one cache: about 1,600 saved pages take roughly 120 MB.

Options. I haven't changed anything.
1. Leave it. Saved pages expire within 3 days.
2. Delete the saved pages on dev now.
3. Keep pages for less time on dev only.

Want me to do 2 or 3?`;

describe('parseQuestions', () => {
  test('numbered question list gives one question per item', () => {
    const q = parseQuestions(trades);
    expect(q).toHaveLength(3);
    expect(q[1].text).toContain('import once');
    expect(q[2].choices).toEqual(['Yes', 'No']);
  });
  test('option list with a closing question gives one question with the options', () => {
    const q = parseQuestions(redis);
    expect(q).toHaveLength(1);
    expect(q[0].choices).toEqual(['Leave it', 'Delete the saved pages on dev now', 'Keep pages for less time on dev only']);
  });
  test('a plain statement gives none', () => {
    expect(parseQuestions('Pushed, 412 tests passed, live on dev.')).toEqual([]);
  });
  test('a final question without options gives one open question', () => {
    const q = parseQuestions('I found the cause.\n\nShould I push it now?');
    expect(q).toEqual([{ text: 'Should I push it now?', choices: [] }]);
  });
  test('inline options become choices', () => {
    const q = parseQuestions('1. Leave it, delete now or keep 1 day?\n2. Push tonight?');
    expect(q[0].choices).toEqual(['Leave it', 'delete now', 'keep 1 day']);
  });
});

describe('detectWaitingOn', () => {
  test('names the session it waits for', () => {
    expect(detectWaitingOn('Waiting for the shared test lock, held by Test fixer A.', ['Test fixer A'])).toBe('Test fixer A');
  });
  test('a lock with no known holder', () => {
    expect(detectWaitingOn('Blocked on the heavy lock until the suite finishes.', [])).toBe('lock');
  });
  test('nothing to wait on', () => {
    expect(detectWaitingOn('All done.', ['Test fixer A'])).toBeNull();
  });
});

describe('detectUnfinished', () => {
  test('announces more work without asking', () => {
    expect(detectUnfinished("Parts combined.\n\nNext I'm running the full suite in the cloud.")).toBe(true);
  });
  test('asking a question is not unfinished', () => {
    expect(detectUnfinished("Next I'm running the full suite in the cloud. Shall I?")).toBe(false);
  });
  test('a finished report is not unfinished', () => {
    expect(detectUnfinished('Pushed and live on dev.')).toBe(false);
  });
});

describe('phaseFromTool', () => {
  test('edits are Build, tests are Test, push is Push', () => {
    expect(phaseFromTool('Edit', {})).toBe(1);
    expect(phaseFromTool('Bash', { command: 'composer test --filter Photo' })).toBe(2);
    expect(phaseFromTool('Bash', { command: 'git push origin x' })).toBe(3);
  });
  test('verify only counts after a push', () => {
    expect(phaseFromTool('Bash', { command: 'curl https://dev.example.com' }, 1)).toBeNull();
    expect(phaseFromTool('Bash', { command: 'curl https://dev.example.com' }, 3)).toBe(4);
  });
  test('reads are no phase', () => {
    expect(phaseFromTool('Read', { file_path: 'x' })).toBeNull();
  });
});

test('a numbered list and question inside a code block are text to copy, not a question (owner 7 Dec)', () => {
  const msg = 'I rewrote both prompts. Copy everything inside each box.\n\n```\nReply to the owner:\n1. What this review will look at.\n2. The steps you will take.\n3. What you need first.\n- For each area: would routing it through the door help?\n```\n\nPaste them when ready.';
  expect(parseQuestions(msg)).toEqual([]);
  expect(parseQuestions('Here is the prompt:\n\n```\nAsk: ready?\n```\n\nShould I send it now?')).toEqual([{ text: 'Should I send it now?', choices: [] }]);
});

test('long open questions get no made-up choices, and markdown marks are dropped (owner 7 Dec)', () => {
  const msg = 'Before I start, two questions:\n\n1. **What should I test?** For example, a backend change, a branch, a PR or a feature you finished in another session. A branch name, commit, PR number or short description is enough.\n2. **Which interface is the new one?** Is it a new screen or flow inside `apps/dashboard`, or something separate, like a native app or a new route? And should I test it locally or on dev?';
  const q = parseQuestions(msg);
  expect(q).toHaveLength(2);
  expect(q.map(x => x.choices)).toEqual([[], []]);
  expect(q[0].text.startsWith('What should I test? For example')).toBe(true);
  expect(q[1].text).toContain('inside apps/dashboard,');
  // A yes/no question still gets Yes / No; short inline options still become choices.
  expect(parseQuestions('1. Should I push it tonight?\n2. Leave it, delete now or keep 1 day?')).toEqual([
    { text: 'Should I push it tonight?', choices: ['Yes', 'No'] },
    { text: 'Leave it, delete now or keep 1 day?', choices: ['Leave it', 'delete now', 'keep 1 day'] },
  ]);
});

test('a plan list far from the question is not its answers; long steps never are (owner 7 Dec)', () => {
  const msg = [
    '2. Steps, in order',
    '1. Make a fresh copy of the backend\'s latest dev code, kept apart from the stale main checkouts',
    '2. Queues first',
    '3. Compare that map with the real waits in part2-results and the speed-lab harness',
    '',
    '4. What you\'ll get, and how long',
    'A report with a summary of up to 10 lines.',
    '',
    '5. What I need from you',
    'Can I pull a few narrow windows with window.py? It\'s read-only. If yes, which sessions are live for me to ask first?',
  ].join('\n');
  expect(parseQuestions(msg)).toEqual([{ text: 'If yes, which sessions are live for me to ask first?', choices: [] }]);
});

test('a short menu right next to its question still gives choices', () => {
  expect(parseQuestions('Which way?\n\n1. Leave it\n2. Delete now\n3. Keep 1 day')[0].choices).toEqual(['Leave it', 'Delete now', 'Keep 1 day']);
  expect(parseQuestions('1. Merge locally\n2. Push and open a PR\n\nWhich option?')[0].choices).toEqual(['Merge locally', 'Push and open a PR']);
});

test('"I\'ll start as soon as X says…" is waiting on X, not idle (owner 8 Dec: Client Corrections)', async () => {
  const { detectWaitingOn } = await import('../../src/main/detect');
  const t = 'Thanks. Both are confirmed.\n\nSo all 12 pre-pilot accounts are set. I\'ll start as soon as acme-repo-29 says dev is free.';
  expect(detectWaitingOn(t, [])).toBe('acme-repo-29');
  expect(detectWaitingOn(t, ['Signup speed review', 'acme-repo-29'])).toBe('acme-repo-29');
  expect(detectWaitingOn('It starts when PARTNERS confirms their A/B test has finished on dev.', ['PARTNERS'])).toBe('PARTNERS');
  expect(detectWaitingOn('I will run it once the cloud suite finishes.', [])).toBe('the cloud suite');
  expect(detectWaitingOn("The report check can't run until about 9:30 pm tonight.", [])).toBe('until about 9:30 pm tonight');
  // The owner is not "another thing": that is its turn being over, asking or done.
  expect(detectWaitingOn("I'll start as soon as you say go.", [])).toBeNull();
  expect(detectWaitingOn('Once you confirm, I will push.', [])).toBeNull();
  expect(detectWaitingOn('All done. Tests pass.', [])).toBeNull();
});

test('"it starts right after their deploy" and "once it lands" wait on the session named in the message (owner 8 Dec)', async () => {
  const { detectWaitingOn } = await import('../../src/main/detect');
  const t = "**What's happening now:** acme-repo-29 is fixing all of them in their own push, as part of their migration and deploy. I'll check their diff once it lands.\n\n**Pre-pilot round:** it starts right after their deploy, with the 12 accounts you confirmed and dev frozen for about 2.5 hours.";
  expect(detectWaitingOn(t, ['acme-repo-29', 'Client Corrections'])).toBe('acme-repo-29');
  // No session named: the thing itself.
  expect(detectWaitingOn('The round starts right after the deploy.', [])).toBe('the deploy');
  // Its own reply to you is not a wait.
  expect(detectWaitingOn("I'll do it right after you reply.", [])).toBeNull();
});

describe('waiting on another session, as Launch Readiness put it (owner 9 Dec: it said Idle)', () => {
  test('"waiting to push once X\'s test ends"', () => {
    expect(detectWaitingOn("Dish ranking is now permanent. That's three local commits, waiting to push once acme-repo-0d's test ends.", [])).toBe("acme-repo-0d's test");
  });
  test('a past-tense report is not a wait', () => {
    expect(detectWaitingOn("I pushed once acme-repo-0d's test ended.", [])).toBeNull();
  });
});

test('"waiting for its message" waits on the session named earlier in the text (owner 9 Dec: showed your turn)', () => {
  const t = 'Client Corrections has gone idle, but it hasn\'t said "all done": it\'s still in the middle of its batch. I\'m still waiting for its "all done" message.';
  expect(detectWaitingOn(t, ['Client Corrections', 'Signup Speed Review'])).toBe('Client Corrections');
  expect(detectWaitingOn('I am waiting for its reply.', ['Client Corrections'])).toBeNull();
});

test('a turn ending "…and moving to the tracker bug:" announces more work', () => {
  expect(detectUnfinished('All pass. Committing option 2 and moving to the tracker bug:')).toBe(true);
  expect(detectUnfinished('Here is what I found:\n\n- one\n- two')).toBe(false);
});
