# muse-hands

让云端 AI agent 安全地操控你自己的一台 Windows 电脑干活：文件/命令、桌面 GUI、浏览器三层一套接入，带分级授权与审计日志。

## 架构总览

```text
MCP clients (clients/) -> gateway/ -> 文件/命令层
                              |----> 桌面 GUI 桥层 (bridge/)
                              `----> 浏览器 CDP 层 (installer/ 配置与部署)
```

`gateway/` 统一接入与门控，`bridge/` 承载桌面自动化适配，`installer/` 管理安装与运行准备，`clients/` 提供客户端接入示例，`docs/` 保存设计与验证资料。

## 安全模型

默认只读；写入、执行、GUI 操作和浏览器动作按风险分级授权。所有动作记录审计日志，敏感配置与本地凭据不进入公开仓库。

## 阶段路线

- P0：仓库骨架、边界、安全模型与验证清单。
- P1：真机兼容验证与最小桥接闭环。
- P2：gateway/MCP 接入和分级授权实现。
- P3：安装、审计、恢复与运维能力。
- P4：稳定性、文档完善与社区发布准备。

## License

本项目采用 [MIT License](LICENSE)。上游出处与协议见 [NOTICE](NOTICE)。
