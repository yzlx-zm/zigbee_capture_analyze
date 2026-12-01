// R5-2 验证: 孤儿聚拢 + 稀疏弱化 前后对照
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const label = process.argv[2] || 'run';
const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(4000);

const r = await p.ev(`(function(){
  var reg=document.getElementById('cy-graph')._cyreg, cy=reg&&reg.cy;
  if(!cy) return {err:'no cy'};
  var nodes=[], orphanSet={};
  cy.nodes().forEach(function(n){
    if(n.data('is_badge'))return;
    var po=n.position();
    var cls=(n.classes()||[]).join(' ');
    nodes.push({
      aid:n.data('aid'), seen:n.data('seen'), dt:n.data('device_type'),
      x:Math.round(po.x), y:Math.round(po.y),
      r:Math.round(Math.sqrt(po.x*po.x+po.y*po.y)),
      ang:Math.round(Math.atan2(po.y,po.x)*180/Math.PI),
      sparse:cls.indexOf('sparse')>=0, orphan:cls.indexOf('orphan-node')>=0,
      cls:cls,
      w:Math.round(n.width()), op:Number(n.style('opacity')).toFixed(2),
      to:Number(n.style('text-opacity')).toFixed(2)
    });
  });
  return nodes;
})()`);

if (r && r.err) { console.log('读取失败:', r.err); await p.close(); process.exit(1); }

const orphans = r.filter(n => n.orphan);
const sparse = r.filter(n => n.sparse);
const rings = {};
r.forEach(n => { rings[n.r] = (rings[n.r] || 0) + 1; });

console.log(`===== ${label} =====`);
console.log('渲染节点:', r.length, '| 孤儿:', orphans.length, '| 稀疏(弱化):', sparse.length);
console.log('\n环半径分布:');
for (const R of Object.keys(rings).map(Number).sort((a, b) => a - b))
  console.log('  r=' + String(R).padStart(5), '节点', String(rings[R]).padStart(3),
    '| 平均弧长', R === 0 ? '—' : Math.round(2 * Math.PI * R / rings[R]) + 'px');

if (orphans.length) {
  const angs = orphans.map(n => n.ang).sort((a, b) => a - b);
  const span = angs.length > 1 ? angs[angs.length - 1] - angs[0] : 0;
  console.log('\n孤儿角度分布:', angs.join('°, ') + '°');
  console.log('  → 角度跨度:', span + '°', span <= 95 ? '✅ 聚拢 (≤90°)' : '❌ 仍然铺开');
  console.log('  孤儿明细:');
  for (const n of orphans.sort((a, b) => a.seen - b.seen))
    console.log('   0x' + n.aid.toString(16).toUpperCase().padStart(4, '0'),
      'seen=' + String(n.seen).padStart(4), 'r=' + n.r, '角=' + n.ang + '°',
      '尺寸=' + n.w + 'px', '透明=' + n.op, '字透明=' + n.to);
}
if (sparse.length) {
  console.log('\n稀疏弱化节点:');
  for (const n of sparse)
    console.log('   0x' + n.aid.toString(16).toUpperCase().padStart(4, '0'),
      'seen=' + String(n.seen).padStart(4), '尺寸=' + n.w + 'px',
      '透明=' + n.op, '字透明=' + n.to);
  const bad = sparse.filter(n => n.w > 16 || Number(n.op) > 0.6);
  console.log('  → 弱化生效:', bad.length === 0 ? '✅' : '❌ ' + bad.length + ' 个未生效');
}

await p.shot(`shots/${label}.jpg`);
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
