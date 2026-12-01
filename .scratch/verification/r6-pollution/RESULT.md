# R6 验证记录 — 页面串味：异步回调跨页污染 DOM

> 执行窗口：页面串味修复 | 日期：2026-12-01
> 素材：`IR22-拉近距离-10子设备-12-1_1130_2019-1130_2140.cubx`（**598,963 包 / 314 节点**，与用户截图同一份）
> 环境：后端 `python -m backend --port 8720 --no-browser` + Edge CDP 9222（headless，1440×940）

---

## 一、修复前：bug 复现（先看到 bug 再修）

脚本 `repro2.mjs`，紧凑时序：进诊断页 → **150ms** 后切拓扑页。

```
第1轮 切到拓扑后 400ms: {"nav":"topo","diagHeader":true,"cards":8,
  "head":"🩺 网络诊断 基于协议数据 (Leave/Rejoin/Announce/Network Status) ..."}
第1轮 切到拓扑后 2900ms: {"nav":"topo","diagHeader":true,...}   ← 不会自愈
🔴 BUG 复现: 导航=topo 但内容是诊断页
```

截图：`repro-round1-polluted.png`（导航高亮「拓扑」，内容区是整页诊断卡）
对比：`repro-02-topo-ok.png`（切换瞬间拓扑页是正常的，之后被诊断页覆盖）

**与用户截图现象一致。**

---

## 二、修复内容

### 机制：路由代际守卫

`frontend/index.html`

```js
function rt(){
  window.__rtGen=(window.__rtGen||0)+1;   // 每次切页 +1
  ...
}
window.__rtAlive=function(g){return g===window.__rtGen;};
```

各页面 `reg()` 开头 `var myGen = window.__rtGen;`，异步回调**第一行**：

```js
if(!window.__rtAlive(myGen)) return;   // 已切走 → 整个回调丢弃
```

### 覆盖清单（每处都是异步回调入口）

| 文件 | 加守卫的位置 | 数量 |
|---|---|---|
| `index.html` | `rt()` 代际号 + `__rtAlive` | 2 处定义 |
| `diag.js` | modules 渐进渲染 / pans / pans.catch / offline / offline.catch / loadLearn×3 / 案例删除 / 补素材 / 案例导入轮询 | **11** |
| `topo.js` | loadData.then / loadData.catch / link-history / import-status.then / import-status.catch | **5** |
| `timeline.js` | tlFillTypes / summary / packets / tlJumpFrame.then / tlJumpFrame.catch / 详情 / import-status / 50ms setTimeout | **8** |
| `nodes.js` | load→render | **1** |
| `import.js` | import/last / 200ms setTimeout / loadKeyPanel | **3** |

### 三处**故意不加**守卫（有充分理由）

| 位置 | 为什么不加 |
|---|---|
| `state.js` 的 `pollImport` | 全局后台导入任务，切页后**必须**继续更新顶栏状态（R5 刚改过这段，`onImportPage()` 已处理跨页刷新） |
| `ai.js` 的 AI 侧边栏 | 模块级单例挂 `body`，不写 `#mc`，设计上就跨页常驻 |
| `tlJumpFrame` 函数开头 | 它是**跨页调用的入口**（诊断页/AI 侧边栏切到报文页后 300ms 调）。守卫只放在它内部的异步翻页回调里，否则会误杀合法跳转 |
| `loadKeyPanel` 用「元素存在」判据而非代际号 | 它会被 `state.js` 上传完成时跨页调用（`window._loadKeyPanel`），用代际号会误杀。`#pkey-body` 在切页时已被清空，元素判断同样准确 |

---

## 三、修复后验证

### 3.1 A/B 对照（证明测试本身有效）

同一脚本，A 组把 `window.__rtAlive` 覆盖成恒真（= 修复前行为）：

| 组 | 结果 |
|---|---|
| **A 无守卫**（修复前） | nav=topo, **diagHeader=true** → 🔴 复现串味 |
| **B 有守卫**（修复后） | nav=topo, diagHeader=false, topoPage=true → ✅ 不串味 |

截图：`AB-A-bug.png` / `AB-B-fixed.png`
**这一步很关键**：没有 A 组，B 组通过只能说明"没复现"，不能说明"修好了"。**

### 3.2 完整验证 `verify2.mjs` — 通过 6/6

延迟注入方式：直接给 `window.A.get` 打补丁（`window.A` 与各模块 import 的 `A` 是同一对象引用），
按 URL 匹配延迟 → **确定性制造竞态窗口**，不依赖素材大小/后端缓存冷热。

