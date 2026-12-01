// 验收: 缓存失效条件 — 换 PAN / 新导入 / 时间窗 / 清空空态
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(3500);

const apiCalls = () => p.ev(`JSON.stringify(performance.getEntriesByType('resource')
  .filter(function(e){return e.name.indexOf('/api/topology/events')>=0;}).length)`).then(Number);

async function waitDrawn() {
  return p.ev(`(function(){return new Promise(function(res){var t=performance.now();
    (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
     var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
     if((cv>0&&hid)||document.querySelector('.empty-guide')||performance.now()-t>20000)return res(true);
     setTimeout(tick,10);})();});})()`);
}

async function state() {
  return p.ev(`JSON.stringify({
    tinfo: (document.getElementById('tinfo')||{}).textContent||'',
    panVal: (document.getElementById('tpan')||{}).value||'',
    nodes: (window.S&&window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null,
    canv: document.querySelectorAll('#cy-graph canvas').length,
    empty: !!document.querySelector('.empty-guide'),
    emptyText: (document.querySelector('.empty-guide')||{}).textContent||''
  })`).then(JSON.parse);
}

console.log('=== 初始 ===');
let s0 = await state();
console.log(' ', JSON.stringify(s0));
const n0 = await apiCalls();

// ── ① 换 PAN: 点 PAN 列表第二行 ──
const panRows = await p.ev(`JSON.stringify(Array.from(document.querySelectorAll('.pan-row')).map(function(r){return r.dataset.pan;}))`).then(JSON.parse);
console.log('\n=== ① 换 PAN ===');
console.log('  可选 PAN:', panRows);
if (panRows.length > 1) {
  await p.ev(`document.querySelectorAll('.pan-row')[1].click()`);
  await waitDrawn();
  await sleep(400);
  const s1 = await state();
  const n1 = await apiCalls();
  console.log('  切换后:', JSON.stringify(s1), '| events 请求累计:', n1, n1 > n0 ? '✅ 重新请求' : '❌ 用了旧缓存');
} else {
  console.log('  (该素材只有一个 PAN, 跳过)');
}

// ── ② 换回原 PAN 后切走再切回 (确认缓存对每个 PAN 都成立) ──
console.log('\n=== ② 重置后切走切回 ===');
await p.ev(`document.getElementById('trst').click()`);
await waitDrawn(); await sleep(600);
const nReset = await apiCalls();
await p.ev(`location.hash='tl'`); await sleep(1000);
await p.ev(`location.hash='topo'`);
await waitDrawn();
const nBack = await apiCalls();
const s2 = await state();
console.log('  重置后节点:', JSON.stringify(s2), '| 重置时请求:', nReset, '→ 切回后:', nBack,
  nBack === nReset ? '✅ 切回无请求' : '❌ 切回又发了请求');

// ── ③ 时间窗: 从报文页带时间过滤过来 ──
console.log('\n=== ③ 时间窗变化 ===');
const n3a = await apiCalls();
await p.ev(`(function(){ S.topoT0='15:40:00'; S.topoT1='15:50:00'; })()`);
await p.ev(`location.hash='tl'`); await sleep(800);
await p.ev(`location.hash='topo'`);
await waitDrawn(); await sleep(500);
const n3b = await apiCalls();
const s3 = await state();
console.log('  设置 S.topoT0/T1 后切回:', JSON.stringify(s3), '| 请求:', n3a, '→', n3b,
  n3b > n3a ? '✅ 重新请求' : '⚠️ 未重新请求');

// ── ④ 清空数据 → 空态 ──
console.log('\n=== ④ 清空数据 ===');
await p.ev(`fetch('/api/import/clear',{method:'DELETE'}).then(function(r){return r.json();})`);
await sleep(600);
await p.ev(`(function(){ S.topo=null; S.pkts=0; S.nodes=0; S.topoPan=null; S.topoT0=null; S.topoT1=null; })()`);
await p.ev(`location.hash='import'`); await sleep(600);
await p.ev(`location.hash='topo'`);
await waitDrawn(); await sleep(800);
const s4 = await state();
console.log('  清空后:', JSON.stringify(s4));
console.log('  空态提示:', s4.empty ? '✅ 显示' : '❌ 未显示', s4.emptyText ? '| ' + s4.emptyText.slice(0, 60) : '');

await p.shot('shots/after-empty.jpg');
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
