// Small per-session orbs (spec §14, round 8): "motes" for sessions, "arcs" for helpers.
// One requestAnimationFrame loop drives every orb on the page; it stops when none are attached.
import type { Session } from '../shared/types';

export type OrbStyle = 'motes' | 'arcs';
export type OrbMotion = 'work' | 'wait' | 'ask' | 'idle';
export type Role = Session['role'];
/** A card's state colour (owner 7 Dec: the orb matches the card's edge). */
export type Tone = 'turn' | 'testing' | 'problem' | 'fin' | 'busy' | 'waiting' | '';
const TONE: Record<Tone, [number, number, number]> = {
  turn: [255, 106, 43], testing: [232, 195, 74], problem: [224, 86, 74], fin: [111, 191, 122], busy: [155, 123, 224], waiting: [74, 144, 226], '': [200, 200, 200],
};

const ROLE: Record<Role, [number, number, number]> = { solo: [200, 200, 200], lead: [217, 164, 65], worker: [111, 179, 168] };
const rgba = (c: number[], a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Board state → how the orb moves. */
export const motionOf = (state: Session['state']): OrbMotion =>
  state === 'work' ? 'work' : state === 'ask' || state === 'stall' ? 'ask' : state === 'wait' ? 'wait' : 'idle';

interface Orb { ctx: CanvasRenderingContext2D; canvas: HTMLCanvasElement; style: OrbStyle; role: Role; motion: OrbMotion; seed: number;
  tone?: Tone; col: number[]; from: number[]; mixAt: number; boost: number; ang: number; last: number }
const orbs = new Set<Orb>();
let raf = 0;
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function motes(o: Orb, s: number) {
  const { ctx } = o; const W = o.canvas.width; const cx = W / 2; const R = W * 0.36; const col = colourOf(o, s);
  // A state change spins it up and swells it a little, then it settles (owner 7 Dec: "like Darrow").
  const beat = (o.motion === 'ask' ? 1 + 0.12 * Math.max(0, Math.sin(s * 3.2)) ** 6 : 1) * (1 + 0.025 * o.boost);
  const idle = o.motion === 'idle' && o.boost < 0.3;
  for (const [rr, n, dir] of [[R, 14, 1], [R * 0.6, 9, -1.4]] as const) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + o.ang * dir;
      const wob = 1 + 0.06 * Math.sin(s * 2 + i);
      ctx.fillStyle = rgba(col, idle ? 0.22 : 0.45 + 0.4 * ((i % 3) / 2));
      ctx.beginPath(); ctx.arc(cx + rr * beat * wob * Math.cos(a), cx + rr * beat * wob * Math.sin(a), W * (rr === R ? 0.032 : 0.028), 0, 7); ctx.fill();
    }
  }
  ctx.fillStyle = rgba(col, idle ? 0.25 : 0.8);
  ctx.beginPath(); ctx.arc(cx, cx, W * 0.05 * beat, 0, 7); ctx.fill();
}

function arcs(o: Orb, s: number) {
  const { ctx } = o; const W = o.canvas.width; const cx = W / 2; const R = W * 0.36; const col = ROLE[o.role];
  ctx.lineCap = 'round'; ctx.lineWidth = W * 0.09;
  if (o.motion === 'idle') { ctx.setLineDash([W * 0.04, W * 0.12]); ctx.strokeStyle = rgba(col, 0.3); ctx.beginPath(); ctx.arc(cx, cx, R, 0, 7); ctx.stroke(); ctx.setLineDash([]); return; }
  ctx.strokeStyle = rgba(col, 0.9); let a = s * 3.2; ctx.beginPath(); ctx.arc(cx, cx, R, a, a + 1.9); ctx.stroke();
  ctx.strokeStyle = rgba(col, 0.45); a = -s * 2.1; ctx.beginPath(); ctx.arc(cx, cx, R * 0.55, a, a + 1.4); ctx.stroke();
}

/** The orb's colour: its state colour (or its role's, when none is given), eased from the last one over 0.7 s. */
function colourOf(o: Orb, s: number): number[] {
  const to = o.tone != null ? TONE[o.tone] : ROLE[o.role];
  if (o.col !== to) { o.from = mixed(o, s); o.col = to; o.mixAt = s; }
  return mixed(o, s);
}
function mixed(o: Orb, s: number): number[] {
  const k = Math.min(1, Math.max(0, (s - o.mixAt) / 0.7)), e = k * k * (3 - 2 * k);
  return o.col.map((c, i) => Math.round(o.from[i] + (c - o.from[i]) * e));
}

function draw(o: Orb, t: number) {
  const s = t / 1000 + o.seed, dt = o.last ? Math.min(0.1, s - o.last) : 0;
  o.last = s;
  const sp = o.motion === 'work' ? 1.6 : o.motion === 'wait' ? 0.25 : o.motion === 'ask' ? 0.15 : 0;
  o.ang += dt * (sp + o.boost);
  o.boost *= Math.exp(-dt * 2.2);
  o.ctx.clearRect(0, 0, o.canvas.width, o.canvas.height);
  (o.style === 'motes' ? motes : arcs)(o, t / 1000 + o.seed);
}

function frame(t: number) {
  for (const o of orbs) if (o.canvas.isConnected) draw(o, t);
  raf = orbs.size ? requestAnimationFrame(frame) : 0;
}

export interface OrbHandle { set(role: Role, motion: OrbMotion, tone?: Tone): void; detach(): void }

/** Attach an orb to a canvas; a no-op where there is no 2D context (tests). */
export function attachOrb(canvas: HTMLCanvasElement, style: OrbStyle, role: Role, motion: OrbMotion, tone?: Tone): OrbHandle {
  const ctx = canvas.getContext?.('2d') ?? null;
  if (!ctx) return { set() {}, detach() {} };
  const start = tone != null ? TONE[tone] : ROLE[role];
  const o: Orb = { ctx, canvas, style, role, motion, seed: Math.random() * 6.28, tone, col: start, from: start, mixAt: -9, boost: 0, ang: 0, last: 0 };
  // A change of state colour spins it up (boost decays over about a second); the colour eases across in colourOf.
  const set = (r: Role, m: OrbMotion, t?: Tone) => { if (t !== o.tone) o.boost = 9; o.role = r; o.motion = m; o.tone = t; };
  if (reduced()) { o.boost = 0; draw(o, 0); return { set(r, m, t) { set(r, m, t); o.boost = 0; o.mixAt = -9; draw(o, 0); }, detach() {} }; }
  orbs.add(o);
  if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame);
  return { set, detach() { orbs.delete(o); } };
}
