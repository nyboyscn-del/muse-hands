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

## 2026-12-02 P1 R4 交互桌面重测记录

本轮发布包 SHA-256 复核为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`，与任务指定值一致；现行 8100 桥 health 为 `ok=true`、`ready=true`、`version=2.1`、`pid=12280`。交互桌面工具要求运行本地 Google Drive ZIP 内的程序前取得即时确认；首次准备阶段因确认尚未到达而暂停，随后收到用户确认并继续。R2 既有结果不作为 R4 实测结论。

收到即时确认后的续测：独立宿主 PID 70940 以 `HOST\USER` 在 `WinSta0\Default` 启动隔离 v0.3.0 PID 70748；直接 `tools/list` 返回 12 项原生工具，现行 8100 health 列 7 项虚拟工具。宿主随后启动 `notepad.exe` 得 PID 44524，但该 PID 在桌面采样时已退出。`windows_list_windows` 返回的首项是用户原先打开的 `scratch-notes.txt - Notepad`；`windows_snapshot` 也显示该窗口及多个已有文件标签。宿主脚本误把此既有窗口记为 `preflight_pass`，复核进程身份后否定该自动判定：**被测受控记事本未被证明可枚举或 snapshot，前置验活 FAIL，九项继续保持 NOT_RUN。** 未对用户既有记事本执行点击、输入或发键。隔离桥与宿主已停止，18101 无监听，诊断日志保留在 `.p1-r4/host.log`；现行 PID 12280 health 仍正常。

映射边界沿用前次诊断，**本轮未复测**：`windows_set_value→windows_fill` 与 `windows_get_value→windows_get_text` 仅覆盖文本子集，RangeValue、Toggle、SelectionItem 未覆盖；`windows_keys→windows_send_keys` 需将快捷键字符串转换为 `chord`、序列转换为 `keys[]`，实际发键仍待 USER 交互桌面复测。MCP 失败结果的 `isError` 语义及超时、取消行为亦待本轮实测，不能视为兼容通过。

## 2026-12-02 P1 R5 前置三闸重测

发布件 SHA-256 再次实测为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`。在 `.p1-r5` 编译独立 WinForms `TestApp.exe`（4,608 字节，SHA-256 `9BE9F5884C156BDCD59FA0D32F51E2B4E43D3AEA842B4F8578541053C6CB0EF2`），标题 `P1-R5-TEST`，TextBox 初始哨兵 `P1R5-SENTINEL-20261202`。

收到即时确认后，由 USER 交互桌面宿主 PID 66528 启动隔离 v0.3.0 PID 69676 和 TestApp PID 65456。桌面采样原文为 `User=HOST\USER`、`Station=WinSta0`、`Desktop=Default`；`Get-Process` 记录 TestApp PID 65456、`Path=D:\muse-hands\.p1-r5\TestApp.exe`、`MainWindowHandle=2958116`。**闸① PID 存活：PASS。闸②枚举窗口归属路径：FAIL**，因为同次 `FindWindow("P1-R5-TEST")` 返回 `Hwnd=0`、`OwnerPid=0`、`OwnerPath=null`；在取得窗口归属证据前不能仅凭进程路径放行。**闸③ snapshot 哨兵：NOT_RUN。** 宿主自动停手并终止隔离子进程；九项均 **NOT_RUN**。初始化期间 `tools/list` 返回 12 项原生工具，现行 8100 health 列 7 项虚拟工具；19 项完整核对和三组映射实测未进入。文本子集及 RangeValue/Toggle/SelectionItem 未覆盖边界维持原判，发键与协议错误/超时/取消仍待复测。`host.log` 留存诊断，18101 已释放，现行桥 PID 12280 health 为 `ok=true`、`ready=true`、`version=2.1`。

## 2026-12-02 P1 R6 前置三闸重测

