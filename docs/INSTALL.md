# P3 installer

The installer provisions an isolated bridge and gateway. It requires Windows PowerShell 5.1, Python 3, Node.js, and the frozen P1 ZIP. The default ZIP location is the Drive handoff path; use `-BridgePackagePath` to provide another copy with the exact required SHA-256.

```powershell
.\installer\install.ps1 -InstallRoot "$PWD\.p3-accept\install" -BridgePort 18110 -GatewayPort 18787
.\installer\selfcheck.ps1 -InstallRoot "$PWD\.p3-accept\install" -BridgePort 18110 -GatewayPort 18787
.\installer\uninstall.ps1 -InstallRoot "$PWD\.p3-accept\install"
```

The self-check prints one PASS/FAIL evidence line per gate and exits non-zero on any failure. It checks bridge health, the 19-tool surface, direct bridge authentication, gateway policy, proxying, audit creation, and the isolated TestApp nonce checks. The production bridge at port 8100 is never addressed by these commands.

Known faults: a missing or hash-mismatched ZIP stops installation; an occupied port prevents readiness; missing local key/token files must be restored by rerunning the installer (existing secrets are preserved); GUI checks require an interactive `WinSta0\Default` desktop and an isolated TestApp; permission or approval errors must be resolved by the operator without bypassing the path guard. Secrets, audit logs, and `.p3-accept` are ignored by Git.
