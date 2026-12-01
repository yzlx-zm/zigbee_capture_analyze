// 复核: 时间窗变化后, 缓存路径的滑块/标签是否同步 (数据本身不随时间窗变, 原行为也不重发)
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const p = await openTab('http://127.0.0.1:8720/#topo');
await sleep(3000);
const snap = () => p.ev(`JSON.stringify({
  slider: (document.getElementById('tsl')||{}).value,
  label: (document.getElementById('ttime-label')||{}).textContent,
  t0: (document.getElementById('ts-t0')||{}).textContent,
  t1: (document.getElementById('ts-t1')||{}).textContent,
  win: (document.getElementById('twin-size')||{}).value,
  st: window.S.topoT0+'~'+window.S.topoT1
})`).then(JSON.parse);

console.log('初始:', JSON.stringify(await snap()));
await p.ev(`(function(){window.S.topoT0='15:40:00';window.S.topoT1='15:44:59';})()`);
await p.ev(`location.hash='nodes'`); await sleep(900);
await p.ev(`location.hash='topo'`); await sleep(1200);
console.log('设 15:40:00~15:44:59 后切回:', JSON.stringify(await snap()));

// 清掉窗口再切回
await p.ev(`(function(){window.S.topoT0=null;window.S.topoT1=null;})()`);
await p.ev(`location.hash='nodes'`); await sleep(900);
await p.ev(`location.hash='topo'`); await sleep(1200);
console.log('清空窗口后切回:', JSON.stringify(await snap()));
console.log('EXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
