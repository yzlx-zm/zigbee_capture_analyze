# R5 实测记录 — 拓扑页白屏根因复核

> 2026-12-01 执行窗口实测。**票里的根因是总控读代码推出来的，这里逐条验证。**

## 一、环境与素材

| 项 | 值 |
|---|---|
| 后端 | `python -m backend --port 8720 --no-browser` |
| 浏览器 | Edge 158 headless, CDP 9222, 视口 1440×940 |
| 素材 A | `2-群控压测问题包.cubx` — 108,324 包 / 85 节点 (复制为 `D:/tmp/r5/group-108k.cubx`) |
| 素材 B | `中继入网抓包(1).cubx` — 8,435 包 / 122 节点 (复制为 `D:/tmp/r5/relay-122.cubx`) |
| 测量方法 | `Page.addScriptToEvaluateOnNewDocument` 注入 recorder：rAF 逐帧采样 + fetch 计时 + hashchange 打点 |
| 脚本 | `measure.mjs` / `flow.mjs` / `immediate.mjs` / `timeline.mjs` / `blocking.mjs` |

## 二、核心发现：真正的卡顿源不在拓扑页，在导入页的 `/api/topology/graph`

### 2.1 后端实测（curl，108,324 包）

| 请求 | 耗时 | 大小 | 说明 |
|---|---|---|---|
| `/api/topology/events`（热） | **13ms** | 54,688 B | 与票一致 |
| `/api/topology/events`（冷） | 13ms | | 导入时已预计算 (`files.py:52`) |
| **`/api/topology/graph`** | **1,251~1,299ms** | 19,348 B | ⚠️ **后端唯一的慢端点** |

`/api/topology/graph` 无缓存，且是 `async def` 里跑**同步 CPU 活**（`topology.py:549-561` → `topo.build()` + `_enrich_nodes()`），
**不经过 run_in_threadpool** → 事件循环被独占。

### 2.2 并发阻塞实测（`blocking.mjs`）

```
events(alone)              36ms
graph(itself)            1217ms
events(during graph)     1223ms   ← 被阻塞
status(during graph)     1218ms   ← 被阻塞
```

**结论：graph 跑的时候，busy 事件循环导致所有其它请求排队。**

### 2.3 谁在调 graph —— `state.js:58`

```js
export function sr(d,fname){ ... A.get('/api/topology/graph').then(function(td){S.topo=td}); ... }
```

`sr()` 在两处被调用：
- `state.js:132` — 导入完成（`tick()` 里 `status==='done'`）
- `import.js:54` — `A.get('/api/import/last')` → **每次进导入页都重放 sr()**

→ **每进一次导入页，就打一次 1.3s 的同步 CPU 活。**

### 2.4 真实用户流程实测（`flow.mjs`，108k 包）

进导入页时的 API 耗时：

```
/api/ai/config          3ms
/api/import/last        5ms
/api/import/verify      6ms
/api/version            6ms
/api/topology/graph  1231~1287ms   ← 1.3s 同步 CPU
/api/import/status   1238~1318ms   ← 被它阻塞
/api/keys            1087~1143ms   ← 被它阻塞
```

**这才是用户看到的"卡"：机箱里 1.3s 的事件循环被独占，此时点拓扑，前端什么响应都拿不到。**

### 2.5 最恶劣场景：导入完成 → 立刻点拓扑（`immediate.mjs`）

```
{"t":1,   "why":"hash->#topo"}                 ← 切页
{"t":4,   "why":"raf", "canv":0, "mask":false}  ← 页面建好, 遮罩是 hidden
....
{"t":1592,"why":"raf", "canv":3, "mask":false}  ← 1.6s 后才出图

→ 从切页到出图: 1591ms
→ 遮罩首次出现: 从未出现          ← ★ 关键
→ 慢请求: /api/import/status=1533ms, /api/keys=1367ms
```

**两个叠加的 bug：**

1. **`init()` 第一句就是 `A.get('/api/import/status')`**（`topo.js:2118`）。
   这个请求被 graph 堵住 1.5s → `loadData()` 根本还没被调用 → `showTopoLoading()` 没跑
   → **遮罩始终是 HTML 初始的 `hidden`** → 用户看到的就是纯白画布。
   **这不是"遮罩太透明看不见"（票根因③），是遮罩压根没显示（票没发现）。**
2. 同时 `import.js:380` 抛 `TypeError: Cannot set properties of null` ——
   用户在导入页看到结果卡的一瞬间切走，`#pkey-body` 已被销毁，`/api/keys` 回调写它 → 异常。

## 三、票里四条根因的复核结论

| # | 票里的根因 | 复核结论 | 证据 |
|---|---|---|---|
| ① | 页面入口无条件 `loadData()`，不用 `S.topo` 缓存 | **成立**，但**不是主因** | `topo.js:2129-2137` 确实无条件调用；但热缓存下 events 只要 7~13ms，切回实测 30ms 出图 |
| ② | 每次切页清空 `#mc` → `cy` 销毁 + 遮罩回 `hidden` | **成立** | `index.html:26` + `topo.js:52`；`timeline.mjs` 实测每次切回 `mc-rebuilt` → `cy` 重建 |
| ③ | 遮罩半透明导致"看起来像白屏" | **不成立（不是主因）** | 遮罩只在 47ms~96ms 可见，正常时用户根本看不到；真正白屏时**遮罩是 hidden** |
| ④ | `renderGraph` 542 行同步函数阻塞主线程 | **部分成立** | 108k 包 21 节点实测 50~70ms；122 节点素材也只有 ~74ms。**不是秒级卡顿的原因** |
| **⑤（票没有）** | **`/api/topology/graph` 1.3s 同步 CPU 独占事件循环** | **★ 真正的主因** | 见 2.1~2.5 |

**总控"后端不是瓶颈"的结论对 `/api/topology/events` 成立，但漏了 `/api/topology/graph`。**

## 四、改前基线数字（4 档素材待补）

### 4.1 108,324 包 / 85 节点

| 场景 | 出图耗时 | events 请求 | 遮罩 |
|---|---|---|---|
| 首次进入（导入页已加载完、graph 已跑完） | 96~102ms | 1 次 / 9~11ms | 可见 47→96ms |
| 报文→拓扑 切回 | 30~39ms | 1 次 / 7~10ms | 可见 0ms（太快） |
| 节点→拓扑 切回 | 39ms | 1 次 / 12ms | 同上 |
| **导入完成→立刻点拓扑** | **1591ms** | 0 次（根本没发出去） | **从未出现** |

### 4.2 8,435 包 / 122 节点

| 场景 | 出图耗时 | events 请求 |
|---|---|---|
| 首次进入 | 87ms | 1 次 / 45ms |
| 切回 | 38ms | 1 次 / 13~26ms |

注：该素材主 PAN 只有 10 节点（122 是 total_nodes），所以渲染量不大。

## 五、待办

- [ ] 四档素材补测（876 包 / 11,621 包 未测）
- [ ] 改造后同样四档复测
