# P3 installer

The installer provisions an isolated bridge and gateway. It requires Windows PowerShell 5.1, Node.js, and the frozen P1 ZIP. Without `-BridgePackagePath`, it checks the repository `packages` folder first, then the path in `MUSE_HANDS_BRIDGE_PACKAGE`; use `-BridgePackagePath` to provide another copy with the exact required SHA-256.

```powershell
.\installer\install.ps1 -InstallRoot "$PWD\.p3-accept\install" -BridgePort 18110 -GatewayPort 18787
.\installer\selfcheck.ps1 -InstallRoot "$PWD\.p3-accept\install" -BridgePort 18110 -GatewayPort 18787
.\installer\uninstall.ps1 -InstallRoot "$PWD\.p3-accept\install"
```

The self-check prints one PASS/FAIL evidence line per gate and exits non-zero on any failure. It checks bridge health, the current 12-tool `windows_*` surface, direct bridge authentication, gateway policy, proxying through the gateway's `/mcp` endpoint, audit creation, and the isolated TestApp nonce checks. Port 8100 belongs to the old production bridge; these isolated commands use the supplied bridge port (18110 in the example).

The gateway proxy test uses `/mcp`; `/rpc` is the frozen bridge endpoint only. For the isolated TestApp, each run creates fresh instance and value nonces, polls `windows_list_windows` for up to 20 seconds for the exact `P1-R5-TEST` / `TestApp` entry, takes a fresh `windows_snapshot`, matches the instance nonce exactly in the snapshot's text/Name line, extracts the current `P1R5Input` control ref from that snapshot, and then verifies the value nonce with `windows_get_text` using that ref. Element refs are not stable across snapshots and must not be hard-coded. The bounded poll is required because a fixed 2-second wait can race a cold-starting isolated GUI process.

The installer starts the host with the absolute Node executable path and polls `/health` for up to 20 seconds. Readiness requires `ok=true`, `ready=true`, and a version matching the upstream bridge report (currently `0.1.0` for `playwright-windows`); process presence alone is not sufficient. Host and gateway stdout/stderr plus `bridge-host.log` remain in the isolated root for diagnosis.

Known faults: a missing or hash-mismatched ZIP stops installation; an occupied port or a host that exits before health is ready stops installation and leaves diagnostics; missing local key/token files must be restored by rerunning the installer (existing secrets are preserved); GUI checks require an interactive `WinSta0\Default` desktop and an isolated TestApp; permission or approval errors must be resolved by the operator without bypassing the path guard. R4 diagnosis showed that the installer TestApp can be alive in Session 1 while the first 2-second enumeration still returns `No windows found`; the preserved diagnostic then showed the same target after bounded polling, so this is treated as startup timing rather than proof of a missing desktop. Secrets, audit logs, and `.p3-accept` are ignored by Git.


