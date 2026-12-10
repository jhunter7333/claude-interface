// @ts-nocheck
// Darrow orb, ported from SidestOrb/Resources/orb.js so it can be mounted
// on any canvas at any size. Same palettes, rings, sparkles and states
// (idle / speaking / listening / thinking). Speech amplitude is simulated.
export function createOrb(canvas, opts = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const cx = W / 2, cy = H / 2;
  const SCALE = (opts.size || W) / 640;
  const density = opts.density || 1;
  let state = opts.state || 'idle';
  let prev = state, stateStart = performance.now();

  const P = {
    purple: { rings: [[0x6D,0x28,0xD9],[0xA8,0x55,0xF7],[0xC0,0x84,0xFC],[0xD8,0xB4,0xFE],[0xEE,0xD7,0xFE]],
      sparkles: [[0xFA,0xCC,0x15],[0xF5,0xD0,0xFE],[0xFF,0xF5,0xA8]], halo: [168,85,247],
      core: { inner:[245,208,254], mid:[216,180,254], mid2:[168,85,247], outer:[109,40,217] } },
    blue: { rings: [[0x1E,0x3A,0x8A],[0x3B,0x82,0xF6],[0x60,0xA5,0xFA],[0xBF,0xDB,0xFE],[0xE0,0xF2,0xFE]],
      sparkles: [[0xE0,0xF2,0xFE],[0x93,0xC5,0xFD],[0xDB,0xEA,0xFE]], halo: [59,130,246],
      core: { inner:[219,234,254], mid:[147,197,253], mid2:[59,130,246], outer:[30,58,138] } },
    red: { rings: [[0x7F,0x1D,0x1D],[0xDC,0x26,0x26],[0xEF,0x44,0x44],[0xFC,0xA5,0xA5],[0xFE,0xE2,0xE2]],
      sparkles: [[0xFD,0xE6,0x8A],[0xFE,0xE2,0xE2],[0xFF,0xF1,0xE5]], halo: [220,38,38],
      core: { inner:[254,226,226], mid:[252,165,165], mid2:[220,38,38], outer:[127,29,29] } },
  };
  P.amber = { rings: [[0x7C,0x2D,0x12],[0xC2,0x41,0x0C],[0xEA,0x88,0x2C],[0xF6,0xC1,0x7A],[0xFD,0xE9,0xC8]],
    sparkles: [[0xFF,0xF1,0xD6],[0xF6,0xC1,0x7A],[0xFF,0xFF,0xFF]], halo: [217,119,6],
    core: { inner:[255,241,214], mid:[246,193,122], mid2:[217,119,6], outer:[124,45,18] } };
  P.silver = { rings: [[0x3F,0x3F,0x46],[0x71,0x71,0x7A],[0xA1,0xA1,0xAA],[0xD4,0xD4,0xD8],[0xF4,0xF4,0xF5]],
    sparkles: [[0xFF,0x5A,0x1F],[0xF4,0xF4,0xF5],[0xFF,0xFF,0xFF]], halo: [161,161,170],
    core: { inner:[250,250,250], mid:[212,212,216], mid2:[113,113,122], outer:[39,39,42] } };
  let pal = P[opts.palette || 'purple'];

  const RINGS = [
    { count: 130, radius: 138, speed: 0.00020, size: 3.2 },
    { count: 210, radius: 106, speed: 0.00035, size: 2.5 },
    { count: 155, radius: 74,  speed: 0.00055, size: 2.2 },
    { count: 90,  radius: 42,  speed: 0.00080, size: 2.0 },
    { count: 45,  radius: 22,  speed: 0.00110, size: 1.8 },
  ];
  const parts = [];
  RINGS.forEach((r, i) => {
    const n = Math.max(6, Math.round(r.count * density));
    for (let k = 0; k < n; k++) parts.push({ ring: i, angle: Math.random() * 6.283,
      radius: (r.radius + (Math.random() - 0.5) * 16) * SCALE, speed: r.speed * (0.8 + Math.random() * 0.4),
      phase: Math.random() * 6.283, size: Math.max(0.8, r.size * SCALE), outer: i === 0 });
  });
  const sparks = [];
  [[24,132,2.6],[20,104,2.4],[18,72,2.1]].forEach(([c, rad, sz], li) => {
    const n = Math.max(4, Math.round(c * density));
    for (let k = 0; k < n; k++) sparks.push({ li, angle: Math.random() * 6.283,
      radius: (rad + (Math.random() - 0.5) * 12) * SCALE, speed: 0.00012 + Math.random() * 0.00018,
      tf: 0.0035 + Math.random() * 0.003, tp: Math.random() * 6.283, size: Math.max(0.8, sz * SCALE * (0.8 + Math.random() * 0.4)) });
  });

  const ease = t => 1 - Math.pow(1 - t, 3), lerp = (a, b, t) => a + (b - a) * t;
  function fakeAmp(now) { // speech-like envelope
    const s = Math.sin(now * 0.011) * 0.5 + Math.sin(now * 0.027 + 1) * 0.3 + Math.sin(now * 0.0043) * 0.4;
    return Math.max(0, Math.min(1, 0.35 + s * 0.45));
  }
  function settled(s, now) {
    if (s === 'speaking') { const a = fakeAmp(now); return { rot: .4, inner: .4, rad: 1 + .45 * a, op: 1, glow: .65 + 1.5 * a, tint: 0 }; }
    if (s === 'listening') return { rot: 1.5, inner: 1.5, rad: 1, op: 1, glow: .85, tint: 0 };
    if (s === 'thinking') return { rot: .5, inner: 2.4, rad: 1 + .015 * Math.sin(now * .003), op: .95, glow: .62 + .08 * Math.sin(now * .003), tint: .85 };
    return { rot: .4, inner: .4, rad: 1 + .023 * Math.sin(now * .001257), op: .88 + .075 * Math.sin(now * .001257), glow: .55, tint: 0 };
  }
  const TINT = [0xFB, 0xBF, 0x24];
  function rgb(c) { return c.map(v => Math.round(v)); }

  function frame(now) {
    ctx.clearRect(0, 0, W, H);
    const t = ease(Math.min((now - stateStart) / 600, 1));
    const a = settled(prev, now), b = settled(state, now);
    const m = {}; for (const k in a) m[k] = lerp(a[k], b[k], t);
    // halo
    const [hr, hg, hb] = rgb(pal.halo);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 305 * SCALE);
    [[0,1],[.15,.67],[.3,.43],[.45,.27],[.6,.15],[.75,.07],[.88,.02],[1,0]].forEach(([s, al]) => g.addColorStop(s, `rgba(${hr},${hg},${hb},${al})`));
    if (opts.halo !== false) { ctx.globalAlpha = m.op * .15 * (1 + .18 * Math.sin(now * .0012)); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    // core
    const r = 98 * SCALE * m.rad, c = pal.core;
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    cg.addColorStop(0, `rgba(${rgb(c.inner)},${m.op * m.glow * 1.1})`);
    cg.addColorStop(.25, `rgba(${rgb(c.mid)},${m.op * m.glow * .95})`);
    cg.addColorStop(.55, `rgba(${rgb(c.mid2)},${m.op * m.glow * .55})`);
    cg.addColorStop(1, `rgba(${rgb(c.outer)},0)`);
    ctx.globalAlpha = 1; ctx.fillStyle = cg; ctx.fillRect(0, 0, W, H);
    for (const p of parts) {
      const inner = p.ring >= 3, ang = p.angle + now * p.speed * (inner ? m.inner : m.rot);
      const er = (p.radius + Math.sin(now * .001 + p.phase) * 5 * SCALE) * m.rad;
      let [R, G, B] = rgb(pal.rings[p.ring]);
      if (inner && m.tint > 0) { R = R * (1 - m.tint) + TINT[0] * m.tint; G = G * (1 - m.tint) + TINT[1] * m.tint; B = B * (1 - m.tint) + TINT[2] * m.tint; }
      ctx.fillStyle = `rgb(${R|0},${G|0},${B|0})`;
      ctx.globalAlpha = m.op * ((p.outer ? .82 : .7) + (p.outer ? .18 : .3) * Math.sin(now * .003 + p.phase));
      ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * er, cy + Math.sin(ang) * er, p.size, 0, 6.283); ctx.fill();
    }
    for (const s of sparks) {
      const ang = s.angle + now * s.speed * m.rot, er = s.radius * m.rad;
      ctx.fillStyle = `rgb(${rgb(pal.sparkles[s.li])})`;
      ctx.globalAlpha = m.op * Math.max(0, Math.pow(Math.sin(now * s.tf + s.tp), 3) * .55 + .45);
      ctx.beginPath(); ctx.arc(cx + Math.cos(ang) * er, cy + Math.sin(ang) * er, s.size, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (on && canvas.isConnected) requestAnimationFrame(frame); // stops once its screen is gone (8 Dec: it ran on)
  }
  let on = true;
  requestAnimationFrame(frame);
  return {
    stop() { on = false; },
    setState(s) { if (s !== state) { prev = state; state = s; stateStart = performance.now(); } },
    setPalette(n) { pal = P[n] || pal; },
  };
};
