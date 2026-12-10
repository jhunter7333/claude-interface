import { test, expect } from 'vitest';
import { classifyTest, readProgress, testLogOf, buildTestPrompt, parseTestStatus } from '../../src/main/testing';

test('background jobs are told apart: live tests, CI, or neither (owner 7 Dec)', () => {
  expect(classifyTest('~/Developer/speed-lab/lab/build/tlock.sh ~/wt ./vendor/bin/pest tests/Feature/Architecture', 'Run architecture tests')).toBe('live');
  expect(classifyTest('npx vitest run', '')).toBe('live');
  expect(classifyTest('python3 journey.py --handle x', 'Signup journey')).toBe('live');
  expect(classifyTest('bash tlock.sh ~/wt env APP_BENCH_REDIS_BASE=12 bash replay-bench.sh', '')).toBe('live');
  expect(classifyTest('E2E_TARGET=preview npx playwright test --config pla', '')).toBe('live');
  expect(classifyTest('for i in $(seq 1 40); do s=$(~/.composer/vendor/bin/cloud deployment:list development --json', 'Watch the dev deploy')).toBe('ci');
  expect(classifyTest('gh run watch 123', '')).toBe('ci');
  expect(classifyTest('npm run dev', 'Start the dashboard')).toBeNull();
  expect(classifyTest('sleep 600; echo waited', '')).toBeNull();
  expect(classifyTest('env -i HOME=$HOME git -c http.version=HTTP/1.1 push origin HEAD:development > /tmp/x', 'Push to development')).toBe('ci');
});

test('progress is read from the output: counters, passed and failed, else the last line', () => {
  expect(readProgress('....\n  63 / 2400 (  2%)\n')).toMatchObject({ done: 63, total: 2400 });
  expect(readProgress('Tests:    3 failed, 120 passed (400 assertions)\n')).toMatchObject({ passed: 120, failed: 3 });
  expect(readProgress(' Test Files  4 passed (40)\n      Tests  298 passed (298)\n')).toMatchObject({ passed: 298, failed: 0 });
  expect(readProgress('[12/40] tests/foo.spec.ts\n')).toMatchObject({ done: 12, total: 40 });
  expect(readProgress('signup 3 of 8: the-handle\n')).toMatchObject({ done: 3, total: 8 });
  expect(readProgress('\x1b[32mstarting worker\x1b[0m\n\n')).toMatchObject({ last: 'starting worker' });
  expect(readProgress('')).toBeNull();
});

test('a custom test script counts, by its name or by a description that says it runs a test (owner 9 Dec: showed waiting)', () => {
  expect(classifyTest('bash $S/dish-live.sh > $S/out.txt 2>&1', 'Run the dish ranking live test')).toBe('live');
  expect(classifyTest('bash $S/dish-live.sh', '')).toBe('live');
  expect(classifyTest('bash ./menu-test.sh', '')).toBe('live');
  expect(classifyTest('python3 go.py', 'Run the signup tests')).toBe('live');
  expect(classifyTest('python3 go.py', 'Second live test round')).toBe('live');
});

test('not every mention of a test is a test run', () => {
  expect(classifyTest('sleep 600', 'Wait for the other session to finish its test')).toBeNull();
  expect(classifyTest('tail -f log', 'Watch the dev deploy until it finishes')).toBeNull();
  expect(classifyTest('cat latest.md', 'Read the test results')).toBeNull();
  expect(classifyTest('bash deliver.sh', '')).toBeNull();
});

test('the log a test writes to itself, so its progress can be read (owner 9 Dec: the job output held one line)', () => {
  expect(testLogOf('S=/private/tmp/claude-501/s/1/scratchpad; bash $S/dish-live.sh > $S/dish-live.log 2>&1; tail -20 $S/dish-live.log')).toBe('/private/tmp/claude-501/s/1/scratchpad/dish-live.log');
  expect(testLogOf('npx vitest run 2>&1 | tee /private/tmp/claude-501/out.txt')).toBe('/private/tmp/claude-501/out.txt');
  expect(testLogOf('bash run.sh >> /tmp/claude-501/a.log')).toBe('/tmp/claude-501/a.log');
  expect(testLogOf('bash run.sh > /dev/null 2>&1')).toBeNull();
  expect(testLogOf('bash run.sh > out.log')).toBeNull(); // relative: cannot know where
  expect(testLogOf('bash run.sh > $UNSET/out.log')).toBeNull();
  expect(testLogOf('npx vitest run')).toBeNull();
});

