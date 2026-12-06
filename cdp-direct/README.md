# cdp-direct — host-local CDP driver

Run the browser driver **on the host**, next to the browser — not on the
controller machine.

## Why

The controller (an agent VM) usually cannot reach the host's LAN directly, so
the classic setup forwards the Chrome DevTools port through an SSH tunnel and
drives the page from the far side. Every CDP call then pays the tunnel's
latency and inherits its fragility (rotating egress credentials, clogged
unauthenticated queues, dropped forwards).

cdp-direct inverts that: the tunnel is only the *door*. A small Python driver
is dropped on the host once, executed locally, and talks to
`127.0.0.1:<debug-port>` directly. The controller sends a task file in and
reads a result file out.

```
controller ──SSH (entry only)──▶ host: cdp_local.py ──CDP──▶ 127.0.0.1:9240 Chrome
     ◀──────────── result JSON (file) ────────────
```

Measured on the reference host (2026-12-06, Douyin creator cabin):
eval round-trips of 1–10 ms locally, versus seconds per call through the
forwarded path. The driver is a plain script — running it consumes no AI
quota on either side.

## Requirements

- Python 3.11+ on the host with `websocket-client` (developed on 3.14.4 /
  websocket-client 1.9.0). No Node required.
- A Chrome/Chromium instance with `--remote-debugging-port` (a dedicated
  profile per account — a "cabin").

## Usage

```
python cdp_local.py targets <port>
python cdp_local.py eval    <port> <url-substring> <js-file>
python cdp_local.py shot    <port> <url-substring> <out.png>
python cdp_local.py task    <task.json>
python cdp_local.py formtest <port> <local-html-path>
```

Task files are the operating pattern: declarative steps in, a result JSON
(written to `result_file` and echoed to stdout) out. See
`example-task.json` — an identity check (account name + account ID read from
the DOM) repeated for stability, plus a screenshot step.

Supported step ops: `eval` (arbitrary JS, return-by-value), `shot`
(screenshot to a file, SHA-256 reported), `sleep`.

## Hard standards (non-negotiable)

1. **Bytes match on the real machine** — files are verified by SHA-256 where
   they are used, not where they were produced.
2. **The target account matches** — identity is proven by an action check
   (account name + ID present in the target page's DOM), never by a window
   title or an avatar.
3. **Re-open and read back** — after any write-like action, re-read the
   result from the page's real state; a successful call is not evidence.

## Known pitfalls (all hit and fixed during the field test)

- `GET /json/new?url=…` creates an `about:blank` target and does **not**
  navigate — navigate with `Page.navigate` after connecting.
- `/json/close/<id>` answers with plain text, not JSON — the HTTP helper
  must tolerate non-JSON bodies.
- `Page.captureScreenshot` hangs on background tabs (Chrome does not render
  them) — call `Page.bringToFront` first (built into the `shot` paths).
- Clean up test targets you created (match by URL) — leftover blank tabs
  pollute the cabin.

## Scope

For deterministic, scriptable page work: read-only patrol/collection,
form fill + submit flows, identity checks, screenshot evidence.
Not a replacement for the desktop bridge (GUI-only apps) or for a coding
agent (engineering work, or flows that need judgment mid-run — explore with
an agent first, then codify into a task file).
