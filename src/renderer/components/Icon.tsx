// Line icons (owner 7 Dec: icons, never emoji). One stroke style everywhere.
const P: Record<string, string> = {
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  lock: 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3',
  hourglass: 'M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  you: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 21a8 8 0 0 1 16 0',
  check: 'M5 12.5l4.5 4.5L19 7',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  steps: 'M4 6h10M4 12h16M4 18h7',
  users: 'M9 4.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5',
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13M16 16l4.5 4.5',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  bookmark: 'M6 3h12v18l-6-4-6 4z',
  branch: 'M6 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4M6 17a2 2 0 1 0 0 4a2 2 0 1 0 0-4M18 6a2 2 0 1 0 0 4a2 2 0 1 0 0-4M6 7v10M18 10c0 4-6 3-12 7',
  term: 'M3 4h18v16H3zM7 9l3 3-3 3M12 15h5',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  msg: 'M4 5h16v11H9l-5 4z',
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  spark: 'M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3',
  x: 'M6 6l12 12M18 6L6 18',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  pause: 'M9 5v14M15 5v14',
  cloud: 'M7 18a4 4 0 0 1 0-8a5 5 0 0 1 9.6-1.5A4 4 0 0 1 17 18z',
};
export type IconName = keyof typeof P;
export function Icon({ n, size = 14 }: { n: string; size?: number }) {
  return <svg class="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d={P[n] ?? ''} /></svg>;
}
