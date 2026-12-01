// 导入素材 (本地路径, ASCII 名) + 轮询到完成
// 用法: node import.mjs <ascii-path>
const path = process.argv[2];
if (!path) { console.error('用法: node import.mjs <ascii-path>'); process.exit(1); }
const r = await fetch('http://127.0.0.1:8720/api/import/local-cubx', {
  method: 'POST',
  body: (() => { const f = new FormData(); f.append('path', path); return f; })(),
});
const j = await r.json();
if (!j.ok) { console.error('导入启动失败:', JSON.stringify(j)); process.exit(1); }
console.log('task:', j.task_id);
for (let i = 0; i < 600; i++) {
  await new Promise(r => setTimeout(r, 500));
  const p = await (await fetch('http://127.0.0.1:8720/api/import/progress?task_id=' + j.task_id)).json();
  if (p.status === 'done') {
    const res = p.result || {};
    console.log('DONE packets=', res.packets, 'nodes=', res.nodes, 'file_type=', res.file_type);
    process.exit(0);
  }
  if (p.status === 'error') { console.error('ERR:', p.error); process.exit(1); }
  if (i % 10 === 0) console.log(' ', p.status, p.stage || '', p.percent != null ? p.percent + '%' : '');
}
console.error('timeout'); process.exit(1);
