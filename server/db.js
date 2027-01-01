#!/usr/bin/env node
// 数据存储层：MySQL 为主 + JSON 双写，连接失败自动降级为纯 JSON
// 连接配置：环境变量 DB_HOST/DB_PORT/DB_USER/DB_PASSWORD/DB_NAME > db.config.json > 默认值

const mysql = require('mysql2/promise');
const path = require('path');
const fs = require('fs');

const CONFIG_FILE = path.join(__dirname, 'db.config.json');

const DEFAULT_CONFIG = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  user: process.env.DB_USER || 'xiaoheiwo',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'xiaoheiwo'
};

let config = DEFAULT_CONFIG;
try {
  if (fs.existsSync(CONFIG_FILE)) {
    config = Object.assign({}, DEFAULT_CONFIG, JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')));
  }
} catch (e) {
  console.error('[db] 读取 db.config.json 失败:', e.message);
}

let pool = null;
let dbEnabled = false;
const cache = new Map(); // 绝对路径 -> 数据（内存缓存，供同步读取）

// 文件路径 → 存储定义
//   idKey  数组形式：每元素一行（主键 = obj[idKey]）
//   objKey 对象形式：每键一行（主键 = key）
//   single 单个对象：固定一行（k = 'data'）
//   forum  论坛特殊拆分（forum_meta / forum_threads / forum_notes）
//   roomId 聊天历史（room_history 单行）
function tableFor(filePath) {
  const f = String(filePath).replace(/\\/g, '/');
  if (f.endsWith('/chat/data/users.json')) return { table: 'chat_users', idKey: 'id' };
  if (f.endsWith('/chat/data/user-tokens.json')) return { table: 'user_tokens', idKey: 'id' };
  if (f.endsWith('/chat/data/rooms.json')) return { table: 'chat_rooms', idKey: 'id' };
  if (f.endsWith('/chat/data/forum.json')) return { type: 'forum' };
  if (f.endsWith('/chat/plugins/market-meta.json')) return { table: 'plugin_market', single: true };
  if (f.endsWith('/fan/data/works.json')) return { table: 'fan_works', idKey: 'id' };
  if (f.endsWith('/fan/data/comments.json')) return { table: 'fan_comments', objKey: true };
  if (f.endsWith('/fan/data/interactions.json')) return { table: 'fan_interactions', objKey: true };
  if (f.endsWith('/fan/data/tags.json')) return { table: 'fan_tags', objKey: true };
  if (f.endsWith('/fan/data/relations.json')) return { table: 'fan_relations', objKey: true };
  if (f.endsWith('/fan/data/users.json')) return { table: 'fan_users', idKey: 'id' };
  if (f.endsWith('/yaoling-data/yaoling-users.json')) return { table: 'sso_users', objKey: true, col: 'id' };
  if (f.endsWith('/yaoling-data/yaoling-tokens.json')) return { table: 'sso_tokens', objKey: true, col: 'token' };
  if (f.endsWith('/yaoling-data/yaoling-sites.json')) return { table: 'sso_sites', idKey: 'id' };
  if (f.endsWith('/yaoling-data/yaoling-mc-bindings.json')) return { table: 'sso_mc_bindings', objKey: true, col: 'k' };
  const m = f.match(/\/chat\/old_data\/messages_(.+)\.json$/);
  if (m) return { table: 'room_history', roomId: m[1] };
  return null;
}

function isEnabled() {
  return dbEnabled;
}

// 初始化：连接 MySQL，成功后把已有数据预载入缓存
async function init() {
  try {
    pool = mysql.createPool(Object.assign({}, config, { connectionLimit: 5, charset: 'utf8mb4' }));
    await pool.query('SELECT 1');
    dbEnabled = true;
    console.log('[db] MySQL 连接成功 (' + config.host + ':' + config.port + '/' + config.database + ')');
    await preload();
  } catch (e) {
    dbEnabled = false;
    console.error('[db] MySQL 连接失败，降级为 JSON 文件存储:', e.message);
  }
}

const ROOT = path.resolve(__dirname, '..');

async function preload() {
  const suffixes = [
    '/xiaoheiwo/chat/data/users.json',
    '/xiaoheiwo/chat/data/user-tokens.json',
    '/xiaoheiwo/chat/data/rooms.json',
    '/xiaoheiwo/chat/data/forum.json',
    '/xiaoheiwo/chat/plugins/market-meta.json',
    '/xiaoheiwo/fan/data/works.json',
    '/xiaoheiwo/fan/data/comments.json',
    '/xiaoheiwo/fan/data/interactions.json',
    '/xiaoheiwo/fan/data/tags.json',
    '/xiaoheiwo/fan/data/relations.json',
    '/xiaoheiwo/fan/data/users.json'
  ];
  for (const suffix of suffixes) {
    try {
      const fp = path.join(ROOT, suffix.replace(/^\//, ''));
      const data = await loadFromDB(fp);
      if (data !== undefined) cache.set(fp, data);
    } catch (e) {
      console.error('[db] 预加载失败:', suffix, e.message);
    }
  }
  // SSO 通行证数据位于 htdocs 上一级的 yaoling-data
  const ssoDir = path.resolve(ROOT, '..', 'yaoling-data');
  for (const name of ['yaoling-users.json', 'yaoling-tokens.json', 'yaoling-sites.json']) {
    try {
      const fp = path.join(ssoDir, name);
      const data = await loadFromDB(fp);
      if (data !== undefined) cache.set(fp, data);
    } catch (e) {
      console.error('[db] 预加载 SSO 数据失败:', name, e.message);
    }
  }
  // 房间聊天历史（无法枚举文件，直接整表载入缓存）
  try {
    const [rows] = await pool.query('SELECT room_id, data FROM room_history');
    for (const r of rows) {
      const fp = path.join(ROOT, 'xiaoheiwo', 'chat', 'old_data', 'messages_' + r.room_id + '.json');
      cache.set(fp, JSON.parse(r.data));
    }
  } catch (e) {
    console.error('[db] 预加载房间历史失败:', e.message);
  }
}

async function loadFromDB(filePath) {
  const def = tableFor(filePath);
  if (!def) return undefined;
  if (def.type === 'forum') return await loadForum();
  if (def.roomId) {
    const [rows] = await pool.query('SELECT data FROM ' + def.table + ' WHERE room_id = ?', [def.roomId]);
    return rows.length ? JSON.parse(rows[0].data) : undefined;
  }
  if (def.single) {
    const [rows] = await pool.query('SELECT data FROM ' + def.table + ' WHERE k = ?', ['data']);
    return rows.length ? JSON.parse(rows[0].data) : undefined;
  }
  const [rows] = await pool.query('SELECT * FROM ' + def.table);
  if (!rows.length) return undefined;
  if (def.idKey) {
    return rows.map(r => JSON.parse(r.data));
  }
  if (def.objKey) {
    const obj = {};
    for (const r of rows) {
      obj[r[def.col || 'k']] = JSON.parse(r.data);
    }
    return obj;
  }
  return undefined;
}

async function loadForum() {
  const [meta] = await pool.query('SELECT k, data FROM forum_meta');
  const [threads] = await pool.query('SELECT id, data FROM forum_threads');
  const [notes] = await pool.query('SELECT id, data FROM forum_notes');
  const out = { boards: [], threads: [], notes: [] };
  let counters = {};
  for (const m of meta) {
    const v = JSON.parse(m.data);
    if (m.k === 'boards') out.boards = v;
    else if (m.k === 'counters') counters = v;
  }
  for (const t of threads) out.threads.push(JSON.parse(t.data));
  for (const n of notes) out.notes.push(JSON.parse(n.data));
  if (meta.length === 0 && threads.length === 0 && notes.length === 0) return undefined;
  return Object.assign(out, counters);
}

// 同步读取缓存（返回 undefined 表示缓存中无此文件）
function read(filePath) {
  return cache.has(filePath) ? cache.get(filePath) : undefined;
}

function has(filePath) {
  return cache.has(filePath);
}

// 写入队列：同一文件的落库串行执行，避免并发事务死锁
const writeQueues = new Map();

function enqueue(filePath, task) {
  const prev = writeQueues.get(filePath) || Promise.resolve();
  const next = prev.then(task).catch(e => console.error('[db] 落库失败:', filePath, e.message));
  writeQueues.set(filePath, next);
  return next;
}

// 写入：更新缓存 + 异步落库（JSON 同步备份由调用方负责）
function write(filePath, data) {
  cache.set(filePath, data);
  if (!dbEnabled) return;
  enqueue(filePath, () => saveToDB(filePath, data));
}

// 立即落库（迁移/退出前 flush 用），等待本文件之前的写队列完成
function saveNow(filePath, data) {
  cache.set(filePath, data);
  if (!dbEnabled) return Promise.resolve();
  return enqueue(filePath, () => saveToDB(filePath, data));
}

async function drain() {
  const queues = Array.from(writeQueues.values());
  writeQueues.clear();
  await Promise.all(queues);
}

// 删除：更新缓存 + 异步删库
function remove(filePath) {
  cache.delete(filePath);
  if (!dbEnabled) return;
  const def = tableFor(filePath);
  if (!def) return;
  if (def.roomId) {
    pool.query('DELETE FROM ' + def.table + ' WHERE room_id = ?', [def.roomId])
      .catch(e => console.error('[db] 删除失败:', filePath, e.message));
  }
}

async function saveToDB(filePath, data) {
  const def = tableFor(filePath);
  if (!def) return;
  if (def.type === 'forum') return await saveForum(data);
  if (def.roomId) {
    await pool.query('REPLACE INTO ' + def.table + ' (room_id, data) VALUES (?, ?)', [def.roomId, JSON.stringify(data)]);
    return;
  }
  if (def.single) {
    await pool.query('REPLACE INTO ' + def.table + ' (k, data) VALUES (?, ?)', ['data', JSON.stringify(data)]);
    return;
  }
  const conn = await pool.getConnection();
  try {
    await conn.query('START TRANSACTION');
    if (def.idKey) {
      await conn.query('DELETE FROM ' + def.table);
      for (const item of data) {
        const id = item && item[def.idKey] !== undefined ? String(item[def.idKey]) : String(Date.now()) + '_' + Math.random().toString(36).slice(2, 8);
        await conn.query('INSERT INTO ' + def.table + ' (id, data) VALUES (?, ?)', [id, JSON.stringify(item)]);
      }
    } else if (def.objKey) {
      await conn.query('DELETE FROM ' + def.table);
      for (const k of Object.keys(data || {})) {
        await conn.query('INSERT INTO ' + def.table + ' (' + (def.col || 'k') + ', data) VALUES (?, ?)', [String(k), JSON.stringify(data[k])]);
      }
    }
    await conn.query('COMMIT');
  } catch (e) {
    await conn.query('ROLLBACK');
    throw e;
  } finally {
    conn.release();
  }
}

async function saveForum(data) {
  const conn = await pool.getConnection();
  try {
    await conn.query('START TRANSACTION');
    await conn.query('DELETE FROM forum_meta');
    await conn.query('INSERT INTO forum_meta (k, data) VALUES (?, ?)', ['boards', JSON.stringify(data.boards || [])]);
    await conn.query('INSERT INTO forum_meta (k, data) VALUES (?, ?)', ['counters', JSON.stringify({
      threadIdCounter: data.threadIdCounter,
      postIdCounter: data.postIdCounter,
      noteIdCounter: data.noteIdCounter
    })]);
    await conn.query('DELETE FROM forum_threads');
    for (const t of (data.threads || [])) {
      await conn.query('INSERT INTO forum_threads (id, data) VALUES (?, ?)', [String(t.id), JSON.stringify(t)]);
    }
    await conn.query('DELETE FROM forum_notes');
    for (const n of (data.notes || [])) {
      await conn.query('INSERT INTO forum_notes (id, data) VALUES (?, ?)', [String(n.id), JSON.stringify(n)]);
    }
    await conn.query('COMMIT');
  } catch (e) {
    await conn.query('ROLLBACK');
    throw e;
  } finally {
    conn.release();
  }
}

async function shutdown() {
  await drain();
  if (pool) {
    try { await pool.end(); } catch (e) { /* 忽略 */ }
  }
}

// 直连查询（仅供管理端做数据比对，失败返回 null）
async function query(sql, params) {
  if (!dbEnabled) return null;
  try {
    const [rows] = await pool.query(sql, params || []);
    return rows;
  } catch (e) {
    console.error('[db] 查询失败:', e.message);
    return null;
  }
}

module.exports = { init, isEnabled, read, has, write, remove, saveNow, drain, shutdown, query };