| # | 验收项 | 结果 |
|---|---|---|
| 1 | A 组复现串味（测试有效性） | ✅ |
| 2 | B 组不再串味 | ✅ |
| 3 | **渐进渲染保留**（L6 延迟 4s：800ms 就有 7 卡 → 6400ms 8 卡） | ✅ |
| 4 | 快速循环 5 轮（诊断→拓扑→报文→节点→诊断，延迟 1500ms） | ✅ 5 轮全部一致，内容出现后 1.5s 内不被替换 |
| 5 | 循环期间无控制台异常 | ✅ 0 个 |
| 6 | 切走再切回诊断页：数据重新拉取（请求 6→12，卡片 8→8） | ✅ |

截图：`AB-A-bug.png` / `AB-B-fixed.png` / `verify-progressive.png` / `verify-five-round.png` / `verify-switch-back.png`

### 3.3 回归验证 `regress.mjs` — 通过 9/9

| 检查项 | 结果 |
|---|---|
| 反复切页 20 次不累积计时器（稳定 12s 后活跃 interval=0） | ✅ |
| 诊断页卡片渲染（8 卡） | ✅ |
| 拓扑页卡片渲染（4 卡） | ✅ |
| 报文页表格行（200 行） | ✅ |
| 节点页表格行（959 行） | ✅ |
| 导入页表单（pdrop + pkey-body） | ✅ |
| 报文页切回后自动加载（200 行） | ✅ |
| **诊断页证据帧号跳转报文页仍可用**（跨页调用 tlJumpFrame，未误杀） | ✅ `tl-stat="共 589798 包"` |
| 全程无控制台异常 | ✅ 0 个 |

截图：`regress-jump.png`

### 3.4 其它页面异常对比（`probe.mjs`，切走后 4s 内）

| 页面 | 修复前 | 修复后 |
|---|---|---|
| 拓扑页 | 0 | 0 |
| 报文页 | **2 个 TypeError**（`timeline.js:300` 设 null.textContent、`:137` 读 null.options） | **0** |
| 节点页 | **1 个 TypeError**（`nodes.js:189` 设 null.innerHTML） | **0** |
| 诊断页 | 0（但会串味，异常不抛） | 0 |

---

## 四、过程中的两次「假失败」（已查清，非修复引入）

### 4.1 快速循环第 1 轮空白

`verify2.mjs` 首次在大包上跑，第 1 轮 `cards=0`。
**查明**：诊断页在 `/api/diag/pans` 回来前 `#mc` 本来就是空的（原有加载行为）。
`blank-ab.mjs` A/B：守卫开 1600ms 内容出现、守卫关 1200ms，两组都是"出现后导航与内容始终一致"。
→ **不是修复引入**；修正测试判据为「内容出现后是否被替换」。

### 4.2 「计时器泄漏 20 个」

`regress.mjs` 首次测出 20 个活跃 interval，`timer-leak.mjs` 却测出 0 —— 结果不稳定。
`timer-stack.mjs` 抓栈：全部来自 `showTopoLoading` 的 200ms 遮罩计时器。
`timer-final.mjs` 分 5 个时间点（2/3/5/10/15s）测：**修复前后最终都是 0**。
→ 测到的是「切页瞬间请求还在途，遮罩计时器本就活着」，**不是泄漏**。修正判据为「稳定后是否清理」。

---

## 五、诚实标注

| 项 | 状态 |
|---|---|
| 原 bug 路径修复 | ✅ **实测确认**（A/B 对照） |
| 5 轮快速循环 | ✅ 实测（大包 + 1500ms 注入延迟） |
| 大包 598,963 包 | ✅ **实测**（重新导入 IR22 素材后跑的全部验证） |
| 渐进渲染保留 | ✅ 实测（8 卡→7 卡基数渐进到 8，L6 卡最后出现） |
| 切走再切回数据刷新 | ✅ 实测（请求 6→12） |
| 无控制台报错 | ✅ 实测（0 异常） |
| **极端时序**（如切页瞬间断网） | ⚠️ **未覆盖** — 是在途请求的异常分支，理论上守卫同样生效，但未专门构造 |
| **AI 侧边栏跨页** | ⚠️ **未改**（设计上常驻，不写 `#mc`）；侧边栏自身的异步回调未加守卫，属另一类问题，不在本票范围 |

---

## 六、脚本清单（本目录）

| 脚本 | 用途 |
|---|---|
| `repro.mjs` / `repro2.mjs` | 原始复现（无延迟注入，依赖后端响应慢） |
| `verify2.mjs` | **主验证**：A/B 对照 + 渐进渲染 + 5 轮循环 + 切回刷新 |
| `regress.mjs` | 回归：计时器、五页功能、跨页跳转 |
| `probe.mjs` | 各页面切走后异常数 |
| `blank-ab.mjs` | 判定第 1 轮空白是否修复引入（A/B） |
| `tl-switchback.mjs` | 判定报文页切回 0 行是否修复引入（A/B） |
| `timer-leak.mjs` / `timer-stack.mjs` / `timer-final.mjs` | 判定计时器「泄漏」是否真实 |
| `verify.mjs` | 早期尝试（CDP Fetch 拦截未生效，**已废弃**，保留作记录） |
