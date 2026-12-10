// Fetches 5-hour / weekly plan usage by running Claude Code's own `/usage`
// command headlessly:
//   claude -p /usage --output-format stream-json --verbose --no-session-persistence
// Claude Code answers this locally from its usage endpoint with its own login:
// no model request, no tokens, no API credits. ClauMeter never reads or
// stores credentials; it only parses the structured `usage_report` that
// Claude Code emits (documented as SDKUsageReport in the Agent SDK reference).

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const TIMEOUT_MS = 30 * 1000;
const MIN_INTERVAL_MS = 20 * 1000; // never call /usage more often than this

let last = null;       // { fiveHour, weekly, fetchedAt } from the last success
let lastError = null;  // { message, at } from the last failed attempt
let lastAttempt = 0;
let inFlight = null;

// Finds the claude executable on PATH (plus the default native install dir),
// so the widget works when started without a terminal.
function findClaude() {
  const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(os.homedir(), '.local', 'bin'));
  for (const d of dirs) {
    for (const n of names) {
      const p = path.join(d, n);
      try { if (fs.statSync(p).isFile()) return p; } catch {}
    }
  }
  return null;
}

function toWindow(limit) {
  if (!limit || typeof limit.percent !== 'number' || !limit.resets_at) return null;
  return { percent: limit.percent, resetsAt: new Date(limit.resets_at).toISOString() };
}

// Parses Claude Code's stream-json output. Also reports whether the run
// stayed local: the /usage answer is a "<synthetic>" message with 0 turns.
function parseOutput(stdout) {
  let report = null, resultText = null, modelUsed = false;
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.type === 'assistant') {
      if (j.usage_report) report = j.usage_report;
      if (j.message && j.message.model && j.message.model !== '<synthetic>') modelUsed = true;
    }
    if (j.type === 'result') {
      if (j.num_turns > 0) modelUsed = true;
      resultText = j.is_error ? String(j.result || 'error') : null;
    }
  }
  if (modelUsed) return { modelUsed: true };
  if (!report) throw new Error(resultText || 'Claude Code returned no usage report');
  const limits = report.rate_limits && report.rate_limits.limits;
  if (!Array.isArray(limits)) throw new Error('Usage unavailable for this login');
  const session = limits.find((l) => l.group === 'session');
  const weekly = limits.find((l) => l.kind === 'weekly_all') || limits.find((l) => l.group === 'weekly' && !l.scope);
  return { fiveHour: toWindow(session), weekly: toWindow(weekly) };
}

// Kills the process and its children (a .cmd shim runs under cmd.exe).
function killTree(child) {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    child.kill();
  }
}

// Runs the claude CLI with args; calls onLine for each stdout line.
function runClaude(exe, args, onLine) {
  return new Promise((resolve, reject) => {
    const cwd = path.join(os.homedir(), '.claumeter');
    try { fs.mkdirSync(cwd, { recursive: true }); } catch {}
    const opts = { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };
    // claude.exe runs directly. An npm-installed claude.cmd needs a shell: pass one
    // quoted command line (args are fixed constants, never user input).
    const child = exe.endsWith('.cmd')
      ? spawn(`"${exe}" ${args.join(' ')}`, { ...opts, shell: true })
      : spawn(exe, args, opts);
    let out = '', err = '', buf = '', done = false;
    const finish = (fn, v) => { if (!done) { done = true; clearTimeout(timer); fn(v); } };
    const timer = setTimeout(() => { killTree(child); finish(reject, new Error('Timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => {
      out += d; buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        const stop = onLine && onLine(line);
        if (stop) { killTree(child); finish(reject, new Error(stop)); }
      }
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => finish(reject, e));
    child.on('close', () => finish(resolve, { out, err }));
  });
}

// Safety check before calling /usage: Claude Code must be signed in with a
// Claude account (subscription), never an API key, so nothing can be billed.
// Cached for 30 minutes. The JSON is parsed in memory; only two fields are used.
let authOk = { at: 0, ok: false, reason: '' };
async function checkAuth(exe) {
  if (Date.now() - authOk.at < 30 * 60 * 1000) return authOk;
  const { out } = await runClaude(exe, ['auth', 'status', '--json']);
  let j = {};
  try { j = JSON.parse(out); } catch {}
  const ok = j.loggedIn === true && j.authMethod === 'claude.ai';
  const reason = !j.loggedIn ? 'Claude Code is not signed in'
    : 'Claude Code is not using a Claude account login';
  authOk = { at: Date.now(), ok, reason: ok ? '' : reason };
  return authOk;
}

let blocked = null; // set if /usage ever reached the model; stops further calls

const USAGE_ARGS = [
  '-p', '/usage', '--output-format', 'stream-json', '--verbose',
  '--no-session-persistence', // no transcript written (keeps message counts clean)
  '--strict-mcp-config',      // start no MCP servers
  '--setting-sources', 'project', // skip user hooks/settings; ~/.claumeter has no project settings
];

async function runUsage() {
  if (blocked) throw new Error(blocked);
  const exe = findClaude();
  if (!exe) throw new Error('Claude Code CLI not found');
  const auth = await checkAuth(exe);
  if (!auth.ok) throw new Error(auth.reason);

  // Abort before anything else happens if the session reports an API key or
  // no /usage command (a prompt Claude Code doesn't recognise would go to the model).
  const { out, err } = await runClaude(exe, USAGE_ARGS, (line) => {
    let j;
    try { j = JSON.parse(line); } catch { return null; }
    if (j.type !== 'system' || j.subtype !== 'init') return null;
    if (j.apiKeySource && j.apiKeySource !== 'none') return 'Skipped: Claude Code is using an API key';
    if (Array.isArray(j.slash_commands) && !j.slash_commands.includes('usage')) {
      return 'This Claude Code version has no /usage command';
    }
    return null;
  });
  let r;
  try { r = parseOutput(out); } catch (e) {
    throw new Error(err.trim().split('\n').pop() || e.message);
  }
  if (r.modelUsed) {
    blocked = 'Stopped: /usage reached the model; restart ClauMeter to retry';
    throw new Error(blocked);
  }
  return r;
}

// Returns { data, error }. `force` (Refresh button) skips the normal interval
// but still respects MIN_INTERVAL_MS; concurrent callers share one process.
async function getPlanUsage({ force = false, maxAgeMs = 5 * 60 * 1000 } = {}) {
  const age = Date.now() - lastAttempt;
  const due = force ? age >= MIN_INTERVAL_MS : age >= maxAgeMs;
  if (due && !inFlight) {
    lastAttempt = Date.now();
    inFlight = runUsage()
      .then((r) => { last = { ...r, fetchedAt: new Date().toISOString() }; lastError = null; })
      .catch((e) => { lastError = { message: String(e.message || e).slice(0, 120), at: new Date().toISOString() }; })
      .finally(() => { inFlight = null; });
  }
  if (inFlight) await inFlight;
  return { data: last, error: lastError };
}

module.exports = { getPlanUsage, parseOutput }; // parseOutput exported for tests
