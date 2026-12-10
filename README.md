# ClauMeter

A small, always-on-top Windows desktop widget that shows your **Claude Pro / Max plan usage** (5-hour and weekly limits) and your **Claude Code activity on this PC** (messages and tokens).

Built with Electron, plain HTML/CSS/JavaScript and Node.js. No frameworks and no runtime dependencies.

## Features

- 5-hour and weekly plan usage with reset times
- Today's messages and tokens (input, output, cache) plus total tokens kept on this device
- One-click refresh plus automatic refresh. No terminal needed.
- Box, Circle and Horizontal layouts, accent colours, per-metric toggles, resizing
- Tray icon, always-on-top, optional Start with Windows
- Missing data is shown as "—" with the reason, never as 0%

## Screenshots

**Horizontal layout:** a slim bar with every metric in one row.

![ClauMeter horizontal layout showing 5-hour and weekly usage, today's messages and tokens, and total tokens](screenshots/horizontal-layout.png)

| Box layout | Circle layout | Settings |
|:---:|:---:|:---:|
| ![ClauMeter box layout with plan badge, usage bars, today's activity and all-time tokens](screenshots/box-layout.png) | ![ClauMeter circle layout with ring gauges for plan usage, messages and tokens](screenshots/circle-layout.png) | ![ClauMeter settings window with accent colours, layout picker, metric toggles and window options](screenshots/settings.png) |
| Full card with your plan badge, usage bars and reset times, today's activity and all-time tokens | Compact ring gauges for plan usage, messages and tokens | Pick an accent colour and layout, choose which metrics to show, and set window options |

## Requirements

- Windows 10/11
- [Claude Code](https://code.claude.com) installed and **signed in with your Claude account** (Pro, Max or Ultra). Claude Code doesn't need to be open.

## Where the numbers come from

### Plan usage (5-hour and weekly)

ClauMeter runs Claude Code's built-in `/usage` command in the background:

```
claude -p /usage --output-format stream-json --verbose --no-session-persistence --strict-mcp-config --setting-sources project
```

- Claude Code answers `/usage` itself, using its own sign-in, and returns a structured usage report (the `SDKUsageReport` shape described in the Claude Agent SDK reference; the docs mark it as experimental).
- When this works as intended, no model request is made: the reply is a local `<synthetic>` message with 0 turns and 0 tokens.
- Safeguards against accidental model requests or charges:
  - The background call only runs if `claude auth status` reports a Claude account login (`authMethod: claude.ai`). It never runs with an API key.
  - The process is stopped right away if its startup event reports an API key in use or no `/usage` command.
  - If a run ever reaches the model anyway, ClauMeter stops calling `/usage` until it is restarted.
  - At most one call runs at a time, calls are at least 20 seconds apart (5 minutes when automatic), and each call times out after 30 seconds.
- **Fallback:** if you use the optional status line script (`statusline/claumeter-statusline.js`), interactive Claude Code sessions also save their limits to `~/.claumeter/limits.json`. The newest reading wins.

### Messages and tokens (on this device)

Read-only from Claude Code's local transcripts in `~/.claude/projects/**/*.jsonl`:

- **Messages:** prompts you typed (`origin.kind = "human"`). Tool results, system lines and subagent prompts don't count.
- **Tokens:** the `usage` numbers recorded for each response, counted once per response ID even when a resumed session copies it.
- **Today** starts at local midnight. **Total** is whatever history Claude Code still keeps on disk (about 30 days by default).
- These only cover Claude Code on this PC, not claude.ai or your other devices.

### Plan badge

The badge comes from the `oauthAccount.organizationType` field in `~/.claude.json`, for example `claude_pro` → Pro.

## Privacy and security

- ClauMeter **never reads, stores or sends** your Claude credentials. Sign-in is handled entirely by Claude Code.
- No API key is needed or used, and ClauMeter makes no network requests of its own.
- Conversation contents are never uploaded or stored. Transcripts are read locally, only for timestamps, IDs and token counts.
- The only files ClauMeter writes are in `~/.claumeter/`: `settings.json` (your preferences) and `limits.json` (written by the optional status line script).
- Electron hardening:
  - `contextIsolation` and `sandbox` are on, `nodeIntegration` is off.
  - A strict Content-Security-Policy is set.
  - The preload exposes a small fixed API.
  - IPC is accepted only from ClauMeter's own pages.
  - Navigation and pop-up windows are blocked.
  - Electron fuses disable `RunAsNode` and Node inspect flags.

## Install

Download one of these from the Releases page:

- `ClauMeter-Setup-<version>.exe`: installs for your user only, with Start menu and desktop shortcuts
- `ClauMeter-<version>-portable.exe`: runs without installing (slower to start)

The builds are not code-signed, so Windows SmartScreen may warn on first run. Choose **More info → Run anyway**.

## Build from source

```
npm install
npm start        # run in development
npm run dist     # build installer + portable exe into dist/
```

## Optional: status line fallback

Add this to `~/.claude/settings.json` (use forward slashes):

```json
"statusLine": { "type": "command", "command": "node C:/path/to/ClauMeter/statusline/claumeter-statusline.js" }
```

## Limitations

- Plan usage depends on Claude Code's `/usage` report. Its format is marked experimental and may change in a future Claude Code version, in which case ClauMeter shows an error rather than wrong numbers.
- Claude's usage service limits how often it can be asked, so refreshes are rate-limited.
- Local stats cover Claude Code on this PC only.
