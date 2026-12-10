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
  base('Phone Alerts Widget', { state: 'idle', turnActive: false, since: now - 12 * m, project: 'Claude Interface', lastText: 'Pick one of each?',
    summary: sum({ about: 'Adds phone alerts and a widget to the dashboard.', now: 'Mockups are ready; waiting for you to pick a design for each part.', forYou: ['Pick a design for each of the three parts'], done: ['Mac and phone alerts live', 'Widget redesign live'], next: 'Build the picked designs' }) }),
  base('Speed Audit', { state: 'ask', askKind: 'prompt', since: now - 3 * m, status: 'Question',
    choice: { at: now, questions: [{ question: 'Should I measure locally now, or wait for staging to be free?', header: 'Check', multi: false,
      options: [{ label: 'Switch now', description: 'Runs on this Mac; about 20 minutes' }, { label: 'Wait for staging', description: 'Uses staging once it is free' }] }] },
    summary: sum({ about: 'Finds where page load time goes and which fixes are worth it.', now: 'The staging server is busy; asking whether to measure locally instead.', steps: [{ t: 'Read the timing logs', done: true }, { t: 'Trace 10 page loads', done: true }, { t: 'Wait for staging', done: false }, { t: 'Re-run the slow pages', done: false }] }) }),
  base('App Screens', { since: now - 34 * m, model: 'claude-sonnet-5-5', lastTest: { passed: 412, failed: 0 }, ctxPct: 48, weekPerHour: 0.8, branch: 'feature/screens',
    agents: [{ id: 'a', name: 'pint', type: 'x', since: now - 5 * m, endedAt: null, background: true }, { id: 'b', name: 'tests', type: 'x', since: now - 50 * m, endedAt: now - 40 * m, background: true }],
    progress: { done: 11, total: 14, label: 'Screen 12: Audit log', source: 'plan', since: now - 3 * 3_600_000, items: plan.map((t, i) => ({ n: String(i + 1), t: t, done: i < 11 })) },
    summary: sum({ about: 'Builds the app’s screens from the plan, one at a time, with tests.', now: '11 of 14 screens built and tested. Next: the last three.', done: ['Built 11 screens with tests', 'Fixed the broken links', 'Page loads under a second'], next: 'Build the last three screens, then a full test run.' }) }),
  base('Dashboard Card Fixes', { state: 'wait', waitsOn: 'Phone Alerts Widget', turnActive: false, since: now - 65 * m, project: 'Claude Interface',
    summary: sum({ about: 'Small fixes to the board cards.', now: 'Waits on Phone Alerts Widget to finish before rebuilding the app.', steps: [{ t: 'Fix the badge', done: true }, { t: 'Fix the footer', done: true }, { t: 'Rebuild', done: false }] }) }),
  base('Docs Review', { state: 'idle', turnActive: false, since: now - 120 * m, pushed: true, lastTest: { passed: 128, failed: 0 },
    summary: sum({ about: 'Reviews the docs.', now: 'All done: the docs are checked and the report is written.', finished: { did: ['Docs checked', 'Report written'], left: [], later: [{ t: 'Recheck the links next week', where: '' }] } }) }),
];
const h = 3_600_000;
const dv = (id: string, x: object) => ({ id, topic: 'menus', options: [] as string[], lasting: false, askedBy: ['Partners ticks'], askedAt: now - 3 * h, ...x });
const decisionItems = [
  dv('a', { question: 'Brand named only in the bio: ticked or unticked card?', recommend: 'Unticked card', action: 'went-ahead', lasting: true, askers: [{ name: 'Partners ticks', state: 'closed' }], options: ['Unticked card (Shown, but not confirmed)', 'Ticked card (Shown as a confirmed partner)', 'Leave it out (One fewer partner on the page)'],
    why: 'About 1 in 20 creator accounts name a brand only in their bio. A ticked card would show it as a confirmed partner.', undo: 'One line, behind the partners switch. Dev only.' }),
  dv('b', { question: 'Raise the late-lookup cap from 18 s to 20 s?', recommend: '20 s, behind the switch', action: 'went-ahead', askedBy: ['Speed lab'], askers: [{ name: 'Speed lab', state: 'idle' }], askedAt: now - 26 * h }),
  dv('c', { question: 'A festival the business sponsors: unticked card or leave it out?', recommend: 'unticked card', action: 'went-ahead', askedBy: ['Events'], askedAt: now - h }),
  dv('d', { question: 'Resync TikTok for creators daily instead of every 2 days?', recommend: 'Daily, creators only', action: 'skipped', lasting: true, askedBy: ['Sync cadence'], askedAt: now - 5 * h,
    options: ['Daily, creators only (+$0.002 a read, about $2 a month)', 'Daily for everyone (About $6 a month)', 'Keep every 2 days (No cost change)'],
    why: 'Creators post more often than businesses, so a 2-day gap shows videos that are already old.', undo: 'Only the cadence change. The rest went ahead.' }),
];
const decisions = { counts: { open: 4, wentAhead: 3, skipped: 1, stale: 1, oldestAt: now - 26 * h }, items: decisionItems as any, answeredToday: { count: 4, rules: 2 } };
const status = phoneStatus({ sessions, limits: { fiveHour: 12, sevenDay: 36 }, forecast: { runsOutAt: now + 9 * 3_600_000, resetsAt: now + 30 * 3_600_000, lasts: false }, decisions }, now);
const todo = { notes: 'Launch plan\n• soft start on a Monday\n  • tell the first five by phone\n• renewal is on the 14th\nNames for the email series: Start Here / First Week', todos: [
  { id: 'a', text: 'Finish the release checklist', list: 'today', at: now },
  { id: 'b', text: 'Decide on the corrections report', list: 'today', at: now, sentTo: 'Docs Review', sentAt: now },
  { id: 'c', text: 'Onboarding email series\n- three drafts from Claude\n- needs the new logo\n  - dark and light', list: 'inbox', at: now },
  { id: 'd', text: 'Weekly cost summary', list: 'inbox', at: now },
  { id: 'e', text: 'A much longer idea to check that wrapping works on a narrow phone screen without anything being cut off at the edge', list: 'inbox', at: now },
] };
const stub = `<script>Object.defineProperty(navigator,'standalone',{value:true});localStorage.setItem('dashToken','t');localStorage.setItem('dashSub','K');
window.fetch=async(u)=>({ok:true,status:200,json:async()=>(String(u).startsWith('/todo')?${JSON.stringify(todo)}:${JSON.stringify(status)}),text:async()=>''});
if(location.search.includes('edit'))addEventListener('load',()=>setTimeout(()=>{document.querySelector('.ti.inbox .more')?.click();setTimeout(()=>document.querySelector('[data-edit]')?.click(),150);},300));
if(location.search.includes('open'))addEventListener('load',()=>setTimeout(()=>{document.querySelector('.ti.today .tick')?.click();setTimeout(()=>document.querySelector('.ti.inbox .more')?.click(),200);},300));
if(location.search.includes('dec'))addEventListener('load',()=>setTimeout(()=>{document.querySelectorAll('.ti[data-dopen]')[Number(location.search.match(/dec(\\d)/)[1])]?.click();},300));
Object.defineProperty(navigator,'serviceWorker',{value:{register(){},ready:Promise.resolve({pushManager:{getSubscription:async()=>({})}})}});window.Notification={permission:'granted'};</script>`;
const html = page('K', '').replace('<head>', '<head>' + stub).replace(/\/icon\.png/g, `data:image/png;base64,${Buffer.from(ICON_PNG).toString("base64")}`);
// Chrome won't size a window under ~500 px, so the page is pinned to 402 px (an iPhone 17's width), then cropped.
const pinned = html.replace('</head>', '<style>html{width:402px;overflow:hidden}.undo{right:auto;width:374px}</style></head>');
const views = [['List', '', 1500], ['To do', '#todo', 1500], ['To do menu', '?open#todo', 1500], ['To do edit', '?edit#todo', 1500], ['Working', '#s=App%20Screens', 1800], ['Asking', '#s=Speed%20Audit', 1300], ['Decisions', '#decisions', 1300], ['Decisions open', '?dec0#decisions', 1500], ['Decisions skipped', '?dec3#decisions', 1500]] as const;
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
writeFileSync(join(out, 'phone.html'), pinned);
views.forEach(([t, hash, h]) => {
  const png = join(out, `phone-${t.toLowerCase().replace(/ /g, '-')}.png`);
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=520,' + h, `--screenshot=${png}`, '--virtual-time-budget=3000', `file://${join(out, 'phone.html')}${hash}`], { stdio: 'ignore' });
});
writeFileSync(join(out, 'all.html'), `<body style="margin:0;background:#3a3d42;display:flex;gap:24px;padding:24px;align-items:flex-start;font:600 14px -apple-system">`
  + views.map(([t]) => `<div><div style="color:#fff;margin-bottom:8px">${t}</div><div style="width:402px;overflow:hidden"><img src="phone-${t.toLowerCase().replace(/ /g, '-')}.png" style="display:block"></div></div>`).join('') + '</body>');
execFileSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--window-size=3840,1880', `--screenshot=${join(out, 'phone.png')}`, '--virtual-time-budget=2000', `file://${join(out, 'all.html')}`], { stdio: 'ignore' });
console.log('preview:', join(out, 'phone.png'));