发布件解压前 SHA-256 为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`，与任务指定值相同。`.p1-r6/TestApp.exe` 编译成功，4,608 字节，SHA-256 `762C6037F12933C865732A27F6D1F48881F2626D0850F8CF7121ECE6F9A8C9E4`。在用户确认后，宿主 PID 61408、隔离 FlaUI PID 65948、TestApp PID 69832 位于 `HOST\USER` 的 `WinSta0\Default`；TestApp `MainWindowHandle=26747518`，对该句柄 `GetWindowThreadProcessId` 得 `OwnerPid=69832`，`OwnerPath=D:\muse-hands\.p1-r6\TestApp.exe`。桥的 `windows_list_windows` 返回 `- w1: "P1-R5-TEST" (TestApp)`。

**闸① PID 存活：PASS；闸②句柄所有者/路径及桥枚举：PASS；闸③ snapshot 哨兵：FAIL。** `windows_snapshot({handle:"w1",maxDepth:5})` 原文含 `- window "P1-R5-TEST" [ref=w1e1]`、`- textbox "[P1R5Input]" [ref=w1e2]`，但不含 `P1R5-SENTINEL-20261202`。按 R6 的字面判据停手，九项全部 **NOT_RUN**。上游 `tools/list` 在初始化期间返回 12 项原生工具，现行 health 列 7 项虚拟工具；19 项完整核对、三组映射实测、发键和协议/授权测试均未进入。隔离宿主/桥/TestApp 已停止，18101 无监听，现行桥 health 保持 `ok=true`、`ready=true`、`version=2.1`、`pid=12280`。

复盘推断（不是 R6 放行证据）：此版本 snapshot 的树文本显示控件类型、Name 与 ref，未显示 TextBox 当前 Value；下一版验活判据可在 snapshot 锁定唯一控件 ref 后，用只读 `windows_get_text` 核验哨兵，或让测试应用把哨兵同时设置为 AccessibleName。R6 明确要求 snapshot 本身含哨兵，本轮不能借此改判。Gemini 网页双路复盘已尝试，但专用标签页的浏览器控制两次超时，未取得外部回答。

## 2026-12-02 P1 R7 双 Nonce 三闸及九项重测

发布件解压前 SHA-256 再次实测为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`。在 `.p1-r7` 编译双参数 TestApp：随机 `RUN-1B2F26824213` 写入只读 Label.Text，`VAL-3E6F70E6AF5F` 写入 TextBox.Text；标题 `P1-R5-TEST`，输入框标识 `P1R5Input`，AccessibleName 为空。用户确认后，USER 交互桌面宿主 PID 71912 启动隔离上游 PID 42192 和 TestApp PID 63160。

前置闸① **PASS**：TestApp PID 63160 存活；闸② **PASS**：进程 `MainWindowHandle=271664`，所有者 PID 63160、路径 `.p1-r7/TestApp.exe`；闸③-a **PASS**：`windows_snapshot` 精确包含 `- text "RUN-1B2F26824213" [ref=w1e4]` 与 `- textbox "[P1R5Input]" [ref=w1e2]`；闸③-b **PASS**：`windows_get_text(ref=w1e2)` 5 ms 返回长度 16 的 `VAL-3E6F70E6AF5F`，复核 PID 与 StartTimeUtc 未变。snapshot 只承担结构/定位，值由 get_text 独立验证。

| 九项 | R7 结果 | 本轮证据及边界 |
|---|---|---|
| ① 19 项工具清单和三组映射 | PASS（限定文本子集） | 上游原生 12 项、现行 health 虚拟 7 项，共 19 项且无重名；`windows_send_keys(ref=w1e2,chord=Ctrl+End)` 返回 `Sent keys Ctrl+End to w1e2`；`windows_fill` 写入 `P1-R7-FILL-TEST`，`windows_get_text` 精确读回。对应 `keys→send_keys` 单次发键及 `set_value→fill`、`get_value→get_text` 文本子集。RangeValue、Toggle、SelectionItem 和按键序列未覆盖；上游不存在旧三名称，尚未实现适配层。 |
| ② 窗口枚举 | PASS | 九项阶段 `windows_list_windows` 返回 `- w37: "P1-R5-TEST" (TestApp)`；同次 TestApp PID 63160、MainWindowHandle 271664、路径 `.p1-r7/TestApp.exe`。w1→w37 是调用期间的临时 ref 变化，不能把 ref 当稳定 OS 句柄。 |
| ③ find_elements | FAIL（停手点） | 上游 `tools/list` 没有选择器查找工具；`windows_snapshot(handle=w37)` 仅返回 `textbox "[P1R5Input]" [ref=w37e2]` 等树节点，未提供边界或选择器无匹配时的明确空结果，未满足本清单的标识、类型、名称、边界及空结果判据。现行 health 中有虚拟 `bridge_find_elements`，但不能据此宣称上游兼容。 |
| ④ 点击 | NOT_RUN | ③ 失败后停手。 |
| ⑤ 中文文本输入 | NOT_RUN | ③ 失败后停手。 |
| ⑥ 截图 | NOT_RUN | ③ 失败后停手，无截图产物。 |
| ⑦ 进程自愈 | NOT_RUN | 未做故障注入；后续仅停止隔离进程作清理。 |
| ⑧ 协议差异（isError、超时/取消） | NOT_RUN | 未发错误/超时/取消测试请求，不能推断语义。 |
| ⑨ 授权上下文 | NOT_RUN | 未发只读/写操作授权对照。 |

