import { test, expect } from 'vitest';
import { areaFor, step, target, withBoxes, type Body, type OrbitArea } from '../../src/renderer/orbit';

const bodies = (n: number, a: OrbitArea, at?: { x: number; y: number }): Body[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i}`, x: at?.x ?? a.cx + Math.cos(i) * a.rx, y: at?.y ?? a.cy + Math.sin(i) * a.ry, vx: 0, vy: 0, phase: i * 1.37, speed: 1 + ((i % 3) - 1) * 0.15 }));
const run = (bs: Body[], a: OrbitArea, secs: number, still = false, t0 = 0) => { for (let i = 0; i < secs * 60; i++) step(bs, a, t0 + i / 60, 1 / 60, still); };
const inside = (b: Body, r: OrbitArea['keepOut'][number], pad: number) => b.x > r.x - pad && b.x < r.x + r.w + pad && b.y > r.y - pad && b.y < r.y + r.h + pad;

for (const [w, h] of [[1512, 949], [1280, 800]]) {
  test(`at ${w}×${h} the orbit sits left of the panel and above the buttons`, () => {
    const a = areaFor(w, h, 280, 180);
    expect(a.cx + a.rx).toBeLessThan(w - 280 - 24);
    expect(a.cy + a.ry).toBeLessThan(h - 180);
    expect(a.cx - a.rx).toBeGreaterThan(0);
    expect(a.cy - a.ry).toBeGreaterThan(0);
  });

  test(`at ${w}×${h} no session gets within 8 px of the panel or the buttons, even started on top of them`, () => {
    const a = areaFor(w, h, 280, 180);
    const bs = bodies(12, a);
    bs[0].x = w - 100; bs[0].y = 200; // dropped on the panel
    bs[1].x = a.cx; bs[1].y = h - 60; // dropped on the buttons
    for (let i = 0; i < 600; i++) {
      step(bs, a, i / 60, 1 / 60, false);
      if (i > 90) for (const b of bs) for (const r of a.keepOut) expect(inside(b, r, 8)).toBe(false);
    }
  });
}

test('twelve sessions keep at least 90 px apart once settled', () => {
  const a = areaFor(1280, 800, 280, 180);
  const bs = bodies(12, a);
  run(bs, a, 10);
  for (let t = 0; t < 120; t++) {
    step(bs, a, 10 + t / 60, 1 / 60, false);
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) expect(Math.hypot(bs[i].x - bs[j].x, bs[i].y - bs[j].y)).toBeGreaterThan(90);
  }
});

test('reduced motion: sessions settle at their home places and stop', () => {
  const a = areaFor(1512, 949, 280, 180);
  const bs = bodies(5, a);
  run(bs, a, 10, true);
  for (const [i, b] of bs.entries()) {
    const home = target(b, i, bs.length, a, 0, true);
    expect(Math.hypot(b.x - home.x, b.y - home.y)).toBeLessThan(2);
    expect(Math.hypot(b.vx, b.vy)).toBeLessThan(0.5);
  }
  const later = target(bs[0], 0, 5, a, 99, true);
  expect(later).toEqual(target(bs[0], 0, 5, a, 0, true)); // no drift
});

test('a new session flies out from Darrow and reaches its orbit within 1.5 s', () => {
  const a = areaFor(1512, 949, 280, 180);
  const bs = bodies(1, a, { x: a.cx, y: a.cy });
  run(bs, a, 1.5);
  const t = target(bs[0], 0, 1, a, 1.5, false);
  expect(Math.hypot(bs[0].x - t.x, bs[0].y - t.y)).toBeLessThan(30);
});

test('the orbit visibly turns: about one turn every two to three minutes (owner 8 Dec: "a bit faster")', () => {
  const a = areaFor(1512, 949, 280, 180);
  const b = bodies(1, a)[0];
  const ang = (t: number) => { const p = target(b, 0, 1, a, t, false); return Math.atan2((p.y - a.cy) / a.ry, (p.x - a.cx) / a.rx); };
  const turn = (ang(60) - ang(0) + 2 * Math.PI) % (2 * Math.PI); // radians in one minute
  expect(turn).toBeGreaterThan((2 * Math.PI) / 3);
  expect(turn).toBeLessThan((2 * Math.PI) / 2);
});

test('a session dropped on the far side of the panel comes back into view, not off the window edge', () => {
  const a = areaFor(1512, 949, 280, 180);
  const bs = bodies(1, a);
  bs[0].x = 1500; bs[0].y = 300; // right part of the panel
  bs[1 - 1].vx = 0;
  run(bs, a, 1.5);
  expect(bs[0].x).toBeLessThan(1512 - 280 - 24);
  expect(bs[0].x).toBeGreaterThan(0);
  const low = bodies(1, a);
  low[0].x = 300; low[0].y = 940; // bottom of the buttons
  run(low, a, 1.5);
  expect(low[0].y).toBeLessThan(949 - 180);
});

for (const [w, h, n] of [[1512, 949, 12], [1280, 800, 8]]) {
  test(`wide labels: ${n} sessions at ${w}×${h} keep about 200 px apart across when side by side`, () => {
    const a = areaFor(w, h, 280, 180);
    const bs = bodies(n, a);
    run(bs, a, 10);
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const dx = Math.abs(bs[i].x - bs[j].x), dy = Math.abs(bs[i].y - bs[j].y);
      if (dy < 70) expect(dx).toBeGreaterThan(200);
    }
  });
}

test('the ring sits close to Darrow (owner 8 Dec: "closer"), yet nobody settles on top of him', () => {
  for (const [w, h] of [[1512, 949], [1280, 800]]) {
    const a = areaFor(w, h, 280, 180);
    const room = (w - 280 - 24) / 2;
    expect(a.rx).toBeLessThan(room * 0.72);
    const bs = bodies(8, a);
    run(bs, a, 10);
    for (const b of bs) expect(Math.hypot((b.x - a.cx) / 1.15, b.y - a.cy)).toBeGreaterThan(a.orb * 1.1);
  }
});

test('with no panel Darrow is in the exact middle of the window (owner 8 Dec)', () => {
  const a = areaFor(1512, 949, 0, 200);
  expect(a.cx).toBe(756);
});

test('floating boxes: a session never settles with its label under a box', () => {
  const box = { x: 20, y: 20, w: 280, h: 240 };
  const a = withBoxes(areaFor(1512, 949, 0, 200), [box]);
  const bs = bodies(8, a);
  run(bs, a, 20);
  for (const b of bs) {
    const under = b.x - 115 < box.x + box.w && b.y - 50 < box.y + box.h;
    expect(under).toBe(false);
  }
});
