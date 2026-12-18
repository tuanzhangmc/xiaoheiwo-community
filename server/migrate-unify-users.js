#!/usr/bin/env node
/* 妖灵社区通行证 → 小黑窝聊天室 */
const fs = require('fs');
const path = require('path');
const db = require('./db.js');

const SITE_ROOT = path.resolve(__dirname, '..', '..');
const PASS_DIR = path.join(SITE_ROOT, 'yaoling-data');
const PASS_USERS = path.join(PASS_DIR, 'yaoling-users.json');
const PASS_AVATARS = path.join(PASS_DIR, 'avatars');
const CHAT_DATA = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/data');
const CHAT_USERS = path.join(CHAT_DATA, 'users.json');
const CHAT_AVATARS = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/uploads/avatars');

function log(...a) { console.log('[迁移]', ...a); }

function readJSON(file, def) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); } catch (e) { return def; }
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function unionSites(a, b) {
  const out = [];
  for (const s of [].concat(a || [], b || [])) {
    if (!out.includes(s)) out.push(s);
  }
  return out;
}

async function main() {
  ensureDir(CHAT_AVATARS);
  const passRaw = readJSON(PASS_USERS, null);
  if (!passRaw) { console.error('找不到通行证用户数据:', PASS_USERS); process.exit(1); }
  const passUsers = Array.isArray(passRaw) ? passRaw : Object.values(passRaw);
  const chatUsers = readJSON(CHAT_USERS, []);
  if (!Array.isArray(chatUsers) || !chatUsers.length) { console.error('聊天室用户数据为空或格式异常:', CHAT_USERS); process.exit(1); }

  // 备份
  const backup = CHAT_USERS + '.bak-' + stamp();
  fs.copyFileSync(CHAT_USERS, backup);
  log('已备份聊天室用户库 →', backup);

  const byUsername = new Map();
  for (const u of chatUsers) if (u && u.username) byUsername.set(u.username, u);

  // 先处理 yl_ 历史账号改名（仅当没有同名正式账号）
  for (const pu of passUsers) {
    const name = pu && pu.username;
    if (!name) continue;
    const legacy = byUsername.get('yl_' + name);
    if (legacy && !byUsername.has(name)) {
      byUsername.delete('yl_' + name);
      legacy.username = name;
      byUsername.set(name, legacy);
      log(`历史账号改名: yl_${name} → ${name} (id=${legacy.id})`);
    }
  }

  let mergedCount = 0, createdCount = 0, avatarCopied = 0;
  const result = Array.from(byUsername.values());

  for (const pu of passUsers) {
    const name = pu && pu.username;
    if (!name) continue;
    const target = byUsername.get(name);

    // 头像准备：旧通行证头像复制到聊天室头像目录
    let avatarUrl = '';
    if (pu.avatar) {
      const src = path.join(PASS_AVATARS, pu.avatar);
      if (fs.existsSync(src)) {
        const dest = path.join(CHAT_AVATARS, pu.avatar);
        if (!fs.existsSync(dest)) {
          fs.copyFileSync(src, dest);
          avatarCopied++;
        }
        avatarUrl = '/uploads/avatars/' + pu.avatar;
      }
    }

    if (target) {
      // 同名合并：以聊天室资料为主，补齐通行证侧数据
      if (!target.email && pu.email) target.email = pu.email;
      if (!target.passwordHash && pu.passwordHash) target.passwordHash = pu.passwordHash;
      if (!target.nickname && pu.nickname) target.nickname = pu.nickname;
      target.yaolingId = pu.id || target.yaolingId;
      target.sites = unionSites(target.sites, pu.sites);
      const created = Math.min(
        ...[target.createdAt, target.joinedAt, pu.createdAt].filter(v => typeof v === 'number' && v > 0)
      );
      if (Number.isFinite(created)) { target.createdAt = created; if (!target.joinedAt) target.joinedAt = created; }
      target.loginCount = Math.max(target.loginCount || 0, pu.loginCount || 0);
      target.lastLoginAt = Math.max(target.lastLoginAt || 0, pu.lastLoginAt || 0);
      if (pu.banned !== undefined && target.banned === undefined) target.banned = pu.banned;
      // 头像：聊天室已有自定义头像则保留，否则跟随通行证
      if (avatarUrl && !target.avatar) target.avatar = avatarUrl;
      mergedCount++;
    } else {
      // 仅通行证侧：新建统一账号（凭 SSO 登录，无聊天室密码）
      const createdAt = pu.createdAt || Date.now();
      const user = {
        id: pu.id,
        username: name,
        nickname: pu.nickname || name,
        password: '',
        passwordHashed: false,
        passwordHash: pu.passwordHash || '',
        email: pu.email || '',
        avatar: avatarUrl,
        signature: '妖灵社区通行证用户',
        status: 'offline',
        joinedAt: createdAt,
        isAdmin: false,
        sites: unionSites(pu.sites),
        yaolingId: pu.id,
        createdAt,
        loginCount: pu.loginCount || 0,
        lastLoginAt: pu.lastLoginAt || 0
      };
      if (pu.banned !== undefined) user.banned = pu.banned;
      byUsername.set(name, user);
      result.push(user);
      createdCount++;
    }
  }

  // 写 JSON + MySQL
  fs.writeFileSync(CHAT_USERS, JSON.stringify(result, null, 2), 'utf-8');
  log(`统一用户库共 ${result.length} 个账号；合并 ${mergedCount}，新建 ${createdCount}，复制头像 ${avatarCopied}`);

  try {
    await db.init();
    await db.saveNow(CHAT_USERS, result);
    log('MySQL chat_users 已同步');
    await db.shutdown();
  } catch (e) {
    console.error('[迁移] MySQL 同步失败（JSON 已写入）:', e.message);
  }
}

main().catch(e => { console.error('[迁移] 失败:', e); process.exit(1); });
