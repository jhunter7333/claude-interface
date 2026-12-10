// The phone's Home Screen page (owner 10 Dec: an Allow button and a basic read-only list), its service worker, and the
// Scriptable widget. Dark and flat like the board; orange only for "needs you". No data is in these files.
export const manifest = () => JSON.stringify({ name: 'Sessions', short_name: 'Sessions', start_url: '/', display: 'standalone', background_color: '#0b0b0b', theme_color: '#0b0b0b', icons: [{ src: '/icon.png', sizes: '180x180', type: 'image/png' }] });

export const sw = () => `self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || 'Session Dashboard', { body: d.body || '', tag: d.id, icon: '/icon.png', data: d }));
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
</style></head><body>
<section id="install" hidden><div class="top"><b>Sessions</b></div><p>In Safari, tap Share, then <b>Add to Home Screen</b>. Open Sessions from the Home Screen.</p></section>
<section id="pair" hidden><div class="top"><b>Sessions</b></div><p>On the Mac, click <b>Add phone</b> next to Alerts in the top bar and type the code here.</p>
<input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"><br><button class="go" id="pairb">Pair</button><div id="perr" class="err"></div></section>
<section id="allow" hidden><p>Alerts reach this phone when a session needs you.</p><button class="go" id="allowb">Allow notifications</button><div id="aerr" class="err"></div></section>
<main id="view"></main><div id="meta" class="meta"></div>
<script>
const $ = id => document.getElementById(id), KEY = '${publicKey}', VER = '${ver}';
// A newer page on the Mac: reload, so changes arrive without re-adding it (owner 10 Dec).
async function fresh() { try { const v = await (await fetch('/version', { cache: 'no-store' })).text(); if (VER && v && v !== VER) { location.reload(); return false; } } catch {} return true; }
const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
let token = localStorage.getItem('dashToken'), data = null;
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
function listView(d) {
  const needs = d.sessions.filter(s => s.needsYou), rest = d.sessions.filter(s => !s.needsYou), u = d.usage;
  const card = s => { const c = s.card || {}, tone = c.tone || 'idle', line = s.needsYou && s.line ? s.line : (c.now || s.line);
    const pct = s.progress && s.progress.total ? Math.round(100 * s.progress.done / s.progress.total) : null;
    return '<a class="card ' + tone + '" href="#s=' + encodeURIComponent(s.id) + '"><div class="hd"><div class="who"><div class="nm">' + esc(s.name) + '</div></div><span class="badge">' + esc(c.badge || s.state) + ' · ' + ago(s.since) + '</span></div>'
      + (line ? '<div class="ln">' + esc(line) + '</div>' : '') + (pct != null ? '<div class="bar"><i style="width:' + pct + '%"></i></div>' : '') + '</a>'; };
  return '<div class="top"><b>Sessions</b><span>' + clock(d.at) + '</span></div>'
    + '<div class="stats"><div class="stat' + (needs.length ? ' o' : '') + '"><b>' + needs.length + '</b><span>Need you</span></div><div class="stat"><b>' + d.sessions.length + '</b><span>Running</span></div>'
    + '<div class="stat"><b>' + (u.weekPct == null ? '—' : Math.round(u.weekPct) + '%') + '</b><span>Week' + (usageLine(u) ? ' · ' + usageLine(u) : '') + '</span></div></div>'
    + (needs.length ? '<div class="sec o">Needs you · ' + needs.length + '</div>' + needs.map(card).join('') : '')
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
function draw() {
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
    data = await r.json(); draw();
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
document.addEventListener('visibilitychange', async () => { if (!document.hidden && await fresh()) load(); });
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
export const widget = (host: string) => `// Session Dashboard widget (Scriptable). Read-only.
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
