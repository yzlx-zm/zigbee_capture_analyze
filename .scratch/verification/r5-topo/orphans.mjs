// 统计: 各素材的孤儿节点 (= 布局里无父可挂) 与稀疏节点分布
const B = 'http://127.0.0.1:8720';

async function importFile(path) {
  const fd = new FormData(); fd.append('path', path);
  const r = await (await fetch(B + '/api/import/local-cubx', { method: 'POST', body: fd })).json();
  for (let i = 0; i < 900; i++) {
    await new Promise(r => setTimeout(r, 400));
    const p = await (await fetch(B + '/api/import/progress?task_id=' + r.task_id)).json();
    if (p.status === 'done') return p.result;
    if (p.status === 'error') throw new Error(p.error);
  }
  throw new Error('timeout');
}

const MATERIALS = [
  ['876包/31节点',   'D:/tmp/r5/std-876.cubx'],
  ['11621包/9节点',  'D:/tmp/r5/g32-11k.cubx'],
  ['8435包/122节点', 'D:/tmp/r5/relay-122.cubx'],
  ['108324包/85节点','D:/tmp/r5/group-108k.cubx'],
];

console.log('素材'.padEnd(18), '| 显示节点 | 孤儿 | 稀疏(无证据&帧少) | 帧数分布 p25/p50/p75');
console.log('-'.repeat(84));

for (const [name, path] of MATERIALS) {
  await importFile(path);
  const j = await (await fetch(B + '/api/topology/events')).json();
  const ns = j.nodes || [];
  const snaps = j.link_snapshots || {};
  const byAid = {}; ns.forEach(n => byAid[n.aid] = n);

  // 孤儿 = parent 为 null 或 parent 不在节点集 (与 buildRadialTree 的判据一致)
  const orphan = ns.filter(n => n.aid !== 0 && (n.parent == null || !byAid[n.parent]));
  // 稀疏 = 完全无链路证据 (无 parent / 无快照段 / 无 downlink)
  const noEvidence = ns.filter(n =>
    n.aid !== 0 && n.parent == null && !((snaps['' + n.aid] || []).length) && !((n.downlink || []).length));

  const seens = ns.map(n => n.seen).sort((a, b) => a - b);
  const q = p => seens[Math.floor(seens.length * p)] || 0;

  console.log(name.padEnd(18), '|', String(ns.length).padStart(8), '|',
    String(orphan.length).padStart(4), '|', String(noEvidence.length).padStart(17), '|',
    `${q(.25)}/${q(.5)}/${q(.75)}`);

  if (noEvidence.length && noEvidence.length <= 8)
    for (const n of noEvidence)
      console.log('     └ 无证据: 0x' + n.aid.toString(16).toUpperCase().padStart(4, '0'),
        'seen=' + n.seen, n.device_type);
}
await fetch(B + '/api/import/clear', { method: 'DELETE' });
