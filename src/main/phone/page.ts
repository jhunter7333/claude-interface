import { notesTyped } from '../../shared/notes';
import { CLOSED_CONFIRM, closedWentAhead, sessionNote } from '../../shared/decisionNote';
// The phone's Home Screen page (owner 10 Dec: an Allow button and a basic read-only list), its service worker, and the
// Scriptable widget. Dark and flat like the board; orange only for "needs you". No data is in these files.
export const manifest = () => JSON.stringify({ name: 'Sessions', short_name: 'Sessions', start_url: '/', display: 'standalone', background_color: '#0b0b0b', theme_color: '#0b0b0b', icons: [{ src: '/icon.png', sizes: '180x180', type: 'image/png' }] });

export const sw = () => `self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || 'Claude Interface', { body: d.body || '', tag: d.id, icon: '/icon.png', data: d }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = '/#s=' + encodeURIComponent((e.notification.data || {}).id || '');
  e.waitUntil(clients.matchAll({ type: 'window' }).then(ws => { for (const w of ws) { w.navigate(url); return w.focus(); } return clients.openWindow(url); }));
});`;

/** 'ver' identifies this build of the page: the page reloads itself when the Mac serves a different one (owner 10 Dec).
 *  The list is the owner's pick B (numbers, then compact cards); tapping one opens the board's card, stacked (pick A). */
