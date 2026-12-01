# FlaUI-MCP 上游兼容验证清单

目标上游：FlaUI-MCP v0.3.0；2026-12-02 P1 R2 在 Windows 真机隔离桥（端口 18100）执行验证。发布包 SHA-256 实测为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`。

| 验证项 | 验证方法 | 通过判据 | 结果 |
|---|---|---|---|
| 工具清单对照 | 对照 v0.3.0 工具清单与本项目桥能力契约 | 名称、参数、返回结构和错误语义完成映射 | **FAIL**：隔离桥 `tools/list` 成功返回 19 项（上游原生 12 项、桥虚拟 7 项）；v0.3.0 原生清单为 `windows_launch/windows_snapshot/windows_click/windows_type/windows_fill/windows_get_text/windows_send_keys/windows_screenshot/windows_list_windows/windows_focus/windows_close/windows_batch`。现行 starpia-forge 日志中已成功调用的 `windows_set_value`、`windows_get_value`、`windows_keys` 不在 v0.3.0 清单，名称/参数映射未完成。 |
| 窗口枚举 | 调用 `windows_list_windows`，并用桥 `bridge_windows` 对同一受控测试窗口交叉验证 | 受控窗口可枚举并返回稳定句柄、标题和进程 | **FAIL（停手点）**：受控记事本进程曾有非零 `MainWindowHandle=72856`，但 v0.3.0 返回原文 `No windows found`；`bridge_windows(query=notepad)` 同时返回 `WINDOWS (0 shown)`。 |
| find_elements | 在受控测试窗口按选择器查找控件 | 返回稳定标识、类型、名称和边界，找不到时有明确空结果 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止。 |
| 点击动作 | 对测试控件执行点击并读取结果 | 只作用于目标控件，成功/失败可判定且可审计 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止。 |
| 输入动作 | 对测试输入框注入非敏感测试文本（含中文） | 文本完整、目标明确，敏感值不会写入日志 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止。 |
| 截图动作 | 捕获测试窗口或桌面区域 | 图片可读、范围正确、错误可重试且不泄露非目标窗口 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止；无截图产物。 |
| 进程自愈 | 终止并重新启动受控桥进程 | 进程可恢复，网关状态正确反映断连与重连 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止；未执行故障注入。 |
| 协议差异点 | 对照请求、响应、错误码、超时和取消语义 | 差异已记录并有适配策略，无静默降级 | **FAIL**：已发现工具命名缺口及窗口枚举兼容失败；因停手未继续测超时/取消语义，尚无完整适配策略。 |
| 授权上下文 | 以只读和写操作分别调用桥 | 只读无需升级；写操作被正确门控并产生审计事件 | **NOT_RUN**：窗口枚举失败后按任务停手规则停止。 |

## 与现行 starpia-forge 分支行为差异

- 现行桥：`GET http://127.0.0.1:8100/health` 在测试前后均返回 `ok=true`、`ready=true`、子进程 PID 12280；二进制产品版本为 `1.5.0+9b437c1cc7efb3bfd8a4aaf6584852647a48e6be`。
- 上游 v0.3.0 隔离桥：二进制产品版本为 `0.3.0+7711474d40b718fa2125177f0ea87e8458e3ec2a`，`tools/list` 返回 19 项，但无法枚举同会话受控记事本窗口。
- 工具差异：现行桥日志存在 `windows_set_value`、`windows_get_value`、`windows_keys` 成功调用记录；v0.3.0 原生工具清单没有这三个名称。
- 未完成的点击、中文输入、截图、自愈、授权上下文和超时/取消差异均标记 `NOT_RUN`，不作兼容推断。
