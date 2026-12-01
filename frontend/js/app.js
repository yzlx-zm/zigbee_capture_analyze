// app.js — 路由引擎 + 模块引导
// <script type="module" src="js/app.js"> 加载, 其他页面模块后续追加
// ⚠️ state.js 的版本号规则 (2026-12-01 R5 修正): **所有** import 它的模块必须用**同一个**
// ?v= — 只给部分模块加版本号会让浏览器把 './state.js?v=a' 和 './state.js' 当两个模块
// → 双 S 实例 (2026-08-25 踩过: window.S 与页面模块 S 不同步, 跨模块状态全失效)。
// 但完全不加版本号也不行: state.js 改动会被浏览器启发式缓存吃掉 (R5 实测旧文件仍在用,
// 导致 1.3s 的旧请求复现)。改 state.js 时, 7 个 import 处统一递增。
import { S, A, sb, fmtTs, sr, setProg, doPI } from './state.js?v=20261201b';

// ── Re-expose to window for backwards-compat with remaining inline reg() callbacks ──
// (逐步迁移各页面模块后删除)
window.S = S; window.A = A; window.sb = sb; window.fmtTs = fmtTs;
window.sr = sr; window.setProg = setProg; window.doPI = doPI;

// ── 页面模块静态导入 (确保所有 reg() 在 rt() 前完成) ──
import './topo.js?v=20261201b';  // R6: 拓扑页异步回调加路由代际守卫; 改版递增
import './import.js?v=20261201b';  // R6: 导入页异步回调加路由代际守卫; 改版递增
import './timeline.js?v=20261201b';  // R6: 报文页异步回调加路由代际守卫; 改版递增
import './nodes.js?v=20261201b';  // R6: 节点页异步回调加路由代际守卫; 改版递增
import './diag.js?v=20261201b';  // R6: 诊断页异步回调加路由代际守卫 (P0 串味修复); 改版递增
import './ai.js?v=20261201b';  // R6: 跟随 state.js 版本号统一; 改版递增

// ── 初始路由 ──
if (window.rt) window.rt();

// ── 状态栏初始化 (module 内执行, window.A 已暴露) ──
// T2 (2026-08-29): 版本号显示 — ⚠️ 修复: 无包时也显示 (曾只有 total>0 才更新 sb,
// 空数据实例顶栏无版本号, 打包产物实测发现)
A.get('/api/version').then(function(v){
  var ver = (v && v.version) ? (' v' + v.version) : '';
  window.__VER = ver;
  A.get('/api/import/status').then(function(s){
    if (s.total) sb(s.total + '包 | ' + s.nodes + '节点' + ver);
    else if (ver) sb('就绪' + ver);
  }).catch(function(){ if (ver) sb('就绪' + ver); });
}).catch(function(){ window.__VER = ''; });

// ── 后端重启按钮 (U11 用户需求: 导入卡死时的网页可触重启) ──
var _sbRestart=document.getElementById('sb-restart');
if(_sbRestart){
  _sbRestart.addEventListener('click',function(){
    if(!confirm('重启后端? 约 3 秒后可用, 当前导入进度将丢失'))return;
    fetch('/api/system/restart',{method:'POST'}).then(function(r){return r.json();}).then(function(d){
      if(d&&d.ok){
        sb('⟳ 后端重启中...');
        var n=0;
        var t=setInterval(function(){
          n++;
          if(n>30){clearInterval(t);sb('❌ 重启超时, 请手动重启');return;}
          fetch('/api/import/status').then(function(){clearInterval(t);location.reload();})
            .catch(function(){sb('⟳ 重启中 ('+n*2+'s)...');});
        },2000);
      }else{
        sb('❌ '+(d&&d.error||'重启失败'));
      }
    }).catch(function(e){sb('❌ 网络错误: '+e.message);});
  });
}