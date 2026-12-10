// A bolt from Darrow to a session when its state changes (owner 8 Dec): a crisp jagged line, no glow.

/** Small deterministic random numbers, so a bolt's shape depends only on its seed. */
const rand = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/** "M x y L x y …": 6–9 segments, each inner point pushed sideways at most 12% of the length. */
export function boltPath(from: { x: number; y: number }, to: { x: number; y: number }, seed: number): string {
  const r = rand(Math.max(1, Math.floor(seed * 7919) % 2147483646));
  const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const segs = 6 + Math.floor(r() * 4);
  const pts = [`${from.x} ${from.y}`];
  for (let i = 1; i < segs; i++) {
    const t = i / segs, side = (r() * 2 - 1) * 0.12 * len * Math.sin(Math.PI * t) ** 0.5;
    pts.push(`${(from.x + dx * t + nx * side).toFixed(1)} ${(from.y + dy * t + ny * side).toFixed(1)}`);
  }
  pts.push(`${to.x} ${to.y}`);
  return 'M' + pts.join(' L');
}
