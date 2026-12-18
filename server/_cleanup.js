const Database = require('better-sqlite3');
const fs = require('fs');
const http = require('http');

function req(port, path, method, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request({ host: '127.0.0.1', port, path, method, headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}, data ? { 'Content-Length': data.length } : {}) }, (res) => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const SEC = { 'X-Internal-Secret': 'gitmkc_internal_2026' };
  // 1) 删测试仓库 lic-badge-probe
  let r = await req(8091, '/internal/delete', 'POST', { owner: 'tuanzhangmc', repo: 'lic-badge-probe' }, SEC);
  console.log('del lic-badge-probe:', r.status, r.body);
  // 2) SQLite 删会话
  const db = new Database('/var/www/xiaoheiwo/htdocs/gitmkc-data/gitmkc.db');
  const info = db.prepare('DELETE FROM sessions WHERE key = ?').run('deploy_verify_lic_001');
  console.log('sqlite sess deleted:', info.changes);
  db.close();
  // 3) JSON sessions 删会话（8091 用）
  const P = '/var/www/xiaoheiwo/htdocs/gitmkc-data/sessions.json';
  const d = JSON.parse(fs.readFileSync(P, 'utf-8'));
  delete d['deploy_verify_lic_001'];
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log('json sess deleted');
  // 4) 确认清理
  r = await req(8091, '/api/repos/tuanzhangmc/lic-badge-probe/meta', 'GET');
  console.log('probe repo now:', r.status);
})().catch(e => { console.error('ERR', e); process.exit(1); });
