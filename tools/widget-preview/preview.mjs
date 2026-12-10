// Draws the phone widget at its real sizes with sample sessions, as PNGs, to check before it goes live (owner 10 Dec).
// Run: node --experimental-strip-types --no-warnings tools/widget-preview/preview.mjs [out-dir]
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { widget } from '../../src/main/phone/page.ts';

const here = dirname(fileURLToPath(import.meta.url)), out = process.argv[2] || join(here, 'out');
mkdirSync(out, { recursive: true });
const now = Date.now(), m = 60_000;
const S = (name, state, line, x = {}) => ({ id: name, name, state, line, needsYou: ['Asks', 'Your turn', 'Stopped', 'Stalled'].includes(state), progress: null, since: now - 12 * m, ...x });
const usage = { weekPct: 36, fiveHourPct: 12, runsOutAt: now + 10 * 3_600_000, resetsAt: now + 30 * 3_600_000 };
const cases = {
  today: [S('Phone Alerts Widget', 'Your turn', 'Long-press the widget, tap Edit Widget, and set the size to large so it shows everything.', { since: now - m }),
    S('Signup Speed Audit', 'Asks', 'Should I switch to the speed-lab tool and do that check now, or wait for the night run?', { progress: { done: 2, total: 7 }, since: now - m }),
    S('Client Corrections', 'Working', 'Pushing and measuring runs; 11 of 14 switches graduated. Next: the last three.', { progress: { done: 11, total: 14 }, since: now - 34 * m })],
  busy: [S('A Rather Long Session Name That Goes On', 'Stopped', 'Stopped by Esc · 8 of 13 tasks left', { progress: { done: 5, total: 13 } }),
    S('Partners', 'Your turn', 'Pick a colour for the partner cards: orange or grey?'), S('Door 2', 'Working', 'Editing the signup form and its tests.', { progress: { done: 3, total: 8 } }),
    S('Overnight Loop', 'Waiting', 'Waits on dev to be free.'), S('Media Review', 'Working', 'Reading the media queue logs.'), S('Docs', 'Finished', 'All done.')],
  five: [S('Phone Alerts Widget', 'Your turn', 'Pick a design for each of the three parts', { progress: { done: 4, total: 6 }, card: { tone: 'turn' } }),
    S('Signup Speed Audit', 'Asks', 'Switch to the speed-lab tool now, or wait for the night run?', { progress: { done: 2, total: 7 }, since: now - 3 * m, card: { tone: 'turn' } }),
    S('Client Corrections', 'Working', 'Working', { progress: { done: 11, total: 14 }, since: now - 34 * m, card: { tone: 'busy', now: 'Pushing and measuring runs; 11 of 14 switches graduated' } }),
    S('Dashboard Card Fixes', 'Waiting', 'Waiting', { progress: { done: 3, total: 5 }, since: now - 65 * m, card: { tone: 'waiting', now: 'Waits on Phone Alerts Widget to finish' } }),
    S('Partners Review', 'Finished', 'Finished', { progress: { done: 9, total: 9 }, since: now - 120 * m, card: { tone: 'fin', now: 'Gold set passes; report written' } })],
  none: [],
};
const sizes = { large: [345, 366], medium: [345, 162], small: [162, 162] };
const shim = readFileSync(join(here, 'shim.js'), 'utf8');
const css = `body{margin:0;background:#6b7178;padding:20px;font-family:-apple-system}#frame{width:var(--w);height:var(--h);border-radius:22px;overflow:hidden;background:#0b0b0b;display:flex}
.st{display:flex;min-width:0;box-sizing:border-box}.st.h{flex-direction:row;align-items:center}.st.v{flex-direction:column;align-items:flex-start}
.st.fixed.h{justify-content:center}.st.fixed.v{justify-content:center}.widget{width:100%;height:100%}
.st.v>.st:not(.fixed):is(:has(>.sp.flex),:has(.h>.sp.flex)){align-self:stretch}
.h>.sp{width:var(--n);flex:none}.v>.sp{height:var(--n);flex:none}.sp.flex{flex:1 1 0}
.tx{white-space:normal;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;min-width:0;flex-shrink:1;line-height:1.2}.tx[data-lines="1"]{white-space:nowrap;display:block;text-overflow:ellipsis}`;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
for (const [cn, sessions] of Object.entries(cases)) for (const [fam, [w, h]] of Object.entries(sizes)) {
  const data = { sessions, usage, at: now };
  const env = `const args = { widgetParameter: null }; const config = { widgetFamily: '${fam}', runsInWidget: true };
const Device = { screenSize: () => ({ width: 402, height: 874 }) };
const Keychain = { contains: () => true, get: () => 't', set() {}, remove() {} };
class Request { constructor() { this.response = { statusCode: 200 }; } async loadJSON() { return ${JSON.stringify(data)}; } async loadString() { return ''; } }
class Alert {}`;
  const html = `<!doctype html><meta charset="utf-8"><style>${css}</style><div id="frame" style="--w:${w}px;--h:${h}px"></div>
<script>${shim}</script><script type="module">${env}\n${widget('example.ts.net')}</script>`;
  const f = join(out, `${cn}-${fam}.html`); writeFileSync(f, html);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${w + 40},${h + 40}`, `--screenshot=${join(out, `${cn}-${fam}.png`)}`, '--virtual-time-budget=2000', `file://${f}`], { stdio: 'ignore' });
}
console.log('previews in', out);
