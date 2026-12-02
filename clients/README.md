# MCP clients

本目录是 PRJ-0013 P4 的客户端接入包。所有客户端只连接 gateway 的 `/mcp` 端点；不得把桥地址、桥密钥或真实 token 写入配置、仓库或回执。

## 启动顺序

1. 在隔离根运行 `installer/install.ps1`，确认输出 `INSTALL PASS`。
2. 运行 `installer/selfcheck.ps1`，确认所有检查通过。
3. 以环境变量 `MUSE_GATEWAY_TOKEN` 注入 gateway token，再启用对应客户端配置。

客户端接入点统一为：`http://127.0.0.1:<GATEWAY_PORT>/mcp`。`<GATEWAY_PORT>` 是隔离安装端口占位符，不能替换为桥端口。

## 示例状态

| 客户端 | 示例 | 版本前提 | 配置形态 |
|---|---|---|---|
| Muse | [muse/config.example.json](muse/config.example.json) | 未验：本机未发现可执行文件或版本信息 | 常见 `mcpServers` JSON；导入前请按客户端 UI 字段核对 |
| Codex | [codex/config.toml](codex/config.toml) | 本机 Codex 配置可见；CLI 版本未暴露 | Codex TOML `mcp_servers` |
| CodeArts（码道） | [codearts/config.example.json](codearts/config.example.json) | 未验：本机只有 CodeArts 用户数据，未暴露版本/导入 schema | 常见 `mcpServers` JSON；导入前请按客户端 UI 字段核对 |

对 Muse、CodeArts 的客户端 UI/schema 没有本机可验证证据，因此示例明确标为“未验”，不把格式自称为已验收。三端的隔离连通性验证只调用 gateway 的 health/tools-list 级接口，不执行窗口点击、输入或店铺后台动作。

## 故障排查

- `401` 或 `unauthenticated`：检查客户端进程是否继承了 `MUSE_GATEWAY_TOKEN`，不要把 token 粘贴进配置文件。
- `policy_denied` 或 `target_not_allowlisted`：确认客户端请求走 `/mcp` 且未覆盖 target；不要改成直接访问桥端口。
- `tools/list` 超时：先看隔离根的 `gateway.stdout.log`、`gateway.stderr.log`、`bridge-host.*.log`，保留日志后再处理；不要删除诊断产物。

上游出处与许可见根目录 [NOTICE](../NOTICE)。
