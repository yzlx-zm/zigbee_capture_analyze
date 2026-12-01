// 第 1 轮空白的定位: 区分「原有加载空白」和「修复引入的空白」
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const snap = `(function(){var mc=document.getElementById('mc');var nav=document.querySelector('.nt a.on');
  var t=mc?mc.innerText:'';return {nav:nav?nav.dataset.r:null,diag:t.indexOf('网络诊断')!==-1,
  cards:document.querySelectorAll('#mc .card').length,len:t.length,head:t.replace(/\\s+/g,' ').slice(0,40)};})()`;

const p = await openTab(BASE + '#import');
await sleep(1200);
const installDelay = `(function(){
  if(!window.__delayOrig) window.__delayOrig = window.A.get;
  window.A.get = function(u){var orig=window.__delayOrig;
    if(String(u).indexOf('/api/diag/')!==-1) return new Promise(function(r){setTimeout(r,1500);}).then(function(){return orig(u);});
    return orig(u);}; return 'ok';})()`;
await p.ev(installDelay);

// 首次进诊断页: 采样 #mc 内容随时间变化
console.log('── 首次进入诊断页, 采样 ──');
await p.ev(`location.hash='#diag'`);
for (const t of [100, 700, 1500, 2000, 3000, 4000]) {
  await sleep(t === 100 ? 100 : 500);
  const s = await p.ev(snap);
  console.log(`  ~${t}ms: nav=${s.nav} diag=${s.diag} cards=${s.cards} len=${s.len} head="${s.head}"`);
}

// 复刻五轮循环的第 1 轮时序
console.log('── 复刻第 1 轮时序 (每页 130ms, 末次 diag 后等 2500ms) ──');
await p.ev(`location.hash='#import'`); await sleep(300);
for (const pg of ['diag','topo','tl','nodes','diag']) { await p.ev(`location.hash='#${pg}'`); await sleep(130); }
for (const t of [500, 1000, 1500, 2000, 2500, 3500]) {
  await sleep(t === 500 ? 500 : 500);
  const s = await p.ev(snap);
  console.log(`  末次diag后~${t}ms: nav=${s.nav} diag=${s.diag} cards=${s.cards} len=${s.len}`);
}
await p.close();
