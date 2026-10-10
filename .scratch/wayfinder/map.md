# Wayfinder Map — Zigbee 网络分析平台

> 模式: wayfinder (mattpocock skills) | 本地 markdown tracker
> **重建: 2026-10-10** — 旧 57 张工单 + 旧地图已整体归档至
> `archive/2026-10-10-legacy/`（历史可查，不再作为待办）
> 使用: 每个 cmd 会话先读本地图 → 认领一个 frontier ticket → 解决 → 更新地图 → 下一个会话

## Destination

Zigbee 网络场景检测体系 (L1-L7 文档→测试→工具闭环) 在拓扑分析工具上完整落地:
每个场景有 ①14 层拆解文档 (官方依据+实测验证) ②检测器规则 (可编程) ③前端诊断展示,
关键网络问题能从抓包直接定位根因 (含真实素材验证)。

## Notes

- 领域: Zigbee 抓包分析 (cubx/pcap), Silicon Labs 生态 + Telink 设备
- 工作流铁律: 文档→测试→工具;判定规则成立即可 (计数允许素材浮动);不妄自揣测,不懂问用户
- 每个会话必读: 本地图 + `memory/zigbee_l1_scenario_engine.md` (用户记忆) + `CONTEXT.md` (领域词汇)
- **基线**: `baseline-2026-10-10` (git tag) + `docs/TOOL-BASELINE-2026-10-10.md`（审核对照基准）
- 关键知识: 素材台账 `.scratch/verification/capture_materials.md`；素材目录 `C:\Users\Administrator\Desktop\zigbee_capture\`
- Git: 提交+推送由 Claude 负责（代理网络不稳定，push 失败时本地提交保留）
- 后端: `python -m backend --port 8720`（改代码需重启）；CDP 截图走查: Edge 9222 + `.scratch/verification/t3-manual/shot_lib.mjs`
- 铁律补充 (2026-10-10): **一次会话只解一个 ticket**；工单状态、Resolution、map 条目三者必须同步（历史账实不符是本次重建的直接原因）

## Decisions so far

> 本表只记录 **2026-10-10 重建之后** 的决策。历史决策（L1-L7 场景闭环、解析器工程、UI 工程、稳定化、打包分发、AI 侧边栏、学习机制等）见 `archive/2026-10-10-legacy/map.md`。

（暂无）

## 当前阶段: 全面审核准备期 (2026-10-10 起)

用户规划（已确认）:

| 顺序 | 事项 | 状态 |
|------|------|------|
| 0 | 工具基线状态存储 | ✅ 完成 (2026-10-10) |
| 1 | 工单归档重来 | ✅ 完成 (2026-10-10) |
| 2 | **Wayfinder GUI**（Tkinter + .bat，只读 MVP 四项：工单列表/账实核对/详情面板/提示词库） | 🟡 方案文档先行 |
| 3 | 工具全量审核（六维度：功能/体验/数据正确性/代码质量/交付就绪/文档一致性） | 待 GUI 可用；**先出审核清单**再开审 |

## Not yet specified

> 工具本身的进化方向（审核后可能重新排序或作废）

- **G1 统一证据等级** — verified/supported/inferred/unknown/not_enough_data/not_decrypted 贯穿诊断/拓扑/报文/节点/AI/导出
- **G2 统一数据契约** — 原始/解析/派生/显示字段分层 + source/scope/confidence 标记
- **G3 大包索引与缓存** — 导入后建索引（时间/PAN/地址/层/cluster/APS counter），免全量扫描
- **G4 拓扑链路质量与证据展示** — 边显示绘制原因 + LQI/RSSI/Link Cost 分层；禁止无依据推断
- 未实现/已撤回（归档票）: U18 时间窗输入体验 / U19 Ubiqua 直连导入 / U20-J 批量拆段（已按用户反馈撤回）

## Out of scope

- 设备固件/网关固件实现层修复 (工具只定位, 不修固件)
- 现场网络配置调整
