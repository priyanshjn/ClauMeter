// Claude Code usage read from local transcript files:
//   ~/.claude/projects/**/*.jsonl  (one JSON entry per line)
// - Messages: prompts you typed (user entries with origin.kind === "human").
// - Tokens:   from assistant responses (subagents included), de-duplicated by
//             message id, since resumed sessions copy earlier entries.
//             input / output / cache (= cache creation + cache read).
// "Today" = entries timestamped on today's local date.
// "Total" = everything still in local history (Claude Code deletes old
//           transcripts after its cleanup period, 30 days by default).

const fs = require('fs');
const path = require('path');
const os = require('os');

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');

// Per-file cache so unchanged files are not re-parsed every refresh.
const cache = new Map(); // file -> { key, msgs: [{id,t}], toks: [{id,t,input,output,cache}] }

function listJsonl(dir, out = []) {
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of items) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listJsonl(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

function parseFile(file) {
  const msgs = [], toks = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    const t = Date.parse(j.timestamp);
    if (!t) continue;
    if (j.type === 'user' && j.origin && j.origin.kind === 'human') {
      msgs.push({ id: j.uuid, t });
    } else if (j.type === 'assistant' && j.message && j.message.usage) {
      const u = j.message.usage;
      toks.push({
        id: j.message.id || j.uuid,
        t,
        input: u.input_tokens || 0,
        output: u.output_tokens || 0,
        cache: (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0),
      });
    }
  }
  return { msgs, toks };
}

function getLocalStats() {
  if (!fs.existsSync(PROJECTS_DIR)) {
    const none = { available: false, reason: 'No Claude Code data found' };
    return { today: none, total: none };
  }
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();

  const msgs = new Map();  // id -> t
  const toks = new Map();  // id -> record (same id = same response, count once)
  const seen = new Set();

  for (const file of listJsonl(PROJECTS_DIR)) {
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    seen.add(file);
    const key = `${st.mtimeMs}:${st.size}`;
    let c = cache.get(file);
    if (!c || c.key !== key) {
      try { c = { key, ...parseFile(file) }; } catch { continue; }
      cache.set(file, c);
    }
    for (const m of c.msgs) msgs.set(m.id, m.t);
    for (const r of c.toks) toks.set(r.id, r);
  }
  for (const f of cache.keys()) if (!seen.has(f)) cache.delete(f);

  const today = { available: true, messages: 0, tokens: 0, input: 0, output: 0, cache: 0 };
  let total = 0;
  for (const t of msgs.values()) if (t >= dayStart) today.messages++;
  for (const r of toks.values()) {
    const sum = r.input + r.output + r.cache;
    total += sum;
    if (r.t >= dayStart) {
      today.tokens += sum;
      today.input += r.input;
      today.output += r.output;
      today.cache += r.cache;
    }
  }
  return { today, total: { available: true, tokens: total } };
}

module.exports = { getLocalStats };
