// U26 诊断: ①页面切换回拓扑要多久 ②当前可读性数字 (fit/字号/可见标签数)
import { openTab, sleep, P } from './u21_lib.mjs';
const p = await openTab('http://localhost:8720/#topo');
let st=null; for(let i=0;i<120;i++){await sleep(700); st=await p.ev(P.state); if(st&&st.nodes>0)break;}
console.log('① 首次进拓扑:', JSON.stringify(st));
const readNet = async (label) => {
  const net = await p.ev('window.__net||[]');
  const last = net.slice(-6).map(n=>`${n.dur}ms ${n.u}`).join(' | ');
  console.log('   ['+label+'] 最近请求: '+last);
};
await readNet('首次');
// 切到诊断页 (触发检测器计算), 再切回拓扑
const t0=Date.now();
await p.ev(`location.hash='diag'`); await sleep(9000);
console.log('  切到诊断页 +9s 完成');
const t1=Date.now();
await p.ev(`location.hash='topo'`);
let back=null;
for(let i=0;i<120;i++){ await sleep(500); back=await p.ev(P.state); if(back&&back.nodes>0) break; }
console.log('② 切回拓扑耗时: '+(Date.now()-t1)+'ms → '+JSON.stringify(back));
await readNet('切回');
// 可读性数字
const vis = await p.ev(`(function(){
  var c=window.__cy, gb=document.getElementById('cy-graph').getBoundingClientRect();
  var z=c.zoom(), sv=0, hid=0, rows=[];
  c.nodes().forEach(function(n){
    if(n.data('is_badge'))return;
    var to=parseFloat(n.style('text-opacity')); if(isNaN(to))to=1;
    if(to<0.5){hid++;return;}
    sv++;
    if(rows.length<5)rows.push({aid:'0x'+Number(n.data('aid')).toString(16).toUpperCase(),
      nd:Math.round(n.renderedWidth()), fs:Math.round(parseFloat(n.style('font-size'))*z*10)/10});
  });
  return {zoom:Math.round(z*1000)/1000, container:[Math.round(gb.width),Math.round(gb.height)],
    nodes:c.nodes().length, labelsVisible:sv, labelsHidden:hid, sample:rows,
    bp:Math.round(document.getElementById('bottom-panels').getBoundingClientRect().height)};})()`);
console.log('③ 当前视图: ', JSON.stringify(vis));
await p.shot('u26_current.jpg');
await p.close(); process.exit(0);
