// R6 复现: 诊断页异步回调跨页污染 #mc
// 用法: node .scratch/verification/r6-pollution/repro.mjs
// 前置: 后端 8720 已导入大包; Edge CDP 9222
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const D = '.scratch/verification/r6-pollution/';
const BASE = 'http://127.0.0.1:8720/';

const snap = `(function(){
  var mc = document.getElementById('mc');
  var nav = document.querySelector('.nt a.on');
  var t = mc ? mc.innerText : '';
  return {
    nav: nav ? nav.dataset.r : null,
    diagHeader: t.indexOf('网络诊断') !== -1,
    topoCanvas: !!document.querySelector('#cy'),
    cards: document.querySelectorAll('#mc .card').length,
    head: t.replace(/\\s+/g,' ').slice(0,120)
  };})()`;

let p = await openTab(BASE + '#import');
await sleep(1500);
console.log('起点:', JSON.stringify(await p.ev(snap)));

// ① 进诊断页，L3/L6 还在跑 (单请求 8.4s)
await p.ev(`location.hash='#diag'`);
await sleep(1200);
console.log('① 诊断页刚进 (1.2s):', JSON.stringify(await p.ev(snap)));

// ② 立刻切到拓扑页
await p.ev(`location.hash='#topo'`);
await sleep(1200);
console.log('② 切到拓扑 (1.2s):', JSON.stringify(await p.ev(snap)));
await p.shot(D + 'repro-02-topo-ok.png');

// ③ 等诊断页迟到的回调落地 (L3/L6 ~8.4s)
await sleep(10000);
const after = await p.ev(snap);
console.log('③ 等 10s 后:', JSON.stringify(after));
await p.shot(D + 'repro-03-after-pollution.png');

console.log(after.nav === 'topo' && after.diagHeader
  ? '🔴 BUG 复现: 导航=topo, 内容=诊断页'
  : (after.nav === 'topo' && after.topoCanvas ? '✅ 无串味: 导航=topo, 拓扑画布在' : '⚠️ 状态不明'));

await p.close();
