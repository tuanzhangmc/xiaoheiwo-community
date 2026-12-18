const Database = require('better-sqlite3');
const http = require('http');

const db = new Database('c:/Apache24/htdocs/gitmkc-data/gitmkc.db');

// 作品
const now = Date.now();
const works = {
  'w-mobile-001': {
    id: 'w-mobile-001', title: '手机测试作品A', description: '这是一个用于移动端适配测试的作品，描述文字稍微长一点用来检查换行效果。',
    category: '工具', type: 'plugin', version: '1.0.0', authorId: 'local_testuser', authorLogin: 'testuser', authorName: '测试用户',
    file: 'w-mobile-001.zip', fileName: 'a.zip', cover: '', createdAt: now, updatedAt: now, hidden: false,
    repoOwner: 'testuser', gitRepo: null, stats: { views: 123, likes: 45, downloads: 67 }
  },
  'w-mobile-002': {
    id: 'w-mobile-002', title: '小游戏演示', description: '小游戏分类测试',
    category: '小游戏', type: 'toy', version: '2.1.0', authorId: 'local_testuser', authorLogin: 'testuser', authorName: '测试用户',
    file: 'w-mobile-002.zip', fileName: 'b.zip', cover: '', createdAt: now - 1000, updatedAt: now - 1000, hidden: false,
    repoOwner: 'testuser', gitRepo: null, stats: { views: 88, likes: 12, downloads: 30 }
  },
  'w-mobile-003': {
    id: 'w-mobile-003', title: '模组整合包示例名字特别长用来测试卡片标题超长省略显示效果', description: '模组分类',
    category: '模组', type: 'miniprogram', version: '0.9.0', authorId: 'local_other', authorLogin: 'otheruser', authorName: '其他用户',
    file: 'w-mobile-003.zip', fileName: 'c.zip', cover: '', createdAt: now - 2000, updatedAt: now - 2000, hidden: false,
    repoOwner: 'otheruser', gitRepo: null, stats: { views: 500, likes: 3, downloads: 9 }
  }
};
const st = db.prepare('INSERT OR REPLACE INTO works (key, data) VALUES (?, ?)');
const tx = db.transaction(() => {
  for (const k in works) st.run(k, JSON.stringify(works[k]));
});
tx();

// 会话（8090 用 SQLite）
const sess = {
  user: { id: 'local_testuser', login: 'testuser', name: '测试用户', avatar: '' },
  createdAt: now,
  expiresAt: now + 3600 * 1000
};
db.prepare('INSERT OR REPLACE INTO sessions (key, data) VALUES (?, ?)').run('deploy_mobile_001', JSON.stringify(sess));
console.log('SQLite: works=' + Object.keys(works).length + ' sess=ok');

// 8091 建仓 + 8091 会话（sessions.json）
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
  const r = await req(8091, '/internal/create', 'POST', { owner: 'testuser', repo: 'mobile-demo', readme: 1, license: 'mit', authorName: '测试用户', description: '移动端测试仓库' }, SEC);
  console.log('repo create:', r.status, r.body);
  const fs = require('fs');
  const P = 'c:/Apache24/htdocs/gitmkc-data/sessions.json';
  const sd = JSON.parse(fs.readFileSync(P, 'utf-8'));
  sd['deploy_mobile_001'] = {
    user: { id: 'local_testuser', login: 'testuser', name: '测试用户', avatar: '' },
    createdAt: now,
    expires: now + 3600 * 1000
  };
  fs.writeFileSync(P, JSON.stringify(sd, null, 2));
  console.log('sessions.json: injected');
})().catch(e => { console.error('ERR', e); process.exit(1); });
