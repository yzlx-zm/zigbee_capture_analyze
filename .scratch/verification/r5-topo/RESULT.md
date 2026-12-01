# R5 改造前后实测对照

> 2026-12-01 执行窗口。所有数字来自 CDP 实测（`.scratch/verification/r5-topo/*.mjs`），
> 不是估算。测量口径：从 `location.hash='topo'` 那一刻，到 `#cy-graph` 出现 canvas 且遮罩消失。

## 一、改了什么（4 点）

| # | 位置 | 改动 |
|---|---|---|
| ① | `state.js:70-79` | **删除** `sr()` 里的 `A.get('/api/topology/graph')` — 1.3s 同步 CPU 独占事件循环，是真正的卡顿源 |
| ② | `topo.js:2141-2205` | 页面入口改为**缓存优先**：键 `{dataToken, pan, t0, t1}` 未变 → 同步重画（零请求零遮罩） |
| ③ | `topo.js:176-196`, `app.css:317-334` | 遮罩改**实心**、提到 `.page` 级（盖侧栏+工具栏+画布）、加不确定进度条；`showTopoLoading()` 提到所有 await 之前 |
| ④ | `state.js:13-19,70,150-155` | 新增 `S.dataToken` 数据令牌 — 只有素材真的换了才 +1（`sr()` / `tick()` 两处更新） |

## 二、根因复核：票里的第四条是错的

票说"后端不是瓶颈，白屏 100% 在前端"。对 `/api/topology/events` 成立（13ms），但**漏了 `/api/topology/graph`**：

| 端点 | 耗时 | 缓存 | 性质 |
|---|---|---|---|
| `/api/topology/events` | 13ms | 有（导入时预计算） | 拓扑页取数 |
| **`/api/topology/graph`** | **1,251–1,299ms** | **无** | `async def` 里跑同步 CPU 活 → **独占事件循环** |

并发实测（`blocking.mjs`）：

```
events 单独             36ms
graph 本身            1217ms
events 在 graph 期间  1223ms   ← 被堵
status 在 graph 期间  1218ms   ← 被堵
```

调用方：`state.js` 的 `sr()`。而 `sr()` 不只在导入完成时跑 —— `import.js:54` 的
`/api/import/last` 回调也调它 → **每进一次导入页就打一次 1.3 秒**。

## 三、改造前后对照

### 3.1 主场景（108,324 包 / 85 节点，主 PAN 显示 21 节点）

| 场景 | 改造前 | 改造后 | 结论 |
|---|---|---|---|
| 首次进入拓扑页 | 96–135ms，events 1 次 | **92–102ms**，events 1 次 | 首次略快，遮罩 47ms→**8ms** 就出现 |
| 报文→拓扑 切回 | 30–42ms，**events 1 次** | **16–23ms，events 0 次** | ✅ 无请求，快 40% |
| 节点→拓扑 切回 | 39ms，**events 1 次** | **16–29ms，events 0 次** | ✅ |
| **拓扑→导入页(120ms)→拓扑** | **1,448ms** | **21ms** | ✅ **69 倍** |
| **导入完成→立刻点拓扑** | **1,591ms，遮罩从未出现** | **88–98ms，遮罩 3–11ms 出现** | ✅ **16 倍** |

### 3.2 四档素材矩阵（`matrix.mjs`）

| 素材 | 首次出图 | events | 切回出图 | 切回 events | 换数据识别 |
|---|---|---|---|---|---|
| 876包 / 31节点 | 101–109ms | 1 | **5ms** | **0** | 基准 |
| 11,621包 / 9节点 | 23–58ms | 1 | **1–4ms** | **0** | ✅ 4→3 节点 |
| 8,435包 / 122节点 | 70–75ms | 1 | **5–6ms** | **0** | ✅ 3→10 节点 |
| 108,324包 / 85节点 | 42–54ms | 1 | **6–25ms** | **0** | ✅ 10→21 节点 |

**全部 < 100ms，全部 0 请求。**

### 3.3 失效条件（一个不漏）

| 失效源 | 触发方式 | 实测结果 |
|---|---|---|
| 新导入（在导入页） | 真实 UI 文件选择 + 导入 | ✅ 重新请求，节点 4→3 |
| 新导入（在别的页面完成） | 导入中切到报文页等完成 | ✅ 重新请求（`tick()` 里更新令牌），节点 4→3 |
| 换 PAN | 点 PAN 列表第 2 行 | ✅ 重新请求，92→7 节点；切回仍保持 237F 且 0 请求 |
| 重置过滤 | 点 🗑 重置 | ✅ 重新请求，7→92 节点 |
| 清空数据 | DELETE /api/import/clear | ✅ 空态提示正常显示（"还没有导入抓包数据"） |
| 时间窗变化 | 设置 S.topoT0/T1 后切回 | **不重发** — 见下方说明 |

**关于时间窗**：`events` 端点本来就不按时间窗取数（拖游标是前端本地过滤），
改造前每次切回也传空时间窗重发一次，纯浪费。改造后 **不重发但 UI 同步正确**
（实测滑块 500→123→500、刻度标签正确）。已用 `git stash` 对照确认改造前行为。

## 四、遮罩实测（`shotmask.mjs`）

用 CDP 网络延迟 1200ms 让遮罩停留后抓取：

```json
{"maskVisible":true,
 "maskBg":"rgb(245, 246, 250)",          ← 实心 (原 rgba(248,250,252,0.85) 半透明)
 "maskText":"⏳ 正在加载拓扑… 首次加载需要几秒 (大包十几秒); 之后切回来会秒开",
 "barVisible":true,
 "maskBox":{"l":0,"t":44,"w":1440,"h":896},
 "pageBox":{"l":0,"t":44,"w":1440,"h":896},   ← 与整页完全重合
 "sideWidth":340,                             ← 侧栏 340px 也被盖住
 "blocked":true}                              ← .cy-load-block 禁用整页交互
```

截图：`shots/after-loading-mask.jpg`、`shots/after-loaded.jpg`、`shots/after-empty.jpg`

## 五、回归验证

五个页面冒烟（import / topo / tl / nodes / diag）：全部渲染正常，**0 异常**。

## 六、发现但未修（超出本票/本工作线范围）

| # | 问题 | 位置 | 说明 |
|---|---|---|---|
| 1 | `TypeError: Cannot set properties of null` | `import.js:380` | 离开导入页时 `/api/keys` 未返回，回调写已销毁的 `#pkey-body`。**改造前就存在**（stash 对照确认），与本次改动无关。建议另开工单 |
| 2 | `/api/topology/graph` 后端仍慢（1.3s） | `backend/api/topology.py:549` | 前端已不再调用它，但端点本身仍是 `async def` 里跑同步 CPU。**不改后端**（本票约束），留给后续 |

## 七、怎么复跑

```bash
# 后端
python -m backend --port 8720 --no-browser

# 浏览器 (独立 profile, 别杀用户 Edge)
"/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
  --remote-debugging-port=9222 --user-data-dir="C:/tmp/edge-cdp-r5" --headless=new about:blank &

cd .scratch/verification/r5-topo
node matrix.mjs        # 四档素材矩阵
node measure.mjs       # 首次/切回
node immediate.mjs     # 导入完成立刻点拓扑
node importpath.mjs    # 拓扑→导入→拓扑 (原 1.4s 场景)
node pan.mjs           # 换 PAN / 重置
node invalidate.mjs    # 失效条件 + 清空空态
node shotmask.mjs      # 遮罩视觉证据
```