export const page = (publicKey: string, ver = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="theme-color" content="#0b0b0b"><link rel="apple-touch-icon" href="/icon.png"><link rel="manifest" href="/manifest.webmanifest"><title>Sessions</title>
<style>
:root{--bg:#0b0b0b;--pn:#121212;--edge:#232323;--tx:#e8e8e8;--dim:#8c8c8c;--dim2:#5e5e5e;--o:#ff6a2b;--busy:#b49cf0;--waiting:#6aa8f0;--testing:#e8c34a;--problem:#e0564a;--fin:#7fbf8a;--c:#5e5e5e}
*{box-sizing:border-box}html,body{background:var(--bg)}
body{margin:0;padding:calc(env(safe-area-inset-top) + 12px) 14px calc(env(safe-area-inset-bottom) + 28px);color:var(--tx);font:15px/1.4 -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%}
.mono,.badge,.chip,.ph,.sec,.stat span,.stat b,.kv,.meta,input,button,.back{font-family:ui-monospace,"SF Mono",Menlo,monospace}
[hidden]{display:none!important}
.turn{--c:var(--o)}.busy{--c:var(--busy)}.waiting{--c:var(--waiting)}.testing{--c:var(--testing)}.problem{--c:var(--problem)}.fin{--c:var(--fin)}
.top{display:flex;justify-content:space-between;align-items:baseline;margin:0 2px 12px}.top b{font:600 22px -apple-system,system-ui,sans-serif}.top span{font-size:11px;color:var(--dim)}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.stat{background:var(--pn);border:1px solid var(--edge);padding:10px 11px}.stat b{font-size:22px;font-weight:600;display:block;line-height:1.15}.stat span{font-size:9.5px;font-weight:500;letter-spacing:.08em;color:var(--dim);text-transform:uppercase}
.stat.o b,.stat.o span{color:var(--o)}.stat .w{color:var(--o)}
.sec{font-size:10.5px;font-weight:500;letter-spacing:.1em;color:var(--dim2);text-transform:uppercase;margin:18px 2px 8px}.sec.o{color:var(--o)}
.card{display:block;background:var(--pn);border:1px solid var(--edge);border-left:3px solid var(--c);padding:10px 12px 11px;margin-bottom:8px;color:inherit;text-decoration:none}
.card:active{background:#181818}
.hd{display:flex;gap:10px;align-items:flex-start}.who{flex:1;min-width:0}
.nm{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rl{color:var(--dim);font-size:12px}
.badge{font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;border:1px solid var(--c);color:var(--c);padding:3px 6px;white-space:nowrap}
.ln{font-size:13px;color:#a8a8a8;margin-top:5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.card.turn .ln{color:#e6cdbf}
.bar{height:3px;background:#262626;margin-top:9px}.bar i{display:block;height:3px;background:var(--c)}
.back{display:inline-block;font-size:12px;color:var(--dim);padding:6px 0 12px;text-decoration:none}
.dh{display:flex;gap:12px;align-items:center;margin-bottom:12px}.dh img{width:44px;height:44px;border-radius:50%;flex:none}
.dh .nm{font-size:18px;white-space:normal}
.about{border-left:2px solid #333;padding:2px 0 2px 10px;color:#bdbdbd;font-size:13px;margin-bottom:10px}.about .k{font-size:10px;color:var(--dim2);letter-spacing:.1em;margin-right:6px;font-family:ui-monospace,Menlo,monospace}
.big{font-size:17px;line-height:1.45;color:#e2e2e2;margin:0 0 10px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}.chip{font-size:10.5px;padding:3px 7px;border:1px solid var(--edge);color:var(--dim)}
.chip.o{color:var(--o);border-color:#5a2a14}.chip.g{color:var(--fin);border-color:#2a4a30}.chip.b{color:var(--waiting);border-color:#24456e}
.pn{background:var(--pn);border:1px solid var(--edge);padding:11px 12px;margin-bottom:8px}
.ph{font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);display:flex;justify-content:space-between;gap:8px}
.pn ul,.pn ol{margin:7px 0 0;padding-left:18px}.pn li{margin:4px 0;color:#d0d0d0;font-size:13.5px}
.empty{color:var(--dim2);font-size:13px;margin-top:6px}
.yb{border-color:#5a2a14;background:#1a100b}.yb .ph{color:var(--o)}.yb li{color:#eee}
.q{margin-top:8px}.q .qt{font-size:14px;margin-bottom:4px}.opt{border:1px solid var(--edge);padding:8px 10px;margin-top:6px;font-size:13.5px}.opt small{display:block;color:var(--dim);font-size:12px}
.note{margin-top:8px;font-size:11px;color:var(--dim);font-family:ui-monospace,Menlo,monospace}
.bign{display:flex;align-items:baseline;gap:10px;margin:8px 0}.bign b{font:300 30px -apple-system,system-ui,sans-serif}.bign small{color:var(--dim2);font-size:14px}.bign span{font-size:13px;color:#ccc}
.segs{display:flex;gap:2px;height:5px}.segs s{flex:1;background:#262626}.segs s.d{background:var(--c)}.segs s.c{background:#f0f0f0}.segs s.y{background:var(--o)}
.segs.est s.d{opacity:.6}
.rows{margin-top:8px}.rows .r{display:flex;gap:8px;font-size:13px;padding:5px 0;color:#bdbdbd}.rows .r i{width:7px;height:7px;margin-top:6px;background:#333;flex:none}
.rows .r b{font:11px ui-monospace,Menlo,monospace;color:#777;min-width:30px;padding-top:2px}.rows .r.d i{background:var(--c)}.rows .r.c i,.rows .r.y i{background:#f0f0f0}.rows .r.c{color:#fff}.rows .r.y i{background:var(--o)}
.rows .r em{margin-left:auto;font:10px ui-monospace,Menlo,monospace;color:var(--dim);font-style:normal;padding-top:3px}.rows .r.fold,.rows .r.more{color:var(--dim2)}
.team .tm{padding:6px 0;border-top:1px solid #1d1d1d}.team .tm:first-child{border:0}.team .tm .a{display:flex;justify-content:space-between;gap:8px;font-size:13.5px}.team .tm em{font:10.5px ui-monospace,Menlo,monospace;color:var(--dim);font-style:normal}
.team .tm .l{font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.team .bar{margin-top:5px}.team .bar i{background:var(--busy)}.team .bar i.f{background:var(--fin)}
.nx{font-size:13.5px;margin-top:6px;color:#d0d0d0}
.kv{display:grid;grid-template-columns:auto 1fr;gap:5px 14px;font-size:12px;margin-top:8px}.kv span:nth-child(odd){color:var(--dim2)}.kv .w{color:var(--o)}.kv .g{color:var(--fin)}
.meta{font-size:11px;color:var(--dim2);margin:16px 2px 0}
p{color:var(--dim);line-height:1.5}input{all:unset;border:1px solid #333;padding:10px 12px;font-size:18px;letter-spacing:.3em;width:9em;color:var(--tx)}
button{all:unset;display:inline-block;margin:12px 0;padding:10px 14px;border:1px solid #333;color:var(--tx);font-size:13px;cursor:pointer}button.go{border-color:var(--o);color:var(--o)}
.err{color:var(--problem);font-size:13px}
.tabs{display:flex;border:1px solid var(--edge);margin:0 0 12px}.tabs a{flex:1;text-align:center;padding:10px 0;font:500 11px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--dim);text-decoration:none}
.tabs a.on{background:#1a1a1a;color:#fff;box-shadow:inset 0 -2px 0 var(--o)}.tabs i{font-style:normal;background:var(--o);color:#111;padding:1px 5px;margin-left:7px;font-weight:700}
.td button{all:unset;cursor:pointer;-webkit-tap-highlight-color:transparent;box-sizing:border-box}
.td textarea{all:unset;display:block;box-sizing:border-box;width:100%;min-height:22px;font:16px/22px -apple-system,system-ui,sans-serif;color:var(--tx);white-space:pre-wrap;overflow-wrap:anywhere}
.td textarea::placeholder{color:#5a5a5a}
.td .add{display:flex;gap:10px;align-items:flex-start;background:#0e0e0e;border:1px solid #333;padding:11px 12px}.td .add:focus-within{border-color:#666}
.td .plus{flex:none;color:var(--o);font:600 17px/22px ui-monospace,Menlo,monospace}
.td .addto{display:flex;gap:6px;align-items:center;margin:8px 0 0}
.td .addto button,.td .acts button{font:11px ui-monospace,Menlo,monospace;padding:8px 12px;border:1px solid #333;color:#bbb;background:#151515}
.td .addto button.on{border-color:var(--o);color:var(--o);background:#1d110b}.td .addto .go{margin-left:auto;background:var(--o);border-color:var(--o);color:#111;font-weight:700;padding:8px 18px}
.td .ti{display:flex;gap:10px;align-items:flex-start;padding:12px 2px;border-bottom:1px solid #1b1b1b}
.td .ti.today{background:#1a110c;border:1px solid #4a2414;padding:11px 10px;margin-bottom:6px}
.td .n{flex:none;width:11px;font:700 14px/22px ui-monospace,Menlo,monospace;color:var(--o)}
.td .tick{flex:none;width:22px;height:22px;border:1.5px solid #5e5e5e}
.td .t{flex:1;min-width:0;display:flex;flex-direction:column;font-size:15px;line-height:22px;overflow-wrap:anywhere}
.td .t .l2{color:#b8b8b8;font-size:14px;line-height:20px}
.td .t .pt{position:relative;padding-left:14px;color:#c8c8c8;font-size:14px;line-height:20px}.td .t .pt:before{content:"";position:absolute;left:3px;top:8px;width:4px;height:4px;background:#777}
.td .t .pt.sub{margin-left:14px}.td .t .pt.sub:before{background:none;border:1px solid #666;width:3px;height:3px}
.td .t .sent{font:11px/16px ui-monospace,Menlo,monospace;color:var(--busy);margin-top:3px}
.td .more{flex:none;width:28px;height:22px;text-align:center;color:#8a8a8a;font:700 16px/18px -apple-system,system-ui,sans-serif;letter-spacing:1px}
.td .ti.open{border-bottom:0;padding-bottom:8px}.td .ti.today.open{padding-bottom:11px}
.td .acts{display:flex;flex-wrap:wrap;gap:6px;padding:0 0 12px 32px;border-bottom:1px solid #1b1b1b}.td .ti.today + .acts{border:0;padding:2px 0 10px 32px}
.td .acts .del{color:#f08a80;border-color:#4a2020}
.td .edit textarea{background:#0a0a0a;border:1px solid #555;padding:8px 10px;margin-bottom:8px}
.td .notes{background:#0e0e0e;border:1px solid var(--edge);padding:11px 12px;min-height:132px}.td .notes:focus{border-color:#666}
.td .sec{display:flex;justify-content:space-between}.td .sec em{font-style:normal;color:var(--dim2);text-transform:none;letter-spacing:0}
.td .empty{margin:2px 2px 6px}
.undo{position:fixed;left:14px;right:14px;bottom:calc(env(safe-area-inset-bottom) + 14px);display:flex;justify-content:space-between;align-items:center;gap:10px;background:#1e1e1e;border:1px solid #3a3a3a;padding:11px 12px;font:12px ui-monospace,Menlo,monospace;color:#ddd;z-index:5}
.undo span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.undo button{all:unset;flex:none;color:var(--o);padding:2px 6px;cursor:pointer}
/* Decisions tab (owner 10 Dec): the To do tab's rows; a tap folds the row open in place. */
.tabs i.q{background:#333;color:#ddd}
.tabs i.q.late{background:var(--o);color:#111}
.dc .sec.g{color:var(--fin)}
.dc .n.g{color:var(--fin)} .dc .n.s{color:var(--dim)}
.dc .t .dm{font:11px/16px ui-monospace,Menlo,monospace;color:var(--dim2);margin-top:3px}
.dc .t .dm .late{color:var(--o)}
.dc .fold{flex:none;width:22px;height:22px;text-align:center;color:#8a8a8a;font:12px/22px ui-monospace,Menlo,monospace}
.dc .dx{padding:0 0 14px 23px;border-bottom:1px solid #1b1b1b}
.dc .why{font-size:14px;line-height:20px;color:#bdbdbd;margin:0}
.dc .ops{margin-top:10px}
.dc .opt{display:flex;gap:10px;align-items:flex-start;width:100%;margin-top:6px;padding:10px 12px;background:#0e0e0e;border:1px solid var(--edge);color:var(--tx)}
.dc .opt i{flex:none;width:12px;height:12px;margin-top:4px;border-radius:50%;border:1px solid #5a5a5a}
.dc .opt span{flex:1;min-width:0;font-size:14.5px;line-height:20px}
.dc .opt small{font-size:12.5px;line-height:18px}
.dc .opt em{flex:none;font:normal 10px/20px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}
.dc .opt.did{border-color:#2a4a30;background:#0f1610}
.dc .opt.did i{border-color:var(--fin);background:var(--fin);box-shadow:inset 0 0 0 2px #0f1610}
.dc .opt.did em{color:var(--fin)}
.dc .own{display:flex;gap:8px;align-items:flex-start;margin-top:8px;background:#0e0e0e;border:1px solid #333;padding:10px 12px}
.dc .own textarea{font-size:15px;line-height:20px;min-height:20px}
.dc .own button{flex:none;font:11px/20px ui-monospace,Menlo,monospace;color:var(--dim)}
.dc .acts{padding:10px 0 0;border:0;align-items:center}
.dc .acts .ok{color:var(--fin);border-color:#2a4a30}
.dc .acts .rule{margin-left:auto;display:flex;gap:8px;align-items:center;border:0;background:none;padding:8px 0;color:var(--dim)}
.dc .acts .rule b{width:16px;height:16px;border:1.5px solid var(--fin);background:var(--fin);box-sizing:border-box}
.dc .acts .rule b.off{background:none}
.dc .kv{grid-template-columns:76px 1fr;margin-top:12px;padding-top:10px;border-top:1px solid #1d1d1d;font-family:-apple-system,system-ui,sans-serif;font-size:13px;line-height:18px;color:#a8a8a8}
.dc .kv span:nth-child(odd){font:10px/18px ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase}
.dc .done{display:flex;gap:10px;align-items:center;width:100%;padding:14px 2px;border-bottom:1px solid #1b1b1b;font:10.5px ui-monospace,Menlo,monospace;letter-spacing:.1em;text-transform:uppercase;color:var(--dim2)}
.dc .foot-note{font-size:12.5px;line-height:18px;color:var(--dim2);margin:12px 2px 0}
</style></head><body>
<section id="install" hidden><div class="top"><b>Sessions</b></div><p>In Safari, tap Share, then <b>Add to Home Screen</b>. Open Sessions from the Home Screen.</p></section>
<section id="pair" hidden><div class="top"><b>Sessions</b></div><p>On the Mac, click <b>Add phone</b> next to Alerts in the top bar and type the code here.</p>
<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"><br><button class="go" id="pairb">Pair</button><div id="perr" class="err"></div></section>
<section id="allow" hidden><p>Alerts reach this phone when a session needs you.</p><button class="go" id="allowb">Allow notifications</button><div id="aerr" class="err"></div></section>
<main id="view"></main><div id="meta" class="meta"></div><div id="undo" class="undo" hidden><span id="undot"></span><button id="undob">Undo</button></div><div id="dundo" class="undo" hidden><span id="dundot"></span><button id="dundob">Undo</button></div>
<script>
const $ = id => document.getElementById(id), KEY = '${publicKey}', VER = '${ver}';
${notesTyped.toString()}
${sessionNote.toString()}
${closedWentAhead.toString()}
const CLOSED_CONFIRM = ${JSON.stringify(CLOSED_CONFIRM)};
// A newer page on the Mac: reload, so changes arrive without re-adding it (owner 10 Dec).
async function fresh() { try { const v = await (await fetch('/version', { cache: 'no-store' })).text(); if (VER && v && v !== VER) { location.reload(); return false; } } catch {} return true; }
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let token = localStorage.getItem('dashToken'), data = null, todo = null;
const show = (id, on) => { $(id).hidden = !on; };
const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clock = t => { const d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
const hour = t => { const d = new Date(t), h = d.getHours(); return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('en-AU', { weekday: 'short' }) + ' ') + (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : Math.round(m / 1440) + 'd'; };
async function api(path, init = {}) { return fetch(path, { ...init, headers: { 'content-type': 'application/json', ...(token ? { 'x-dash-token': token } : {}), ...(init.headers || {}) } }); }
async function subscribed() { try { const r = await navigator.serviceWorker.ready; return localStorage.getItem('dashSub') === KEY && !!(await r.pushManager.getSubscription()) && Notification.permission === 'granted'; } catch { return false; } }
async function subscribe() {
  $('aerr').textContent = '';
  try {
    if (await Notification.requestPermission() !== 'granted') { $('aerr').textContent = 'Notifications are off for Sessions in Settings.'; return; }
    const reg = await navigator.serviceWorker.ready, key = Uint8Array.from(atob(KEY.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe(); // an address made with other keys is refused
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const r = await api('/subscribe', { method: 'POST', body: JSON.stringify(sub) });
    if (r.status === 401) return unpair();
    if (!r.ok) throw new Error('the Mac said ' + r.status);
    localStorage.setItem('dashSub', KEY); show('allow', false);
  } catch (e) { $('aerr').textContent = 'That didn\\'t work: ' + e.message; }
}
function unpair() { token = null; localStorage.removeItem('dashToken'); localStorage.removeItem('dashSub'); render(); }

const usageLine = u => u.runsOutAt && u.resetsAt && u.runsOutAt < u.resetsAt ? '<span class="w">runs out ~' + hour(u.runsOutAt) + '</span>' : u.resetsAt ? 'resets ' + hour(u.resetsAt) : '';
// Decisions in Needs you (owner 10 Dec): under the blocking sessions; grey until one is over 24 h, then orange. Opens the Decisions tab.
function decisionsRow(d) {
  const dc = d.decisions, n = dc ? dc.open : 0; if (!n) return '';
  const oldest = Math.min.apply(null, dc.items.map(x => x.askedAt)), late = Date.now() - oldest > 86400000, first = dc.items.slice().sort((a, b) => a.askedAt - b.askedAt)[0];
  return '<a class="card dnr' + (late ? ' turn' : '') + '" href="#decisions"><div class="hd"><div class="who"><div class="nm">Decisions</div></div><span class="badge">' + n + ' waiting · oldest ' + dage(oldest) + '</span></div>'
    + (first ? '<div class="ln">' + esc(first.question) + '</div>' : '') + '</a>';
}
function listView(d) {
  const dn = d.decisions ? d.decisions.open : 0;
  const needs = d.sessions.filter(s => s.needsYou), rest = d.sessions.filter(s => !s.needsYou), u = d.usage;
  const card = s => { const c = s.card || {}, tone = c.tone || 'idle', line = s.needsYou && s.line ? s.line : (c.now || s.line);
    const pct = s.progress && s.progress.total ? Math.round(100 * s.progress.done / s.progress.total) : null;
    return '<a class="card ' + tone + '" href="#s=' + encodeURIComponent(s.id) + '"><div class="hd"><div class="who"><div class="nm">' + esc(s.name) + '</div></div><span class="badge">' + esc(c.badge || s.state) + ' · ' + ago(s.since) + '</span></div>'
      + (line ? '<div class="ln">' + esc(line) + '</div>' : '') + (pct != null ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') + '</a>'; };
  return '<div class="top"><b>Sessions</b><span>' + clock(d.at) + '</span></div>' + tabs('sessions')
    + '<div class="stats"><div class="stat' + (needs.length ? ' o' : '') + '"><b>' + needs.length + '</b><span>Need you</span></div><div class="stat"><b>' + d.sessions.length + '</b><span>Running</span></div>'
    + '<div class="stat"><b>' + (u.weekPct == null ? '—' : Math.round(u.weekPct) + '%') + '</b><span>Week' + (usageLine(u) ? ' · ' + usageLine(u) : '') + '</span></div></div>'
    + (needs.length ? '<div class="sec o">Needs you · ' + needs.length + '</div>' + needs.map(card).join('') : (dn ? '<div class="sec">Needs you · 0</div>' : ''))
    + decisionsRow(d)
    + '<div class="sec">' + (rest.length ? 'Running · ' + rest.length : 'Nothing else running') + '</div>' + rest.map(card).join('');
}
function detailView(s) {
  const c = s.card || {}, tone = c.tone || 'idle', fy = c.forYou || { items: [] }, p = c.progress || { kind: 'none' }, pr = c.pair;
  let h = '<a class="back" href="#">‹ Sessions</a><div class="dh ' + tone + '"><img src="/icon.png" alt=""><div class="who"><div class="nm">' + esc(s.name) + '</div><div class="rl">' + esc(c.sub || '') + '</div></div><span class="badge">' + esc(c.badge || s.state) + '</span></div>';
  if (c.about) h += '<div class="about"><span class="k">ABOUT</span>' + esc(c.about) + '</div>';
  if (c.now) h += '<div class="big">' + esc(c.now) + '</div>';
  h += '<div class="chips">' + (c.chips || []).map(x => '<span class="chip ' + x.c + '">' + esc(x.t) + '</span>').join('') + '<span class="chip">' + ago(s.since) + ' in state</span></div>';
  if (fy.items.length || (fy.questions && fy.questions.length)) {
    h += '<div class="pn yb"><div class="ph"><span>' + esc(fy.title) + '</span><span>' + (fy.items.length > 1 ? fy.items.length : '') + '</span></div>';
    if (fy.items.length) h += '<ol>' + fy.items.map(x => '<li>' + esc(x) + '</li>').join('') + '</ol>';
    (fy.questions || []).forEach(q => { h += '<div class="q"><div class="qt">' + esc(q.q) + '</div>' + q.options.map(o => '<div class="opt">' + esc(o.label) + (o.description ? '<small>' + esc(o.description) + '</small>' : '') + '</div>').join('') + '</div>'; });
    if (fy.note) h += '<div class="note">' + esc(fy.note) + '</div>';
    h += '</div>';
  }
  if (p.kind === 'count') {
    h += '<div class="pn ' + tone + '"><div class="ph"><span>' + esc(p.title) + '</span><span>' + esc(p.meta) + '</span></div><div class="bign"><b>' + p.n + '</b><small>/ ' + p.of + '</small><span>' + esc(p.cur) + '</span></div>'
      + '<div class="segs' + (p.est ? ' est' : '') + '">' + (p.of > 40 ? '<s class="d" style="flex:' + p.n + '"></s><s style="flex:' + Math.max(0, p.of - p.n) + '"></s>' : p.segs.map(x => '<s class="' + x + '"></s>').join('')) + '</div>'
      + (p.rows.length ? '<div class="rows">' + p.rows.map(r => '<div class="r ' + r.k + '"><i></i><b>' + esc(r.n) + '</b><span>' + esc(r.t) + '</span>' + (r.note ? '<em>' + esc(r.note) + '</em>' : '') + '</div>').join('') + '</div>' : '') + '</div>';
  } else if (p.kind === 'team') {
    h += '<div class="pn"><div class="ph"><span>Sessions</span><span>' + esc(p.meta) + '</span></div><div class="team">' + p.rows.map(r => '<div class="tm"><div class="a"><span>' + esc(r.name) + '</span><em>' + esc(r.meta) + '</em></div><div class="l">' + esc(r.label) + '</div><div class="bar"><i class="' + (r.fin ? 'f' : '') + '" style="width:' + r.pct + '%"></i></div></div>').join('') + '</div></div>';
  }
  if (pr) {
    // Empty panels are left out on the phone: nothing to read there.
    const list = xs => '<ul>' + xs.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    if (pr.left.items && pr.left.items.length) h += '<div class="pn"><div class="ph"><span>' + esc(pr.left.title) + '</span></div>' + list(pr.left.items) + '</div>';
    if (pr.right.text && pr.right.text !== '—') h += '<div class="pn"><div class="ph"><span>' + esc(pr.right.title) + '</span></div><div class="nx">' + esc(pr.right.text) + '</div></div>';
    else if (pr.right.items && pr.right.items.length) h += '<div class="pn"><div class="ph"><span>' + esc(pr.right.title) + '</span></div>' + list(pr.right.items) + '</div>';
  }
  if (c.details && c.details.length) h += '<div class="pn"><div class="ph"><span>Details</span></div><div class="kv">' + c.details.map(([k, v, w]) => '<span>' + esc(k) + '</span><span class="' + (w || '') + '">' + esc(v) + '</span>').join('') + '</div></div>';
  return h;
}

// To do on the phone (owner 10 Dec): today's 3, the inbox and free notes, kept in step with the Mac drawer. Ticking deletes, with Undo.
const NL = String.fromCharCode(10);
let decOpen = null, decOwn = '', decRule = {}, decPend = null, decTimer = null, addTo = 'inbox', tdOpen = null, tdEdit = null, notesDirty = false, notesTimer = null, undoItem = null, undoTimer = null;
const tabs = on => { const dc = data && data.decisions, dn = dc ? data.decisions.open - (decPend ? 1 : 0) : 0;
  return '<div class="tabs"><a href="#"' + (on === 'sessions' ? ' class="on"' : '') + '>Sessions</a><a href="#todo"' + (on === 'todo' ? ' class="on"' : '') + '>To do' + (todo && todo.todos.length ? '<i>' + todo.todos.length + '</i>' : '') + '</a>'
    + '<a href="#decisions"' + (on === 'decisions' ? ' class="on"' : '') + '>Decisions' + (dn > 0 ? '<i class="q' + (dc.stale ? ' late' : '') + '">' + dn + '</i>' : '') + '</a></div>'; };
const lines = t => String(t).split(NL).map((l, i) => { const s = l.trimStart(), sub = l.length - s.length >= 2;
  if (/^[-*•] /.test(s)) return '<span class="pt' + (sub ? ' sub' : '') + '">' + esc(s.slice(2)) + '</span>';
  return s ? '<span class="' + (i ? 'l2' : 'l1') + '">' + esc(l) + '</span>' : ''; }).join('');
function todoItem(t, i, list) {
  const id = esc(t.id);
  let h = '<div class="ti ' + list + (tdOpen === t.id && tdEdit !== t.id ? ' open' : '') + '">' + (list === 'today' ? '<span class="n">' + (i + 1) + '</span>' : '') + '<button class="tick" data-tick="' + id + '" aria-label="Done"></button>';
  if (tdEdit === t.id) h += '<div class="t edit"><textarea id="tded" rows="1">' + esc(t.text) + '</textarea><div class="addto"><button data-save="' + id + '" class="go" style="margin:0">Save</button><button data-cancel="1">Cancel</button></div></div></div>';
  else h += '<div class="t" data-more="' + id + '">' + lines(t.text) + (t.sentTo ? '<span class="sent">→ sent to ' + esc(t.sentTo) + '</span>' : '') + '</div><button class="more" data-more="' + id + '" aria-label="More">···</button></div>';
  if (tdOpen === t.id && tdEdit !== t.id) h += '<div class="acts">' + (list === 'today' ? '<button data-move="inbox" data-id="' + id + '">↓ To inbox</button>' : (todo.todos.filter(x => x.list === 'today').length < 3 ? '<button data-move="today" data-id="' + id + '">↑ To today</button>' : ''))
    + '<button data-edit="' + id + '">Edit</button><button class="del" data-tick="' + id + '">Delete</button></div>';
  return h;
}
function todoLists() {
  const today = todo.todos.filter(t => t.list === 'today'), inbox = todo.todos.filter(t => t.list === 'inbox');
  return '<div class="sec o"><span>Today\\'s 3</span><em>' + today.length + ' of 3</em></div>' + (today.length ? today.map((t, i) => todoItem(t, i, 'today')).join('') : '<div class="empty">Nothing for today yet. Add one, or tap ··· on an inbox item.</div>')
    + '<div class="sec"><span>Inbox · ' + inbox.length + '</span></div>' + (inbox.length ? inbox.map((t, i) => todoItem(t, i, 'inbox')).join('') : '<div class="empty">Ideas and next steps go here.</div>');
}
const grow = el => { if (el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; } };
function todoShell() {
  return '<div class="top"><b>Sessions</b><span id="tdclock"></span></div>' + '<div id="tdtabs">' + tabs('todo') + '</div>'
    + '<div class="td"><div class="add"><span class="plus">+</span><textarea id="tdin" rows="1" placeholder="Add an idea or a to-do…"></textarea></div>'
    + '<div class="addto"><button data-to="today">Today</button><button data-to="inbox">Inbox</button><button class="go" id="tdadd">Add</button></div>'
    + '<div id="tdl"></div><div class="sec"><span>Notes</span><em id="nst"></em></div><textarea id="notes" class="notes" placeholder="Anything that isn\\'t a to-do. Start a line with - for dot points."></textarea></div>';
}
function drawTodo() {
  if (!$('tdl')) { $('view').innerHTML = todoShell(); grow($('notes')); }
  document.querySelectorAll('[data-to]').forEach(b => b.classList.toggle('on', b.dataset.to === addTo));
  $('tdtabs').innerHTML = tabs('todo');
  if (data) $('tdclock').textContent = clock(data.at);
  if (!todo) { $('tdl').innerHTML = '<div class="empty">Loading…</div>'; return; }
  if (!tdEdit) $('tdl').innerHTML = todoLists();
  const n = $('notes'); if (n && document.activeElement !== n && !notesDirty) { n.value = todo.notes || ''; grow(n); }
}
async function todoCall(path, body) {
  const r = await api(path, { method: 'POST', body: JSON.stringify(body) });
  if (r.status === 401) { unpair(); return null; }
  if (!r.ok) throw new Error(String(r.status));
  return path === '/todo' ? r.json() : null;
}
async function todoDo(body) { try { const d = await todoCall('/todo', body); if (d) { todo = d; drawTodo(); } } catch { $('meta').textContent = "Couldn't save. Is Tailscale on?"; } }
function tickItem(id) {
  const t = todo.todos.find(x => x.id === id); if (!t) return;
  undoItem = { todo: t, index: todo.todos.filter(x => x.list === t.list).indexOf(t) };
  tdOpen = null; todoDo({ op: 'remove', id });
  $('undot').textContent = 'Removed “' + t.text.split(NL)[0].slice(0, 40) + '”'; show('undo', true);
  clearTimeout(undoTimer); undoTimer = setTimeout(() => { show('undo', false); undoItem = null; }, 7000);
}
// The Decisions strip and the To do strip are separate: ticking a to-do never cancels a pending decision (owner 10 Dec).
$('dundob').onclick = () => { if (!decPend) return; decPend = null; clearTimeout(decTimer); show('dundo', false); drawDecisions(); };
$('undob').onclick = () => { if (undoItem) todoDo({ op: 'restore', todo: undoItem.todo, index: undoItem.index }); undoItem = null; show('undo', false); };
$('view').addEventListener('click', e => {
  const b = e.target.closest('[data-tick],[data-more],[data-move],[data-edit],[data-save],[data-cancel],[data-to],#tdadd'); if (!b) return;
  const d = b.dataset;
  if (d.to) { addTo = d.to; drawTodo(); }
  else if (b.id === 'tdadd') { const v = $('tdin').value.trim(); if (!v) return; $('tdin').value = ''; grow($('tdin')); todoDo({ op: 'add', text: v, list: addTo }); }
  else if (d.tick) tickItem(d.tick);
  else if (d.more) { tdOpen = tdOpen === d.more ? null : d.more; drawTodo(); }
  else if (d.move) { tdOpen = null; todoDo({ op: 'move', id: d.id, list: d.move }); }
  else if (d.edit) { tdEdit = d.edit; tdOpen = null; $('tdl').innerHTML = todoLists(); const t = $('tded'); grow(t); t.focus(); }
  else if (d.save) { const v = $('tded').value.trim(); tdEdit = null; if (v) todoDo({ op: 'edit', id: d.save, text: v }); else drawTodo(); }
  else if (d.cancel) { tdEdit = null; drawTodo(); }
});
$('view').addEventListener('input', e => {
  const t = e.target; if (t.tagName === 'TEXTAREA') grow(t);
  if (t.id === 'dwn') decOwn = t.value;
  if (t.id !== 'notes') return;
  const dot = notesTyped(t.value, t.selectionStart, e.inputType, e.data); if (dot) { t.value = dot.v; t.setSelectionRange(dot.caret, dot.caret); grow(t); }
  notesDirty = true; $('nst').textContent = 'saving…'; clearTimeout(notesTimer);
  notesTimer = setTimeout(async () => { const v = t.value; try { await todoCall('/notes', { text: v }); if (todo) todo.notes = v; notesDirty = false; $('nst').textContent = 'saved'; } catch { $('nst').textContent = 'not saved'; } }, 700);
});
// Decisions on the phone (owner 10 Dec): the pile as the Mac drawer shows it. Tap a row to open it in place; an answer goes
// out after 5 seconds (Undo until then). The first answer wins: if the Mac or the Decisions session got there first, it says so.
const decs = () => (data && data.decisions) || { open: 0, stale: 0, items: [], answeredToday: { count: 0, rules: 0 } };
const dparts = o => { const m = /^(.*?)\\s+\\(([^()]*)\\)$/.exec(String(o).trim()); return m ? { label: m[1], cost: m[2] } : { label: String(o).trim(), cost: '' }; };
const dage = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 60 ? m + 'm' : m < 2880 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
function decRow(x, n) {
  const open = decOpen === x.id, ahead = x.action === 'went-ahead', rec = dparts(x.recommend).label, id = esc(x.id), late = Date.now() - x.askedAt > 86400000;
  let h = '<div class="ti' + (open ? ' open' : '') + '" data-dopen="' + id + '"><span class="n ' + (ahead ? 'g' : 's') + '">' + n + '</span><div class="t"><span>' + esc(x.question) + '</span><span class="l2">' + (ahead ? 'Did: ' : 'Recommends: ') + esc(rec) + '</span>'
    + '<span class="dm">' + esc((x.askedBy || []).join(', ')) + ' · ' + (late ? '<span class="late">' + dage(x.askedAt) + '</span>' : dage(x.askedAt)) + (sessionNote(x) ? ' · ' + esc(sessionNote(x)) : '') + '</span></div><button class="fold" aria-label="' + (open ? 'Fold' : 'Open') + '">' + (open ? '▾' : '▸') + '</button></div>';
  if (!open) return h;
  const did = (x.options || []).findIndex(o => dparts(o).label.toLowerCase() === rec.toLowerCase()), rule = x.id in decRule ? decRule[x.id] : !!x.lasting;
  h += '<div class="dx">' + (x.why ? '<p class="why">' + esc(x.why) + '</p>' : '');
  if (x.options && x.options.length) h += '<div class="ops">' + x.options.map((o, i) => { const p = dparts(o), tag = i === did ? (ahead ? 'did this' : 'recommended') : '';
    return '<button class="opt' + (ahead && i === did ? ' did' : '') + '" data-dopt="' + i + '" data-id="' + id + '"><i></i><span>' + esc(p.label) + (p.cost ? '<small>' + esc(p.cost) + '</small>' : '') + '</span>' + (tag ? '<em>' + tag + '</em>' : '') + '</button>'; }).join('') + '</div>';
  h += '<div class="own"><textarea id="dwn" rows="1" placeholder="Or write your own…">' + esc(decOwn) + '</textarea><button data-dsend="1" data-id="' + id + '">Send</button></div>';
  h += '<div class="acts">' + (ahead ? '<button class="ok" data-dkeep="1" data-id="' + id + '">Keep</button><button data-dundo="1" data-id="' + id + '">Undo</button>' : '')
    + '<button class="rule" data-drule="1" data-id="' + id + '" aria-pressed="' + rule + '"><b class="' + (rule ? '' : 'off') + '"></b>Make it a rule</button></div>';
  h += '<div class="kv">' + (x.undo ? '<span>' + (ahead ? 'To undo' : 'Skipped') + '</span><span>' + esc(x.undo) + '</span>' : '') + '<span>Asked by</span><span>' + esc((x.askedBy || []).join(', ') + ' · ' + clock(x.askedAt)) + '</span>' + (sessionNote(x) ? '<span>Session</span><span>' + esc(sessionNote(x)) + '</span>' : '') + '</div></div>';
  return h;
}
function drawDecisions() {
  const d = decs(), items = d.items.filter(x => !(decPend && decPend.id === x.id));
  const went = items.filter(x => x.action === 'went-ahead'), skipped = items.filter(x => x.action === 'skipped');
  let n = 0; const rows = xs => xs.map(x => decRow(x, ++n)).join(''), at = d.answeredToday;
  $('view').innerHTML = '<div class="top"><b>Sessions</b><span>' + (data ? clock(data.at) : '') + '</span></div>' + tabs('decisions') + '<div class="td dc">'
    + (went.length ? '<div class="sec g">Went ahead · ' + went.length + '<em>tap one to open</em></div>' + rows(went) : '')
    + (skipped.length ? '<div class="sec">Skipped · ' + skipped.length + '<em>waiting on you</em></div>' + rows(skipped) : '')
    + (items.length ? '' : '<div class="empty">Nothing waiting for you.</div>')
    + (at.count ? '<div class="done"><span>▸</span>Answered today · ' + at.count + (at.rules ? ' · ' + at.rules + ' became rules' : '') + '</div>' : '')
    + '<p class="foot-note">Questions that stop a session aren’t listed here. They show on its card in Sessions.</p></div>';
  $('meta').textContent = data ? 'Updated ' + clock(data.at) : '';
}
async function decFlush() {
  clearTimeout(decTimer); const p = decPend; if (!p) return;
  decPend = null; show('dundo', false);
  try {
    const r = await api('/decision', { method: 'POST', body: JSON.stringify(p.body), keepalive: true });
    if (r.status === 401) return unpair();
    if (r.status === 409) $('meta').textContent = 'Already answered somewhere else.';
    else if (!r.ok) throw new Error(String(r.status));
  } catch { $('meta').textContent = "Couldn't send. Is Tailscale on?"; }
  load();
}
function decAnswer(x, text, undo) {
  // Overruling what a closed session did: nothing will undo it, so ask first.
  if (undo && closedWentAhead(x) && !confirm(CLOSED_CONFIRM)) return;
  decFlush();
  decPend = { id: x.id, body: { id: x.id, text, rule: x.id in decRule ? decRule[x.id] : !!x.lasting, undo } };
  decOpen = null; decOwn = '';
  $('dundot').textContent = 'Sent “' + x.question.slice(0, 40) + '”'; show('dundo', true);
  decTimer = setTimeout(decFlush, 5000);
  drawDecisions();
}
$('view').addEventListener('click', e => {
  const b = e.target.closest('[data-dopen],[data-dopt],[data-dsend],[data-dkeep],[data-dundo],[data-drule]'); if (!b) return;
  const d = b.dataset, id = d.id || d.dopen, x = decs().items.find(i => i.id === id); if (!x) return;
  const ahead = x.action === 'went-ahead', rec = dparts(x.recommend).label.toLowerCase(), didAt = (x.options || []).findIndex(o => dparts(o).label.toLowerCase() === rec);
  if (d.dopen) { decOpen = decOpen === id ? null : id; decOwn = ''; drawDecisions(); }
  else if (d.dopt != null) { const i = Number(d.dopt), p = dparts(x.options[i] || ''); decAnswer(x, p.label, ahead && didAt >= 0 && p.label.toLowerCase() !== rec); }
  else if (d.dsend) { const v = ($('dwn') || {}).value; if (v && v.trim()) decAnswer(x, v.trim(), false); }
  else if (d.dkeep) decAnswer(x, 'yes, keep it', false);
  else if (d.dundo) decAnswer(x, 'undo it', true);
  else if (d.drule) { decRule[id] = !(id in decRule ? decRule[id] : !!x.lasting); drawDecisions(); }
});
async function loadTodo() { try { const r = await api('/todo'); if (r.ok) todo = await r.json(); } catch {} }
function draw() {
  if (location.hash === '#decisions') { if (document.activeElement && document.activeElement.id === 'dwn') return; drawDecisions(); return; }
  if (location.hash === '#todo') { drawTodo(); $('meta').textContent = data ? 'Updated ' + clock(data.at) : ''; return; }
  if (!data) return;
  const id = decodeURIComponent((location.hash.match(/s=([^&]*)/) || [])[1] || '');
  const s = id && data.sessions.find(x => x.id === id);
  $('view').innerHTML = s ? detailView(s) : listView(data);
  $('meta').textContent = (s ? '' : '') + 'Updated ' + clock(data.at);
}
async function load() {
  if (!token) return;
  try {
    const r = await api('/status');
    if (r.status === 401) return unpair();
    data = await r.json(); await loadTodo(); draw();
  } catch { $('meta').textContent = "Can't reach the Mac. Is Tailscale on?"; }
}
async function render() {
  show('install', !standalone); show('pair', standalone && !token);
  show('allow', standalone && !!token && !(await subscribed()));
  load();
}
$('pairb').onclick = async () => {
  $('perr').textContent = '';
  const r = await api('/pair', { method: 'POST', body: JSON.stringify({ code: $('code').value, name: 'iPhone' }) }).catch(() => null);
  if (!r || !r.ok) { $('perr').textContent = 'That code didn\\'t work. Make a new one on the Mac.'; return; }
  token = (await r.json()).token; localStorage.setItem('dashToken', token); render();
};
$('allowb').onclick = subscribe;
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
addEventListener('hashchange', () => { draw(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', async () => { if (document.hidden) { decFlush(); return; } if (await fresh()) load(); });
setInterval(async () => { if (!document.hidden && await fresh()) load(); }, 30000);
render();
</script></body></html>`;

/** What you paste into Scriptable once (owner 10 Dec): each run it fetches the latest widget from the Mac, so a new look
 *  needs no new paste. The last copy is kept, for when the Mac can't be reached. */
export const loader = (host: string) => `// Sessions widget loader for Scriptable. Paste once; the widget itself comes from the Mac each refresh.
const HOST = args.widgetParameter || '${host.replace(/[^\w.:-]/g, '')}';
const fm = FileManager.local(), cache = fm.joinPath(fm.documentsDirectory(), 'sessions-widget.js');
let code = null;
try { const r = new Request('https://' + HOST + '/widget-main.js'); r.timeoutInterval = 8; const s = await r.loadString(); if (r.response.statusCode === 200) { code = s; fm.writeString(cache, s); } } catch (e) {}
if (!code && fm.fileExists(cache)) code = fm.readString(cache);
if (code) await new (Object.getPrototypeOf(async function () {}).constructor)(code)();
else { const w = new ListWidget(); w.backgroundColor = new Color('#0b0b0b'); const t = w.addText("Can't reach the Mac. Is Tailscale on?"); t.textColor = new Color('#8c8c8c'); t.font = Font.regularMonospacedSystemFont(12); if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium(); Script.complete(); }
`;

/** The widget itself (owner 10 Dec: designed, larger, more key info; nothing cut off). Small, medium and large. The board's
 *  look: near-black, flat, mono labels, orange only for "needs you". Fetched fresh by the loader on each refresh.
 *  Check changes with tools/widget-preview before they go live: the phone runs whatever this returns. */
export const widget = (host: string) => `// Claude Interface widget (Scriptable). Read-only.
const URL_ = 'https://' + (args.widgetParameter || '${host.replace(/[^\w.:-]/g, '')}');
const K = 'dash-token';
const BG = new Color('#0b0b0b'), CARD = new Color('#151515'), TRACK = new Color('#333333');
const O = new Color('#ff6a2b'), TX = new Color('#ededed'), DIM = new Color('#8c8c8c'), DIM2 = new Color('#5e5e5e');
// The board's colours: by the card's tone when the Mac sends it, else by the state word.
const TONE = { turn: '#ff6a2b', busy: '#b49cf0', waiting: '#6aa8f0', testing: '#e8c34a', problem: '#e0564a', fin: '#7fbf8a', idle: '#5e5e5e' };
const STATE = { Working: '#b49cf0', Waiting: '#6aa8f0', Ready: '#5e5e5e', Finished: '#7fbf8a', Stalled: '#e0564a', Stopped: '#e0564a', Idle: '#5e5e5e' };
const PAD = 14;
const fam = config.widgetFamily || 'large';
// Apple's widget width for this screen, less the padding: the width the rows share.
const SW = Device.screenSize().width;
const WIDE = SW >= 428 ? 364 : SW >= 414 ? 360 : SW >= 402 ? 345 : SW >= 390 ? 338 : SW >= 375 ? 329 : 321;
const CW = WIDE - 2 * PAD;

const mono = (n, w) => (w === 'b' ? Font.semiboldMonospacedSystemFont(n) : w === 'm' ? Font.mediumMonospacedSystemFont(n) : Font.regularMonospacedSystemFont(n));
const clock = t => { const d = new Date(t), h = d.getHours(); return (h % 12 || 12) + ':' + String(d.getMinutes()).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
const hour = t => { const d = new Date(t), h = d.getHours(), day = d.toDateString() === new Date().toDateString() ? '' : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] + ' '; return day + (h % 12 || 12) + (h < 12 ? ' am' : ' pm'); };
const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'now' : m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd'; };
const colorOf = s => (s.needsYou ? O : new Color((s.card && TONE[s.card.tone]) || STATE[s.state] || '#5e5e5e'));
const text = (st, t, font, color, lines) => { const x = st.addText(String(t)); x.font = font; x.textColor = color; x.lineLimit = lines || 1; return x; };
/** A row that starts at the left edge: content, then a flexible spacer. */
const line = parent => { const r = parent.addStack(); r.layoutHorizontally(); r.centerAlignContent(); return r; };

function ring(pct, size, w) {
  const dc = new DrawContext(); dc.size = new Size(size, size); dc.opaque = false; dc.respectScreenScale = true;
  const c = size / 2, r = c - w / 2 - 0.5;
  dc.setStrokeColor(TRACK); dc.setLineWidth(w); dc.strokeEllipse(new Rect(c - r, c - r, 2 * r, 2 * r));
  const p = Math.max(0, Math.min(1, pct / 100));
  if (p > 0) {
    const path = new Path(), n = Math.max(2, Math.round(120 * p));
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + 2 * Math.PI * p * i / n, pt = new Point(c + r * Math.cos(a), c + r * Math.sin(a)); if (i) path.addLine(pt); else path.move(pt); }
    dc.addPath(path); dc.setStrokeColor(p >= 0.9 ? O : TX); dc.setLineWidth(w); dc.strokePath();
  }
  return dc.getImage();
}
function dot(parent, color, size) { const d = parent.addStack(); d.size = new Size(size, size); d.cornerRadius = size / 2; d.backgroundColor = color; return d; }
function usageWords(u) {
  if (u.runsOutAt && u.resetsAt && u.runsOutAt < u.resetsAt) return { t: 'Usage runs out ~' + hour(u.runsOutAt), warn: true };
  return { t: u.resetsAt ? 'Usage lasts · resets ' + hour(u.resetsAt) : '', warn: false };
}

/** SESSIONS on the left; on the right the update time, or what 'right' draws instead. */
function header(w, d, right) {
  const h = line(w);
  dot(h, d && d.sessions.some(s => s.needsYou) ? O : DIM2, 6);
  h.addSpacer(6); text(h, 'SESSIONS', mono(9.5, 'm'), DIM);
  h.addSpacer();
  if (right) right(h); else if (d) text(h, clock(d.at), mono(9.5), DIM2);
}
/** C's numbers (owner's pick C1, 10 Dec): need you, running, and the week ring, without boxes. */
function stats(w, d) {
  const row = line(w), needs = d.sessions.filter(s => s.needsYou).length;
  const num = (v, label, color) => { const c = row.addStack(); c.layoutVertically(); text(c, v, mono(22, 'b'), color); text(c, label, mono(8.5, 'm'), color === TX ? DIM : color); };
  num(needs, 'NEED YOU', needs ? O : DIM2); row.addSpacer(16);
  num(d.sessions.length, 'RUNNING', TX); row.addSpacer(16);
  const wk = d.usage.weekPct, img = row.addImage(ring(wk == null ? 0 : wk, 26, 3.5)); img.imageSize = new Size(26, 26);
  row.addSpacer(8);
  const cv = row.addStack(); cv.layoutVertically();
  text(cv, wk == null ? '—' : Math.round(wk) + '%', mono(15, 'b'), wk >= 90 ? O : TX);
  text(cv, 'WEEK' + (d.usage.fiveHourPct != null ? ' · 5H ' + Math.round(d.usage.fiveHourPct) + '%' : ''), mono(8.5, 'm'), DIM);
  row.addSpacer();
}
/** A small progress bar, 'width' wide, in the session's colour. */
function bar(parent, s, width) {
  const t = parent.addStack(); t.size = new Size(width, 3); t.backgroundColor = TRACK; t.cornerRadius = 1.5; t.layoutHorizontally();
  const p = s.progress && s.progress.total ? Math.min(1, s.progress.done / s.progress.total) : 0;
  if (p > 0) { const f = t.addStack(); f.size = new Size(Math.max(2, Math.round(width * p)), 3); f.backgroundColor = colorOf(s); f.cornerRadius = 1.5; }
  t.addSpacer();
}
/** One session as a row: dot, name, bar, state and time; under it the question, or what it is doing now. */
function row(w, s, lines) {
  const c = w.addStack(); c.layoutVertically(); c.url = URL_ + '/#s=' + encodeURIComponent(s.id);
  const top = line(c);
  dot(top, colorOf(s), 7); top.addSpacer(8);
  text(top, s.name.length > 20 ? s.name.slice(0, 19).trimEnd() + '…' : s.name, Font.semiboldSystemFont(12.5), TX);
  top.addSpacer(); top.addSpacer(6);
  if (s.progress && s.progress.total) { bar(top, s, 40); top.addSpacer(8); }
  const st = text(top, s.state.toUpperCase() + ' · ' + ago(s.since), mono(8.5, 'm'), colorOf(s)); st.minimumScaleFactor = 0.8;
  const say = s.needsYou ? s.line : (s.card && s.card.now) || s.line;
  if (say) { c.addSpacer(2); const r = line(c); r.addSpacer(15); text(r, say, Font.systemFont(11), s.needsYou ? new Color('#e6c9b8') : DIM, lines); r.addSpacer(); }
}
/** One session as a card; the reason gets 'lines' lines (0: none). */
function card(w, s, lines, pad) {
  const c = w.addStack(); c.layoutVertically(); c.backgroundColor = CARD; c.cornerRadius = 10; c.setPadding(pad, 11, pad, 11);
  c.url = URL_ + '/#s=' + encodeURIComponent(s.id);
  const top = line(c);
  dot(top, colorOf(s), 7); top.addSpacer(8);
  // Cut long names here so the state on the right always fits (iOS would squeeze both).
  text(top, s.name.length > 22 ? s.name.slice(0, 21).trimEnd() + '…' : s.name, Font.semiboldSystemFont(13), TX);
  top.addSpacer(); top.addSpacer(8);
  const tag = s.state.toUpperCase() + (s.progress && s.progress.total ? ' ' + s.progress.done + '/' + s.progress.total : '') + ' · ' + ago(s.since);
  const st = text(top, tag, mono(9, 'm'), s.needsYou ? O : DIM); st.minimumScaleFactor = 0.75;
  if (lines && s.line) {
    c.addSpacer(3);
    const r = line(c); r.addSpacer(15);
    text(r, s.line, Font.systemFont(11.5), DIM, lines);
    r.addSpacer();
  }
}

function build(d, err) {
  const w = new ListWidget(); w.backgroundColor = BG; w.url = URL_; w.setPadding(PAD, PAD, PAD, PAD);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  if (!d) { header(w, d); w.addSpacer(10); text(w, err || "Can't reach the Mac", Font.systemFont(12), DIM, 3); w.addSpacer(); return w; }
  const all = [...d.sessions.filter(s => s.needsYou), ...d.sessions.filter(s => !s.needsYou)];
  const needs = all.filter(s => s.needsYou).length;

  if (fam === 'small') {
    header(w, d);
    w.addSpacer(8);
    text(w, needs, mono(34, 'b'), needs ? O : DIM2);
    text(w, needs === 1 ? 'NEEDS YOU' : 'NEED YOU', mono(8.5, 'm'), needs ? O : DIM2);
    if (needs) { w.addSpacer(5); text(w, all[0].name, Font.semiboldSystemFont(12), TX); }
    w.addSpacer();
    const f = line(w);
    const wk = d.usage.weekPct, img = f.addImage(ring(wk || 0, 16, 2.5)); img.imageSize = new Size(16, 16);
    f.addSpacer(6); text(f, wk == null ? '—' : Math.round(wk) + '%', mono(10, 'm'), TX);
    f.addSpacer(); text(f, all.length + ' RUNNING', mono(9, 'm'), DIM2);
    return w;
  }

  if (fam === 'medium') {
    header(w, d, h => {
      if (needs) { text(h, needs + ' NEED YOU', mono(9.5, 'm'), O); h.addSpacer(10); }
      const wk = d.usage.weekPct, img = h.addImage(ring(wk || 0, 12, 2)); img.imageSize = new Size(12, 12); h.addSpacer(5);
      text(h, (wk == null ? '—' : Math.round(wk) + '%') + ' WEEK', mono(9.5, 'm'), wk >= 90 ? O : DIM);
    });
    w.addSpacer(9);
    if (!all.length) { text(w, 'Nothing running', Font.systemFont(12), DIM); w.addSpacer(); return w; }
    const shown = all.slice(0, 3);
    shown.forEach((s, i) => { if (i) w.addSpacer(5); card(w, s, 0, 7); });
    w.addSpacer();
    return w;
  }

  header(w, d);
  w.addSpacer(8);
  stats(w, d);
  w.addSpacer(8);
  if (!all.length) text(w, 'Nothing running', Font.systemFont(12), DIM);
  // Six rows fit with one line each; with four or fewer, each gets two lines so nothing is cut. More show as "+N MORE".
  const shown = all.slice(0, 6), lines = all.length <= 4 ? 2 : 1;
  shown.forEach((s, i) => {
    if (i) { w.addSpacer(5); const hr = w.addStack(); hr.size = new Size(CW, 0.5); hr.backgroundColor = new Color('#1e1e1e'); w.addSpacer(5); }
    row(w, s, lines);
  });
  w.addSpacer();
  const f = line(w);
  const u = usageWords(d.usage); text(f, u.t, mono(9, 'm'), u.warn ? O : DIM2);
  f.addSpacer();
  const dn = d.decisions && d.decisions.open;
  if (dn) { text(f, dn + ' DECISION' + (dn === 1 ? '' : 'S'), mono(9, 'm'), d.decisions.stale ? O : DIM); f.addSpacer(10); }
  const more = all.length - shown.length; text(f, more > 0 ? '+' + more + ' MORE' : 'Updated ' + clock(d.at), mono(9, 'm'), DIM2);
  return w;
}

async function pair() {
  const a = new Alert(); a.title = 'Pair with the Mac'; a.message = 'On the Mac, click Add phone next to Alerts, then type the code.';
  a.addTextField('000000'); a.addAction('Pair'); a.addCancelAction('Cancel');
  if (await a.presentAlert() < 0) return false;
  const r = new Request(URL_ + '/pair'); r.method = 'POST'; r.headers = { 'content-type': 'application/json' };
  r.body = JSON.stringify({ code: a.textFieldValue(0), name: 'Widget' });
  try { const j = await r.loadJSON(); if (j.token) { Keychain.set(K, j.token); return true; } } catch (e) {}
  const f = new Alert(); f.title = "That code didn't work"; f.addAction('OK'); await f.presentAlert(); return false;
}
async function status() {
  const r = new Request(URL_ + '/status'); r.headers = { 'x-dash-token': Keychain.get(K) }; r.timeoutInterval = 10;
  const j = await r.loadJSON();
  if (r.response.statusCode === 401) { Keychain.remove(K); return null; }
  return j;
}
let d = null, err = null;
if (!Keychain.contains(K) && !config.runsInWidget) await pair();
if (!Keychain.contains(K)) err = 'Open Scriptable and run this script to pair';
else { try { d = await status(); if (!d) err = 'This phone was removed. Run the script to pair again.'; } catch (e) { err = "Can't reach the Mac. Is Tailscale on?"; } }
const w = build(d, err);
if (config.runsInWidget) Script.setWidget(w); else if (fam === 'small') await w.presentSmall(); else if (fam === 'medium') await w.presentMedium(); else await w.presentLarge();
Script.complete();
`;
