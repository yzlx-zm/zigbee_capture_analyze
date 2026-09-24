import { openTab, sleep, P } from './u21_lib.mjs';
const p = await openTab('http://localhost:8720/#topo');
let st=null; for(let i=0;i<120;i++){await sleep(700); st=await p.ev(P.state); if(st&&st.nodes>0)break;}
const r = await p.ev(`(function(){
  var c=window.__cy, arr=[];
  c.nodes().forEach(function(n){
    if(n.data('is_badge'))return;
    var to=parseFloat(n.style('text-opacity')); if(isNaN(to))to=1;
    if(to<0.5)return;
    var pos=n.position(), bb=n.boundingBox();
    arr.push({aid:'0x'+Number(n.data('aid')).toString(16).toUpperCase(),x:Math.round(pos.x),y:Math.round(pos.y),
      R:Math.round(Math.sqrt(pos.x*pos.x+pos.y*pos.y)),th:Math.round(Math.atan2(pos.y,pos.x)*180/Math.PI),
      ha:n.style('text-halign'),va:n.style('text-valign'),
      bx:[Math.round(bb.x1),Math.round(bb.y1),Math.round(bb.x2),Math.round(bb.y2)]});
  });
  var ov=[];
  for(var i=0;i<arr.length;i++)for(var j=i+1;j<arr.length;j++){
    var A=arr[i].bx,B=arr[j].bx;
    var ox=Math.min(A[2],B[2])-Math.max(A[0],B[0]), oy=Math.min(A[3],B[3])-Math.max(A[1],B[1]);
    if(ox>6&&oy>6)ov.push([arr[i].aid,arr[j].aid,ox+'x'+oy,JSON.stringify(arr[i]),JSON.stringify(arr[j])]);
  }
  return {n:arr.length, ov:ov};})()`);
console.log('可见标签 '+r.n+' 个, >6px 重叠 '+r.ov.length+' 对');
r.ov.forEach(x=>{console.log(' 对:',x[0],x[1],x[2]);console.log('   A:',x[3]);console.log('   B:',x[4]);});
await p.close(); process.exit(0);
