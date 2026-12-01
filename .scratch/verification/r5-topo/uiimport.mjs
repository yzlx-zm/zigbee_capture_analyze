// 真实 UI 导入路径: 在导入页选文件 → 导入中转去报文页 → 完成后回拓扑页必须看到新数据
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const B = 'http://127.0.0.1:8720';

async function importViaApi(path) {
  const fd = new FormData(); fd.append('path', path);
  const r = await (await fetch(B + '/api/import/local-cubx', { method: 'POST', body: fd })).json();
  for (let i = 0; i < 900; i++) {
    await new Promise(r => setTimeout(r, 400));
    const p = await (await fetch(B + '/api/import/progress?task_id=' + r.task_id)).json();
    if (p.status === 'done') return p.result;
    if (p.status === 'error') throw new Error(p.error);
  }
  throw new Error('timeout');
}

// 准备旧数据: 876 包
await fetch(B + '/api/import/clear', { method: 'DELETE' });
await sleep(500);
await importViaApi('D:/tmp/r5/std-876.cubx');

const p = await openTab(`${B}/#import`);
await sleep(2500);

// ── 先在拓扑页建立缓存 (旧素材) ──
await p.ev(`location.hash='topo'`);
await sleep(2000);
const before = await p.ev(`JSON.stringify({
  nodes:(window.S&&window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null,
  tinfo:(document.getElementById('tinfo')||{}).textContent||''
})`).then(JSON.parse);
console.log('旧素材 (876包) 拓扑:', JSON.stringify(before));

// ── 用真实 UI 文件输入导入新素材 (720KB < 1MB → 不走拆分面板) ──
await p.ev(`location.hash='import'`);   // 文件输入在导入页
await sleep(1200);
const obj = await p.send('Runtime.evaluate', { expression: `document.getElementById('pfinp')`, returnByValue: false });
const objectId = obj.result?.result?.objectId;
console.log('#pfinp objectId:', objectId);
await p.send('DOM.setFileInputFiles', { objectId, files: ['D:\\tmp\\r5\\g32-11k.cubx'] });
await p.ev(`(function(){var el=document.getElementById('pfinp');el.dispatchEvent(new Event('change',{bubbles:true}));})()`);
console.log('已注入文件, 开始导入...');

// ── 导入期间切到报文页 (模拟用户中途离开) ──
await sleep(300);
await p.ev(`location.hash='tl'`);
console.log('已切到报文页, 等待导入完成...');

// 等顶栏出现 ✅ 完成
const done = await p.ev(`(function(){return new Promise(function(res){var t=performance.now();
  (function tick(){
    var sb=document.getElementById('sb');
    var txt=sb?sb.textContent:'';
    if(txt.indexOf('完成')>=0||txt.indexOf('失败')>=0) return res(txt);
    if(performance.now()-t>120000) return res('TIMEOUT:'+txt);
    setTimeout(tick,300);})();});})()`);
console.log('顶栏状态:', done);

// ── 回拓扑页: 必须是新数据 ──
await p.ev(`window.__cnt=0; var _f=window.fetch; if(!window.__patched){window.__patched=1; window.fetch=function(u){var s=typeof u==='string'?u:(u&&u.url)||''; if(s.indexOf('/api/topology/events')>=0)window.__cnt++; return _f.apply(this,arguments);};}`);
await p.ev(`location.hash='topo'`);
await sleep(2500);
const after = await p.ev(`JSON.stringify({
  nodes:(window.S&&window.S.topo&&window.S.topo.nodes)?window.S.topo.nodes.length:null,
  tinfo:(document.getElementById('tinfo')||{}).textContent||'',
  eventsReq: window.__cnt||0
})`).then(JSON.parse);
console.log('新素材 (11621包) 拓扑:', JSON.stringify(after));

const ok = before.nodes !== after.nodes && after.eventsReq >= 1;
console.log('\n结论:', ok ? '✅ 新导入的数据被正确加载 (重新请求了 events)' : '❌ 看到了旧缓存');
console.log('EXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();
