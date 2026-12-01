// 真实用户流程: 导入完成 → 进拓扑页 (复现用户看到的白屏)
// 用法: node flow.mjs <label> [cpuThrottle]
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const label = process.argv[2] || 'flow';
const throttle = Number(process.argv[3] || 1);

const RECORDER = String.raw`
(function(){
  if (window.__r5) return;
  var R = window.__r5 = { marks: [], reqs: [], t0: performance.now() };
  var t0 = R.t0;
  function snap(reason){
    var load = document.getElementById('cy-load');
    var s = { t: Math.round(performance.now()-t0), why: reason,
      canv: document.querySelectorAll('#cy-graph canvas').length,
      mask: load ? !load.classList.contains('hidden') : null,
      hash: location.hash };
    var prev = R.marks.length ? R.marks[R.marks.length-1] : null;
    if (prev && prev.canv===s.canv && prev.mask===s.mask && prev.hash===s.hash && prev.why!=='hash') return;
    R.marks.push(s);
  }
  (function loop(){ snap('raf'); requestAnimationFrame(loop); })();
  var _f = window.fetch;
  window.fetch = function(u){
    var url = typeof u==='string'?u:(u&&u.url)||'';
    var rec = { url:url.replace(/^.*?\/api/,'/api'), start:Math.round(performance.now()-t0), ms:null };
    R.reqs.push(rec);
    var p = _f.apply(this, arguments);
    if(p&&p.then) p.then(function(){rec.ms=Math.round(performance.now()-t0)-rec.start;},function(){rec.ms=Math.round(performance.now()-t0)-rec.start;rec.fail=1;});
    return p;
  };
  window.addEventListener('hashchange',function(){
    R.marks.push({t:Math.round(performance.now()-t0),why:'hash->'+location.hash,
      canv:document.querySelectorAll('#cy-graph canvas').length,
      mask:(function(){var l=document.getElementById('cy-load');return l?!l.classList.contains('hidden'):null;})(),
      hash:location.hash});
  });
  R.reset=function(){R.marks=[];R.reqs=[];R.t0=performance.now();t0=R.t0;};
  R.dump=function(){return {marks:R.marks, reqs:R.reqs};};
})();
`;

const p = await openTab('http://127.0.0.1:8720/#import');
await p.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
if (throttle > 1) {
  await p.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  console.log(`CPU 节流: ${throttle}x`);
}
await p.send('Page.reload');
await sleep(4000);  // 导入页加载 (会触发 /api/import/last → sr() → topology/graph)

let initial = [];
for (let i = 0; i < 5 && !initial.length; i++) {
  const raw = await p.ev(`JSON.stringify(performance.getEntriesByType('resource')
    .filter(function(e){return e.name.indexOf('/api/')>=0;})
    .map(function(e){return {u:e.name.replace(/^.*?\\/api/,'/api'), ms:Math.round(e.duration)};}))`);
  try { initial = JSON.parse(raw || '[]'); } catch (e) { initial = []; }
  if (!initial.length) await sleep(500);
}
console.log('\n导入页加载期间的 API 请求:');
for (const r of initial) console.log('  ', r.u, r.ms + 'ms');

// 等导入页的 graph 请求跑完 (如果还在跑)
await sleep(2500);

// ── 用户点"拓扑" ──
await p.ev(`window.__r5.reset()`);
await p.ev(`location.hash='topo'`);
await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>25000)return res(cv>0&&hid);setTimeout(tick,8);})();});})()`);
const d = await p.ev(`JSON.stringify(window.__r5.dump())`).then(JSON.parse);
console.log(`\n===== ${label} · 进拓扑页 (从导入页) =====`);
for (const m of d.marks) console.log('  ', JSON.stringify(m));
console.log('  API:', JSON.stringify(d.reqs.map(r => ({ u: r.url, ms: r.ms, fail: r.fail }))));

// ── 从拓扑页切到报文页 → 切回拓扑页 ──
await p.ev(`window.__r5.reset()`);
await p.ev(`location.hash='tl'`); await sleep(1500);
await p.ev(`location.hash='topo'`);
await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>25000)return res(cv>0&&hid);setTimeout(tick,8);})();});})()`);
const d2 = await p.ev(`JSON.stringify(window.__r5.dump())`).then(JSON.parse);
console.log(`\n===== ${label} · 报文→拓扑 切回 =====`);
for (const m of d2.marks) console.log('  ', JSON.stringify(m));
console.log('  API:', JSON.stringify(d2.reqs.map(r => ({ u: r.url, ms: r.ms, fail: r.fail }))));

// ── 关键: 拓扑→导入→拓扑 (导入页的 graph 请求会打到后端) ──
await p.ev(`window.__r5.reset()`);
await p.ev(`location.hash='import'`); await sleep(1500);
await p.ev(`location.hash='topo'`);
await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>25000)return res(cv>0&&hid);setTimeout(tick,8);})();});})()`);
const d3 = await p.ev(`JSON.stringify(window.__r5.dump())`).then(JSON.parse);
console.log(`\n===== ${label} · 导入页→拓扑 切回 (重要) =====`);
for (const m of d3.marks) console.log('  ', JSON.stringify(m));
console.log('  API:', JSON.stringify(d3.reqs.map(r => ({ u: r.url, ms: r.ms, fail: r.fail }))));

await p.shot(`shots/${label}-flow.jpg`);
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
