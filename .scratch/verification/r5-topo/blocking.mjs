// 验证: /api/topology/graph (1.3s 同步 CPU 活) 是否阻塞其它请求
const B = 'http://127.0.0.1:8720';
const t = () => Math.round(performance.now());

async function timeIt(label, fn) {
  const s = t();
  const r = await fn();
  return { label, ms: t() - s, r };
}

console.log('=== 1) 基线: 单独请求 events ===');
let a = await timeIt('events(alone)', () => fetch(B + '/api/topology/events').then(r => r.arrayBuffer()));
console.log(' ', a.label, a.ms + 'ms');

console.log('=== 2) 并发: graph 在跑时, events + status 要等多久 ===');
const graphP = fetch(B + '/api/topology/graph').then(r => r.arrayBuffer());
await new Promise(r => setTimeout(r, 30));   // 确保 graph 已经进到 CPU 段
const evP = timeIt('events(during graph)', () => fetch(B + '/api/topology/events').then(r => r.arrayBuffer()));
const stP = timeIt('status(during graph)', () => fetch(B + '/api/import/status').then(r => r.arrayBuffer()));
const g = await timeIt('graph(itself)', () => graphP);
const [ev, st] = await Promise.all([evP, stP]);
console.log(' ', g.label, g.ms + 'ms');
console.log(' ', ev.label, ev.ms + 'ms   ← 拓扑页要等这个');
console.log(' ', st.label, st.ms + 'ms   ← 拓扑页 init 要先等这个');
