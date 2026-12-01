// R5 实测工具 (改代码前后共用) — 从 hashchange 起, 到"图上真的出现画布"为止
// 记录: 空白窗口时长 / 遮罩是否可见 / events 请求次数与耗时
// 用法: node measure.mjs <label>
import { openTab, sleep } from '../t3-manual/shot_lib.mjs';

const label = process.argv[2] || 'run';

const RECORDER = String.raw`
(function(){
  if (window.__r5) return;
  var R = window.__r5 = { marks: [], reqs: [], t0: null };
  var t0 = performance.now();
  R.t0 = t0;
  // 记录一次状态快照
  function snap(reason){
    var load = document.getElementById('cy-load');
    var graph = document.getElementById('cy-graph');
    var s = {
      t: Math.round(performance.now() - t0),
      why: reason,
      canv: document.querySelectorAll('#cy-graph canvas').length,
      maskShown: load ? !load.classList.contains('hidden') : null,
      tinfo: (document.getElementById('tinfo')||{}).textContent || '',
      hasEmpty: !!document.querySelector('.empty-guide'),
      mcKids: (document.getElementById('mc')||{}).children ? document.getElementById('mc').children.length : -1
    };
    var prev = R.marks.length ? R.marks[R.marks.length-1] : null;
    if (prev && prev.canv===s.canv && prev.maskShown===s.maskShown && prev.tinfo===s.tinfo
        && prev.hasEmpty===s.hasEmpty && prev.mcKids===s.mcKids) return;
    R.marks.push(s);
  }
  // rAF 采样 (~16ms 分辨率)
  (function loop(){ snap('raf'); requestAnimationFrame(loop); })();
  // fetch 计时
  var _f = window.fetch;
  window.fetch = function(u, o){
    var url = typeof u === 'string' ? u : (u && u.url) || '';
    var rec = { url: url, start: Math.round(performance.now() - t0), end: null, ms: null };
    R.reqs.push(rec);
    var p = _f.apply(this, arguments);
    if (p && p.then) p.then(function(){ rec.end = Math.round(performance.now()-t0); rec.ms = rec.end - rec.start; },
                            function(){ rec.end = Math.round(performance.now()-t0); rec.ms = rec.end - rec.start; rec.fail = true; });
    return p;
  };
  // hashchange 打点
  window.addEventListener('hashchange', function(){
    R.marks.push({ t: Math.round(performance.now()-t0), why: 'hashchange->' + location.hash, canv: document.querySelectorAll('#cy-graph canvas').length,
      maskShown: (function(){var l=document.getElementById('cy-load');return l?!l.classList.contains('hidden'):null;})(),
      tinfo:'', hasEmpty:false, mcKids:-1 });
  });
  R.reset = function(){ R.marks = []; R.reqs = []; R.t0 = performance.now(); t0 = R.t0; };
  R.dump = function(){ return { marks: R.marks, reqs: R.reqs }; };
})();
`;

const p = await openTab('http://127.0.0.1:8720/#import');
await p.send('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });
await p.send('Page.reload');
await sleep(3000);   // 等模块加载 (recorder 已在 reload 前注入)

async function measure(tag, steps) {
  await p.ev(`window.__r5.reset()`);
  for (const s of steps) {
    if (s.wait) { await sleep(s.wait); continue; }
    await p.ev(s);
  }
  // 等出图 (最多 20s)
  await p.ev(`(function(){ return new Promise(function(res){
    var t=performance.now();
    (function tick(){
      var cv=document.querySelectorAll('#cy-graph canvas').length;
      var l=document.getElementById('cy-load');
      var hidden=l?l.classList.contains('hidden'):true;
      if((cv>0&&hidden)||performance.now()-t>20000) return res(cv>0&&hidden);
      setTimeout(tick,8);
    })();
  }); })()`);
  const d = await p.ev(`window.__r5.dump()`);
  // 只打印 events 相关请求
  const evReqs = d.reqs.filter(r => r.url.indexOf('/api/topology/events') >= 0);
  const stReqs = d.reqs.filter(r => r.url.indexOf('/api/import/status') >= 0);
  console.log(`\n===== ${label} · ${tag} =====`);
  console.log('标记序列:');
  for (const m of d.marks) console.log('  ', JSON.stringify(m));
  console.log('events 请求:', JSON.stringify(evReqs.map(r => ({ms: r.ms, fail: !!r.fail, len: r.url.length}))), '次数=', evReqs.length);
  console.log('status 请求:', JSON.stringify(stReqs.map(r => ({ms: r.ms}))), '次数=', stReqs.length);
  return { marks: d.marks, evReqs, stReqs };
}

// ① 首次进入拓扑页
const first = await measure('① 首次进入', [`location.hash='topo'`]);
// ② 切走(报文) 再切回
const back1 = await measure('② 切走再切回', [`location.hash='tl'`, {wait:1200}, `location.hash='topo'`]);
// ③ 再切一次
const back2 = await measure('③ 第二次切回', [`location.hash='nodes'`, {wait:1200}, `location.hash='topo'`]);

await p.shot(`shots/${label}-topo.jpg`);
console.log('\nEXCEPTIONS:', JSON.stringify(p.exceptions));
await p.close();

// ── 汇总: 空白窗口 = 从 hash 切到 #topo, 到 canvas 出现 (真正"用户看到图"的时刻) ──
function blankWindow(mv) {
  const marks = mv.marks || [];
  // 找最后一次切到 #topo
  let hi = -1;
  for (let i = 0; i < marks.length; i++) if (marks[i].why === 'hashchange->#topo') hi = i;
  if (hi < 0) return null;
  for (let i = hi; i < marks.length; i++) if (marks[i].canv > 0) return marks[i].t - marks[hi].t;
  return null;
}
console.log('\n===== 汇总 =====');
for (const [n, mv] of [['首次', first], ['切回1', back1], ['切回2', back2]]) {
  const bw = blankWindow(mv);
  const maskOn = mv.marks.filter(m => m.maskShown === true).length;
  console.log(`${n}: 空白窗口=${bw==null?'无法判定':bw+'ms'} | events请求=${mv.evReqs.length} | events耗时=${mv.evReqs.map(r=>r.ms).join(',')}ms | 遮罩可见帧数=${maskOn}`);
}
