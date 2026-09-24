import { openTab, sleep, P } from './u21_lib.mjs';
const p = await openTab('http://localhost:8720/#topo');
let st=null; for(let i=0;i<120;i++){await sleep(700); st=await p.ev(P.state); if(st&&st.nodes>0)break;}
const read=async(tag)=>{const v=await p.ev(`(function(){var c=window.__cy,gb=document.getElementById('cy-graph').getBoundingClientRect();
  var z=c.zoom(),sv=0,hid=0,rows=[];
  c.nodes().forEach(function(n){if(n.data('is_badge'))return;var to=parseFloat(n.style('text-opacity'));if(isNaN(to))to=1;
    if(to<0.5){hid++;return;}sv++;if(rows.length<2)rows.push({nd:Math.round(n.renderedWidth()),fs:Math.round(parseFloat(n.style('font-size'))*z*10)/10});});
  return {zoom:Math.round(z*1000)/1000,gh:Math.round(gb.height),vis:sv,hid:hid,sample:rows};})()`);
  console.log(tag, JSON.stringify(v));};
await read('面板展开(340px) [localStorage 记忆]:');
await p.ev(`document.getElementById('bp-tog').click()`); await sleep(1200);
await read('面板收起:');
await p.ev(`document.getElementById('bp-tog').click()`); await sleep(1200);
await p.close(); process.exit(0);
