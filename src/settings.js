// Personalization settings, saved as JSON in ~/.claumeter/settings.json.
// Missing or invalid values fall back to DEFAULTS, so old files keep working.

const fs = require('fs');
const path = require('path');
const os = require('os');

const DIR = path.join(os.homedir(), '.claumeter');
const FILE = path.join(DIR, 'settings.json');

const LAYOUTS = ['box', 'circle', 'horizontal'];

const DEFAULTS = {
  accent: 'classic', // 'classic' = original look, or a #rrggbb color
  layout: 'box',
  alwaysOnTop: true,
  startWithWindows: false,
  scale: { box: 1, circle: 1, horizontal: 1 },
  metrics: {
    fiveHour: true,
    weekly: true,
    todayTokens: true,
    todayMessages: true,
    totalTokens: false,
    inputTokens: false,
    outputTokens: false,
    cacheTokens: false,
    resetCountdown: true,
    lastUpdated: true,
  },
};

const SCALE_MIN = 0.75;
const SCALE_MAX = 1.6;

function sanitize(s) {
  const out = structuredClone(DEFAULTS);
  if (!s || typeof s !== 'object') return out;
  if (s.accent === 'classic' || /^#[0-9a-f]{6}$/i.test(s.accent)) out.accent = s.accent;
  if (LAYOUTS.includes(s.layout)) out.layout = s.layout;
  if (typeof s.alwaysOnTop === 'boolean') out.alwaysOnTop = s.alwaysOnTop;
  if (typeof s.startWithWindows === 'boolean') out.startWithWindows = s.startWithWindows;
  for (const l of LAYOUTS) {
    const v = s.scale && s.scale[l];
    if (typeof v === 'number') out.scale[l] = Math.min(SCALE_MAX, Math.max(SCALE_MIN, v));
  }
  for (const k in out.metrics) {
    if (s.metrics && typeof s.metrics[k] === 'boolean') out.metrics[k] = s.metrics[k];
  }
  return out;
}

let current = null;

function load() {
  try { current = sanitize(JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { current = sanitize(null); }
  return current;
}

function get() { return current || load(); }

// Shallow-merges a partial update (nested objects merged one level deep).
function update(patch) {
  const next = { ...get() };
  for (const k in patch) {
    next[k] = patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k])
      ? { ...next[k], ...patch[k] }
      : patch[k];
  }
  current = sanitize(next);
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(current, null, 2));
    fs.renameSync(FILE + '.tmp', FILE);
  } catch {}
  return current;
}

module.exports = { get, update, SCALE_MIN, SCALE_MAX };
