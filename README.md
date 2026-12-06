# muse-hands

当前通过 gateway 把桌面 GUI 桥能力接入 MCP 客户端，并用分级授权和审计约束高风险动作。文件/命令与浏览器 CDP 适配器仍处于设计预留状态。

## 架构总览

```text
MCP clients (clients/) -> gateway/ -> 桌面 GUI 桥层 (bridge/，已实现)
                              |----> 文件/命令适配器（预留）
                              `----> 浏览器 CDP 适配器（预留）
```

`clients/` -> `gateway/` -> 已实现的 GUI 桥适配器；`installer/` 负责隔离安装、自检和卸载，`docs/` 保存设计与验证资料。客户端永远不直连桥端口。

## 快速开始

1. `powershell -File installer/install.ps1 -InstallRoot .p3-accept\<run>`
2. `powershell -File installer/selfcheck.ps1 -InstallRoot .p3-accept\<run>`
3. 将 `clients/` 中对应示例导入客户端，并只通过隔离 gateway `/mcp` 接入。

gateway 按 read / interact / write / high-risk 分级，并将允许、拒绝和结果写入 JSONL 审计；安装默认策略只放行 `health` 与 `tools/list`。

## 安全模型

安装默认策略只放行 `health` 与 `tools/list`；已实现的 GUI 动作按风险分级授权并记录审计日志，敏感配置与本地凭据不进入公开仓库。

## 红线与免责

示例不包含真实密钥、账号、店铺或自用路径；不要绕过 gateway 访问桥。GUI/浏览器动作可能改变外部状态，必须由操作者确认目标、授权和结果。上游出处与许可见 [NOTICE](NOTICE)。

## 阶段路线

- P0：仓库骨架、边界、安全模型与验证清单。
- P1：真机兼容验证与最小桥接闭环。
- P2：gateway/MCP 接入和分级授权实现。
- P3：安装、审计、恢复与运维能力。
- P4：稳定性、文档完善与社区发布准备。

## License

本项目采用 [MIT License](LICENSE)。上游出处与协议见 [NOTICE](NOTICE)。
