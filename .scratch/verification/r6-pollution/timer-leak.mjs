// 精确测计时器泄漏: 区分「拓扑页遮罩计时器」和「其它来源」
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const results = [];

// 用 CDP 直接数: 包装 setInterval, 记录创建时的调用栈
const patch = `(function(){
  window.__iv = [];
  var oi = window.setInterval, oc = window.clearInterval;
  window.setInterval = function(fn, ms){
    var id = oi(fn, ms);
    var st = (new Error()).stack || '';
    window.__iv.push({id:id, ms:ms, stack: st.split('\\n').slice(1,4).join(' | ')});
    return id;
  };
  window.clearInterval = function(id){
    window.__iv = window.__iv.filter(function(x){ return x.id !== id; });
    return oc(id);
  };
  return 'patched';})()`;

const live = `window.__iv.filter(function(x){return x.stack.indexOf('cy')!==-1||x.ms<=300;}).map(function(x){return x.ms+'ms '+x.stack.slice(0,60);})`;

async function run(label, disableGuard) {
  const p = await openTab(BASE + '#import');
  await sleep(1500);
  await p.ev(patch);
  if (disableGuard) await p.ev(`window.__rtAlive=function(){return true;}`);
  for (let i = 0; i < 10; i++) {                 // 10 轮 拓扑→诊断→导入
    for (const pg of ['topo', 'diag', 'import']) { await p.ev(`location.hash='#${pg}'`); await sleep(80); }
  }
  await sleep(4000);
  const n = await p.ev(`window.__iv.length`);
  const detail = await p.ev(`window.__iv.slice(0,6).map(function(x){return x.ms+'ms '+(x.stack||'').slice(0,70);})`);
  console.log(`[${label}] 活跃 interval = ${n}`);
  detail.forEach(d => console.log('   ' + d));
  await p.close();
  return n;
}

console.log('── A: 守卫开 (当前) ──');
const a = await run('A', false);
console.log('── B: 守卫关 (修复前) ──');
const b = await run('B', true);
console.log(`\nA(守卫开)=${a}  B(守卫关)=${b}`);
console.log(a <= b ? '✅ 守卫没有引入额外泄漏 (A ≤ B)' : '🔴 守卫引入了泄漏 (A > B)');
