// R6 修复验证 (确定性): 用 CDP Fetch 域强行延迟诊断端点 → 制造可控的竞态窗口
// 用法: node .scratch/verification/r6-pollution/verify.mjs
// 前置: 后端 8720 有数据; Edge CDP 9222
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const D = '.scratch/verification/r6-pollution/';
const BASE = 'http://127.0.0.1:8720/';

const snap = `(function(){
  var mc=document.getElementById('mc'); var nav=document.querySelector('.nt a.on');
  var t=mc?mc.innerText:'';
  return {nav:nav?nav.dataset.r:null, diagHeader:t.indexOf('网络诊断')!==-1,
    topoPage:t.indexOf('拓扑统计')!==-1, topoCanvas:!!document.querySelector('#cy'),
    tlPage:t.indexOf('📊 报文')!==-1, nodesPage:t.indexOf('📋 节点列表')!==-1,
    cards:document.querySelectorAll('#mc .card').length,
    head:t.replace(/\\s+/g,' ').slice(0,60)};})()`;

const results = [];
function check(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? '✅' : '🔴') + ' ' + name + (detail ? ' — ' + detail : '')); }

// ── 打开 tab 并挂一个 Fetch 拦截器: 匹配 pattern 的请求延迟 delayMs 后放行 ──
async function openWithDelay(pattern, delayMs) {
  const p = await openTab(BASE + '#import');
  p._paused = [];
  p.ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.method === 'Fetch.requestPaused') {
      const u = m.params.request.url;
      if (u.indexOf(pattern) !== -1) {
        p._paused.push(u);
        setTimeout(() => { p.send('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {}); }, delayMs);
      } else {
        p.send('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {});
      }
    }
  });
  await p.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  return p;
}

// ══ 测试 1: 渐进渲染保留 (延迟 L6 3s, 观察其它卡片先出) ══
{
  const p = await openWithDelay('/api/diag/l6', 3000);
  const t0 = Date.now();
  await p.ev(`location.hash='#diag'`);
  await sleep(1800);
  const early = await p.ev(snap);
  await p.shot(D + 'verify-01-progressive-early.png');
  await sleep(3000);
  const late = await p.ev(snap);
  await p.shot(D + 'verify-02-progressive-late.png');
  console.log(`  [渐进] 1.8s 卡片=${early.cards}  4.8s 卡片=${late.cards}  拦截 L6 请求数=${p._paused.length}`);
  check('渐进渲染保留 (L6 未回时其它卡片已出)', early.cards > 0 && late.cards >= early.cards && p._paused.length > 0,
    `1.8s=${early.cards} → 4.8s=${late.cards} 卡`);
  // 顺带验证: 诊断页最终完整 (守卫没误杀当前页)
  check('诊断页数据完整刷新 (守卫未误杀当前页)', late.diagHeader && late.cards >= 6, `${late.cards} 卡`);
  await p.close();
}

// ══ 测试 2: 原 bug 路径 — 诊断页请求在飞时切拓扑 ══
{
  // 延迟所有 diag 端点 4s → 切页后这些回调全部会"迟到"
  const p = await openWithDelay('/api/diag/', 4000);
  await p.ev(`location.hash='#diag'`);
  await sleep(500);                       // 请求已发出、未回
  await p.ev(`location.hash='#topo'`);
  await sleep(6000);                      // 迟到回调全部落地
  const s = await p.ev(snap);
  await p.shot(D + 'verify-03-after-fix.png');
  console.log('  [串味] 切拓扑后 6s:', JSON.stringify(s));
  check('诊断→拓扑: 导航与内容一致', s.nav === 'topo' && s.topoPage && !s.diagHeader,
    `nav=${s.nav} topoPage=${s.topoPage} diagHeader=${s.diagHeader}`);
  check('迟到回调未写进拓扑页', s.diagHeader === false, `head="${s.head}"`);
  await p.close();
}

// ══ 测试 3: 五页快速循环 5 轮 ══
{
  const p = await openWithDelay('/api/diag/', 1500);
  const seq = ['diag', 'topo', 'tl', 'nodes', 'diag'];
  const expect = { diag: '网络诊断', topo: '拓扑统计', tl: '📊 报文', nodes: '📋 节点列表', import: '📂 数据导入' };
  let bad = [];
  for (let r = 1; r <= 5; r++) {
    for (const pg of seq) {
      await p.ev(`location.hash='#${pg}'`);
      await sleep(120);
    }
    await sleep(500);                     // 最后一次进 diag, 等它渲染
    const s = await p.ev(snap);
    const ok = s.nav === 'diag' && s.diagHeader;
    if (!ok) bad.push(`第${r}轮: nav=${s.nav} head=${s.head}`);
    console.log(`  第${r}轮结束: nav=${s.nav} diagHeader=${s.diagHeader} head=${s.head}`);
  }
  await p.shot(D + 'verify-04-five-round.png');
  check('快速循环 5 轮 (诊断→拓扑→报文→节点→诊断)', bad.length === 0, bad.join(' | ') || '5 轮全部一致');
  await p.close();
}

// ══ 测试 4: 切走再切回诊断页 → 数据重新拉取 ══
{
  const p = await openWithDelay('/api/diag/l1', 2000);
  await p.ev(`location.hash='#diag'`);
  await sleep(3500);
  const first = await p.ev(`performance.getEntriesByType('resource').filter(function(e){return e.name.indexOf('/api/diag/')!==-1}).length`);
  await p.ev(`location.hash='#topo'`);
  await sleep(800);
  await p.ev(`location.hash='#diag'`);
  await sleep(3500);
  const second = await p.ev(`performance.getEntriesByType('resource').filter(function(e){return e.name.indexOf('/api/diag/')!==-1}).length`);
  const s = await p.ev(snap);
  await p.shot(D + 'verify-05-switch-back.png');
  console.log(`  [切回] diag 请求数: 首次=${first}  切回后=${second}  卡片=${s.cards}`);
  check('切走再切回: 数据重新刷新', second > first && s.diagHeader && s.cards >= 6,
    `请求 ${first}→${second}, ${s.cards} 卡`);
  check('全部测试期间无控制台异常', p.exceptions.length === 0, `${p.exceptions.length} 个: ` + JSON.stringify(p.exceptions.slice(0, 3)));
  await p.close();
}

const fail = results.filter(r => !r.ok);
console.log('\n══════ 汇总 ══════');
console.log(`通过 ${results.length - fail.length}/${results.length}`);
if (fail.length) { console.log('失败项:'); fail.forEach(f => console.log('  - ' + f.name + ': ' + f.detail)); process.exitCode = 1; }
