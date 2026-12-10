const REFRESH_MS = 60 * 1000;      // local stats every minute; plan limits every 5 min (main decides)
const STALE_MS = 6 * 60 * 1000;    // older plan-limit readings are labelled "as of …"
const SCALE_MIN = 0.75, SCALE_MAX = 1.6; // keep in sync with src/settings.js

const panel = document.getElementById('panel');
let settings = null;
let data = null;

// ---------- formatting ----------

const clamp = (n) => Math.max(0, Math.min(100, n));

function formatTokens(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
}

function countdown(iso) {
  const mins = Math.max(0, Math.round((new Date(iso) - Date.now()) / 60000));
  const h = Math.floor(mins / 60), m = mins % 60;
  return `${h ? h + 'h ' : ''}${m}m`;
}

function resetDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { weekday: 'short' }) + ' ' +
    d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function formatAgo(date) {
  const s = Math.round((Date.now() - date) / 1000);
  if (s < 60) return `${s} sec ago`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} hr ago`;
}

// ---------- tiny DOM helper ----------

function h(tag, props, ...children) {
  const svg = ['svg', 'circle', 'path', 'rect'].includes(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'width%') el.style.width = v + '%';
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}

const ICONS = {
  clock: () => h('svg', { class: 'icon', viewBox: '0 0 24 24' }, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 7v5h-4' })),
  week: () => h('svg', { class: 'icon', viewBox: '0 0 24 24' }, h('rect', { x: 3, y: 5, width: 16, height: 14, rx: 2 }), h('path', { d: 'M3 9h16M7 3v4M15 3v4' }), h('circle', { class: 'solid', cx: 18, cy: 17, r: 3.5 })),
  today: () => h('svg', { class: 'icon', viewBox: '0 0 24 24' }, h('rect', { x: 3, y: 5, width: 18, height: 15, rx: 2 }), h('path', { d: 'M3 9h18M8 3v4M16 3v4' }), h('path', { class: 'dots', d: 'M7.5 13h.01M12 13h.01M16.5 13h.01M7.5 16.5h.01M12 16.5h.01M16.5 16.5h.01' })),
  total: () => h('svg', { class: 'icon', viewBox: '0 0 24 24' }, h('path', { d: 'M4 20V10M10 20V4M16 20v-7M22 20H2' })),
  refresh: () => h('svg', { viewBox: '0 0 24 24' }, h('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66' }), h('path', { d: 'M20 4v5h-5' })),
  gear: () => h('svg', { viewBox: '0 0 24 24' }, h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z' })),
  close: () => h('svg', { viewBox: '0 0 24 24' }, h('path', { d: 'M6 6l12 12M18 6L6 18' })),
};

// ---------- data -> metric list (shared by all layouts) ----------

// Percentage limits (5-hour, weekly).
function limitMetrics() {
  const m = settings.metrics, out = [];
  const add = (key, d, label, short, icon, bar, fmtLong, fmtShort) => {
    if (!m[key]) return;
    const item = { key, label, short, icon, bar, available: d.available };
    if (d.available) {
      item.percent = clamp(d.percent);
      // never present an old reading as fresh: label it with its real age
      const stale = !!d.error || Date.now() - new Date(d.seenAt) > STALE_MS;
      item.stale = stale;
      const age = stale ? (d.error ? 'Refresh failed · as of ' : 'As of ') + formatAgo(new Date(d.seenAt)) : '';
      if (m.resetCountdown) {
        item.reset = fmtLong(d.resetsAt) + (stale ? ' · ' + age.charAt(0).toLowerCase() + age.slice(1) : '');
        item.resetShort = fmtShort(d.resetsAt);
      } else if (stale) {
        item.reset = age;
      }
      if (d.error) item.title = d.error;
    } else {
      item.reason = d.reason;
    }
    out.push(item);
  };
  add('fiveHour', data.fiveHour, '5-Hour Window', '5-Hour', 'clock', 'bar-1',
    (iso) => 'Resets in ' + countdown(iso), countdown);
  add('weekly', data.weekly, 'Weekly', 'Weekly', 'week', 'bar-2',
    (iso) => 'Resets ' + resetDate(iso), resetDate);
  return out;
}

// Number stats (today + total).
function statMetrics() {
  const m = settings.metrics, t = data.today, tot = data.total, out = [];
  const add = (key, group, label, short, src, value) => {
    if (m[key]) out.push({ key, group, label, short, available: src.available, value: src.available ? value() : null });
  };
  add('todayMessages', 'today', 'Messages', 'Messages', t, () => String(t.messages));
  add('todayTokens', 'today', 'Tokens', 'Tokens', t, () => formatTokens(t.tokens));
  add('inputTokens', 'today', 'Input tokens', 'Input', t, () => formatTokens(t.input));
  add('outputTokens', 'today', 'Output tokens', 'Output', t, () => formatTokens(t.output));
  add('cacheTokens', 'today', 'Cache tokens', 'Cache', t, () => formatTokens(t.cache));
  add('totalTokens', 'total', 'Tokens', 'Total', tot, () => formatTokens(tot.tokens));
  return out;
}

// ---------- shared pieces ----------

const iconBtn = (icon, title, onclick, id) => h('button', { class: 'icon-btn', title, onclick, id }, ICONS[icon]());
const refreshBtn = () => {
  const b = iconBtn('refresh', 'Refresh', () => refresh(true), 'refresh');
  if (refreshing) b.classList.add('loading');
  return b;
};
const updatedText = (cls) => settings.metrics.lastUpdated
  ? h('span', { class: cls, id: 'updated' }, 'Updated ' + formatAgo(new Date(data.fetchedAt)))
  : null;

// ---------- layouts ----------

function renderBox() {
  const limits = limitMetrics(), stats = statMetrics();
  const today = stats.filter((s) => s.group === 'today');
  const total = stats.filter((s) => s.group === 'total');

  const header = h('header', { class: 'row header' },
    h('h1', null, 'Claude Usage'),
    data.plan ? h('span', { class: 'badge' }, data.plan) : null);

  const limitBlock = (l) => h('div', { class: 'limit' },
    h('div', { class: 'row' },
      h('div', { class: 'label' }, ICONS[l.icon](), h('span', null, l.label)),
      h('span', { class: 'pct' + (l.key === 'fiveHour' ? ' big' : '') }, l.available ? Math.round(l.percent) + '%' : '—')),
    h('div', { class: 'track' }, h('div', { class: 'fill ' + l.bar, 'width%': l.available ? l.percent : 0 })),
    l.available
      ? (l.reset ? h('div', { class: 'sub' + (l.stale ? ' warn' : ''), title: l.title }, l.reset) : null)
      : h('div', { class: 'sub warn' }, l.reason));

  // note: these numbers come from Claude Code transcripts on this PC only
  const statSection = (title, icon, note, items) => h('section', { class: 'section' },
    h('div', { class: 'label' }, ICONS[icon](), h('span', null, title)),
    h('div', { class: 'section-note' }, note),
    items.map((s) => h('div', { class: 'row stat' }, h('span', null, s.label + ':'), h('span', null, s.available ? s.value : '—'))));

  return [
    header,
    limits.length ? h('section', { class: 'section' }, limits.map(limitBlock)) : null,
    today.length ? statSection('Today', 'today', 'On this device', today) : null,
    total.length ? statSection('All Time', 'total', 'History kept on this device', total) : null,
    h('footer', { class: 'section footer' },
      // without the timestamp, refresh moves into the Settings/Quit row (no empty row)
      settings.metrics.lastUpdated ? h('div', { class: 'row' }, updatedText('sub'), refreshBtn()) : null,
      h('div', { class: 'row' },
        h('button', { class: 'text-btn', onclick: () => window.claumeter.openSettings() }, 'Settings'),
        settings.metrics.lastUpdated ? null : refreshBtn(),
        h('button', { class: 'text-btn', onclick: () => window.claumeter.quit() }, 'Quit'))),
  ];
}

const RING_R = 26, RING_C = 2 * Math.PI * RING_R;

function ring(percent, bar, text) {
  const arc = percent == null ? null : h('circle', {
    class: 'ring-arc ' + bar, cx: 32, cy: 32, r: RING_R,
    'stroke-dasharray': RING_C.toFixed(2),
    'stroke-dashoffset': (RING_C * (1 - percent / 100)).toFixed(2),
    transform: 'rotate(-90 32 32)',
  });
  return h('div', { class: 'ring' },
    h('svg', { viewBox: '0 0 64 64' },
      h('circle', { class: 'ring-track' + (percent == null ? ' full' : ''), cx: 32, cy: 32, r: RING_R }), arc),
    h('span', { class: 'ring-value' }, text));
}

function renderCircle() {
  const items = [
    ...limitMetrics().map((l) => h('div', { class: 'cell' },
      ring(l.available ? l.percent : 0, l.bar, l.available ? Math.round(l.percent) + '%' : '—'),
      h('div', { class: 'cell-label' }, l.short),
      l.available
        ? (l.resetShort ? h('div', { class: 'cell-sub' + (l.stale ? ' warn' : '') }, l.resetShort) : null)
        : h('div', { class: 'cell-sub warn', title: l.reason }, 'No data'))),
    ...statMetrics().map((s) => h('div', { class: 'cell' },
      ring(null, null, s.available ? s.value : '—'),
      h('div', { class: 'cell-label' }, s.group === 'total' ? 'Total tokens' : s.short),
      h('div', { class: 'cell-sub' }, s.group === 'total' ? 'local history' : 'today'))),
  ];
  const grid = h('div', { class: 'grid' }, items);
  grid.classList.add('cols-' + Math.max(1, Math.min(3, items.length)));
  const hasLocal = statMetrics().length > 0;
  return [
    items.length ? grid : h('div', { class: 'empty' }, 'No metrics enabled'),
    hasLocal ? h('div', { class: 'caption' }, 'Messages & tokens · on this device') : null,
    h('div', { class: 'mini-footer' },
      updatedText('tiny') || h('span'),
      h('div', { class: 'btns' }, refreshBtn(),
        iconBtn('gear', 'Settings', () => window.claumeter.openSettings()),
        iconBtn('close', 'Quit', () => window.claumeter.quit()))),
  ];
}

function renderHorizontal() {
  const items = [
    ...limitMetrics().map((l) => h('div', { class: 'h-item' },
      h('div', { class: 'h-top' }, h('span', { class: 'h-label' }, l.short),
        h('span', { class: 'h-value' }, l.available ? Math.round(l.percent) + '%' : '—')),
      h('div', { class: 'track slim' }, h('div', { class: 'fill ' + l.bar, 'width%': l.available ? l.percent : 0 })),
      l.available
        ? (l.resetShort ? h('div', { class: 'h-sub' + (l.stale ? ' warn' : '') }, l.resetShort) : null)
        : h('div', { class: 'h-sub warn', title: l.reason }, 'No data'))),
    ...statMetrics().map((s) => h('div', { class: 'h-item stat-item' },
      h('span', { class: 'h-label' }, s.group === 'total' ? 'Total tokens' : s.short + ' today'),
      h('span', { class: 'h-value' }, s.available ? s.value : '—'),
      h('span', { class: 'h-sub' }, s.group === 'total' ? 'Local history' : 'On this device'))),
  ];
  return [
    h('div', { class: 'h-items' }, items.length ? items : h('div', { class: 'empty' }, 'No metrics enabled')),
    h('div', { class: 'h-controls' },
      h('div', { class: 'btns' }, refreshBtn(),
        iconBtn('gear', 'Settings', () => window.claumeter.openSettings()),
        iconBtn('close', 'Quit', () => window.claumeter.quit())),
      updatedText('tiny')),
  ];
}

const LAYOUTS = { box: renderBox, circle: renderCircle, horizontal: renderHorizontal };

// ---------- render + window sizing ----------

let scale = 1;

function render() {
  if (!settings || !data) return;
  applyAccent(settings.accent);
  panel.className = 'panel ' + settings.layout;
  panel.replaceChildren(...LAYOUTS[settings.layout]().filter(Boolean));
  if (!resizing) scale = settings.scale[settings.layout];
  panel.style.zoom = scale;
  fitToPanel(panel);
}

let refreshing = false;

function setLoading(on) {
  const btn = document.getElementById('refresh');
  if (btn) btn.classList.toggle('loading', on);
  const el = document.getElementById('updated');
  if (el && on) el.textContent = 'Refreshing…';
}

// force = user clicked Refresh: re-query plan limits too.
async function refresh(force = false) {
  if (refreshing) return;
  refreshing = true;
  setLoading(true);
  try {
    data = await window.claumeter.getUsage({ force });
    render();
  } catch {
    const el = document.getElementById('updated');
    if (el) { el.textContent = 'Could not load usage data'; el.classList.add('warn'); }
  } finally {
    refreshing = false;
    setLoading(false);
  }
}

function tick() {
  const el = document.getElementById('updated');
  if (el && data && !refreshing) el.textContent = 'Updated ' + formatAgo(new Date(data.fetchedAt));
}

// ---------- resizing ----------
// Dragging an edge/corner scales the whole widget uniformly (CSS zoom), so
// text, bars and icons never distort and the window always wraps its content.

let resizing = null;

function onResizeStart(e) {
  const dir = e.currentTarget.dataset.dir;
  e.preventDefault();
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  resizing = {
    dir, startScale: scale, px: e.screenX, py: e.screenY,
    x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight,
  };
}

let pending = null;
function onResizeMove(e) {
  if (!resizing) return;
  pending = e;
  requestAnimationFrame(() => {
    if (!pending || !resizing) return;
    const r = resizing, ev = pending; pending = null;
    const dx = ev.screenX - r.px, dy = ev.screenY - r.py;
    const sx = r.dir.includes('e') ? 1 : r.dir.includes('w') ? -1 : 0;
    const sy = r.dir.includes('s') ? 1 : r.dir.includes('n') ? -1 : 0;
    const ratios = [];
    if (sx) ratios.push((r.w + sx * dx) / r.w);
    if (sy) ratios.push((r.h + sy * dy) / r.h);
    const ratio = ratios.reduce((a, b) => (Math.abs(b - 1) > Math.abs(a - 1) ? b : a));
    scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, r.startScale * ratio));
    panel.style.zoom = scale;
    const rect = panel.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(document.body).paddingLeft) || 0;
    const w = rect.right + pad, hgt = rect.bottom + pad;
    window.claumeter.setBounds({
      x: sx < 0 ? r.x + r.w - w : r.x,
      y: sy < 0 ? r.y + r.h - hgt : r.y,
      width: w, height: hgt,
    });
  });
}

function onResizeEnd() {
  if (!resizing) return;
  resizing = null;
  window.claumeter.setSettings({ scale: { [settings.layout]: Math.round(scale * 100) / 100 } });
}

for (const el of document.querySelectorAll('.rz')) {
  el.addEventListener('pointerdown', onResizeStart);
  el.addEventListener('pointermove', onResizeMove);
  el.addEventListener('pointerup', onResizeEnd);
  el.addEventListener('lostpointercapture', onResizeEnd);
}

// ---------- startup ----------

window.claumeter.onSettings((s) => { settings = s; render(); });
window.claumeter.onRefresh(() => refresh(true));

(async () => {
  settings = await window.claumeter.getSettings();
  await refresh(true); // fetch everything at launch
  setInterval(() => refresh(false), REFRESH_MS);
  setInterval(tick, 1000);
})();
