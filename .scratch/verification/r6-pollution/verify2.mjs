// R6 修复验证 (确定性延迟注入 + A/B 对照)
// 用法: node .scratch/verification/r6-pollution/verify2.mjs
//
// 原理: app.js 里 window.A = A, 与各模块 import 的 A 是**同一个对象引用** →
// 改 window.A.get 会影响所有模块的 A.get 调用 → 能确定性地制造"请求迟到"窗口,
// 不依赖素材大小/后端缓存冷热。
//
// A/B 对照: 把 window.__rtAlive 覆盖成"永远返回 true" = 修复前的行为。
//   同一脚本在 A 组必须复现串味, 在 B 组必须不串味 —— 否则测试本身没说服力。
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const D = '.scratch/verification/r6-pollution/';
const BASE = 'http://127.0.0.1:8720/';

const snap = `(function(){
  var mc=document.getElementById('mc'); var nav=document.querySelector('.nt a.on');
  var t=mc?mc.innerText:'';
  return {nav:nav?nav.dataset.r:null, diagHeader:t.indexOf('网络诊断')!==-1,
    topoPage:t.indexOf('拓扑统计')!==-1, tlPage:t.indexOf('📊 报文')!==-1,
    nodesPage:t.indexOf('📋 节点列表')!==-1,
    cards:document.querySelectorAll('#mc .card').length,
    head:t.replace(/\\s+/g,' ').slice(0,50)};})()`;

const results = [];
const check = (name, ok, detail) => { results.push({ name, ok, detail }); console.log((ok ? '✅' : '🔴') + ' ' + name + (detail ? ' — ' + detail : '')); };

// 在页面里装延迟补丁: 匹配 patt 的 A.get 先 sleep ms 再真发请求
const installDelay = (patt, ms) => `(function(){
  if(!window.__delayOrig) window.__delayOrig = window.A.get;
  window.A.get = function(u){
    var orig = window.__delayOrig;
    if(String(u).indexOf('${patt}') !== -1)
      return new Promise(function(r){ setTimeout(r, ${ms}); }).then(function(){ return orig(u); });
    return orig(u);
  };
  return 'installed';
})()`;

async function newPage() {
  const p = await openTab(BASE + '#import');
  await sleep(1200);            // 等 app.js 执行完 (window.A 就绪)
  return p;
}

// ══════ A/B 对照组: 诊断页请求在飞时切到拓扑页 ══════
async function crossPageTest(label, disableGuard) {
  const p = await newPage();
  if (disableGuard) await p.ev(`window.__rtAlive = function(){ return true; };`);
  await p.ev(installDelay('/api/diag/', 4000));
  await p.ev(`location.hash='#diag'`);
  await sleep(600);                       // 请求已发出, 4s 后才回
  await p.ev(`location.hash='#topo'`);
  await sleep(6500);                      // 迟到回调全部落地
  const s = await p.ev(snap);
  await p.shot(D + (disableGuard ? 'AB-A-bug.png' : 'AB-B-fixed.png'));
  console.log(`  [${label}] nav=${s.nav} diagHeader=${s.diagHeader} topoPage=${s.topoPage} head="${s.head}"`);
  await p.close();
  return s;
}

{
  console.log('── A 组 (关闭守卫 = 修复前行为, 必须复现串味) ──');
  const a = await crossPageTest('A 无守卫', true);
  check('A 组复现串味 (证明测试有效)', a.nav === 'topo' && a.diagHeader === true,
    `nav=${a.nav} diagHeader=${a.diagHeader}`);

  console.log('── B 组 (守卫生效 = 修复后行为, 必须不串味) ──');
  const b = await crossPageTest('B 有守卫', false);
  check('B 组不再串味', b.nav === 'topo' && b.diagHeader === false && b.topoPage === true,
    `nav=${b.nav} topoPage=${b.topoPage} diagHeader=${b.diagHeader}`);
}

