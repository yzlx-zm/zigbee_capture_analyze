// 调研: 稀疏设备(帧数少)在拓扑图上的落位 — 有多少在孤儿环, 多少挂在树上
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(3500);

const r = await p.ev(`(function(){
  var d = window.S.topo; if(!d) return 'no data';
  var ns = d.nodes||[];
  // 从 cy 取每个节点的实际坐标与类
  var cy = window.cy || null;
  // 用 DOM 数据替代: 读 canvas 不行, 用 S.topo + link_snapshots 推断
  var out = ns.map(function(n){
    return { aid:n.aid, seen:n.seen, dt:n.device_type, online:n.online,
             parent:n.parent, hasSnap: !!(d.link_snapshots && d.link_snapshots[''+n.aid]) };
  });
  out.sort(function(a,b){return a.seen-b.seen;});
  return out;
})()`);
if (typeof r === 'string') { console.log(r); await p.close(); process.exit(0); }

console.log('节点数:', r.length);
console.log('\n按帧数从少到多 (前 15):');
console.log('地址    | 帧数 | 类型       | online | parent | 有链路快照');
console.log('-'.repeat(70));
for (const n of r.slice(0, 15)) {
  console.log(
    ('0x' + n.aid.toString(16).toUpperCase().padStart(4,'0')).padEnd(7), '|',
    String(n.seen).padStart(4), '|', String(n.dt).padEnd(10), '|',
    String(n.online).padEnd(6), '|',
    (n.parent == null ? '—— ' : '0x' + n.parent.toString(16)).padEnd(6), '|',
    n.hasSnap ? '有' : '—'
  );
}
const sparse = r.filter(n => n.seen < 1000);
console.log('\n帧数 <1000 的节点:', sparse.length, '/', r.length);
console.log('其中 parent==null:', sparse.filter(n => n.parent == null).length);
console.log('其中 device_type:', JSON.stringify(sparse.reduce((a,n)=>{a[n.dt]=(a[n.dt]||0)+1;return a;},{})));

// 从 cy 读实际坐标 (cytoscape 会在容器上挂 _cyreg.cy)
const pos = await p.ev(`(function(){
  try{
    var reg = document.getElementById('cy-graph')._cyreg;
    var cy = reg && reg.cy; if(!cy) return {err:'no cy'};
    var out=[];
    cy.nodes().forEach(function(n){
      if(n.data('is_badge')){ out.push({badge:true, label:n.data('label')||''}); return; }
      var bb=n.boundingBox(), po=n.position();
      out.push({ aid:n.data('aid'), seen:n.data('seen'), label:String(n.data('label')||'').split('\\n')[0],
        x:Math.round(po.x), y:Math.round(po.y), r:Math.round(Math.sqrt(po.x*po.x+po.y*po.y)),
        dt:n.data('device_type'), cls:(n.classes()||[]).join(' ') });
    });
    return out;
  }catch(e){ return {err:e.message}; }
})()`);

if (pos && pos.err) { console.log('读取 cy 失败:', pos.err); }
else {
  const nodes = pos.filter(x => !x.badge && x.aid != null);
  const badges = pos.filter(x => x.badge);
  const radii = [...new Set(nodes.map(n => n.r))].sort((a,b)=>a-b);
  console.log('\\n实际渲染节点:', nodes.length, '| 聚合徽章:', badges.length);
  console.log('半径环:', radii.join(', '));

  // 最外圈 = 半径最大的那批
  const maxR = radii[radii.length-1];
  const outer = nodes.filter(n => n.r === maxR);
  console.log('\\n最外圈 (r=' + maxR + ') 共', outer.length, '个:');
  for (const n of outer.sort((a,b)=>a.seen-b.seen))
    console.log('  ', (n.label||'').padEnd(9), 'seen=' + String(n.seen).padStart(4), n.dt.padEnd(11), '类=' + n.cls);
}
await p.shot('shots/sparse-before.jpg');
console.log('EXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
