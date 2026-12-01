// R6 复现 (紧凑时序): 进诊断页 150ms 即切走 → 观察迟到回调是否写回 #mc
// 用法: node .scratch/verification/r6-pollution/repro2.mjs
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
    head: t.replace(/\\s+/g,' ').slice(0,100)
  };})()`;

let p = await openTab(BASE + '#import');
await sleep(1500);

for (let round = 1; round <= 3; round++) {
  await p.ev(`location.hash='#diag'`);
  await sleep(150);                       // 诊断页请求还在飞
  await p.ev(`location.hash='#topo'`);
  await sleep(400);
  const at400 = await p.ev(snap);
  await sleep(2500);
  const at2900 = await p.ev(snap);
  console.log(`第${round}轮 切到拓扑后 400ms:`, JSON.stringify(at400));
  console.log(`第${round}轮 切到拓扑后 2900ms:`, JSON.stringify(at2900));
  const bad = (s) => s.nav === 'topo' && s.diagHeader;
  if (bad(at400) || bad(at2900)) {
    console.log(`🔴 第${round}轮 BUG 复现: 导航=topo 但内容是诊断页`);
    await p.shot(D + `repro-round${round}-polluted.png`);
    break;
  }
  if (round === 3) {
    console.log('⚠️ 3 轮紧凑时序均未撞上 (热缓存窗口太小)');
    await p.shot(D + 'repro-clean.png');
  }
}
await p.close();
