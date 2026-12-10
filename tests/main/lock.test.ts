import { describe, test, expect } from 'vitest';
import { parsePs, lockState, etimeSec } from '../../src/main/lock';

// claude 100 (DOOR2) and 200 (OTHERS); OTHERS's tlock holds the lock and runs the tape replay; DOOR2 waits; DOOR2 also pushes.
const PS = `
    1     0  10-00:00:00 /sbin/launchd
  100     1     02:00:00 claude
  101   100        15:21 /bin/zsh -c bash ~/.dash/tlock.sh /wt/door2 vendor/bin/pest --group=architecture
  102   101        15:20 bash /Users/x/.dash/tlock.sh /wt/door2 vendor/bin/pest --group=architecture
  110   100        01:05 git push origin HEAD:development
  200     1     03:00:00 claude
  201   200        18:32 bash /Users/x/.dash/tlock.sh /wt/others python3 tape-replay.py
  202   201        18:30 python3 tape-replay.py
  300     1        40:00 bash -c source heavy-lock.sh; heavy_lock_acquire nightly
`;
const sessions = new Map([[100, 'door2'], [200, 'others']]);

describe('lock queue (7 Dec)', () => {
  test('etime forms', () => {
    expect(etimeSec('15:21')).toBe(921); expect(etimeSec('02:00:00')).toBe(7200); expect(etimeSec('10-00:00:00')).toBe(864000);
  });
  test('holder, waiters by how long they waited, pushes; each traced to its session', () => {
    const now = 10_000_000;
    const st = lockState({ owner: 'speedlab tlock: /wt/others python3 tape-replay.py', ownerPid: 201, lockAt: now - 18 * 60_000, procs: parsePs(PS), sessionPids: sessions, now });
    expect(st.holder).toMatchObject({ sessionId: 'others', label: 'python3 tape-replay.py', since: now - 18 * 60_000 });
    expect(st.waiting.map(w => w.sessionId)).toEqual([null, 'door2']); // the 40-minute stranger first, then DOOR2 (one entry, not two)
    expect(st.waiting[1]).toMatchObject({ label: 'pest --group=architecture', since: now - 921_000 });
    expect(st.pushes).toEqual([{ sessionId: 'door2', label: 'origin HEAD:development', since: now - 65_000 }]);
  });
  test('no lock folder: no holder, waiters still listed', () => {
    const st = lockState({ owner: null, ownerPid: null, lockAt: null, procs: parsePs(PS), sessionPids: sessions, now: 0 });
    expect(st.holder).toBeNull();
    expect(st.waiting.map(w => w.sessionId)).toEqual([null, 'others', 'door2']);
  });
});
