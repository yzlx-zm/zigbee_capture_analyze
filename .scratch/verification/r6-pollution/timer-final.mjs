// 判定遮罩计时器是「真泄漏」还是「请求在途」: 多个时间点测量
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const patch = `(function(){
  window.__iv=[];
  var oi=window.setInterval, oc=window.clearInterval;
  window.setInterval=function(fn,ms){var id=oi(fn,ms);window.__iv.push({id:id,ms:ms});return id;};
  window.clearInterval=function(id){window.__iv=window.__iv.filter(function(x){return x.id!==id;});return oc(id);};
  return 'ok';})()`;

async function run(label, disableGuard, cadence) {
  const p = await openTab(BASE + '#import');
  await sleep(1500);
  await p.ev(patch);
  if (disableGuard) await p.ev(`window.__rtAlive=function(){return true;}`);
  for (let i = 0; i < 20; i++) {
    for (const pg of ['topo', 'diag', 'import']) { await p.ev(`location.hash='#${pg}'`); await sleep(cadence); }
  }
  const series = [];
  for (const wait of [2000, 3000, 5000, 10000, 15000]) {
    await sleep(wait - (series.length ? [2000,3000,5000,10000][series.length-1] : 0));
    series.push({ t: wait, n: await p.ev(`window.__iv.length`) });
  }
  console.log(`[${label}] ${series.map(s => s.t + 'ms:' + s.n).join('  ')}`);
  await p.close();
  return series;
}

console.log('── 当前代码 (守卫生效) ──');
const a = await run('守卫开', false, 60);
console.log('── 修复前行为 (守卫关闭) ──');
const b = await run('守卫关', true, 60);

const fin = s => s[s.length - 1].n;
console.log(`\n最终 (15s): 守卫开=${fin(a)}  守卫关=${fin(b)}`);
if (fin(a) === 0) console.log('✅ 计时器最终全部清理 → 之前测到的是"请求在途", 不是真泄漏');
else console.log('🔴 有计时器 15s 后仍存活 = 真泄漏: ' + fin(a));
