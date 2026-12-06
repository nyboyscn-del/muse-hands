# PRJ-0013 P2 Gateway design

Status: design baseline for the frozen P1 GUI bridge. `CoreChangeAllowed=False`.
The gateway is the only MCP-facing entry point; clients must not connect directly to
the bridge. Port `127.0.0.1:8100` is the old production bridge address, not the
isolated install default (18110 in the install example).

## Architecture and routing

```text
MCP client -> gateway (auth, policy, target confirmation, audit, serialization)
                 |-> GUI bridge adapter -> configured bridge port (implemented)
                 |-> file/command adapter (reserved, not implemented)
                 `-> browser CDP adapter (reserved, not implemented)
```

The gateway calls one GUI core instance at a time. Every request is audited before
and after the decision. Unknown tools, unknown targets, missing authentication and
missing target context are denied by default.

### Historical frozen GUI capability route table

The following 19-tool table records the old production bridge contract. The current
isolated install exposes 12 `windows_*` tools through its gateway.

| Tool | Backend | Level | Target type |
|---|---|---|---|
| bridge_windows | GUI bridge | read | host/window |
| bridge_activate_window | GUI bridge | interact | window |
| bridge_find_elements | GUI bridge | read | window/control |
| bridge_open | GUI bridge | write | process/window |
| bridge_paste | GUI bridge | write | window/control |
| bridge_screenshot_compact | GUI bridge | read | window |
| bridge_click_xy | GUI bridge | write | window/control |
| windows_launch | GUI bridge | write | process |
| windows_snapshot | GUI bridge | read | window |
| windows_click | GUI bridge | write | window/control |
| windows_type | GUI bridge | write | window/control |
| windows_fill | GUI bridge | write | window/control |
| windows_get_text | GUI bridge | read | window/control |
| windows_send_keys | GUI bridge | write | window/control |
| windows_screenshot | GUI bridge | read | window |
| windows_list_windows | GUI bridge | read | host/window |
| windows_focus | GUI bridge | interact | window |
| windows_close | GUI bridge | high-risk | process/window |
| windows_batch | GUI bridge | high-risk | window/control |

The historical names, parameters, return structures and error semantics were passed
through in the old production line. The current gateway exposes the 12 `windows_*`
tools from the isolated bridge.

## Policy model

Authentication is a bearer token supplied in `Authorization: Bearer ...` (HTTP) or
the equivalent `auth` field for a local test request. Tokens are loaded from an
environment variable or a local secrets file outside version control. Secrets are
never logged or returned in errors.

Policy dimensions are caller, backend, host, path, process, window, browser target,
tool and level. A rule must match all supplied dimensions. `read` is not a blanket
allow: the tool and target still have to be allowlisted. `interact`, `write` and
`high-risk` are denied by the shipped policy unless an explicit rule is enabled.

Example local policy (the shipped example is deny-by-default):

```json
{
  "auth": {"tokenEnv": "MUSE_GATEWAY_TOKEN"},
  "bridge": {"baseUrl": "http://127.0.0.1:18110", "allowedHosts": ["127.0.0.1"]},
  "policy": {
    "default": "deny",
    "rules": [{"caller":"local-mcp","backend":"gui","host":"127.0.0.1",
      "tool":"health","level":"read","effect":"allow"}]
  },
  "audit": {"file": "gateway/audit/gateway.jsonl"}
}
```

## Audit schema

Each JSONL event contains: `eventId`, `timestamp`, `requester`, `target`, `backend`,
`tool`, `level`, `decision`, `result`, and `errorClass`. Arguments are not copied
unless explicitly safe; secrets are redacted. A denied call is an audit event too.

## Target confirmation and anti-bypass

For `write` and above, the gateway first obtains/uses bridge context containing the
window process name, PID, title and fresh control reference, then compares it with
the requested target. Any mismatch or stale/absent control reference is denied and
audited. Double nonce is an acceptance test, not a runtime protocol in P2.

The bridge key, if configured by the bridge, is read only by the gateway from a
local secrets file. It is not in Git, logs or receipts. The gateway never exposes a
bridge URL to the client as an authorization bypass; the client-facing API is the
gateway endpoint only.

## Configuration and operation

`gateway/config.example.json` is a non-secret template. Run `node gateway/server.js
--config gateway/config.local.json --http 127.0.0.1:8787`. The server also supports
`--stdio` for a local MCP-style JSON-RPC stream. The P2 implementation forwards
read calls to the GUI bridge and leaves file/command and CDP adapters as explicit
reserved interfaces.

## Open questions

1. Confirm the production bridge JSON-RPC endpoint and bridge-key header name.
2. Define the authoritative window/control freshness TTL and process identity source.
3. Decide the production token rotation and operator approval workflow.
4. Specify file/command and CDP capability contracts before enabling those adapters.
5. Define rate limits, cancellation semantics and durable audit retention.
