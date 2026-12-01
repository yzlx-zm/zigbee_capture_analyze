# R5-2 记录已迁移（2026-12-01）

> 本目录原为 R5-2 暂停备份。R6 已完成，代码已确认在仓库中，备份删除。

## 结论

**R5-2（拓扑展示优化）的代码已随 R6 的提交 `780c61b` 一起入库。**

原因：两个窗口共用同一工作区，R6 提交时 git 提交的是整个文件 ——
R6 改的是 async 代际守卫，R5-2 改的是布局/样式，两者在同一文件的不同代码段，
于是 R5-2 被一并提交，记在了 `fix(R6)` 名下。

代码本身完整、已验证，**不需要回滚**。归属说明见下一个提交。

## R5-2 改了什么（这些都在 `frontend/js/topo.js`）

1. `R_OARC_CENTER` / `R_OARC_MIN` / `R_OARC_MAX` — 孤儿弧段参数（底部，14°~90°）
2. `R_SPARSE_SEEN = 20` — 稀疏设备帧数阈值
3. `computeRadialPositions` 里的孤儿块 — 从铺满 360° 改为底部紧凑弧
4. `renderGraph` 循环 — `isOrphanSet` 查表 + `isSparse` + `sparse`/`orphan-node` class
5. 样式表 — `node.sparse` 规则（必须排在 dense/offpath 之后）
6. `applyRadialLabels` — 稀疏节点地址 `text-opacity` 0.55
7. `applyRadialLayout` 末尾 — 含标签的 fit-to-view（rAF 双跳，等底部面板撑开）

## 验证结果（2026-12-01 复测，R6 合并后）

| 素材 | 节点 | 孤儿 | 弧段跨度 | 稀疏弱化 | 越界 |
|---|---|---|---|---|---|
| 876包/31节点 | 4 | 3 | 60° | 2 | 0 ✅ |
| 11621包/9节点 | 3 | 0 | — | 0 | 0 ✅ |
| 8435包/122节点 | 10 | 0 | — | 0 | 0 ✅ |
| 108324包/85节点 | 21 | 0 | — | 0 | 0 ✅ |
| 12206包/2825节点 | 92 | 3 | 7° | 2 | 0 ✅ |

R5 缓存功能同时复测：首次 118ms / 切回 21~22ms / **0 请求**，未受 R6 影响。

## 复跑

```bash
cd .scratch/verification/r5-topo
node regress.mjs    # 五档素材：孤儿/稀疏/越界
node clip.mjs       # 越界检查
node measure.mjs    # R5 缓存（首次/切回）
```

证据截图在 `.scratch/verification/r5-topo/shots/`：
`R52-BEFORE-92nodes.jpg`（改前：孤儿铺满整圈）、`R52-AFTER-92nodes.jpg`（改后：底部一簇）。
