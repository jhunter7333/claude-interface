import { test, expect } from 'vitest';
import { nameMap, realNames, withRealNames } from '../../src/shared/names';
import { blank } from '../../src/main/state';

const mk = (id: string, name: string, peerName: string | null, x: any = {}) => ({ ...blank(id, 0), name, peerName, ...x });

test("Claude Code's own names (acme-repo-0d) read as the board's names, whole words only (owner 9 Dec)", () => {
  const m = nameMap([mk('a', 'Signup Speed Review', 'acme-repo-0d'), mk('b', 'Signup Flow Review', 'acme-repo-29'), mk('c', 'Client Corrections', 'Client Corrections')]);
  expect(realNames("Waiting on acme-repo-0d's signup test; acme-repo-29 says dev is free.", m)).toBe("Waiting on Signup Speed Review's signup test; Signup Flow Review says dev is free.");
  expect(realNames('acme-repo-0dx and xacme-repo-29 stay', m)).toBe('acme-repo-0dx and xacme-repo-29 stay');
  expect(realNames('ACME-REPO-0D', m)).toBe('Signup Speed Review');
});

test('every text on a session is renamed; ids, names, paths and message counts are not', () => {
  const a = mk('a', 'Signup Speed Review', 'acme-repo-0d', { messaged: { 'acme-repo-29': 2 }, cwd: '/x/acme-repo-29' });
  const b = mk('b', 'Signup Flow Review', 'acme-repo-29', {
    state: 'wait', waitsOn: "acme-repo-0d's signup test", status: 'Told acme-repo-0d', group: 'Team · acme-repo-29',
    summary: { about: '', headline: 'h', done: ['Pinged acme-repo-0d'], next: 'Push after acme-repo-0d ends', needs: '', at: 0, source: 'haiku', forYou: ['Ask acme-repo-0d'] },
    looked: { text: 'now waiting on acme-repo-0d', at: 0 },
    pending: [{ id: 'j', kind: 'job', label: 'wait for acme-repo-0d', since: 0, logPath: '/tmp/acme-repo-0d.log' }],
  });
  const [ra, rb] = withRealNames([a, b]);
  expect(rb.waitsOn).toBe("Signup Speed Review's signup test");
  expect(rb.status).toBe('Told Signup Speed Review');
  expect(rb.group).toBe('Team · Signup Flow Review');
  expect(rb.summary!.done[0]).toBe('Pinged Signup Speed Review');
  expect(rb.summary!.next).toBe('Push after Signup Speed Review ends');
  expect(rb.summary!.forYou![0]).toBe('Ask Signup Speed Review');
  expect(rb.looked!.text).toBe('now waiting on Signup Speed Review');
  expect(rb.pending[0].label).toBe('wait for Signup Speed Review');
  expect((rb.pending[0] as any).logPath).toBe('/tmp/acme-repo-0d.log');
  expect([rb.name, rb.peerName, ra.cwd]).toEqual(['Signup Flow Review', 'acme-repo-29', '/x/acme-repo-29']);
  expect(ra.messaged).toEqual({ 'acme-repo-29': 2 });
});
