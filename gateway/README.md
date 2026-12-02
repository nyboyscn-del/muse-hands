# gateway

P2 可运行骨架：`server.js` 提供 HTTP JSON-RPC 和 `--stdio` 入口，执行调用方认证、
目标白名单、四级策略、JSONL 审计和串行 GUI 桥代理。默认策略拒绝写入及以上级别。

```powershell
$env:MUSE_GATEWAY_TOKEN = 'set-locally'
node gateway/server.js --config gateway/config.local.json --http 127.0.0.1:8787
node gateway/selftest.mjs
```

设计基线见 `docs/GATEWAY_DESIGN.md`；密钥、审计和自测状态均被 `.gitignore` 排除。
