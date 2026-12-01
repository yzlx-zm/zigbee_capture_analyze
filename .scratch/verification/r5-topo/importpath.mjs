// 测试: 拓扑→导入页→立刻切回拓扑 (导入页每次进入都会打 topology/graph)
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const RECORDER = String.raw`
(function(){
  if(window.__q) return;
  var Q=window.__q={log:[],t0:performance.now()};
  var t0=Q.t0;
  function at(){return Math.round(performance.now()-t0);}
  var _f=window.fetch;
  window.fetch=function(u){
    var url=typeof u==='string'?u:(u&&u.url)||'';
    var short=url.replace(/^.*?\/api/,'/api');
    var r={start:at(),url:short,ms:null};
    Q.log.push({t:at(),kind:'fetch',url:short});
    var p=_f.apply(this,arguments);
    if(p&&p.then)p.then(function(){r.ms=at()-r.start;Q.log.push({t:at(),kind:'fetch-end',url:short,ms:r.ms});},
                        function(){r.ms=at()-r.start;Q.log.push({t:at(),kind:'fetch-end',url:short,ms:r.ms,fail:1});});
    return p;
  };
  window.addEventListener('hashchange',function(){Q.log.push({t:at(),kind:'hash',to:location.hash});});
  var last=-1;
  (function loop(){var c=document.querySelectorAll('#cy-graph canvas').length;
    if(c!==last){Q.log.push({t:at(),kind:'canvas',n:c});last=c;}
    requestAnimationFrame(loop);})();
  Q.reset=function(){Q.log=[];Q.t0=performance.now();t0=Q.t0;last=-1;};
  Q.dump=function(){return Q.log;};
})();
`;
const p = await openTab('http://127.0.0.1:8720/#topo');
await p.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
await p.send('Page.reload');
await sleep(3000);
console.log('初始 #topo 已加载');

// 切到导入页 (会触发 /api/import/last → sr() → topology/graph), 立刻切回拓扑
await p.ev(`window.__q.reset()`);
await p.ev(`location.hash='import'`);
await sleep(120);                       // 用户只停留 120ms 就切回
await p.ev(`location.hash='topo'`);
await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>30000)return res(true);setTimeout(tick,8);})();});})()`);
const log = await p.ev(`JSON.stringify(window.__q.dump())`).then(JSON.parse);
console.log('\n===== 拓扑→导入(120ms)→拓扑 =====');
for (const e of log) {
  const t = String(e.t).padStart(5)+'ms';
  if (e.kind==='fetch') console.log(`  ${t}  fetch  ${e.url}`);
  else if (e.kind==='fetch-end') console.log(`  ${t}  end    ${e.url} ${e.ms}ms${e.fail?' FAIL':''}`);
  else if (e.kind==='hash') console.log(`  ${t}  hash   ${e.to}`);
  else console.log(`  ${t}  canvas ${e.n}`);
}
await p.close();