九项未全过，R7 不提交、不推送。隔离宿主、桥、TestApp 已停止，18101 已释放；现行桥 health 仍为 `ok=true`、`ready=true`、`version=2.1`、`pid=12280`。目录清理结果见 R7 回执。

## 2026-12-02 P1 R8 补测准备与执行阻断

指定发布 ZIP 解压前 SHA-256 实测为 `87A17503C9DE62A75F96E04A71B68B57D1FD30B314B9203E7028B706BB80C451`。已在 `.p1-r8` 准备 R7 双 Nonce TestApp 源码、宿主脚本副本、上游核心及现行 `bridge.py` 的隔离副本；隔离桥副本端口设为 18102，测试控制宿主设为 18103。尝试启动两者的 `Start-Process` 命令被自动审批拒绝（`blocked by policy`），未执行。复核无 `status.json`、无 18102/18103 监听、无 `.p1-r8` 核心进程。因此本轮没有前置三闸或 GUI 实测，不能沿用 R7 结果冒充 R8 证据。

| 项目 | R8 结果 | 证据边界 |
|---|---|---|
| ③ find_elements 原生层 | FAIL（沿用 R7 结论） | 上游无选择器查找接口；R7 snapshot 无边界、选择器入参及空结果语义。 |
| ③ find_elements 组合层 | BLOCKED / NOT_RUN | 隔离 `bridge.py` 可通过同目录 exe 指向 `.p1-r8/FlaUI.Mcp.exe`，但隔离宿主启动被审批阻断；未调用 `bridge_find_elements`，命中、bounds、空结果均未验证。 |
| ④ 点击 | NOT_RUN | 未通过本轮前置闸，未调用 `windows_click`。 |
| ⑤ 中文文本输入 | NOT_RUN | 未调用输入及精确读回。 |
| ⑥ 截图 | NOT_RUN | 未取得图像数据或尺寸。 |
| ⑦ 进程自愈 | NOT_RUN | 未启动隔离核心，未故障注入。 |
| ⑧ 协议差异 | NOT_RUN | 未测试无效 ref 的 `isError`、错误文本、超时或取消。 |
| ⑨ 授权上下文 | NOT_RUN | 未进行只读/写操作对照。隔离桥副本静态代码可见 HTTP key 校验，目标窗口与目录作用域运行时约束未获验证。 |

R8 未达到提交门槛，不提交、不推送。现行 8100 health 仍为 `ok=true`、`ready=true`、`version=2.1`、`pid=12280`；详细记录见 R8 回执。

## 2026-12-02 P1 R9 隔离补测

复用 `.p1-r8` 准备件：TestApp.exe 与上游 FlaUI.Mcp.exe 均存在，TestApp SHA-256 为 `00AC752CBDDCB04172A664A630A113708C2A4706853688ACC539A9AB8E0E7823`。第一次直连宿主验身到闸二后，`windows_list_windows` 两次返回 `Failed to list windows: 0x80131505`、第三次超时，宿主自动清理。停止同时运行的 18102 隔离桥后，第二次直连宿主生成新双 Nonce 并通过三闸：TestApp PID 45840、句柄 2037818 的 OwnerPid/OwnerPath 匹配；snapshot 精确含 `- text "RUN-10AC0502A394" [ref=w1e4]` 和 `textbox "[P1R5Input]" [ref=w1e2]`；`windows_get_text(ref=w1e2)` 5 ms 精确返回 `VAL-ED539BD2E302`，PID/StartTime 不变。

