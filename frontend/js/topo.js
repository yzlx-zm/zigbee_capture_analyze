// topo.js — 拓扑页面模块 (ES module)
// reg('topo',...) 回调体 + 全部拓扑渲染/布局/事件逻辑
import { S, A, sb, fmtTs, markDataVersion } from './state.js?v=20261201b';

// ── 模块私有变量 (不可被其他模块 import) ──
let cy = null, topoData = null, hlNode = null;
let tCenter = null, tSliderTO = null;
// U21 (2026-09-21 用户对齐): 布局三档 — 0=放射(默认: 圆心=协调器, 半径=跳数) /
// 1=列式(现有 S3 实现, 保留可回退) / 2=自由(Cytoscape 力导)
const LAY_RADIAL = 0, LAY_COLUMN = 1, LAY_FORCE = 2;
let curLayout = LAY_RADIAL;
// U21 终端聚合: 手工展开的簇 {父aid:true} (徽章点击 / 搜索定位终端时自动置位)
let expandedClusters = {};
// U21 手动聚合开关 (用户 2026-09-21 裁定): 阈值内 (<50) 想只看骨架时手动打开
let forceAgg = false;
let tsStart = 0, tsEnd = 0;
let topoNbt = null;   // 当前邻居表 (事件闭包引用, 实例复用时保持最新)
let focusAid = null;  // S3: silentHidden 已删 (静默节点开关移除)
let slideMode = false;  // S3-重构: 时刻模式 (拖动游标, 30s 证据窗) vs 全貌模式 (最近证据)
let curT = null;   // U13 时刻游标 (当前时刻, 边按此过滤)   // U13-B 聚焦模式   // 静默/邻居边 状态 (模块级, 跨页面保留)
let dataTotal = 0;    // 导入数据总帧数 (空态引导判断用)
// ═══ R5 (2026-12-01 用户反馈"切回为什么还要等白屏") ═══
// 拓扑数据缓存键: 切走再切回时, 条件没变就**直接用已有数据同步重画** (不发请求/不出遮罩)。
// 失效条件 (任一变化即重新请求): 素材换了 (S.dataToken) / PAN 变了。
// 时间窗**不在**失效条件里 — events 端点本来就不按时间窗取数 (拖动游标在前端本地过滤),
// 实测改造前每次切回都传空时间窗重发一次 events, 纯浪费; 窗口只影响滑块/时刻游标, 由
// applyWindowState() 同步。t0/t1 参数保留在键里, 是为了将来真按窗取数时自动失效。
// ⚠️ 不能只看 S.topo 非空 — S.topo 曾被 state.js 的 /api/topology/graph 以**旧结构**写过,
// 且换 PAN 后 S.topo 仍是旧 PAN 的数据; 必须比对完整键。
// ⚠️ 也不用 S.pkts/S.nodes 判: 首次进拓扑页时若没走过 sr(), S.pkts 还是 0;
// 去一趟导入页后变 108324 → 明明没换素材却被判失效 (实测会多发一次 events 请求)。
let topoCacheKey = null;
function curTopoKey(panVal, t0, t1){
  return (S.dataToken||0)+'|'+(panVal||'')+'|'+(t0==null?'':t0)+'|'+(t1==null?'':t1);
}
// S3 (2026-08-28 用户选择): 路径色板优化 — 高区分度 8 色 (红蓝绿橙紫青黄粉,
// 相邻 aid 撞色概率低; 曾暖色集中 #e74c3c/#e67e22/#f39c12/#e91e63 易混)
const PATH_COLORS = ['#e6194B','#4363d8','#3cb44b','#f58231','#911eb4','#42d4f4','#d2a106','#f032e6'];

// U21 放射布局参数 (全部为 px / 阈值, 可由实测校准)
const R_FOLD_MIN   = 50;   // 节点总数 < 50 → 全展开不聚合 (小网络不打扰)
const R_RING_GAP   = 132;  // 相邻跳数环的半径增量 (U24: 120→132)
const R_GAP_SPARSE = 96;   // 双行标签 (地址+型号) 环上最小弦距 (= R_LBL_ONE, 口径一致)
const R_GAP_DENSE  = 56;   // 单行地址 环上最小弦距
const R_GAP_NODE   = 34;   // 标签隐藏 (仅 tooltip) 时的节点最小弦距 (节点本体 22~32px)
const R_LBL_MIN    = 56;   // 弦距低于此值 → 非路由节点标签隐藏 (仅 tooltip)
const R_LBL_ONE    = 96;   // 弦距低于此值 → 只显单行地址 (型号进 tooltip)
// U24 (2026-09-23): 标签**切向占用**按朝向区分 — 左右两侧节点标签沿半径向外伸,
// 切向只占文本高度; 上下方向节点标签横向铺开, 切向占整行宽。旧模型一律按行宽要空间
// → 大环被顶到 R=1155, fit 0.53, 9px 字号上屏 4.8px (用户反馈"距离太大/很稀疏")。
// ⚠️ U28 修正: 侧向节点标签"只占行高"只成立于**跨环**(径向)邻居; **同环相邻**的两个节点
// 标签同半径水平排开 → 切向占的仍是**整行宽** (旧模型按行高要空间 → 同环标签必然互压, 被
// 精确去重逐个藏掉, 实测 17/35 被藏)。因此同环切向需求 = 标签行宽 (所有朝向一致)。
const R_TANG_H2    = 96;   // (保留常量名; 值 = 双行标签行宽, 与 R_LBL_ONE 同口径)
const R_TANG_H1    = 56;   // 单行标签行宽 (= R_LBL_MIN)
// U21-2 (2026-09-21 用户裁定, 附实测对比图): 扇区权重指数 —
//   第 1 环 α=0.5 (平方根平滑): "网关周围一圈"观感均匀 (子树大的中继不再独占 300°);
//   更深层 α=1.0 (按子树规模): 保紧凑 (纯平滑会让深层中继的子设备挤进小扇区 → 环半径胀 35%)
// 实测 (模拟多级 44 节点): hybrid 环 125/530/650/770 vs 纯平滑 125/408/926/1154 vs
//   现状(α=1) 455/575/695/815; 完全均分 (α=0) 环 4 胀到 9358 = 灾难
const R_ALPHA_L1   = 0.5;
const R_ALPHA_DEEP = 1.0;

// ═══ R5-2 (2026-12-01 用户反馈: "只出现一条或少量消息的设备也渲染了, 感觉不集中") ═══
// ① 孤儿弧段: 无链路证据的设备不再铺满整圈, 聚成底部一段紧凑弧
const R_OARC_CENTER = Math.PI/2;            // 弧段中心角 = 正下方 (避开顶部时间条)
const R_OARC_MIN    = Math.PI*14/180;       // 最小弧宽 14° (1~2 个孤儿时也要成一簇, 不铺开)
const R_OARC_MAX    = Math.PI/2;            // 最大弧宽 90° (再多就分层, 不绕回两侧)
// ② 稀疏设备弱化: **布局上挂不到树** 且 **帧数 ≤ 此值** → 缩小淡化 (实心证据不足, 不该抢主视觉)
//    只按帧数不按证据判定会把"短暂出现但确有链路证据"的设备误伤 → 两个条件同时满足才弱化
const R_SPARSE_SEEN = 20;

