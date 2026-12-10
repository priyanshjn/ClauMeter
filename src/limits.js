// Combines the two sources of 5-hour / weekly plan limits:
//   1. Background `/usage` via Claude Code (src/plan-usage.js) - primary.
//   2. ~/.claumeter/limits.json written by statusline/claumeter-statusline.js
//      whenever an interactive Claude Code session runs - fallback.
// The newest reading wins. A window whose reset time has passed is reported
// as unavailable rather than guessing its new value.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { getPlanUsage } = require('./plan-usage');

const LIMITS_FILE = path.join(os.homedir(), '.claumeter', 'limits.json');

// Status line file -> same shape as plan-usage data, or null.
function readStatusline() {
  try {
    const raw = JSON.parse(fs.readFileSync(LIMITS_FILE, 'utf8'));
    const win = (w) => (w ? { percent: w.used_percentage, resetsAt: new Date(w.resets_at * 1000).toISOString() } : null);
    return { fiveHour: win(raw.five_hour), weekly: win(raw.seven_day), fetchedAt: new Date(raw.updated_at).toISOString() };
  } catch {
    return null;
  }
}

function toWindow(w, seenAt, error) {
  if (!w) return { available: false, reason: error ? 'Unavailable · ' + error.message : 'No data from Claude Code yet' };
  if (Date.parse(w.resetsAt) <= Date.now()) {
    return { available: false, reason: error ? 'Window reset · ' + error.message : 'Window reset · waiting for new data' };
  }
  return { available: true, percent: w.percent, resetsAt: w.resetsAt, seenAt, error: error ? error.message : null };
}

async function getLimits({ force = false } = {}) {
  const { data: live, error } = await getPlanUsage({ force });
  const file = readStatusline();
  const best = [live, file].filter(Boolean).sort((a, b) => Date.parse(b.fetchedAt) - Date.parse(a.fetchedAt))[0];
  // Only surface the error if it is newer than the data we show.
  const err = error && (!best || Date.parse(error.at) > Date.parse(best.fetchedAt)) ? error : null;
  if (!best) return { fiveHour: toWindow(null, null, err), weekly: toWindow(null, null, err) };
  return { fiveHour: toWindow(best.fiveHour, best.fetchedAt, err), weekly: toWindow(best.weekly, best.fetchedAt, err) };
}

module.exports = { getLimits };
