// 判定 showTopoLoading 计时器泄漏是不是 R6 引入的
// 关键: 守卫是 sync 判断, 回调根本不会执行 → 我需要看"修复前"是否也有泄漏
// 修复前 = 关闭守卫 (__rtAlive 恒真), 那时 hideTopoLoading 会跑, 应该清理掉
// 修复后 = 守卫丢弃回调, 我在里面补了 clearInterval → 应该也不泄漏
// 但要小心: 有可能计时器来自「新页面」而不是「旧页面」。
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const patch = `(function(){
  window.__iv = [];
  var oi = window.setInterval, oc = window.clearInterval;
  window.setInterval = function(fn, ms){ var id=oi(fn,ms);
    window.__iv.push({id:id,ms:ms,stack:((new Error()).stack||'').split('\\n').slice(1,4).join(' | ')}); return id; };
  window.clearInterval = function(id){ window.__iv=window.__iv.filter(function(x){return x.id!==id;}); return oc(id); };
  return 'ok';})()`;

async function run(label, disableGuard) {
  const p = await openTab(BASE + '#import');
  await sleep(1500);
  await p.ev(patch);
  if (disableGuard) await p.ev(`window.__rtAlive=function(){return true;}`);
  for (let i = 0; i < 20; i++) {
    for (const pg of ['topo', 'diag', 'import']) { await p.ev(`location.hash='#${pg}'`); await sleep(60); }
  }
  await sleep(3000);
  const n = await p.ev(`window.__iv.length`);
  const kinds = await p.ev(`(function(){var m={};window.__iv.forEach(function(x){
    var k=(x.stack.indexOf('showTopoLoading')!==-1)?'showTopoLoading(遮罩)':
          (x.stack.indexOf('topo')!==-1)?'topo其它':(x.stack.indexOf('state')!==-1)?'state.js':'其它';
    m[k]=(m[k]||0)+1;});return m;})()`);
  console.log(`[${label}] 活跃 interval=${n}  分类=${JSON.stringify(kinds)}`);
  await p.close();
  return n;
}

console.log('── 对照: 修复前 (守卫关闭) ──');
const before = await run('修复前', true);
console.log('── 当前: 修复后 (守卫生效) ──');
const after = await run('修复后', false);
console.log(`\n修复前=${before}  修复后=${after}`);
console.log(after <= before ? '✅ 修复没有让泄漏变差' : `🔴 修复后泄漏更多 (+${after - before})`);
