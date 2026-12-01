// 四档素材 × R5-2 回归: 孤儿聚拢 / 稀疏弱化 / 越界 / 布局耗时
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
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
  ['876包/31节点',    'D:/tmp/r5/std-876.cubx'],
  ['11621包/9节点',   'D:/tmp/r5/g32-11k.cubx'],
  ['8435包/122节点',  'D:/tmp/r5/relay-122.cubx'],
  ['108324包/85节点', 'D:/tmp/r5/group-108k.cubx'],
  ['12206包/2825节点','C:/Users/Administrator/Desktop/zigbee_capture/test2-ubiqua-export.cubx'],
];

const p = await openTab(`${B}/#topo`);
await p.send('Network.enable', {});
await p.send('Network.setCacheDisabled', { cacheDisabled: true });
await sleep(2500);

const MEASURE = `(function(){
  var reg=document.getElementById('cy-graph')._cyreg, cy=reg&&reg.cy;
  if(!cy) return {err:'no cy'};
  var W=document.getElementById('cy-graph').clientWidth;
  var H=document.getElementById('cy-graph').clientHeight;
  var clipped=0, nodes=0, sparse=[], orphans=[];
  cy.nodes().forEach(function(n){
    if(n.data('is_badge'))return;
    nodes++;
    var b=n.renderedBoundingBox({includeLabels:true});
    if(b.x1<-2||b.y1<-2||b.x2>W+2||b.y2>H+2) clipped++;
    var cls=(n.classes()||[]).join(' ');
    if(cls.indexOf('sparse')>=0) sparse.push(n.data('aid'));
    if(cls.indexOf('orphan-node')>=0){
      var po=n.position();
      orphans.push(Math.round(Math.atan2(po.y,po.x)*180/Math.PI));
    }
  });
  orphans.sort(function(a,b){return a-b;});
  return {W:W,H:H,nodes:nodes,clipped:clipped,sparse:sparse.length,
    nOrphan:orphans.length,
    arcSpan: orphans.length>1 ? (orphans[orphans.length-1]-orphans[0]) : 0,
    zoom:cy.zoom().toFixed(3)};
})()`;

console.log('素材'.padEnd(20), '| 节点 | 孤儿 | 跨度 | 稀疏 | 越界 | zoom | 出图');
console.log('-'.repeat(76));

for (const [name, path] of MATERIALS) {
  await importFile(path);
  await p.ev(`location.hash='import'`); await sleep(900);
  await p.ev(`location.hash='topo'`);
  const t0 = await p.ev(`Math.round(performance.now())`);
  await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
    (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
     var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
     if((cv>0&&hid)||performance.now()-t>25000)return res(true);setTimeout(tick,8);})();});})()`);
  const t1 = await p.ev(`Math.round(performance.now())`);
  await sleep(800);   // 等 rAF 里的 fit-to-view 完成
  const m = await p.ev(MEASURE);
  if (m.err) { console.log(name.padEnd(20), '| 失败:', m.err); continue; }
  console.log(
    name.padEnd(20), '|', String(m.nodes).padStart(4), '|', String(m.nOrphan).padStart(4), '|',
    String(m.arcSpan + '°').padStart(4), '|', String(m.sparse).padStart(4), '|',
    (m.clipped === 0 ? '0 ✅' : m.clipped).toString().padStart(4), '|',
    m.zoom.padStart(5), '|', (t1 - t0) + 'ms'
  );
  await p.shot(`shots/R52-${name.replace(/[\/包节点]/g, '_')}.jpg`);
  await fetch(B + '/api/import/clear', { method: 'DELETE' });
  await sleep(400);
  await p.ev(`(function(){S.topo=null;S.pkts=0;S.nodes=0;S.topoPan=null;S.topoT0=null;S.topoT1=null;})()`);
}
console.log('\nEXC:', JSON.stringify(p.exceptions));
await p.close();
