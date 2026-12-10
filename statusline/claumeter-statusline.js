// Claude Code status line command for ClauMeter.
// Claude Code pipes session JSON to stdin. For Pro/Max subscribers it includes
// a documented `rate_limits` object (https://code.claude.com/docs/en/statusline).
// This script saves ONLY rate_limits to ~/.claumeter/limits.json for the widget,
// then prints a short status line. No credentials or other data are stored.

const fs = require('fs');
const path = require('path');
const os = require('os');

const OUT_DIR = path.join(os.homedir(), '.claumeter');
const OUT_FILE = path.join(OUT_DIR, 'limits.json');

function pick(w) {
  return w && typeof w.used_percentage === 'number' && typeof w.resets_at === 'number'
    ? { used_percentage: w.used_percentage, resets_at: w.resets_at }
    : null;
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  let data = {};
  try { data = JSON.parse(input); } catch {}

  const rl = data.rate_limits;
  const fiveHour = pick(rl && rl.five_hour);
  const sevenDay = pick(rl && rl.seven_day);

  if (fiveHour || sevenDay) {
    try {
      fs.mkdirSync(OUT_DIR, { recursive: true });
      const tmp = OUT_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ five_hour: fiveHour, seven_day: sevenDay, updated_at: Date.now() }));
      fs.renameSync(tmp, OUT_FILE);
    } catch {}
  }

  const parts = [];
  if (data.model && data.model.display_name) parts.push(data.model.display_name);
  if (fiveHour) parts.push(`5h ${Math.round(fiveHour.used_percentage)}%`);
  if (sevenDay) parts.push(`wk ${Math.round(sevenDay.used_percentage)}%`);
  process.stdout.write(parts.join(' · '));
});
