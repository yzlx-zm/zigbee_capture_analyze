// 证据截图: 首次加载时的遮罩 (用网络延迟让遮罩停留, 否则 100ms 就结束抓不到)
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(2000);   // 先用正常速度加载一次, 让模块就绪

// 重新载入页面并人为加 1.2s 网络延迟 → 首次进入必走"未命中"分支, 遮罩可见
await p.send('Network.enable', {});
await p.send('Network.emulateNetworkConditions', {
  offline: false, latency: 1200, downloadThroughput: -1, uploadThroughput: -1
});
await p.send('Page.reload');
// 等遮罩真的出现 (加延迟后模块加载也变慢, 固定 sleep 会查早)
const appeared = await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){
    var l=document.getElementById('cy-load');
    if(l && !l.classList.contains('hidden')) return res(true);
    if(performance.now()-t>20000) return res(false);
    setTimeout(tick,50);})();});})()`);
console.log('遮罩出现:', appeared);

const st = await p.ev(`JSON.stringify({
  maskVisible: (function(){var l=document.getElementById('cy-load');return l? !l.classList.contains('hidden') : null;})(),
  maskBg: (function(){var l=document.getElementById('cy-load');return l? getComputedStyle(l).backgroundColor : null;})(),
  maskText: (function(){var l=document.getElementById('cy-load');return l? l.innerText.replace(/\\s+/g,' ') : null;})(),
  barVisible: !!document.querySelector('.cy-load-bar i'),
  maskBox: (function(){var l=document.getElementById('cy-load');if(!l)return null;var r=l.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};})(),
  pageBox: (function(){var g=document.querySelector('.page');if(!g)return null;var r=g.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)};})(),
  sideWidth: (function(){var s=document.getElementById('tside');return s?Math.round(s.getBoundingClientRect().width):null;})(),
  blocked: (function(){var g=document.querySelector('.page');return g?g.classList.contains('cy-load-block'):null;})()
})`).then(JSON.parse);
console.log('加载中状态:', JSON.stringify(st));
await p.shot('shots/after-loading-mask.jpg');

// 恢复正常网络, 等加载完成
await p.send('Network.emulateNetworkConditions', {
  offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1
});
await sleep(3000);
const st2 = await p.ev(`JSON.stringify({
  maskVisible: (function(){var l=document.getElementById('cy-load');return l? !l.classList.contains('hidden') : null;})(),
  canv: document.querySelectorAll('#cy-graph canvas').length,
  tinfo: (document.getElementById('tinfo')||{}).textContent||''
})`).then(JSON.parse);
console.log('加载完成后:', JSON.stringify(st2));
await p.shot('shots/after-loaded.jpg');
console.log('EXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
