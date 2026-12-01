// R6 现状探测: 各页面"进入后立刻切走", 收集迟到回调导致的异常
// 用法: node .scratch/verification/r6-pollution/probe.mjs
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';
const BASE = 'http://127.0.0.1:8720/';

let p = await openTab(BASE + '#import');
await sleep(1500);

for (const pg of ['topo', 'tl', 'nodes', 'diag']) {
  p.exceptions.length = 0;
  await p.ev(`location.hash='#${pg}'`);
  await sleep(300);
  await p.ev(`location.hash='#import'`);
  await sleep(4000);
  console.log(`[${pg}] 切走后 4s 异常数: ${p.exceptions.length}`, p.exceptions.slice(0, 3));
}

await p.close();