// ══════ 渐进渲染: 延迟 L6 4s, 观察卡片数随时间增长 ══════
{
  console.log('── 渐进渲染 (L6 延迟 4s) ──');
  const p = await newPage();
  await p.ev(installDelay('/api/diag/l6', 4000));
  await p.ev(`location.hash='#diag'`);
  const samples = [];
  for (const ms of [800, 800, 800, 1500, 2500]) {
    await sleep(ms);
    const s = await p.ev(snap);
    samples.push({ t: ms, cards: s.cards });
    console.log(`  +${samples.reduce((a, x) => a + x.t, 0)}ms → ${s.cards} 卡`);
  }
  await p.shot(D + 'verify-progressive.png');
  const early = samples[0].cards, final = samples[samples.length - 1].cards;
  check('渐进渲染保留 (早出部分卡片, 非等全部)', early > 0 && final > early,
    `最早=${early} 卡 → 最终=${final} 卡`);
  await p.close();
}

// ══════ 五页快速循环 (带延迟, 制造真实竞态) ══════
{
  console.log('── 五页快速循环 5 轮 (诊断端点延迟 1500ms) ──');
  const p = await newPage();
  await p.ev(installDelay('/api/diag/', 1500));
  const seq = ['diag', 'topo', 'tl', 'nodes', 'diag'];
  const bad = [];
  for (let r = 1; r <= 5; r++) {
    for (const pg of seq) { await p.ev(`location.hash='#${pg}'`); await sleep(130); }
    // ⚠️ 判据 = "内容出现后导航与内容是否一致", 不是固定等 N 毫秒。
    // 诊断页在 /api/diag/pans 回来前 #mc 本来就是空的 (原有加载行为, blank-ab.mjs 已 A/B 证明),
    // 固定等待会把"还没加载完"误判成失败。
    let s = null, ok = false;
    for (let t = 0; t < 50; t++) {
      await sleep(200);
      s = await p.ev(snap);
      if (s.cards > 0) { ok = (s.nav === 'diag' && s.diagHeader); break; }
    }
    // 内容出现后再观察 1.5s, 确认迟到回调不会把内容换掉 (这才是串味判据)
    await sleep(1500);
    const after = await p.ev(snap);
    const stable = after.nav === s.nav && after.diagHeader === s.diagHeader;
    if (!ok) bad.push(`第${r}轮 内容未出现/不一致 nav=${s.nav} cards=${s.cards}`);
    else if (!stable) bad.push(`第${r}轮 内容随后被替换 nav=${after.nav} diag=${after.diagHeader}`);
    console.log(`  第${r}轮: nav=${s.nav} diag=${s.diagHeader} cards=${s.cards} → 1.5s后 nav=${after.nav} diag=${after.diagHeader} ${stable ? '稳定' : '❌被替换'}`);
    if (r === 3) await p.shot(D + 'verify-five-round.png');
  }
  check('快速循环 5 轮导航与内容一致 (出现后不再被替换)', bad.length === 0, bad.join(' | ') || '5 轮全部一致');
  check('循环期间无控制台异常', p.exceptions.length === 0, `${p.exceptions.length} 个`);
  await p.close();
}

// ══════ 切走再切回: 数据重新拉取 ══════
{
  console.log('── 切走再切回诊断页 ──');
  const p = await newPage();
  await p.ev(`location.hash='#diag'`);
  await sleep(3000);
  const n1 = await p.ev(`performance.getEntriesByType('resource').filter(function(e){return e.name.indexOf('/api/diag/')!==-1}).length`);
  const c1 = (await p.ev(snap)).cards;
  await p.ev(`location.hash='#topo'`);
  await sleep(700);
  await p.ev(`location.hash='#diag'`);
  await sleep(3000);
  const n2 = await p.ev(`performance.getEntriesByType('resource').filter(function(e){return e.name.indexOf('/api/diag/')!==-1}).length`);
  const s2 = await p.ev(snap);
  await p.shot(D + 'verify-switch-back.png');
  console.log(`  请求 ${n1}→${n2}, 卡片 ${c1}→${s2.cards}`);
  check('切走再切回数据正确刷新', n2 > n1 && s2.diagHeader && s2.cards >= c1,
    `请求 ${n1}→${n2}, ${c1}→${s2.cards} 卡`);
  await p.close();
}

const fail = results.filter(r => !r.ok);
console.log('\n══════ 汇总 ══════');
console.log(`通过 ${results.length - fail.length}/${results.length}`);
if (fail.length) { console.log('失败:'); fail.forEach(f => console.log('  - ' + f.name + ': ' + f.detail)); process.exitCode = 1; }
