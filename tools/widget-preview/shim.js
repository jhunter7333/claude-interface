// A stand-in for Scriptable's widget API that draws with HTML (owner 10 Dec: review the widget before it goes live).
// It follows SwiftUI's rules as Scriptable uses them: rows centre vertically, columns align left, a stack with a set size
// centres what it holds, a spacer with no length takes the free room.
(() => {
  const px = v => `${v}px`;
  class Color { constructor(hex) { this.hex = hex; } }
  const sys = (w, n) => new Font(`${w} ${n}px -apple-system, "SF Pro Text", system-ui`);
  const mono = (w, n) => new Font(`${w} ${n}px ui-monospace, "SF Mono", Menlo, monospace`);
  class Font {
    constructor(css) { this.css = css; }
    static systemFont(n) { return sys(400, n); } static mediumSystemFont(n) { return sys(500, n); } static semiboldSystemFont(n) { return sys(600, n); } static boldSystemFont(n) { return sys(700, n); }
    static regularMonospacedSystemFont(n) { return mono(400, n); } static mediumMonospacedSystemFont(n) { return mono(500, n); } static semiboldMonospacedSystemFont(n) { return mono(600, n); } static boldMonospacedSystemFont(n) { return mono(700, n); }
  }
  class Size { constructor(w, h) { this.width = w; this.height = h; } }
  class Point { constructor(x, y) { this.x = x; this.y = y; } }
  class Rect { constructor(x, y, w, h) { Object.assign(this, { x, y, width: w, height: h }); } }
  class Path { constructor() { this.pts = []; } move(p) { this.pts.push(['m', p]); } addLine(p) { this.pts.push(['l', p]); } }
  class DrawContext {
    constructor() { this.c = document.createElement('canvas'); this.g = null; this.path = null; }
    set size(s) { this._s = s; this.c.width = s.width * 3; this.c.height = s.height * 3; this.g = this.c.getContext('2d'); this.g.scale(3, 3); this.g.lineCap = 'round'; }
    setStrokeColor(c) { this.g.strokeStyle = c.hex; } setFillColor(c) { this.g.fillStyle = c.hex; } setLineWidth(w) { this.g.lineWidth = w; }
    strokeEllipse(r) { this.g.beginPath(); this.g.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, 7); this.g.stroke(); }
    fillEllipse(r) { this.g.beginPath(); this.g.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, 7); this.g.fill(); }
    addPath(p) { this.path = p; }
    strokePath() { const g = this.g; g.beginPath(); for (const [k, p] of this.path.pts) k === 'm' ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y); g.stroke(); }
    getImage() { return { src: this.c.toDataURL(), size: this._s }; }
  }
  class WText {
    constructor(t) { this.el = document.createElement('div'); this.el.className = 'tx'; this.el.textContent = t; this.lineLimit = 1; }
    set font(f) { this.el.style.font = f.css; } set textColor(c) { this.el.style.color = c.hex; }
    set lineLimit(n) { this.el.style.webkitLineClamp = n || 'none'; this.el.dataset.lines = n; }
    set minimumScaleFactor(_) {}
  }
  class WImage { constructor(img) { this.el = document.createElement('img'); this.el.src = img.src; this.imageSize = img.size; } set imageSize(s) { this.el.style.width = px(s.width); this.el.style.height = px(s.height); } }
  class Stack {
    constructor(dir = 'h') { this.el = document.createElement('div'); this.el.className = `st ${dir}`; }
    layoutHorizontally() { this.el.classList.replace('v', 'h'); } layoutVertically() { this.el.classList.replace('h', 'v'); }
    centerAlignContent() { this.el.style.alignItems = 'center'; } topAlignContent() { this.el.style.alignItems = 'flex-start'; } bottomAlignContent() { this.el.style.alignItems = 'flex-end'; }
    set size(s) { if (s.width) { this.el.style.width = px(s.width); this.el.style.flexShrink = '0'; } if (s.height) { this.el.style.height = px(s.height); this.el.style.flexShrink = '0'; } if (s.width || s.height) this.el.classList.add('fixed'); }
    set backgroundColor(c) { this.el.style.background = c.hex; } set cornerRadius(r) { this.el.style.borderRadius = px(r); }
    setPadding(t, l, b, r) { this.el.style.padding = `${t}px ${r}px ${b}px ${l}px`; }
    set spacing(n) { this.el.style.gap = px(n); } set url(_) {}
    add(x) { this.el.appendChild(x.el); return x; }
    addText(t) { return this.add(new WText(t)); } addStack() { return this.add(new Stack('h')); } addImage(i) { return this.add(new WImage(i)); }
    addSpacer(n) { const s = document.createElement('div'); s.className = n == null ? 'sp flex' : 'sp'; if (n != null) s.style.setProperty('--n', px(n)); this.el.appendChild(s); }
  }
  class ListWidget extends Stack { constructor() { super('v'); this.el.classList.add('widget'); this.setPadding(16, 16, 16, 16); } set refreshAfterDate(_) {} }
  const stub = { Color, Font, Size, Point, Rect, Path, DrawContext, ListWidget };
  Object.assign(window, stub);
  window.Script = { setWidget: w => document.getElementById('frame').appendChild(w.el), complete() {} };
})();
