const $ = (id) => document.getElementById(id);
const panel = $('panel');

// Metric toggles. All have a local data source; if one ever lacks a source,
// set `unavailable: 'reason'` here and it is shown disabled.
const METRICS = [
  { key: 'fiveHour', label: '5-hour usage' },
  { key: 'weekly', label: 'Weekly usage' },
  { key: 'todayTokens', label: "Today's tokens" },
  { key: 'todayMessages', label: "Today's messages" },
  { key: 'totalTokens', label: 'Total tokens', hint: 'local history' },
  { key: 'inputTokens', label: 'Input tokens', hint: 'today' },
  { key: 'outputTokens', label: 'Output tokens', hint: 'today' },
  { key: 'cacheTokens', label: 'Cache tokens', hint: 'today' },
  { key: 'resetCountdown', label: 'Reset countdown' },
  { key: 'lastUpdated', label: 'Last updated time' },
];

let settings = null;

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function toggleRow(label, hint, checked, onChange, unavailable) {
  const row = el('label', 'row s-row toggle-row' + (unavailable ? ' disabled' : ''));
  const text = el('span', 'text', label);
  if (hint || unavailable) text.append(el('span', 'hint', unavailable || hint));
  const sw = el('span', 'switch');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !unavailable && checked;
  input.disabled = !!unavailable;
  input.addEventListener('change', () => onChange(input.checked));
  sw.append(input, el('span', 'knob'));
  row.append(text, sw);
  return row;
}

function save(patch) {
  window.claumeter.setSettings(patch); // main broadcasts back -> render()
}

function render() {
  applyAccent(settings.accent);

  // accent swatches
  const sw = $('swatches');
  sw.replaceChildren();
  const isPreset = ACCENTS.some((a) => (a.id === 'classic' ? 'classic' : a.color) === settings.accent);
  for (const a of ACCENTS) {
    const value = a.id === 'classic' ? 'classic' : a.color;
    const b = el('button', 'swatch' + (a.id === 'classic' ? ' classic' : '') + (settings.accent === value ? ' selected' : ''));
    b.title = a.name;
    if (a.id !== 'classic') b.style.background = a.color;
    b.addEventListener('click', () => save({ accent: value }));
    sw.append(b);
  }
  const custom = el('label', 'swatch custom' + (isPreset ? '' : ' selected'));
  custom.title = 'Custom color';
  if (!isPreset) custom.style.background = settings.accent;
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.value = isPreset ? '#d1824f' : settings.accent;
  picker.addEventListener('input', () => save({ accent: picker.value }));
  custom.append(picker);
  sw.append(custom);

  // layout
  for (const b of document.querySelectorAll('#layouts button')) {
    b.classList.toggle('selected', b.dataset.layout === settings.layout);
  }

  // metric toggles
  $('toggles').replaceChildren(...METRICS.map((m) =>
    toggleRow(m.label, m.hint, settings.metrics[m.key], (v) => save({ metrics: { [m.key]: v } }), m.unavailable)));

  // window
  $('window-toggles').replaceChildren(
    toggleRow('Always on top', null, settings.alwaysOnTop, (v) => save({ alwaysOnTop: v })),
    toggleRow('Start with Windows', null, settings.startWithWindows, (v) => save({ startWithWindows: v }),
      appInfo && !appInfo.packaged ? 'installed app only' : null));
  $('size-hint').textContent = `· ${Math.round(settings.scale[settings.layout] * 100)}%`;

  // natural (unscrolled) height; main caps it to the screen and the panel scrolls
  const pad = 10, border = 2;
  window.claumeter.fitWindow(panel.offsetWidth + 2 * pad, panel.scrollHeight + border + 2 * pad);
}

for (const b of document.querySelectorAll('#layouts button')) {
  b.addEventListener('click', () => save({ layout: b.dataset.layout }));
}
$('reset-size').addEventListener('click', () => save({ scale: { [settings.layout]: 1 } }));
$('close').addEventListener('click', () => window.claumeter.closeSettings());

window.claumeter.onSettings((s) => { settings = s; render(); });
let appInfo = null;
Promise.all([window.claumeter.getSettings(), window.claumeter.getAppInfo()]).then(([s, info]) => {
  settings = s; appInfo = info; render();
});
