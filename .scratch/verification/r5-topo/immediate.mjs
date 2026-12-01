// 用户真实场景: 导入完成 → 立刻点"拓扑" (后端 graph 1.3s 还在跑)
// 用法: node immediate.mjs <label> [throttle]
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const label = process.argv[2] || 'imm';
const throttle = Number(process.argv[3] || 1);

const RECORDER = String.raw`
(function(){
  if (window.__rec) return;
  var R = window.__rec = { marks:[], reqs:[], t0: performance.now() };
  var t0 = R.t0;
  function snap(reason){
    var load=document.getElementById('cy-load');
    var s={ t:Math.round(performance.now()-t0), why:reason,
      canv:document.querySelectorAll('#cy-graph canvas').length,
      mask: load? !load.classList.contains('hidden') : null, hash:location.hash };
    var prev=R.marks.length?R.marks[R.marks.length-1]:null;
    if(prev&&prev.canv===s.canv&&prev.mask===s.mask&&prev.hash===s.hash&&reason!=='hash')return;
    R.marks.push(s);
  }
  (function loop(){ snap('raf'); requestAnimationFrame(loop); })();
  var _f=window.fetch;
  window.fetch=function(u){
    var url=typeof u==='string'?u:(u&&u.url)||'';
    var rec={url:url.replace(/^.*?\/api/,'/api'),start:Math.round(performance.now()-t0),ms:null};
    R.reqs.push(rec);
    var p=_f.apply(this,arguments);
    if(p&&p.then)p.then(function(){rec.ms=Math.round(performance.now()-t0)-rec.start;},
                        function(){rec.ms=Math.round(performance.now()-t0)-rec.start;rec.fail=1;});
    return p;
  };
  window.addEventListener('hashchange',function(){
    R.marks.push({t:Math.round(performance.now()-t0),why:'hash->'+location.hash,
      canv:document.querySelectorAll('#cy-graph canvas').length,
      mask:(function(){var l=document.getElementById('cy-load');return l?!l.classList.contains('hidden'):null;})(),
      hash:location.hash});
  });
  R.reset=function(){R.marks=[];R.reqs=[];R.t0=performance.now();t0=R.t0;};
  R.dump=function(){return {marks:R.marks,reqs:R.reqs};};
})();
`;

const p = await openTab('http://127.0.0.1:8720/#import');
await p.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
if (throttle > 1) await p.send('Emulation.setCPUThrottlingRate', { rate: throttle });
await p.send('Page.reload');

// 等导入页渲染出结果卡, 然后**立刻**点拓扑 (模拟用户看到导入完成马上切页)
const ready = await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){
    var s=document.getElementById('sout');
    var txt=s?s.textContent:'';
    if(txt&&txt.indexOf('总包')>=0) return res(true);
    if(performance.now()-t>20000) return res('timeout');
    setTimeout(tick,10);})();});})()`);
console.log('导入页结果卡就绪:', ready);

await p.ev(`window.__rec.reset()`);
await p.ev(`location.hash='topo'`);   // 立刻切

const drawn = await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>30000)return res(cv>0&&hid);setTimeout(tick,8);})();});})()`);
const d = await p.ev(`JSON.stringify(window.__rec.dump())`).then(JSON.parse);

console.log(`\n===== ${label} (throttle=${throttle}x) 导入完成→立刻点拓扑 =====`);
for (const m of d.marks) console.log('  ', JSON.stringify(m));
console.log('  API:');
for (const r of d.reqs) console.log('    ', r.url, r.ms + 'ms', r.fail ? 'FAIL' : '');

// 空白窗口: 从 #mc 被清空 (canv=0, 有 hash->#topo) 到 canvas 出现
const h = d.marks.find(m => m.why === 'hash->#topo');
const c = d.marks.find(m => m.canv > 0);
const maskFirst = d.marks.find(m => m.mask === true);
console.log('\n  → 从切页到出图:', h && c ? (c.t - h.t) + 'ms' : '无法判定');
console.log('  → 遮罩首次出现:', maskFirst ? maskFirst.t + 'ms' : '从未出现');
const blocked = d.reqs.filter(r => r.ms > 300);
console.log('  → 慢请求(>300ms):', blocked.length ? blocked.map(r => r.url + '=' + r.ms + 'ms').join(', ') : '无');

await p.shot(`shots/${label}-immediate.jpg`);
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
