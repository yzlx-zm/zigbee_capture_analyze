// 定位「报文页切回后 0 行」: 采样时间序列 + A/B (守卫开/关)
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';
const probe = `(function(){var s=document.getElementById('tl-stat');
  return {rows:document.querySelectorAll('#tltb tr.tl-row').length,
          stat:s?s.textContent.slice(0,40):'(无)', hasTbl:!!document.getElementById('tltb')};})()`;

async function run(label, disableGuard) {
  const p = await openTab(BASE + '#import');
  await sleep(1500);
  if (disableGuard) await p.ev(`window.__rtAlive=function(){return true;}`);
  await p.ev(`location.hash='#tl'`);
  await sleep(300);
  await p.ev(`location.hash='#nodes'`);
  await sleep(500);
  await p.ev(`location.hash='#tl'`);
  const samples = [];
  for (let i = 1; i <= 15; i++) {          // 每 500ms 采样一次, 共 7.5s
    await sleep(500);
    const r = await p.ev(probe);
    samples.push(`${i * 500}ms rows=${r.rows} stat="${r.stat}"`);
    if (r.rows > 0 && i > 2) break;
  }
  console.log(`[${label}]`);
  samples.forEach(s => console.log('   ' + s));
  await p.close();
  return samples[samples.length - 1];
}

console.log('── A: 守卫生效 (当前代码) ──');
const a = await run('A 守卫开', false);
console.log('── B: 守卫关闭 (修复前) ──');
const b = await run('B 守卫关', true);
const rowsOf = s => parseInt((s.match(/rows=(\d+)/) || [0, 0])[1], 10);
console.log(`\n结论: A(守卫开) rows=${rowsOf(a)}  B(守卫关) rows=${rowsOf(b)}`);
console.log(rowsOf(a) > 0 ? '✅ 切回后能加载 —— 之前失败是等待不够' : '🔴 A 组确实加载不出');
