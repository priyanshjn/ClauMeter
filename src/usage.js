// Single entry point the UI uses to get usage data. Every section is
// independently { available: false, reason } when real data is missing.
//
// Shape returned:
// {
//   plan:     string | null,
//   fiveHour: { available, percent, resetsAt (ISO), seenAt (ISO), error } | { available: false, reason },
//             (seenAt = when this reading was fetched; error = last refresh failed)
//   weekly:   same as fiveHour,
//   today:    { available, messages, tokens, input, output, cache } | { available: false, reason },
//   total:    { available, tokens } | { available: false, reason },
//   fetchedAt: ISO string
// }

const fs = require('fs');
const path = require('path');
const os = require('os');
const { getLimits } = require('./limits');
const { getLocalStats } = require('./local-stats');

const PLAN_NAMES = { claude_pro: 'Pro', claude_max: 'Max', claude_team: 'Team', claude_enterprise: 'Enterprise' };

// Reads only the non-secret plan type field from Claude Code's config file.
function getPlan() {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    const type = cfg.oauthAccount && cfg.oauthAccount.organizationType;
    return PLAN_NAMES[type] || null;
  } catch {
    return null;
  }
}

// force = Refresh button: re-query plan limits now (rate-limited in plan-usage.js).
async function getUsage({ force = false } = {}) {
  const { fiveHour, weekly } = await getLimits({ force });
  let local;
  try { local = getLocalStats(); } catch {
    const none = { available: false, reason: 'Could not read local data' };
    local = { today: none, total: none };
  }
  return { plan: getPlan(), fiveHour, weekly, today: local.today, total: local.total, fetchedAt: new Date().toISOString() };
}

module.exports = { getUsage };
