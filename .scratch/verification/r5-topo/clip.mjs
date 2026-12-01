// 越界检测 — 用相对容器坐标 (renderedBoundingBox 本身就是相对容器的)
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const label = process.argv[2] || 'clip';

const p = await openTab('http://127.0.0.1:8720/#topo');
await p.send('Network.enable', {});
await p.send('Network.setCacheDisabled', { cacheDisabled: true });
await p.send('Page.reload');
await sleep(6000);

const r = await p.ev(`(function(){
  var reg=document.getElementById('cy-graph')._cyreg, cy=reg&&reg.cy;
  if(!cy) return {err:'no cy'};
  var W=document.getElementById('cy-graph').clientWidth;
  var H=document.getElementById('cy-graph').clientHeight;
  var clipped=[], nodes=0;
  cy.nodes().forEach(function(n){
    if(n.data('is_badge'))return;
    nodes++;
    var b=n.renderedBoundingBox({includeLabels:true});
    if(b.x1< -2||b.y1< -2||b.x2>W+2||b.y2>H+2)
      clipped.push({aid:n.data('aid'), x1:Math.round(b.x1),y1:Math.round(b.y1),
        x2:Math.round(b.x2),y2:Math.round(b.y2)});
  });
  var bb=cy.elements().renderedBoundingBox({includeLabels:true,includeOverlays:false});
  return {W:W,H:H,nodes:nodes,clipped:clipped,zoom:cy.zoom().toFixed(3),
    bb:{x1:Math.round(bb.x1),y1:Math.round(bb.y1),x2:Math.round(bb.x2),y2:Math.round(bb.y2)}};
})()`);

if (r.err) { console.log('失败:', r.err); await p.close(); process.exit(1); }
console.log(`===== ${label} =====`);
console.log(`画布 ${r.W}×${r.H} | zoom ${r.zoom} | 节点 ${r.nodes} | 越界 ${r.clipped.length}`);
console.log('元素总框:', JSON.stringify(r.bb));
if (r.clipped.length) {
  for (const c of r.clipped)
    console.log('  0x' + c.aid.toString(16).toUpperCase().padStart(4, '0'),
      `(${c.x1},${c.y1})-(${c.x2},${c.y2})`,
      c.y2 > r.H ? '↓超底部' : '', c.x2 > r.W ? '→超右侧' : '',
      c.x1 < 0 ? '←超左侧' : '', c.y1 < 0 ? '↑超顶部' : '');
}
await p.shot(`shots/${label}.jpg`);
console.log('EXC:', JSON.stringify(p.exceptions));
await p.close();