test('what a test is doing and what is left: asked from the plan and the end of the log, answered in two short lines', () => {
  const p = buildTestPrompt('Don Tojo, Mirror Mirror and Brother Baba Budan each sign up twice.', '=== round d1 done\nsettle 300 s 03:26:53');
  expect(p).toContain('each sign up twice');
  expect(p).toContain('settle 300 s');
  expect(p).toMatch(/"now"/); expect(p).toMatch(/"left"/);
  const env = JSON.stringify({ result: 'Sure: {"now": "Round 1 of 2 done, settling 5 min", "left": "Round 2: three venues again, then the menu check"}' });
  expect(parseTestStatus(env)).toEqual({ now: 'Round 1 of 2 done, settling 5 min', left: 'Round 2: three venues again, then the menu check' });
  expect(parseTestStatus('no json')).toBeNull();
  expect(parseTestStatus(JSON.stringify({ result: '{"now": ""}' }))).toBeNull();
});

test('the end of a log is capped and loses email addresses before it is sent', () => {
  const p = buildTestPrompt('plan', 'kept: handle=a email=test+abc-123@example.com\n' + 'x'.repeat(20_000));
  expect(p).not.toContain('@acme.tech');
  expect(p.length).toBeLessThan(6000);
});

test('the model also counts the main unit and lists the stages, each ticked (owner 9 Dec: how many signups left)', () => {
  const p = buildTestPrompt('plan', 'log');
  expect(p).toMatch(/"count"/); expect(p).toMatch(/"stages"/);
  const env = (o: object) => JSON.stringify({ result: JSON.stringify(o) });
  expect(parseTestStatus(env({ now: 'Round 1 done', left: 'Round 2', count: { done: 3, total: 6, unit: 'signups' },
    stages: [{ t: 'Round 1', done: true }, { t: 'Settle', done: true }, { t: 'Menu check', done: false }, { t: 'Round 2', done: false }] })))
    .toEqual({ now: 'Round 1 done', left: 'Round 2', count: { done: 3, total: 6, unit: 'signups' },
      stages: [{ t: 'Round 1', done: true }, { t: 'Settle', done: true }, { t: 'Menu check', done: false }, { t: 'Round 2', done: false }] });
  // Nonsense counts and stages are dropped, the rest kept.
  expect(parseTestStatus(env({ now: 'x', count: { done: 9, total: 6, unit: 'signups' }, stages: 'none' }))).toEqual({ now: 'x', left: '' });
  expect(parseTestStatus(env({ now: 'x', count: { done: '3', total: 6 }, stages: Array.from({ length: 12 }, (_, i) => ({ t: `s${i}`, done: false })) }))!.stages).toHaveLength(8);
});

test('measured signups on dev are a live test (owner 10 Dec: Client Corrections showed waiting)', () => {
  expect(classifyTest('cd ~/Developer/wt-corrections-1207/scripts/proof/runs/corr1207 && ./measure.sh measure > measure.runner.log 2>&1; tail -4 measure.runner.log', 'Run the three measured signups')).toBe('live');
  expect(classifyTest('bash ./measure.sh measure', '')).toBe('live');
  expect(classifyTest('python3 go.py', 'Run the three measured signups')).toBe('live');
  expect(classifyTest('python3 go.py', 'Replay the 6 kept tapes')).toBe('live');
  expect(classifyTest('python3 x.py', 'Run a 20-signup batch on dev')).toBe('live');
  expect(classifyTest('cat signups.md', 'Read the signup results')).toBeNull();
});