reg('topo', function(){
  // R6 (2026-12-01): 路由代际 — 异步回调入口先比对, 切走后整个回调丢弃。
  // ⚠️ 必须挡整个回调: cy/topoData/topoCacheKey 是模块级共享, 迟到回调即使不写 DOM
  // 也会把旧数据覆盖进当前页面的实例。
  var myGen = window.__rtGen;
  // 页面重建清理: 旧 cy 实例绑定已移除的容器, 必须销毁; 播放/防抖定时器同步停
  if(cy){cy.destroy();cy=null;}
  focusAid=null;  // U13-B: 页面重建退出聚焦
  clearTimeout(tSliderTO);
  var h='<div class="page">'
    // ── 左侧边栏 ──
    +'<div id="tside">'
    +'<div class="tside-head">'
    +'<button class="btn btn-o btn-s" id="tside-tog" title="折叠侧边栏">◀ 折叠</button>'
    +'<span id="tinfo"></span></div>'
    +'<div class="card card-tight"><h3>📊 拓扑统计</h3><div id="tstat"></div></div>'
    +'<div class="card card-tight"><h3>🔍 节点搜索</h3><input id="tsearch" class="mono t-11" placeholder="地址 / 型号 / 厂商" style="width:100%">'
    +'<div id="tsearch-list" class="scroll-y" style="max-height:180px;margin-top:4px"></div></div>'
    +'<div class="card card-tight"><h3>📡 PAN 列表</h3><div id="pan-list" class="scroll-y"></div></div>'
    +'<div class="card card-tight"><h3>📋 不对称链路</h3><div id="tasym"></div></div>'
    +'</div>'
    // ── 主区域 ──
    +'<div class="col grow oh">'
    // 工具栏
    +'<div class="toolbar">'
    +'<input id="tpan" placeholder="PAN (16B6)" class="mono w-100 t-11">'
    +'<input id="taddr" placeholder="地址" class="mono w-90 t-11">'
    // S3 (2026-08-28 用户反馈): 节点过滤手段 — 🎯 聚焦按钮 (输入地址 → 聚焦链路变化)
    +'<button class="btn btn-o btn-s" id="tfocus" title="输入地址后聚焦该节点链路变化">🎯 聚焦</button>'
    // ⚠️ S3 交互重构 (用户选择): tgo 文案动态化 (定位/筛PAN/全量); 删冗余
    // (清除高亮 — 单击 toggle 已能清; 静默节点开关 — 待定区标签已标注)
    +'<button class="btn btn-p btn-s" id="tgo" title="地址→定位 · PAN→过滤">🔍 全量</button>'
    +'<button class="btn btn-o btn-s" id="trst" title="重置所有过滤">🗑 重置</button>'
    +'<span class="toolbar-sep">|</span>'
    // U21: 布局三档 (放射=默认 / 列式=现有 / 自由=力导) + 聚合开关 —
    // 常显 (U21 主控件, 替换原二态「层次」按钮; 不随 ⋯ 视图 收纳)
    +'<select id="tlaymode" title="布局方式: 放射 (圆心=协调器, 半径=跳数) / 列式 / 自由">'
      +'<option value="0">◉ 放射</option><option value="1">▦ 列式</option><option value="2">🔄 自由</option>'
    +'</select>'
    +'<button class="btn btn-o btn-s" id="tagg" title="终端聚合: 折叠终端设备为 ×N 徽章 (≥50 节点自动)">⊞ 聚合</button>'
    // 视图组 (收纳): ⋯ 展开/收起 适应/图例
    +'<button class="btn btn-o btn-s" id="tviews" title="视图选项">⋯ 视图</button>'
    +'<span id="tview-group" class="tview-group" style="display:none">'
    +'<button class="btn btn-o btn-s" id="tfit" title="适应全图">⤢ 适应</button>'
    +'<button class="btn btn-o btn-s" id="tlegend" title="显示/隐藏图例">📖 图例</button>'
    +'</span>'
    // 图例浮层 (C1: 折叠收纳, 点击切换)
    +'<div class="legend-pop hidden" id="legend-pop">'
      +'<div class="lp-title">节点形状</div>'
      +'<div class="lp-row"><span class="dot coord"></span> 协调器</div>'
      +'<div class="lp-row"><span class="dot router"></span> 路由器</div>'
      +'<div class="lp-row"><span class="dot enddev"></span> 终端设备</div>'
      +'<div class="lp-row"><span class="dot unknown square"></span> 未知设备</div>'
      +'<div class="lp-title mt-1">链路</div>'
      +'<div class="lp-row"><span class="edge-demo traffic"></span> 数据流 (通信)</div>'
      +'<div class="lp-row"><span class="edge-demo route"></span> 路由路径 (当前实线 / 历史虚线)</div>'
      +'<div class="lp-row"><span class="edge-demo parent"></span> 父链路 (poll/入网/下行证据)</div>'
      +'<div class="lp-title mt-1">布局 (U21)</div>'
      +'<div class="lp-row"><span class="lp-ic">◉</span> 放射: 圆心=协调器, 半径=跳数</div>'
      +'<div class="lp-row"><span class="lp-ic">⌀</span> 最外弧段 = 无链路证据 (未关联, 聚在底部)</div>'
      +'<div class="lp-row"><span class="lp-ic">·</span> 小灰点 = 帧数极少且无链路证据 (证据不足, 弱化)</div>'
      +'<div class="lp-row"><span class="lp-ic">⊞</span> 终端聚合 ×N (点击徽章展开/收起; 顶栏 ⊞ 聚合 手动开关)</div>'
      +'<div class="lp-row"><span class="lp-ic">🏷</span> 标签: 一屏放不下时**按环从内到外**保留, 其余 hover 查看 (不重叠优先)</div>'
      +'<div class="lp-title mt-1">状态</div>'
      +'<div class="lp-row"><span class="lp-ic">🔄</span> 重连中 (淡橙)</div>'
      +'<div class="lp-row"><span class="lp-ic">💤</span> 休眠 (灰半透明)</div>'
      +'<div class="lp-row"><span class="lp-ic">⏻</span> 离线 (灰填充+暗红框)</div>'
      +'<div class="lp-row"><span class="lp-q">⏳</span> 链路遗失 (静默连接, 边保持实线)</div>'
      +'<div class="lp-row"><span class="edge-demo ghost"></span> 历史链路叠加 (聚焦对比)</div>'
      +'<div class="lp-row"><span class="dot silent"></span> 静默节点 (可隐藏)</div>'
      +'<div class="lp-row"><span class="dot hl"></span> 高亮节点</div>'
    +'</div>'
    +'</div>'
    // ── 时间控制条: 单滑块(窗口中心) + 窗口大小 ──
    +'<div class="timebar">'
    +'<span class="t-label">⏱ 时刻:</span>'
    +'<input type="range" id="tsl" min="0" max="1000" value="500" oninput="onTimeSlide()" onchange="onTimeSlideEnd()">'
    +'<span id="ttime-label">--:--:--</span>'
    +'<span class="t-10 text-muted" style="margin-left:8px">拖动游标观察该时刻的链路</span>'
    +'<div class="time-scale">'
      +'<span class="ts-label" id="ts-t0"></span>'
      // ⚠️ S3 交互重构 (用户选择): 刻度条当前时刻指针 (拖动滑块时移动)
      +'<div class="ts-track"><div id="ts-cursor" class="ts-cursor"></div></div>'
      +'<span class="ts-label" id="ts-t1"></span>'
    +'</div>'
    +'</div>'
    // Cytoscape 图
    +'<div id="cy-graph">'
    +'<div id="off-frame"></div>'
    +'<div id="focus-bar" style="display:none"></div>'
    +'<div id="off-label">◌ 未关联 (无链路证据)</div>'
    +'</div>'
    // 底部面板 (路由路径链 + 层级树)
    +'<div id="bottom-panels">'
    +'<div class="bp-head">'
    +'<button class="btn bp-tab on" onclick="togBpTab(\'routes\',this)">🛤️ 路由路径链</button>'
    +'<button class="btn bp-tab" onclick="togBpTab(\'history\',this)">🕐 链路历史</button>'
    +'<button class="btn bp-tab" onclick="togBpTab(\'neighbors\',this)">📡 邻居关系</button>'
    // U25 (2026-09-24 用户反馈"节点太小"): 收起/展开 + 拖拽缩放 → 扩大绘图区
    +'<button class="btn bp-tab" id="bp-tog" title="收起底部面板 (扩大绘图区)">▾ 收起</button>'
    +'</div>'
    +'<div id="bp-resize" title="拖动调整面板高度"></div>'
    +'<div id="bp-routes" class="bp-body"></div>'
    +'<div id="bp-history" class="bp-body hidden"></div>'
    +'<div id="bp-neighbors" class="bp-body hidden"></div>'
    +'</div>'
    +'</div>'
    // R5 (2026-12-01): 加载遮罩是 .page 的**直接子元素** (与左侧栏、右侧 col 平级) —
    // 放进 .col 里不行: .col 带 .oh (overflow:hidden), 既盖不到左侧栏, 也会被裁切
    +'<div id="cy-load" class="cy-load hidden"><div class="cy-load-box">'
      +'<div class="cy-load-spin">⏳</div>'
      +'<div class="cy-load-title">正在加载拓扑…<span id="cy-load-sec"></span></div>'
      +'<div class="cy-load-bar"><i></i></div>'
      +'<div class="cy-load-hint">首次加载需要几秒 (大包十几秒); 之后切回来会秒开</div>'
    +'</div></div>'
    +'</div>';
  document.getElementById('mc').innerHTML=h;

  // ═══ 状态变量 ═══

  // ═══ 数据加载 ═══
  // U23: 冷算加载遮罩 (大包 events 冷算 ~十几秒, 原先白屏像卡死)
  // ⚠️ R5 (2026-12-01): 遮罩加到 .page 上 (盖住左侧栏/工具栏/画布), 不再只盖画布 —
  // 首次进入时侧栏统计/PAN 列表同样为空, 只盖画布的话左右两部分观感不一致。
  // 样式 .cy-load-block 让遮罩盖整个页面容器 (见 app.css)。
  var topoLoadTimer=null;
  function showTopoLoading(){
    var el=document.getElementById('cy-load'); if(!el)return;
    el.classList.remove('hidden');
    var pg=el.closest?el.closest('.page'):null;
    if(pg)pg.classList.add('cy-load-block');
    var t0=Date.now(), sec=document.getElementById('cy-load-sec');
    if(topoLoadTimer)clearInterval(topoLoadTimer);
    topoLoadTimer=setInterval(function(){
      if(sec)sec.textContent=' '+Math.round((Date.now()-t0)/1000)+'s';
    },200);
  }
  function hideTopoLoading(){
    var el=document.getElementById('cy-load'); if(el)el.classList.add('hidden');
    var pg=el&&el.closest?el.closest('.page'):null;
    if(pg)pg.classList.remove('cy-load-block');
    if(topoLoadTimer){clearInterval(topoLoadTimer);topoLoadTimer=null;}
  }

  function loadData(panVal, callback, t0, t1){
    showTopoLoading();
    var params=[];
    if(panVal) params.push('pan='+panVal);
    if(t0!=null) params.push('time_start='+t0);
    if(t1!=null) params.push('time_end='+t1);
    var url='/api/topology/events'+(params.length?'?'+params.join('&'):'');
    A.get(url).then(function(d){
      if(!window.__rtAlive(myGen)){
        // R6: 已切走 → 丢弃; 但遮罩计时器是本页创建的, 必须顺手清掉 —
        // 否则每次切页都漏一个 setInterval (重复进入拓扑页会累积)
        if(topoLoadTimer){clearInterval(topoLoadTimer);topoLoadTimer=null;}
        return;
      }
      expandedClusters={};   // U21: 数据重载 (换素材/换 PAN/重置) → 聚合展开状态归零
      topoData=d; S.topo=d;
      topoCacheKey=curTopoKey(panVal, t0, t1);   // R5: 记下这份数据对应的过滤条件
      try{ if(callback) callback(d); }catch(e){ console.error('renderGraph error:',e); }
      try{ renderSidebar(d); }catch(e){ console.error('renderSidebar error:',e); }
      hideTopoLoading();
    }).catch(function(e){
      console.error('loadData error:',e);
      if(!window.__rtAlive(myGen)){
        if(topoLoadTimer){clearInterval(topoLoadTimer);topoLoadTimer=null;}   // R6: 同 then 分支, 防计时器泄漏
        return;
      }
      document.getElementById('tinfo').textContent='数据加载失败';
      hideTopoLoading();
    });
  }

  // ═══ U13-B: 聚焦模式 (选节点看链路变化, 其他隐藏) ═══
  function reloadTopo(){
    // U13 时刻游标: 数据已全量加载, 聚焦切换本地重渲染
    if(S.topo) renderGraph(S.topo);
  }
  function enterFocus(aid){
    focusAid=aid;
    var bar=document.getElementById('focus-bar');
    // ⚠️ S3 (2026-08-28, 用户反馈布局): 聚焦横幅结构化 4 行 —
    // 标题行(地址+按钮) / 提示行 / 链路历史时间轴 / 当前段信息
    bar.innerHTML='<div class="fhist-title">'
      +'<b class="fhist-aid">🔍 聚焦 0x'+aid.toString(16).toUpperCase().padStart(4,'0')+'</b>'
      +'<span class="fhist-hint">拖动时间滑块观察链路变化</span>'
      +'<span class="fhist-btns">'
      +'<button class="btn btn-o btn-s" id="focus-tl" style="color:#fff">🔍 报文</button>'
      +'<button class="btn btn-s" id="focus-exit">✕ 退出</button>'
      +'</span></div>'
      // S3-C (2026-08-28, 用户选择 A+B): 链路历史时间轴 (分段色块 + 游标指针)
      +'<div id="focus-hist" class="fhist"></div>';
    bar.style.display='flex';
    document.getElementById('focus-tl').addEventListener('click',function(){
      S.topoAddr='0x'+aid.toString(16).toUpperCase().padStart(4,'0');S.topoT0=null;S.topoT1=null;location.hash='tl';
    });
    document.getElementById('focus-exit').addEventListener('click',exitFocus);
    renderFocusHist();
    reloadTopo();
  }

  // ═══ S3-C: 聚焦链路历史时间轴 (方案 B) — 该节点链路分段色块 + 游标指针 ═══
  // S3 (2026-08-28, 用户反馈): 切换点橙色标记 — 相邻段链路签名变化处
  function segSig(s){
    if(s.kind==='parent')return 'p:'+s.parent;
    if(s.kind==='route')return 'r:'+String(s.dst)+':'+(s.relays||[]).join(',');
    return s.kind;
  }
  function segChangeDesc(prev,cur){
    var hx=function(a){return '0x'+a.toString(16).toUpperCase().padStart(4,'0');};
    if(prev.kind==='parent'&&cur.kind==='parent')
      return '父链路切换 '+hx(prev.parent)+' → '+hx(cur.parent)+' @ '+fmtTsH(cur.t0);
    if(prev.kind==='route'&&cur.kind==='route')
      return '路径切换 @ '+fmtTsH(cur.t0);
    return '链路变更 ('+(prev.kind==='parent'?'父':'路径')+'→'+(cur.kind==='parent'?'父':'路径')+') @ '+fmtTsH(cur.t0);
  }
  function renderFocusHist(){
    var el=document.getElementById('focus-hist');
    if(!el)return;
    var segs=(S.topo&&S.topo.link_snapshots)?S.topo.link_snapshots[''+focusAid]:null;
    if(!segs||!segs.length){el.innerHTML='<div class="fhist-empty">该节点无链路证据帧</div>';return;}
    // ⚠️ S3 修复 (2026-08-28, 用户反馈指针先到底): 时间轴统一**抓包坐标系**
    // (tsStart~tsEnd) — 色块按节点证据实际位置 absolute 定位; 指针 = curT 全局
    // 位置 → 滑块↔指针严格同步 (曾按证据范围映射, 证据早结束的节点指针先到 100%)
    var spanAll=Math.max((tsEnd-tsStart),1);
    var h='<div class="fhist-bar">';
    for(var i=0;i<segs.length;i++){
      var s=segs[i];
      var color=s.kind==='parent'?'#0ea5e9':'#e74c3c';
      var left=Math.max(0,((s.t0-tsStart)/spanAll*100));
      var w=Math.max(4,Math.min(100-left,((s.t1-s.t0)/spanAll*100)));
      h+='<div class="fhist-seg" data-i="'+i+'" title="'+fmtTsH(s.t0)+'~'+fmtTsH(s.t1)+' '+s.path_str
        +'" style="left:'+left+'%;width:'+w+'%;background:'+color+'"></div>';
    }
    // 切换点: 相邻段链路签名变化 → 橙色竖线 (悬停看切换内容)
    for(var i=1;i<segs.length;i++){
      if(segSig(segs[i-1])!==segSig(segs[i])){
        var left=Math.min(99,Math.max(1,((segs[i].t0-tsStart)/spanAll*100)));
        h+='<div class="fhist-switch" style="left:'+left+'%"'
          +' title="'+segChangeDesc(segs[i-1],segs[i])+'"></div>';
      }
    }
    h+='<div id="fhist-cur" class="fhist-cur"></div></div>'
      +'<div class="fhist-legend"><span style="color:#0ea5e9">▮</span> 父链路 · '
      +'<span style="color:#e74c3c">▮</span> 路由路径 · '
      +'<span style="color:#f59e0b">▮</span> 链路切换点</div>'
      +'<div id="fhist-info" class="fhist-info"></div>';
    el.innerHTML=h;
    updateFocusHist();
  }
  function updateFocusHist(){
    var el=document.getElementById('focus-hist');
    if(!el||focusAid==null)return;
    var segs=(S.topo&&S.topo.link_snapshots)?S.topo.link_snapshots[''+focusAid]:null;
    if(!segs||!segs.length)return;
    // S3 修复: 指针 = curT 抓包全局位置 (与主滑块同步)
    var spanAll=Math.max((tsEnd-tsStart),1);
    var cur=document.getElementById('fhist-cur');
    if(cur)cur.style.left=Math.min(100,Math.max(0,(curT-tsStart)/spanAll*100))+'%';
    var info=document.getElementById('fhist-info');
    if(info){
      var best=null;
      for(var i=0;i<segs.length;i++){
        var s=segs[i];
        if(s.t0>curT)break;
        if(slideMode&&curT-s.t1>60)continue;  // 与 snapAt 同语义 (30s 窗+顺延)
        best=s;
      }
      if(best){
        // S3 修复: link_snapshots 段无 path_str 字段 (那是 link-history 端点拼的),
        // 这里从段数据拼路径文本
        var evL={poll:'poll轮询',assoc:'入网关联',rr:'路由下一跳',down:'下行源路由'}[best.evidence]||'';
        var ps;
        if(best.kind==='parent'){
          ps='父: 0x'+best.parent.toString(16).toUpperCase().padStart(4,'0');
        }else{
          var chain=[focusAid].concat(best.relays||[]).concat([best.dst]);
          ps=chain.map(function(a){return '0x'+a.toString(16).toUpperCase().padStart(4,'0');}).join(' → ');
        }
        info.innerHTML='<span class="mono">'+ps+'</span>'
          +' <span class="t-10 text-dim">'+fmtTsH(best.t0)+'~'+fmtTsH(best.t1)
          +(evL?' · '+evL:'')+'</span>'
          +(slideMode&&curT-best.t1>60?' <span style="color:#d97706">⏳ 历史残影</span>':'');
      }else{
        info.innerHTML='<span class="t-10 text-dim">当前时刻无链路证据</span>';
      }
    }
  }
  function exitFocus(){
    focusAid=null;
    var bar=document.getElementById('focus-bar');
    if(bar)bar.style.display='none';
    // ⚠️ 2026-08-25 用户反馈: 退出后"还在过滤界面" — 曾保留当前时间窗
    // (S.topoT0/T1 不清) → 图仍是窗内视图; 退出 = 恢复全量视图
    var slEl=document.getElementById('tsl'); if(slEl)slEl.value=500;
    curT=sliderToTs(500);
    slideMode=false;  // S3-重构: 退出聚焦恢复全貌模式
    updateTimeLabel();
    reloadTopo();
  }

  // ═══ 侧边栏渲染 ═══
  function renderSidebar(d){
    if(!d) return;
    var ns=d.nodes||[], es=d.edges||[], rps=d.route_paths||[];
    var probes=d.route_probes||[], failures=d.route_failures||[];
    document.getElementById('tinfo').textContent=ns.length+' 节点 | 主PAN:0x'+(d.main_pan!=null?d.main_pan.toString(16).toUpperCase():'?');
    var nbt=d.neighbor_tables||{};
    var nbDevCount=Object.keys(nbt).length;
    var nbTotal=0; for(var k in nbt){nbTotal+=Object.keys(nbt[k]).length;}
    // 活跃节点统计
    var activeSet={};
    for(var i=0;i<es.length;i++){activeSet[es[i].src]=true; activeSet[es[i].dst]=true;}
    for(var i=0;i<rps.length;i++){
      var rp=rps[i]; activeSet[rp.src]=true; activeSet[rp.dst]=true;
      for(var j=0;j<(rp.relays||[]).length;j++) activeSet[rp.relays[j]]=true;
    }
    var activeCount=Object.keys(activeSet).length;
    document.getElementById('tstat').innerHTML='<div class="stats">'
      +'<span>图节点: <b class="text-success">'+activeCount+'</b>活跃</span><span class="text-dim">'+(ns.length-activeCount)+'静默</span>'
      +'<span>图边: <b>'+es.length+'</b>数据流</span>'
      +'<span class="text-route">'+rps.length+'路径↑</span>'
      +(probes.length>0?'<span class="text-info">'+probes.length+'探测↓</span>':'')
      +(failures.length>0?'<span class="text-danger-strong">'+failures.length+'失败✕</span>':'')
      +'<span>📡 LS邻居:<b>'+nbTotal+'</b></span><span>LS设备:'+nbDevCount+'</span>'
      +'</div>';
    // PAN list
    var pl=d.pan_list||[];
    var ph='<table class="tbl"><tr><th>PAN</th><th>包数</th></tr>';
    for(var i=0;i<pl.length;i++){ph+='<tr class="pan-row" data-pan="'+pl[i].pan+'"><td>'+pl[i].label+'</td><td>'+pl[i].count+'</td><td><button class="btn btn-o btn-s pan-tl-btn" data-pan="'+pl[i].pan+'">→TL</button></td></tr>';}
    document.getElementById('pan-list').innerHTML=ph+'</table>';
    document.querySelectorAll('.pan-row').forEach(function(r){r.addEventListener('click',function(e){if(e.target.classList.contains('pan-tl-btn'))return;var pv=parseInt(this.dataset.pan);var ps=pv.toString(16).toUpperCase();document.getElementById('tpan').value=ps;S.topoPan=ps;loadData(ps,function(d){try{renderGraph(d);}catch(e){} try{renderRoutePaths(d);}catch(e){} })})});
    document.querySelectorAll('.pan-tl-btn').forEach(function(b){b.addEventListener('click',function(e){e.stopPropagation();S.topoPan=parseInt(this.dataset.pan).toString(16).toUpperCase();S.topoT0=null;S.topoT1=null;location.hash='tl'})});
    // Asymmetric links — 只显示WEAK和ASYMM级别, 点击可高亮图中节点
    var al=d.asymmetric_links||[];
    var alFiltered=[]; for(var i=0;i<al.length;i++){if(al[i].level!=='OK') alFiltered.push(al[i]);}
    var ah='';
    var alTitle='📋 不对称链路 ('+alFiltered.length+'条, 不含OK)';
    document.querySelector('#tasym').parentElement.querySelector('h3').textContent=alTitle;
    if(alFiltered.length===0){ah='<p class="t-10 text-success">✅ 未发现不对称链路</p>';}
    else{
      ah='<table class="tbl"><tr><th>A</th><th>B</th><th>A→B</th><th>B→A</th><th>差</th></tr>';
      var maxShow=Math.min(alFiltered.length,15);
      for(var i=0;i<maxShow;i++){
        var a=alFiltered[i];var lc=a.level==='WEAK'?'#d97706':'#dc2626';
        ah+='<tr class="asym-row" data-a="'+a.a+'" data-b="'+a.b+'">'
          +'<td>0x'+a.a.toString(16).toUpperCase().padStart(4,'0')+'</td><td>0x'+a.b.toString(16).toUpperCase().padStart(4,'0')+'</td>'
          +'<td>'+a.a_to_b_cost+'</td><td>'+a.b_to_a_cost+'</td><td class="text-strong" style="color:'+lc+'">'+a.diff+'</td></tr>';
      }
      if(alFiltered.length>maxShow) ah+='<tr><td colspan="5" class="text-dim text-center">...还有'+(alFiltered.length-maxShow)+'条</td></tr>';
      ah+='</table>';
    }
    document.getElementById('tasym').innerHTML=ah;
    // 点击不对称链路行 → 图中高亮双节点
    document.querySelectorAll('.asym-row').forEach(function(r){
      r.addEventListener('click',function(){
        var a=parseInt(this.dataset.a); var b=parseInt(this.dataset.b);
        if(!cy) return;
        clearHighlight();
        var na=cy.getElementById(''+a); var nb=cy.getElementById(''+b);
        if(na){na.addClass('highlight'); na.connectedEdges().forEach(function(e){e.addClass('highlight');});}
        if(nb){nb.addClass('highlight'); nb.connectedEdges().forEach(function(e){e.addClass('highlight');});}
        hlNode=null; // 不使用单节点高亮
      });
    });
  }

  // ═══ 空态引导 (A1): 按原因区分三层, 带操作按钮 ═══
  function showEmptyGuide(){
    var g=document.getElementById('cy-graph'); if(!g) return;
    // R5: 空态要能看见 — 遮罩若还挂着 (无数据时 renderGraph 提前返回, loadData 的 hide 仍会跑)
    // 这里保险再收一次, 避免空态提示被遮罩盖住
    hideTopoLoading();
    // 保留 off-frame/off-label (后续 renderGraph 依赖)
    var off=document.getElementById('off-frame'), ol=document.getElementById('off-label');
    g.innerHTML='';
    if(off) g.appendChild(off);
    if(ol) g.appendChild(ol);
    var reason='', btn='';
    if(!dataTotal){
      reason='还没有导入抓包数据 — 拓扑图需要先导入 .cubx/.pcap 素材';
      btn='<button class="btn btn-p btn-s" onclick="location.hash=\'import\'">去导入 →</button>';
    }else if(S.topoPan||S.topoT0!=null||S.topoT1!=null){
      reason='当前被过滤条件筛空 — PAN: '+(S.topoPan||'全部')+' | 时间窗口: '+(S.topoT0!=null?'过滤中':'全部');
      btn='<button class="btn btn-o btn-s" onclick="document.getElementById(\'trst\').click()">重置过滤</button>';
    }else{
      reason='素材存在 ('+dataTotal+' 帧), 但未推导出拓扑节点 — 拓扑依赖 Route Record / Link Status 等路由事件帧';
    }
    var div=document.createElement('div');div.className='empty-guide';
    div.innerHTML='<div class="empty-guide-icon">📭</div><div>'+reason+'</div><div class="mt-2">'+btn+'</div>';
    g.appendChild(div);
  }

  // ═══ Cytoscape 力导向图 (路径着色 + 流量背景) ═══

  // ═══════════════ U21: 放射布局 + 终端聚合 ═══════════════
  // 用户对齐 (2026-09-21): ①放射 + 跳数分环 ②终端聚合 (小网络 <50 全展开)
  // ③三档布局 (放射默认/列式现有/自由) ④标签外侧 + 密度自适应
  //
  // ⚠️ 位置稳定性铁律: 拖动时刻游标 / 时间过滤**只改样式不重算位置** —
  // 因此层级只取自后端 link_evidence_parent 的父字段 (全量加载, 与 curT 无关),
  // 不用 cy.edges() 现画边做 BFS (那条边集随时刻变化 → 节点会跳)
  function halfSize(dt){ return dt==='coordinator'?30:(dt==='router'?16:11); }

  // 树: 父表 → 断环 → 深度 → 折叠决策 (渲染集/折叠集/孤儿集)
  function buildRadialTree(d){
    var ns=(d&&d.nodes)||[], i, a;
    var byAid={};
    for(i=0;i<ns.length;i++)byAid[ns[i].aid]=ns[i];
    // 聚合条件: 放射布局 + 非聚焦 + (节点数 ≥ 阈值 或 手动开关)
    var foldEnabled=(curLayout===LAY_RADIAL)&&(focusAid==null)&&(ns.length>=R_FOLD_MIN||forceAgg);
    // U24 (2026-09-23 用户反馈): 父表取**时刻 T 的链路结构** (link_snapshots 中 t0<=curT
    // 的最近一段; T 早于该节点全部证据时取最早一段 = 位置稳定不跳)。
    // 曾用 n.parent (整段最后证据, 与时刻无关) → 用户反馈"关系变了圆环位置却不变"。
    // 与边的时刻语义同源 (snapState 同样取 t0<=curT 的最近一段), 因此"位置=边"始终自洽。
    var snaps=(d&&d.link_snapshots)||{};
    var nowT=(curT!=null)?curT:Infinity;
    // 父表 = **时刻 T 的链路结构** (角度/环半径随时刻重排) — U24 定稿: 只有"每个时刻的图都正确
    // 可读"才成立; 曾试"稳定版"(静态角度 + 只按时刻跳数移环): 结构差异大的时刻角度会聚类
    // (实测 12 个节点挤到 1.5° 间距 → 外环半径被迫 1261px, fit 0.4 字号 4px), 反而更糟。
    // U24-稳定版 (2026-09-23 用户裁定): 时刻父表**只用于判定"时刻跳数"** —
    // 跳数变了 → 该节点沿半径移到对应环 (整图不重排, 角度/环半径基准不动)
    var mpar={};
    for(i=0;i<ns.length;i++){
      a=ns[i].aid;
      var p=ns[i].parent;   // 兜底: 该节点无快照数据 → 用整段父证据
      var segs=snaps[''+a];
      if(segs&&segs.length){
        // 优先取 t0<=T 的**最近 parent 段** (poll/assoc 是父的权威证据, 与后端 _EVIDENCE_PRIO 一致);
        // 无 parent 段才退到 route 段首跳。⚠️ 曾"取最近段不看类型" → parent/route 段交替时
        // 父值来回翻 → 每拖一格整图重排 (假变化), 实测 11 次拖动 31 次"父变化"。
        var bestP=null, bestR=null, firstSeg=segs[0];
        for(var si=0;si<segs.length;si++){
          if(segs[si].t0>nowT)break;
          if(segs[si].kind==='parent')bestP=segs[si];
          else if(segs[si].kind==='route')bestR=segs[si];
        }
        var use=bestP||bestR||firstSeg;   // T 早于首段证据 → 用首段 (避免开头全成孤儿)
        if(use){
          if(use.kind==='parent')p=use.parent;
          else if(use.kind==='route')p=(use.relays&&use.relays.length)?use.relays[0]:use.dst;
        }
      }
      mpar[a]=(p!=null&&p!==a&&byAid[p])?p:null;
    }
    var par=mpar;   // U24: 树 = 时刻结构 (角度/半径/折叠全按 T 计算)
    // 断环: 证据冲突 (A→B→A) 时环上节点视为无父 — 诚实: 不假装层级 (数量级极小)
    for(i=0;i<ns.length;i++){
      var x=ns[i].aid, seen={}, bad=false;
      while(x!=null){ if(seen[x]){bad=true;break;} seen[x]=true; var pn=par[x]; x=(pn==null?null:pn); }
      if(bad)par[ns[i].aid]=null;
    }
    var kids={};
    for(i=0;i<ns.length;i++){a=ns[i].aid;var pp=par[a];if(pp!=null)(kids[pp]=kids[pp]||[]).push(a);}
    for(var kk in kids)kids[kk].sort(function(x2,y2){return x2-y2;});  // 确定性
    // 根: 优先协调器 (0x0000), 否则无父节点中 aid 最小者
    var roots=[]; for(i=0;i<ns.length;i++){if(par[ns[i].aid]==null)roots.push(ns[i].aid);}
    roots.sort(function(x2,y2){return x2-y2;});
    var root=(byAid[0]!=null)?0:(roots.length?roots[0]:null);
    var dep={}, q=[];
    if(root!=null){dep[root]=0;q=[root];}
    for(var qi=0;qi<q.length;qi++){var ks=kids[q[qi]]||[];for(i=0;i<ks.length;i++){if(dep[ks[i]]==null){dep[ks[i]]=dep[q[qi]]+1;q.push(ks[i]);}}}
    // 折叠决策 (BFS 顺序 = 父先于子)
    //   候选 = 有渲染父的 end_device 且父下候选 ≥2 台 (单台聚合成徽章无意义 → 直接显示)
    //   候选但已展开 (expandedClusters) → 照常渲染, 徽章保留作"收起"入口
    var rendered={}, foldSet={}, clusterBy={}, orphan=[];
    if(root!=null)rendered[root]=true;
    for(i=0;i<ns.length;i++){a=ns[i].aid;if(dep[a]==null)orphan.push(a);}
    for(var oi=0;oi<q.length;oi++){
      a=q[oi];
      if(a===root)continue;
      rendered[a]=true;
      var n=byAid[a], p=par[a];
      if(foldEnabled&&p!=null&&rendered[p]&&n.device_type==='end_device')(clusterBy[p]=clusterBy[p]||[]).push(a);
    }
    var foldedBy={};
    for(var cp in clusterBy){
      if(clusterBy[cp].length<2||expandedClusters[cp])continue;
      foldedBy[cp]=[];
      for(i=0;i<clusterBy[cp].length;i++){ delete rendered[clusterBy[cp][i]]; foldSet[clusterBy[cp][i]]=+cp; foldedBy[cp].push(clusterBy[cp][i]); }
    }
    // 渲染可达性: 父不在渲染集 (自身被折叠) 的节点不能挂在树上 (徽章无锚点) → 归孤儿环
    for(var oi3=0;oi3<q.length;oi3++){
      a=q[oi3];
      if(a===root||!rendered[a])continue;
      if(par[a]==null||!rendered[par[a]]){ rendered[a]=false; orphan.push(a); }
    }
    // 子树权重 = 渲染子树节点数 (折叠的终端不占角度: 徽章贴父节点, 不需要扇区)
    var w={};
    for(i=q.length-1;i>=0;i--){ a=q[i]; if(!rendered[a])continue; var sum=1, ks2=kids[a]||[];
      for(var j2=0;j2<ks2.length;j2++){if(rendered[ks2[j2]])sum+=w[ks2[j2]]||0;} w[a]=sum; }
    return {ns:ns,byAid:byAid,par:par,mpar:mpar,kids:kids,dep:dep,root:root,rendered:rendered,
            foldSet:foldSet,clusterBy:clusterBy,foldedBy:foldedBy,orphan:orphan,w:w,foldEnabled:foldEnabled,
            dense:ns.length>40};
  }

  // 角度 (子树扇区递归) + 半径 (环上最小弦距) + 坐标
  function computeRadialPositions(tree, gap, ringGap){
    var rendered=tree.rendered, ang={}, i;
    // 扇区权重: 第 1 环平滑 (均匀观感) / 深层按子树规模 (紧凑) — 见 R_ALPHA_L1 注释
    var sectW=function(a){var w2=tree.w[a]||1;return Math.pow(w2,(tree.dep[a]||1)<=1?R_ALPHA_L1:R_ALPHA_DEEP);};
    // ⚠️ 内部循环必须用**局部**变量: 曾与外层共用 i → 递归返回后外层索引被重置 → 死循环 (页面卡死实锤)
    var alloc=function(a,a0,a1){
      ang[a]=(a0+a1)/2;
      var ks=[], tot=0, j;
      var k=tree.kids[a]||[];
      for(j=0;j<k.length;j++){if(rendered[k[j]]){ks.push(k[j]);tot+=sectW(k[j]);}}
      if(!tot)return;
      var cur=a0;
      for(j=0;j<ks.length;j++){var span=(a1-a0)*(sectW(ks[j])/tot);alloc(ks[j],cur,cur+span);cur+=span;}
    };
    var start=-Math.PI/2;   // 第 1 跳从正上方开始, 顺时针 (与参考图同方向)
    if(tree.root!=null)alloc(tree.root,start,start+2*Math.PI);
    // 每环节点角度排序 → 相邻角距 → 所需半径 (gap/Δθ, 取最大)
    var byRing={}, aid;
    for(aid in rendered){ if(aid==tree.root)continue; (byRing[tree.dep[aid]]=byRing[tree.dep[aid]]||[]).push(+aid); }
    for(var kk2 in byRing) byRing[kk2].sort(function(x,y){return ang[x]-ang[y];});
    // U24 密度自适应迭代 (2026-09-23 用户反馈"距离太大/字体被缩小"):
    // 每个节点按**标签模式**要求弦距 (双行 96 / 单行 56 / 标签隐藏 34), 每轮用实际弦距
    // 重判模式并**只收紧** (req 单调下降 → 收敛), 半径 = max(前环+ringGap, max_pair(gap/Δθ))。
    // 旧实现: 半径一律按"双行 88"预留, 而标签 pass 又会把弦距<96 的降级成单行 →
    // 布局白撑: 实测 15 节点环被顶到 R=1155, fit 缩到 0.53 → 9px 字号上屏只剩 4.8px。
    // 标签模式: 2=双行(地址+型号) 1=单行地址 0=隐藏; 切向需求按朝向 (见 R_TANG_*)
    var isRtr=function(a){var dt=tree.byAid[a]?(tree.byAid[a].device_type||'unknown'):'unknown';
      return dt==='router'||dt==='coordinator';};
    var sideNode=function(a){return Math.abs(Math.cos(ang[a]))>0.7;};
    var modeTang=function(a,mode){                       // 该节点在 mode 下的切向占用
      if(sideNode(a)) return mode>=2?R_TANG_H2:(mode===1?R_TANG_H1:R_GAP_NODE);
      return mode>=2?R_LBL_ONE:(mode===1?R_LBL_MIN:R_GAP_NODE);
    };
    // U28 (2026-09-24 用户: "可以的话所有节点都显示地址"): 一律优先给**单行地址** —
    // 只有弦距实在放不下 (<R_LBL_MIN / 侧向 <R_TANG_H1) 才隐藏, 由精确去重兜底;
    // 路由/协调器不再特殊对待 (此前终端在大网络里默认无标签)
    // ⚠️ U28 关键修正: **布局阶段永不"因空间不足而隐藏标签"** (返回 0) — 曾允许 → 迭代把挤的
    // 节点降级 → 需求变小 → 半径反而缩小 → 更多降级 = 一路降到底 (实测 minChord 卡在节点保底
    // 34px, 10/22 标签被藏)。现在布局一律**按单行地址预留空间** (不够就把环撑大), 真正的碰撞
    // 只由 dedupeLabels() 用真实包围盒裁决 → 单一真相源 + 标签优先级最高。
    var modeFor=function(a,avail){
      if(tree.dense) return 1;
      if(sideNode(a)) return avail>=R_TANG_H2?2:1;
      return avail>=R_LBL_ONE?2:1;
    };
    var req={}, mode={};
    // U28 (用户: "所有节点都显示地址"): **初始按单行地址要空间** (侧向只需行高 R_TANG_H1),
    // 迭代中有富余才升级双行 (地址+型号)。此前初始给"双行/32 稀疏" → 挤的节点被判"放不下"降级
    // 后需求变小 → 半径不再增长 → 收敛到"干脆藏掉" (实测只有 18/35 显示地址)。
    for(aid in rendered){
      var sd=Math.abs(Math.cos(ang[aid]||0))>0.7;
      req[aid]= sd?R_TANG_H1:R_LBL_MIN;
      mode[aid]=1;
    }
    var r={}, ringGapUsed={};
    var allocRadii=function(){
      r={}; if(tree.root!=null)r[tree.dep[tree.root]]=0;
      for(var dd2 in byRing){
        var ids=byRing[dd2], need=0;
        if(ids.length>=2){
          for(var ii=0;ii<ids.length;ii++){
            var nx2=(ii+1)%ids.length;
            var dth2=(nx2===0)?(ang[ids[0]]+2*Math.PI-ang[ids[ii]]):(ang[ids[nx2]]-ang[ids[ii]]);
            if(dth2<1e-9)dth2=1e-9;
            var pairGap=Math.max(req[ids[ii]]||R_GAP_DENSE, req[ids[nx2]]||R_GAP_DENSE);
            if(pairGap/dth2>need)need=pairGap/dth2;
          }
        }
        var prevR=(r[+dd2-1]!=null)?r[+dd2-1]:0;
        r[dd2]=Math.max(prevR+ringGap,need);
        ringGapUsed[+dd2]=need;
      }
    };
    for(var it=0;it<4;it++){
      allocRadii();
      var changed=false;
      for(var dd3 in byRing){
        var ids3=byRing[dd3], R3=r[dd3];
        for(var j3=0;j3<ids3.length;j3++){
          var a3=ids3[j3];
          var avail;
          if(ids3.length<2) avail=1e9;
          else{
            var nxt=ids3[(j3+1)%ids3.length];
            var g1=(j3+1<ids3.length)?(ang[nxt]-ang[a3]):(ang[ids3[0]]+2*Math.PI-ang[a3]);
            var prv=ids3[(j3-1+ids3.length)%ids3.length];
            var g0=(j3-1>=0)?(ang[a3]-ang[prv]):(ang[a3]+2*Math.PI-ang[ids3[ids3.length-1]]);
            avail=Math.min(g0,g1)*R3;
          }
          var nm=modeFor(a3,avail), nreq=modeTang(a3,nm);
          // ⚠️ 必须按 mode 重算 req 并比较 (曾只在 mode 变化时更新 → 侧向节点需求卡在整行宽 96)
          if(nm!==mode[a3]||nreq!==req[a3]){ mode[a3]=nm; req[a3]=nreq; changed=true; }
        }
      }
      if(!changed)break;
    }
    allocRadii();   // 用收敛后的 req 定稿半径
    // ═══ U26 (2026-09-24 用户反馈"还是太小") : 可读性半径上限 ═══
    // 目标: 默认 fit 缩放 ≥ MIN_FIT (屏上字号才看得清)。半径上限 = 容器尺寸允许值;
    // **下限 = 全部标签隐藏时所需的半径** (保证节点本体不重叠 — 牺牲标签, 不牺牲节点可辨)。
    // 超限则整体等比缩小 → 标签 pass 会按真实弦距自动降级 (单行/隐藏) → tooltip 兜底。
    (function(){
      var gb=document.getElementById('cy-graph'); if(!gb)return;
      var gh=gb.clientHeight||0, gw=gb.clientWidth||0; if(gh<90||gw<90)return;
      var MIN_FIT=0.45, PAD=70;   // U28: 0.85→0.60 — 用户要"尽量显示全部地址", 上限不再压掉标签                      // 目标最小缩放 / 标签与留白余量(px)
      var R_MAX=Math.max(80, Math.min((gh/MIN_FIT-PAD)/2, (gw/MIN_FIT-PAD)/2));
      var saved={}; for(var kk3 in req){saved[kk3]=req[kk3]; req[kk3]=R_GAP_NODE;}
      allocRadii();
      var rNodeMax=0; for(var kn in r) if(r[kn]>rNodeMax)rNodeMax=r[kn];
      // ⚠️ 必须**同时还原 r** — 上面那次 allocRadii 用 req=34 覆盖了 r; 只还原 req 会让实际
      // 生效的半径变成"节点保底"(实测 minChord 恒 34, 标签被挤掉 10/22; 且掩盖了所有标签参数)
      for(var kk4 in saved){ req[kk4]=saved[kk4]; }
      allocRadii();
      var rMax=0; for(var km in r) if(r[km]>rMax)rMax=r[km];
      var cap=Math.max(R_MAX, rNodeMax);
      if(rMax>cap){
        var scl=cap/rMax; for(var ks in r) r[ks]=r[ks]*scl; tree.rCap=scl;
        // ⚠️ 等比缩小会连**环间距**一起缩 (实测缩到 ~40px 时跨环标签互相压: 2 处真重叠) →
        // 缩小后按深度升序强制环间距下限 (节点半高 + 标签高 + 余量 ≈ 62px)
        var MIN_RING_AFTER=62, dk=Object.keys(r).map(Number).sort(function(x,y){return x-y;});
        for(var di2=1;di2<dk.length;di2++){
          var need2=(r[dk[di2-1]]||0)+MIN_RING_AFTER;
          if(r[dk[di2]]<need2)r[dk[di2]]=need2;
        }
      }
    })();
    tree.lblMode=mode;   // 供标签 pass 使用 (与布局同一口径, 避免"布局按双行预留/显示却单行")
    var pos={}, meta={};
    for(aid in rendered){
      var a2=+aid, R=r[tree.dep[a2]]||0, th=ang[a2];
      pos[a2]= (a2===tree.root)?{x:0,y:0}:{x:R*Math.cos(th),y:R*Math.sin(th)};
      meta[a2]={r:R,th:th,dep:tree.dep[a2]};
    }
    // 孤儿 (无链路证据 / 父不在集 / 断环) → 最外圈独立分环, 不假装挂在树上
    if(tree.orphan.length){
      // ⚠️ baseR 必须取「实际摆出来的最外环」+ ringGap —
      // 曾用 tree.dep 的最大深度: 聚合态下最深层只剩被折叠的终端 (无环半径),
      // r[maxD] 落空 → baseR 退化成 ringGap → 孤儿与环上节点重叠 (实锤: 0xD516 压在 0xE091 上)
      var maxRR=0;
      for(aid in pos){var _r=Math.sqrt(pos[aid].x*pos[aid].x+pos[aid].y*pos[aid].y);if(_r>maxRR)maxRR=_r;}
      var baseR=maxRR+ringGap;
      // ═══ R5-2 (2026-12-01 用户反馈"只出现一两帧的设备感觉不集中") ═══
      // 旧实现: 孤儿**一律铺满整圈** (按数量均分 360°) → 6 个孤儿每隔 60° 一个,
      // 最外圈平均弧长 996px (正常环 51px), 视觉上一整圈空着几个孤点。
      // 新实现: 聚成**底部一段紧凑弧**, 按实际所需弦距排; 数量超出单弧容量才分层。
      // ⚠️ 弧段中心放底部 (正下方), 避开顶部时间条; 半宽不超过 90° 保证不绕回两侧
      var cap=Math.max(6,Math.floor(2*Math.PI*baseR/gap));
      var needArc=Math.min(tree.orphan.length,cap)*gap/baseR;      // 所需弧长 (弧度)
      var arcW=Math.min(Math.PI,R_OARC_MAX,Math.max(R_OARC_MIN,needArc));  // 弧宽 (夹在上下限)
      var arcC=R_OARC_CENTER;                                       // 弧段中心角 (= 正下方)
      for(i=0;i<tree.orphan.length;i++){
        var oi2=Math.floor(i/cap), k2=i%cap;
        var cnt=Math.min(cap,tree.orphan.length-oi2*cap);            // 本层实际个数
        var th2=arcC+((cnt>1)?((k2+0.5)/cnt-0.5)*arcW:0);            // 弧内均分 (中点居中)
        var R2=baseR+oi2*ringGap;
        pos[tree.orphan[i]]={x:R2*Math.cos(th2),y:R2*Math.sin(th2)};
        // oarc = 该点所属弧段的起止角 (标签对齐/遮挡判断用); 单点弧 = 自身角度
        meta[tree.orphan[i]]={r:R2,th:th2,dep:null,orphan:true,
          arcA:arcC-arcW/2, arcB:arcC+arcW/2};
      }
      tree.oarc={baseR:baseR,arcW:arcW,arcC:arcC,n:tree.orphan.length};
    }
    return {pos:pos,meta:meta,r:r,need:ringGapUsed,ang:ang,gapUsed:gap};
  }

  // 应用放射布局 (keepZoom/keepPan 非空 = 数据刷新时保留用户视野, 与列式同语义)
  var topoTree=null;   // U27: 最近一次布局用的树 (标签去重需要环深度)
  function applyRadialLayout(keepZoom, keepPan, treeIn){
    var d=topoData||S.topo; if(!cy||!d)return null;
    var tree=treeIn||buildRadialTree(d);
    topoTree=tree;
    var gap=tree.dense?R_GAP_DENSE:R_GAP_SPARSE;
    var res=computeRadialPositions(tree,gap,R_RING_GAP);
    var positions={};
    cy.nodes().forEach(function(n){
      var id=n.id();
      if(n.data('is_badge'))return;
      if(res.pos[id])positions[id]=res.pos[id];
    });
    // 徽章: 贴父节点外侧 (半径方向) — 汇总折叠终端的数量与状态
    var badges=[];
    for(var p in tree.clusterBy){
      var pa=+p, pm=res.meta[pa];
      if(!pm)continue;                                    // 父不在渲染集 → 无锚点, 不画徽章
      if(!cy.getElementById('agg-'+p).nonempty())continue; // 元素不存在 (未走 renderGraph 的路径) → 跳过
      // 偏移 = 半径 + 节点半宽 + 26 + 标签高度 (标签与徽章同在"外侧"方向 → 不避让会擦边)
      // 双行标签才多让 16px; 模式取**布局阶段**判定 (确定性) — 曾读节点当前 label 数据
      // (随上一次渲染变) → 徽章每次重渲染抖动 (实测拖动后 18 处位移)
      var lh=((tree.lblMode&&tree.lblMode[pa]>=2)?16:0);
      var R=pm.r+halfSize((tree.byAid[pa]||{}).device_type)+26+lh;
      var th=pm.th;
      var bpos={x:R*Math.cos(th),y:R*Math.sin(th)};
      positions['agg-'+p]=bpos;
      badges.push(p);
    }
    cy.layout({name:'preset',positions:positions,fit:true,padding:40}).run();
    if(keepZoom!=null){cy.zoom(keepZoom);cy.pan(keepPan);}
    applyRadialLabels(tree, res);
    // ═══ R5-2 (2026-12-01 实测发现): 含标签的 fit-to-view ═══
    // 问题: cy 的 fit 只按**节点本体**算框, 不含标签 → 外圈标签 (向外侧伸) 被画布裁掉。
    //       92 节点素材实测 15~17 个节点/标签越界。
    // ⚠️ 时机陷阱: 此刻底部面板 (路由路径链) 还没渲染 → 画布是"高"的 (769px);
    //    等 renderRoutePaths 撑开面板后画布只剩 597px → 按当时尺寸算的缩放就不够了。
    //    所以必须**等一帧 + 面板渲染完**再量。用 rAF 双跳把这段排到当前同步渲染之后。
    // ⚠️ 有 keepZoom (数据刷新/拖游标) 时不动视野 — 用户已经在看某个局部, 重 fit 会跳走。
    if(keepZoom==null){
      requestAnimationFrame(function(){ requestAnimationFrame(function(){
        try{
          var gb2=document.getElementById('cy-graph'); if(!gb2||!cy)return;
          // ⚠️ renderedBoundingBox 返回**相对容器**的坐标 (不是视口坐标), 容器尺寸也要用
          // clientWidth/Height (不含边框)。曾混用 getBoundingClientRect 的视口坐标 → 基准错,
          // 越界判断全部失真 (实测缩放已到位却仍报 9 个越界)。
          var bb=cy.elements().renderedBoundingBox({includeLabels:true,includeOverlays:false});
          var pad3=16;
          var needW=bb.w+pad3*2, needH=bb.h+pad3*2;
          var availW=gb2.clientWidth, availH=gb2.clientHeight;
          if(needW<=0||needH<=0||availW<=0||availH<=0)return;
          if(needW>availW||needH>availH){
            var k=Math.min(availW/needW, availH/needH);
            if(k<1&&isFinite(k)&&k>0.1){
              cy.zoom({level:cy.zoom()*k, renderedPosition:{x:availW/2,y:availH/2}});
              cy.pan(cy.pan());   // 立即重绘
            }
          }
          // 缩完重新居中 (缩放锚点固定在中心, 但内容可能偏)
          var bb2=cy.elements().renderedBoundingBox({includeLabels:true});
          var offX=(bb2.x1+bb2.x2)/2-availW/2, offY=(bb2.y1+bb2.y2)/2-availH/2;
          if(Math.abs(offX)>2||Math.abs(offY)>2){
            var pan=cy.pan(); cy.pan({x:pan.x-offX, y:pan.y-offY});
          }
        }catch(e){ /* 视野适配失败不影响主流程 */ }
      }); });
    }
    dedupeLabels();
    document.getElementById('off-label').style.display='none';
    return {tree:tree,res:res,badges:badges};
  }

  // 标签: 外侧 (按角度象限) + 密度自适应 (弦距决定 全显/单行/隐藏)
  function applyRadialLabels(tree, res){
    var byRing={};
    cy.nodes().forEach(function(n){
      if(n.data('is_badge'))return;
      var a=n.data('aid'); if(a==null)return;
      var m=res.meta[a]; if(!m)return;
      var key=m.orphan?('o'+(m.r|0)):String(m.dep);
      (byRing[key]=byRing[key]||[]).push({n:n,m:m});
    });
    var adiff=function(x,y){var d2=(y-x)%(2*Math.PI);if(d2<0)d2+=2*Math.PI;return d2;};
    for(var rk in byRing){
      var arr=byRing[rk];
      arr.sort(function(x,y){return x.m.th-y.m.th;});
      for(var i=0;i<arr.length;i++){
        var it=arr[i], n=it.n, m=it.m;
        var chord=1e9;
        if(arr.length>1){
          var prev=arr[(i-1+arr.length)%arr.length], next=arr[(i+1)%arr.length];
          chord=Math.min(adiff(prev.m.th,m.th), adiff(m.th,next.m.th))*m.r;
        }
        var dt=n.data('device_type')||'unknown';
        var isRouter=(dt==='router'||dt==='coordinator');
        var aid=n.data('aid');
        // U24: 标签模式**直接取布局阶段定下的 mode** (同一口径) — 曾在这里用弦距重判,
        // 与布局的预留口径不一致 (布局按双行留空间 / 这里降级成单行 → 图被白撑大)
        var m2=(tree.lblMode&&tree.lblMode[aid]!=null)?tree.lblMode[aid]:(tree.dense?1:2);
        // 稳定版安全网: 该时刻环上挤了 → **只降级不升级** (布局按常规结构预留的空间, 时刻态可能更挤)
        // U28: **单一真相源** — 模式由布局阶段定 (它同时决定半径), 这里直接执行。
        // 曾在这里用弦距再复核一遍 → 与布局口径不一致 (布局按"预留"算、这里按"实际"算)
        // → 反复互相降级, 实测 17/35 标签被藏; 真正的碰撞由 dedupeLabels() 用真实包围盒兜底。
        void chord;
        var hide=(m2===0);
        var oneLine=(m2<2);
        var s='0x'+aid.toString(16).toUpperCase().padStart(4,'0');
        // U22: 标签图标 = 时刻态 (rejoin/left/nogap), 非整段 behavior
        var ic={rejoin:'🔄',left:'⛻',nogap:'⏳'}[n.data('mv')||'ok']||'';
        if(!hide&&ic)s+=' '+ic;
        if(!hide&&!oneLine&&n.data('model_id'))s+='\n'+n.data('model_id');
        if(n.data('stale'))s+=' ⏳';
        n.data('label',s);
        // R5-2: 稀疏节点地址也淡化 (与节点本体一致) — 曾写死 1 → 节点灰了地址还是全黑, 抢视觉
        n.style('text-opacity',hide?0:(n.data('sparse')?0.55:1));
        // 外侧: 左/右半 → 水平对齐; 上/下 → 垂直对齐
        // ⚠️ Cytoscape 语义实测 (2026-09-21, 最小图探针): text-halign 'left' = 标签在节点**左侧**,
        // 'right' = 右侧; 且 text-margin-x/y **恒按屏幕方向偏移** (+x 右 / +y 下), 不随对齐翻转 —
        // 曾把 halign 映射写反 + 右侧用 +6 → 标签被拉回节点身上 (用户反馈"地址显示在图标内部")
        var cosv=Math.cos(m.th), sinv=Math.sin(m.th);
        if(m.r<1){ n.style({'text-halign':'center','text-valign':'bottom','text-margin-x':0,'text-margin-y':4}); continue; }
        if(Math.abs(cosv)>0.7){
          n.style({'text-halign':cosv>0?'right':'left','text-valign':'center','text-margin-x':cosv>0?6:-6,'text-margin-y':0});
        }else{
          n.style({'text-halign':'center','text-valign':sinv>0?'bottom':'top','text-margin-x':0,'text-margin-y':sinv>0?6:-6});
        }
      }
    }
  }

  // U26: 标签**精确去重** — 用 Cytoscape 真实包围盒兜底 (弦距模型在跨环/朝向边界会漏判;
  // 实测留下 1-2 对真重叠且对所有布局参数不敏感)。贪心 + 优先级: 协调器 > 路由 > 其它,
  // 同级按 aid 升序; 被判重叠的标签降级为 tooltip。
  function dedupeLabels(){
    var vis=[];
    cy.nodes().forEach(function(n){
      if(n.data('is_badge'))return;
      var to=parseFloat(n.style('text-opacity')); if(isNaN(to))to=1;
      if(to<0.5)return;
      vis.push(n);
    });
    // 优先级 (U27 用户问"为什么有的有短 id 有的没有"→ 让保留下来的子集**有规律**):
    //   ① 协调器 ② 环深度小的先保 (靠中心先有标签) ③ 同级按地址升序
    // 被挤掉的不是"不重要", 而是"这一屏放不下" — 地址随时可在 tooltip 看到
    var depOf={}; (topoTree&&topoTree.dep)||{};
    vis.sort(function(a,b){
      var da=(a.data('aid')===0)?-1:((topoTree&&topoTree.dep[a.data('aid')]!=null)?topoTree.dep[a.data('aid')]:99);
      var db=(b.data('aid')===0)?-1:((topoTree&&topoTree.dep[b.data('aid')]!=null)?topoTree.dep[b.data('aid')]:99);
      if(da!==db)return da-db;
      return (+a.data('aid'))-(+b.data('aid'));
    });
    var kept=[];
    for(var i=0;i<vis.length;i++){
      var n=vis[i], bb=n.boundingBox(), clash=false;
      for(var j=0;j<kept.length;j++){
        var kb=kept[j].bb;
        var ox=Math.min(bb.x2,kb.x2)-Math.max(bb.x1,kb.x1);
        var oy=Math.min(bb.y2,kb.y2)-Math.max(bb.y1,kb.y1);
        if(ox>3&&oy>3){clash=true;break;}
      }
      if(clash)n.style('text-opacity',0);
      else kept.push({n:n,bb:bb});
    }
    return vis.length-kept.length;
  }

  // 布局 UI 同步 (select 值 + 待定区标签)
  function syncLayoutUI(){
    var sel=document.getElementById('tlaymode');
    if(sel)sel.value=String(curLayout);
    var ol=document.getElementById('off-label');
    if(ol)ol.style.display=(curLayout===LAY_COLUMN)?'block':'none';
    var ab=document.getElementById('tagg');
    if(ab){
      var nn=((topoData||S.topo||{}).nodes||[]).length;
      ab.classList.toggle('on',curLayout===LAY_RADIAL&&(forceAgg||nn>=R_FOLD_MIN));
      ab.title='终端聚合: 折叠终端设备为 ×N 徽章'
        +(nn>=R_FOLD_MIN?' (本网络 ≥'+R_FOLD_MIN+' 节点, 自动)':' (小网络, 手动开关)')
        +'; 当前 '+(forceAgg||nn>=R_FOLD_MIN?'开':'关');
    }
  }

  // 搜索/定位到被折叠的终端 → 自动展开所在簇 (ticket 决策 2)
  function ensureClusterVisible(aid){
    var d=topoData||S.topo; if(!d||!d.nodes)return false;
    var byAid={}, i; for(i=0;i<d.nodes.length;i++)byAid[d.nodes[i].aid]=d.nodes[i];
    var cur=byAid[aid]; if(!cur)return false;
    if(!(d.nodes.length>=R_FOLD_MIN||forceAgg))return false;   // 未启用聚合 → 节点本就可见
    var changed=false, guard=0;
    while(cur&&cur.parent!=null&&byAid[cur.parent]&&guard++<20){
      if(cur.device_type==='end_device'&&!expandedClusters[cur.parent]){expandedClusters[cur.parent]=true;changed=true;}
      cur=byAid[cur.parent];
    }
    return changed;
  }

  function renderGraph(d){
    if(!d) return;
    var nbt=d.neighbor_tables||{};
    var ns=d.nodes||[];
    if(ns.length===0){if(cy){cy.destroy();cy=null;}document.getElementById('tinfo').textContent='无拓扑数据';showEmptyGuide();return;}
    // U21: 小网络不再强制力导 — 放射布局对星形小网络 (参考图形态) 更可读,
    // 用户可用顶栏三档自行切换
    var es=d.edges||[];
    var rps=d.route_paths||[];
    // U21: 放射树 (父/深度/折叠决策) — 与布局函数共用同一棵树, 避免折叠集不一致;
    // 非放射模式 foldEnabled=false → foldSet 空 = 全展开 (列式/自由保持现有行为)
    var rTree=buildRadialTree(d);
    // ═══ U22 (2026-09-24): 节点**时刻态证据状态** — 在游标时刻 curT 评估 ═══
    // 依据 CONTEXT.md 生命周期状态机 + 事件全是设备/网关自报帧 (硬证据):
    //   rejoin = curT 前 60s 内有 rejoin 类事件 (Leave rejoin=1 / Rejoin Req·Rsp / Device Announce / Assoc)
    //   left   = curT 前最近事件是 Leave(rejoin=0, 永久离网), 其后无重入证据  ← 只有这档叫"已离网"
    //   nogap  = curT 落在"无证据区间"内 (后端 ev_gaps, 帧间隔 ≥60s) — 事实陈述, 不下结论
    //   ok     = 其余 (默认, 不加任何标记)
    // 旧口径 (behavior: 整段汇总的 rejoin 粘性标记 / 末 25% 无帧判 offline) 已由本表取代 —
    // 视觉复用既有语义 (重连橙 / 离网灰红框 / 无证据虚灰+⏳), 只换判定来源。
    var MOMENT_REJOIN=60;
    var mvState={};
    (function(){
      // ⚠️ 事件/缺口挂在**每个节点**上 (n.node_events / n.ev_gaps), 不是顶层字典
      var evs={}, gaps={};
      for(var ni2=0;ni2<ns.length;ni2++){
        if(ns[ni2].node_events)evs[ns[ni2].aid]=ns[ni2].node_events;
        if(ns[ni2].ev_gaps)gaps[ns[ni2].aid]=ns[ni2].ev_gaps;
      }
      var now=(curT!=null)?curT:Infinity;
      for(var i2=0;i2<ns.length;i2++){
        var a2=ns[i2].aid, st='ok';
        // 协调器是网络中心: 它发的 Leave 是**踢人指令** (L1-4), 不代表它自己离网/重连 → 不标记
        if(a2===0){ mvState[a2]='ok'; continue; }
        var list=evs[''+a2]||evs[a2]||[];
        var last=null;
        for(var j2=0;j2<list.length;j2++){ if(list[j2].ts<=now) last=list[j2]; else break; }
        if(last){
          var t=last.type;
          if((t==='rejoin_req'||t==='rejoin_rsp'||t==='announce'||t==='assoc')&&(now-last.ts)<=MOMENT_REJOIN) st='rejoin';
          else if(t==='leave'&&last.rejoin===1&&(now-last.ts)<=MOMENT_REJOIN) st='rejoin';
          else if(t==='leave'&&!last.rejoin) st='left';
        }
        if(st==='ok'){
          var gl=gaps[''+a2]||gaps[a2]||[];
          for(var k2=0;k2<gl.length;k2++){ if(now>=gl[k2].t0&&now<=gl[k2].t1){ st='nogap'; break; } }
        }
        mvState[a2]=st;
      }
    })();

    // ── 路径节点集合 ──
    var pathNodes={};
    for(var i=0;i<rps.length;i++){
      var rp=rps[i];
      var full=[rp.src].concat(rp.relays||[]).concat([rp.dst]);
      for(var j=0;j<full.length;j++){
        if(!pathNodes[full[j]]) pathNodes[full[j]]=[];
        pathNodes[full[j]].push(i);
      }
    }
    // ⚠️ S3 修复 (2026-08-28, test2 实锤): on_path 扩展 — 有父链路证据
    // (poll/assoc/rr/down 四来源) 的节点也是"链路上"节点。曾只认 RR 路径 →
    // test2 401 个下行源路由父节点被染黄 (用户反馈"有些节点还是黄色的")
    for(var i=0;i<ns.length;i++){
      if(ns[i].parent!=null&&!pathNodes[ns[i].aid])pathNodes[ns[i].aid]=[];
    }

    // ── 节点 ──
    var cyNodes=[];
    var hasPaths=rps.length>0;  // 无 Route Record 路径时全部按"在路径上"渲染, 否则 offpath 会让整图隐形
    // ⚠️ U13-B 聚焦模式: focusAid 非空时只渲染 协调器+聚焦节点+链路链 (downlink+parent 链)
    // ⚠️ S3-C (2026-08-28, 用户选择 A+B): focusCore=当前链路链 (实线);
    // focusGhost=历史段节点 (该节点历史链路的父/中继, 灰淡对比显示)
    var focusSet=null, focusCore=null;
    if(focusAid!=null&&ns.length){
      focusSet={}; focusCore={};
      focusSet[0]=1;focusCore[0]=1; focusSet[focusAid]=1;focusCore[focusAid]=1;
      var fnd=null; for(var fi=0;fi<ns.length;fi++){if(ns[fi].aid===focusAid){fnd=ns[fi];break;}}
      if(fnd){
        if(fnd.downlink)fnd.downlink.forEach(function(a){focusSet[a]=1;focusCore[a]=1;});
        var fcur=focusAid, fguard=0;
        while(fcur!=null&&fcur!==0&&fguard++<20){
          var fpn=null; for(var pi2=0;pi2<ns.length;pi2++){if(ns[pi2].aid===fcur){fpn=ns[pi2];break;}}
          if(fpn&&fpn.parent!=null){focusSet[fpn.parent]=1;focusCore[fpn.parent]=1;fcur=fpn.parent;}else break;
        }
      }
      // S3-C: 聚焦节点所有历史段的父/中继/dst 节点 → ghost 对比 (仅 focusSet, 非 core)
      var fsSegs=d.link_snapshots?d.link_snapshots[''+focusAid]:null;
      if(fsSegs){
        for(var gi=0;gi<fsSegs.length;gi++){
          var gs=fsSegs[gi];
          if(gs.kind==='parent'&&gs.parent!=null){focusSet[gs.parent]=1;}
          else if(gs.kind==='route'){
            if(gs.dst!=null)focusSet[gs.dst]=1;
            for(var gj=0;gj<(gs.relays||[]).length;gj++)focusSet[gs.relays[gj]]=1;
          }
        }
      }
    }
    // R5-2: 孤儿查表 (稀疏判定用) — 避免每个节点都 indexOf (O(n²))
    var isOrphanSet={};
    for(var _oi=0;_oi<rTree.orphan.length;_oi++)isOrphanSet[rTree.orphan[_oi]]=true;
    for(var i=0;i<ns.length;i++){
      var n=ns[i]; var aid=n.aid;
      if(focusSet&&!focusSet[aid])continue;  // 聚焦: 非链路链节点不渲染
      if(rTree.foldSet[aid]!=null)continue;  // U21: 折叠的终端不渲染元素, 由父节点徽章代表
      var dt=n.device_type||'unknown';
      // S3-C: ghost 节点 = 聚焦时历史链路段的父/中继 (灰淡, 对比显示)
      var isGhost=focusCore!=null&&!focusCore[aid]&&aid!==focusAid;
      var onPath=(!hasPaths)||!!pathNodes[aid]||aid===0;  // 无路径全可见; 协调器永远可见
      // U14-2: label 双行 — 第二行型号 (model_id 非空时; 小节点放不下由 tooltip 兜底)
      // U14-3: behavior 类 (rejoining/sleeping/offline) — 仅 onpath 节点应用
      //   (offpath 仅 LS 可见节点是辅助渲染, 行为状态无意义)
      var model=n.model_id||'';
      // ⚠️ U13-B (2026-08-25): 密集模式 (>40 节点) 单行 label — 双行 (地址+型号)
      // 高度超过列间距, 文字压到下方节点; 型号移入 tooltip (已有)
      var dense=ns.length>40;
      // S3-重构: online=false = 窗内无在线证据 (终端无 poll / 路由无帧) → 灰显
      var online=n.online!==false;
      // S3 (2026-08-28 用户选择): 行为状态图标上 label (非密集, 地址行尾)
      //  🔄重连中 / 💤休眠 / ⏻离线; stale ⏳ 由后置循环追加
      // U22: 图标/状态类由**时刻态**驱动 (原 n.behavior = 整段汇总)
      var mv=mvState[aid]||'ok';
      var stIcon={rejoin:'🔄',left:'⛻',nogap:'⏳'}[mv]||'';
      var mvCls=mv==='rejoin'?'rejoining':(mv==='left'?'offline':(mv==='nogap'?'moment-silent':''));
      // R5-2 (2026-12-01): 稀疏设备 = **挂不到树** (无链路证据/父不在集) 且 帧数 ≤ R_SPARSE_SEEN
      // → 缩小淡化, 不抢主视觉。两个条件同时满足才弱化: 有真实父链路证据的设备即便帧数少也照常显示
      // (避免把"短暂出现但确实属于该网络"的设备误伤)。
      // ⚠️ 用查表而不是 indexOf: 节点多时 indexOf 是 O(n²) (2825 节点实测会卡)
      var isOrphan=!!isOrphanSet[aid];
      var isSparse=isOrphan&&((n.seen||0)<=R_SPARSE_SEEN);
      cyNodes.push({
        data:{id:''+aid,
          label:'0x'+aid.toString(16).toUpperCase().padStart(4,'0')+(stIcon&&!dense?' '+stIcon:'')+(model&&!dense?'\n'+model:''),
          aid:aid, device_type:dt, seen:n.seen, on_path:onPath,
          model_id:model, manufacturer_name:n.manufacturer_name||'',
          behavior:n.behavior||'', poll_interval:n.poll_interval,
          eui64:n.eui64||'', tx_count:n.tx_count, rx_count:n.rx_count,
          // U13: 协议级父链路 + 下行 source-route (芯科规范 relay 反转)
          // ⚠️ 字段名不能用 parent — Cytoscape data.parent 是复合节点保留字段
          // (2026-08-25 自审: 曾导致网关框住全部子设备), 改名 link_parent/link_ev
          link_parent:n.parent, link_ev:n.parent_evidence||'',
          downlink:n.downlink||null,
          mv:mv,   // U22: 时刻态 (供 tooltip/标签图标用; ⚠️ 必须在 data 内)
          sparse:isSparse,
          inactive:!online},
        classes:onPath?(dt+' onpath'+(mvCls?' '+mvCls:'')+(dense?' dense':'')+(online?'':' inactive')+(isGhost?' ghost-node':'')+(isSparse?' sparse':'')+(isOrphan?' orphan-node':'')):(online?'offpath':'offpath inactive'),
      });
    }
    // ── U21 终端聚合徽章: 普通节点 + 特殊样式 ──
    // ⚠️ 不用 Cytoscape compound (data.parent 是保留字段, U13 a1d981a 踩过: 网关框住全部子设备)
    // 徽章 = 独立节点, 靠 position 贴在父节点外侧 (布局阶段算)
    for(var fpk in rTree.clusterBy){
      // ⚠️ U24 修复: 单成员簇不建徽章 (曾 ×1 徽章与该节点同时出现 → 重复表示 + 徽章压在节点上);
      // 已展开的簇保留徽章 (作为"收起"入口)
      if(!(rTree.foldedBy[fpk]&&rTree.foldedBy[fpk].length)&&!expandedClusters[fpk])continue;
      var fpmem=rTree.clusterBy[fpk], fst={rejoining:0,offline:0,silent:0};
      for(var fmi=0;fmi<fpmem.length;fmi++){
        var fmb=mvState[fpmem[fmi]]||'ok';   // U22: 徽章汇总 = 折叠成员的**时刻态**
        if(fmb==='rejoin')fst.rejoining++;
        else if(fmb==='left')fst.offline++;
        else if(fmb==='nogap')fst.silent++;
      }
      var fpop=!!expandedClusters[fpk];
      var fbl='×'+fpmem.length;
      if(fst.rejoining)fbl+=' ⚠️'+fst.rejoining;   // U14 信息不丢: 簇内状态汇总
      if(fst.offline)fbl+=' ⛔'+fst.offline;
      if(fst.silent)fbl+=' ⏳'+fst.silent;   // 无证据 (事实)"""
      if(fpop)fbl+=' ▾';
      cyNodes.push({data:{id:'agg-'+fpk, aid:null, is_badge:true, parent_aid:+fpk,
        count:fpmem.length, members:fpmem.slice(), stats:fst, label:fbl},
        classes:'agg-badge'+(fpop?' agg-open':'')});
    }
    // ⚠️ S3-重构 (2026-08-27, 用户对齐): 节点全量返回 (后端 nodes 含所有出现过节点),
    // 在线状态协议判定 (online 字段) — 窗内无在线证据的节点灰显, 不消失不跳变
    // (曾 U13-A3 inactive_nodes: 基于事件集粗判, 终端持续 poll 却被灰显 — 用户反馈问题大)

    // ── 边: 数据流量 → 灰色细线背景 ──
    var cyEdges=[];
    var trafficSeen={};
    // ⚠️ S3 修复 (2026-08-28): cyNodeIds 提前构建 — 曾定义在链路快照段 (traffic 边
    // 之后), var 提升但值为 undefined → 聚焦检查 src/dst 时 TypeError → renderGraph
    // 崩溃 → canvas 0 (92 节点但图空白, 用户"无效果"另一根源)
    var cyNodeIds={}; for(var ni=0;ni<cyNodes.length;ni++)cyNodeIds[cyNodes[ni].data.id]=true;
    for(var i=0;i<es.length;i++){
      var e=es[i];
      // ⚠️ S3 修复 (2026-08-28, 聚焦无效果根因): 聚焦模式节点被过滤后,
      // 未检查 src/dst 是否在渲染集 → Cytoscape 创建边异常 → renderGraph 中断
      // → 链路边不画 → 拖动游标"完全没有效果" (t-0-28762 异常实锤)
      if(!cyNodeIds[''+e.src]||!cyNodeIds[''+e.dst])continue;
      var ek=Math.min(e.src,e.dst)+'-'+Math.max(e.src,e.dst);
      if(trafficSeen[ek]) continue;
      trafficSeen[ek]=true;
      cyEdges.push({
        data:{id:'t-'+ek, source:''+e.src, target:''+e.dst, count:e.count||0, edge_type:'traffic'},
        classes:'traffic-bg'
      });
    }

    // ── 边: U13 时刻游标 (2026-08-25 重构) — curT 时刻链路快照 ──
    // 每节点 T 时刻状态 = link_snapshots 分段中 t0<=curT 的最近一段:
    //   route 段 → 该时刻路径全链边; parent 段 → 该时刻 poll 父边
    // (曾用窗过滤 route_paths + 全程 parent — 时刻语义不精确, 用户反馈重做)
    // ⚠️ S3: cyNodeIds 已在 traffic 边段前构建 (曾定义于此导致 traffic 检查 TypeError)
    var snaps=d.link_snapshots||{};
    var lsKeys={};
    // ⚠️ S3-重构 (2026-08-27, 用户对齐: 默认全貌 + 游标时刻):
    //   全貌模式 (slideMode=false) = 每节点最近证据, 无窗限制 (链路现状图)
    //   时刻模式 (拖动游标) = 30s 证据窗 + 顺延前 30s:
    //     分段末帧距 curT 超过 60s (30 窗 + 30 顺延) → 证据过旧不算
    // ⚠️ S3-方案A (2026-08-27, 用户选择: 原位+残影): 三态链路 —
    //   cur   = 时刻窗内证据 → 正常链路边 (实线)
    //   stale = 无窗内证据但历史有 → 灰色虚线残影边 (节点留最后链路位置,
    //           不丢右上堆叠; 残影边参与 BFS 布局 = 位置 = 最后已知链路)
    //   none  = 从未有链路证据 → 待定区 (现状 off-path)
    function snapState(segs){
      if(!segs||!segs.length)return {state:'none'};
      var best=null, stale=null;
      for(var si=0;si<segs.length;si++){
        var s=segs[si];
        if(s.t0>curT)break;
        if(slideMode&&curT-s.t1>60){stale=s;continue;}
        best=s;
      }
      if(best)return {state:'cur',seg:best,staleSeg:stale};
      if(stale)return {state:'stale',seg:stale};
      return {state:'none'};
    }
    // ⚠️ S3 修复 (2026-08-28, 60A4 右上角实锤): cur 段边不可达 (父/链节点不在
    // 渲染集, 如 down 父被过滤) → 降级画 stale 历史段残影边, 避免节点孤立
    function segDrawable(s, aidN){
      if(!s)return false;
      if(s.kind==='parent')return !!cyNodeIds[''+s.parent];
      if(s.kind==='route'){
        var _ch=[aidN].concat(s.relays||[]).concat([s.dst]);
        for(var _ci=0;_ci<_ch.length-1;_ci++){
          if(!cyNodeIds[''+_ch[_ci]]||!cyNodeIds[''+_ch[_ci+1]])return false;
        }
        return true;
      }
      return false;
    }
    for(var aidS in snaps){
      var st=snapState(snaps[aidS]);
      if(st.state==='none')continue;
      var seg=st.seg;
      var aidN=parseInt(aidS);
      if(!cyNodeIds[''+aidN])continue;
      var isStale=st.state==='stale';
      if(!isStale&&!segDrawable(seg,aidN)&&segDrawable(st.staleSeg,aidN)){
        seg=st.staleSeg; isStale=true;  // 回退历史段 (残影边)
      }
      if(seg.kind==='route'){
        var chain=[aidN].concat(seg.relays||[]).concat([seg.dst]);
        for(var jj=0;jj<chain.length-1;jj++){
          var s3=''+chain[jj],t3=''+chain[jj+1];
          if(!cyNodeIds[s3]||!cyNodeIds[t3])continue;
          var ek3=Math.min(chain[jj],chain[jj+1])+'-'+Math.max(chain[jj],chain[jj+1]);
          if(lsKeys[ek3])continue;
          lsKeys[ek3]=true;
          // ⚠️ S3 修复 (2026-08-28, 用户方案B): 残影边保持原色实线 —
          // 曾灰淡虚线 (误导离线); 设备可能只是静默但一直连着 →
          // 边与当前链路同款样式, 证据新旧由节点 ⏳ + tooltip 最后链路时间表达
          cyEdges.push({data:{id:'ls-'+ek3,source:s3,target:t3,edge_type:'route',cur:!isStale,stale:isStale,last_ts:isStale?seg.t1:null},
            classes:'route-path path-c'+(aidN%PATH_COLORS.length)});
        }
      }else if(seg.kind==='parent'&&cyNodeIds[''+seg.parent]){
        var ek4=Math.min(aidN,seg.parent)+'-'+Math.max(aidN,seg.parent);
        if(!lsKeys[ek4]){lsKeys[ek4]=true;
          // S3 (用户方案B): 残影父边保持天蓝实线 (连接感, 不误导离线)
          cyEdges.push({data:{id:'ls-'+ek4,source:''+aidN,target:''+seg.parent,edge_type:'parent',evidence:seg.evidence||'poll',stale:isStale,last_ts:isStale?seg.t1:null},classes:'parent-edge'});
        }
      }
      // ⚠️ S3-C (2026-08-28, 用户选择 A+B): 聚焦节点历史链路段 ghost 叠加 —
      // 拖动游标时"从哪变到哪"一目了然 (旧父/旧路径灰淡虚线)
      if(focusAid!=null&&aidN===focusAid){
        var segsAll=snaps[aidS];
        for(var gi=0;gi<segsAll.length;gi++){
          var gs=segsAll[gi];
          if(gs===seg)continue;  // 当前段 (已画实线/残影)
          if(gs.kind==='parent'&&gs.parent!=null&&cyNodeIds[''+gs.parent]){
            var ek5=Math.min(aidN,gs.parent)+'-'+Math.max(aidN,gs.parent);
            if(!lsKeys[ek5]){lsKeys[ek5]=true;
              cyEdges.push({data:{id:'gh-'+ek5,source:''+aidN,target:''+gs.parent,edge_type:'parent',evidence:gs.evidence||'poll',ghost:true},classes:'parent-edge ghost-edge'});
            }
          }else if(gs.kind==='route'){
            var gchain=[aidN].concat(gs.relays||[]).concat([gs.dst]);
            for(var gj=0;gj<gchain.length-1;gj++){
              var gs3=''+gchain[gj],gt3=''+gchain[gj+1];
              if(!cyNodeIds[gs3]||!cyNodeIds[gt3])continue;
              var gk=Math.min(gchain[gj],gchain[gj+1])+'-'+Math.max(gchain[gj],gchain[gj+1]);
              if(lsKeys[gk])continue;
              lsKeys[gk]=true;
              cyEdges.push({data:{id:'gh-'+gk,source:gs3,target:gt3,edge_type:'route',ghost:true},classes:'route-path ghost-edge'});
            }
          }
        }
      }
    }
    // 节点 stale 标记 (tooltip 显示最后链路时间; 视觉: 淡化+灰虚线边框+label ⏳)
    // S3-方案A (2026-08-28 用户选择): "?" → ⏳ 沙漏 (链路等待中语义), 节点 opacity 0.65
    for(var sni=0;sni<cyNodes.length;sni++){
      var ndata=cyNodes[sni].data;
      var nst=snaps[ndata.aid]?snapState(snaps[ndata.aid]):{state:'none'};
      if(nst.state==='stale'){
        ndata.stale=true; ndata.last_link_ts=nst.seg.t1;
        ndata.label=String(ndata.label).replace(/[\s?⏳]+$/, '')+' ⏳';  // 去重防连加
        if(cyNodes[sni].classes.indexOf('inactive')<0)cyNodes[sni].classes+=' stale-node';
      }
    }

    // ⚠️ S3-重构 (2026-08-27, 用户对齐): Link Status 邻居关系不再画在拓扑图 —
    // 节点多时混乱; 邻居信息保留底部 📡 邻居面板 + 节点 tooltip LS 邻居数

    // 保存用户缩放状态
    var userZoom=null, userPan=null;
    if(cy){userZoom=cy.zoom();userPan=cy.pan();}

    // ── 初始化 Cytoscape (U7: 实例复用 — 时间过滤只换元素不销毁重建) ──
    topoNbt=nbt;
    var freshCy=!cy;   // U21: 新建实例 (重进页面/空态恢复) → 自由布局需重跑力导, 否则全堆原点
    if(!cy){
      cy=cytoscape({
        container: document.getElementById('cy-graph'),
      elements: cyNodes.concat(cyEdges),
      style: [
        // 节点基础
        {selector:'node', style:{'background-color':'#3b82f6','shape':'ellipse','label':'data(label)','font-size':'9px','color':'#1e293b','text-valign':'bottom','text-halign':'center','text-margin-y':4,'border-width':1,'border-color':'#fff','width':28,'height':28,'text-wrap':'wrap'}},
        // 设备类型形状分类 (U7): 协调器=大六边形 / 路由器=菱形 / 终端=圆 / 未知=三角
        {selector:'node.coordinator', style:{'background-color':'#f59e0b','shape':'hexagon','border-color':'#d97706','border-width':3,'font-weight':'bold','width':60,'height':60,'text-margin-y':8}},
        {selector:'node.router', style:{'background-color':'#3b82f6','shape':'diamond','width':32,'height':32}},
        {selector:'node.end_device', style:{'background-color':'#16a34a','shape':'ellipse','width':22,'height':22}},
        {selector:'node.unknown', style:{'background-color':'#94a3b8','shape':'triangle','width':22,'height':22}},
        // U21 终端聚合徽章 (×N) — 紫牌贴父节点外侧, 点击展开/收起 (普通节点, 非 compound)
        {selector:'node.agg-badge', style:{'background-color':'#7c3aed','shape':'round-rectangle',
          'width':64,'height':20,'font-size':'9px','font-weight':'bold','color':'#fff',
          'text-valign':'center','text-halign':'center','text-margin-x':0,'text-margin-y':0,
          'text-wrap':'none','text-outline-width':0,'border-width':2,'border-color':'#fff',
          'z-index':20,'opacity':0.95}},
        {selector:'node.agg-badge.agg-open', style:{'background-color':'#a78bfa','border-style':'dashed'}},
        // U13-B2 (2026-08-25): 密集模式 — label 移入节点内部 (不依赖列间距)
        // + 节点缩小 (曾双行/单行 label 在节点下方, 间距 34px 只比节点 32px 多 2px → 文字必被压)
        // B3 (用户反馈样式丑): 深色字 + 白色描边 — 白字在亮色节点 (蓝/绿/橙) 对比差
        {selector:'node.dense', style:{'font-size':'8px','color':'#0f172a','text-outline-color':'#fff','text-outline-width':1.5,'text-valign':'center','text-halign':'center','text-margin-y':0,'font-weight':'bold'}},
        {selector:'node.dense.router', style:{'width':28,'height':28}},
        {selector:'node.dense.end_device', style:{'width':22,'height':22}},
        {selector:'node.dense.unknown', style:{'width':22,'height':22}},
        {selector:'node.dense.coordinator', style:{'width':54,'height':54,'font-size':'10px'}},
        // U14-3: 行为状态样式 — 重连橙虚线边框 / 休眠灰半透明 / 离线暗红边框
        // S3 (2026-08-28 用户选择): 填充色微调 — 重连淡橙填充 / 离线灰填充
        // (形状=类型, 填充色=状态, 一眼可辨)
        {selector:'node.rejoining', style:{'background-color':'#fbbf24','border-color':'#d97706','border-style':'dashed','border-width':3}},
        {selector:'node.sleeping', style:{'opacity':0.55}},
        {selector:'node.offline', style:{'background-color':'#94a3b8','border-color':'#b91c1c','border-width':3}},
        // 路径节点: 紫框
        {selector:'node.onpath', style:{'border-width':3,'border-color':'#7c3aed'}},
        // 路径外节点: 半透明缩小
        {selector:'node.offpath', style:{'background-color':'#e2e8f0','opacity':0.3,'width':10,'height':10,'font-size':'7px','color':'#94a3b8','text-opacity':0}},
        // U13-A3: 窗外节点灰度保留 (窗口切换不跳变, 15% 透明灰点 + 小灰字)
        {selector:'node.inactive', style:{'background-color':'#cbd5e1','opacity':0.15,'width':14,'height':14,
          'font-size':'6px','color':'#64748b','text-opacity':0.6,'text-valign':'bottom','text-halign':'center','text-margin-y':2}},
        // 高亮/淡出
        {selector:'node.highlight', style:{'border-color':'#ef4444','border-width':3,'shadow-color':'#ef4444','shadow-blur':8,'shadow-opacity':0.5}},
        {selector:'node.faded', style:{'opacity':0.12}},
        // 边默认 → 灰色背景
        {selector:'edge', style:{'width':0.8,'line-color':'#d1d5db','target-arrow-color':'#d1d5db','target-arrow-shape':'triangle','arrow-scale':0.5,'curve-style':'bezier','opacity':0.25}},
        // 路径边: 粗箭头 (当前路由)
        {selector:'edge.route-path', style:{'width':3.5,'target-arrow-shape':'triangle','arrow-scale':1.3,'curve-style':'bezier','opacity':0.9}},
        // 历史路径: 虚线 + 半透明
        {selector:'edge.route-path.historical', style:{'line-style':'dashed','opacity':0.4,'width':2}},
        // 路径颜色 class (8色)
        {selector:'edge.path-c0', style:{'line-color':'#e74c3c','target-arrow-color':'#e74c3c'}},
        {selector:'edge.path-c1', style:{'line-color':'#3498db','target-arrow-color':'#3498db'}},
        {selector:'edge.path-c2', style:{'line-color':'#2ecc71','target-arrow-color':'#2ecc71'}},
        {selector:'edge.path-c3', style:{'line-color':'#e67e22','target-arrow-color':'#e67e22'}},
        {selector:'edge.path-c4', style:{'line-color':'#9b59b6','target-arrow-color':'#9b59b6'}},
        {selector:'edge.path-c5', style:{'line-color':'#1abc9c','target-arrow-color':'#1abc9c'}},
        {selector:'edge.path-c6', style:{'line-color':'#f39c12','target-arrow-color':'#f39c12'}},
        {selector:'edge.path-c7', style:{'line-color':'#e91e63','target-arrow-color':'#e91e63'}},
        // 高亮/淡出
        {selector:'edge.highlight', style:{'opacity':1,'width':5}},
        {selector:'edge.faded', style:{'opacity':0.04}},
        // ⚠️ S3-重构: 邻居边 CSS 移除 (Link Status 不上图)
        // U13: 协议级父链路 — 天蓝点线 + 箭头指向父 (poll/Assoc/RR/下行 证据, tooltip 标注类型)
        {selector:'edge.parent-edge', style:{'line-style':'dotted','line-color':'#0ea5e9','width':2,
          'target-arrow-shape':'triangle','target-arrow-color':'#0ea5e9','arrow-scale':0.7,'opacity':0.9}},
        // 路径行 hover 高亮 (路由路径链联动)
        {selector:'edge.path-hl', style:{'width':5,'opacity':1,'line-color':'#e11d48','target-arrow-color':'#e11d48'}},
        // S3-方案A (2026-08-27, 用户选择): 历史残影节点 — 淡化 0.65 + 细灰虚线边框
        // ⚠️ 2026-08-28 用户方案B: 残影**边**不再灰淡化 (误导离线) — 保持原色实线,
        // 节点 ⏳ + 淡化表达"静默连接"; stale-path 边样式已删
        {selector:'node.stale-node', style:{'border-color':'#94a3b8','border-style':'dashed','border-width':1.5,'opacity':0.65}},
        // U22: 时刻态"无证据" (T 处于证据缺口) — 事实陈述, 不用离线的灰红配色避免下结论
        {selector:'node.moment-silent', style:{'border-color':'#94a3b8','border-style':'dashed','border-width':1.5,'opacity':0.7}},
        // S3-C: 聚焦历史叠加 — ghost 节点 (历史链路段的父/中继, 灰淡) + ghost 边 (z 低于当前边)
        {selector:'node.ghost-node', style:{'opacity':0.35,'background-color':'#94a3b8','border-color':'#cbd5e1','border-width':1,'width':16,'height':16,'text-opacity':0.5}},
        // ═══ R5-2 (2026-12-01 用户反馈"只出现一两帧的设备感觉不集中") ═══
        // 稀疏设备 = 挂不到树 且 帧数 ≤ R_SPARSE_SEEN → 缩小 + 淡化 + 地址变淡 (悬停仍可看全)
        // ⚠️ 必须排在上面所有 node.* 规则**之后** — Cytoscape 按顺序后者覆盖前者,
        // 放在 dense/offpath/inactive 之前会被它们反向覆盖 (尺寸/透明度又被拉回去)
        {selector:'node.sparse', style:{'width':14,'height':14,'opacity':0.5,'font-size':'8px',
          'color':'#94a3b8','text-opacity':0.55,'border-width':1,'border-color':'#cbd5e1'}},
        {selector:'edge.ghost-edge', style:{'z-index':-1,'opacity':0.18,'line-style':'dashed','width':2,'line-color':'#94a3b8','target-arrow-color':'#94a3b8','target-arrow-shape':'none'}},
        // U13-C: 窗内非当前路径弱化 (同源多路径主次分明)
        {selector:'edge.route-alt', style:{'opacity':0.22,'line-style':'dashed','width':1.5}},
        {selector:'edge.hist-hl', style:{'width':6,'opacity':1,'line-color':'#e11d48','target-arrow-color':'#e11d48','z-index':999}},
      ],
        wheelSensitivity:0.3,
      });

      // ── 交互事件 (只绑定一次, 实例复用时保留) ──
      var tooltip=document.createElement('div');tooltip.id='cy-tt';tooltip.style.cssText='position:absolute;display:none;background:#1e293b;color:#fff;padding:6px 10px;border-radius:6px;font-size:11px;pointer-events:none;z-index:999;max-width:280px;white-space:pre-line';
      document.getElementById('cy-graph').appendChild(tooltip);

      cy.on('mouseover','node',function(e){var n=e.target;var d=n.data();
        // U21: 聚合徽章 tooltip — 成员地址 + 状态汇总 (U14 信息不丢)
        if(d.is_badge){
          var hx=function(x){return '0x'+x.toString(16).toUpperCase().padStart(4,'0');};
          var mem=(d.members||[]), ml=mem.slice(0,12).map(hx).join(' ');
          var st=d.stats||{};
          tooltip.innerHTML='<b>终端聚合 ×'+d.count+'</b> → 父 '+hx(d.parent_aid)+'\n'
            +(st.rejoining?'⚠️ 重连中 '+st.rejoining+' 台\n':'')
            +(st.offline?'⛔ 离线 '+st.offline+' 台\n':'')
            +(st.sleeping?'💤 休眠 '+st.sleeping+' 台\n':'')
            +ml+(mem.length>12?' …(共'+mem.length+'台)':'')
            +'\n点击徽章'+(n.hasClass('agg-open')?'收起':'展开')+'该簇';
          tooltip.style.display='block';updateTooltipPos(e);return;
        }
        var nbtEntry=topoNbt[d.aid];var nbCount=nbtEntry?Object.keys(nbtEntry).length:0;
        // S3-重构: 无在线证据节点 tooltip (终端窗内无 poll / 路由窗内无帧)
        if(d.inactive){tooltip.innerHTML='<b>'+d.label+'</b>\n当前时间窗无在线证据 (终端无 poll / 路由无帧)';tooltip.style.display='block';updateTooltipPos(e);return;}
        // U14-4: tooltip 增强 — EUI64/厂商型号/行为状态/poll 间隔/帧量收/发/LS 邻居数
        var tName={coordinator:'协调器',router:'路由器',end_device:'终端设备',unknown:'未知'}[d.device_type]||d.device_type;
        // U22: 状态行 = **游标时刻**的证据状态 (词汇从"设备状态"改为"证据状态")
        var mvName={ok:'正常 (T 时刻有证据)',rejoin:'🔄 重入网中',left:'⛻ 已离网 (Leave rejoin=0)',nogap:'⏳ 无证据 (T 落在证据缺口内)'}[d.mv||'ok']||'正常';
        var bName=mvName;
        var h='<b>'+String(d.label).replace(/\n/g,' ')+'</b> ('+tName+')';
        if(d.manufacturer_name)h+='\n厂商: '+d.manufacturer_name;
        if(d.model_id)h+='\n型号: '+d.model_id;
        if(d.eui64)h+='\nEUI64: '+d.eui64;
        h+='\n状态: '+bName;
        // S3-方案A: 时刻窗内无链路证据但有历史 → 标注最后链路时间
        if(d.stale&&d.last_link_ts)h+='\n⏳ 最后链路: '+fmtTs(d.last_link_ts)+' (静默连接, 边保持实线)';
        if(d.poll_interval)h+='\npoll 间隔: '+Math.round(d.poll_interval*10)/10+'s';
        if(d.tx_count!=null||d.rx_count!=null)h+='\n帧量: 发'+d.tx_count+'/收'+d.rx_count;
        // U13: 父链路 (协议级证据) + 下行 source-route
        // ⚠️ S3 修复 (2026-08-28): data 存的是 link_ev (parent 是 Cytoscape 保留字段),
        // 曾用 d.parent_evidence → undefined → tooltip "(undefined)"
        if(d.link_parent!=null){
          var evN={poll:'poll轮询',assoc:'入网关联',rr:'路由下一跳',down:'下行源路由'}[d.link_ev]||d.link_ev;
          h+='\n父链路: 0x'+Number(d.link_parent).toString(16).toUpperCase().padStart(4,'0')+' ('+evN+')';
        }
        if(d.downlink&&d.downlink.length){
          h+='\n下行: '+d.downlink.map(function(a){return '0x'+a.toString(16).toUpperCase().padStart(4,'0');}).join('→');
        }
        h+='\n'+(d.on_path?'在路径上':'不在路径上')+'\nLS邻居:'+nbCount;
        tooltip.innerHTML=h;tooltip.style.display='block';updateTooltipPos(e);});
    cy.on('mouseout','node',function(){tooltip.style.display='none';});
    cy.on('mouseover','edge',function(e){var ed=e.target;var d=ed.data();
      if(d.edge_type==='parent'){var evN={poll:'poll轮询',assoc:'入网关联',rr:'路由下一跳',down:'下行源路由'}[d.evidence]||d.evidence||'?';tooltip.innerHTML='<b>父链路 (协议级)</b>\n0x'+d.source.toString(16).toUpperCase()+' → 0x'+d.target.toString(16).toUpperCase()+'\n证据: '+evN+(d.stale&&d.last_ts?'\n⏳ 历史残影 (最后链路 '+fmtTs(d.last_ts)+')':'');}
      else if(d.edge_type==='traffic'){tooltip.innerHTML='<b>数据流</b>\n0x'+d.source.toString(16).toUpperCase()+' ↔ 0x'+d.target.toString(16).toUpperCase()+'\n'+d.count+' 包';}
      // ⚠️ S3 修复 (2026-08-27): U13 时刻游标重构后 route 边不再带 path_idx/hop
      // (边来自 link_snapshots 分段, 非 route_paths 行), 原 else 分支渲染 #NaN — 独立分支
      else if(d.edge_type==='route'){tooltip.innerHTML='<b>路由路径 (时刻链路)</b>\n0x'+d.source.toString(16).toUpperCase()+' → 0x'+d.target.toString(16).toUpperCase()+(d.stale&&d.last_ts?'\n⏳ 历史残影 (最后链路 '+fmtTs(d.last_ts)+')':'')+'\n当前时刻该设备的上行路径跳';}
      else{var hf=S.topoT0!=null||S.topoT1!=null;var st=hf?(d.active!==false?'● 活跃':'◌ 窗口外'):(d.is_current?'● 当前':'◌ 历史');tooltip.innerHTML='<b>路径 #'+(d.path_idx+1)+' 第'+(d.hop+1)+'跳</b>\n'+st+'\n'+d.path_str;};
      tooltip.style.display='block';updateTooltipPos(e);});
    cy.on('mouseout','edge',function(){tooltip.style.display='none';});

    function updateTooltipPos(e){
      // ⚠️ 修复 (2026-08-24 用户反馈): tooltip 是 #cy-graph 子元素 (absolute 相对容器),
      // 必须用 DOM 鼠标真实坐标 (clientX/Y) **减容器偏移**再定位 —
      // 曾用 Cytoscape 图坐标+容器偏移 (双重偏移更远) / clientX 不加容器偏移
      // (多算容器偏移, 实证 744=容器左缘340+404) 两版都错;
      // 正解: (页面坐标 - 容器偏移) + 14px 右侧
      var oe=(e&&e.originalEvent)||e||{};
      var x=oe.clientX!=null?oe.clientX:window.innerWidth/2;
      var y=oe.clientY!=null?oe.clientY:window.innerHeight/2;
      var gb=document.getElementById('cy-graph').getBoundingClientRect();
      tooltip.style.left=(x-gb.left+14)+'px';
      tooltip.style.top=(y-gb.top-8)+'px';
    }
    cy.on('mousemove',function(e){ if(tooltip.style.display==='block') updateTooltipPos(e); });  // tooltip 跟随鼠标移动

    // ⚠️ S3 交互重构 (2026-08-28, 用户选择): 单击=高亮 / 双击=聚焦
    // (曾单击进聚焦/双击高亮 — 容易误触; 交换后单击轻量查看, 双击才进入聚焦)
    cy.on('tap','node',function(e){var n=e.target;var d=n.data();
      // U21 聚合徽章: 点击 = 展开/收起该父节点下的终端簇
      if(d.is_badge){var bp=d.parent_aid;expandedClusters[bp]=!expandedClusters[bp];
        if(S.topo)renderGraph(S.topo);return;}
      if(d.inactive)return;
      var aid=n.data('aid');
      if(aid==null)return;
      if(hlNode===aid){clearHighlight();return;}   // 再点同节点取消高亮
      hlNode=aid;highlightNode(aid);
    });
    // 双击 → 聚焦 (再双击同节点退出)
    cy.on('dbltap','node',function(e){var n=e.target;var aid=n.data('aid');
      if(n.data('inactive')||n.data('is_badge'))return;
      if(focusAid===aid){exitFocus();return;}
      enterFocus(aid);
    });
    }else{
      cy.json({elements: cyNodes.concat(cyEdges)});   // 实例复用: 只替换元素, 保留样式表/事件/视图
    }

    // U21: 布局调度 — 放射 (默认) / 列式 (现有, 原样保留) / 自由 (位置保持, 由布局切换触发)
    if(curLayout===LAY_RADIAL){
      applyRadialLayout(userZoom,userPan,rTree);
    }else if(curLayout===LAY_COLUMN){
    // 默认固定列 — 深度+布局+fit一体化
    (function(){
      // ⚠️ U13 步骤 A (2026-08-25): 层级只基于**协议链路证据** (route 边 = RR 路径,
      // parent 边 = poll/Assoc 父链路) BFS — 曾混入 LS 邻居扩展 (物理 1-hop 可达 ≠
      // 转发层级, 用户反馈: A-B-C 中 C 被 LS 拉到深度 1 与 B 同列, 线交错);
      // LS 邻居仅作辅助边显示, 不参与深度; 无链路证据节点 → offpath 区
      var nd={};nd[0]=0;var chg=true;
      while(chg){chg=false;cy.edges().forEach(function(e){
        var et=e.data('edge_type');
        if(et!=='route'&&et!=='parent')return;
        var s=parseInt(e.data('source')),t=parseInt(e.data('target'));
        if(nd[s]!=null){var nd2=nd[s]+1;if(nd[t]==null||nd2<nd[t]){nd[t]=nd2;chg=true;}}
        if(nd[t]!=null){var nd2=nd[t]+1;if(nd[s]==null||nd2<nd[s]){nd[s]=nd2;chg=true;}}
      });}
      var pathMax=0;for(var k in nd)if(nd[k]>pathMax)pathMax=nd[k];
      cy.nodes().forEach(function(n){if(n.data('inactive'))return;var aid=n.data('aid');if(nd[aid]==null)nd[aid]=99;n.style('display','element');var d=nd[aid];if(d==null)d=99;var isOnPath2=n.data('on_path')===true;if(!isOnPath2){n.style('background-color','#f59e0b');n.style('border-color','#d97706');n.style('opacity','0.9');n.connectedEdges().forEach(function(e){if(e.data('edge_type')==='traffic'){e.style('line-color','#f59e0b');e.style('target-arrow-color','#f59e0b');e.style('opacity','0.6');}});}else{if(!n.hasClass('sleeping')){n.style('opacity','1');}}});
      var cols={};cy.nodes().forEach(function(n){var d=nd[n.data('aid')];if(d==null)d=99;if(!cols[d])cols[d]=[];cols[d].push(n);});
      var pos={},offAll=[];cy.nodes().forEach(function(n){var d=nd[n.data('aid')];if(d==null)d=99;if(d<99&&!n.data('on_path'))offAll.push(n);});
      // U13 密度自适应 (用户反馈 08-25: 大网络节点多 → 列超长/重叠不友好):
      // >40 节点: 同深度列拆子列 (每列 ≤18, 间距≥34 保证不重叠) + 列宽/offpath 区压缩
      var totalN=cy.nodes().length;
      var dense=totalN>40;
      var colGap=dense?34:48, perColMax=dense?18:1e9, colW=dense?150:200;
      var offGap=dense?24:36, offRowN=dense?20:15, offSep=dense?20:28;
      var offCols=Math.max(3,Math.ceil(offAll.length/12));if(offCols<1)offCols=1;var offPerCol=Math.ceil(offAll.length/offCols),offStartX=-(offCols+2)*colW;
      for(var c=0;c<offCols;c++){var chunk=offAll.slice(c*offPerCol,(c+1)*offPerCol),ch=Math.max(300,chunk.length*offGap);chunk.forEach(function(n,i){pos[n.id()]={x:offStartX+c*colW,y:-(ch/2)+(ch/(chunk.length+1))*(i+1)};});}
      pos['0']={x:-200,y:0};
      var rColX=0;for(var d2=1;d2<=pathMax;d2++){var nds3=cols[d2];if(!nds3)continue;nds3=nds3.filter(function(n){return nd[n.data('aid')]!=null&&nd[n.data('aid')]<99;});var pNodes=nds3.filter(function(n){return n.data('on_path');});if(pNodes.length===0){rColX+=colW;continue;}
        var subCols=Math.max(1,Math.ceil(pNodes.length/perColMax));
        for(var si=0;si<subCols;si++){
          var sub=pNodes.slice(si*perColMax,(si+1)*perColMax);
          if(!sub.length)continue;
          var ch3=Math.max(300,sub.length*colGap);
          sub.forEach(function(n,i){pos[n.id()]={x:rColX+si*colW,y:-(ch3/2)+(ch3/(sub.length+1))*(i+1)};});
        }
        rColX+=subCols*colW;
      }
      var d99=cols[99]||[];for(var oi=0;oi<d99.length;oi++){pos[d99[oi].id()]={x:rColX+100+(oi%offRowN)*offSep,y:-200+Math.floor(oi/offRowN)*24};}
      cy.layout({name:'preset',positions:pos,fit:true,padding:40}).run();
      if(userZoom!=null){cy.zoom(userZoom);cy.pan(userPan);}  // 恢复用户缩放
      document.getElementById('off-label').style.display='block';
    })();
    }else{
      // 自由 (力导): 位置由 cose 计算, 数据刷新时保留 (不重排 = 不跳动)
      if(freshCy)runLayout();   // 新建实例上无历史位置 → 必须跑一次力导
      else if(userZoom!=null){cy.zoom(userZoom);cy.pan(userPan);}
    }
    syncLayoutUI();
  }

  // ═══ 布局引擎 ═══
  function runLayout(){
    if(!cy) return;
    // U21: 放射模式直接走新布局 (层级取自父链路证据的父字段, 与时刻无关)
    if(curLayout===LAY_RADIAL){ applyRadialLayout(); syncLayoutUI(); return; }
    // BFS深度: 协议链路证据 (route 边 = RR 路径 / parent 边 = poll/Assoc 父链路)
    // ⚠️ U13 步骤 A: 曾混入 LS 邻居扩展 (物理可达 ≠ 转发层级) — 已移除;
    // LS 仅作辅助边显示, 不参与层级
    // (⚠️ U21: 此 BFS 走 cy.edges() 现画边 = 随时刻游标变化, 仅列式布局使用 —
    //  放射布局不得使用它, 否则拖动游标节点会跳)
    var nodeDepth={}; nodeDepth[0]=0;
    var chg=true;while(chg){chg=false;
      cy.edges().forEach(function(e){
        var et=e.data('edge_type');
        if(et!=='route'&&et!=='parent')return;
        var s=parseInt(e.data('source'));var t=parseInt(e.data('target'));
        if(nodeDepth[s]!=null){var nd=nodeDepth[s]+1;if(nodeDepth[t]==null||nd<nodeDepth[t]){nodeDepth[t]=nd;chg=true;}}
        if(nodeDepth[t]!=null){var nd=nodeDepth[t]+1;if(nodeDepth[s]==null||nd<nodeDepth[s]){nodeDepth[s]=nd;chg=true;}}
      });
    }
    var pathMax=0; for(var k in nodeDepth)if(nodeDepth[k]>pathMax)pathMax=nodeDepth[k];
    cy.nodes().forEach(function(n){var aid=n.data('aid');if(nodeDepth[aid]==null)nodeDepth[aid]=99;});

    if(curLayout===LAY_COLUMN){  // 列式 (U21 前的原"固定列", 保留可回退)
      // off-path节点换琥珀色+连线换可见色 (inactive 窗外节点跳过, 保持灰度)
      cy.nodes().forEach(function(n){if(n.data('inactive')||n.data('is_badge'))return;n.style('display','element');var d=nodeDepth[n.data('aid')];if(d==null)d=99;
        var isOnPath=n.data('on_path')===true; // 严格true才算路径节点
        if(!isOnPath){n.style('background-color','#f59e0b');n.style('border-color','#d97706');n.style('opacity','0.9');
          n.connectedEdges().forEach(function(e){if(e.data('edge_type')==='traffic'){e.style('line-color','#f59e0b');e.style('target-arrow-color','#f59e0b');e.style('opacity','0.6');}});
        }
        else{if(!n.hasClass('sleeping')){n.style('opacity','1');}}
      });

      var cols={}; cy.nodes().forEach(function(n){var d=nodeDepth[n.data('aid')];if(d==null)d=99;if(!cols[d])cols[d]=[];cols[d].push(n);});
      var posMap={};
      // left: off-path均分多列(~12节点/列)
      var offAll=[]; cy.nodes().forEach(function(n){var d=nodeDepth[n.data('aid')];if(d==null)d=99;if(d<99&&!n.data('on_path'))offAll.push(n);});
      // C3: off-path 节点按邻居连通分量分组 (物理层聚类), 组内连续排布
      // ⚠️ S3 修复 (2026-08-27): nbt 是 renderGraph 局部变量, runLayout 作用域无定义
      // (4688 小包 offAll 空未触发; 中继 78 节点切换布局 ReferenceError 实测)
      var nbt=topoNbt||{};
      var offGroups=[], offSeen={};
      for(var oi=0;oi<offAll.length;oi++){
        var on=offAll[oi]; if(offSeen[on.id()]) continue;
        var comp=[], q=[on.id()]; offSeen[on.id()]=true;
        while(q.length){
          var cid=q.shift(), cn=cy.getElementById(cid); if(!cn||!cn.nonempty()) continue;
          comp.push(cn);
          var nbInfo=nbt[cid]||{};
          for(var nbi in nbInfo){var nid=''+nbi; if(!offSeen[nid]){var nn=cy.getElementById(nid);if(nn.nonempty()&&!nn.data('on_path')){offSeen[nid]=true;q.push(nid);}}}
          cn.connectedEdges('[edge_type="traffic"]').forEach(function(e){var oid=(e.source().id()===cid)?e.target().id():e.source().id();if(!offSeen[oid]){var nn2=cy.getElementById(oid);if(nn2.nonempty()&&!nn2.data('on_path')){offSeen[oid]=true;q.push(oid);}}});
        }
        if(comp.length) offGroups.push(comp);
      }
      var offOrdered=[]; for(var ogi=0;ogi<offGroups.length;ogi++){for(var ogj=0;ogj<offGroups[ogi].length;ogj++)offOrdered.push(offGroups[ogi][ogj]);}
      var offCols=Math.max(3,Math.ceil(offOrdered.length/12)); if(offCols<1)offCols=1;
      var offPerCol=Math.ceil(offOrdered.length/offCols);
      var offStartX=-(offCols+2)*200;
      for(var c=0;c<offCols;c++){var chunk=offOrdered.slice(c*offPerCol,(c+1)*offPerCol);var ch=Math.max(300,chunk.length*36);chunk.forEach(function(n,i){posMap[n.id()]={x:offStartX+c*200,y:-(ch/2)+(ch/(chunk.length+1))*(i+1)};});}
      // coordinator
      posMap['0']={x:-200,y:0};
      // right: path columns (depth 1..pathMax)
      var rColX=0;
      for(var d=1;d<=pathMax;d++){var nds2=cols[d];if(!nds2)continue;nds2=nds2.filter(function(n){return nodeDepth[n.data('aid')]!=null&&nodeDepth[n.data('aid')]<99;});var pNodes=nds2.filter(function(n){return n.data('on_path');});if(pNodes.length===0){rColX+=200;continue;}var ch2=Math.max(300,pNodes.length*48);pNodes.forEach(function(n,i){var y=-(ch2/2)+(ch2/(pNodes.length+1))*(i+1);posMap[n.id()]={x:rColX,y:y};});rColX+=200;}
      // depth>=99 compact grid far right
      var d99=cols[99]||[]; for(var oi=0;oi<d99.length;oi++){posMap[d99[oi].id()]={x:rColX+100+(oi%15)*28,y:-200+Math.floor(oi/15)*24};}
      cy.layout({name:'preset',positions:posMap,fit:true,padding:40}).run();
      // ⚠️ S3 修复: 删除引用 renderGraph 局部变量 userZoom/userPan 的失效行
      // (切换布局后 fit 全图, 无需保留缩放)
      document.getElementById('off-label').style.display='block';
      syncLayoutUI();
    }else{  // 自由 (力导)
      document.getElementById('off-label').style.display='none';
      // 清除放射模式的 per-node 标签覆盖 (text-halign/valign/margin) → 回落到样式表
      cy.nodes().forEach(function(n){n.style('display','element');n.style('opacity','1');n.style('background-color','');n.style('border-color','');n.style('width','');n.style('height','');n.style('text-opacity','');n.style('font-size','');n.removeClass('offpath');
        if(!n.data('is_badge'))n.removeStyle('text-halign text-valign text-margin-x text-margin-y');});
      cy.layout({name:'cose',animate:true,animationDuration:800,nodeRepulsion:function(n){return n.degree()>3?12000:6000},idealEdgeLength:function(e){return 80},gravity:20,numIter:2000}).run();
      syncLayoutUI();
    }
  }

  function highlightNode(aid){
    cy.elements().forEach(function(el){el.removeClass('highlight').removeClass('faded');});
    var target=cy.getElementById(''+aid);
    if(!target) return;
    target.addClass('highlight');
    // 找到该节点所在的所有路径, 高亮这些路径上的全部边
    var pathEdges=cy.edges('[edge_type="route"]').filter(function(e){
      var d=e.data();
      // 该节点的邻域边 (1-hop), 或同一条路径上所有的边
      return d.source===''+aid || d.target===''+aid;
    });
    var pathEdgeIds={};
    pathEdges.forEach(function(e){pathEdgeIds[e.id()]=true;});
    // 如果该节点有路径边, 把同路径的其他跳也加入
    cy.edges('[edge_type="route"]').forEach(function(e){
      if(pathEdgeIds[e.id()]) return;
      var d=e.data();
      // 检查该边是否和已高亮的路径边共享同一path_idx
      for(var pid in pathEdgeIds){
        var pe=cy.getElementById(pid);
        if(pe&&pe.data('path_idx')===d.path_idx){
          pathEdgeIds[e.id()]=true;
          break;
        }
      }
    });
    // 收集涉及的节点
    var keepNodes={}; keepNodes[''+aid]=true;
    for(var eid in pathEdgeIds){
      var pe=cy.getElementById(eid);
      if(pe){ keepNodes[pe.data('source')]=true; keepNodes[pe.data('target')]=true; }
    }
    // 应用
    var keepEdges={};
    for(var eid in pathEdgeIds) keepEdges[eid]=true;
    cy.nodes().forEach(function(n){if(!keepNodes[n.id()]) n.addClass('faded');else n.addClass('highlight');});
    cy.edges().forEach(function(e){if(!keepEdges[e.id()]) e.addClass('faded');else e.addClass('highlight');});
  }

  function clearHighlight(){
    hlNode=null;
    cy.elements().forEach(function(el){el.removeClass('highlight').removeClass('faded');});
  }

  // ═══ 路由路径链 ═══
  // U13 (08-26): 4 个 section 头部点击折叠/展开 + 超长列表尾部"展开全部"按钮
  // 折叠状态模块级保存, 数据刷新重绘后保留
  var MAX_ROWS=20;                       // 超长列表截断阈值
  var foldSec={down:false,up:false,probe:false,fail:false};    // false=展开
  var expandAll={down:false,up:false,probe:false,fail:false};  // false=截断前20条
  function renderRoutePaths(d){
    var panel=document.getElementById('bp-routes');
    var paths=d.route_paths||[];
    var probes=d.route_probes||[];
    var failures=d.route_failures||[];

    if(paths.length===0 && probes.length===0 && failures.length===0){
      panel.innerHTML='<p class="empty">未发现路由事件 (该网络无 Route Record/Request/Status 帧)</p>';return;
    }

    var sep='<div class="sep"></div>';
    var h='';

    // ── section 辅助: 可点击折叠头 + 明细容器 (超长自动截断 + 展开全部按钮) ──
    function secHead(sec,titleHtml){
      return '<div class="path-head fold-head" data-sec="'+sec+'" title="点击折叠/展开">'
        +'<span class="fold-arrow">'+(foldSec[sec]?'▸':'▾')+'</span>'+titleHtml+'</div>';
    }
    function secBody(sec,rows,rowsLen){
      var body;
      if(rowsLen>MAX_ROWS&&!expandAll[sec]){
        body=rows.slice(0,MAX_ROWS).join('')
          +'<div class="expand-all" data-sec="'+sec+'">... 展开全部 '+rowsLen+' 条 ▾</div>';
      }else if(rowsLen>MAX_ROWS){
        body=rows.join('')+'<div class="expand-all" data-sec="'+sec+'">▲ 收起至前 '+MAX_ROWS+' 条</div>';
      }else{
        body=rows.join('');
      }
      return '<div class="path-body" data-body="'+sec+'"'+(foldSec[sec]?' style="display:none"':'')+'>'+body+'</div>';
    }

    // ── 下行路径 (Source Route, U13: 芯科规范 relay 反转) ──
    if(paths.length>0){
      var downRows=[];
      for(var di=0;di<paths.length;di++){
        var dp=paths[di];
        var dl=[dp.dst].concat((dp.relays||[]).slice().reverse()).concat([dp.src]);
        var dlStr=dl.map(function(a){return '0x'+a.toString(16).toUpperCase().padStart(4,'0');}).join(' → ');
        downRows.push('<div class="path-row" data-pidx="'+di+'"><span class="path-idx">#'+(di+1)+'</span> '
          +'<span class="mono">'+dlStr+'</span> <span class="t-10 text-dim">(源路由 '+dp.hop_count+' 跳)</span></div>');
      }
      h+=secHead('down','<span class="text-info text-strong">↓ 下行 (Source Route)</span> '
        +'<span class="t-10 text-dim">协调器→设备, Route Record relay 反转 (芯科: concentrator 存反转列表)</span> '
        +'<b>'+downRows.length+'条</b>')
        +secBody('down',downRows,downRows.length);
    }
    // ── 上行路径 (Route Record) ──
    if(paths.length>0){
      var srcPaths={}; for(var i=0;i<paths.length;i++){var s=paths[i].src;if(!srcPaths[s])srcPaths[s]=[];srcPaths[s].push(paths[i]);}
      var changed=0; for(var k in srcPaths){if(srcPaths[k].length>1)changed++;}
      var upRows=[];
      for(var i=0;i<paths.length;i++){
        var p=paths[i];
        var icon=p.is_current?'●':'◌';
        var color=p.is_current?'#7c3aed':'#94a3b8';
        var ts0=new Date(p.first_ts*1000);ts0=String(ts0.getHours()).padStart(2,'0')+':'+String(ts0.getMinutes()).padStart(2,'0')+':'+String(ts0.getSeconds()).padStart(2,'0');
        var ts1=new Date(p.last_ts*1000);ts1=String(ts1.getHours()).padStart(2,'0')+':'+String(ts1.getMinutes()).padStart(2,'0')+':'+String(ts1.getSeconds()).padStart(2,'0');
        var dur=p.first_ts===p.last_ts?'':(' ~ '+ts1);
        upRows.push('<div class="path-row'+(p.is_current?' text-strong':'')+'" data-pidx="'+i+'" title=\"首帧:'+ts0+' 末帧:'+ts1+' 共'+p.frame_count+'帧\">'
          +'<span class="p-icon" style="color:'+color+'">'+icon+'</span>'
          +'<span style="color:'+color+'">'+p.path_str+'</span>'
          +'<span class="p-tag text-dim">'+p.hop_count+'跳 ×'+p.frame_count+'帧</span>'
          +'<span class="p-tag text-dim">'+ts0+dur+'</span>'
          +(p.is_current?'<span class="p-tag text-success text-strong">当前</span>':'<span class="p-tag text-dim">历史</span>')
          +'</div>');
      }
      h+=secHead('up','<span class="text-route text-strong">↑ 上行路径 (Route Record)</span> '
        +paths.length+'条 | '+Object.keys(srcPaths).length+'个设备'
        +(changed>0?' | <b class="text-amber">'+changed+'个发生过路由变更</b>':''))
        +'<div class="path-tip">●实线=当前路由 · ◌虚线=历史路由</div>'
        +secBody('up',upRows,upRows.length);
    }

    // ── 下行探测 (Route Request) ──
    if(probes.length>0){
      var probeRows=[];
      for(var i=0;i<probes.length;i++){
        var pp=probes[i];
        var ts0=new Date(pp.first_ts*1000);ts0=String(ts0.getHours()).padStart(2,'0')+':'+String(ts0.getMinutes()).padStart(2,'0')+':'+String(ts0.getSeconds()).padStart(2,'0');
        probeRows.push('<div class="path-row" title=\"radius='+pp.radius+' 共'+pp.count+'次\">'
          +'<span class="p-icon text-info">→</span>'
          +'<span class="text-info">'+pp.path_str+'</span>'
          +'<span class="p-tag text-dim">×'+pp.count+'次</span>'
          +'<span class="p-tag text-dim">'+ts0+'</span>'
          +'</div>');
      }
      h+=sep+secHead('probe','<span class="text-info text-strong">↓ 下行探测 (Route Request)</span> '
        +probes.length+'对')
        +secBody('probe',probeRows,probeRows.length);
    }

    // ── 下行失败 (Network Status) ──
    if(failures.length>0){
      var failRows=[];
      for(var i=0;i<failures.length;i++){
        var f=failures[i];
        var ts=new Date(f.timestamp*1000);ts=String(ts.getHours()).padStart(2,'0')+':'+String(ts.getMinutes()).padStart(2,'0')+':'+String(ts.getSeconds()).padStart(2,'0');
        failRows.push('<div class="path-row">'
          +'<span class="p-icon text-danger">✕</span>'
          +'<span class="text-danger">'+f.path_str+'</span>'
          +'<span class="p-tag text-danger">'+f.status_name+'</span>'
          +'<span class="p-tag text-dim">'+ts+'</span>'
          +'</div>');
      }
      h+=sep+secHead('fail','<span class="text-danger text-strong">✕ 下行失败 (Network Status)</span> '
        +failures.length+'处')
        +secBody('fail',failRows,failRows.length);
    }

    panel.innerHTML=h;

    // ── 折叠交互: 点击 section 头折叠/展开 (DOM 操作, 不重绘) ──
    panel.querySelectorAll('.fold-head').forEach(function(hd){
      hd.addEventListener('click',function(){
        var sec=hd.dataset.sec;
        foldSec[sec]=!foldSec[sec];
        hd.querySelector('.fold-arrow').textContent=foldSec[sec]?'▸':'▾';
        var body=panel.querySelector('[data-body="'+sec+'"]');
        if(body) body.style.display=foldSec[sec]?'none':'block';
      });
    });
    // ── 展开全部/收起: 重绘 (状态在模块变量, 保留折叠状态) ──
    panel.querySelectorAll('.expand-all').forEach(function(btn){
      btn.addEventListener('click',function(){
        expandAll[btn.dataset.sec]=!expandAll[btn.dataset.sec];
        renderRoutePaths(S.topo||topoData);
      });
    });

    // ── 路径行 ↔ 图联动: hover 高亮图上对应路径 (U7 优化) ──
    // ⚠️ S3 修复 (2026-08-27): U13 时刻游标重构后 route 边来自 link_snapshots 分段,
    // 不再带 path_idx (按 path_idx 匹配永不命中) — 改为按路径链节点对匹配
    function highlightPathOnGraph(idx){
      if(!cy) return;
      cy.elements().removeClass('path-hl');
      var rp=(S.topo||topoData).route_paths&&(S.topo||topoData).route_paths[idx];
      if(!rp) return;
      var chain=[rp.src].concat(rp.relays||[]).concat([rp.dst]);
      cy.edges('[edge_type="route"]').forEach(function(e){
        var a=parseInt(e.data('source')),b=parseInt(e.data('target'));
        for(var j=0;j<chain.length-1;j++){
          if((a===chain[j]&&b===chain[j+1])||(a===chain[j+1]&&b===chain[j])){e.addClass('path-hl');break;}
        }
      });
    }
    function clearPathHighlight(){ if(cy) cy.elements().removeClass('path-hl'); }
    document.querySelectorAll('#bp-routes .path-row[data-pidx]').forEach(function(row){
      var idx=parseInt(row.dataset.pidx);
      row.addEventListener('mouseenter',function(){highlightPathOnGraph(idx);});
      row.addEventListener('mouseleave',function(){clearPathHighlight();});
      // ⚠️ S3 (2026-08-28, 用户选择): 路径行点击 → 聚焦该路径源节点
      // (hover 只能看, 点击进聚焦看该节点链路变化)
      row.addEventListener('click',function(){
        var rp=(S.topo||topoData).route_paths&&(S.topo||topoData).route_paths[idx];
        if(rp&&S.topo&&S.topo.nodes.some(function(n){return n.aid===rp.src;})){
          enterFocus(rp.src);
        }
      });
    });
  }

  // ═══ 底部面板 Tab 切换 (层级树已移除 2026-08-05) ═══
  // ═══ U25: 底部面板 收起/展开 + 拖拽缩放 (扩大绘图区) ═══
  function bpSyncTog(){
    var bp=document.getElementById('bottom-panels'), b=document.getElementById('bp-tog');
    if(!bp||!b)return;
    var col=bp.classList.contains('bp-collapsed');
    b.textContent=col?'▴ 展开':'▾ 收起';
    b.title=col?'展开底部面板':'收起底部面板 (扩大绘图区)';
  }
  function bpApplyFit(){ if(cy){cy.resize();cy.fit(undefined,30);} }
  (function(){
    var bp=document.getElementById('bottom-panels'), tog=document.getElementById('bp-tog'), rz=document.getElementById('bp-resize');
    if(!bp)return;
    try{
      var h=localStorage.getItem('topoBpHeight');
      // ⚠️ 恢复高度上限 = 视口 45% (曾把面板拖到 457px → 绘图区只剩 360px, fit 缩到 0.70 → 字号 6px)
      if(h&&parseFloat(h)>40){
        var hv=Math.min(parseFloat(h), Math.round(window.innerHeight*0.45));
        bp.style.height=hv+'px'; bp.style.maxHeight=hv+'px';
      }
      if(localStorage.getItem('topoBpCollapsed')==='1')bp.classList.add('bp-collapsed');
    }catch(e){}
    bpSyncTog();
    if(tog)tog.addEventListener('click',function(){
      bp.classList.toggle('bp-collapsed');
      if(bp.classList.contains('bp-collapsed')){
        bp.dataset.prevH=bp.style.height||''; bp.style.height=''; bp.style.maxHeight='';
      }else if(bp.dataset.prevH){ bp.style.height=bp.dataset.prevH; bp.style.maxHeight=bp.dataset.prevH; }
      bpSyncTog();
      try{localStorage.setItem('topoBpCollapsed',bp.classList.contains('bp-collapsed')?'1':'0');}catch(e){}
      bpApplyFit();
    });
    if(rz){
      var drag=false, y0=0, h0=0;
      rz.addEventListener('pointerdown',function(e){
        drag=true; y0=e.clientY; h0=bp.getBoundingClientRect().height;
        if(bp.classList.contains('bp-collapsed')){bp.classList.remove('bp-collapsed');bpSyncTog();}
        try{rz.setPointerCapture(e.pointerId);}catch(err){}
        e.preventDefault();
      });
      rz.addEventListener('pointermove',function(e){
        if(!drag)return;
        var hh=Math.max(40,Math.min(window.innerHeight*0.72,h0-(e.clientY-y0)));
        bp.style.height=hh+'px'; bp.style.maxHeight=hh+'px';
        if(cy)cy.resize();   // 拖动中实时重算画布 (fit 放松手时, 避免抖动)
      });
      var endDrag=function(){
        if(!drag)return; drag=false;
        try{localStorage.setItem('topoBpHeight',String(Math.round(bp.getBoundingClientRect().height)));}catch(e){}
        bpApplyFit();
      };
      rz.addEventListener('pointerup',endDrag);
      rz.addEventListener('pointercancel',endDrag);
    }
  })();

  window.togBpTab=function(bp,btn){
    // U25: 收起状态下点 tab → 自动展开 (否则点了没反应)
    var bpc=document.getElementById('bottom-panels');
    if(bpc&&bpc.classList.contains('bp-collapsed')){
      bpc.classList.remove('bp-collapsed'); bpSyncTog();
      try{localStorage.setItem('topoBpCollapsed','0');}catch(e){}
      bpApplyFit();
    }
    document.querySelectorAll('.bp-tab').forEach(function(b){b.classList.remove('on');b.style.borderBottomColor='transparent'});
    if(btn){btn.classList.add('on');btn.style.borderBottomColor='#3b82f6';}
    document.getElementById('bp-routes').style.display=bp==='routes'?'block':'none';
    document.getElementById('bp-history').style.display=bp==='history'?'block':'none';
    document.getElementById('bp-neighbors').style.display=bp==='neighbors'?'block':'none';
    if(bp==='history') renderHistoryPanel();
    if(bp==='neighbors') renderNeighborPanel();
  };

  // ═══ 链路历史面板 (U13: 选节点 → 链路变化时间轴 → 点段看当时链路) ═══
  var histAid=null, histSegs=null;
  function fmtTsH(ts){
    var d=new Date(ts*1000);
    return d.getHours().toString().padStart(2,'0')+':'+d.getMinutes().toString().padStart(2,'0')+':'+d.getSeconds().toString().padStart(2,'0');
  }
  function renderHistoryPanel(){
    var panel=document.getElementById('bp-history');
    var ns=S.topo?S.topo.nodes:[];
    // 有链路证据的节点 (parent 或 downlink 或 RR 源)
    var candidates=ns.filter(function(n){
      return (n.parent!=null)||(n.downlink&&n.downlink.length)||(n.aid===0);
    });
    var h='<div class="t-11 mb-1">选择节点查看链路变化时间轴 (RR 路径切换 / poll 父变更):</div>'
      +'<select id="hist-sel" class="mono t-11">';
    candidates.forEach(function(n){
      h+='<option value="'+n.aid+'">0x'+n.aid.toString(16).toUpperCase().padStart(4,'0')+(n.model_id?' '+n.model_id:'')+'</option>';
    });
    h+='</select><span id="hist-info" class="t-10 text-muted" style="margin-left:8px"></span>';
    h+='<div id="hist-timeline" class="mt-1"></div>';
    panel.innerHTML=h;
    var sel=document.getElementById('hist-sel');
    if(histAid!=null&&candidates.some(function(n){return n.aid===histAid;}))sel.value=''+histAid;
    sel.addEventListener('change',function(){histAid=parseInt(this.value);loadHist();});
    // ⚠️ S3 修复: 首次打开 histAid=null → 请求 aid=null → 422 假象 "0 段链路证据"
    if(histAid==null)histAid=parseInt(sel.value);
    if(sel.value)loadHist();
  }
  // ⚠️ S3 (2026-08-28, 用户选择): 链路历史面板滑块指针跟随 (主滑块拖动)
  function updateHistCursor(){
    var cur=document.getElementById('hist-cur');
    if(!cur||!histSegs||!histSegs.length)return;
    // S3 修复: 指针 = curT 抓包全局位置 (与主滑块同步, 曾按证据范围指针先到底)
    var spanAll=Math.max((tsEnd-tsStart),1);
    cur.style.left=Math.min(100,Math.max(0,(curT-tsStart)/spanAll*100))+'%';
  }
  function loadHist(){
    var info=document.getElementById('hist-info');
    var tl=document.getElementById('hist-timeline');
    if(!info||!tl)return;
    info.textContent='加载中...';
    var params=[];
    if(S.topoPan)params.push('pan='+S.topoPan);
    if(S.topoT0!=null)params.push('time_start='+S.topoT0);
    if(S.topoT1!=null)params.push('time_end='+S.topoT1);
    A.get('/api/topology/link-history?aid='+histAid+(params.length?'&'+params.join('&'):'')).then(function(d){
      if(!window.__rtAlive(myGen)) return;   // R6: 已切走 → 丢弃
      histSegs=d.segments||[];
      info.textContent=d.error||(histSegs.length+' 段链路证据');
      if(!histSegs.length){tl.innerHTML='<p class="empty">无链路证据帧</p>';return;}
      // S3 修复: 色块 absolute 定位 (抓包坐标系, 与滑块指针一致)
      var spanAll=Math.max((tsEnd-tsStart),1);
      var h='<div class="hist-bar">';
      for(var i=0;i<histSegs.length;i++){
        var s=histSegs[i];
        var color=s.kind==='parent'?'#0ea5e9':PATH_COLORS[i%PATH_COLORS.length];
        var left=Math.max(0,((s.t0-tsStart)/spanAll*100));
        var w=Math.max(4,Math.min(100-left,((s.t1-s.t0)/spanAll*100)));
        h+='<div class="hist-seg" data-i="'+i+'" title="'+fmtTsH(s.t0)+'~'+fmtTsH(s.t1)+' '+s.path_str
          +'" style="left:'+left+'%;width:'+w+'%;background:'+color+'"></div>';
      }
      // ⚠️ S3 (2026-08-28, 用户选择): 滑块指针联动 — 主滑块拖动时指针跟随
      // (浅色面板背景用蓝色指针, 深色聚焦横幅用白色 — 独立样式)
      h+='<div id="hist-cur" class="hist-cur"></div></div>'
        +'<div class="hist-legend t-10 text-muted">色块=链路稳定段 · 悬停看路径 · 点击高亮当时链路 · 拖动主滑块看指针</div>'
        +'<div id="hist-detail" class="t-11 mt-1"></div>';
      tl.innerHTML=h;
      updateHistCursor();
      tl.querySelectorAll('.hist-seg').forEach(function(b){
        b.addEventListener('click',function(){
          var i=parseInt(this.dataset.i);var s=histSegs[i];
          // 高亮该段路径边
          cy.edges().removeClass('hist-hl');
          if(s.kind==='route'&&s.relays){
            var chain=[histAid].concat(s.relays).concat([s.dst]);
            cy.edges().forEach(function(e){
              var a=parseInt(e.data('source')),b=parseInt(e.data('target'));
              for(var j=0;j<chain.length-1;j++){
                if((a===chain[j]&&b===chain[j+1])||(a===chain[j+1]&&b===chain[j])){e.addClass('hist-hl');break;}
              }
            });
          }
          // S3-重构: parent 段标注证据类型 (poll/assoc/down/rr)
          var evLabel=s.kind==='parent'
            ?('父链路 ('+({poll:'poll轮询',assoc:'入网关联',down:'下行源路由'}[s.evidence]||'路由下一跳')+'):')
            :'上行路径: ';
          document.getElementById('hist-detail').innerHTML='<b>'+fmtTsH(s.t0)+' ~ '+fmtTsH(s.t1)+'</b> '
            +evLabel+'<span class="mono">'+s.path_str+'</span>'
            +(s.kind==='route'&&s.relays.length?' <span class="t-10 text-dim">'+((s.t1-s.t0)+'s 稳定')+'</span>':'');
        });
      });
    }).catch(function(e){
      info.textContent='加载失败';
      tl.innerHTML='<p class="text-danger">'+e.message+'</p>';
    });
  }

  // ═══ 邻居关系面板 ═══
  function renderNeighborPanel(){
    var panel=document.getElementById('bp-neighbors');
    var d=S.topo; if(!d){panel.innerHTML='<p class="text-dim">无拓扑数据</p>';return;}
    var nbt=d.neighbor_tables||{};
    if(Object.keys(nbt).length===0){panel.innerHTML='<p class="empty">无 Link Status 数据</p>';return;}
    // Build device dropdown sorted by neighbor count
    var devList=[]; for(var devStr in nbt){devList.push({aid:parseInt(devStr), count:Object.keys(nbt[devStr]).length});}
    devList.sort(function(a,b){return b.count-a.count;});
    var h='<div class="row">'
      +'<span class="t-11 text-strong">设备:</span>'
      +'<select id="nb-dev-sel" class="mono t-11 w-180" onchange="showNbTable()">'
      +'<option value="">-- 选择设备 ('+devList.length+' 个有LS) --</option>';
    for(var i=0;i<devList.length;i++){
      h+='<option value="'+devList[i].aid+'">0x'+devList[i].aid.toString(16).toUpperCase().padStart(4,'0')+' ('+devList[i].count+' 邻居)</option>';
    }
    h+='</select><span class="t-10 text-muted">共 '+devList.length+' 设备有Link Status数据</span></div>';
    h+='<div id="nb-detail" class="t-11 scroll-y"></div>';
    panel.innerHTML=h;
    // Global function to show neighbor detail
    // ⚠️ S3 (2026-08-28, 用户选择): 不对称标记列 + 质量色带 (单元格浅底色)
    window.showNbTable=function(){
      var v=document.getElementById('nb-dev-sel').value;
      var detail=document.getElementById('nb-detail');
      if(v===''){detail.innerHTML='';return;}   // 未选择; 注意不能用 !aid (协调器 aid=0 会被误过滤)
      var aid=parseInt(v);
      if(!nbt[aid]){detail.innerHTML='';return;}
      var nbs=nbt[aid]; var nbKeys=Object.keys(nbs);
      if(nbKeys.length===0){detail.innerHTML='<p class="text-dim">该设备无邻居记录</p>';return;}
      // 不对称映射 (S.topo.asymmetric_links: 非 OK 的级别)
      var asymMap={};
      var alist=(d&&d.asymmetric_links)||[];
      for(var ai=0;ai<alist.length;ai++){
        var al=alist[ai];
        asymMap[Math.min(al.a,al.b)+'-'+Math.max(al.a,al.b)]=al.level;
      }
      var th='<table class="tbl"><tr><th>邻居</th><th>In</th><th>Out</th><th>不对称</th><th>最后更新</th><th>次数</th></tr>';
      nbKeys.sort(function(a,b){return (nbs[b].out_cost||0)-(nbs[a].out_cost||0);});
      for(var i=0;i<nbKeys.length;i++){
        var nb=nbs[nbKeys[i]]; var addr=parseInt(nbKeys[i]);
        var ic=nb.in_cost||0; var oc=nb.out_cost||0;
        var icColor=ic<=1?'#16a34a':ic<=3?'#d97706':'#dc2626';
        var ocColor=oc<=1?'#16a34a':oc<=3?'#d97706':'#dc2626';
        var lv=asymMap[Math.min(aid,addr)+'-'+Math.max(aid,addr)];
        var asymCell = !lv||lv==='OK'
          ?'<td class="t-10 text-dim">-</td>'
          :'<td class="text-strong" style="color:'+(lv==='WEAK'?'#d97706':'#dc2626')+'">'+(lv==='WEAK'?'⚠':'✕')+' '+lv+'</td>';
        var ts=new Date((nb.last_seen_ts||0)*1000);ts=String(ts.getHours()).padStart(2,'0')+':'+String(ts.getMinutes()).padStart(2,'0')+':'+String(ts.getSeconds()).padStart(2,'0');
        th+='<tr onclick="S.topoAddr=\'0x'+addr.toString(16).toUpperCase().padStart(4,'0')+'\';S.topoT0=null;S.topoT1=null;location.hash=\'tl\'">'
          +'<td>0x'+addr.toString(16).toUpperCase().padStart(4,'0')+'</td>'
          // 质量色带: 文字色 + 13% 浅底色 (用户选择: 颜色更明显)
          +'<td class="text-strong" style="color:'+icColor+';background:'+icColor+'22">'+ic+'</td>'
          +'<td class="text-strong" style="color:'+ocColor+';background:'+ocColor+'22">'+oc+'</td>'
          +asymCell
          +'<td class="t-10 text-dim">'+ts+'</td>'
          +'<td class="t-10">'+nb.count+'</td></tr>';
      }
      th+='</table>';
      detail.innerHTML=th;
    };
  }

  // ═══ 侧边栏折叠 ═══
  document.getElementById('tside-tog').addEventListener('click',function(){
    var side=document.getElementById('tside');
    if(side.style.width==='0px'){side.style.width='340px';side.style.overflow='';this.textContent='◀ 折叠';}
    else{side.style.width='0px';side.style.overflow='hidden';this.textContent='▶';}
  });

  // ═══ 地址定位 (taddr): 输入地址 → 图上定位高亮 (U7 修复死控件) ═══
  function locateAddr(){
    var av=document.getElementById('taddr').value.trim();
    if(!av||!cy) return;
    var aid=parseInt(av,16);
    if(isNaN(aid)){document.getElementById('taddr').title='无效地址 (hex)';return;}
    // U21: 目标是被聚合的终端 → 先展开所在簇 (否则找不到元素)
    if(ensureClusterVisible(aid)&&S.topo)renderGraph(S.topo);
    var n=cy.getElementById(''+aid);
    if(n&&n.nonempty()){
      S.topoAddr='0x'+aid.toString(16).toUpperCase().padStart(4,'0');
      clearHighlight();
      highlightNode(aid);
      cy.animate({center:{eles:n},zoom:Math.max(cy.zoom(),1.5)},{duration:300});
      document.getElementById('taddr').title='';
    }else{
      document.getElementById('taddr').title='节点不在当前图 (可能被 PAN 过滤/无链路证据)';
    }
  }
  document.getElementById('taddr').addEventListener('keydown',function(e){if(e.key==='Enter')locateAddr();});

  // ═══ S3 (2026-08-28, 用户反馈): 节点过滤手段 — 侧栏节点搜索 + 🎯 聚焦按钮 ═══
  var tsearchInput=document.getElementById('tsearch');
  function renderSearchList(){
    var list=document.getElementById('tsearch-list');
    if(!list)return;
    var q=(tsearchInput.value||'').trim().toLowerCase();
    var ns=(S.topo&&S.topo.nodes)||[];
    if(!q){list.innerHTML='<div class="t-10 text-dim">输入地址/型号/厂商过滤 (点击聚焦)</div>';return;}
    var hits=[];
    for(var i=0;i<ns.length;i++){
      var n=ns[i];
      var lbl='0x'+n.aid.toString(16).toUpperCase().padStart(4,'0');
      var model=n.model_id||'', mf=n.manufacturer_name||'';
      if(lbl.toLowerCase().indexOf(q)>=0||model.toLowerCase().indexOf(q)>=0
         ||(mf&&mf.toLowerCase().indexOf(q)>=0))hits.push(n);
    }
    if(!hits.length){list.innerHTML='<div class="t-10 text-dim">无匹配节点</div>';return;}
    var h='';
    for(var i=0;i<Math.min(hits.length,30);i++){
      var n=hits[i];
      var lbl='0x'+n.aid.toString(16).toUpperCase().padStart(4,'0');
      h+='<div class="tsearch-item" data-aid="'+n.aid+'">'
        +'<span class="mono t-11">'+lbl+'</span>'
        +(n.model_id?' <span class="t-10 text-dim">'+n.model_id+'</span>':'')
        +(n.manufacturer_name?' <span class="t-10 text-dim">'+n.manufacturer_name+'</span>':'')
        +'</div>';
    }
    list.innerHTML=h;
    list.querySelectorAll('.tsearch-item').forEach(function(it){
      it.addEventListener('click',function(){enterFocus(parseInt(this.dataset.aid));});
    });
  }
  if(tsearchInput){tsearchInput.addEventListener('input',renderSearchList);renderSearchList();}
  document.getElementById('tfocus').addEventListener('click',function(){
    var av=document.getElementById('taddr').value.trim();
    if(!av){document.getElementById('taddr').title='先输入节点地址 (hex)';return;}
    var aid=parseInt(av.replace(/^0x/i,''),16);
    if(isNaN(aid)){document.getElementById('taddr').title='无效地址 (hex)';return;}
    var ns=(S.topo&&S.topo.nodes)||[];
    var found=false;
    for(var i=0;i<ns.length;i++){if(ns[i].aid===aid){found=true;break;}}
    if(!found){document.getElementById('taddr').title='节点不在当前图';return;}
    enterFocus(aid);
  });

  // ═══ 按钮事件 ═══
  document.getElementById('tgo').addEventListener('click',function(){
    var av=document.getElementById('taddr').value.trim();
    if(av){locateAddr();return;}   // 有地址 → 定位 (nodes 页跳转也走这里)
    var pv=document.getElementById('tpan').value.trim();S.topoPan=pv||null;
    loadData(pv,function(d){try{renderGraph(d);}catch(e){} try{renderRoutePaths(d);}catch(e){}});
  });
  document.getElementById('trst').addEventListener('click',function(){
    document.getElementById('tpan').value='';document.getElementById('taddr').value='';
    S.topoPan=null;S.topoAddr=null;S.topoT0=null;S.topoT1=null;hlNode=null;  // ⚠️ S3: 时间窗状态一并清 (残留影响后续跳时间线带旧窗)
    // ⚠️ U13-B 修复 (用户反馈 08-25): 重置必须退出聚焦模式 + 恢复全部时间窗,
    // 否则 focusAid 残留 → 重置后仍只显示聚焦链路链节点
    focusAid=null;
    var fb=document.getElementById('focus-bar');if(fb)fb.style.display='none';
    var slR=document.getElementById('tsl');if(slR)slR.value=500;
    curT=sliderToTs(500);
    slideMode=false;  // S3-重构: 重置恢复全貌模式
    updateTimeLabel();
    loadData('',function(d){try{renderGraph(d);}catch(e){} try{renderRoutePaths(d);}catch(e){} try{clearHighlight();}catch(e){}});
  });
  // ═══ 图例浮层 (C1) ═══
  document.getElementById('tlegend').addEventListener('click',function(e){
    e.stopPropagation();
    document.getElementById('legend-pop').classList.toggle('hidden');
  });
  document.addEventListener('click',function(){var p=document.getElementById('legend-pop');if(p&&!p.classList.contains('hidden'))p.classList.add('hidden');});

  document.getElementById('tfit').addEventListener('click',function(){if(cy){cy.zoom(1);cy.pan({x:0,y:0});cy.fit(undefined,30);}});
  // U21: 布局三档切换 — 不丢过滤/时刻游标状态; 切换后 fit 视野
  // (放射/列式有"聚合/展开"差异 → 需重建元素集, 故走 renderGraph; 自由再跑力导)
  document.getElementById('tlaymode').addEventListener('change',function(){
    curLayout=parseInt(this.value,10);
    if(!isFinite(curLayout))curLayout=LAY_RADIAL;
    if(!cy)return;
    if(S.topo)renderGraph(S.topo);
    if(curLayout===LAY_FORCE){ runLayout(); setTimeout(function(){if(cy)cy.fit(undefined,30);},900); }
    else setTimeout(function(){if(cy)cy.fit(undefined,30);},60);
  });
  // U21: 手动聚合开关 (用户裁定 2026-09-21) — 小网络想只看"路由骨架 + ×N 徽章"时打开;
  // 非放射布局下点击 → 顺带切回放射 (聚合只在放射生效)
  document.getElementById('tagg').addEventListener('click',function(){
    forceAgg=!forceAgg;
    if(curLayout!==LAY_RADIAL){curLayout=LAY_RADIAL;var sel=document.getElementById('tlaymode');if(sel)sel.value='0';}
    if(S.topo)renderGraph(S.topo);
    syncLayoutUI();
    setTimeout(function(){if(cy)cy.fit(undefined,30);},80);
  });
  // ⚠️ S3 交互重构 (用户选择): 删 thl-clear (单击 toggle 已能清高亮) + tshow-all (待定区标签已标注)
  // ⚠️ S3 交互重构: 视图组收纳 (⋯ 视图 展开/收起 适应/层次/图例)
  document.getElementById('tviews').addEventListener('click',function(){
    var g=document.getElementById('tview-group');
    if(!g)return;
    var show=g.style.display!=='inline-flex';
    g.style.display=show?'inline-flex':'none';
    this.classList.toggle('on',show);
  });
  // ⚠️ S3 交互重构 (用户选择): tgo 文案动态化 — 地址→定位 / PAN→筛PAN / 空→全量
  function updateTgoLabel(){
    var b=document.getElementById('tgo');
    if(!b)return;
    var a=document.getElementById('taddr').value.trim();
    var p=document.getElementById('tpan').value.trim();
    b.textContent=a?'🔍 定位':(p?'🔍 筛PAN':'🔍 全量');
    b.title=a?'定位并高亮该地址节点':'PAN 过滤 ('+(p||'全部')+')';
  }
  document.getElementById('taddr').addEventListener('input',updateTgoLabel);
  document.getElementById('tpan').addEventListener('input',updateTgoLabel);
  updateTgoLabel();

  // ═══ 时间滑块 (时刻游标, U13 2026-08-25 重构: 单滑块 = 时刻, 无窗口档位) ═══
  // ⚠️ S3 清理 (2026-08-27): 删除 twin-size 档位时代死代码
  // (getWinSize/getTimeWindow/updateTimeScale/applyTimeFilter/showPreviewMask/
  //  hidePreviewMask/stepWindow/setWindowFromSize — twin-size 元素已删, 调用即 TypeError)
  function fmtTs(ts){var d=new Date(ts*1000);return d.getHours().toString().padStart(2,'0')+':'+d.getMinutes().toString().padStart(2,'0')+':'+d.getSeconds().toString().padStart(2,'0');}
  function sliderToTs(val){return tsStart+(tsEnd-tsStart)*(val/1000);}
  function tsToSlider(ts){return Math.round((ts-tsStart)/(tsEnd-tsStart)*1000);}

  function updateTimeLabel(){
    // U13 时刻游标: 显示当前时刻
    var el=document.getElementById('ttime-label');
    if(el&&curT!=null) el.textContent=fmtTs(curT);
    // ⚠️ S3 交互重构 (用户选择): 刻度条当前时刻指针
    var cs=document.getElementById('ts-cursor');
    if(cs&&tsEnd>tsStart&&curT!=null){
      cs.style.left=Math.min(100,Math.max(0,(curT-tsStart)/(tsEnd-tsStart)*100))+'%';
    }
  }

  // ⚠️ U13 时刻游标 (2026-08-25 重构): 滑块 = 时刻, 拖动实时本地重渲染 (不请求后端)
  window.onTimeSlide=function(){
    slideMode=true;  // S3-重构: 用户拖动 = 时刻视图 (30s 证据窗, 默认恢复全貌)
    var v=parseInt(document.getElementById('tsl').value);
    curT=sliderToTs(v);
    updateTimeLabel();
    updateFocusHist();  // S3-C: 聚焦时间轴指针跟随
    updateHistCursor(); // S3: 链路历史面板指针跟随
    clearTimeout(tSliderTO);
    tSliderTO=setTimeout(function(){ if(S.topo) renderGraph(S.topo); },120);
  };
  window.onTimeSlideEnd=function(){
    clearTimeout(tSliderTO);
    updateFocusHist();
    updateHistCursor();
    if(S.topo) renderGraph(S.topo);
  };


  // S.topoT0/T1 → 绝对时间戳: 兼容数字 (拓扑滑块) / "HH:MM:SS" 字符串 (时间线保存)
  // ⚠️ P2 修复: 此前字符串直接赋给 tsStart → 数值运算 NaN, 且 tsStart/tsEnd 被覆盖破坏滑块比例
  function topoTs(v, baseTs){
    if(v==null)return null;
    if(typeof v==='number')return v;
    var parts=String(v).split(':');
    if(parts.length<2||!baseTs)return null;
    var h=parseInt(parts[0]),m=parseInt(parts[1]),s=parseInt(parts[2])||0;
    if(isNaN(h)||isNaN(m))return null;
    var d=new Date(baseTs*1000);
    // 时区修复 (08-13): 输入为本地时间 → 本地 Date 构建 (曾 Date.UTC 偏 8h)
    return new Date(d.getFullYear(),d.getMonth(),d.getDate(),h,m,s).getTime()/1000;
  }

  // 时间线时间窗口 → 拓扑窗口 UI (档位 + 滑块中心 + 标签)
  function syncWinFromTimeline(){
    if(tlT0==null||tlT1==null)return;
    var ws=tlT1-tlT0;
    if(ws<=0)return;
    var sel=document.getElementById('twin-size');
    if(sel){
      var opts=[30,60,120,300];
      var best=opts[0];
      for(var oi=1;oi<opts.length;oi++){if(Math.abs(opts[oi]-ws)<Math.abs(best-ws))best=opts[oi];}
      sel.value=String(best);
    }
    tCenter=(tlT0+tlT1)/2;
    var sl=document.getElementById('tsl');
    if(sl)sl.value=tsToSlider(tCenter);
    updateTimeLabel();
  }

  // 获取抓包时间范围 + 时间线过滤窗口同步 (P2)
  var tlT0=null, tlT1=null;

  // R5 (2026-12-01): 时间窗/滑块状态恢复 — 缓存路径不发 /api/import/status, 也要把
  // 时间窗(S.topoT0/T1)与时刻滑块(curT)对齐, 否则滑块停在初始 500 但图用旧 curT。
  function applyWindowState(){
    // R5: PAN 输入框回填 — 工具栏的 tpan 是新建的空 input, 但缓存的数据可能是某个 PAN 过滤后的;
    // 不回填会出现"显示 7 节点 / 主PAN 0x237F, 但 PAN 输入框空着"的不一致
    var pEl=document.getElementById('tpan');
    if(pEl&&!pEl.value&&S.topoPan)pEl.value=S.topoPan;
    var t0n=topoTs(S.topoT0, tsStart), t1n=topoTs(S.topoT1, tsStart);
    if(t0n!=null&&t1n!=null&&t1n>t0n){tlT0=t0n;tlT1=t1n;}
    else if(t0n!=null){tlT0=t0n;}
    syncWinFromTimeline();
    if(tlT0==null&&curT!=null&&tsEnd>tsStart){
      var slW=document.getElementById('tsl'); if(slW)slW.value=tsToSlider(curT);
    }
    updateTimeLabel();
  }

  // R5: 缓存命中 = 数据存在 + 没被清空 + 过滤条件(素材/PAN/时间窗)与上次加载完全一致。
  // S.topo===topoData 同时防"清空数据" (import.js 清空时把 S.topo 置 null) 和
  // "S.topo 被别的端点以旧结构写过" 两种污染。
  function topoCacheHit(panVal){
    return !!(topoData&&topoCacheKey) && S.topo===topoData && topoCacheKey===curTopoKey(panVal);
  }

  var initPan=S.topoPan||'';
  if(topoCacheHit(initPan)){
    // ═══ 条件未变: 同步重画 (不发请求 / 不出遮罩) ═══
    // U21 聚合展开状态 expandedClusters 故意**不清** — 用户切走前展开的簇, 切回来保持原样。
    applyWindowState();
    try{renderGraph(topoData);}catch(e){console.error('renderGraph(cache) error:',e);}
    try{renderSidebar(topoData);}catch(e){console.error('renderSidebar(cache) error:',e);}
    try{renderRoutePaths(topoData);}catch(e){console.error('renderRoutePaths(cache) error:',e);}
    // U21: 跳转定位到被聚合的终端 → 先展开其所在簇再高亮
    try{if(S.topoAddr&&cy){var aidC=parseInt(S.topoAddr,16);
      if(ensureClusterVisible(aidC))renderGraph(topoData);
      highlightNode(aidC);}}catch(e){}
  }else{
    // ═══ 首次进入 / 素材变了 / 换 PAN / 清空: 先亮遮罩, 再请求 ═══
    // R5: showTopoLoading 必须在任何 await **之前** — 原实现里它在 status 回调内,
    // 后端被 1.3s 的 /api/topology/graph 堵住时遮罩一直是 hidden → 用户看到的就是纯白。
    showTopoLoading();
    A.get('/api/import/status').then(function(s){
      if(!window.__rtAlive(myGen)){   // R6: 已切走 → 丢弃 (否则会继续发 events 请求)
        if(topoLoadTimer){clearInterval(topoLoadTimer);topoLoadTimer=null;}   // 遮罩计时器防泄漏
        return;
      }
      dataTotal=s.total||0;
      tsStart=s.ts_start;tsEnd=s.ts_end;  // tsStart/tsEnd 始终 = 抓包范围 (滑块比例/刻度条基准)
      if(curT==null)curT=tsStart+(tsEnd-tsStart)/2;  // U13 时刻游标初始 = 中点
      // R5: 把当前素材指纹登记进数据令牌 — 拓扑页可能是第一个知道"现在是什么数据"的页面
      // (用户直接刷新在 #topo 时, sr() 从未跑过)。与 sr()/tick() 共用同一指纹口径。
      markDataVersion(s.total, s.nodes);
      topoCacheKey=null;   // 令牌变了 → 本次必重新请求, 请求回来后写入新键
      applyWindowState();

      // ═══ 初始加载 (U13 时刻游标: 全量加载含 link_snapshots, 拖动游标本地过滤) ═══
      loadData(initPan,function(d){
        try{renderGraph(d);}catch(e){console.error(e);}
        try{renderRoutePaths(d);}catch(e){console.error(e);}
        // U21: 跳转定位到被聚合的终端 → 先展开其所在簇再高亮
        try{if(S.topoAddr&&cy){var aid=parseInt(S.topoAddr,16);
          if(ensureClusterVisible(aid))renderGraph(S.topo);
          highlightNode(aid);}}catch(e){}
      });
    }).catch(function(e){
      // R5: status 请求失败也要收掉遮罩, 否则页面永远卡在加载态
      console.error('topo init status error:',e);
      if(!window.__rtAlive(myGen)){   // R6: 已切走 → 不再碰 DOM (遮罩随页面已销毁)
        if(topoLoadTimer){clearInterval(topoLoadTimer);topoLoadTimer=null;}
        return;
      }
      try{document.getElementById('tinfo').textContent='数据加载失败';}catch(_){}
      hideTopoLoading();
    });
  }
});
