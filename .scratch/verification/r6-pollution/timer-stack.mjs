// 复现 regress.mjs 的 20 个 interval, 抓创建栈
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const patch = `(function(){
  window.__iv = [];
  var oi = window.setInterval, oc = window.clearInterval;
  window.setInterval = function(fn, ms){
    var id = oi(fn, ms);
    window.__iv.push({id:id, ms:ms, stack:((new Error()).stack||'').split('\\n').slice(1,5).join(' | ')});
    return id;
  };
  window.clearInterval = function(id){ window.__iv = window.__iv.filter(function(x){return x.id!==id;}); return oc(id); };
  return 'ok';})()`;

for (const sleepMs of [60, 80]) {
  const p = await openTab(BASE + '#import');
  await sleep(1500);
  await p.ev(patch);
  for (let i = 0; i < 20; i++) {
    for (const pg of ['topo', 'diag', 'import']) { await p.ev(`location.hash='#${pg}'`); await sleep(sleepMs); }
  }
  await sleep(3000);
  const n = await p.ev(`window.__iv.length`);
  console.log(`\n=== 页间隔 ${sleepMs}ms → 活跃 interval = ${n} ===`);
  if (n) {
    const stacks = await p.ev(`window.__iv.slice(0,4).map(function(x){return x.ms+'ms :: '+x.stack.slice(0,110);})`);
    stacks.forEach(s => console.log('  ' + s));
  }
  await p.close();
}
