// Draws the phone app (list, and open sessions) at an iPhone's size from sample sessions run through the real card code,
// to check before it goes live (owner 10 Dec). Run: node_modules/.bin/jiti tools/phone-preview/preview.ts [out-dir]
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { phoneStatus } from '../../src/main/phone/status';
import { page } from '../../src/main/phone/page';
import { ICON_PNG } from '../../src/main/phone/icon';
import type { Session } from '../../src/shared/types';

const out = process.argv[2] || join(__dirname, 'out');
mkdirSync(out, { recursive: true });
const now = Date.now(), m = 60_000;
const base = (id: string, x: Partial<Session>): Session => ({
  id, name: id, kind: 'Plain', project: 'Acme', cwd: '/x', group: null, lead: false, owned: true, tmuxName: id, state: 'work', askKind: null, since: now - 30 * m, status: '', phase: null,
  questions: [], waitsOn: null, branch: null, diff: null, pushed: null, ctxPct: 40, helpers: 0, turnActive: true, lastEventAt: now, checks: [], closedAt: null, lastText: '', ended: false,
  pending: [], agents: [], tasks: [], progress: null, activity: '', lastTest: null, promised: false, peerName: null, peerNamed: false, liveStatus: null, messaged: {}, role: 'solo',
  summary: null, firstPrompt: '', recentTexts: [], recent: [], model: 'claude-opus-5-5', ...x,
});
const sum = (x: object) => ({ about: '', headline: '', done: [], next: '', needs: '', at: now, source: 'haiku' as const, ...x });
const plan = ['Login page', 'Sign-up form', 'Password reset', 'Profile page', 'Settings', 'Search', 'Filters', 'Exports', 'Dark mode', 'Billing', 'Invoices', 'Audit log', 'Help page', 'Release notes'];
const sessions: Session[] = [
  base('Phone Alerts Widget', { state: 'idle', turnActive: false, since: now - 12 * m, project: 'Session Dashboard', lastText: 'Pick one of each?',
    summary: sum({ about: 'Adds phone alerts and a widget to the dashboard.', now: 'Mockups are ready; waiting for you to pick a design for each part.', forYou: ['Pick a design for each of the three parts'], done: ['Mac and phone alerts live', 'Widget redesign live'], next: 'Build the picked designs' }) }),
  base('Speed Audit', { state: 'ask', askKind: 'prompt', since: now - 3 * m, status: 'Question',
    choice: { at: now, questions: [{ question: 'Should I measure locally now, or wait for staging to be free?', header: 'Check', multi: false,
      options: [{ label: 'Switch now', description: 'Runs on this Mac; about 20 minutes' }, { label: 'Wait for staging', description: 'Uses staging once it is free' }] }] },
    summary: sum({ about: 'Finds where page load time goes and which fixes are worth it.', now: 'The staging server is busy; asking whether to measure locally instead.', steps: [{ t: 'Read the timing logs', done: true }, { t: 'Trace 10 page loads', done: true }, { t: 'Wait for staging', done: false }, { t: 'Re-run the slow pages', done: false }] }) }),
  base('App Screens', { since: now - 34 * m, model: 'claude-sonnet-5-5', lastTest: { passed: 412, failed: 0 }, ctxPct: 48, weekPerHour: 0.8, branch: 'feature/screens',
    agents: [{ id: 'a', name: 'pint', type: 'x', since: now - 5 * m, endedAt: null, background: true }, { id: 'b', name: 'tests', type: 'x', since: now - 50 * m, endedAt: now - 40 * m, background: true }],
    progress: { done: 11, total: 14, label: 'Screen 12: Audit log', source: 'plan', since: now - 3 * 3_600_000, items: plan.map((t, i) => ({ n: String(i + 1), t: t, done: i < 11 })) },
    summary: sum({ about: 'Builds the app's screens from the plan, one at a time, with tests.', now: '11 of 14 screens built and tested. Next: the last three.', done: ['Built 11 screens with tests', 'Fixed the broken links', 'Page loads under a second'], next: 'Build the last three screens, then a full test run.' }) }),
  base('Dashboard Card Fixes', { state: 'wait', waitsOn: 'Phone Alerts Widget', turnActive: false, since: now - 65 * m, project: 'Session Dashboard',
    summary: sum({ about: 'Small fixes to the board cards.', now: 'Waits on Phone Alerts Widget to finish before rebuilding the app.', steps: [{ t: 'Fix the badge', done: true }, { t: 'Fix the footer', done: true }, { t: 'Rebuild', done: false }] }) }),
  base('Docs Review', { state: 'idle', turnActive: false, since: now - 120 * m, pushed: true, lastTest: { passed: 128, failed: 0 },
    summary: sum({ about: 'Reviews the docs.', now: 'All done: the docs are checked and the report is written.', finished: { did: ['Docs checked', 'Report written'], left: [], later: [{ t: 'Recheck the links next week', where: '' }] } }) }),
];
const status = phoneStatus({ sessions, limits: { fiveHour: 12, sevenDay: 36 }, forecast: { runsOutAt: now + 9 * 3_600_000, resetsAt: now + 30 * 3_600_000, lasts: false } }, now);
const stub = `<script>Object.defineProperty(navigator,'standalone',{value:true});localStorage.setItem('dashToken','t');localStorage.setItem('dashSub','K');
window.fetch=async()=>({ok:true,status:200,json:async()=>(${JSON.stringify(status)}),text:async()=>''});
Object.defineProperty(navigator,'serviceWorker',{value:{register(){},ready:Promise.resolve({pushManager:{getSubscription:async()=>({})}})}});window.Notification={permission:'granted'};</script>`;
const html = page('K', '').replace('<head>', '<head>' + stub).replace(/\/icon\.png/g, `data:image/png;base64,${Buffer.from(ICON_PNG).toString("base64")}`);
// Chrome won't size a window under ~500 px, so the page is pinned to 402 px (an iPhone 17's width), then cropped.
const pinned = html.replace('</head>', '<style>html{width:402px;overflow:hidden}</style></head>');
const views = [['List', '', 1500], ['Working', '#s=Client%20Corrections', 1800], ['Asking', '#s=Signup%20Speed%20Audit', 1300], ['Finished', '#s=Partners%20Review', 1100]] as const;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
writeFileSync(join(out, 'phone.html'), pinned);
views.forEach(([t, hash, h]) => {
  const png = join(out, `phone-${t.toLowerCase()}.png`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=520,' + h, `--screenshot=${png}`, '--virtual-time-budget=3000', `file://${join(out, 'phone.html')}${hash}`], { stdio: 'ignore' });
});
writeFileSync(join(out, 'all.html'), `<body style="margin:0;background:#3a3d42;display:flex;gap:24px;padding:24px;align-items:flex-start;font:600 14px -apple-system">`
  + views.map(([t]) => `<div><div style="color:#fff;margin-bottom:8px">${t}</div><div style="width:402px;overflow:hidden"><img src="phone-${t.toLowerCase()}.png" style="display:block"></div></div>`).join('') + '</body>');
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=1780,1880', `--screenshot=${join(out, 'phone.png')}`, '--virtual-time-budget=2000', `file://${join(out, 'all.html')}`], { stdio: 'ignore' });
console.log('preview:', join(out, 'phone.png'));
