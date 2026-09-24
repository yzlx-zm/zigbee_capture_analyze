import { openTab, sleep } from './u21_lib.mjs';
const p = await openTab('http://localhost:8720/#topo');
await sleep(8000);
const r = await p.ev(`(async function(){
  var res=performance.getEntriesByType('resource').filter(function(x){return x.name.indexOf('topo.js')>=0;})
    .map(function(x){return {u:x.name, size:x.transferSize, dur:Math.round(x.duration)};});
  var out={resources:res};
  if(res.length){
    var t=await fetch(res[0].u).then(function(r2){return r2.text();});
    out.len=t.length;
    out.hasNew= t.indexOf('R_TANG_H1    = 56')>=0;
    out.hasOld= t.indexOf('R_GAP_SPARSE')>=0;
    out.marker56 = t.indexOf('R_TANG_H1    = 56');
    out.markerCap = t.indexOf('可读性半径上限');
    out.markerRestore = t.indexOf('必须**同时还原 r**');
  }
  return out;})()`);
console.log(JSON.stringify(r, null, 1).slice(0,800));
await p.close(); process.exit(0);
