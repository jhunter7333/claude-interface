// Sessions orbiting Darrow on the away screen (owner 8 Dec: "orbit more naturally", never over the panel on the
// right). Each session has a home place on a slowly turning ellipse plus a little smooth drift of its own; it is not
// put there exactly but pulled by a damped spring, and pushed off its neighbours, Darrow and the keep-out boxes.

export interface Rect { x: number; y: number; w: number; h: number }
export interface OrbitArea { cx: number; cy: number; rx: number; ry: number; orb: number; keepOut: Rect[]; w: number; h: number }
export interface Body { id: string; x: number; y: number; vx: number; vy: number; phase: number; speed: number }

const TURN_S = 150;          // one turn in two and a half minutes (owner 8 Dec: seven read as standing still)
const DRIFT = 0.06;          // smooth drift, share of the radius
const WOBBLE = 0.05;         // radians either way along the orbit
const K = 9, ZETA = 0.9;     // spring: settles a new session in about a second and a half, no bounce
const C = 2 * ZETA * Math.sqrt(K);
const NEAR = 130, PUSH = 30; // neighbours closer than this push apart (a node is about 125 px tall)…
const WIDE = 1.9;            // …measured with across shrunk, since labels are wider than tall (about 228 px across)
const EDGE = 40, CLEAR = 10; // keep-out: pushed off within 40 px, never closer than 10 px
const LABEL_X = 125, LABEL_Y = 62; // half a node (orb, name, state, one info line), so nodes stay inside the area too

export function areaFor(w: number, h: number, panelW: number, bottomH: number): OrbitArea {
  const right = w - panelW - (panelW > 0 ? 24 : 0), bottom = h - bottomH; // a side panel keeps a 24 px gutter; with none Darrow is dead centre
  const cx = right / 2, cy = bottom / 2;
  const fx = (right / 2 - LABEL_X) / (1 + DRIFT + 0.02), fy = (bottom / 2 - LABEL_Y) / (1 + DRIFT + 0.02);
  // The ring sits in close to Darrow (owner 8 Dec), not out at the edges of the room it has.
  const rx = fx * 0.8, ry = fy * 0.86;
  return { cx, cy, rx, ry, orb: Math.min(fx, fy) * 0.42, keepOut: [{ x: right, y: 0, w: w - right, h }, { x: 0, y: bottom, w, h: h - bottom }], w, h };
}

/** The floating boxes (owner 8 Dec) as places a session keeps out of, padded by half a node so no label slides under one. */
export function withBoxes(a: OrbitArea, boxes: Rect[]): OrbitArea {
  if (!boxes.length) return a;
  return { ...a, keepOut: [...a.keepOut, ...boxes.map(r => ({ x: r.x - LABEL_X, y: r.y - LABEL_Y, w: r.w + 2 * LABEL_X, h: r.h + 2 * LABEL_Y }))] };
}

/** Where body i of n wants to be at time t (seconds). With reduced motion: its fixed home place. */
export function target(b: Body, i: number, n: number, a: OrbitArea, t: number, still: boolean): { x: number; y: number } {
  const home = (2 * Math.PI * i) / Math.max(1, n) - Math.PI / 2;
  // Past eight sessions the ring widens toward the room it has, so their labels still fit side by side.
  // At twelve it is back to the full room (1 / 0.8 across, 1 / 0.86 up and down).
  const extra = Math.max(0, n - 8), rx = a.rx * Math.min(1 + extra * 0.07, 1.25), ry = a.ry * Math.min(1 + extra * 0.04, 1.16);
  if (still) return { x: a.cx + rx * Math.cos(home), y: a.cy + ry * Math.sin(home) };
  const f = b.speed;
  const ang = home + (2 * Math.PI * t) / TURN_S + WOBBLE * Math.sin(0.31 * f * t + b.phase);
  const dx = DRIFT * rx * Math.sin(2 * Math.PI * 0.07 * f * t + b.phase);
  const dy = DRIFT * ry * Math.sin(2 * Math.PI * 0.11 * f * t + b.phase * 1.7);
  return { x: a.cx + rx * Math.cos(ang) + dx, y: a.cy + ry * Math.sin(ang) + dy };
}

/** One frame: spring toward the target, push apart, keep out. Mutates the bodies. */
export function step(bodies: Body[], a: OrbitArea, t: number, dt: number, still: boolean): void {
  dt = Math.min(dt, 1 / 30);
  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const p = target(b, i, n, a, t, still);
    let ax = K * (p.x - b.x) - C * b.vx, ay = K * (p.y - b.y) - C * b.vy;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const o = bodies[j], dx = (b.x - o.x) / WIDE, dy = b.y - o.y, d = Math.hypot(dx, dy) || 0.01;
      if (d < NEAR) { ax += (dx / d) * (NEAR - d) * PUSH * WIDE; ay += (dy / d) * (NEAR - d) * PUSH; }
    }
    const ox = b.x - a.cx, oy = b.y - a.cy, od = Math.hypot(ox, oy) || 0.01;
    if (od < a.orb) { ax += (ox / od) * (a.orb - od) * PUSH * 0.5; ay += (oy / od) * (a.orb - od) * PUSH * 0.5; }
    for (const r of a.keepOut) {
      const nx = Math.max(r.x, Math.min(b.x, r.x + r.w)), ny = Math.max(r.y, Math.min(b.y, r.y + r.h));
      const dx = b.x - nx, dy = b.y - ny, d = Math.hypot(dx, dy);
      if (d > 0 && d < EDGE) { ax += (dx / d) * (EDGE - d) * PUSH; ay += (dy / d) * (EDGE - d) * PUSH; }
    }
    b.vx += ax * dt; b.vy += ay * dt;
  }
  for (const b of bodies) {
    b.x += b.vx * dt; b.y += b.vy * dt;
    for (const r of a.keepOut) clear(b, r, a);
  }
}

/** Inside a keep-out box (or within CLEAR of it): moved to its nearest outside edge that is still in the window
 *  (the panel and the buttons touch the window's edges), that way's speed dropped. */
function clear(b: Body, r: Rect, a: OrbitArea): void {
  const L = r.x - CLEAR, R = r.x + r.w + CLEAR, T = r.y - CLEAR, B = r.y + r.h + CLEAR;
  if (b.x <= L || b.x >= R || b.y <= T || b.y >= B) return;
  const ways = [{ d: b.x - L, k: 'L', ok: L > 0 }, { d: R - b.x, k: 'R', ok: R < a.w }, { d: b.y - T, k: 'T', ok: T > 0 }, { d: B - b.y, k: 'B', ok: B < a.h }];
  const out = ways.filter(w => w.ok).sort((p, q) => p.d - q.d)[0]?.k;
  if (!out) return;
  if (out === 'L') { b.x = L; b.vx = Math.min(0, b.vx); } else if (out === 'R') { b.x = R; b.vx = Math.max(0, b.vx); }
  else if (out === 'T') { b.y = T; b.vy = Math.min(0, b.vy); } else { b.y = B; b.vy = Math.max(0, b.vy); }
}
