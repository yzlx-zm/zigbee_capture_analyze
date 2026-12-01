// 多 PAN 素材: 换 PAN 必须重新请求, 换完再切走切回必须走缓存且数据是当前 PAN 的
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(3500);

await p.ev(`window.__ev=0;var _f=window.fetch;window.fetch=function(u){var s=typeof u==='string'?u:(u&&u.url)||'';if(s.indexOf('/api/topology/events')>=0)window.__ev++;return _f.apply(this,arguments);}`);
const snap = () => p.ev(`JSON.stringify({
  tinfo:(document.getElementById('tinfo')||{}).textContent||'',
  panInput:(document.getElementById('tpan')||{}).value,
  topoPan: window.S.topoPan,
  nodes:(window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null,
  ev: window.__ev
})`).then(JSON.parse);
const drawn = () => p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){var cv=document.querySelectorAll('#cy-graph canvas').length;
   var l=document.getElementById('cy-load');var hid=l?l.classList.contains('hidden'):true;
   if((cv>0&&hid)||performance.now()-t>20000)return res(true);setTimeout(tick,8);})();});})()`);

const s0 = await snap();
console.log('初始 (主PAN):', JSON.stringify(s0));

// 点第 2 个 PAN
const pans = await p.ev(`JSON.stringify(Array.from(document.querySelectorAll('.pan-row')).map(function(r){return {pan:r.dataset.pan,label:r.children[0].textContent};}))`).then(JSON.parse);
console.log('PAN 列表:', JSON.stringify(pans.slice(0,4)));
await p.ev(`document.querySelectorAll('.pan-row')[1].click()`);
await drawn(); await sleep(800);
const s1 = await snap();
console.log('换第2个PAN后:', JSON.stringify(s1));
console.log('  → 是否重新请求:', s1.ev > s0.ev ? '✅' : '❌',
            '| 节点数变化:', s1.nodes !== s0.nodes ? '✅' : '(相同)');

// 换完切走切回 → 应该是缓存命中, 且还是第2个PAN的数据
await p.ev(`location.hash='nodes'`); await sleep(900);
await p.ev(`location.hash='topo'`); await drawn(); await sleep(500);
const s2 = await snap();
console.log('切走切回后:', JSON.stringify(s2));
console.log('  → 切回是否发请求:', s2.ev === s1.ev ? '✅ 无请求' : '❌ 又发了 ' + (s2.ev - s1.ev) + ' 次',
            '| 仍是第2个PAN:', s2.nodes === s1.nodes ? '✅' : '❌ 数据被重置');

// 重置回全量
await p.ev(`document.getElementById('trst').click()`);
await drawn(); await sleep(600);
const s3 = await snap();
console.log('点重置后:', JSON.stringify(s3));
console.log('  → 是否重新请求:', s3.ev > s2.ev ? '✅' : '❌');

console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