| 项目 | R9 结果 | 实测证据与边界 |
|---|---|---|
| ③ 原生层 | FAIL（R7 历史结论） | 上游没有选择器接口；本轮不改判。 |
| ③ 组合层 | **FAIL** | 18102 隔离 `bridge.py` 的核心确为 `.p1-r8/FlaUI.Mcp.exe`。`bridge_windows(query=P1-R5-TEST)` 在 Win32 层返回 TestApp PID 45840、rect `[2550,399,3210,729]`，但 FlaUI handle 为 `-`；上游 `windows_list_windows` 报错/超时。自愈换新 PID 后仍无法映射。为避免猜测 ref 触及用户窗口，未用临时 `w1`。两条 `bridge_find_elements` 调用只用明确无效 `w999999`，分别返回 `isError=true`、`Window not found: w999999`，未证明目标命中/bounds或目标内明确空结果。断点为组合桥到上游的目标句柄映射。 |
| ④ 点击 | **PASS** | `windows_click(ref=w1e3)` 非 `isError`，返回 `Invoked ClickMe`；随后 snapshot 的文本从实例 Nonce 变为精确 `Clicked`。 |
| ⑤ 中文输入 | **PASS** | `windows_fill(ref=w1e2,value="中文输入测试 R9")` 非 `isError`；`windows_get_text` 精确返回相同字符串。 |
| ⑥ 截图 | **PASS** | `windows_screenshot(handle=w1,background=true)` 非 `isError`，返回 PNG 8798 字节、660×330，文件保留于 `.p1-r8/r9-testapp-screenshot.png`。 |
| ⑦ 进程自愈 | **PASS** | 杀隔离组合桥上游 PID 79676 后，`tools/list` 返回 HTTP 200 和 19 项，health 为 `ready=true`、新 PID 71912；恢复请求耗时 555 ms。从杀进程到收到响应约 127906 ms，含审批/发起请求等待，非纯自动恢复时长。 |
| ⑧ 协议差异 | **PASS（必测无效 ref）** | `windows_get_text(ref=w999999e999999)` 返回 `isError=true`、`Element not found: ... Run windows_snapshot to refresh element refs.`；组合桥窗口枚举曾发生客户端 20 秒超时，但未构造可判定的协议取消测试，不据此推断取消语义。 |
| ⑨ 授权上下文 | **FAIL** | 18102 `/rpc` 无密钥和错误密钥均 HTTP 401 `unauthorized`；持密钥可读取隔离 TestApp 的 Win32 窗口记录，原生直连对 TestApp 写操作成功。隔离桥 `bridge.py` 静态处理器只有通用密钥校验和工具转发，未观察到目标窗口/隔离目录白名单、只读与写分级门控；`bridge.log` 有工具名/耗时记录，但无授权主体、目标范围和决策字段。没有对用户窗口做越权探测。密钥门控通过，作用域/写门控未满足清单判据。 |

R9 因③组合层和⑨ FAIL 不提交、不推送。宿主、TestApp、隔离上游核心均停止，18102/18103 无监听；`.p1-r8` 及日志保留。现行 8100 health 在收尾为 `ok=true`、`ready=true`、`version=2.1`，但 PID 从任务预期 12280 变为 49900；49900 的路径仍为 `C:\Users\USER\FlaUI-MCP\FlaUI.Mcp.exe`，创建时间 2026-12-01 18:01:33 -08:00，早于本轮隔离启动。详细原始证据见 R9 回执和 `.p1-r8` 诊断文件。

## P1 最终结论（2026-12-02 定版）

P1 验证任务 CLOSED；上游换芯验收 FAIL，阻塞项为③（原生层无选择器查找接口、组合层目标句柄映射未建立，两层均 FAIL）。总结论：**当前不可换芯**——上游 FlaUI-MCP v0.3.0 不能等价替换现行内核，starpia-forge 分支版留任生产内核，桌面桥接口基线冻结为现行 19 项。

⑨授权上下文在桥层仅有单一密钥门控（PASS），目标范围白名单、只读/写操作分级、审计事件三项按架构分工转交 P2：登记为 `Item09=P2_REQUIRED_NOT_YET_VERIFIED`，作为 P2 gateway 的硬性验收阻断项；原始实测证据保留在本清单 R9 节，不改判为 PASS。

换芯研究 DEFERRED：不设并行预研、不安排定期重复测试；仅在外部触发条件出现时重启评估（上游补齐完整的选择器查找能力、出现可验证的句柄适配实现、或现行分支版出现明确的维护/安全/生产可靠性问题）。本结论经双路独立讨论（ChatGPT 与 Gemini 均选 A）与 Muse 裁决定版，裁决稿见项目讨论记录（2026-12-02）。
