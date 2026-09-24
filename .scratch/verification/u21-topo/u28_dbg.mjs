import { openTab, sleep, P } from './u21_lib.mjs';
const p = await openTab('http://localhost:8720/#topo');
let st=null; for(let i=0;i<120;i++){await sleep(700); st=await p.ev(P.state); if(st&&st.nodes>0)break;}
const r = await p.ev(`(function(){
  var c=window.__cy, ns=[];
  c.nodes().forEach(function(n){if(n.data('is_badge'))return;
    var pos=n.position(); ns.push({n:n,aid:Number(n.data('aid')),r:Math.sqrt(pos.x*pos.x+pos.y*pos.y),
      th:Math.atan2(pos.y,pos.x),to:parseFloat(n.style('text-opacity'))||0});});
  // 按半径分组 (环)
  var rings={};
  ns.forEach(function(o){var k=Math.round(o.r/5)*5;(rings[k]=rings[k]||[]).push(o);});
  var out=[];
  for(var R in rings){
    var arr=rings[R].sort(function(a,b){return a.th-b.th;});
    var chords=[];
    for(var i=0;i<arr.length;i++){
      var nx=arr[(i+1)%arr.length];
      var d=((nx.th-arr[i].th)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);
      chords.push(Math.round(d*arr[i].r));}
    var hid=arr.filter(function(o){return o.to<0.5;});
    out.push({R:+R,n:arr.length,minChord:Math.min.apply(null,chords),
      hid:hid.length, hidChords:hid.slice(0,6).map(function(o,i){
        var i2=arr.indexOf(o); var px=arr[(i2-1+arr.length)%arr.length], nxp=arr[(i2+1)%arr.length];
        var c1=Math.abs(o.th-px.th)*o.r, c2=Math.abs(nxp.th-o.th)*o.r;
        return Math.round(Math.min(c1,c2));})});
  }
  return {zoom:Math.round(c.zoom()*1000)/1000, rings:out};})()`);
console.log(JSON.stringify(r, null, 1));
await p.close(); process.exit(0);
