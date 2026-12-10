/** Dropping a file anywhere but a terminal must not navigate the window to it (an HTML file would run with the bridge). */
export function guardDrops(target: Document): void {
  for (const type of ['dragover', 'drop']) target.addEventListener(type, e => e.preventDefault());
}
