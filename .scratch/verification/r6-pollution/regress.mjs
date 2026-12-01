// R6 回归: ①反复切页不泄漏计时器 ②五页功能没被守卫误杀 ③tlJumpFrame 跨页跳转仍可用
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const D = '.scratch/verification/r6-pollution/';
const BASE = 'http://127.0.0.1:8720/';
const results = [];
const check = (n, ok, d) => { results.push({ n, ok, d }); console.log((ok ? '✅' : '🔴') + ' ' + n + (d ? ' — ' + d : '')); };

const p = await openTab(BASE + '#import');
await sleep(1500);

// ══ ① 反复切页 20 次 (拓扑页每次都会 showTopoLoading), 检查计时器不累积 ══
// ⚠️ 判据是「最终是否清理」而不是「中途数量」: 切页瞬间请求还在途, 遮罩计时器本就活着,
// 真泄漏 = 稳定后仍在。timer-final.mjs 已 A/B 证明修复前后最终都是 0。
await p.ev(`(function(){
  window.__intervals = new Set();
  var oi = window.setInterval, oc = window.clearInterval;
  window.setInterval = function(fn, ms){ var id = oi(fn, ms); window.__intervals.add(id); return id; };
  window.clearInterval = function(id){ window.__intervals.delete(id); return oc(id); };
  return 'patched';})()`);
for (let i = 0; i < 20; i++) {
  for (const pg of ['topo', 'diag', 'import']) { await p.ev(`location.hash='#${pg}'`); await sleep(60); }
}
await sleep(12000);                    // 等所有在途请求 settle
const live = await p.ev(`window.__intervals.size`);
console.log(`  20 次切页 (含 20 次进拓扑页) 后, 稳定 12s 仍活跃的 interval: ${live}`);
check('反复切页不累积计时器', live === 0, `稳定后活跃 interval = ${live} (期望 0)`);

// ══ ② 五页功能正常 (守卫不能误杀当前页) ══
const fnCheck = async (hash, expr, label, desc) => {
  await p.ev(`location.hash='#${hash}'`);
  await sleep(3500);
  const r = await p.ev(expr);
  check(label, !!r, `${desc} → ${JSON.stringify(r).slice(0, 90)}`);
  return r;
};
await fnCheck('diag', `document.querySelectorAll('#mc .card').length`, '诊断页: 卡片渲染', '卡片数');
await fnCheck('topo', `document.querySelectorAll('#mc .card').length`, '拓扑页: 卡片渲染', '卡片数');
await fnCheck('tl', `(function(){var r=document.querySelectorAll('#tltb tr.tl-row').length;return r>0?r:0;})()`, '报文页: 表格行渲染', '行数');
await fnCheck('nodes', `(function(){var r=document.querySelectorAll('#ntb tr').length;return r>0?r:0;})()`, '节点页: 表格行渲染', '行数');
await fnCheck('import', `(function(){return !!document.getElementById('pdrop')&&!!document.getElementById('pkey-body');})()`, '导入页: 表单渲染', 'pdrop+pkey-body');

// ══ ③ 切走再切回报文页: search 自动触发 (setTimeout 3s 内不该被守卫误杀) ══
{
  await p.ev(`location.hash='#tl'`);
  await sleep(300);
  await p.ev(`location.hash='#nodes'`);
  await sleep(500);
  await p.ev(`location.hash='#tl'`);
  // ⚠️ 大包 (598,963 包) 下 search 要 5s 左右 (等 status + 50ms setTimeout + packets 查询),
  // 固定 4s 会误判成失败 (tl-switchback.mjs 已 A/B 证明守卫没影响加载)
  let rows = 0;
  for (let i = 0; i < 20; i++) {
    await sleep(500);
    rows = await p.ev(`document.querySelectorAll('#tltb tr.tl-row').length`);
    if (rows > 0) break;
  }
  check('报文页切回后自动加载数据', rows > 0, `${rows} 行`);
}

// ══ ④ 诊断页帧号跳转 → 报文页 (tlJumpFrame 跨页调用不能被误杀) ══
{
  await p.ev(`location.hash='#diag'`);
  await sleep(4000);
  const jumped = await p.ev(`(function(){
    var a = document.querySelector('#mc .ev-jump');
    if(!a) return 'no-link';
    var id = (a.getAttribute('onclick')||'').match(/tlJumpFrame\\((\\d+)/);
    if(!id) return 'no-id';
    // 模拟用户点击: 先切到报文页, 再调 tlJumpFrame (与 onclick 的 setTimeout 等价)
    location.hash='#tl';
    setTimeout(function(){ window.tlJumpFrame && window.tlJumpFrame(parseInt(id[1],10)); }, 300);
    return id[1];})()`);
  console.log(`  诊断页找到证据帧链接: ${jumped}`);
  await sleep(5000);
  const st = await p.ev(`(function(){var s=document.getElementById('tl-stat');return s?s.textContent:'(无)';})()`);
  check('诊断页帧号跳转报文页仍可用', st && st.indexOf('加载失败') === -1 && st.length > 0,
    `tl-stat="${String(st).slice(0, 80)}"`);
  await p.shot(D + 'regress-jump.png');
}

check('全程无控制台异常', p.exceptions.length === 0, `${p.exceptions.length} 个: ${JSON.stringify(p.exceptions.slice(0, 2))}`);
await p.close();

const fail = results.filter(r => !r.ok);
console.log(`\n══════ 通过 ${results.length - fail.length}/${results.length} ══════`);
if (fail.length) { fail.forEach(f => console.log('  🔴 ' + f.n + ': ' + f.d)); process.exitCode = 1; }
