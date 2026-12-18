#!/usr/bin/env node
/* Gitmkc SQLite 迁移 */
const path = require('path');
const fs = require('fs');

const DATA_DIR = path.join(__dirname, '..', 'gitmkc-data');
const DB_FILE = path.join(DATA_DIR, 'gitmkc.db');
const FILES = {
  accounts: 'accounts.json',
  users: 'users.json',
  sessions: 'sessions.json',
  works: 'works.json'
};

let db;
try {
  db = new (require('better-sqlite3'))(DB_FILE);
} catch (e) {
  console.error('无法加载 better-sqlite3，请先执行 npm install better-sqlite3:', e.message);
  process.exit(1);
}
db.pragma('journal_mode = WAL');
for (const t of Object.keys(FILES)) {
  db.exec(`CREATE TABLE IF NOT EXISTS ${t} (key TEXT PRIMARY KEY, data TEXT NOT NULL)`);
}

for (const [table, fname] of Object.entries(FILES)) {
  const f = path.join(DATA_DIR, fname);
  let obj = {};
  if (fs.existsSync(f)) {
    try {
      obj = JSON.parse(fs.readFileSync(f, 'utf-8'));
    } catch (e) {
      console.error(`[migrate] 解析失败 ${fname}:`, e.message);
    }
  }
  const del = db.prepare('DELETE FROM ' + table);
  const ins = db.prepare('INSERT INTO ' + table + ' (key, data) VALUES (?, ?)');
  db.transaction(() => {
    del.run();
    for (const [k, v] of Object.entries(obj)) ins.run(k, JSON.stringify(v));
  })();
  console.log(`[migrate] ${table}: ${Object.keys(obj).length} 条`);
}
console.log('[migrate] 迁移完成 ->', DB_FILE);
db.close();
