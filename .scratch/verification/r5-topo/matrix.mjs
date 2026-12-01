// 四档素材验收矩阵: 导入 → 首次进拓扑 → 切走切回 → 新导入后必须看到新数据
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const MATERIALS = [
  { name: '876包/31节点',   path: 'D:/tmp/r5/std-876.cubx' },
  { name: '11621包/9节点',  path: 'D:/tmp/r5/g32-11k.cubx' },
  { name: '8435包/122节点', path: 'D:/tmp/r5/relay-122.cubx' },
  { name: '108324包/85节点', path: 'D:/tmp/r5/group-108k.cubx' },
];

async function importFile(path) {
  const fd = new FormData(); fd.append('path', path);
  const r = await (await fetch('http://127.0.0.1:8720/api/import/local-cubx', { method: 'POST', body: fd })).json();
  if (!r.ok) throw new Error('导入启动失败: ' + JSON.stringify(r));
  for (let i = 0; i < 900; i++) {
    await new Promise(r => setTimeout(r, 400));
    const p = await (await fetch('http://127.0.0.1:8720/api/import/progress?task_id=' + r.task_id)).json();
    if (p.status === 'done') return p.result || {};
    if (p.status === 'error') throw new Error('导入失败: ' + p.error);
  }
  throw new Error('导入超时');
}

const RECORDER = String.raw`
(function(){
  if (window.__m) return;
  var M = window.__m = { events: 0, marks: [] };
  var _f = window.fetch;
  window.fetch = function(u){
    var url = typeof u==='string'?u:(u&&u.url)||'';
    if (url.indexOf('/api/topology/events')>=0) M.events++;
    return _f.apply(this, arguments);
  };
  window.addEventListener('hashchange', function(){
    M.marks.push({ t: Math.round(performance.now()), to: location.hash, ev: M.events });
  });
  M.reset = function(){ M.events = 0; M.marks = []; };
  M.dump = function(){ return { events: M.events, marks: M.marks }; };
})();
`;

const p = await openTab('http://127.0.0.1:8720/#import');
await p.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
await p.send('Page.reload');
await sleep(2500);

async function timedEntry(label) {
  await p.ev(`window.__m.reset()`);
  const t0 = await p.ev(`Math.round(performance.now())`);
  await p.ev(`location.hash='topo'`);
  await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
    (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
     var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
     var empty=!!document.querySelector('.empty-guide');
     if((cv>0&&hid)||empty||performance.now()-t>30000)return res(true);setTimeout(tick,8);})();});})()`);
  const t1 = await p.ev(`Math.round(performance.now())`);
  const st = await p.ev(`JSON.stringify({
    tinfo:(document.getElementById('tinfo')||{}).textContent||'',
    nodes:(window.S&&window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null,
    empty:!!document.querySelector('.empty-guide')
  })`).then(JSON.parse);
  const d = await p.ev(`JSON.stringify(window.__m.dump())`).then(JSON.parse);
  // 首次进入的耗时: 用 hashchange 后到 canvas 的时刻差近似 (rAF 分辨率)
  await sleep(600);
  const d2 = await p.ev(`JSON.stringify(window.__m.dump())`).then(JSON.parse);
  return { ms: t1 - t0, evReqs: d2.events, st };
}

async function switchBack(label) {
  await p.ev(`window.__m.reset()`);
  await p.ev(`location.hash='nodes'`);
  await sleep(900);
  await p.ev(`location.hash='topo'`);
  const t0 = await p.ev(`Math.round(performance.now())`);
  await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
    (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
     var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
     if((cv>0&&hid)||performance.now()-t>20000)return res(true);setTimeout(tick,8);})();});})()`);
  const t1 = await p.ev(`Math.round(performance.now())`);
  const st = await p.ev(`JSON.stringify({tinfo:(document.getElementById('tinfo')||{}).textContent||'',
    nodes:(window.S&&window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null})`).then(JSON.parse);
  await sleep(500);
  const d = await p.ev(`JSON.stringify(window.__m.dump())`).then(JSON.parse);
  return { ms: t1 - t0, evReqs: d.events, st };
}

console.log('素材'.padEnd(18), '| 首次出图 | events | 切回出图 | events | 节点数');
console.log('-'.repeat(78));
let prevNodes = null;
for (const m of MATERIALS) {
  const res = await importFile(m.path);
  await sleep(500);
  // 回导入页让 sr() 走一遍 (真实用户路径: 导入完成后看到结果卡再切拓扑)
  await p.ev(`location.hash='import'`);
  await sleep(1200);
  const first = await timedEntry(m.name);
  const back = await switchBack(m.name);
  const fresh = prevNodes != null && first.st.nodes !== prevNodes;
  console.log(
    m.name.padEnd(18),
    '|', String(first.ms).padStart(6) + 'ms',
    '|', String(first.evReqs).padStart(2),
    '|', String(back.ms).padStart(6) + 'ms',
    '|', String(back.evReqs).padStart(2),
    '|', String(first.st.nodes),
    prevNodes != null ? (fresh ? '(换数据 ✅)' : '⚠️ 与上一档相同') : ''
  );
  prevNodes = first.st.nodes;
  // 清空, 让下一档从干净状态开始
  await fetch('http://127.0.0.1:8720/api/import/clear', { method: 'DELETE' });
  await sleep(400);
  await p.ev(`(function(){ S.topo=null;S.pkts=0;S.nodes=0;S.topoPan=null;S.topoT0=null;S.topoT1=null; })()`);
}
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
