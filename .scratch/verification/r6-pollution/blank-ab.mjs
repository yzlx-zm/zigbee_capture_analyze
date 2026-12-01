// 判定「第 1 轮空白」是不是 R6 修复引入的 — A/B 对照
// A: 守卫生效 (当前代码)   B: 守卫关闭 (window.__rtAlive 恒真 = 修复前行为)
// 判据: 两组都出现同样的空白 → 空白是原有加载行为, 与本次修复无关
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';

const snap = `(function(){var mc=document.getElementById('mc');var nav=document.querySelector('.nt a.on');
  var t=mc?mc.innerText:'';return {nav:nav?nav.dataset.r:null,diag:t.indexOf('网络诊断')!==-1,
  len:t.length};})()`;

const installDelay = `(function(){
  if(!window.__delayOrig) window.__delayOrig = window.A.get;
  window.A.get = function(u){var orig=window.__delayOrig;
    if(String(u).indexOf('/api/diag/')!==-1) return new Promise(function(r){setTimeout(r,1500);}).then(function(){return orig(u);});
    return orig(u);}; return 'ok';})()`;

async function run(label, disableGuard) {
  const p = await openTab(BASE + '#import');
  await sleep(1200);
  if (disableGuard) await p.ev(`window.__rtAlive=function(){return true;}`);
  await p.ev(installDelay);
  const blanks = [];
  for (let r = 1; r <= 5; r++) {
    for (const pg of ['diag','topo','tl','nodes','diag']) { await p.ev(`location.hash='#${pg}'`); await sleep(130); }
    // 轮询最多 8s: 记录"内容何时出现" + 出现后导航是否一致
    let appearedAt = null, final = null;
    for (let t = 0; t < 40; t++) {
      await sleep(200);
      const s = await p.ev(snap);
      if (s.len > 0 && appearedAt === null) { appearedAt = (t + 1) * 200; final = s; break; }
    }
    if (appearedAt === null) { const s = await p.ev(snap); blanks.push(`第${r}轮 8s内仍空白 nav=${s.nav}`); }
    else if (final.nav !== 'diag' || !final.diag) blanks.push(`第${r}轮 内容与导航不一致 nav=${final.nav}`);
    console.log(`  [${label}] 第${r}轮 内容出现=${appearedAt === null ? '8s内无' : appearedAt + 'ms'} nav=${final ? final.nav : '-'} diag=${final ? final.diag : '-'}`);
  }
  await p.close();
  return blanks;
}

console.log('── A 组: 守卫生效 (当前代码) ──');
const a = await run('A 守卫开', false);
console.log('── B 组: 守卫关闭 (修复前行为) ──');
const b = await run('B 守卫关', true);

console.log('\n══════ 结论 ══════');
console.log('A 组 (有守卫) 问题数:', a.length, a);
console.log('B 组 (无守卫) 问题数:', b.length, b);
console.log(a.length === 0 ? '✅ 修复后: 内容出现后导航与内容始终一致' : '🔴 A 组仍有问题');
console.log(b.length > 0 ? 'ℹ️ 修复前有串味/不一致 (对照有效)' : 'ℹ️ B 组也未出现不一致');
