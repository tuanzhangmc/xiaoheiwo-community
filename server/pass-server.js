#!/usr/bin/env node

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns');
const nodemailer = require('nodemailer');

const db = require('./db.js');
db.init();

const SITE_ROOT = path.resolve(__dirname, '..', '..');
const PASS_DATA_DIR = path.join(SITE_ROOT, 'yaoling-data');
if (!fs.existsSync(PASS_DATA_DIR)) fs.mkdirSync(PASS_DATA_DIR, { recursive: true });

// 主站可编辑内容与上传图片
const SITE_CONTENT_FILE = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/data/site-content.json');
const SITE_UPLOAD_DIR = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/uploads/site');

// 恶搞页面（funnyboon）：后台上传 HTML，按级别实时覆盖访客页面；页面里带 funnyboon 标记的破绽被点击后返回原页面
const PRANK_CONFIG_FILE = path.join(PASS_DATA_DIR, 'funnyboon.json');
const PRANK_HTML_DIR = path.join(PASS_DATA_DIR, 'funnyboon');

// 主站公告：后台发布，全站弹窗实时同步
const ANNOUNCE_FILE = path.join(PASS_DATA_DIR, 'announcements.json');
const ANNOUNCE_UPLOAD_DIR = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/uploads/announcements');
const ANNOUNCE_WAITERS = new Set();
const ANNOUNCE_POLL_TIMEOUT = 25000;

// QQ 群名片：后台登记群号/群名/头像，聊天室与论坛正文里的群号自动变成可点击卡片
const QQ_GROUPS_FILE = path.join(PASS_DATA_DIR, 'qq-groups.json');

// 音乐播放器：歌单（Apache 直接给前端读取）、上传音频/封面/歌词、访问统计
const MUSIC_DIR = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/music-player');
const MUSIC_PLAYLIST_FILE = path.join(MUSIC_DIR, 'playlist.json');
const MUSIC_UPLOAD_DIR = path.join(MUSIC_DIR, 'music/uploads');
const MUSIC_COVER_DIR = path.join(MUSIC_UPLOAD_DIR, 'covers');
const MUSIC_STATS_FILE = path.join(PASS_DATA_DIR, 'music-stats.json');

// 通行证用户
const AVATAR_DIR = path.join(PASS_DATA_DIR, 'avatars');
if (!fs.existsSync(AVATAR_DIR)) fs.mkdirSync(AVATAR_DIR, { recursive: true });

// 聊天室头像目录：统一用户库的头像存放在这里，聊天室与通行证共用
const CHAT_AVATAR_DIR = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/uploads/avatars');
if (!fs.existsSync(CHAT_AVATAR_DIR)) fs.mkdirSync(CHAT_AVATAR_DIR, { recursive: true });

// 入驻站点数据
const SITES_FILE = path.join(PASS_DATA_DIR, 'yaoling-sites.json');
// 反向 SSO：外部站点账号 → 本站通行证账号映射（key: siteId + ':' + 小写站点用户名）
const IDENTITIES_FILE = path.join(PASS_DATA_DIR, 'yaoling-identities.json');

// Minecraft 账号 ↔ 通行证绑定（服务端间调用，共享密钥鉴权）
const MC_BINDINGS_FILE = path.join(PASS_DATA_DIR, 'yaoling-mc-bindings.json');
const MC_AUDIT_FILE = path.join(PASS_DATA_DIR, 'mc-bind-audit.log');
const MC_SERVER_KEY = process.env.MC_SERVER_KEY || '';

const USERS_FILE = path.join(PASS_DATA_DIR, 'yaoling-users.json');
const TOKENS_FILE = path.join(PASS_DATA_DIR, 'yaoling-tokens.json');

const PASS_TOKEN_TTL = 7 * 24 * 60 * 60 * 1000;
const SITE_TOKEN_TTL = 30 * 60 * 1000;

const ALLOWED_SITES = ['xiaoheiwo', 'chat', 'fan', 'film'];

// 管理用户列表
const ADMIN_USERS = ['testuser2', 'tuanzhangmc'];

// 邮件配置(账号密码支持环境变量覆盖,避免硬编码泄露)
const emailConfig = {
    host: process.env.SMTP_HOST || 'smtpdm.aliyun.com',
    port: parseInt(process.env.SMTP_PORT || '25', 10),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
        user: process.env.SMTP_USER || '',
        pass: process.env.SMTP_PASS || ''
    }
};
const transporter = nodemailer.createTransport(emailConfig);

// 验证码缓存：key = email, value = { code, expiresAt, used }
const verificationCodes = new Map();

// OAuth 客户端凭证（第三方接入）
const OAUTH_CLIENTS = {
    'demo_client': { secret: 'demo_secret', name: '示例接入站点' }
};
// OAuth 授权码缓存：key = code, value = { username, clientId, redirectUri, expiresAt }
const oauthCodes = new Map();
// OAuth access_token 缓存：key = token, value = { username, clientId, expiresAt }
const oauthAccessTokens = new Map();

// === OAuth2 标准协议（浏览器重定向，供 Gitea 等第三方平台登录） ===
const OAUTH2_CLIENTS = {
    'gitmkc': {
        secret: process.env.YAOLING_CLIENT_SECRET || '',
        name: 'Gitmkc 代码托管',
        redirectUris: [
            'http://localhost:3000/user/oauth2/yaoling-sso/callback',
            'https://xiaoheiwo.cn/gitmkc/user/oauth2/yaoling-sso/callback',
            'http://127.0.0.1:8090/api/auth/callback',
            'https://xiaoheiwo.cn/gitmkc/api/auth/callback'
        ]
    }
};
const oauth2Codes = new Map();
const oauth2AccessTokens = new Map();

// === 开发者应用：通行证页面自助创建的 OAuth2 客户端 ===
const OAUTH_CLIENTS_FILE = path.join(PASS_DATA_DIR, 'yaoling-oauth-clients.json');
const OAUTH_CLIENT_LIMIT = 10;

function getOAuthClientsMap() {
  const raw = readJSON(OAUTH_CLIENTS_FILE, {});
  return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
}
function saveOAuthClientsMap(map) { return writeJSON(OAUTH_CLIENTS_FILE, map); }

// 静态客户端（环境变量配置）与用户创建的应用统一查
function findOAuth2Client(clientId) {
  if (!clientId) return null;
  if (OAUTH2_CLIENTS[clientId]) return OAUTH2_CLIENTS[clientId];
  const c = getOAuthClientsMap()[clientId];
  if (!c) return null;
  return { name: c.name, secret: c.secret, redirectUris: Array.isArray(c.redirectUris) ? c.redirectUris : [] };
}

function normalizeRedirectUris(input) {
  const arr = Array.isArray(input) ? input : String(input || '').split(/[\s,]+/);
  const out = [];
  for (const v of arr) {
    const u = String(v || '').trim();
    if (!u) continue;
    if (!/^https?:\/\/\S+$/i.test(u)) return { error: '回调地址必须是 http:// 或 https:// 开头的完整网址' };
    if (u.length > 300) return { error: '回调地址过长' };
    if (!out.includes(u)) out.push(u);
    if (out.length > 5) return { error: '回调地址最多 5 条' };
  }
  if (!out.length) return { error: '请至少填写一个回调地址' };
  return { uris: out };
}

// 外部平台需要数字用户ID（如 Gitea），由用户名稳定派生
function oauth2NumericId(username) {
    const h = crypto.createHash('sha256').update('gitmkc-sso:' + username).digest();
    return Number(h.readBigUInt64BE(0) % BigInt(Number.MAX_SAFE_INTEGER));
}

function redirect302(res, location) {
    res.writeHead(302, { Location: location });
    res.end();
}

function readForm(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', c => chunks.push(c));
        req.on('end', () => {
            const params = new URLSearchParams(Buffer.concat(chunks).toString('utf-8'));
            const out = {};
            for (const [k, v] of params) out[k] = v;
            resolve(out);
        });
        req.on('error', reject);
    });
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function hashPassword(password, salt) {
  const s = salt || 'yaoling_default_salt_2026';
  return crypto.createHash('sha256').update(s + password).digest('hex');
}

function readJSON(file, defaultValue) {
  const fromDb = db.read(file);
  if (fromDb !== undefined) return fromDb;
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) { console.error('[Pass] readJSON error:', e.message); }
  return defaultValue;
}
function writeJSON(file, data) {
  db.write(file, data);
  try { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8'); return true; }
  catch (e) { console.error('[Pass] writeJSON error:', e.message); return false; }
}

// 统一用户库
const UNIFIED_USERS_FILE = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/data/users.json');
const CHAT_PASSWORD_SALT = 'luoxiaohei_chat_salt_2026';
const CHAT_HASH_PREFIX = 'sha256:';

function chatPasswordHash(password) {
  return crypto.createHash('sha256').update(CHAT_PASSWORD_SALT + String(password)).digest('hex');
}

// 直接读磁盘，避免通行证进程与聊天室进程之间的内存缓存不一致
function readUnifiedUsers() {
  try {
    if (fs.existsSync(UNIFIED_USERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(UNIFIED_USERS_FILE, 'utf-8'));
      if (Array.isArray(parsed)) return parsed;
      if (parsed && typeof parsed === 'object') return Object.values(parsed);
    }
  } catch (e) {
    console.error('[Pass] 读取统一用户库失败:', e.message);
  }
  return [];
}

function getUsers() {
  const map = {};
  for (const u of readUnifiedUsers()) {
    if (u && u.username) map[u.username] = u;
  }
  return map;
}

// 按用户名查找：先精确匹配，再忽略大小写匹配（Toy 注册可能带大写字母，登录时容易输成小写）
function findUserByUsername(users, username) {
  const key = String(username || '').trim();
  if (!key) return null;
  if (users[key]) return { key, user: users[key] };
  const lower = key.toLowerCase();
  for (const k of Object.keys(users)) {
    if (k.toLowerCase() === lower) return { key: k, user: users[k] };
  }
  return null;
}

function saveUsers(map) {
  const list = Object.values(map).filter(u => u && u.username);
  db.write(UNIFIED_USERS_FILE, list);
  try {
    fs.writeFileSync(UNIFIED_USERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[Pass] 写入统一用户库失败:', e.message);
    return false;
  }
}

// 兼容三种密码格式：通行证哈希（旧库迁移）、聊天室哈希（统一库）、聊天室早期明文
function verifyUserPassword(user, password) {
  if (!user || !password) return false;
  if (user.passwordHash && user.passwordHash === hashPassword(password)) return true;
  const stored = String(user.password || '');
  if (!stored) return false;
  if (stored.startsWith(CHAT_HASH_PREFIX) || user.passwordHashed === true) {
    const hashValue = stored.startsWith(CHAT_HASH_PREFIX) ? stored.slice(CHAT_HASH_PREFIX.length) : stored;
    return hashValue === chatPasswordHash(password);
  }
  // 早期账号未哈希，直接比对
  return stored === String(password);
}

// 设置密码：同时写两种哈希，保证通行证与聊天室两个入口都能登录
function setUserPassword(user, password) {
  user.password = CHAT_HASH_PREFIX + chatPasswordHash(password);
  user.passwordHashed = true;
  user.passwordHash = hashPassword(password);
}
function getTokens() { return readJSON(TOKENS_FILE, {}); }
function saveTokens(t) { return writeJSON(TOKENS_FILE, t); }

function sendJSON(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req, maxSize) {
  const limit = maxSize || 10 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        // 超限立即终止,不再累积
        req.destroy();
        reject(new Error('too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}

function getCookie(req, name) {
  const raw = req.headers.cookie || '';
  const m = raw.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]) : null;
}

function setCookie(res, name, value, options) {
  const opts = options || {};
  let cookie = name + '=' + encodeURIComponent(value);
  cookie += '; Path=/';
  cookie += '; HttpOnly';
  if (opts.maxAge !== undefined) cookie += '; Max-Age=' + opts.maxAge;
  if (opts.secure) cookie += '; Secure';
  if (opts.sameSite) cookie += '; SameSite=' + opts.sameSite;
  res.setHeader('Set-Cookie', cookie);
}

function verifyAuth(req) {
  const token = getCookie(req, 'yaoling_token');
  if (!token) return null;
  const tokens = getTokens();
  const entry = tokens[token];
  if (!entry || entry.expiresAt < Date.now()) {
    if (entry) delete tokens[token], saveTokens(tokens);
    return null;
  }
  const users = getUsers();
  const user = users[entry.username];
  if (!user) return null;
  // 封禁用户：所有会话立即失效
  if (isBanned(user)) {
    delete tokens[token];
    saveTokens(tokens);
    return null;
  }
  return { user, token: entry };
}

function isAdmin(user) {
  return user && (user.isAdmin === true || ADMIN_USERS.includes(user.username));
}

// 账号是否被封
function isBanned(user) {
  return !!(user && user.banned === true);
}

function verifyAdmin(req) {
  const auth = verifyAuth(req);
  if (!auth || !isAdmin(auth.user)) return null;
  return auth;
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

// 新用户ID：取现有 YaoLing-xxxxx 最大序号 +1，避免删号后ID冲突
function nextUserId(users) {
  let maxIdNum = 0;
  for (const u of Object.values(users)) {
    const m = /^YaoLing-(\d+)$/.exec(u.id || '');
    if (m) maxIdNum = Math.max(maxIdNum, parseInt(m[1], 10));
  }
  return 'YaoLing-' + String(maxIdNum + 1).padStart(5, '0');
}

function generateSiteToken(userId, site) {
  const raw = userId + ':' + site + ':' + Date.now() + ':' + crypto.randomBytes(8).toString('hex');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

// 用户头像URL
function getAvatarUrl(user) {
  if (!user || !user.avatar) return null;
  const avatar = String(user.avatar);
  // B 站等外链头像直接返回原地址；本地文件名走统一头像接口
  if (/^https?:\/\//i.test(avatar)) return avatar;
  return '/api/yaoLing/avatar/' + user.id;
}

// 入驻站点列表
function getSites() { return readJSON(SITES_FILE, []); }
function saveSites(s) { return writeJSON(SITES_FILE, s); }

// ===== SSO：跨站免登录 / 授权记录 / 资料同步 =====

const SSO_TICKET_TTL = 2 * 60 * 1000;

// 授权记录：user.sites 保持旧的字符串数组，user.siteGrants 记时间与次数
function siteGrantTouch(user, siteId) {
  if (!user || !siteId) return false;
  const now = Date.now();
  user.sites = Array.isArray(user.sites) ? user.sites : [];
  const isNew = !user.sites.includes(siteId);
  if (isNew) user.sites.push(siteId);
  user.siteGrants = (user.siteGrants && typeof user.siteGrants === 'object') ? user.siteGrants : {};
  const prev = user.siteGrants[siteId] || { firstAt: now, lastAt: 0, count: 0 };
  user.siteGrants[siteId] = {
    firstAt: prev.firstAt || now,
    lastAt: now,
    count: (prev.count || 0) + 1
  };
  return isNew;
}

// users 是磁盘快照，改完副本要整份写回
function saveSingleUser(user) {
  if (!user || !user.username) return false;
  const users = getUsers();
  users[user.username] = user;
  return saveUsers(users);
}

function issueSiteToken(user, siteId) {
  const site = siteId || 'unknown';
  const siteToken = generateSiteToken(user.id, site);
  const tokens = getTokens();
  tokens[siteToken] = {
    username: user.username,
    userId: user.id,
    site: site,
    type: 'site',
    createdAt: Date.now(),
    expiresAt: Date.now() + SITE_TOKEN_TTL
  };
  saveTokens(tokens);
  return siteToken;
}

// 对外身份资料（不含密码等敏感字段）
function ssoProfile(user) {
  return {
    id: user.id,
    username: user.username,
    nickname: user.nickname || user.username,
    avatar: getAvatarUrl(user),
    email: user.email || null
  };
}

// 允许跨域带 Cookie 查询的主机：本站 + 已入驻站点
function ssoAllowedHosts() {
  const hosts = new Set(['xiaoheiwo.cn', 'www.xiaoheiwo.cn', '127.0.0.1', 'localhost']);
  for (const s of getSites()) {
    try { hosts.add(new URL(s.url).host.toLowerCase()); } catch (e) { }
  }
  return hosts;
}

// 带凭证的跨域请求不能回 *, 必须回显 Origin
function ssoCors(req, res) {
  const origin = String(req.headers.origin || '');
  if (!origin) return;
  let host = '';
  try { host = new URL(origin).host.toLowerCase(); } catch (e) { return; }
  if (!ssoAllowedHosts().has(host)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Vary', 'Origin');
}

// 资料变更 → 推送给配了 profileWebhook 的站点
function pushProfileToSites(user, changed) {
  if (!user) return;
  const sites = getSites().filter(s => s && s.approved && s.profileWebhook);
  if (!sites.length) return;
  const body = JSON.stringify({
    event: 'profile.update',
    changed: changed || [],
    ts: Date.now(),
    user: ssoProfile(user)
  });
  for (const s of sites) {
    const secret = String(s.profileSecret || s.identitySecret || '');
    if (!secret) continue;
    const signature = crypto.createHmac('sha256', secret).update(body).digest('hex');
    (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const r = await fetch(String(s.profileWebhook), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Yaoling-Site': String(s.id),
            'X-Yaoling-Event': 'profile.update',
            'X-Yaoling-Signature': signature
          },
          body,
          signal: controller.signal
        });
        clearTimeout(timer);
        auditLog('sso_profile_push', { id: user.id, username: user.username, site: s.id, status: r.status });
      } catch (e) {
        auditLog('sso_profile_push', { id: user.id, username: user.username, site: s.id, error: String(e.message || e).slice(0, 120) });
        console.error('[SSO] 资料推送失败:', s.id, e.message);
      }
    })();
  }
}

// 对外展示的站点信息：去掉反向 SSO 的密钥与校验地址
function publicSite(s) {
  const out = Object.assign({}, s);
  delete out.identitySecret;
  delete out.identityVerifyUrl;
  return out;
}

// 验证码邮件
async function sendVerificationEmail(email, code, purpose) {
  const p = purpose || 'register';
  const titles = {
    register: '注册验证码',
    reset: '找回密码验证码',
    bind: '改绑邮箱验证码'
  };
  const introText = {
    register: '你正在注册妖灵社区通行证，验证码为：',
    reset: '你正在找回妖灵社区通行证密码，验证码为：',
    bind: '你正在修改妖灵社区通行证的绑定邮箱，验证码为：'
  };
  const mailOptions = {
    from: '妖灵社区通行证 <' + emailConfig.auth.user + '>',
    to: email,
    subject: '妖灵社区通行证 - ' + titles[p],
    html: `
      <div style="max-width:480px;margin:0 auto;font-family:sans-serif;">
        <h2 style="color:#4CAF50;">妖灵社区通行证</h2>
        <p>${introText[p]}</p>
        <div style="font-size:32px;font-weight:bold;color:#4CAF50;letter-spacing:4px;padding:16px 0;">${code}</div>
        <p style="color:#999;font-size:12px;">验证码5分钟内有效，如非本人操作请忽略此邮件。</p>
      </div>
    `
  };
  return new Promise((resolve) => {
    transporter.sendMail(mailOptions, (err) => {
      if (err) { console.error('[Pass] 邮件发送失败:', err.message); resolve(false); }
      else { console.log('[Pass] 验证码已发送至:', email); resolve(true); }
    });
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

// ===== B站音乐代理（搜索 / 扫码登录 / 字幕歌词 / 解析音频 / 流式转发） =====
const { qrSvg } = require('./bili-qr');
const BILI_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const BILI_BASE_HEADERS = {
  'User-Agent': BILI_UA,
  'Referer': 'https://www.bilibili.com/',
  'Origin': 'https://www.bilibili.com',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9'
};
const BILI_STREAM_SECRET = 'xhw-bili-stream-2026';
const BILI_STREAM_HOSTS = ['bilivideo.com', 'bilivideo.cn', 'hdslb.com', 'bilibili.com', 'akamaized.net'];
let biliCookieCache = { value: '', at: 0 };
let biliWbiCache = { imgKey: '', subKey: '', at: 0 };
const biliSearchCache = new Map();
const biliLoginSessions = new Map(); // token -> { cookies, at, qrcodeKey, loggedIn, uname, mid, checkedAt }

const BILI_LOGIN_FILE = path.join(PASS_DATA_DIR, 'bili-login-sessions.json');

// === 通行证用户 B 站绑定 ===
// username -> { cookies: [[k, v]], uname, mid, face, updatedAt, checkedAt, invalid, invalidAt }
const BILI_BINDINGS_FILE = path.join(PASS_DATA_DIR, 'bili-bindings.json');
// 与聊天室共用的插件票据密钥，用于服务间调用（哔哩终端复用通行证 B 站身份）
const PLUGIN_SECRET_FILE = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/data/plugin-secret.key');

function readPluginSecret() {
  try { return fs.readFileSync(PLUGIN_SECRET_FILE, 'utf8').trim(); } catch (e) { return ''; }
}

let biliBindings = {};
const biliBindSessions = new Map(); // 绑定用扫码会话 token -> { username, cookies, qrcodeKey, at }

function biliLoadBindings() {
  try {
    if (!fs.existsSync(BILI_BINDINGS_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(BILI_BINDINGS_FILE, 'utf8'));
    if (raw && typeof raw === 'object') biliBindings = raw;
  } catch (e) {
    console.error('[Bili] 读取绑定信息失败:', e.message);
  }
}

function biliSaveBindings() {
  try {
    fs.writeFileSync(BILI_BINDINGS_FILE, JSON.stringify(biliBindings, null, 2), { mode: 0o600 });
  } catch (e) {
    console.error('[Bili] 保存绑定信息失败:', e.message);
  }
}

function biliBindingCookie(binding) {
  if (!binding || !Array.isArray(binding.cookies)) return '';
  return binding.cookies.filter(p => p && p[0] && p[1]).map(([k, v]) => k + '=' + v).join('; ');
}

async function biliFetchNav(cookie) {
  const r = await biliFetchAs(cookie, 'https://api.bilibili.com/x/web-interface/nav');
  const d = await r.json();
  const data = (d && d.data) || {};
  return { isLogin: !!data.isLogin, uname: data.uname || '', mid: data.mid || 0, face: data.face || '' };
}

// 取用户绑定；登录态超过 10 分钟未校验时向 B 站确认一次，失效则打上 invalid 标记
async function biliEnsureBinding(username) {
  const binding = biliBindings[username];
  if (!binding || !Array.isArray(binding.cookies) || !binding.cookies.length) return null;
  const stale = !binding.checkedAt || Date.now() - binding.checkedAt > 10 * 60 * 1000;
  if (!stale) return binding;
  try {
    const nav = await biliFetchNav(biliBindingCookie(binding));
    binding.checkedAt = Date.now();
    if (nav.isLogin) {
      binding.invalid = false;
      binding.invalidAt = 0;
      if (nav.uname) binding.uname = nav.uname;
      if (nav.mid) binding.mid = nav.mid;
      if (nav.face) binding.face = nav.face;
    } else {
      binding.invalid = true;
      binding.invalidAt = Date.now();
    }
    biliSaveBindings();
  } catch (e) {
    // 网络异常时保持原状态，下次再校验
  }
  return binding;
}

function biliSaveLoginSessions() {
  try {
    const out = {};
    for (const [token, session] of biliLoginSessions) {
      if (!session.loggedIn || !session.cookies.get('SESSDATA')) continue;
      out[token] = {
        cookies: Array.from(session.cookies.entries()),
        at: session.at,
        uname: session.uname,
        mid: session.mid
      };
    }
    fs.writeFileSync(BILI_LOGIN_FILE, JSON.stringify(out), { mode: 0o600 });
  } catch (e) {
    console.error('[Bili] 保存登录会话失败:', e.message);
  }
}

function biliLoadLoginSessions() {
  try {
    if (!fs.existsSync(BILI_LOGIN_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(BILI_LOGIN_FILE, 'utf8'));
    Object.keys(raw).forEach(token => {
      const saved = raw[token];
      if (!saved || !Array.isArray(saved.cookies)) return;
      biliLoginSessions.set(token, {
        cookies: new Map(saved.cookies),
        at: saved.at || Date.now(),
        qrcodeKey: '',
        loggedIn: true,
        uname: saved.uname || '',
        mid: saved.mid || 0,
        checkedAt: 0
      });
    });
  } catch (e) {
    console.error('[Bili] 读取登录会话失败:', e.message);
  }
}

function biliPruneLoginSessions() {
  const now = Date.now();
  for (const [token, session] of biliLoginSessions) {
    const ttl = session.loggedIn ? 30 * 24 * 3600 * 1000 : 30 * 60 * 1000;
    if (now - session.at > ttl) biliLoginSessions.delete(token);
  }
  while (biliLoginSessions.size > 200) {
    biliLoginSessions.delete(biliLoginSessions.keys().next().value);
  }
}

function biliMergeSetCookie(session, headers) {
  let list = [];
  try {
    if (headers && typeof headers.getSetCookie === 'function') list = headers.getSetCookie();
  } catch (e) { list = []; }
  list.forEach(line => {
    const first = String(line).split(';')[0];
    const i = first.indexOf('=');
    if (i <= 0) return;
    const k = first.slice(0, i).trim();
    const v = first.slice(i + 1).trim();
    if (v) session.cookies.set(k, v);
    else session.cookies.delete(k);
  });
}

function biliSessionCookie(session) {
  return Array.from(session.cookies.entries()).map(([k, v]) => k + '=' + v).join('; ');
}

async function biliFetchAs(cookie, target) {
  const headers = Object.assign({}, BILI_BASE_HEADERS);
  if (cookie) headers.Cookie = cookie;
  return fetch(target, { headers });
}

async function biliCookie() {
  if (biliCookieCache.value && Date.now() - biliCookieCache.at < 6 * 3600 * 1000) {
    return biliCookieCache.value;
  }
  try {
    const r = await fetch('https://api.bilibili.com/x/frontend/finger/spi', { headers: BILI_BASE_HEADERS });
    const d = await r.json();
    const b3 = d && d.data && d.data.b_3;
    const b4 = d && d.data && d.data.b_4;
    if (b3) {
      biliCookieCache = { value: 'buvid3=' + b3 + (b4 ? '; buvid4=' + b4 : ''), at: Date.now() };
    }
  } catch (e) { console.error('[Bili] 获取 Cookie 失败:', e.message); }
  return biliCookieCache.value;
}

async function biliRequest(target) {
  const headers = Object.assign({}, BILI_BASE_HEADERS);
  const cookie = await biliCookie();
  if (cookie) headers.Cookie = cookie;
  return fetch(target, { headers });
}

// WBI 签名使用的重排表
const WBI_MIXIN_TAB = [46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52];

function biliMixinKey(orig) {
  return WBI_MIXIN_TAB.map(n => orig[n]).join('').slice(0, 32);
}

async function biliWbiKeys() {
  if (biliWbiCache.imgKey && Date.now() - biliWbiCache.at < 10 * 60 * 1000) return biliWbiCache;
  const r = await biliRequest('https://api.bilibili.com/x/web-interface/nav');
  const d = await r.json();
  const imgUrl = (d && d.data && d.data.wbi_img && d.data.wbi_img.img_url) || '';
  const subUrl = (d && d.data && d.data.wbi_img && d.data.wbi_img.sub_url) || '';
  const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1).split('.')[0];
  const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1).split('.')[0];
  if (imgKey && subKey) {
    biliWbiCache = { imgKey, subKey, at: Date.now() };
  }
  return biliWbiCache;
}

async function biliSign(params) {
  const keys = await biliWbiKeys();
  const mixin = biliMixinKey(keys.imgKey + keys.subKey);
  const withTs = Object.assign({}, params, { wts: Math.floor(Date.now() / 1000) });
  const query = Object.keys(withTs).sort().map(k => {
    const v = String(withTs[k]).replace(/[!'()*]/g, '');
    return encodeURIComponent(k) + '=' + encodeURIComponent(v);
  }).join('&');
  const w_rid = crypto.createHash('md5').update(query + mixin).digest('hex');
  return query + '&w_rid=' + w_rid;
}

function biliPlainText(html) {
  return String(html || '').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

function biliPicUrl(pic) {
  const p = String(pic || '');
  if (!p) return '';
  return p.startsWith('//') ? 'https:' + p : p;
}

async function handleBiliSearch(req, res, url) {
  const keyword = String(url.searchParams.get('keyword') || '').trim();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  if (!keyword) return sendJSON(res, 400, { success: false, error: '请输入搜索关键词' });

  const cacheKey = keyword + '#' + page;
  const cached = biliSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
    return sendJSON(res, 200, cached.data);
  }

  try {
    const query = await biliSign({ search_type: 'video', keyword, page, page_size: 20 });
    const r = await biliRequest('https://api.bilibili.com/x/web-interface/wbi/search/type?' + query);
    const d = await r.json();
    if (!d || d.code !== 0) {
      return sendJSON(res, 200, { success: false, error: (d && d.message) || 'B站搜索失败，请稍后再试' });
    }
    const result = (d.data && d.data.result) || [];
    const items = result.filter(it => it && it.type === 'video' && it.bvid).map(it => ({
      bvid: it.bvid,
      title: biliPlainText(it.title),
      author: it.author || '',
      pic: biliPicUrl(it.pic),
      duration: it.duration || '',
      play: it.play || 0
    }));
    const total = (d.data && d.data.numResults) || 0;
    const payload = {
      success: true,
      page,
      hasMore: items.length >= 20 && page * 20 < total,
      items
    };
    biliSearchCache.set(cacheKey, { at: Date.now(), data: payload });
    if (biliSearchCache.size > 200) {
      const oldest = biliSearchCache.keys().next().value;
      biliSearchCache.delete(oldest);
    }
    sendJSON(res, 200, payload);
  } catch (e) {
    console.error('[Bili] 搜索失败:', e.message);
    sendJSON(res, 200, { success: false, error: 'B站搜索请求失败' });
  }
}

async function handleBiliAudio(req, res, url) {
  const bvid = String(url.searchParams.get('bvid') || '').trim();
  if (!/^BV[0-9A-Za-z]{8,}$/.test(bvid)) {
    return sendJSON(res, 400, { success: false, error: '无效的视频编号' });
  }
  // 已登录通行证且绑定过 B 站时，优先复用该身份（含字幕权限）
  const auth = verifyAuth(req);
  let bindCookie = '';
  let bindUser = '';
  let needBind = false;
  if (auth) {
    const binding = await biliEnsureBinding(auth.user.username);
    if (binding && binding.invalid) {
      needBind = true;
    } else if (binding) {
      bindCookie = biliBindingCookie(binding);
      bindUser = binding.uname || '';
    }
  }
  const requestAs = target => (bindCookie ? biliFetchAs(bindCookie, target) : biliRequest(target));
  try {
    const vr = await requestAs('https://api.bilibili.com/x/web-interface/view?bvid=' + bvid);
    const vd = await vr.json();
    if (!vd || vd.code !== 0 || !vd.data) {
      return sendJSON(res, 200, { success: false, error: (vd && vd.message) || '获取视频信息失败' });
    }
    const info = vd.data;
    const firstPage = (info.pages && info.pages[0]) || {};
    const cid = firstPage.cid || info.cid;
    if (!cid) return sendJSON(res, 200, { success: false, error: '未找到可播放的音轨' });

    const query = await biliSign({ bvid, cid, fnval: 16, fnver: 0, fourk: 1 });
    const pr = await requestAs('https://api.bilibili.com/x/player/wbi/playurl?' + query);
    const pd = await pr.json();
    if (!pd || pd.code !== 0) {
      return sendJSON(res, 200, { success: false, error: (pd && pd.message) || '获取音频地址失败' });
    }
    const dash = pd.data && pd.data.dash;
    const audioList = (dash && dash.audio) || [];
    if (!audioList.length) {
      return sendJSON(res, 200, { success: false, error: '该视频没有可用的音频流' });
    }
    audioList.sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
    const picked = audioList[0];
    const src = picked.baseUrl || picked.base_url;
    if (!src) return sendJSON(res, 200, { success: false, error: '音频地址为空' });

    const sig = crypto.createHmac('sha256', BILI_STREAM_SECRET).update(src).digest('hex').slice(0, 16);

    // 有登录态时，把视频字幕取来当歌词（绑定优先，其次浏览器匿名登录）
    let lrc = null;
    try {
      lrc = await biliFetchSubtitleLrc(bvid, cid, String(url.searchParams.get('token') || ''), bindCookie);
    } catch (e) {
      console.error('[Bili] 获取字幕失败:', e.message);
    }

    sendJSON(res, 200, {
      success: true,
      url: '/api/yaoLing/bili/stream?u=' + encodeURIComponent(src) + '&sig=' + sig,
      title: info.title || '',
      author: (info.owner && info.owner.name) || '',
      pic: biliPicUrl(info.pic),
      duration: info.duration || 0,
      bvid,
      lrc: lrc || '',
      boundUser: bindUser,
      needBind
    });
  } catch (e) {
    console.error('[Bili] 获取音频失败:', e.message);
    sendJSON(res, 200, { success: false, error: 'B站音频解析失败' });
  }
}

// 取视频字幕并转成 LRC（需要 B 站登录态；cookie 为通行证绑定的身份）
async function biliFetchSubtitleLrc(bvid, cid, token, cookie) {
  let useCookie = cookie || '';
  if (!useCookie) {
    const session = token ? biliLoginSessions.get(token) : null;
    if (!session) return null;
    session.at = Date.now();
    useCookie = biliSessionCookie(session);
  }
  const query = await biliSign({ bvid, cid });
  const pr = await biliFetchAs(useCookie, 'https://api.bilibili.com/x/player/wbi/v2?' + query);
  const pd = await pr.json();
  if (!pd || pd.code !== 0) return null;
  const subs = (pd.data && pd.data.subtitle && pd.data.subtitle.subtitles) || [];
  if (!subs.length) return null;
  const picked = subs.find(s => /^ai-zh/i.test(s.lan || '')) ||
    subs.find(s => /^zh/i.test(s.lan || '')) ||
    subs.find(s => /中文/.test(s.lan_doc || '')) || subs[0];
  let subtitleUrl = String(picked.subtitle_url || '');
  if (subtitleUrl.startsWith('//')) subtitleUrl = 'https:' + subtitleUrl;
  if (!/^https:\/\//.test(subtitleUrl)) return null;
  const sr = await biliFetchAs(useCookie, subtitleUrl);
  const text = await sr.text();
  let body;
  try { body = JSON.parse(text).body || []; } catch (e) { return null; }
  if (!Array.isArray(body) || !body.length) return null;
  const lines = body.map(item => {
    const from = Math.max(0, Number(item.from) || 0);
    const content = String(item.content || '').replace(/\s+/g, ' ').trim();
    if (!content) return '';
    const minutes = Math.floor(from / 60);
    const seconds = from - minutes * 60;
    const ts = '[' + String(minutes).padStart(2, '0') + ':' + (seconds < 10 ? '0' : '') + seconds.toFixed(2) + ']';
    return ts + content;
  }).filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}

async function handleBiliLoginQr(req, res) {
  biliPruneLoginSessions();
  try {
    const baseCookie = await biliCookie();
    const generateUrl = 'https://passport.bilibili.com/x/passport-login/web/qrcode/generate?source=main-fe-header&go_url=' +
      encodeURIComponent('https://www.bilibili.com/');
    const r = await biliFetchAs(baseCookie, generateUrl);
    const d = await r.json();
    if (!d || d.code !== 0 || !d.data || !d.data.url) {
      return sendJSON(res, 200, { success: false, error: (d && d.message) || '生成登录二维码失败' });
    }
    const token = crypto.randomBytes(16).toString('hex');
    const session = {
      cookies: new Map(),
      at: Date.now(),
      qrcodeKey: d.data.qrcode_key,
      loggedIn: false,
      uname: '',
      mid: 0,
      checkedAt: 0
    };
    String(baseCookie || '').split(';').forEach(part => {
      const i = part.indexOf('=');
      if (i > 0) session.cookies.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    });
    biliMergeSetCookie(session, r.headers);
    biliLoginSessions.set(token, session);
    sendJSON(res, 200, { success: true, token, qr: qrSvg(d.data.url) });
  } catch (e) {
    console.error('[Bili] 生成登录二维码失败:', e.message);
    sendJSON(res, 200, { success: false, error: '生成登录二维码失败' });
  }
}

async function handleBiliLoginPoll(req, res, url) {
  const token = String(url.searchParams.get('token') || '');
  const session = biliLoginSessions.get(token);
  if (!session) {
    return sendJSON(res, 200, { success: false, expired: true, error: '登录会话已过期，请重新获取二维码' });
  }
  if (Date.now() - session.at > 30 * 60 * 1000) {
    biliLoginSessions.delete(token);
    return sendJSON(res, 200, { success: false, expired: true, error: '登录会话已过期，请重新获取二维码' });
  }
  try {
    const pollUrl = 'https://passport.bilibili.com/x/passport-login/web/qrcode/poll?source=main-fe-header&qrcode_key=' +
      encodeURIComponent(session.qrcodeKey);
    const r = await biliFetchAs(biliSessionCookie(session), pollUrl);
    const d = await r.json();
    biliMergeSetCookie(session, r.headers);
    const code = d && d.data && d.data.code;
    if (code === 0) {
      try {
        const redirect = new URL(d.data.url);
        ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'].forEach(k => {
          const v = redirect.searchParams.get(k);
          if (v) session.cookies.set(k, v);
        });
      } catch (e) { /* 忽略解析失败 */ }
      session.loggedIn = !!session.cookies.get('SESSDATA');
      session.at = Date.now();
      if (session.loggedIn) {
        try {
          const nr = await biliFetchAs(biliSessionCookie(session), 'https://api.bilibili.com/x/web-interface/nav');
          const nd = await nr.json();
          session.uname = (nd.data && nd.data.uname) || 'B站用户';
          session.mid = (nd.data && nd.data.mid) || 0;
        } catch (e) {
          session.uname = 'B站用户';
        }
        biliSaveLoginSessions();
      }
      return sendJSON(res, 200, {
        success: true,
        status: session.loggedIn ? 'success' : 'waiting',
        loggedIn: session.loggedIn,
        uname: session.uname
      });
    }
    let status = 'waiting';
    if (code === 86090) status = 'scanned';
    else if (code === 86038) status = 'expired';
    sendJSON(res, 200, {
      success: true,
      status,
      loggedIn: false,
      message: (d && d.data && d.data.message) || ''
    });
  } catch (e) {
    console.error('[Bili] 轮询登录状态失败:', e.message);
    sendJSON(res, 200, { success: false, error: '轮询登录状态失败' });
  }
}

async function handleBiliLoginStatus(req, res, url) {
  const token = String(url.searchParams.get('token') || '');
  const session = biliLoginSessions.get(token);
  if (!session) {
    return sendJSON(res, 200, { success: true, loggedIn: false, expired: true });
  }
  if (Date.now() - session.checkedAt > 60 * 1000) {
    session.checkedAt = Date.now();
    try {
      const nr = await biliFetchAs(biliSessionCookie(session), 'https://api.bilibili.com/x/web-interface/nav');
      const nd = await nr.json();
      const isLogin = !!(nd && nd.data && nd.data.isLogin);
      session.loggedIn = isLogin;
      if (isLogin) {
        session.at = Date.now();
        session.uname = nd.data.uname || session.uname || 'B站用户';
        session.mid = nd.data.mid || session.mid || 0;
      }
    } catch (e) { /* 保持上次状态 */ }
  }
  sendJSON(res, 200, { success: true, loggedIn: !!session.loggedIn, uname: session.uname || '' });
}

async function handleBiliLoginLogout(req, res, url) {
  const token = String(url.searchParams.get('token') || '');
  const session = biliLoginSessions.get(token);
  if (session) {
    ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'].forEach(k => session.cookies.delete(k));
    session.loggedIn = false;
    session.uname = '';
    session.at = Date.now();
    biliSaveLoginSessions();
  }
  sendJSON(res, 200, { success: true });
}

// === 通行证绑定 B 站：生成绑定二维码（需登录通行证）===
async function handleBiliBindQr(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证', needLogin: true });
  const now = Date.now();
  for (const [token, s] of biliBindSessions) {
    if (now - s.at > 30 * 60 * 1000) biliBindSessions.delete(token);
  }
  try {
    const baseCookie = await biliCookie();
    const generateUrl = 'https://passport.bilibili.com/x/passport-login/web/qrcode/generate?source=main-fe-header&go_url=' +
      encodeURIComponent('https://www.bilibili.com/');
    const r = await biliFetchAs(baseCookie, generateUrl);
    const d = await r.json();
    if (!d || d.code !== 0 || !d.data || !d.data.url) {
      return sendJSON(res, 200, { success: false, error: (d && d.message) || '生成绑定二维码失败' });
    }
    const token = crypto.randomBytes(16).toString('hex');
    const session = { username: auth.user.username, cookies: new Map(), qrcodeKey: d.data.qrcode_key, at: now };
    String(baseCookie || '').split(';').forEach(part => {
      const i = part.indexOf('=');
      if (i > 0) session.cookies.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
    });
    biliMergeSetCookie(session, r.headers);
    biliBindSessions.set(token, session);
    sendJSON(res, 200, { success: true, token, qr: qrSvg(d.data.url) });
  } catch (e) {
    console.error('[Bili] 生成绑定二维码失败:', e.message);
    sendJSON(res, 200, { success: false, error: '生成绑定二维码失败' });
  }
}

// 轮询绑定二维码，成功后把 B 站登录态存到通行证用户名下
async function handleBiliBindPoll(req, res, url) {
  const token = String(url.searchParams.get('token') || '');
  const session = biliBindSessions.get(token);
  if (!session) {
    return sendJSON(res, 200, { success: false, expired: true, error: '二维码已过期，请重新获取' });
  }
  if (Date.now() - session.at > 30 * 60 * 1000) {
    biliBindSessions.delete(token);
    return sendJSON(res, 200, { success: false, expired: true, error: '二维码已过期，请重新获取' });
  }
  try {
    const pollUrl = 'https://passport.bilibili.com/x/passport-login/web/qrcode/poll?source=main-fe-header&qrcode_key=' +
      encodeURIComponent(session.qrcodeKey);
    const r = await biliFetchAs(biliSessionCookie(session), pollUrl);
    const d = await r.json();
    biliMergeSetCookie(session, r.headers);
    const code = d && d.data && d.data.code;
    if (code === 0) {
      try {
        const redirect = new URL(d.data.url);
        ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'].forEach(k => {
          const v = redirect.searchParams.get(k);
          if (v) session.cookies.set(k, v);
        });
      } catch (e) { /* 忽略解析失败 */ }
      if (!session.cookies.get('SESSDATA')) {
        return sendJSON(res, 200, { success: false, error: '未获取到 B 站登录凭证，请重试' });
      }
      const binding = {
        cookies: Array.from(session.cookies.entries()),
        uname: 'B站用户',
        mid: 0,
        face: '',
        updatedAt: Date.now(),
        checkedAt: Date.now(),
        invalid: false,
        invalidAt: 0
      };
      try {
        const nav = await biliFetchNav(biliBindingCookie(binding));
        if (nav.uname) binding.uname = nav.uname;
        if (nav.mid) binding.mid = nav.mid;
        if (nav.face) binding.face = nav.face;
      } catch (e) { /* 用默认值 */ }
      biliBindings[session.username] = binding;
      biliSaveBindings();
      biliBindSessions.delete(token);
      console.log('[Bili] 绑定成功:', session.username, binding.uname);
      return sendJSON(res, 200, { success: true, status: 'success', uname: binding.uname, mid: binding.mid });
    }
    let status = 'waiting';
    if (code === 86090) status = 'scanned';
    else if (code === 86038) status = 'expired';
    sendJSON(res, 200, {
      success: true,
      status,
      message: (d && d.data && d.data.message) || ''
    });
  } catch (e) {
    console.error('[Bili] 轮询绑定状态失败:', e.message);
    sendJSON(res, 200, { success: false, error: '轮询绑定状态失败' });
  }
}

// 查询当前通行证的 B 站绑定状态
async function handleBiliBindStatus(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证', needLogin: true });
  const binding = biliBindings[auth.user.username];
  if (!binding) return sendJSON(res, 200, { success: true, bound: false });
  await biliEnsureBinding(auth.user.username);
  sendJSON(res, 200, {
    success: true,
    bound: true,
    invalid: !!binding.invalid,
    uname: binding.uname || '',
    mid: binding.mid || 0,
    face: binding.face || '',
    updatedAt: binding.updatedAt || 0
  });
}

async function handleBiliBindUnbind(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证', needLogin: true });
  if (biliBindings[auth.user.username]) {
    delete biliBindings[auth.user.username];
    biliSaveBindings();
    console.log('[Bili] 解除绑定:', auth.user.username);
  }
  sendJSON(res, 200, { success: true });
}

// 站内分站复用：以当前通行证绑定的 B 站身份请求 api.bilibili.com（不向浏览器暴露 Cookie）
async function handleBiliProxy(req, res, url) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证', needLogin: true });
  const apiPath = String(url.searchParams.get('path') || '');
  if (!apiPath.startsWith('/')) {
    return sendJSON(res, 400, { success: false, error: '无效的接口路径' });
  }
  const binding = await biliEnsureBinding(auth.user.username);
  if (!binding) {
    return sendJSON(res, 200, { success: false, bound: false, error: '当前通行证未绑定 B 站' });
  }
  if (binding.invalid) {
    return sendJSON(res, 200, { success: false, bound: true, needBind: true, error: 'B 站登录已过期，请重新扫码绑定' });
  }
  try {
    const cookie = biliBindingCookie(binding);
    const r = await biliFetchAs(cookie, 'https://api.bilibili.com' + apiPath);
    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { return sendJSON(res, 502, { success: false, error: 'B 站返回了无法解析的数据' }); }
    sendJSON(res, 200, { success: !!(data && data.code === 0), bound: true, uname: binding.uname || '', data });
  } catch (e) {
    console.error('[Bili] 代理请求失败:', e.message);
    sendJSON(res, 200, { success: false, error: 'B 站代理请求失败' });
  }
}

// 服务间接口：供哔哩终端伴侣服务查询某个通行证账号的 B 站绑定（仅本机 + 共享密钥）
async function handleBiliInternalBinding(req, res, url) {
  const remote = String(req.socket.remoteAddress || '');
  const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  if (!loopback) return sendJSON(res, 403, { success: false, error: '仅允许本机访问' });
  const secret = readPluginSecret();
  const given = String(req.headers['x-bt-secret'] || '');
  if (!secret || given.length !== secret.length ||
    !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return sendJSON(res, 403, { success: false, error: '密钥校验失败' });
  }
  const username = String(url.searchParams.get('username') || '').trim();
  const binding = username ? biliBindings[username] : null;
  if (!binding) return sendJSON(res, 200, { success: true, bound: false });
  await biliEnsureBinding(username);
  const pick = {};
  (binding.cookies || []).forEach(pair => {
    if (pair && pair[0] && pair[1] && ['SESSDATA', 'bili_jct', 'DedeUserID', 'DedeUserID__ckMd5', 'sid'].includes(pair[0])) {
      pick[pair[0]] = pair[1];
    }
  });
  sendJSON(res, 200, {
    success: true,
    bound: true,
    invalid: !!binding.invalid,
    uname: binding.uname || '',
    mid: binding.mid || 0,
    updatedAt: binding.updatedAt || 0,
    cookies: Object.entries(pick)
  });
}

async function handleBiliStream(req, res, url) {
  const target = url.searchParams.get('u') || '';
  const sig = url.searchParams.get('sig') || '';
  const expect = crypto.createHmac('sha256', BILI_STREAM_SECRET).update(target).digest('hex').slice(0, 16);
  if (!target || sig !== expect) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  let parsed;
  try { parsed = new URL(target); } catch (e) { parsed = null; }
  const hostOk = parsed && parsed.protocol === 'https:' &&
    BILI_STREAM_HOSTS.some(h => parsed.hostname === h || parsed.hostname.endsWith('.' + h));
  if (!hostOk) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  try {
    const headers = Object.assign({}, BILI_BASE_HEADERS);
    headers.Referer = 'https://www.bilibili.com/';
    if (req.headers.range) headers.Range = req.headers.range;
    const upstream = await fetch(target, { headers });
    const out = {
      'Content-Type': upstream.headers.get('content-type') || 'audio/mp4',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=3600'
    };
    const len = upstream.headers.get('content-length');
    const range = upstream.headers.get('content-range');
    if (len) out['Content-Length'] = len;
    if (range) out['Content-Range'] = range;
    res.writeHead(upstream.status, out);
    if (!upstream.body) return res.end();
    const { Readable } = require('stream');
    Readable.fromWeb(upstream.body).pipe(res);
  } catch (e) {
    console.error('[Bili] 音频转发失败:', e.message);
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Gateway');
  }
}

// ===== 高级面板：站点流量统计 / 账号备份兜底 / 日志扫描找回 =====
const ADV_BACKUP_DIR = path.join(PASS_DATA_DIR, 'user-backups');
const ADV_ARCHIVE_DIR = path.join(PASS_DATA_DIR, 'user-archives');
const ANALYTICS_FILE = path.join(PASS_DATA_DIR, 'analytics-daily.json');
const AUDIT_FILE = path.join(PASS_DATA_DIR, 'auth-audit.log');
const AUDIT_MAX_SIZE = 8 * 1024 * 1024;
const ANALYTICS_KEEP_DAYS = 400;
[ADV_BACKUP_DIR, ADV_ARCHIVE_DIR].forEach(function (d) {
  try { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); } catch (e) { }
});

// 取访客真实 IP（Apache 反代优先取 X-Forwarded-For）
function clientIp(req) {
  var xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  var raw = xff || String(req.headers['x-real-ip'] || '') || String((req.socket && req.socket.remoteAddress) || '');
  return raw.replace(/^::ffff:/, '') || 'unknown';
}

function dayKeyOf(ts) {
  var d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// --- 流量统计：按日聚合，内存缓存 + 节流落盘 ---
let analyticsMem = null;
let analyticsTimer = null;

function getAnalytics() {
  if (!analyticsMem) analyticsMem = readJSON(ANALYTICS_FILE, {}) || {};
  return analyticsMem;
}

function flushAnalytics() {
  if (!analyticsMem) return;
  writeJSON(ANALYTICS_FILE, analyticsMem);
}

function scheduleAnalyticsFlush() {
  if (analyticsTimer) return;
  analyticsTimer = setTimeout(function () {
    analyticsTimer = null;
    flushAnalytics();
  }, 3000);
  if (analyticsTimer.unref) analyticsTimer.unref();
}

function pruneAnalytics(data) {
  var keys = Object.keys(data).sort();
  if (keys.length <= ANALYTICS_KEEP_DAYS) return;
  var drop = keys.slice(0, keys.length - ANALYTICS_KEEP_DAYS);
  drop.forEach(function (k) { delete data[k]; });
}

function recordHit(ip, username, pagePath) {
  var data = getAnalytics();
  var key = dayKeyOf(Date.now());
  var d = data[key];
  if (!d) d = data[key] = { pv: 0, authedPv: 0, ips: {}, guestIps: {}, users: {}, pages: {} };
  if (!d.ips) d.ips = {};
  if (!d.guestIps) d.guestIps = {};
  if (!d.users) d.users = {};
  if (!d.pages) d.pages = {};
  if (!d.visitors) d.visitors = {};
  var now = Date.now();
  d.pv = (d.pv || 0) + 1;
  d.ips[ip] = (d.ips[ip] || 0) + 1;
  if (username) {
    d.authedPv += 1;
    d.users[username] = (d.users[username] || 0) + 1;
  } else {
    d.guestIps[ip] = (d.guestIps[ip] || 0) + 1;
  }
  // 访客明细：一个 IP 一条，带登录用户名、首次/最近时间、访问页面
  var v = d.visitors[ip];
  if (!v) {
    if (Object.keys(d.visitors).length < 5000) {
      v = d.visitors[ip] = { pv: 0, first: now, last: now, user: '', pages: {} };
    }
  }
  if (v) {
    v.pv += 1;
    v.last = now;
    if (username) v.user = username;
    if (!v.pages) v.pages = {};
    if (Object.keys(v.pages).length < 50 || v.pages[pagePath]) {
      v.pages[pagePath] = (v.pages[pagePath] || 0) + 1;
    }
  }
  // 单日页面分布上限，避免被刷爆
  if (Object.keys(d.pages).length < 300 || d.pages[pagePath]) {
    d.pages[pagePath] = (d.pages[pagePath] || 0) + 1;
  }
  pruneAnalytics(data);
  scheduleAnalyticsFlush();
}

function emptyBucket(key) {
  return { key: key, pv: 0, authedPv: 0, guestPv: 0, uv: 0, users: 0, guestUv: 0, ips: {}, guestIps: {}, names: {}, pages: {} };
}

function mergeDay(bucket, day) {
  if (!day) return bucket;
  bucket.pv += day.pv || 0;
  bucket.authedPv += day.authedPv || 0;
  var ips = day.ips || {};
  Object.keys(ips).forEach(function (ip) { bucket.ips[ip] = (bucket.ips[ip] || 0) + ips[ip]; });
  var users = day.users || {};
  Object.keys(users).forEach(function (n) { bucket.names[n] = (bucket.names[n] || 0) + users[n]; });
  var guestIps = day.guestIps || {};
  Object.keys(guestIps).forEach(function (ip) { bucket.guestIps[ip] = (bucket.guestIps[ip] || 0) + guestIps[ip]; });
  bucket.pages = bucket.pages || {};
  var pages = day.pages || {};
  Object.keys(pages).forEach(function (p) { bucket.pages[p] = (bucket.pages[p] || 0) + pages[p]; });
  return bucket;
}

function finishBucket(b) {
  b.uv = Object.keys(b.ips).length;
  b.users = Object.keys(b.names).length;
  b.guestUv = Object.keys(b.guestIps || {}).length;
  b.guestPv = Math.max(0, b.pv - b.authedPv);
  var topNames = Object.keys(b.names).map(function (n) { return { username: n, pv: b.names[n] }; })
    .sort(function (x, y) { return y.pv - x.pv; }).slice(0, 10);
  var topPages = Object.keys(b.pages || {}).map(function (p) { return { path: p, pv: b.pages[p] }; })
    .sort(function (x, y) { return y.pv - x.pv; }).slice(0, 10);
  var ipList = Object.keys(b.ips).map(function (ip) { return { ip: ip, pv: b.ips[ip] }; })
    .sort(function (x, y) { return y.pv - x.pv; }).slice(0, 300);
  var guestIpList = Object.keys(b.guestIps || {}).map(function (ip) { return { ip: ip, pv: b.guestIps[ip] }; })
    .sort(function (x, y) { return y.pv - x.pv; }).slice(0, 300);
  return {
    key: b.key, pv: b.pv, uv: b.uv, authedPv: b.authedPv, guestPv: b.guestPv,
    users: b.users, guestUv: b.guestUv,
    topUsers: topNames, topPages: topPages,
    ipList: ipList, guestIpList: guestIpList,
    topIps: ipList.slice(0, 10)
  };
}

// --- 审计日志：注册/登录/资料变更/删除，都可被"扫描找回"复用 ---
function auditLog(event, data) {
  try {
    try {
      var st = fs.statSync(AUDIT_FILE);
      if (st.size > AUDIT_MAX_SIZE) fs.renameSync(AUDIT_FILE, AUDIT_FILE + '.1');
    } catch (e) { }
    var line = JSON.stringify(Object.assign({ ts: Date.now(), event: event }, data || {}));
    fs.appendFileSync(AUDIT_FILE, line + '\n', 'utf-8');
  } catch (e) {
    console.error('[Pass] 审计日志写入失败:', e.message);
  }
}

// --- 用户备份：注册时落盘一份完整快照（去掉密码）---
function sanitizeUser(u) {
  var out = Object.assign({}, u);
  delete out.password;
  delete out.passwordHash;
  delete out.passwordHashed;
  delete out.token;
  return out;
}

function safeFilePart(s) {
  return String(s || 'x').replace(/[^\w\u4e00-\u9fa5-]/g, '_').slice(0, 40);
}

function backupUser(user, kind) {
  if (!user || !user.username) return null;
  try {
    var deleted = kind === 'deleted';
    var dir = deleted ? ADV_ARCHIVE_DIR : ADV_BACKUP_DIR;
    var ts = Date.now();
    var name = (deleted ? 'deleted-' : '') + safeFilePart(user.id) + '_' + safeFilePart(user.username) + '_' + ts + '.json';
    var snap = sanitizeUser(user);
    // 头像一起备份：把头像文件复制进备份目录，头像源文件丢了也能还原
    var av = String(snap.avatar || '');
    if (av && av.charAt(0) === '/') {
      var src = path.join(CHAT_AVATAR_DIR, path.basename(av));
      try {
        if (fs.existsSync(src)) {
          var avDir = path.join(dir, 'avatars');
          if (!fs.existsSync(avDir)) fs.mkdirSync(avDir, { recursive: true });
          var avName = safeFilePart(snap.id) + '_' + ts + path.extname(src).toLowerCase();
          fs.copyFileSync(src, path.join(avDir, avName));
          snap.avatarBackup = avName;
        }
      } catch (e2) { }
    }
    var payload = { savedAt: ts, kind: kind || 'register', user: snap };
    fs.writeFileSync(path.join(dir, name), JSON.stringify(payload, null, 2), 'utf-8');
    return name;
  } catch (e) {
    console.error('[Pass] 用户备份失败:', e.message);
    return null;
  }
}

function listSnapshotFiles(kind) {
  var dir = kind === 'deleted' ? ADV_ARCHIVE_DIR : ADV_BACKUP_DIR;
  try {
    return fs.readdirSync(dir).filter(function (f) { return /\.json$/.test(f); })
      .map(function (f) { return { file: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }; })
      .sort(function (a, b) { return b.mtime - a.mtime; });
  } catch (e) { return []; }
}

function readSnapshot(kind, file) {
  var dir = kind === 'deleted' ? ADV_ARCHIVE_DIR : ADV_BACKUP_DIR;
  var base = path.basename(String(file || ''));
  if (!base || !/\.json$/.test(base)) return null;
  try {
    var raw = JSON.parse(fs.readFileSync(path.join(dir, base), 'utf-8'));
    if (!raw || !raw.user) return null;
    return raw;
  } catch (e) { return null; }
}

function snapshotItem(kind, file, snap, users) {
  var u = snap.user || {};
  var exists = !!(u.username && findUserByUsername(users, u.username));
  return {
    source: kind,
    file: file,
    savedAt: snap.savedAt || 0,
    id: u.id || '',
    username: u.username || '',
    nickname: u.nickname || '',
    email: u.email || '',
    avatar: getAvatarUrl(u) || '',
    createdAt: u.createdAt || 0,
    loginCount: u.loginCount || 0,
    exists: exists
  };
}

function readAuditLines(limit) {
  try {
    if (!fs.existsSync(AUDIT_FILE)) return [];
    var raw = fs.readFileSync(AUDIT_FILE, 'utf-8');
    var lines = raw.split('\n').filter(Boolean);
    if (lines.length > (limit || 30000)) lines = lines.slice(-(limit || 30000));
    var out = [];
    lines.forEach(function (l) {
      try { out.push(JSON.parse(l)); } catch (e) { }
    });
    return out;
  } catch (e) { return []; }
}

function maskEmail(email) {
  var e = String(email || '');
  var at = e.indexOf('@');
  if (at <= 0) return e;
  var name = e.slice(0, at);
  var shown = name.length <= 2 ? name.charAt(0) + '*' : name.slice(0, 2) + '*'.repeat(Math.min(6, name.length - 2));
  return shown + e.slice(at);
}

function randomTempPassword() {
  var chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  var bytes = crypto.randomBytes(10);
  var out = '';
  for (var i = 0; i < bytes.length; i++) out += chars.charAt(bytes[i] % chars.length);
  return out;
}

async function sendRecoveryMail(email, info) {
  var to = String(email || '').trim();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { sent: false, reason: '无可用邮箱' };
  var title = info.title || '小黑窝通行证账号恢复通知';
  var rows = [
    ['登录账号', info.username || ''],
    ['昵称', info.nickname || ''],
    [info.tempPassword ? '临时密码' : '密码', info.tempPassword || '沿用原密码'],
    ['恢复方式', info.method || ''],
    ['恢复时间', new Date().toLocaleString('zh-CN')]
  ].map(function (r) {
    return '<tr><td style="padding:6px 12px;color:#666;border-bottom:1px solid #eee;">' + escapeHtml(r[0]) + '</td><td style="padding:6px 12px;border-bottom:1px solid #eee;"><strong>' + escapeHtml(r[1]) + '</strong></td></tr>';
  }).join('');
  var html = '<div style="font-family:-apple-system,Segoe UI,Microsoft YaHei,sans-serif;max-width:520px;margin:0 auto;padding:20px;">' +
    '<h3 style="color:#3f6b36;margin:0 0 12px;">' + escapeHtml(title) + '</h3>' +
    '<p style="color:#444;font-size:14px;line-height:1.7;">你的小黑窝通行证已由管理员恢复，' + (info.tempPassword ? '请用下面的临时密码登录，登录后尽快在「账号设置」里修改密码。' : '可以继续使用原来的密码登录。') + '</p>' +
    '<table style="border-collapse:collapse;width:100%;font-size:14px;margin:14px 0;">' + rows + '</table>' +
    '<p style="font-size:13px;color:#888;">如果这不是你本人的账号，请忽略本邮件。</p>' +
    '</div>';
  try {
    await transporter.sendMail({
      from: '妖灵社区通行证 <' + emailConfig.auth.user + '>',
      to: to,
      subject: title,
      html: html
    });
    return { sent: true };
  } catch (e) {
    console.error('[Pass] 恢复邮件发送失败:', e.message);
    return { sent: false, reason: e.message };
  }
}

// 用快照还原账号：头像/昵称/邮箱/ID/创建时间全还原，密码生成临时密码
function restoreFromSnapshot(snap, opts) {
  var users = getUsers();
  var s = (snap && snap.user) || null;
  if (!s || !s.username) return { ok: false, message: '快照数据不完整' };
  var found = findUserByUsername(users, s.username);
  if (found) return { ok: false, message: '账号仍存在，无需恢复' };
  var tempPassword = randomTempPassword();
  var id = s.id;
  var idTaken = !id || Object.values(users).some(function (u) { return u.id === id; });
  if (idTaken) id = nextUserId(users);
  var avatar = s.avatar || '';
  if (avatar && avatar.charAt(0) === '/') {
    var abs = path.join(CHAT_AVATAR_DIR, path.basename(avatar));
    if (!fs.existsSync(abs) && s.avatarBackup) {
      // 头像源文件已丢：用备份里那份头像恢复
      try {
        var srcAv = path.join(ADV_BACKUP_DIR, 'avatars', path.basename(s.avatarBackup));
        if (!fs.existsSync(srcAv)) srcAv = path.join(ADV_ARCHIVE_DIR, 'avatars', path.basename(s.avatarBackup));
        if (fs.existsSync(srcAv)) {
          var newName = safeFilePart(id) + '_' + Date.now() + path.extname(srcAv).toLowerCase();
          fs.copyFileSync(srcAv, path.join(CHAT_AVATAR_DIR, newName));
          avatar = '/uploads/avatars/' + newName;
        } else {
          avatar = '';
        }
      } catch (e) {
        avatar = '';
      }
    } else if (!fs.existsSync(abs)) {
      avatar = '';
    }
  }
  var user = {
    id: id,
    username: s.username,
    nickname: s.nickname || s.username,
    email: (opts && opts.email) || s.email || '',
    avatar: avatar,
    createdAt: s.createdAt || Date.now(),
    joinedAt: s.joinedAt || s.createdAt || Date.now(),
    loginCount: s.loginCount || 0,
    lastLoginAt: s.lastLoginAt || 0,
    sites: s.sites || [],
    restoredAt: Date.now(),
    restoredFrom: (opts && opts.from) || 'backup'
  };
  setUserPassword(user, tempPassword);
  users[user.username] = user;
  saveUsers(users);
  auditLog('restore', { username: user.username, nickname: user.nickname, email: user.email, id: user.id, from: user.restoredFrom });
  return { ok: true, user: user, tempPassword: tempPassword };
}

// 由扫描到的资料额外重建账号
function rebuildAccount(item) {
  var users = getUsers();
  var username = String(item && item.username || '').trim();
  if (!username) return { ok: false, message: '缺少用户名' };
  if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(username)) return { ok: false, message: '用户名含不支持的字符' };
  if (findUserByUsername(users, username)) return { ok: false, message: '账号已存在' };
  var tempPassword = randomTempPassword();
  var user = {
    id: nextUserId(users),
    username: username,
    nickname: String(item.nickname || username).slice(0, 20),
    email: String(item.email || '').trim(),
    avatar: '',
    createdAt: Number(item.createdAt) || Date.now(),
    joinedAt: Number(item.createdAt) || Date.now(),
    loginCount: 0,
    sites: [],
    restoredAt: Date.now(),
    restoredFrom: 'rebuild'
  };
  setUserPassword(user, tempPassword);
  users[user.username] = user;
  saveUsers(users);
  auditLog('rebuild', { username: user.username, nickname: user.nickname, email: user.email, id: user.id });
  return { ok: true, user: user, tempPassword: tempPassword };
}

// 从 MySQL 用户表原样还原（含原密码）
async function restoreFromDatabase(username) {
  var rows = await db.query('SELECT id, data FROM chat_users');
  if (!rows) return { ok: false, message: '数据库不可用，无法比对' };
  var target = String(username || '').trim().toLowerCase();
  if (!target) return { ok: false, message: '缺少用户名' };
  var found = null;
  for (var i = 0; i < rows.length; i++) {
    try {
      var u = JSON.parse(rows[i].data);
      if (u && String(u.username || '').toLowerCase() === target) { found = u; break; }
    } catch (e) { }
  }
  if (!found) return { ok: false, message: '数据库里没有该账号' };
  var users = getUsers();
  if (findUserByUsername(users, found.username)) return { ok: false, message: '账号已存在，无需还原' };
  var user = Object.assign({}, found);
  var idTaken = !user.id || Object.values(users).some(function (x) { return x.id === user.id; });
  if (idTaken) user.id = nextUserId(users);
  if (user.avatar && String(user.avatar).charAt(0) === '/') {
    var abs = path.join(CHAT_AVATAR_DIR, path.basename(String(user.avatar)));
    if (!fs.existsSync(abs)) user.avatar = '';
  }
  if (!user.password && !user.passwordHash && !user.passwordHashed) {
    // 数据库里也没有密码字段，只能发临时密码
    var temp = randomTempPassword();
    setUserPassword(user, temp);
    user.restoredAt = Date.now();
    user.restoredFrom = 'database';
    users[user.username] = user;
    saveUsers(users);
    auditLog('restore', { username: user.username, nickname: user.nickname, email: user.email || '', id: user.id, from: 'database-temp' });
    return { ok: true, user: user, tempPassword: temp };
  }
  user.restoredAt = Date.now();
  user.restoredFrom = 'database';
  users[user.username] = user;
  saveUsers(users);
  auditLog('restore', { username: user.username, nickname: user.nickname, email: user.email || '', id: user.id, from: 'database' });
  return { ok: true, user: user, tempPassword: '' };
}

// === API: 前端页面访问上报 ===
async function handleAnalyticsHit(req, res) {
  try {
    var body = await readBody(req, 4096);
    var pagePath = String(body.path || '').slice(0, 200) || '/';
    var auth = verifyAuth(req);
    recordHit(clientIp(req), auth ? auth.user.username : '', pagePath);
    sendJSON(res, 200, { success: true });
  } catch (e) {
    console.error('[Pass] 流量埋点失败:', e.message);
    sendJSON(res, 200, { success: false });
  }
}

// 单日访客明细：一个 IP 一行；按用户聚合一份
function buildDayDetail(dayKey, day) {
  var vmap = (day && day.visitors) || {};
  var visitors = [];
  var byUser = {};
  Object.keys(vmap).forEach(function (ip) {
    var v = vmap[ip] || {};
    var pages = Object.keys(v.pages || {}).map(function (pt) { return { path: pt, pv: v.pages[pt] }; })
      .sort(function (a, b) { return b.pv - a.pv; }).slice(0, 3);
    visitors.push({ ip: ip, pv: v.pv || 0, user: v.user || '', first: v.first || 0, last: v.last || 0, pages: pages });
    if (v.user) {
      var u = byUser[v.user];
      if (!u) u = byUser[v.user] = { username: v.user, pv: 0, ips: {}, first: v.first || 0, last: 0 };
      u.pv += v.pv || 0;
      u.ips[ip] = v.pv || 0;
      if (!u.first || (v.first && v.first < u.first)) u.first = v.first;
      if ((v.last || 0) > u.last) u.last = v.last;
    }
  });
  visitors.sort(function (a, b) { return b.last - a.last; });
  var users = Object.keys(byUser).map(function (k) {
    var u = byUser[k];
    var ips = Object.keys(u.ips).sort(function (a, b) { return u.ips[b] - u.ips[a]; });
    return { username: k, pv: u.pv, ipCount: ips.length, first: u.first, last: u.last, ips: ips.slice(0, 5) };
  }).sort(function (a, b) { return b.last - a.last; });
  var guestIps = visitors.filter(function (v) { return !v.user; }).length;
  return {
    date: dayKey,
    tracked: Object.keys(vmap).length > 0,
    visitorCount: visitors.length,
    userCount: users.length,
    guestIpCount: guestIps,
    visitors: visitors.slice(0, 500),
    users: users.slice(0, 200)
  };
}

// === API: 管理员流量统计（年/月/日）===
function handleAdminAnalytics(req, res, url) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  var period = url.searchParams.get('period') || 'day';
  var anchor = String(url.searchParams.get('date') || '');
  var data = getAnalytics();
  var today = new Date();
  var buckets = [];
  var usedKeys = [];

  if (period === 'year') {
    var years = {};
    Object.keys(data).forEach(function (k) {
      var y = k.slice(0, 4);
      if (!years[y]) years[y] = emptyBucket(y);
      mergeDay(years[y], data[k]);
    });
    if (!Object.keys(years).length) years[String(today.getFullYear())] = emptyBucket(String(today.getFullYear()));
    buckets = Object.keys(years).sort().map(function (y) { return finishBucket(years[y]); });
    usedKeys = Object.keys(data);
  } else if (period === 'month') {
    var year = /^\d{4}$/.test(anchor) ? anchor : String(today.getFullYear());
    for (var m = 1; m <= 12; m++) {
      var mk = year + '-' + String(m).padStart(2, '0');
      var mb = emptyBucket(mk);
      Object.keys(data).forEach(function (k) {
        if (k.slice(0, 7) === mk) mergeDay(mb, data[k]);
      });
      buckets.push(finishBucket(mb));
    }
    usedKeys = Object.keys(data).filter(function (k) { return k.slice(0, 4) === year; });
  } else {
    // 日视图：只统计单天，默认今天，date=YYYY-MM-DD 切换
    var oneDay = /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? anchor : dayKeyOf(Date.now());
    var dayBucket = emptyBucket(oneDay);
    mergeDay(dayBucket, data[oneDay]);
    buckets.push(finishBucket(dayBucket));
    usedKeys = [oneDay];
  }

  // 汇总只统计当前所选范围（日=当天、月=当年、年=全部）
  var total = emptyBucket('total');
  usedKeys.forEach(function (k) { if (data[k]) mergeDay(total, data[k]); });
  var totalOut = finishBucket(total);
  var days = usedKeys.filter(function (k) { return !!data[k]; }).length;
  sendJSON(res, 200, {
    success: true,
    period: period,
    buckets: buckets,
    totals: { pv: totalOut.pv, uv: totalOut.uv, users: totalOut.users, guestPv: totalOut.guestPv, guestUv: totalOut.guestUv, authedPv: totalOut.authedPv, days: days },
    topPages: totalOut.topPages,
    topUsers: totalOut.topUsers,
    topIps: totalOut.topIps,
    detail: period === 'day' ? buildDayDetail(usedKeys[0], data[usedKeys[0]]) : null,
    since: Object.keys(data).sort()[0] || ''
  });
}

// === API: 管理员查看备份 / 注销归档列表 ===
function handleAdminRecoveryList(req, res, url) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  var kind = url.searchParams.get('type') === 'deleted' ? 'deleted' : 'backup';
  var q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  var limit = Math.min(500, parseInt(url.searchParams.get('limit') || '200', 10) || 200);
  var users = getUsers();
  var items = [];
  var files = listSnapshotFiles(kind);
  for (var i = 0; i < files.length && items.length < limit; i++) {
    var snap = readSnapshot(kind, files[i].file);
    if (!snap) continue;
    var it = snapshotItem(kind, files[i].file, snap, users);
    if (q) {
      var hay = (it.username + ' ' + it.nickname + ' ' + it.email + ' ' + it.id).toLowerCase();
      if (hay.indexOf(q) < 0) continue;
    }
    items.push(it);
  }
  sendJSON(res, 200, { success: true, type: kind, total: files.length, items: items });
}

// 汇总找回候选：注册备份 / 注销归档 / 审计日志 / MySQL 用户表（数据回退的兜底）
async function collectRecoveryCandidates(q, onlyMissing) {
  var keyword = String(q || '').trim().toLowerCase();
  var users = getUsers();
  var map = {};
  var stats = { backupFiles: 0, deletedFiles: 0, logLines: 0, dbUsers: 0 };

  function ensure(username) {
    var k = String(username || '').toLowerCase();
    if (!map[k]) {
      map[k] = { username: username, nickname: '', email: '', id: '', createdAt: 0, avatar: '', sources: [], backupFile: '', deletedFile: '', logCount: 0, logs: [], inDb: false, lastEvent: '' };
    }
    return map[k];
  }

  function match(text) {
    if (!keyword) return true;
    return String(text || '').toLowerCase().indexOf(keyword) >= 0;
  }

  ['deleted', 'backup'].forEach(function (kind) {
    var files = listSnapshotFiles(kind);
    if (kind === 'deleted') stats.deletedFiles = files.length; else stats.backupFiles = files.length;
    var limit = Math.min(files.length, 3000);
    for (var i = 0; i < limit; i++) {
      var snap = readSnapshot(kind, files[i].file);
      if (!snap) continue;
      var it = snapshotItem(kind, files[i].file, snap, users);
      if (!match(it.username + ' ' + it.nickname + ' ' + it.email + ' ' + it.id)) continue;
      var c = ensure(it.username);
      if (!c.nickname) c.nickname = it.nickname;
      if (!c.email) c.email = it.email;
      if (!c.id) c.id = it.id;
      if (!c.createdAt) c.createdAt = it.createdAt;
      if (!c.avatar) c.avatar = it.avatar;
      if (kind === 'deleted') c.deletedFile = it.file;
      else c.backupFile = it.file;
      if (c.sources.indexOf(kind) < 0) c.sources.push(kind);
    }
  });

  var lines = readAuditLines(40000);
  stats.logLines = lines.length;
  lines.forEach(function (l) {
    // 没有账号信息的日志（如备份/删除操作）不参与找回
    if (!l.username && !l.email) return;
    if (!match((l.username || '') + ' ' + (l.nickname || '') + ' ' + (l.email || '') + ' ' + (l.id || ''))) return;
    var c = ensure(l.username || l.email || '未知');
    if (!c.username || c.username === '未知') c.username = l.username || l.email || '未知';
    if (!c.nickname && l.nickname) c.nickname = l.nickname;
    if (!c.email && l.email) c.email = l.email;
    if (!c.id && l.id) c.id = l.id;
    if (!c.createdAt && l.event === 'register') c.createdAt = l.ts;
    c.logCount++;
    if (c.logs.length < 12) {
      c.logs.push({ ts: l.ts, event: l.event, nickname: l.nickname || '', email: l.email || '', ip: l.ip || '' });
    }
    if (c.sources.indexOf('log') < 0) c.sources.push('log');
    c.lastEvent = l.event;
  });

  // MySQL：库里还有、当前用户库里已经没有的账号，可直接原样还原（连原密码都在）
  var dbRows = await db.query('SELECT id, data FROM chat_users');
  if (dbRows) {
    stats.dbUsers = dbRows.length;
    dbRows.forEach(function (row) {
      var u = null;
      try { u = JSON.parse(row.data); } catch (e) { return; }
      if (!u || !u.username) return;
      if (!match(u.username + ' ' + (u.nickname || '') + ' ' + (u.email || '') + ' ' + (u.id || ''))) return;
      var c = ensure(u.username);
      if (!c.nickname) c.nickname = u.nickname || '';
      if (!c.email) c.email = u.email || '';
      if (!c.id) c.id = u.id || '';
      if (!c.createdAt) c.createdAt = u.createdAt || 0;
      c.inDb = true;
      if (c.sources.indexOf('mysql') < 0) c.sources.push('mysql');
    });
  }

  var items = Object.keys(map).map(function (k) { return map[k]; });
  items.forEach(function (c) {
    c.exists = !!findUserByUsername(users, c.username);
    c.emailMasked = maskEmail(c.email);
  });
  // 主动注销过的账号不算"缺失"（它们归"误注销恢复"标签，按归档还原）
  if (onlyMissing) items = items.filter(function (c) { return !c.exists && c.lastEvent !== 'delete'; });
  items.sort(function (a, b) {
    if (a.exists !== b.exists) return a.exists ? 1 : -1;
    if (!!a.backupFile !== !!b.backupFile) return a.backupFile ? -1 : 1;
    if (a.inDb !== b.inDb) return a.inDb ? -1 : 1;
    return (b.logCount || 0) - (a.logCount || 0);
  });
  return { items: items, stats: stats };
}

// === API: 按关键词扫描找回 ===
async function handleAdminRecoveryScan(req, res, url) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  var q = String(url.searchParams.get('q') || '').trim();
  if (!q) return sendJSON(res, 400, { success: false, error: '请输入要查找的用户名 / 昵称 / 邮箱' });
  var r = await collectRecoveryCandidates(q, false);
  sendJSON(res, 200, { success: true, keyword: q, scannedLogs: r.stats.logLines, stats: r.stats, items: r.items.slice(0, 100) });
}

// === API: 自动比对缺失账号（无需知道用户名/邮箱）===
async function handleAdminRecoveryMissing(req, res) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  var r = await collectRecoveryCandidates('', true);
  var users = getUsers();
  sendJSON(res, 200, {
    success: true,
    auto: true,
    keyword: '自动比对缺失账号',
    scannedLogs: r.stats.logLines,
    stats: {
      users: Object.keys(users).length,
      backupFiles: r.stats.backupFiles,
      deletedFiles: r.stats.deletedFiles,
      dbUsers: r.stats.dbUsers,
      missing: r.items.length
    },
    items: r.items.slice(0, 300)
  });
}

// === API: 从备份 / 注销归档恢复（还原全部资料，密码除外）===
async function handleAdminRecoveryRestore(req, res) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    var body = await readBody(req);
    var items = Array.isArray(body.items) ? body.items : [];
    var sendMail = body.sendMail !== false;
    if (!items.length) return sendJSON(res, 400, { success: false, error: '请先勾选要恢复的账号' });
    var results = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var r;
      var methodName = '备份还原';
      if (it.source === 'mysql') {
        methodName = '数据库还原';
        r = await restoreFromDatabase(it.username);
      } else {
        var kind = it.source === 'deleted' ? 'deleted' : 'backup';
        var snap = readSnapshot(kind, it.file);
        if (!snap) {
          results.push({ ok: false, username: it.username || '', message: '备份文件不存在或已损坏' });
          continue;
        }
        methodName = kind === 'deleted' ? '注销归档还原' : '备份还原';
        r = restoreFromSnapshot(snap, { email: it.email, from: kind === 'deleted' ? 'deleted-archive' : 'backup' });
      }
      if (!r.ok) {
        results.push({ ok: false, username: it.username || '', message: r.message });
        continue;
      }
      var mail = { sent: false, reason: '未发送' };
      if (sendMail) mail = await sendRecoveryMail(it.email || r.user.email, {
        title: '小黑窝通行证恢复通知',
        username: r.user.username,
        nickname: r.user.nickname,
        tempPassword: r.tempPassword,
        method: methodName
      });
      results.push({
        ok: true,
        username: r.user.username,
        nickname: r.user.nickname,
        email: maskEmail(it.email || r.user.email),
        tempPassword: r.tempPassword,
        mailSent: !!mail.sent,
        mailError: mail.reason || ''
      });
    }
    sendJSON(res, 200, { success: true, results: results });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 用扫描结果额外重建账号 ===
async function handleAdminRecoveryRebuild(req, res) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    var body = await readBody(req);
    var items = Array.isArray(body.items) ? body.items : [];
    var sendMail = body.sendMail !== false;
    if (!items.length) return sendJSON(res, 400, { success: false, error: '请先勾选要重建的账号' });
    var results = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var r = rebuildAccount(it);
      if (!r.ok) {
        results.push({ ok: false, username: it.username || '', message: r.message });
        continue;
      }
      var mail = { sent: false, reason: '未发送' };
      if (sendMail) mail = await sendRecoveryMail(it.email || r.user.email, {
        title: '小黑窝通行证账号重建通知',
        username: r.user.username,
        nickname: r.user.nickname,
        tempPassword: r.tempPassword,
        method: '日志扫描重建'
      });
      results.push({
        ok: true,
        username: r.user.username,
        nickname: r.user.nickname,
        email: maskEmail(it.email || r.user.email),
        tempPassword: r.tempPassword,
        mailSent: !!mail.sent,
        mailError: mail.reason || ''
      });
    }
    sendJSON(res, 200, { success: true, results: results });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 手动备份账号（含头像；不传 usernames 就是全部账号）===
async function handleAdminBackupCreate(req, res) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    var body = await readBody(req);
    var names = Array.isArray(body.usernames) ? body.usernames.filter(Boolean) : [];
    var users = getUsers();
    var list = [];
    if (names.length) {
      names.forEach(function (n) {
        var found = findUserByUsername(users, n);
        if (found) list.push(found.user);
      });
    } else {
      list = Object.values(users);
    }
    var created = 0;
    list.forEach(function (u) {
      if (backupUser(u, 'manual')) created++;
    });
    auditLog('backup-create', { by: admin.user.username, count: created, scope: names.length ? 'selected' : 'all' });
    sendJSON(res, 200, { success: true, total: list.length, created: created, scope: names.length ? 'selected' : 'all' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 删除备份文件（连备份里的头像副本一起删）===
async function handleAdminBackupDelete(req, res) {
  var admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    var body = await readBody(req);
    var files = Array.isArray(body.files) ? body.files : [];
    var deleted = 0;
    files.forEach(function (f) {
      var base = path.basename(String(f || ''));
      if (!/\.json$/.test(base)) return;
      var snap = readSnapshot('backup', base);
      try {
        var full = path.join(ADV_BACKUP_DIR, base);
        if (fs.existsSync(full)) {
          fs.unlinkSync(full);
          deleted++;
          var avName = snap && snap.user && snap.user.avatarBackup;
          if (avName) {
            var avPath = path.join(ADV_BACKUP_DIR, 'avatars', path.basename(String(avName)));
            try { if (fs.existsSync(avPath)) fs.unlinkSync(avPath); } catch (e2) { }
          }
        }
      } catch (e3) { }
    });
    auditLog('backup-delete', { by: admin.user.username, count: deleted });
    sendJSON(res, 200, { success: true, deleted: deleted });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// 进程退出前尽量把流量数据落盘
process.on('SIGTERM', function () {
  try { flushAnalytics(); } catch (e) { }
  process.exit(0);
});
process.on('SIGINT', function () {
  try { flushAnalytics(); } catch (e) { }
  process.exit(0);
});

biliLoadLoginSessions();
biliLoadBindings();

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (req.method === 'OPTIONS') {
    if (pathname.indexOf('/api/yaoLing/sso/') === 0) ssoCors(req, res);
    res.writeHead(200);
    res.end();
    return;
  }

  try {
    // 通行证API
    if (pathname === '/api/yaoLing/register' && req.method === 'POST') {
      return handleRegister(req, res);
    }
    if (pathname === '/api/yaoLing/login' && req.method === 'POST') {
      return handleLogin(req, res);
    }
    if (pathname === '/api/yaoLing/logout' && req.method === 'POST') {
      return handleLogout(req, res);
    }
    if (pathname === '/api/yaoLing/verify' && req.method === 'POST') {
      return handleVerify(req, res);
    }
    if (pathname === '/api/yaoLing/verify/siteToken' && req.method === 'POST') {
      return handleVerifySiteToken(req, res);
    }
    // 反向 SSO：外部站点账号登录本站
    if (pathname === '/api/yaoLing/identity-sites' && req.method === 'GET') {
      return handleIdentitySites(req, res);
    }
    if (pathname === '/api/yaoLing/siteLogin' && req.method === 'POST') {
      return handleSiteLogin(req, res);
    }
    if (pathname === '/api/yaoLing/user' && req.method === 'GET') {
      return handleGetUser(req, res);
    }
    if (pathname === '/api/yaoLing/sites' && req.method === 'GET') {
      return handleGetSites(req, res);
    }

    // === SSO 跨站：状态 / 免登录跳转 / 资料 / 授权 / 登录记录 ===
    if (pathname === '/api/yaoLing/sso/status' && req.method === 'GET') {
      return handleSsoStatus(req, res);
    }
    if (pathname === '/api/yaoLing/sso/launch' && req.method === 'GET') {
      return handleSsoLaunch(req, res, url);
    }
    if (pathname === '/api/yaoLing/sso/me' && req.method === 'GET') {
      return handleSsoMe(req, res, url);
    }
    if (pathname === '/api/yaoLing/sso/grants' && req.method === 'GET') {
      return handleSsoGrants(req, res);
    }
    if (pathname === '/api/yaoLing/sso/activity' && req.method === 'GET') {
      return handleSsoActivity(req, res, url);
    }
    if (pathname === '/api/yaoLing/sso/revoke' && req.method === 'POST') {
      return handleSsoRevoke(req, res);
    }

    // === 验证码 API ===
    if (pathname === '/api/yaoLing/sendCode' && req.method === 'POST') {
      return handleSendCode(req, res);
    }

    // === 头像 API ===
    if (pathname.startsWith('/api/yaoLing/avatar/') && req.method === 'GET') {
      return handleServeAvatar(req, res, pathname);
    }
    if (pathname === '/api/yaoLing/avatar/upload' && req.method === 'POST') {
      return handleUploadAvatar(req, res);
    }

    // === B站音乐代理（音乐播放器） ===
    if (pathname === '/api/yaoLing/bili/search' && req.method === 'GET') {
      return handleBiliSearch(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/audio' && req.method === 'GET') {
      return handleBiliAudio(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/stream' && req.method === 'GET') {
      return handleBiliStream(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/login/qr' && req.method === 'GET') {
      return handleBiliLoginQr(req, res);
    }
    if (pathname === '/api/yaoLing/bili/login/poll' && req.method === 'GET') {
      return handleBiliLoginPoll(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/login/status' && req.method === 'GET') {
      return handleBiliLoginStatus(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/login/logout' && req.method === 'GET') {
      return handleBiliLoginLogout(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/bind/qr' && req.method === 'GET') {
      return handleBiliBindQr(req, res);
    }
    if (pathname === '/api/yaoLing/bili/bind/poll' && req.method === 'GET') {
      return handleBiliBindPoll(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/bind/status' && req.method === 'GET') {
      return handleBiliBindStatus(req, res);
    }
    if (pathname === '/api/yaoLing/bili/bind/unbind' && req.method === 'POST') {
      return handleBiliBindUnbind(req, res);
    }
    if (pathname === '/api/yaoLing/bili/api' && req.method === 'GET') {
      return handleBiliProxy(req, res, url);
    }
    if (pathname === '/api/yaoLing/bili/internal/binding' && req.method === 'GET') {
      return handleBiliInternalBinding(req, res, url);
    }

    // === Minecraft 账号绑定 ===
    if (pathname === '/api/yaoLing/mc/status' && req.method === 'POST') {
      return handleMcStatus(req, res);
    }
    if (pathname === '/api/yaoLing/mc/bind' && req.method === 'POST') {
      return handleMcBind(req, res);
    }
    if (pathname === '/api/yaoLing/mc/login' && req.method === 'POST') {
      return handleMcLogin(req, res);
    }
    if (pathname === '/api/yaoLing/mc/mine' && req.method === 'GET') {
      return handleMcMine(req, res);
    }
    if (pathname === '/api/yaoLing/mc/unbind' && req.method === 'POST') {
      return handleMcUnbindSelf(req, res);
    }
    if (pathname === '/api/yaoLing/mc/admin/unbind' && req.method === 'POST') {
      return handleMcAdminUnbind(req, res);
    }
    if (pathname === '/api/yaoLing/mc/skin' && req.method === 'GET') {
      return handleMcSkin(req, res);
    }

    // === 入驻站点 API ===
    if (pathname === '/api/yaoLing/sites/submit' && req.method === 'POST') {
      return handleSiteSubmit(req, res);
    }
    if (pathname === '/api/yaoLing/sites/list' && req.method === 'GET') {
      return handleSiteList(req, res);
    }
    if (pathname === '/api/yaoLing/site/favicon' && req.method === 'GET') {
      return handleSiteFavicon(req, res, url.searchParams);
    }
    if (pathname === '/api/yaoLing/bili/avatar' && req.method === 'GET') {
      return handleBiliAvatar(req, res, url.searchParams);
    }

    // === 个人资料 API ===
    if (pathname === '/api/yaoLing/profile/nickname' && req.method === 'PUT') {
      return handleUpdateNickname(req, res);
    }
    if (pathname === '/api/yaoLing/profile/password' && req.method === 'PUT') {
      return handleUpdatePassword(req, res);
    }
    if (pathname === '/api/yaoLing/profile/email' && req.method === 'PUT') {
      return handleUpdateEmail(req, res);
    }

    // === 找回密码 API ===
    if (pathname === '/api/yaoLing/password/sendResetCode' && req.method === 'POST') {
      return handleSendResetCode(req, res);
    }
    if (pathname === '/api/yaoLing/password/reset' && req.method === 'POST') {
      return handleResetPassword(req, res);
    }

    // === 管理后台 API ===
    if (pathname === '/api/yaoLing/admin/sites' && req.method === 'GET') {
      return handleAdminSiteList(req, res);
    }
    if (pathname.startsWith('/api/yaoLing/admin/sites/') && req.method === 'PUT') {
      const siteId = pathname.split('/').pop();
      return handleAdminSiteUpdate(req, res, siteId);
    }
    if (pathname.startsWith('/api/yaoLing/admin/sites/') && req.method === 'DELETE') {
      const siteId = pathname.split('/').pop();
      return handleAdminSiteDelete(req, res, siteId);
    }
    if (pathname === '/api/yaoLing/admin/check' && req.method === 'GET') {
      return handleAdminCheck(req, res);
    }

    // 管理后台用户
    if (pathname === '/api/yaoLing/admin/users' && req.method === 'GET') {
      return handleAdminUserList(req, res);
    }
    if (pathname === '/api/yaoLing/admin/users' && req.method === 'POST') {
      return handleAdminUserAdd(req, res);
    }
    if (pathname.startsWith('/api/yaoLing/admin/users/') && req.method === 'PUT') {
      return handleAdminUserUpdate(req, res, pathname);
    }
    if (pathname.startsWith('/api/yaoLing/admin/users/') && req.method === 'DELETE') {
      return handleAdminUserDelete(req, res, pathname.split('/').pop());
    }

    // === 高级面板：流量统计与账号找回 ===
    if (pathname === '/api/yaoLing/analytics/hit' && req.method === 'POST') {
      return handleAnalyticsHit(req, res);
    }
    if (pathname === '/api/yaoLing/admin/analytics' && req.method === 'GET') {
      return handleAdminAnalytics(req, res, url);
    }
    if (pathname === '/api/yaoLing/admin/recovery/list' && req.method === 'GET') {
      return handleAdminRecoveryList(req, res, url);
    }
    if (pathname === '/api/yaoLing/admin/recovery/scan' && req.method === 'GET') {
      return handleAdminRecoveryScan(req, res, url);
    }
    if (pathname === '/api/yaoLing/admin/recovery/missing' && req.method === 'GET') {
      return handleAdminRecoveryMissing(req, res);
    }
    if (pathname === '/api/yaoLing/admin/recovery/restore' && req.method === 'POST') {
      return handleAdminRecoveryRestore(req, res);
    }
    if (pathname === '/api/yaoLing/admin/recovery/rebuild' && req.method === 'POST') {
      return handleAdminRecoveryRebuild(req, res);
    }
    if (pathname === '/api/yaoLing/admin/recovery/backup' && req.method === 'POST') {
      return handleAdminBackupCreate(req, res);
    }
    if (pathname === '/api/yaoLing/admin/recovery/backup/delete' && req.method === 'POST') {
      return handleAdminBackupDelete(req, res);
    }

    // === 外部 OAuth API ===
    if (pathname === '/api/yaoLing/oauth/authorize' && req.method === 'POST') {
      return handleOAuthAuthorize(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/token' && req.method === 'POST') {
      return handleOAuthToken(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/userinfo' && req.method === 'POST') {
      return handleOAuthUserinfo(req, res);
    }

    // === OAuth2 标准协议（浏览器重定向） ===
    if (pathname === '/api/yaoLing/oauth2/authorize' && req.method === 'GET') {
      return handleOAuth2Authorize(req, res, new URL(req.url, 'http://local'));
    }
    if (pathname === '/api/yaoLing/oauth2/login' && req.method === 'GET') {
      return handleOAuth2LoginPage(req, res, new URL(req.url, 'http://local'));
    }
    if (pathname === '/api/yaoLing/oauth2/login' && req.method === 'POST') {
      return handleOAuth2LoginSubmit(req, res);
    }
    if (pathname === '/api/yaoLing/oauth2/token' && req.method === 'POST') {
      return handleOAuth2Token(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/clients' && req.method === 'GET') {
      return handleMyOAuthClients(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/clients' && req.method === 'POST') {
      return handleCreateOAuthClient(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/clients/update' && req.method === 'POST') {
      return handleUpdateOAuthClient(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/clients/rotate' && req.method === 'POST') {
      return handleRotateOAuthClient(req, res);
    }
    if (pathname === '/api/yaoLing/oauth/clients/delete' && req.method === 'POST') {
      return handleDeleteOAuthClient(req, res);
    }
    if (pathname === '/api/yaoLing/oauth2/userinfo' && req.method === 'GET') {
      return handleOAuth2Userinfo(req, res);
    }

    // === 主站可编辑内容 ===
    if (pathname === '/api/yaoLing/site/content' && req.method === 'GET') {
      return handleSiteContentGet(req, res);
    }
    if (pathname === '/api/yaoLing/admin/site/content' && req.method === 'PUT') {
      return handleSiteContentSave(req, res);
    }
    if (pathname === '/api/yaoLing/admin/site/upload' && req.method === 'POST') {
      return handleSiteUpload(req, res);
    }

    // === 恶搞页面（funnyboon）===
    if (pathname === '/api/yaoLing/prank/status' && req.method === 'GET') {
      return handlePrankStatus(req, res);
    }
    if (pathname === '/api/yaoLing/admin/prank/upload' && req.method === 'POST') {
      return handlePrankUpload(req, res);
    }
    if (pathname === '/api/yaoLing/admin/prank/apply' && req.method === 'POST') {
      return handlePrankApply(req, res);
    }
    if (pathname === '/api/yaoLing/admin/prank/disable' && req.method === 'POST') {
      return handlePrankDisable(req, res);
    }
    if (pathname === '/api/yaoLing/prank/check' && req.method === 'GET') {
      return handlePrankCheck(req, res, url);
    }
    if (pathname === '/api/yaoLing/prank/html' && req.method === 'GET') {
      return handlePrankHtml(req, res);
    }

    // === 主站公告 ===
    if (pathname === '/api/yaoLing/announcements' && req.method === 'GET') {
      return handleAnnouncementList(req, res);
    }
    if (pathname === '/api/yaoLing/announcements/poll' && req.method === 'GET') {
      return handleAnnouncementPoll(req, res, url);
    }
    if (pathname === '/api/yaoLing/admin/announcements' && req.method === 'POST') {
      return handleAdminAnnouncementCreate(req, res);
    }
    if (pathname.startsWith('/api/yaoLing/admin/announcements/') && req.method === 'DELETE') {
      return handleAdminAnnouncementDelete(req, res, decodeURIComponent(pathname.split('/').pop()));
    }
    if (pathname === '/api/yaoLing/admin/announcement/upload' && req.method === 'POST') {
      return handleAdminAnnouncementUpload(req, res);
    }

    // === QQ 群名片 ===
    if (pathname === '/api/yaoLing/qq-groups' && req.method === 'GET') {
      return handleQQGroupsGet(req, res);
    }
    if (pathname === '/api/yaoLing/admin/qq-groups' && req.method === 'PUT') {
      return handleAdminQQGroupsSave(req, res);
    }
    if (pathname === '/api/yaoLing/qq-group-info' && req.method === 'GET') {
      return handleQQGroupInfo(req, res, url);
    }

    // === 聊天室链接小卡片 ===
    if (pathname === '/api/yaoLing/link-preview' && req.method === 'GET') {
      return handleLinkPreview(req, res, url);
    }

    // === 音乐播放器 ===
    if (pathname === '/api/yaoLing/music/visit' && req.method === 'POST') {
      return handleMusicVisit(req, res);
    }
    if (pathname === '/api/yaoLing/admin/music/stats' && req.method === 'GET') {
      return handleMusicStatsGet(req, res);
    }
    if (pathname === '/api/yaoLing/admin/music/playlist' && req.method === 'PUT') {
      return handleMusicPlaylistSave(req, res);
    }
    if (pathname === '/api/yaoLing/admin/music/upload' && req.method === 'POST') {
      return handleMusicUpload(req, res);
    }

    // === SSO 使用说明 ===
    if (pathname === '/api/yaoLing/docs' && req.method === 'GET') {
      return handleDocs(req, res);
    }

    // 本服务只提供 /api/yaoLing/ 接口，静态资源一律交给 Apache，
    // 避免把 yaoling-data、源码等敏感文件暴露出去
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');

  } catch (e) {
    console.error('[Pass] Error:', e.message);
    sendJSON(res, 500, { success: false, error: 'Server error: ' + e.message });
  }
});

// ===== Minecraft 账号绑定 =====
// 绑定关系：一个 MC 账号 ↔ 一个通行证，一对一。MC 服务端通过共享密钥调用。
function getMcBindings() {
  const data = readJSON(MC_BINDINGS_FILE, {});
  return (data && typeof data === 'object') ? data : {};
}
function saveMcBindings(data) { return writeJSON(MC_BINDINGS_FILE, data); }
function mcClientIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || (req.socket && req.socket.remoteAddress) || '';
}
function mcAudit(action, fields) {
  const line = JSON.stringify(Object.assign({ time: new Date().toISOString(), action }, fields || {})) + '\n';
  try { fs.appendFileSync(MC_AUDIT_FILE, line, 'utf-8'); }
  catch (e) { console.error('[MC] 审计日志写入失败:', e.message); }
}
function normalizeMcUuid(v) { return String(v || '').trim().toLowerCase(); }

// 正版/离线模式切换后 UUID 会变化：按 MC 名回退查找，并把绑定迁移到新 UUID
function findMcBindingKey(bindings, mcUuid, mcName) {
  if (bindings[mcUuid]) return mcUuid;
  if (!mcName) return null;
  const lower = mcName.toLowerCase();
  return Object.keys(bindings).find(k => bindings[k] && String(bindings[k].mcName || '').toLowerCase() === lower) || null;
}
function migrateMcBinding(bindings, oldKey, newUuid) {
  if (!oldKey || oldKey === newUuid) return;
  const entry = bindings[oldKey];
  if (!entry) return;
  delete bindings[oldKey];
  entry.mcUuid = newUuid;
  bindings[newUuid] = entry;
  saveMcBindings(bindings);
  mcAudit('bind_uuid_migrate', { from: oldKey, to: newUuid, mcName: entry.mcName, username: entry.username });
}
function requireMcKey(req, res) {
  if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
    sendJSON(res, 403, { success: false, error: '服务端鉴权失败' });
    return false;
  }
  return true;
}

// 查绑定状态：MC 服务端玩家进服时调用
async function handleMcStatus(req, res) {
  if (!requireMcKey(req, res)) return;
  try {
    const body = await readBody(req);
    const mcUuid = normalizeMcUuid(body.mcUuid);
    if (!mcUuid) return sendJSON(res, 400, { success: false, error: '缺少 mcUuid' });
    const bindings = getMcBindings();
    const mcName = String(body.mcName || '').trim();
    const key = findMcBindingKey(bindings, mcUuid, mcName);
    if (key && key !== mcUuid) migrateMcBinding(bindings, key, mcUuid);
    const entry = bindings[mcUuid];
    if (!entry) return sendJSON(res, 200, { success: true, bound: false, mcUuid });
    const users = getUsers();
    const user = users[entry.username];
    if (!user) {
      // 通行证已注销：清掉悬空绑定
      delete bindings[mcUuid];
      saveMcBindings(bindings);
      mcAudit('bind_orphan_clean', { mcUuid, mcName: entry.mcName, username: entry.username });
      return sendJSON(res, 200, { success: true, bound: false, mcUuid });
    }
    sendJSON(res, 200, {
      success: true, bound: true, mcUuid,
      username: entry.username,
      nickname: user.nickname || entry.username,
      mcName: entry.mcName,
      boundAt: entry.boundAt || 0
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// 绑定：MC 内 /bd <用户名> <密码>
async function handleMcBind(req, res) {
  if (!requireMcKey(req, res)) return;
  try {
    const body = await readBody(req);
    const mcUuid = normalizeMcUuid(body.mcUuid);
    const mcName = String(body.mcName || '').trim();
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!mcUuid || !mcName) return sendJSON(res, 400, { success: false, error: '缺少 Minecraft 账号信息' });
    if (!username || !password) return sendJSON(res, 400, { success: false, error: '请输入通行证用户名和密码' });

    const users = getUsers();
    const found = findUserByUsername(users, username);
    const user = found ? found.user : null;
    if (!user) {
      mcAudit('bind_failed', { mcUuid, mcName, username, ip: mcClientIp(req), reason: 'no_user' });
      return sendJSON(res, 401, { success: false, error: '通行证账号不存在，请先到小黑窝注册' });
    }
    const canonicalUsername = found.key;
    if (!verifyUserPassword(user, password)) {
      mcAudit('bind_failed', { mcUuid, mcName, username, ip: mcClientIp(req), reason: 'bad_password' });
      return sendJSON(res, 401, { success: false, error: '通行证密码错误' });
    }
    if (isBanned(user)) {
      mcAudit('bind_failed', { mcUuid, mcName, username, ip: mcClientIp(req), reason: 'banned' });
      return sendJSON(res, 403, { success: false, error: '该通行证已被封禁，无法绑定' });
    }

    const bindings = getMcBindings();
    const byMc = bindings[mcUuid];
    if (byMc && byMc.username !== canonicalUsername) {
      return sendJSON(res, 409, { success: false, error: '该 Minecraft 账号已绑定通行证：' + byMc.username + '，请先在网站解绑' });
    }
    const byUser = Object.values(bindings).find(b => b && b.username === canonicalUsername && b.mcUuid !== mcUuid);
    if (byUser) {
      return sendJSON(res, 409, { success: false, error: '该通行证已绑定 Minecraft 账号：' + (byUser.mcName || byUser.mcUuid) + '，一个通行证只能绑定一个 MC 账号' });
    }

    const now = Date.now();
    bindings[mcUuid] = {
      mcUuid, mcName, username: canonicalUsername,
      boundAt: (byMc && byMc.boundAt) || now,
      updatedAt: now,
      lastLoginAt: (byMc && byMc.lastLoginAt) || 0,
      lastLoginIp: (byMc && byMc.lastLoginIp) || ''
    };
    saveMcBindings(bindings);
    mcAudit('bind_success', { mcUuid, mcName, username: canonicalUsername, ip: mcClientIp(req) });
    console.log('[MC] 绑定成功:', mcName, '→', canonicalUsername);
    sendJSON(res, 200, { success: true, username: canonicalUsername, nickname: user.nickname || canonicalUsername, mcName });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// 登录：MC 内 /l <通行证密码>
async function handleMcLogin(req, res) {
  if (!requireMcKey(req, res)) return;
  try {
    const body = await readBody(req);
    const mcUuid = normalizeMcUuid(body.mcUuid);
    const mcName = String(body.mcName || '').trim();
    const password = String(body.password || '');
    if (!mcUuid) return sendJSON(res, 400, { success: false, error: '缺少 mcUuid' });
    if (!password) return sendJSON(res, 400, { success: false, error: '请输入通行证密码' });

    const bindings = getMcBindings();
    const bindKey = findMcBindingKey(bindings, mcUuid, mcName);
    if (bindKey && bindKey !== mcUuid) migrateMcBinding(bindings, bindKey, mcUuid);
    const entry = bindings[mcUuid];
    if (!entry) return sendJSON(res, 200, { success: false, code: 'not_bound', error: '该 Minecraft 账号尚未绑定通行证' });
    const users = getUsers();
    const user = users[entry.username];
    if (!user) {
      delete bindings[mcUuid];
      saveMcBindings(bindings);
      mcAudit('login_orphan_clean', { mcUuid, mcName: mcName || entry.mcName, username: entry.username });
      return sendJSON(res, 200, { success: false, code: 'not_bound', error: '绑定的通行证已不存在，请重新绑定' });
    }
    if (!verifyUserPassword(user, password)) {
      mcAudit('login_failed', { mcUuid, mcName: mcName || entry.mcName, username: entry.username, ip: mcClientIp(req), reason: 'bad_password' });
      return sendJSON(res, 401, { success: false, error: '通行证密码错误' });
    }
    if (isBanned(user)) {
      mcAudit('login_failed', { mcUuid, mcName: mcName || entry.mcName, username: entry.username, ip: mcClientIp(req), reason: 'banned' });
      return sendJSON(res, 403, { success: false, error: '该通行证已被封禁' });
    }
    entry.lastLoginAt = Date.now();
    entry.lastLoginIp = mcClientIp(req);
    if (mcName) entry.mcName = mcName;
    bindings[mcUuid] = entry;
    saveMcBindings(bindings);
    mcAudit('login_success', { mcUuid, mcName: entry.mcName, username: entry.username, ip: entry.lastLoginIp });
    sendJSON(res, 200, { success: true, username: entry.username, nickname: user.nickname || entry.username, mcName: entry.mcName });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// 网站端：查询当前登录通行证绑定的 MC 账号
function handleMcMine(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证' });
  const bindings = getMcBindings();
  const entry = Object.values(bindings).find(b => b && b.username === auth.user.username);
  if (!entry) return sendJSON(res, 200, { success: true, bound: false });
  sendJSON(res, 200, {
    success: true, bound: true,
    mcUuid: entry.mcUuid,
    mcName: entry.mcName,
    boundAt: entry.boundAt || 0,
    lastLoginAt: entry.lastLoginAt || 0
  });
}

// 网站端：皮肤头像。优先 Mojang，查不到再依次查皮肤站（LittleSkin / 红石皮肤站），缓存后返回 PNG
const MC_SKIN_CACHE = new Map();
const MC_SKIN_SITES = [
  { base: 'https://littleskin.cn/api/yggdrasil' },
  { base: 'https://mcskin.com.cn/api/yggdrasil' }
];

function texturesSkinUrl(profile) {
  const prop = (profile && profile.properties ? profile.properties : []).find(p => p && p.name === 'textures');
  if (!prop || !prop.value) return null;
  try {
    const t = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf-8'));
    return (t && t.textures && t.textures.SKIN && t.textures.SKIN.url) || null;
  } catch (e) {
    return null;
  }
}

async function mojangSkinUrl(uuid) {
  try {
    const r = await fetch('https://sessionserver.mojang.com/session/minecraft/profile/' + uuid, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    return texturesSkinUrl(await r.json());
  } catch (e) {
    return null;
  }
}

async function siteSkinUrl(name) {
  for (const site of MC_SKIN_SITES) {
    try {
      const r = await fetch(site.base + '/api/profiles/minecraft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([name]),
        signal: AbortSignal.timeout(8000)
      });
      if (!r.ok) continue;
      const list = await r.json();
      if (!Array.isArray(list) || !list.length) continue;
      const id = list[0] && list[0].id;
      if (!id) continue;
      const pr = await fetch(site.base + '/sessionserver/session/minecraft/profile/' + id, { signal: AbortSignal.timeout(8000) });
      if (!pr.ok) continue;
      const skin = texturesSkinUrl(await pr.json());
      if (skin) return skin;
    } catch (e) {
      console.error('[MC] 皮肤站查询失败(' + site.base + '):', e.message);
    }
  }
  return null;
}

async function handleMcSkin(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const uuid = normalizeMcUuid(url.searchParams.get('uuid') || '').replace(/-/g, '');
    const name = String(url.searchParams.get('name') || '').trim();
    if (!/^[0-9a-f]{32}$/.test(uuid) && !name) {
      return sendJSON(res, 400, { success: false, error: '缺少 uuid 或 name' });
    }

    const cacheKey = (uuid || '-') + '|' + name.toLowerCase();
    const cached = MC_SKIN_CACHE.get(cacheKey);
    if (cached && Date.now() - cached.at < 3600 * 1000) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
      return res.end(cached.buf);
    }

    let skinUrl = null;
    if (/^[0-9a-f]{32}$/.test(uuid)) skinUrl = await mojangSkinUrl(uuid);
    if (!skinUrl && name) skinUrl = await siteSkinUrl(name);
    if (!skinUrl) return sendJSON(res, 404, { success: false, error: '未找到该玩家的皮肤' });

    const skinRes = await fetch(skinUrl, { signal: AbortSignal.timeout(8000) });
    if (!skinRes.ok) return sendJSON(res, 502, { success: false, error: '皮肤下载失败' });
    const buf = Buffer.from(await skinRes.arrayBuffer());
    MC_SKIN_CACHE.set(cacheKey, { buf, at: Date.now() });
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
    res.end(buf);
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// 网站端：自助解绑
function handleMcUnbindSelf(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录通行证' });
  const bindings = getMcBindings();
  const hit = Object.keys(bindings).find(k => bindings[k] && bindings[k].username === auth.user.username);
  if (!hit) return sendJSON(res, 200, { success: true, message: '当前未绑定 MC 账号' });
  const entry = bindings[hit];
  delete bindings[hit];
  saveMcBindings(bindings);
  mcAudit('unbind_self', { mcUuid: entry.mcUuid, mcName: entry.mcName, username: entry.username, ip: mcClientIp(req) });
  sendJSON(res, 200, { success: true });
}

// 游戏内 OP 解绑：/mcbind unbind <玩家名>
async function handleMcAdminUnbind(req, res) {
  if (!requireMcKey(req, res)) return;
  try {
    const body = await readBody(req);
    const mcUuid = normalizeMcUuid(body.mcUuid);
    const mcName = String(body.mcName || '').trim();
    if (!mcUuid && !mcName) return sendJSON(res, 400, { success: false, error: '缺少 mcUuid 或 mcName' });
    const bindings = getMcBindings();
    const hit = Object.keys(bindings).find(k => (mcUuid && k === mcUuid) || (mcName && bindings[k].mcName && bindings[k].mcName.toLowerCase() === mcName.toLowerCase()));
    if (!hit) return sendJSON(res, 404, { success: false, error: '未找到该 Minecraft 账号的绑定记录' });
    const entry = bindings[hit];
    delete bindings[hit];
    saveMcBindings(bindings);
    mcAudit('unbind_op', { mcUuid: entry.mcUuid, mcName: entry.mcName, username: entry.username, actor: String(body.actor || ''), ip: mcClientIp(req) });
    sendJSON(res, 200, { success: true, username: entry.username, mcName: entry.mcName });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

const PORT = process.env.PASS_PORT || 8082;
server.listen(PORT, '127.0.0.1', () => {
  console.log('========================================');
  console.log('  妖灵社区 · 通行证服务已启动');
  console.log('  端口: ' + PORT);
  console.log('  地址: http://localhost:' + PORT);
  console.log('  API前缀: /api/yaoLing/');
  console.log('========================================');
});

// === API: 发送验证码（scenario: register | bind）===
async function handleSendCode(req, res) {
  try {
    const body = await readBody(req);
    const { email } = body;
    const scenario = body.scenario === 'bind' ? 'bind' : 'register';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJSON(res, 400, { success: false, error: '请输入有效的邮箱地址' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const key = (scenario === 'bind' ? 'bind:' : '') + email;
    verificationCodes.set(key, { code, expiresAt: Date.now() + 5 * 60 * 1000, used: false });
    const ok = await sendVerificationEmail(email, code, scenario);
    if (!ok) {
      return sendJSON(res, 500, { success: false, error: '验证码发送失败，请稍后重试' });
    }
    sendJSON(res, 200, { success: true, message: '验证码已发送至邮箱' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 注册（需要验证码）===
async function handleRegister(req, res) {
  try {
    const body = await readBody(req);
    const { username, nickname, password, email, code } = body;
    if (!username || username.length < 2) {
      return sendJSON(res, 400, { success: false, error: '账号至少2个字符' });
    }
    if (!nickname || nickname.length < 1) {
      return sendJSON(res, 400, { success: false, error: '请输入昵称' });
    }
    if (!password || password.length < 6) {
      return sendJSON(res, 400, { success: false, error: '密码至少6位' });
    }
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(username)) {
      return sendJSON(res, 400, { success: false, error: '账号只支持中英文数字下划线' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJSON(res, 400, { success: false, error: '请输入有效的邮箱地址' });
    }
    // 验证码校验
    if (!code) {
      return sendJSON(res, 400, { success: false, error: '请输入邮箱验证码' });
    }
    const entry = verificationCodes.get(email);
    if (!entry || entry.used || entry.expiresAt < Date.now()) {
      return sendJSON(res, 400, { success: false, error: '验证码无效或已过期，请重新获取' });
    }
    if (entry.code !== String(code)) {
      return sendJSON(res, 400, { success: false, error: '验证码不正确' });
    }
    entry.used = true;
    const users = getUsers();
    if (findUserByUsername(users, username)) {
      return sendJSON(res, 409, { success: false, error: '该账号已被注册' });
    }
    // 邮箱唯一
    const emailTaken = Object.values(users).some(u => u.email && u.email.toLowerCase() === email.toLowerCase());
    if (emailTaken) {
      return sendJSON(res, 409, { success: false, error: '该邮箱已被其他账号使用' });
    }
    const id = nextUserId(users);
    users[username] = {
      id, username, nickname,
      password: CHAT_HASH_PREFIX + chatPasswordHash(password),
      passwordHashed: true,
      passwordHash: hashPassword(password),
      email,
      createdAt: Date.now(),
      joinedAt: Date.now(),
      loginCount: 0,
      sites: []
    };
    saveUsers(users);
    backupUser(users[username], 'register');
    auditLog('register', { id, username, nickname, email, ip: clientIp(req) });
    console.log('[Pass] 新通行证注册:', id, '用户名:', username);
    sendJSON(res, 201, { success: true, id, username, nickname });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 登录 ===
async function handleLogin(req, res) {
  try {
    const body = await readBody(req);
    const { username, password } = body;
    if (!username || !password) {
      return sendJSON(res, 400, { success: false, error: '请输入账号和密码' });
    }
    const users = getUsers();
    const found = findUserByUsername(users, username);
    const user = found ? found.user : null;
    const canonicalUsername = found ? found.key : username;
    if (!user) {
      return sendJSON(res, 401, { success: false, error: '账号不存在' });
    }
    if (!verifyUserPassword(user, password)) {
      return sendJSON(res, 401, { success: false, error: '密码错误' });
    }
    // 封禁账号禁止
    if (isBanned(user)) {
      return sendJSON(res, 403, { success: false, error: '该账号已被封禁，请联系管理员' });
    }
    // 通行证令牌
    const token = generateToken();
    const tokens = getTokens();
    tokens[token] = {
      username: canonicalUsername,
      createdAt: Date.now(),
      expiresAt: Date.now() + PASS_TOKEN_TTL,
      type: 'pass'
    };
    // 清理过期token
    for (const t in tokens) {
      if (tokens[t].expiresAt < Date.now()) delete tokens[t];
    }
    saveTokens(tokens);
    // 用户登录记录
    user.loginCount = (user.loginCount || 0) + 1;
    user.lastLoginAt = Date.now();
    users[canonicalUsername] = user;
    saveUsers(users);
    // 设置Cookie
    setCookie(res, 'yaoling_token', token, { maxAge: Math.floor(PASS_TOKEN_TTL / 1000), sameSite: 'lax' });
    auditLog('login', { id: user.id, username: canonicalUsername, nickname: user.nickname, email: user.email || '', ip: clientIp(req) });
    console.log('[Pass] 通行证登录:', canonicalUsername, 'ID:', user.id);
    sendJSON(res, 200, {
      success: true,
      token,
      user: {
        id: user.id, username: user.username, nickname: user.nickname,
        email: user.email, loginCount: user.loginCount,
        sites: user.sites || [],
        avatar: getAvatarUrl(user),
        createdAt: user.createdAt,
        isAdmin: isAdmin(user)
      }
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 退出 ===
function handleLogout(req, res) {
  const token = getCookie(req, 'yaoling_token');
  const tokens = getTokens();
  let username = '';
  if (token) {
    const entry = tokens[token];
    if (entry) username = entry.username;
    delete tokens[token];
  }
  // 单点退出：同一用户在各站点的令牌一并作废，外站下次校验即失效
  let killed = 0;
  if (username) {
    for (const k in tokens) {
      const t = tokens[k];
      if (t && t.username === username && (t.type === 'site' || t.type === 'sso')) {
        delete tokens[k];
        killed += 1;
      }
    }
  }
  saveTokens(tokens);
  setCookie(res, 'yaoling_token', '', { maxAge: 0 });
  if (username) auditLog('logout', { username, sites: killed, ip: clientIp(req) });
  sendJSON(res, 200, { success: true, sites: killed });
}

// === API: 获取当前用户 ===
function handleGetUser(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 200, { success: false, user: null });
  }
  const { user } = auth;
  sendJSON(res, 200, {
    success: true,
    // 返回通行证令牌，供聊天室 WebSocket sso_login 凭证校验使用
    token: getCookie(req, 'yaoling_token'),
    user: {
      id: user.id, username: user.username, nickname: user.nickname,
      email: user.email, loginCount: user.loginCount,
      sites: user.sites || [],
      avatar: getAvatarUrl(user),
      createdAt: user.createdAt,
      isAdmin: isAdmin(user)
    }
  });
}

// === API: SSO验证（会馆服务器请求）===
async function handleVerify(req, res) {
  try {
    const body = await readBody(req);
    const { ticket, site, userId } = body;

    // 方案T: 跨站跳转票据（sso/launch 签发，一次性，2 分钟有效）
    if (body.ticket) {
      const tokens = getTokens();
      const entry = tokens[body.ticket];
      const siteId = String(body.site || (entry && entry.site) || '').trim();
      if (!entry || entry.type !== 'sso' || entry.expiresAt < Date.now()) {
        if (entry) { delete tokens[body.ticket]; saveTokens(tokens); }
        return sendJSON(res, 401, { success: false, error: '跨站票据无效或已过期' });
      }
      delete tokens[body.ticket];
      saveTokens(tokens);
      const users = getUsers();
      const found = findUserByUsername(users, entry.username);
      const user = found ? found.user : null;
      if (!user) {
        return sendJSON(res, 401, { success: false, error: '用户不存在' });
      }
      // 票据绑定了站点，不能被其它站点复用
      if (entry.site && entry.site !== 'unknown' && siteId && entry.site !== siteId) {
        return sendJSON(res, 403, { success: false, error: '票据与站点不匹配' });
      }
      const targetSite = siteId || entry.site;
      const siteToken = issueSiteToken(user, targetSite);
      siteGrantTouch(user, targetSite);
      saveSingleUser(user);
      auditLog('sso_ticket', { id: user.id, username: user.username, site: targetSite, ip: clientIp(req) });
      return sendJSON(res, 200, {
        success: true,
        siteToken,
        userId: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: getAvatarUrl(user),
        site: targetSite,
        message: '跨站免登录'
      });
    }

    // 方案A: 用通行证令牌直接验证（前端已登录的情况）
    if (body.token) {
      const tokens = getTokens();
      const entry = tokens[body.token];
      if (!entry || entry.expiresAt < Date.now()) {
        return sendJSON(res, 401, { success: false, error: '令牌无效或已过期' });
      }
      const users = getUsers();
      const user = users[entry.username];
      if (!user) {
        return sendJSON(res, 401, { success: false, error: '用户不存在' });
      }
      const siteToken = issueSiteToken(user, site);
      if (site) {
        siteGrantTouch(user, site);
        saveSingleUser(user);
      }
      auditLog('sso_issue', { id: user.id, username: user.username, site: site || '', via: 'token', ip: clientIp(req) });
      console.log('[SSO] 验证通过: 用户', user.username, '→ 站点:', site);
      return sendJSON(res, 200, {
        success: true,
        passToken: body.token,
        siteToken,
        userId: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: getAvatarUrl(user),
        message: '社区账号登录'
      });
    }

    // 方案B: Cookie自动验证（前端跳转带cookie的情况）
    const cookieAuth = verifyAuth(req);
    if (cookieAuth) {
      const { user } = cookieAuth;
      const siteToken = issueSiteToken(user, site);
      if (site) {
        siteGrantTouch(user, site);
        saveSingleUser(user);
      }
      auditLog('sso_issue', { id: user.id, username: user.username, site: site || '', via: 'cookie', ip: clientIp(req) });
      return sendJSON(res, 200, {
        success: true,
        siteToken,
        userId: user.id,
        username: user.username,
        nickname: user.nickname,
        avatar: getAvatarUrl(user),
        sites: user.sites || [],
        loginCount: user.loginCount || 0,
        message: '社区账号登录'
      });
    }

    return sendJSON(res, 401, { success: false, error: '请先登录通行证' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 第三方站点通过 siteToken 验证获取用户信息 ===
async function handleVerifySiteToken(req, res) {
  try {
    const body = await readBody(req);
    const { siteToken } = body;
    if (!siteToken) {
      return sendJSON(res, 400, { success: false, error: '缺少 siteToken 参数' });
    }
    const tokens = getTokens();
    const entry = tokens[siteToken];
    if (!entry || entry.type !== 'site' || entry.expiresAt < Date.now()) {
      if (entry) { delete tokens[siteToken]; saveTokens(tokens); }
      return sendJSON(res, 401, { success: false, error: 'siteToken 无效或已过期' });
    }
    const users = getUsers();
    const user = users[entry.username];
    if (!user) {
      return sendJSON(res, 401, { success: false, error: '用户不存在' });
    }
    delete tokens[siteToken];
    saveTokens(tokens);
    return sendJSON(res, 200, {
      success: true,
      username: user.username,
      nickname: user.nickname,
      userId: user.id,
      avatar: getAvatarUrl(user),
      email: user.email || null,
      site: entry.site
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}


// GET /api/yaoLing/sso/status —— 合作站点查询当前是否已登录本站通行证
function handleSsoStatus(req, res) {
  ssoCors(req, res);
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 200, { success: true, loggedIn: false });
  const u = auth.user;
  sendJSON(res, 200, {
    success: true,
    loggedIn: true,
    user: { id: u.id, username: u.username, nickname: u.nickname || u.username, avatar: getAvatarUrl(u) }
  });
}

// GET /api/yaoLing/sso/launch?site=&redirect= —— 已登录直接带票据跳回合作站点
function handleSsoLaunch(req, res, url) {
  ssoCors(req, res);
  const site = String(url.searchParams.get('site') || '').trim();
  const redirect = String(url.searchParams.get('redirect') || '').trim();
  if (!/^https?:\/\//i.test(redirect)) {
    return sendJSON(res, 400, { success: false, error: '缺少有效的 redirect 参数' });
  }
  let host = '';
  try { host = new URL(redirect).host.toLowerCase(); } catch (e) { }
  if (!host || !ssoAllowedHosts().has(host)) {
    return sendJSON(res, 403, { success: false, error: '回跳地址不在已入驻站点范围内' });
  }
  const auth = verifyAuth(req);
  if (!auth) {
    const back = '/api/yaoLing/sso/launch?site=' + encodeURIComponent(site) + '&redirect=' + encodeURIComponent(redirect);
    return redirect302(res, '/xiaoheiwo/account.html?redirect=' + encodeURIComponent(back) + '#pass');
  }
  const user = auth.user;
  const ticket = 't_' + crypto.randomBytes(16).toString('hex');
  const tokens = getTokens();
  tokens[ticket] = {
    username: user.username,
    userId: user.id,
    site: site || 'unknown',
    type: 'sso',
    createdAt: Date.now(),
    expiresAt: Date.now() + SSO_TICKET_TTL
  };
  saveTokens(tokens);
  auditLog('sso_launch', { id: user.id, username: user.username, site: site, ip: clientIp(req) });
  const sep = redirect.indexOf('?') === -1 ? '?' : '&';
  redirect302(res, redirect + sep + 'sso_ticket=' + encodeURIComponent(ticket) + '&sso_site=' + encodeURIComponent(site));
}

// GET /api/yaoLing/sso/me?siteToken= —— 外站拉取最新资料（不消费令牌，有效期同站点令牌）
function handleSsoMe(req, res, url) {
  ssoCors(req, res);
  const siteToken = String(url.searchParams.get('siteToken') || '');
  if (!siteToken) return sendJSON(res, 400, { success: false, error: '缺少 siteToken 参数' });
  const tokens = getTokens();
  const entry = tokens[siteToken];
  if (!entry || entry.type !== 'site' || entry.expiresAt < Date.now()) {
    return sendJSON(res, 401, { success: false, error: 'siteToken 无效或已过期' });
  }
  const users = getUsers();
  const user = users[entry.username];
  if (!user) return sendJSON(res, 401, { success: false, error: '用户不存在' });
  sendJSON(res, 200, { success: true, site: entry.site, user: ssoProfile(user) });
}

// GET /api/yaoLing/sso/grants —— 已授权站点（含首次授权/最近使用时间）
function handleSsoGrants(req, res) {
  ssoCors(req, res);
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  const user = auth.user;
  // 内置站点 + 已入驻站点：授权记录里可能存的是站点名（旧前端）也可能是站点 id
  const known = [
    { id: 'xiaoheiwo', name: '小黑窝', url: '/xiaoheiwo/index.html' },
    { id: 'chat', name: '聊天室', url: '/xiaoheiwo/chat/index.html' },
    { id: 'fan', name: '同人创作', url: '/xiaoheiwo/fan/index.html' },
    { id: 'film', name: '小黑影城', url: '/xiaoheiwo/film/index.html' }
  ].concat(getSites());
  const grants = (Array.isArray(user.sites) ? user.sites : []).map(id => {
    const s = known.find(x => x && (x.id === id || x.name === id)) || null;
    const g = (user.siteGrants && user.siteGrants[id]) || {};
    // 既查不到站点配置、又没有 SSO 使用记录的历史脏数据直接不展示
    if (!s && !g.lastAt) return null;
    return {
      siteId: id,
      name: (s && s.name) || id,
      url: (s && s.url) || '',
      avatar: (s && s.avatar) || '',
      firstAt: g.firstAt || null,
      lastAt: g.lastAt || null,
      count: g.count || 0
    };
  }).filter(Boolean).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  sendJSON(res, 200, { success: true, grants });
}

// GET /api/yaoLing/sso/activity —— 最近的 SSO 登录记录（读审计日志）
function handleSsoActivity(req, res, url) {
  ssoCors(req, res);
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  const username = auth.user.username;
  const limit = Math.min(50, Math.max(1, parseInt(url.searchParams.get('limit') || '10', 10) || 10));
  const events = readAuditLines(5000).filter(l => l && l.username === username
    && ['sso_issue', 'sso_ticket', 'sso_launch', 'sso_revoke', 'site_login', 'logout'].includes(l.event));
  const items = events.slice(-limit).reverse().map(l => ({
    event: l.event,
    site: l.site || '',
    via: l.via || '',
    ip: l.ip || '',
    at: l.ts || null
  }));
  sendJSON(res, 200, { success: true, items });
}

// POST /api/yaoLing/sso/revoke —— 撤销单个站点授权（site）或全部（all）
async function handleSsoRevoke(req, res) {
  ssoCors(req, res);
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  let body = {};
  try { body = await readBody(req); } catch (e) { body = {}; }
  const siteId = String(body.site || '').trim();
  const all = body.all === true || body.all === 'true';
  if (!all && !siteId) return sendJSON(res, 400, { success: false, error: '缺少站点参数' });
  const users = getUsers();
  const user = users[auth.user.username];
  if (!user) return sendJSON(res, 404, { success: false, error: '用户不存在' });
  const before = Array.isArray(user.sites) ? user.sites.slice() : [];
  const targets = all ? before : [siteId];
  user.sites = before.filter(x => targets.indexOf(x) === -1);
  if (user.siteGrants && typeof user.siteGrants === 'object') {
    for (const t of targets) delete user.siteGrants[t];
  }
  users[user.username] = user;
  saveUsers(users);
  // 同时作废该用户在这些站点上的站点令牌
  const tokens = getTokens();
  let killed = 0;
  for (const k in tokens) {
    const t = tokens[k];
    if (!t || t.username !== user.username || t.type !== 'site') continue;
    if (all || targets.indexOf(t.site) !== -1) { delete tokens[k]; killed += 1; }
  }
  saveTokens(tokens);
  auditLog('sso_revoke', { id: user.id, username: user.username, site: all ? 'all' : siteId, tokens: killed, ip: clientIp(req) });
  sendJSON(res, 200, { success: true, revoked: all ? before.length : 1, tokens: killed });
}

// === 反向 SSO：外部站点自有账号登录小黑窝 ===
// 站点在后台登记「校验接口 + 共享密钥」后，本站代用户向其发起带签名的密码校验，
// 校验通过即为该站点账号建立/复用独立的通行证账号（前缀区分，不合并同名本地账号）。
function getIdentities() { return readJSON(IDENTITIES_FILE, {}); }
function saveIdentities(m) { return writeJSON(IDENTITIES_FILE, m); }

function identityKey(siteId, sourceUsername) {
  return String(siteId) + ':' + String(sourceUsername || '').trim().toLowerCase();
}

// 站点用户名里只保留可做本站用户名的字符
function sanitizeAccountPart(v) {
  const s = String(v || '').replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '');
  return s.slice(0, 16) || 'user';
}

// 已开通反向登录的站点（已审核 + 开关打开 + 配好接口和密钥）
function identitySites() {
  return getSites().filter(s => s && s.approved && s.identityLogin && s.identityVerifyUrl && s.identitySecret);
}

// 反向登录失败次数限流：同一 IP 10 分钟最多 10 次失败
const siteLoginFails = new Map();
function siteLoginBlocked(ip) {
  const rec = siteLoginFails.get(ip);
  if (!rec) return false;
  if (rec.resetAt < Date.now()) { siteLoginFails.delete(ip); return false; }
  return rec.count >= 10;
}
function noteSiteLoginFail(ip) {
  const now = Date.now();
  let rec = siteLoginFails.get(ip);
  if (!rec || rec.resetAt < now) rec = { count: 0, resetAt: now + 10 * 60 * 1000 };
  rec.count += 1;
  siteLoginFails.set(ip, rec);
  if (siteLoginFails.size > 2000) {
    for (const [k, v] of siteLoginFails) { if (v.resetAt < now) siteLoginFails.delete(k); }
  }
}

// === API: 可用的反向登录站点列表（登录弹窗用） ===
function handleIdentitySites(req, res) {
  sendJSON(res, 200, {
    success: true,
    sites: identitySites().map(s => ({
      id: s.id,
      name: s.name,
      url: s.url || '',
      avatar: s.avatar || ''
    }))
  });
}

// === API: 外部站点账号登录本站 ===
async function handleSiteLogin(req, res) {
  try {
    const ip = clientIp(req);
    if (siteLoginBlocked(ip)) {
      return sendJSON(res, 429, { success: false, error: '尝试次数过多，请 10 分钟后再试' });
    }
    const body = await readBody(req);
    const siteId = String(body.siteId || '').trim();
    const sourceUsername = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!siteId || !sourceUsername || !password) {
      return sendJSON(res, 400, { success: false, error: '请输入站点账号和密码' });
    }
    const site = identitySites().find(s => s.id === siteId);
    if (!site) {
      return sendJSON(res, 404, { success: false, error: '该站点未开通账号登录' });
    }
    const verifyUrl = String(site.identityVerifyUrl);
    if (!/^https:\/\//i.test(verifyUrl) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/i.test(verifyUrl)) {
      return sendJSON(res, 400, { success: false, error: '站点校验接口必须使用 HTTPS' });
    }

    // 签名：HMAC-SHA256(secret, siteId + "\n" + 小写用户名 + "\n" + timestamp + "\n" + nonce)
    const timestamp = String(Date.now());
    const nonce = crypto.randomBytes(12).toString('hex');
    const signBase = [site.id, sourceUsername.toLowerCase(), timestamp, nonce].join('\n');
    const signature = crypto.createHmac('sha256', site.identitySecret).update(signBase).digest('hex');

    let payload = null;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const r = await fetch(verifyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Yaoling-Site': site.id,
          'X-Yaoling-Timestamp': timestamp,
          'X-Yaoling-Nonce': nonce,
          'X-Yaoling-Signature': signature
        },
        body: JSON.stringify({
          site: site.id, username: sourceUsername, password,
          timestamp, nonce, signature
        }),
        signal: controller.signal
      });
      clearTimeout(timer);
      payload = await r.json().catch(() => null);
    } catch (e) {
      console.error('[SiteLogin] 站点校验请求失败:', site.id, e.message);
      return sendJSON(res, 502, { success: false, error: '站点认证服务无响应，请稍后再试' });
    }

    const info = payload && payload.success ? (payload.user || payload) : null;
    if (!info) {
      noteSiteLoginFail(ip);
      return sendJSON(res, 401, {
        success: false,
        error: (payload && (payload.error || payload.message)) || '站点账号或密码错误'
      });
    }
    const returnedName = String(info.username || info.account || '').trim();
    if (!returnedName || returnedName.toLowerCase() !== sourceUsername.toLowerCase()) {
      noteSiteLoginFail(ip);
      return sendJSON(res, 401, { success: false, error: '站点返回的身份与登录账号不一致' });
    }

    const users = getUsers();
    const identities = getIdentities();
    const key = identityKey(site.id, sourceUsername);
    let localUsername = identities[key] || '';
    let user = localUsername ? users[localUsername] : null;

    // 兼容历史上手工建立的外部账号记录
    if (!user) {
      const matched = Object.values(users).find(u => u && u.externalIdentity
        && u.externalIdentity.siteId === site.id
        && String(u.externalIdentity.username || '').toLowerCase() === sourceUsername.toLowerCase());
      if (matched) { user = matched; localUsername = matched.username; }
    }

    const nickname = String(info.nickname || info.name || sourceUsername).trim().slice(0, 20) || sourceUsername;
    const avatarUrl = String(info.avatar || info.avatar_url || '');

    if (!user) {
      // 首次登录：按站点前缀建独立账号，避免与本站同名账号混淆/冒用
      const prefix = String(site.identityPrefix || 'site').trim().toLowerCase();
      const base = (prefix + '_' + sanitizeAccountPart(sourceUsername)).slice(0, 24);
      let candidate = base;
      let n = 1;
      const taken = (name) => !!users[name] || Object.values(identities).includes(name);
      while (taken(candidate)) {
        n += 1;
        if (n > 99) return sendJSON(res, 500, { success: false, error: '账号创建失败，请联系管理员' });
        candidate = base.slice(0, 20) + '_' + n;
      }
      user = {
        id: nextUserId(users),
        username: candidate,
        nickname,
        password: '',
        passwordHashed: false,
        avatar: /^https?:\/\//i.test(avatarUrl) ? avatarUrl : '',
        signature: site.name + ' 账号',
        email: '',
        createdAt: Date.now(),
        joinedAt: Date.now(),
        loginCount: 0,
        sites: [],
        nicknameCustomized: false,
        externalIdentity: {
          siteId: site.id,
          siteName: site.name,
          username: sourceUsername,
          uid: String(info.uid || info.id || '')
        }
      };
      users[candidate] = user;
      localUsername = candidate;
      console.log('[SiteLogin] 新建外部站点账号:', site.id, sourceUsername, '→', candidate);
    } else {
      // 老账号：只同步用户没自定义过的昵称/头像
      if (!user.nicknameCustomized && nickname) user.nickname = nickname;
      if (!user.avatarCustomized && /^https?:\/\//i.test(avatarUrl)) user.avatar = avatarUrl;
      user.externalIdentity = {
        siteId: site.id,
        siteName: site.name,
        username: sourceUsername,
        uid: String(info.uid || info.id || (user.externalIdentity && user.externalIdentity.uid) || '')
      };
    }

    if (isBanned(user)) {
      return sendJSON(res, 403, { success: false, error: '该账号已被封禁，请联系管理员' });
    }

    user.loginCount = (user.loginCount || 0) + 1;
    user.lastLoginAt = Date.now();
    users[localUsername] = user;
    identities[key] = localUsername;
    saveUsers(users);
    saveIdentities(identities);

    const token = generateToken();
    const tokens = getTokens();
    tokens[token] = {
      username: localUsername,
      createdAt: Date.now(),
      expiresAt: Date.now() + PASS_TOKEN_TTL,
      type: 'pass'
    };
    for (const t in tokens) {
      if (tokens[t].expiresAt < Date.now()) delete tokens[t];
    }
    saveTokens(tokens);
    setCookie(res, 'yaoling_token', token, { maxAge: Math.floor(PASS_TOKEN_TTL / 1000), sameSite: 'lax' });
    siteLoginFails.delete(ip);
    // 本站以该站账号身份登录，等价于该站点的一次 SSO 登录
    siteGrantTouch(user, site.id);
    saveSingleUser(user);
    auditLog('site_login', { id: user.id, username: localUsername, site: site.id, via: 'site_account', ip: ip });
    console.log('[SiteLogin] 站点账号登录成功:', site.id, sourceUsername, '→', localUsername);
    sendJSON(res, 200, {
      success: true,
      token,
      identitySite: site.id,
      user: {
        id: user.id, username: user.username, nickname: user.nickname,
        email: user.email, loginCount: user.loginCount,
        sites: user.sites || [],
        avatar: getAvatarUrl(user),
        createdAt: user.createdAt,
        isAdmin: isAdmin(user)
      }
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 获取允许的站点列表 ===
function handleGetSites(req, res) {
  const settledSites = getSites();
  const builtInSites = [
    { key: 'xiaoheiwo', name: '小黑窝', url: '/xiaoheiwo/index.html' },
    { key: 'chat', name: '聊天室', url: '/xiaoheiwo/chat/index.html' },
    { key: 'fan', name: '同人创作', url: '/xiaoheiwo/fan/index.html' },
    { key: 'film', name: '小黑影城', url: '/xiaoheiwo/film/index.html' }
  ];
  sendJSON(res, 200, {
    success: true,
    sites: builtInSites,
    settledSites: settledSites.filter(s => s.approved).map(publicSite)
  });
}

// === API: 头像服务 ===
function handleServeAvatar(req, res, pathname) {
  const userId = pathname.replace('/api/yaoLing/avatar/', '');
  if (!userId) { res.writeHead(400); res.end('Bad Request'); return; }
  // 通行证用户
  const users = getUsers();
  let user = null;
  for (const u of Object.values(users)) {
    if (u.id === userId) { user = u; break; }
  }
  // 全站统一头像：优先取聊天室用户头像
  tryChatAvatar(userId, user ? user.username : null, res, () => {
    // 聊天室无头像
    if (!user || !user.avatar) { serveDefaultAvatar(res); return; }
    // 统一库头像为 /uploads/... 路径时由 tryChatAvatar 处理，这里只处理旧版裸文件名
    if (String(user.avatar).startsWith('/')) { serveDefaultAvatar(res); return; }
    const avatarPath = path.join(AVATAR_DIR, user.avatar);
    fs.readFile(avatarPath, (err, data) => {
      if (err) { serveDefaultAvatar(res); return; }
      const ext = path.extname(user.avatar).toLowerCase();
      const ct = MIME_TYPES[ext] || 'image/png';
      res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=3600' });
      res.end(data);
    });
  });
}

// 默认头像
function serveDefaultAvatar(res) {
  const defaultAvatar = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/assets/images/lxh.png');
  fs.readFile(defaultAvatar, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
    res.end(data);
  });
}

// 从聊天室用户
function tryChatAvatar(userId, ssoUsername, res, onMiss) {
  const chatUsersFile = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/data/users.json');
  try {
    if (!fs.existsSync(chatUsersFile)) { onMiss(); return false; }
    const chatUsers = JSON.parse(fs.readFileSync(chatUsersFile, 'utf8'));
    let cu = null;
    if (Array.isArray(chatUsers)) {
      for (const u of chatUsers) {
        if (u.id === userId || (ssoUsername && (u.username === ssoUsername || u.username === 'yl_' + ssoUsername))) { cu = u; break; }
      }
    }
    if (cu && cu.avatar) {
      let filePath = null;
      if (cu.avatar.startsWith('/uploads/avatars/')) {
        filePath = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/uploads/avatars', path.basename(cu.avatar));
      } else if (cu.avatar.startsWith('/fan/uploads/')) {
        filePath = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/fan/uploads', cu.avatar.replace('/fan/uploads/', ''));
      } else if (/^avatar[1-4]$/.test(cu.avatar)) {
        filePath = path.join(SITE_ROOT, 'htdocs/xiaoheiwo/chat/assets/images', cu.avatar + '.png');
      }
      if (filePath && fs.existsSync(filePath)) {
        const data = fs.readFileSync(filePath);
        const ext = path.extname(filePath).toLowerCase();
        const ct = MIME_TYPES[ext] || 'image/png';
        res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=3600' });
        res.end(data);
        return true;
      }
    }
  } catch (e) {
    console.warn('[Pass] 聊天室头像 fallback 失败:', e.message);
  }
  onMiss();
  return false;
}

// === API: 上传头像 ===
async function handleUploadAvatar(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 401, { success: false, error: '请先登录' });
  }
  try {
    const body = await readBody(req);
    const { image } = body;
    if (!image || !image.startsWith('data:image/')) {
      return sendJSON(res, 400, { success: false, error: '请提供有效的图片数据' });
    }
    const matches = image.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!matches) {
      return sendJSON(res, 400, { success: false, error: '图片格式无效' });
    }
    const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
    // 安全:扩展名白名单,禁止 SVG 等可执行脚本格式(存储型 XSS)
    const ALLOWED_AVATAR_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
    if (!ALLOWED_AVATAR_EXTS.includes(ext)) {
      return sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 格式头像' });
    }
    const buffer = Buffer.from(matches[2], 'base64');
    const filename = auth.user.id + '_' + Date.now() + '.' + ext;
    // 统一用户库：头像写入聊天室头像目录，聊天室与通行证共用同一张头像
    const filePath = path.join(CHAT_AVATAR_DIR, filename);
    fs.writeFileSync(filePath, buffer);
    // 更新用户头像
    const users = getUsers();
    users[auth.user.username].avatar = '/uploads/avatars/' + filename;
    saveUsers(users);
    auditLog('avatar', { id: auth.user.id, username: auth.user.username, nickname: auth.user.nickname, email: auth.user.email || '', ip: clientIp(req) });
    pushProfileToSites(users[auth.user.username], ['avatar']);
    console.log('[Pass] 头像上传:', auth.user.username, filename);
    sendJSON(res, 200, { success: true, avatar: getAvatarUrl(users[auth.user.username]) });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 入驻站点提交 ===
async function handleSiteSubmit(req, res) {
  try {
    const body = await readBody(req);
    const { url, name, description, avatar, ssoCompatible } = body;
    if (!url || !name) {
      return sendJSON(res, 400, { success: false, error: '网址和名称为必填项' });
    }
    if (!/^https?:\/\/.+/.test(url)) {
      return sendJSON(res, 400, { success: false, error: '请输入有效的网址（以http://或https://开头）' });
    }
    const sites = getSites();
    const submitter = verifyAuth(req);
    const site = {
      id: 'site_' + Date.now(),
      url, name,
      description: description || '',
      avatar: avatar || '',
      ssoCompatible: !!ssoCompatible,
      approved: true,
      submittedAt: Date.now(),
      submitter: submitter ? submitter.user.username : 'anonymous'
    };
    sites.push(site);
    saveSites(sites);
    console.log('[Pass] 新站点入驻申请:', name, url);
    sendJSON(res, 201, { success: true, message: '入驻申请已提交，等待审核', site });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 入驻站点列表 ===
function handleSiteList(req, res) {
  const sites = getSites();
  sendJSON(res, 200, {
    success: true,
    sites: sites.filter(s => s.approved).map(publicSite)
  });
}

// === API: 站点 favicon 自动抓取（同源代理，供合作站点图标兜底） ===
const faviconCache = new Map(); // origin -> { buf, type, at }

async function handleSiteFavicon(req, res, q) {
  let target = String(q.get('url') || '').trim();
  if (!target) return sendJSON(res, 400, { success: false, error: '缺少 url' });
  if (!/^https?:\/\//i.test(target)) target = 'https://' + target;
  let origin;
  try {
    const u = new URL(target);
    if (!/^https?:$/.test(u.protocol)) throw new Error('bad');
    origin = u.origin;
  } catch (e) {
    return sendJSON(res, 400, { success: false, error: 'url 无效' });
  }

  const hit = faviconCache.get(origin);
  if (hit && Date.now() - hit.at < 6 * 60 * 60 * 1000) {
    res.writeHead(200, {
      'Content-Type': hit.type,
      'Cache-Control': 'public, max-age=21600',
      'Content-Length': hit.buf.length
    });
    return res.end(hit.buf);
  }

  const headers = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' };
  const candidates = [origin + '/favicon.ico'];

  // 先抓首页，从 <link rel="icon"> 里找图标地址
  try {
    const r = await fetch(origin + '/', { headers, redirect: 'follow' });
    if (r.ok) {
      const html = await r.text();
      const re = /<link[^>]+rel=["']?[^"'>]*icon[^"'>]*["']?[^>]*>/gi;
      const tags = html.match(re) || [];
      for (const tag of tags) {
        const m = tag.match(/href=["']([^"']+)["']/i);
        if (!m) continue;
        try { candidates.unshift(new URL(m[1], origin).href); } catch (e) { }
      }
    }
  } catch (e) { }

  for (const src of candidates) {
    try {
      const r = await fetch(src, { headers, redirect: 'follow' });
      if (!r.ok) continue;
      const type = r.headers.get('content-type') || '';
      if (!/image|icon/i.test(type)) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > 512 * 1024) continue;
      faviconCache.set(origin, { buf, type, at: Date.now() });
      res.writeHead(200, {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=21600',
        'Content-Length': buf.length
      });
      return res.end(buf);
    } catch (e) { }
  }
  sendJSON(res, 404, { success: false, error: '未找到图标' });
}

// === API: B 站头像（服务端代理，避免浏览器跨域和风控） ===
const biliAvatarCache = new Map(); // mid -> { avatar, at }

async function handleBiliAvatar(req, res, q) {
  const mid = String(q.get('mid') || '').trim();
  if (!/^\d{1,20}$/.test(mid)) return sendJSON(res, 400, { success: false, error: 'mid 无效' });

  const hit = biliAvatarCache.get(mid);
  if (hit && Date.now() - hit.at < 6 * 60 * 60 * 1000) {
    return sendJSON(res, 200, { success: !!hit.avatar, avatar: hit.avatar || '' });
  }

  let avatar = '';
  try {
    const r = await fetch('https://api.bilibili.com/x/web-interface/card?mid=' + mid, {
      headers: Object.assign({}, BILI_BASE_HEADERS)
    });
    const d = await r.json();
    avatar = (d && d.data && d.data.card && d.data.card.face) || '';
    if (avatar.indexOf('//') === 0) avatar = 'https:' + avatar;
  } catch (e) { }

  biliAvatarCache.set(mid, { avatar, at: Date.now() });
  sendJSON(res, 200, { success: !!avatar, avatar });
}

// === API: 修改昵称 ===
async function handleUpdateNickname(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 401, { success: false, error: '请先登录' });
  }
  try {
    const body = await readBody(req);
    const nickname = (body.nickname || '').trim();
    if (!nickname) {
      return sendJSON(res, 400, { success: false, error: '昵称不能为空' });
    }
    if (nickname.length > 20) {
      return sendJSON(res, 400, { success: false, error: '昵称不能超过20个字符' });
    }
    const users = getUsers();
    const user = users[auth.user.username];
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    user.nickname = nickname;
    users[auth.user.username] = user;
    saveUsers(users);
    auditLog('nickname', { id: user.id, username: user.username, nickname: nickname, email: user.email || '', ip: clientIp(req) });
    pushProfileToSites(user, ['nickname']);
    console.log('[Pass] 用户修改昵称:', auth.user.username, '->', nickname);
    sendJSON(res, 200, {
      success: true,
      message: '昵称修改成功',
      user: {
        id: user.id, username: user.username, nickname: user.nickname,
        email: user.email, loginCount: user.loginCount,
        sites: user.sites || [],
        avatar: getAvatarUrl(user),
        createdAt: user.createdAt,
        isAdmin: isAdmin(user)
      }
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 修改密码 ===
async function handleUpdatePassword(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 401, { success: false, error: '请先登录' });
  }
  try {
    const body = await readBody(req);
    const oldPassword = body.oldPassword || '';
    const newPassword = body.newPassword || '';
    if (!oldPassword) {
      return sendJSON(res, 400, { success: false, error: '请输入当前密码' });
    }
    if (!newPassword || newPassword.length < 6) {
      return sendJSON(res, 400, { success: false, error: '新密码至少6位' });
    }
    if (newPassword.length > 32) {
      return sendJSON(res, 400, { success: false, error: '新密码不能超过32位' });
    }
    if (oldPassword === newPassword) {
      return sendJSON(res, 400, { success: false, error: '新密码不能与当前密码相同' });
    }
    const users = getUsers();
    const user = users[auth.user.username];
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    // 校验当前密码（兼容通行证与聊天室两种哈希）
    if (!verifyUserPassword(user, oldPassword)) {
      return sendJSON(res, 401, { success: false, error: '当前密码不正确' });
    }
    // 更新密码哈希（同时写通行证与聊天室两种格式）
    setUserPassword(user, newPassword);
    users[auth.user.username] = user;
    saveUsers(users);
    // 安全：使该用户的所有通行证/站点令牌失效（重新登录）
    const tokens = getTokens();
    let removed = 0;
    for (const t in tokens) {
      if (tokens[t].username === user.username) {
        delete tokens[t];
        removed++;
      }
    }
    saveTokens(tokens);
    // 会话Cookie
    setCookie(res, 'yaoling_token', '', { maxAge: 0 });
    console.log('[Pass] 用户修改密码:', user.username, '失效令牌数:', removed);
    sendJSON(res, 200, { success: true, message: '密码修改成功，请重新登录' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 找回密码 - 发送验证码到绑定邮箱 ===
async function handleSendResetCode(req, res) {
  try {
    const body = await readBody(req);
    const username = String(body.username || '').trim();
    if (!username) {
      return sendJSON(res, 400, { success: false, error: '请输入通行证账号' });
    }
    const users = getUsers();
    const found = findUserByUsername(users, username);
    const user = found ? found.user : null;
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '账号不存在' });
    }
    const email = user.email || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJSON(res, 400, { success: false, error: '该账号未绑定有效邮箱，无法找回密码' });
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    verificationCodes.set('reset:' + username, { code, expiresAt: Date.now() + 5 * 60 * 1000, used: false });
    const ok = await sendVerificationEmail(email, code, 'reset');
    if (!ok) {
      return sendJSON(res, 500, { success: false, error: '验证码发送失败，请稍后重试' });
    }
    console.log('[Pass] 找回密码验证码已发送:', username);
    sendJSON(res, 200, { success: true, message: '验证码已发送至绑定邮箱' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 找回密码 - 验证码 + 新密码 ===
async function handleResetPassword(req, res) {
  try {
    const body = await readBody(req);
    const username = String(body.username || '').trim();
    const code = String(body.code || '').trim();
    const newPassword = body.newPassword || '';
    if (!username) {
      return sendJSON(res, 400, { success: false, error: '请输入通行证账号' });
    }
    if (!code) {
      return sendJSON(res, 400, { success: false, error: '请输入验证码' });
    }
    if (!newPassword || newPassword.length < 6) {
      return sendJSON(res, 400, { success: false, error: '新密码至少6位' });
    }
    if (newPassword.length > 32) {
      return sendJSON(res, 400, { success: false, error: '新密码不能超过32位' });
    }
    const entry = verificationCodes.get('reset:' + username);
    if (!entry || entry.used || entry.expiresAt < Date.now()) {
      return sendJSON(res, 400, { success: false, error: '验证码无效或已过期，请重新获取' });
    }
    if (entry.code !== code) {
      return sendJSON(res, 400, { success: false, error: '验证码不正确' });
    }
    entry.used = true;
    const users = getUsers();
    const found = findUserByUsername(users, username);
    const user = found ? found.user : null;
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '账号不存在' });
    }
    const canonicalUsername = found.key;
    setUserPassword(user, newPassword);
    saveUsers(users);
    // 安全：使该用户所有令牌失效
    const tokens = getTokens();
    let removed = 0;
    for (const t in tokens) {
      if (tokens[t].username === canonicalUsername) {
        delete tokens[t];
        removed++;
      }
    }
    saveTokens(tokens);
    console.log('[Pass] 找回密码重置:', canonicalUsername, '失效令牌数:', removed);
    sendJSON(res, 200, { success: true, message: '密码已重置，请使用新密码登录' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 改绑邮箱（登录态，需当前密码 + 新邮箱验证码）===
async function handleUpdateEmail(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 401, { success: false, error: '请先登录' });
  }
  try {
    const body = await readBody(req);
    const newEmail = String(body.newEmail || '').trim();
    const code = String(body.code || '').trim();
    const password = body.password || '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      return sendJSON(res, 400, { success: false, error: '请输入有效的邮箱地址' });
    }
    if (!code) {
      return sendJSON(res, 400, { success: false, error: '请输入新邮箱验证码' });
    }
    if (!password) {
      return sendJSON(res, 400, { success: false, error: '请输入当前密码' });
    }
    const entry = verificationCodes.get('bind:' + newEmail);
    if (!entry || entry.used || entry.expiresAt < Date.now()) {
      return sendJSON(res, 400, { success: false, error: '验证码无效或已过期，请重新获取' });
    }
    if (entry.code !== code) {
      return sendJSON(res, 400, { success: false, error: '验证码不正确' });
    }
    const users = getUsers();
    const user = users[auth.user.username];
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    if (!verifyUserPassword(user, password)) {
      return sendJSON(res, 401, { success: false, error: '当前密码不正确' });
    }
    // 邮箱不能其他
    for (const k in users) {
      if (k !== user.username && users[k].email === newEmail) {
        return sendJSON(res, 409, { success: false, error: '该邮箱已被其他账号绑定' });
      }
    }
    entry.used = true;
    user.email = newEmail;
    saveUsers(users);
    auditLog('email', { id: user.id, username: user.username, nickname: user.nickname, email: newEmail, ip: clientIp(req) });
    pushProfileToSites(user, ['email']);
    console.log('[Pass] 改绑邮箱:', user.username, '->', newEmail);
    sendJSON(res, 200, { success: true, message: '邮箱已更新', email: newEmail });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 管理员权限检查 ===
function handleAdminCheck(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, isAdmin: false, error: '无管理员权限' });
  }
  sendJSON(res, 200, { success: true, isAdmin: true, user: { username: admin.user.username, nickname: admin.user.nickname } });
}

// === API: 读取主站可编辑内容 ===
function handleSiteContentGet(req, res) {
  try {
    if (!fs.existsSync(SITE_CONTENT_FILE)) {
      return sendJSON(res, 200, { success: true, content: {} });
    }
    const raw = fs.readFileSync(SITE_CONTENT_FILE, 'utf-8');
    sendJSON(res, 200, { success: true, content: JSON.parse(raw) });
  } catch (e) {
    console.error('[Site] 读取内容失败:', e.message);
    sendJSON(res, 500, { success: false, error: '读取内容失败' });
  }
}

// === API: 保存主站可编辑内容 ===
async function handleSiteContentSave(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req);
    const content = body && body.content;
    if (!content || typeof content !== 'object') {
      return sendJSON(res, 400, { success: false, error: '内容格式无效' });
    }
    const raw = JSON.stringify(content, null, 2);
    if (raw.length > 4 * 1024 * 1024) {
      return sendJSON(res, 400, { success: false, error: '内容过大' });
    }
    fs.mkdirSync(path.dirname(SITE_CONTENT_FILE), { recursive: true });
    fs.writeFileSync(SITE_CONTENT_FILE, raw, 'utf-8');
    console.log('[Site] 内容已更新 by', admin.user.username);
    sendJSON(res, 200, { success: true, message: '内容已保存' });
  } catch (e) {
    console.error('[Site] 保存内容失败:', e.message);
    sendJSON(res, 500, { success: false, error: '保存失败: ' + e.message });
  }
}

// === API: 后台图片上传（内容编辑用）===
async function handleSiteUpload(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req);
    const image = body && body.image;
    if (!image || !/^data:image\//.test(image)) {
      return sendJSON(res, 400, { success: false, error: '请提供有效的图片数据' });
    }
    const m = image.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) {
      return sendJSON(res, 400, { success: false, error: '图片格式无效' });
    }
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    const allowed = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
    if (!allowed.includes(ext)) {
      return sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 图片' });
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      return sendJSON(res, 400, { success: false, error: '图片不能超过 5MB' });
    }
    fs.mkdirSync(SITE_UPLOAD_DIR, { recursive: true });
    const filename = 'site_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(SITE_UPLOAD_DIR, filename), buffer);
    sendJSON(res, 200, { success: true, url: '/xiaoheiwo/uploads/site/' + filename });
  } catch (e) {
    console.error('[Site] 图片上传失败:', e.message);
    sendJSON(res, 500, { success: false, error: '上传失败: ' + e.message });
  }
}

// ===== 恶搞页面（funnyboon）：上传 HTML + 按级别实时覆盖 + 破绽点击返回 =====
function readPrankConfig() {
  try {
    if (fs.existsSync(PRANK_CONFIG_FILE)) {
      const c = JSON.parse(fs.readFileSync(PRANK_CONFIG_FILE, 'utf-8'));
      if (c && typeof c === 'object') return c;
    }
  } catch (e) { console.error('[Prank] 读取配置失败:', e.message); }
  return { enabled: false, level: 1, htmlFile: '', originalName: '', size: 0, updatedAt: 0, updatedBy: '' };
}
function savePrankConfig(cfg) {
  fs.mkdirSync(path.dirname(PRANK_CONFIG_FILE), { recursive: true });
  fs.writeFileSync(PRANK_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
}
function normalizePrankPath(p) {
  let s = String(p || '').split('?')[0].split('#')[0].trim();
  if (!s) return '/';
  if (!s.startsWith('/')) s = '/' + s;
  s = s.replace(/\\/g, '/').replace(/\/{2,}/g, '/');
  try { s = decodeURIComponent(s); } catch (e) { /* 保留原样 */ }
  return s;
}
// 页面层级：1=主站（首页/主站页面/通行证页） 2=除聊天室论坛外的分站 3=聊天室/论坛 0=不参与（后台页面等）
function prankLevelForPath(p) {
  const s = normalizePrankPath(p);
  // 后台页面始终不恶搞，避免管理员把自己锁在外面
  if (/\/admin\.html$/i.test(s)) return 0;
  if (s === '/' || s === '/index.html') return 1;
  if (s.startsWith('/xiaoheiwo/chat/')) return 3;
  if (s.startsWith('/xiaoheiwo/pages/') || s === '/xiaoheiwo/account.html' || s === '/xiaoheiwo/yaoling/index.html') return 1;
  return 2;
}
function prankHtmlPath(cfg) {
  if (!cfg || !cfg.htmlFile) return '';
  return path.join(PRANK_HTML_DIR, path.basename(String(cfg.htmlFile)));
}
function handlePrankStatus(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  const cfg = readPrankConfig();
  const htmlPath = prankHtmlPath(cfg);
  const hasHtml = !!(htmlPath && fs.existsSync(htmlPath));
  sendJSON(res, 200, {
    success: true,
    config: {
      enabled: !!cfg.enabled && hasHtml,
      level: Number(cfg.level) || 1,
      originalName: cfg.originalName || '',
      size: Number(cfg.size) || 0,
      updatedAt: cfg.updatedAt || 0,
      updatedBy: cfg.updatedBy || '',
      hasHtml
    },
    htmlUrl: hasHtml ? '/api/yaoLing/prank/html?v=' + encodeURIComponent(String(cfg.updatedAt || 0)) : ''
  });
}
async function handlePrankUpload(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    const body = await readBody(req, 8 * 1024 * 1024);
    const html = body && body.html;
    if (typeof html !== 'string' || !html.trim()) {
      return sendJSON(res, 400, { success: false, error: '请上传 HTML 文件' });
    }
    const buf = Buffer.from(html, 'utf-8');
    if (buf.length > 2 * 1024 * 1024) {
      return sendJSON(res, 400, { success: false, error: 'HTML 文件不能超过 2MB' });
    }
    fs.mkdirSync(PRANK_HTML_DIR, { recursive: true });
    // 每次上传写入新文件并清理旧文件
    const filename = 'prank-' + Date.now() + '.html';
    for (const f of fs.readdirSync(PRANK_HTML_DIR)) {
      if (/^prank-.*\.html$/i.test(f)) { try { fs.unlinkSync(path.join(PRANK_HTML_DIR, f)); } catch (e) {} }
    }
    fs.writeFileSync(path.join(PRANK_HTML_DIR, filename), buf);
    const cfg = readPrankConfig();
    cfg.htmlFile = filename;
    cfg.originalName = String((body && body.filename) || 'prank.html').slice(0, 120);
    cfg.size = buf.length;
    cfg.updatedAt = Date.now();
    cfg.updatedBy = admin.user.username;
    savePrankConfig(cfg);
    console.log('[Prank] 恶搞 HTML 已上传 by', admin.user.username, '(' + buf.length + ' bytes)');
    sendJSON(res, 200, { success: true, message: '已上传', updatedAt: cfg.updatedAt, size: cfg.size });
  } catch (e) {
    console.error('[Prank] 上传失败:', e.message);
    sendJSON(res, 500, { success: false, error: '上传失败: ' + e.message });
  }
}
async function handlePrankApply(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    const body = await readBody(req);
    const level = parseInt(body && body.level, 10);
    if (![1, 2, 3].includes(level)) return sendJSON(res, 400, { success: false, error: '级别无效' });
    const cfg = readPrankConfig();
    const htmlPath = prankHtmlPath(cfg);
    if (!htmlPath || !fs.existsSync(htmlPath)) return sendJSON(res, 400, { success: false, error: '请先上传恶搞 HTML' });
    cfg.enabled = true;
    cfg.level = level;
    cfg.appliedAt = Date.now();
    cfg.appliedBy = admin.user.username;
    savePrankConfig(cfg);
    console.log('[Prank] 已应用恶搞页面 级别', level, 'by', admin.user.username);
    sendJSON(res, 200, { success: true, message: '已应用，立即生效' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: '应用失败: ' + e.message });
  }
}
function handlePrankDisable(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  const cfg = readPrankConfig();
  cfg.enabled = false;
  cfg.updatedAt = Date.now();
  savePrankConfig(cfg);
  console.log('[Prank] 已停止恶搞 by', admin.user.username);
  sendJSON(res, 200, { success: true, message: '已停止恶搞' });
}
function handlePrankCheck(req, res, url) {
  res.setHeader('Cache-Control', 'no-store');
  const cfg = readPrankConfig();
  if (!cfg.enabled || !cfg.htmlFile) return sendJSON(res, 200, { success: true, active: false });
  const need = prankLevelForPath(url.searchParams.get('path') || '/');
  const level = Number(cfg.level) || 1;
  if (!need || level < need) return sendJSON(res, 200, { success: true, active: false });
  const htmlPath = prankHtmlPath(cfg);
  if (!fs.existsSync(htmlPath)) return sendJSON(res, 200, { success: true, active: false });
  sendJSON(res, 200, {
    success: true,
    active: true,
    version: cfg.updatedAt || 0,
    htmlUrl: '/api/yaoLing/prank/html?v=' + encodeURIComponent(String(cfg.updatedAt || 0))
  });
}
function handlePrankHtml(req, res) {
  const cfg = readPrankConfig();
  const htmlPath = cfg.enabled ? prankHtmlPath(cfg) : '';
  if (!htmlPath || !fs.existsSync(htmlPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  try {
    const buf = fs.readFileSync(htmlPath);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(buf);
  } catch (e) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
}

// === API: 主站公告（列表 / 长轮询 / 发布 / 删除 / 图片上传）===
function readAnnounceData() {
  const data = readJSON(ANNOUNCE_FILE, { items: [], version: 0 });
  if (!data || !Array.isArray(data.items)) return { items: [], version: 0 };
  if (!data.version) data.version = 0;
  return data;
}

function saveAnnounceData(data) {
  data.version = Date.now();
  writeJSON(ANNOUNCE_FILE, data);
  return data;
}

function announceSnapshot() {
  const data = readAnnounceData();
  const items = data.items.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 50);
  return { announcements: items, version: data.version };
}

// 有新公告时立刻唤醒所有挂起的长轮询连接
function flushAnnounceWaiters() {
  const snap = announceSnapshot();
  for (const w of Array.from(ANNOUNCE_WAITERS)) {
    ANNOUNCE_WAITERS.delete(w);
    clearTimeout(w.timer);
    try { sendJSON(w.res, 200, { success: true, announcements: snap.announcements, version: snap.version }); } catch (e) {}
  }
}

function handleAnnouncementList(req, res) {
  const snap = announceSnapshot();
  sendJSON(res, 200, { success: true, announcements: snap.announcements, version: snap.version });
}

// 长轮询：版本号没变就挂起最多 25 秒，有更新立即返回
function handleAnnouncementPoll(req, res, url) {
  const since = Number(url.searchParams.get('version') || 0);
  const snap = announceSnapshot();
  if (snap.version !== since) {
    return sendJSON(res, 200, { success: true, announcements: snap.announcements, version: snap.version });
  }
  const waiter = { res: res, timer: null };
  waiter.timer = setTimeout(() => {
    ANNOUNCE_WAITERS.delete(waiter);
    const cur = announceSnapshot();
    try { sendJSON(res, 200, { success: true, announcements: cur.announcements, version: cur.version }); } catch (e) {}
  }, ANNOUNCE_POLL_TIMEOUT);
  ANNOUNCE_WAITERS.add(waiter);
  req.on('close', () => {
    clearTimeout(waiter.timer);
    ANNOUNCE_WAITERS.delete(waiter);
  });
}

async function handleAdminAnnouncementCreate(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    const body = await readBody(req, 30 * 1024 * 1024);
    const title = String((body && body.title) || '').trim().slice(0, 80);
    const content = String((body && body.content) || '').trim().slice(0, 4000);
    let images = Array.isArray(body && body.images) ? body.images : [];
    images = images
      .filter(u => typeof u === 'string' && /^\/xiaoheiwo\/uploads\/announcements\/[\w.\-]+$/.test(u))
      .slice(0, 9);
    if (!title && !content && !images.length) {
      return sendJSON(res, 400, { success: false, error: '公告内容不能为空' });
    }
    const data = readAnnounceData();
    const item = {
      id: 'a' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      title: title,
      content: content,
      images: images,
      createdAt: Date.now(),
      author: admin.user.nickname || admin.user.username || ''
    };
    data.items.push(item);
    if (data.items.length > 200) data.items = data.items.slice(-200);
    saveAnnounceData(data);
    flushAnnounceWaiters();
    console.log('[Announce] 已发布公告 by', admin.user.username, 'id=' + item.id);
    sendJSON(res, 200, { success: true, announcement: item });
  } catch (e) {
    console.error('[Announce] 发布失败:', e.message);
    sendJSON(res, 500, { success: false, error: '发布失败: ' + e.message });
  }
}

async function handleAdminAnnouncementDelete(req, res, id) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  const data = readAnnounceData();
  const idx = data.items.findIndex(x => x.id === id);
  if (idx < 0) return sendJSON(res, 404, { success: false, error: '公告不存在' });
  const removed = data.items.splice(idx, 1)[0];
  // 同时删除该公告独占的图片文件
  for (const url of (removed.images || [])) {
    const used = data.items.some(it => (it.images || []).includes(url));
    if (used) continue;
    const file = path.join(ANNOUNCE_UPLOAD_DIR, path.basename(url));
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (e) {}
  }
  saveAnnounceData(data);
  flushAnnounceWaiters();
  console.log('[Announce] 已删除公告', id, 'by', admin.user.username);
  sendJSON(res, 200, { success: true });
}

async function handleAdminAnnouncementUpload(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    const body = await readBody(req, 30 * 1024 * 1024);
    const image = body && body.image;
    if (!image || !/^data:image\//.test(image)) {
      return sendJSON(res, 400, { success: false, error: '请提供有效的图片数据' });
    }
    const m = image.match(/^data:image\/(\w+);base64,(.+)$/);
    if (!m) return sendJSON(res, 400, { success: false, error: '图片格式无效' });
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    if (!['png', 'jpg', 'gif', 'webp'].includes(ext)) {
      return sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 图片' });
    }
    const buffer = Buffer.from(m[2], 'base64');
    if (buffer.length > 5 * 1024 * 1024) {
      return sendJSON(res, 400, { success: false, error: '单张图片不能超过 5MB' });
    }
    fs.mkdirSync(ANNOUNCE_UPLOAD_DIR, { recursive: true });
    const filename = 'ann_' + Date.now() + '_' + crypto.randomBytes(4).toString('hex') + '.' + ext;
    fs.writeFileSync(path.join(ANNOUNCE_UPLOAD_DIR, filename), buffer);
    sendJSON(res, 200, { success: true, url: '/xiaoheiwo/uploads/announcements/' + filename });
  } catch (e) {
    console.error('[Announce] 图片上传失败:', e.message);
    sendJSON(res, 500, { success: false, error: '上传失败: ' + e.message });
  }
}

// === API: QQ 群名片（公开读取 / 管理员保存）===
function normalizeQQGroupList(list) {
  const out = [];
  const seen = new Set();
  for (const raw of (Array.isArray(list) ? list.slice(0, 50) : [])) {
    if (!raw || typeof raw !== 'object') continue;
    const number = String(raw.number || '').replace(/\D/g, '').slice(0, 12);
    if (!/^\d{5,12}$/.test(number) || seen.has(number)) continue;
    const rawTags = Array.isArray(raw.tags) ? raw.tags : String(raw.tags || '').split(/[,，\s]+/);
    const shareUrl = String(raw.shareUrl || '').trim().slice(0, 300);
    out.push({
      number: number,
      name: (String(raw.name || '').trim().slice(0, 40) || ('QQ群 ' + number)),
      avatar: /^\/xiaoheiwo\/uploads\/[\w\/.\-]+\.(png|jpg|jpeg|gif|webp)$/i.test(String(raw.avatar || '')) ? String(raw.avatar) : '',
      tags: rawTags.map(t => String(t || '').trim()).filter(Boolean).map(t => t.slice(0, 8)).slice(0, 4),
      desc: String(raw.desc || '').trim().slice(0, 80),
      shareUrl: /^https?:\/\/[^\s]+$/i.test(shareUrl) ? shareUrl : '',
      verified: raw.verified !== false,
      enabled: raw.enabled !== false,
      createdAt: Number(raw.createdAt) || Date.now()
    });
    seen.add(number);
  }
  return out;
}

function readQQGroups() {
  const data = readJSON(QQ_GROUPS_FILE, { groups: [] });
  return { groups: normalizeQQGroupList((data && data.groups) || []) };
}

function handleQQGroupsGet(req, res) {
  const data = readQQGroups();
  // 管理员拿全量（含已停用），前台只下发生效中的
  const isAdmin = !!verifyAdmin(req);
  sendJSON(res, 200, {
    success: true,
    groups: isAdmin ? data.groups : data.groups.filter(g => g.enabled !== false)
  }, { 'Cache-Control': 'no-store' });
}

async function handleAdminQQGroupsSave(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  try {
    const body = await readBody(req, 1024 * 1024);
    const groups = normalizeQQGroupList(body && body.groups);
    writeJSON(QQ_GROUPS_FILE, { groups: groups });
    console.log('[QQGroup] 已保存', groups.length, '个群名片 by', admin.user.username);
    sendJSON(res, 200, { success: true, groups: groups });
  } catch (e) {
    console.error('[QQGroup] 保存失败:', e.message);
    sendJSON(res, 500, { success: false, error: '保存失败: ' + e.message });
  }
}

// 未登记群的简易卡片资料：QQ 默认群头像 + 分享页里的群名/简介
const QQ_INFO_CACHE = new Map();
const QQ_INFO_TTL = 12 * 60 * 60 * 1000;

function qqGroupAvatar(number) {
  return 'https://p.qlogo.cn/gh/' + number + '/' + number + '/100';
}

// 抓 qm.qq.com 群分享页（只允许这个域名，避免被当成任意 URL 代理）
function fetchPageText(targetUrl, timeout) {
  return new Promise((resolve, reject) => {
    const mod = targetUrl.startsWith('https:') ? https : http;
    const req = mod.get(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9'
      }
    }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
        r.resume();
        const next = new URL(r.headers.location, targetUrl).toString();
        if (!/^https?:\/\/qm\.qq\.com\//i.test(next)) return resolve('');
        return resolve(fetchPageText(next, timeout).catch(() => ''));
      }
      let data = '';
      r.setEncoding('utf8');
      r.on('data', chunk => {
        data += chunk;
        if (data.length > 300000) { req.destroy(); resolve(data); }
      });
      r.on('end', () => resolve(data));
    });
    req.setTimeout(timeout, () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

function metaContent(html, prop) {
  const a = new RegExp('<meta[^>]+(?:property|name)=["\']' + prop + '["\'][^>]*content=["\']([^"\']*)', 'i');
  const b = new RegExp('<meta[^>]+content=["\']([^"\']*)["\'][^>]*(?:property|name)=["\']' + prop + '["\']', 'i');
  const m = html.match(a) || html.match(b);
  return m ? m[1].trim() : '';
}

async function handleQQGroupInfo(req, res, url) {
  let number = String(url.searchParams.get('number') || '').replace(/\D/g, '').slice(0, 12);
  const shareUrl = String(url.searchParams.get('url') || '').trim().slice(0, 300);
  const safeShare = /^https?:\/\/qm\.qq\.com\//i.test(shareUrl) ? shareUrl : '';
  if (!/^\d{5,12}$/.test(number) && !safeShare) {
    return sendJSON(res, 400, { success: false, error: '缺少有效的群号或群链接' });
  }
  const cacheKey = number ? ('n:' + number) : ('u:' + safeShare);
  const cached = QQ_INFO_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.t < QQ_INFO_TTL) {
    return sendJSON(res, 200, { success: true, info: cached.info }, { 'Cache-Control': 'no-store' });
  }

  const info = { number: number, name: '', desc: '', avatar: number ? qqGroupAvatar(number) : '' };
  if (safeShare) {
    try {
      const html = await fetchPageText(safeShare, 6000);
      if (html) {
        if (!info.number) {
          const uin = html.match(/rawuin\s*=\s*["']?(\d{5,12})/i) || html.match(/[?&]uin=(\d{5,12})/i);
          if (uin) info.number = uin[1];
        }
        const nameVar = html.match(/(?:group_?name|gc_?name|groupName)\s*[:=]\s*["']([^"']{1,40})["']/i);
        const name = nameVar ? nameVar[1] : metaContent(html, 'og:title');
        const desc = metaContent(html, 'og:description') || metaContent(html, 'description');
        const img = metaContent(html, 'og:image');
        if (name) info.name = name;
        if (desc) info.desc = desc;
        if (img && /^https?:\/\//i.test(img)) info.avatar = img;
      }
    } catch (e) {
      console.warn('[QQGroup] 群资料抓取失败:', e.message);
    }
  }
  if (!info.name && info.number) info.name = 'QQ群 ' + info.number;
  if (!info.desc) info.desc = '点击加入该 QQ 群';
  if (!info.avatar && info.number) info.avatar = qqGroupAvatar(info.number);

  QQ_INFO_CACHE.set(cacheKey, { t: Date.now(), info: info });
  sendJSON(res, 200, { success: true, info: info }, { 'Cache-Control': 'no-store' });
}

// === API: 聊天室链接小卡片（抓网页标题 / 简介 / 图标）===
const LINK_PREVIEW_CACHE = new Map();
const LINK_PREVIEW_TTL = 6 * 60 * 60 * 1000;
const LINK_PREVIEW_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

// 内网地址一律拒绝，避免接口被拿来探测服务器内网
function isPrivateAddress(ip) {
  if (!ip) return true;
  if (/^(0|10|127)\./.test(ip)) return true;
  if (/^169\.254\./.test(ip)) return true;
  if (/^192\.168\./.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (ip === '::1' || /^(fc|fd|fe80)/i.test(ip)) return true;
  if (/^::ffff:(0|10|127|192\.168|169\.254)\./i.test(ip)) return true;
  return false;
}

function checkPublicHost(hostname) {
  return new Promise((resolve, reject) => {
    const host = String(hostname || '').toLowerCase();
    if (!host || host === 'localhost' || /\.local$/.test(host) || /\.internal$/.test(host)) {
      return reject(new Error('主机不允许访问'));
    }
    dns.lookup(host, { all: true }, (err, addrs) => {
      if (err || !addrs || !addrs.length) return reject(new Error('域名解析失败'));
      if (addrs.some(a => isPrivateAddress(a.address))) return reject(new Error('主机不允许访问'));
      resolve();
    });
  });
}

function decodeHtmlBuffer(buf, contentType) {
  let charset = (String(contentType || '').match(/charset=([\w-]+)/i) || [])[1];
  if (!charset) {
    const head = buf.slice(0, 4096).toString('latin1');
    const m = head.match(/charset=["']?([\w-]+)/i);
    if (m) charset = m[1];
  }
  charset = String(charset || 'utf-8').toLowerCase();
  if (/gb2312|gbk|gb18030/.test(charset)) charset = 'gb18030';
  try {
    return new TextDecoder(charset).decode(buf);
  } catch (e) {
    return buf.toString('utf8');
  }
}

function fetchExternalHtml(targetUrl, timeout, depth) {
  depth = depth || 0;
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = new URL(targetUrl); } catch (e) { return reject(new Error('链接格式不正确')); }
    if (!/^https?:$/.test(parsed.protocol)) return reject(new Error('仅支持 http/https 链接'));
    checkPublicHost(parsed.hostname).then(() => {
      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.get(parsed, {
        headers: { 'User-Agent': LINK_PREVIEW_UA, 'Accept': 'text/html,application/xhtml+xml' }
      }, r => {
        if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && depth < 3) {
          r.resume();
          const next = new URL(r.headers.location, targetUrl).toString();
          return resolve(fetchExternalHtml(next, timeout, depth + 1));
        }
        if (r.statusCode >= 400) { r.resume(); return resolve({ buf: Buffer.alloc(0), contentType: '' }); }
        const contentType = String(r.headers['content-type'] || '');
        if (contentType && !/text\/html|application\/xhtml/i.test(contentType)) {
          r.resume();
          return resolve({ buf: Buffer.alloc(0), contentType });
        }
        const chunks = [];
        let size = 0;
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          resolve({ buf: Buffer.concat(chunks), contentType });
        };
        r.on('data', chunk => {
          chunks.push(chunk);
          size += chunk.length;
          if (size > 500000) { req.destroy(); finish(); }
        });
        r.on('end', finish);
        r.on('error', () => finish());
      });
      req.setTimeout(timeout, () => { req.destroy(); reject(new Error('抓取超时')); });
      req.on('error', reject);
    }).catch(reject);
  });
}

function cleanText(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function absoluteUrl(base, href) {
  try {
    const u = new URL(String(href || '').trim(), base);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.toString().slice(0, 500);
  } catch (e) {
    return '';
  }
}

function extractFavicon(html, baseUrl) {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  let fallback = '';
  for (const tag of tags) {
    if (!/rel=["'][^"']*icon/i.test(tag)) continue;
    const href = (tag.match(/href=["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    const abs = absoluteUrl(baseUrl, href);
    if (!abs || /^data:/i.test(abs) || /\.svg(\?|#|$)/i.test(abs)) continue;
    if (/apple-touch-icon/i.test(tag)) {
      if (!fallback) fallback = abs;
      continue;
    }
    return abs;
  }
  return fallback;
}

async function handleLinkPreview(req, res, url) {
  const raw = String(url.searchParams.get('url') || '').trim().slice(0, 1000);
  let target;
  try {
    target = new URL(raw);
  } catch (e) {
    return sendJSON(res, 400, { success: false, error: '链接格式不正确' });
  }
  if (!/^https?:$/.test(target.protocol)) {
    return sendJSON(res, 400, { success: false, error: '仅支持 http/https 链接' });
  }
  target.hash = '';
  const key = target.toString();
  const cached = LINK_PREVIEW_CACHE.get(key);
  if (cached && Date.now() - cached.t < LINK_PREVIEW_TTL) {
    return sendJSON(res, 200, { success: true, info: cached.info }, { 'Cache-Control': 'no-store' });
  }

  const domain = target.hostname.replace(/^www\./i, '');
  const info = {
    url: key,
    domain: domain,
    siteName: domain,
    title: domain,
    desc: '',
    image: '',
    favicon: target.origin + '/favicon.ico'
  };
  try {
    const { buf, contentType } = await fetchExternalHtml(key, 8000, 0);
    const html = buf && buf.length ? decodeHtmlBuffer(buf, contentType) : '';
    if (html) {
      const title = metaContent(html, 'og:title') || (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
      const desc = metaContent(html, 'og:description') || metaContent(html, 'description') || metaContent(html, 'twitter:description');
      const img = metaContent(html, 'og:image') || metaContent(html, 'twitter:image');
      const site = metaContent(html, 'og:site_name');
      const icon = extractFavicon(html, key);
      const cleanTitle = cleanText(title).slice(0, 120);
      if (cleanTitle) info.title = cleanTitle;
      info.desc = cleanText(desc).slice(0, 200);
      const cleanSite = cleanText(site).slice(0, 60);
      if (cleanSite) info.siteName = cleanSite;
      if (img) {
        const absImg = absoluteUrl(key, img);
        if (absImg) info.image = absImg;
      }
      if (icon) info.favicon = icon;
    }
  } catch (e) {
    console.warn('[LinkPreview] 抓取失败', key, e.message);
  }

  LINK_PREVIEW_CACHE.set(key, { t: Date.now(), info: info });
  if (LINK_PREVIEW_CACHE.size > 500) {
    const oldest = LINK_PREVIEW_CACHE.keys().next().value;
    if (oldest) LINK_PREVIEW_CACHE.delete(oldest);
  }
  sendJSON(res, 200, { success: true, info: info }, { 'Cache-Control': 'no-store' });
}

// === 音乐播放器：工具函数 ===
function musicToday() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function readMusicPlaylist() {
  try {
    if (!fs.existsSync(MUSIC_PLAYLIST_FILE)) return null;
    return JSON.parse(fs.readFileSync(MUSIC_PLAYLIST_FILE, 'utf-8'));
  } catch (e) {
    console.error('[Music] 读取歌单失败:', e.message);
    return null;
  }
}

function readMusicStats() {
  try {
    if (!fs.existsSync(MUSIC_STATS_FILE)) return { total: 0, days: {} };
    const data = JSON.parse(fs.readFileSync(MUSIC_STATS_FILE, 'utf-8'));
    if (!data || typeof data !== 'object') return { total: 0, days: {} };
    if (!data.days || typeof data.days !== 'object') data.days = {};
    if (typeof data.total !== 'number') data.total = 0;
    return data;
  } catch (e) {
    console.error('[Music] 读取统计失败:', e.message);
    return { total: 0, days: {} };
  }
}

function writeMusicStats(stats) {
  try {
    fs.mkdirSync(PASS_DATA_DIR, { recursive: true });
    fs.writeFileSync(MUSIC_STATS_FILE, JSON.stringify(stats, null, 2), 'utf-8');
    return true;
  } catch (e) {
    console.error('[Music] 写入统计失败:', e.message);
    return false;
  }
}

function musicUrlAllowed(v) {
  return /^(music\/|\/xiaoheiwo\/|https?:\/\/)/.test(String(v || '').trim());
}

function cleanMusicSong(s) {
  if (!s || typeof s !== 'object') return null;
  const title = String(s.title || '').trim().slice(0, 120);
  const src = String(s.src || '').trim();
  if (!title || !src || !musicUrlAllowed(src)) return null;
  const song = { title, artist: String(s.artist || '').trim().slice(0, 120), src };
  if (s.lrc && musicUrlAllowed(s.lrc)) song.lrc = String(s.lrc).trim();
  if (s.cover && musicUrlAllowed(s.cover)) song.cover = String(s.cover).trim();
  return song;
}

function safeMusicBaseName(name, fallback) {
  const base = String(name || '')
    .replace(/^.*[\\/]/, '')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 80);
  return base || fallback || 'file';
}

// === API: 音乐播放器访问打点（公开）===
function handleMusicVisit(req, res) {
  const stats = readMusicStats();
  const day = musicToday();
  stats.total += 1;
  stats.days[day] = (stats.days[day] || 0) + 1;
  // 仅保留最近 180 天
  const keys = Object.keys(stats.days).sort();
  while (keys.length > 180) delete stats.days[keys.shift()];
  stats.updatedAt = Date.now();
  writeMusicStats(stats);
  sendJSON(res, 200, { success: true });
}

// === API: 管理员读取访问统计 ===
function handleMusicStatsGet(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  const stats = readMusicStats();
  const today = musicToday();
  const days = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const p = n => String(n).padStart(2, '0');
    const key = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    days.push({ date: key, count: stats.days[key] || 0 });
  }
  const weekTotal = days.slice(-7).reduce((n, d) => n + d.count, 0);
  sendJSON(res, 200, {
    success: true,
    total: stats.total,
    today: stats.days[today] || 0,
    weekTotal,
    days
  });
}

// === API: 管理员保存歌单 ===
async function handleMusicPlaylistSave(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req);
    const pl = body && body.playlist;
    if (!pl || typeof pl !== 'object' || !Array.isArray(pl.songs)) {
      return sendJSON(res, 400, { success: false, error: '歌单格式无效' });
    }
    if (pl.songs.length > 500) {
      return sendJSON(res, 400, { success: false, error: '歌曲数量过多' });
    }
    const songs = pl.songs.map(cleanMusicSong).filter(Boolean);
    if (!songs.length) {
      return sendJSON(res, 400, { success: false, error: '歌单至少需要一首有效歌曲' });
    }
    const playlist = {
      name: String(pl.name || '罗小黑音乐').trim().slice(0, 60) || '罗小黑音乐',
      cover: musicUrlAllowed(pl.cover) ? String(pl.cover).trim() : 'music/bg.jpg',
      songs,
      updatedAt: Date.now(),
      updatedBy: admin.user.username
    };
    fs.mkdirSync(MUSIC_DIR, { recursive: true });
    fs.writeFileSync(MUSIC_PLAYLIST_FILE, JSON.stringify(playlist, null, 2), 'utf-8');
    console.log('[Music] 歌单已更新 by', admin.user.username, songs.length + ' 首');
    sendJSON(res, 200, { success: true, playlist });
  } catch (e) {
    console.error('[Music] 保存歌单失败:', e.message);
    sendJSON(res, 500, { success: false, error: '保存失败: ' + e.message });
  }
}

// === API: 管理员上传音乐文件（音频/封面/歌词）===
async function handleMusicUpload(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req, 72 * 1024 * 1024);
    const kind = body && body.kind;
    const filename = body && body.filename;

    if (kind === 'lrc') {
      const text = String((body && body.text) || '');
      if (!text.trim()) {
        return sendJSON(res, 400, { success: false, error: '歌词内容为空' });
      }
      if (Buffer.byteLength(text, 'utf-8') > 1024 * 1024) {
        return sendJSON(res, 400, { success: false, error: '歌词文件不能超过 1MB' });
      }
      fs.mkdirSync(MUSIC_UPLOAD_DIR, { recursive: true });
      const base = safeMusicBaseName(filename, 'lyrics');
      const name = Date.now().toString(36) + '-' + base + '.lrc';
      fs.writeFileSync(path.join(MUSIC_UPLOAD_DIR, name), text, 'utf-8');
      return sendJSON(res, 200, {
        success: true,
        url: '/xiaoheiwo/music-player/music/uploads/' + encodeURIComponent(name)
      });
    }

    const data = body && body.data;
    if (!data || typeof data !== 'string') {
      return sendJSON(res, 400, { success: false, error: '请提供文件数据' });
    }
    const m = data.match(/^data:([\w.+\/-]+);base64,(.+)$/);
    if (!m) {
      return sendJSON(res, 400, { success: false, error: '文件数据格式无效' });
    }
    const mime = m[1].toLowerCase();
    const buffer = Buffer.from(m[2], 'base64');
    const extFromName = (String(filename || '').match(/\.([a-z0-9]+)$/i) || [])[1];
    const ext = (extFromName || '').toLowerCase();
    const mkdirTarget = kind === 'cover' ? MUSIC_COVER_DIR : MUSIC_UPLOAD_DIR;

    if (kind === 'cover') {
      const allowed = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
      if (!mime.startsWith('image/') || !allowed.includes(ext)) {
        return sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 封面' });
      }
      if (buffer.length > 5 * 1024 * 1024) {
        return sendJSON(res, 400, { success: false, error: '封面不能超过 5MB' });
      }
      fs.mkdirSync(mkdirTarget, { recursive: true });
      const base = safeMusicBaseName(filename, 'cover');
      const name = Date.now().toString(36) + '-' + base + '.' + ext;
      fs.writeFileSync(path.join(mkdirTarget, name), buffer);
      return sendJSON(res, 200, {
        success: true,
        url: '/xiaoheiwo/music-player/music/uploads/covers/' + encodeURIComponent(name)
      });
    }

    // 默认按音频处理
    const allowedAudio = ['mp3', 'm4a', 'wav', 'ogg', 'flac', 'aac'];
    if (!allowedAudio.includes(ext) || !(mime.startsWith('audio/') || mime === 'application/octet-stream')) {
      return sendJSON(res, 400, { success: false, error: '仅支持 MP3/M4A/WAV/OGG/FLAC/AAC 音频' });
    }
    if (buffer.length > 50 * 1024 * 1024) {
      return sendJSON(res, 400, { success: false, error: '音频不能超过 50MB' });
    }
    fs.mkdirSync(mkdirTarget, { recursive: true });
    const base = safeMusicBaseName(filename, 'audio');
    const name = Date.now().toString(36) + '-' + base + '.' + ext;
    const filePath = path.join(mkdirTarget, name);
    fs.writeFileSync(filePath, buffer);
    try { fs.chmodSync(filePath, 0o644); } catch (e) { /* 忽略 */ }
    console.log('[Music] 上传音频:', name, (buffer.length / 1024 / 1024).toFixed(1) + 'MB', 'by', admin.user.username);
    sendJSON(res, 200, {
      success: true,
      url: '/xiaoheiwo/music-player/music/uploads/' + encodeURIComponent(name)
    });
  } catch (e) {
    console.error('[Music] 上传失败:', e.message);
    sendJSON(res, 500, { success: false, error: '上传失败: ' + e.message });
  }
}

// === API: 管理员获取全部站点（含未审核）===
function handleAdminSiteList(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  const sites = getSites();
  sendJSON(res, 200, { success: true, sites });
}

// === API: 管理员修改站点 ===
async function handleAdminSiteUpdate(req, res, siteId) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req);
    const sites = getSites();
    const idx = sites.findIndex(s => s.id === siteId);
    if (idx === -1) {
      return sendJSON(res, 404, { success: false, error: '站点不存在' });
    }
    if (body.name !== undefined) sites[idx].name = body.name;
    if (body.url !== undefined) {
      if (!/^https?:\/\/.+/.test(body.url)) {
        return sendJSON(res, 400, { success: false, error: '请输入有效的网址' });
      }
      sites[idx].url = body.url;
    }
    if (body.description !== undefined) sites[idx].description = body.description;
    if (body.avatar !== undefined) sites[idx].avatar = body.avatar;
    if (body.ssoCompatible !== undefined) sites[idx].ssoCompatible = !!body.ssoCompatible;
    if (body.approved !== undefined) sites[idx].approved = !!body.approved;

    // === 反向 SSO（站点自有账号登录本站）配置 ===
    if (body.identityPrefix !== undefined) {
      const prefix = String(body.identityPrefix || '').trim().toLowerCase();
      if (prefix && !/^[a-z0-9_]{2,12}$/.test(prefix)) {
        return sendJSON(res, 400, { success: false, error: '账号前缀只能用 2-12 位小写字母、数字或下划线' });
      }
      if (prefix && sites.some((s, i) => i !== idx && s.identityLogin && String(s.identityPrefix || '').toLowerCase() === prefix)) {
        return sendJSON(res, 409, { success: false, error: '该账号前缀已被其他已开通站点占用' });
      }
      sites[idx].identityPrefix = prefix;
    }
    if (body.identityVerifyUrl !== undefined) {
      const v = String(body.identityVerifyUrl || '').trim();
      if (v && !/^https?:\/\/.+/i.test(v)) {
        return sendJSON(res, 400, { success: false, error: '请输入有效的校验接口地址（以 http:// 或 https:// 开头）' });
      }
      sites[idx].identityVerifyUrl = v;
    }
    if (body.identitySecret !== undefined) {
      sites[idx].identitySecret = String(body.identitySecret || '').trim();
    }
    if (body.identityLogin !== undefined) {
      const on = !!body.identityLogin;
      if (on) {
        if (!sites[idx].identityVerifyUrl) {
          return sendJSON(res, 400, { success: false, error: '开通前请填写站点校验接口地址' });
        }
        if (!sites[idx].identitySecret) {
          sites[idx].identitySecret = crypto.randomBytes(24).toString('hex');
        }
        if (!sites[idx].identityPrefix) {
          return sendJSON(res, 400, { success: false, error: '开通前请设置账号前缀' });
        }
      }
      sites[idx].identityLogin = on;
    }
    sites[idx].updatedAt = Date.now();
    sites[idx].updatedBy = admin.user.username;
    saveSites(sites);
    console.log('[Pass] 管理员修改站点:', siteId, sites[idx].name);
    sendJSON(res, 200, { success: true, site: sites[idx] });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 管理员删除站点 ===
function handleAdminSiteDelete(req, res, siteId) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  const sites = getSites();
  const idx = sites.findIndex(s => s.id === siteId);
  if (idx === -1) {
    return sendJSON(res, 404, { success: false, error: '站点不存在' });
  }
  const removed = sites.splice(idx, 1)[0];
  saveSites(sites);
  console.log('[Pass] 管理员删除站点:', siteId, removed.name);
  sendJSON(res, 200, { success: true, message: '已删除', site: removed });
}

// 用户令牌失效
function clearUserTokens(username) {
  const tokens = getTokens();
  let removed = 0;
  for (const t in tokens) {
    if (tokens[t].username === username) {
      delete tokens[t];
      removed++;
    }
  }
  if (removed) saveTokens(tokens);
  return removed;
}

// === API: 管理员获取全部用户 ===
function handleAdminUserList(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  const users = getUsers();
  const list = Object.keys(users).map(username => {
    const u = users[username];
    return {
      id: u.id,
      username: u.username,
      nickname: u.nickname,
      email: u.email || '',
      avatar: getAvatarUrl(u) || '',
      createdAt: u.createdAt,
      loginCount: u.loginCount || 0,
      lastLoginAt: u.lastLoginAt || 0,
      banned: !!u.banned,
      isAdmin: isAdmin(u)
    };
  }).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  sendJSON(res, 200, { success: true, users: list });
}

// === API: 管理员添加账号（无需邮箱和验证码）===
async function handleAdminUserAdd(req, res) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const body = await readBody(req);
    const { username, nickname, password } = body;
    if (!username || username.length < 2) {
      return sendJSON(res, 400, { success: false, error: '账号至少2个字符' });
    }
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]+$/.test(username)) {
      return sendJSON(res, 400, { success: false, error: '账号只支持中英文数字下划线' });
    }
    if (!nickname || nickname.length < 1) {
      return sendJSON(res, 400, { success: false, error: '请输入昵称' });
    }
    if (!password || password.length < 6) {
      return sendJSON(res, 400, { success: false, error: '密码至少6位' });
    }
    const users = getUsers();
    if (users[username]) {
      return sendJSON(res, 409, { success: false, error: '该账号已存在' });
    }
    const id = nextUserId(users);
    users[username] = {
      id, username, nickname,
      password: CHAT_HASH_PREFIX + chatPasswordHash(password),
      passwordHashed: true,
      passwordHash: hashPassword(password),
      email: '',
      createdAt: Date.now(),
      joinedAt: Date.now(),
      loginCount: 0,
      sites: []
    };
    saveUsers(users);
    console.log('[Pass] 管理员添加账号:', id, username);
    sendJSON(res, 201, { success: true, id, username, nickname });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 管理员更新用户（封禁/解封/设管理员/改密）===
async function handleAdminUserUpdate(req, res, pathname) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  try {
    const parts = pathname.split('/').filter(Boolean);
    const username = decodeURIComponent(parts[parts.length - 2]);
    const action = parts[parts.length - 1];
    const users = getUsers();
    const user = users[username];
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '账号不存在' });
    }
    switch (action) {
      case 'ban': {
        if (username === admin.user.username) {
          return sendJSON(res, 400, { success: false, error: '不能封禁自己的账号' });
        }
        user.banned = true;
        saveUsers(users);
        clearUserTokens(username);
        console.log('[Pass] 管理员封禁账号:', username);
        return sendJSON(res, 200, { success: true, message: '已封禁该账号', banned: true });
      }
      case 'unban': {
        user.banned = false;
        saveUsers(users);
        console.log('[Pass] 管理员解封账号:', username);
        return sendJSON(res, 200, { success: true, message: '已解封该账号', banned: false });
      }
      case 'admin': {
        if (username === admin.user.username) {
          return sendJSON(res, 400, { success: false, error: '不能修改自己的管理员状态' });
        }
        user.isAdmin = !isAdmin(user);
        saveUsers(users);
        console.log('[Pass] 管理员切换管理员状态:', username, '→', user.isAdmin);
        return sendJSON(res, 200, { success: true, message: user.isAdmin ? '已设为管理员' : '已取消管理员', isAdmin: !!user.isAdmin });
      }
      case 'password': {
        const body = await readBody(req);
        const { newPassword } = body;
        if (!newPassword || newPassword.length < 6) {
          return sendJSON(res, 400, { success: false, error: '密码至少6位' });
        }
        setUserPassword(user, newPassword);
        saveUsers(users);
        const removed = clearUserTokens(username);
        console.log('[Pass] 管理员重置密码:', username, '失效令牌数:', removed);
        return sendJSON(res, 200, { success: true, message: '密码已重置' });
      }
      default:
        return sendJSON(res, 400, { success: false, error: '未知操作' });
    }
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: 管理员删除账号 ===
function handleAdminUserDelete(req, res, usernameRaw) {
  const admin = verifyAdmin(req);
  if (!admin) {
    return sendJSON(res, 403, { success: false, error: '无管理员权限' });
  }
  let username;
  try {
    username = decodeURIComponent(usernameRaw);
  } catch (e) {
    username = usernameRaw;
  }
  if (username === admin.user.username) {
    return sendJSON(res, 400, { success: false, error: '不能删除自己的账号' });
  }
  const users = getUsers();
  const user = users[username];
  if (!user) {
    return sendJSON(res, 404, { success: false, error: '账号不存在' });
  }
  backupUser(user, 'deleted');
  delete users[username];
  saveUsers(users);
  clearUserTokens(username);
  auditLog('delete', { id: user.id, username: username, nickname: user.nickname, email: user.email || '', by: admin.user.username, ip: clientIp(req) });
  console.log('[Pass] 管理员删除账号:', username);
  sendJSON(res, 200, { success: true, message: '账号已删除' });
}

// === API: 开发者应用（OAuth2 客户端）管理 ===
function handleMyOAuthClients(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  const map = getOAuthClientsMap();
  const clients = Object.keys(map)
    .filter(id => map[id] && map[id].owner === auth.user.username)
    .map(id => ({
      clientId: id,
      name: map[id].name || id,
      secret: map[id].secret,
      redirectUris: Array.isArray(map[id].redirectUris) ? map[id].redirectUris : [],
      createdAt: map[id].createdAt || null,
      lastUsedAt: map[id].lastUsedAt || null
    }))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const redirectBase = 'https://xiaoheiwo.cn/api/yaoLing/oauth2/authorize';
  sendJSON(res, 200, { success: true, clients, limit: OAUTH_CLIENT_LIMIT, authorizeUrl: redirectBase });
}

async function handleCreateOAuthClient(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  try {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    if (!name) return sendJSON(res, 400, { success: false, error: '请填写应用名称' });
    if (name.length > 30) return sendJSON(res, 400, { success: false, error: '应用名称不能超过 30 个字符' });
    const normalized = normalizeRedirectUris(body.redirectUris);
    if (normalized.error) return sendJSON(res, 400, { success: false, error: normalized.error });

    const map = getOAuthClientsMap();
    const mine = Object.keys(map).filter(id => map[id] && map[id].owner === auth.user.username);
    if (mine.length >= OAUTH_CLIENT_LIMIT) {
      return sendJSON(res, 400, { success: false, error: '最多创建 ' + OAUTH_CLIENT_LIMIT + ' 个应用' });
    }
    const clientId = 'oc_' + crypto.randomBytes(8).toString('hex');
    const secret = 'sec_' + crypto.randomBytes(24).toString('hex');
    map[clientId] = {
      clientId,
      name,
      secret,
      redirectUris: normalized.uris,
      owner: auth.user.username,
      createdAt: Date.now(),
      lastUsedAt: 0
    };
    saveOAuthClientsMap(map);
    auditLog('oauth_client_create', { id: auth.user.id, username: auth.user.username, clientId, name, ip: clientIp(req) });
    sendJSON(res, 201, { success: true, client: { clientId, name, secret, redirectUris: normalized.uris, createdAt: map[clientId].createdAt } });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleUpdateOAuthClient(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  try {
    const body = await readBody(req);
    const clientId = String(body.clientId || '').trim();
    const map = getOAuthClientsMap();
    const app = map[clientId];
    if (!app || app.owner !== auth.user.username) {
      return sendJSON(res, 404, { success: false, error: '应用不存在' });
    }
    const name = String(body.name || app.name).trim();
    if (!name) return sendJSON(res, 400, { success: false, error: '请填写应用名称' });
    if (name.length > 30) return sendJSON(res, 400, { success: false, error: '应用名称不能超过 30 个字符' });
    const normalized = normalizeRedirectUris(body.redirectUris === undefined ? app.redirectUris : body.redirectUris);
    if (normalized.error) return sendJSON(res, 400, { success: false, error: normalized.error });
    app.name = name;
    app.redirectUris = normalized.uris;
    map[clientId] = app;
    saveOAuthClientsMap(map);
    sendJSON(res, 200, { success: true, client: { clientId, name: app.name, secret: app.secret, redirectUris: app.redirectUris } });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleRotateOAuthClient(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  try {
    const body = await readBody(req);
    const clientId = String(body.clientId || '').trim();
    const map = getOAuthClientsMap();
    const app = map[clientId];
    if (!app || app.owner !== auth.user.username) {
      return sendJSON(res, 404, { success: false, error: '应用不存在' });
    }
    app.secret = 'sec_' + crypto.randomBytes(24).toString('hex');
    map[clientId] = app;
    saveOAuthClientsMap(map);
    auditLog('oauth_client_rotate', { id: auth.user.id, username: auth.user.username, clientId, ip: clientIp(req) });
    sendJSON(res, 200, { success: true, secret: app.secret });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleDeleteOAuthClient(req, res) {
  const auth = verifyAuth(req);
  if (!auth) return sendJSON(res, 401, { success: false, error: '请先登录' });
  try {
    const body = await readBody(req);
    const clientId = String(body.clientId || '').trim();
    const map = getOAuthClientsMap();
    const app = map[clientId];
    if (!app || app.owner !== auth.user.username) {
      return sendJSON(res, 404, { success: false, error: '应用不存在' });
    }
    delete map[clientId];
    saveOAuthClientsMap(map);
    auditLog('oauth_client_delete', { id: auth.user.id, username: auth.user.username, clientId, ip: clientIp(req) });
    sendJSON(res, 200, { success: true });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: OAuth 授权 ===
async function handleOAuthAuthorize(req, res) {
  const auth = verifyAuth(req);
  if (!auth) {
    return sendJSON(res, 401, { success: false, error: '请先登录通行证' });
  }
  try {
    const body = await readBody(req);
    const { clientId, redirectUri } = body;
    const app = OAUTH_CLIENTS[clientId] || findOAuth2Client(clientId);
    if (!clientId || !app) {
      return sendJSON(res, 400, { success: false, error: '无效的客户端ID' });
    }
    const code = crypto.randomBytes(16).toString('hex');
    oauthCodes.set(code, {
      username: auth.user.username,
      clientId,
      redirectUri: redirectUri || '',
      expiresAt: Date.now() + 10 * 60 * 1000
    });
    console.log('[OAuth] 授权码签发:', auth.user.username, '→', clientId);
    sendJSON(res, 200, { success: true, code, redirectUri });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: OAuth 换取 Token ===
async function handleOAuthToken(req, res) {
  try {
    const body = await readBody(req);
    const { code, clientId, clientSecret } = body;
    if (!code || !clientId || !clientSecret) {
      return sendJSON(res, 400, { success: false, error: '缺少必要参数' });
    }
    const app = OAUTH_CLIENTS[clientId] || findOAuth2Client(clientId);
    if (!app || app.secret !== clientSecret) {
      return sendJSON(res, 401, { success: false, error: '客户端凭证无效' });
    }
    const entry = oauthCodes.get(code);
    if (!entry || entry.expiresAt < Date.now() || entry.clientId !== clientId) {
      return sendJSON(res, 401, { success: false, error: '授权码无效或已过期' });
    }
    oauthCodes.delete(code);
    const accessToken = crypto.randomBytes(32).toString('hex');
    oauthAccessTokens.set(accessToken, {
      username: entry.username,
      clientId,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
    console.log('[OAuth] Access Token 签发:', entry.username, '→', clientId);
    sendJSON(res, 200, {
      success: true,
      accessToken,
      tokenType: 'Bearer',
      expiresIn: 86400
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === API: OAuth 获取用户信息 ===
async function handleOAuthUserinfo(req, res) {
  try {
    const body = await readBody(req);
    const { accessToken } = body;
    if (!accessToken) {
      return sendJSON(res, 400, { success: false, error: '缺少 accessToken' });
    }
    const entry = oauthAccessTokens.get(accessToken);
    if (!entry || entry.expiresAt < Date.now()) {
      return sendJSON(res, 401, { success: false, error: 'Access Token 无效或已过期' });
    }
    const users = getUsers();
    const user = users[entry.username];
    if (!user) {
      return sendJSON(res, 401, { success: false, error: '用户不存在' });
    }
    sendJSON(res, 200, {
      success: true,
      user: {
        id: user.id,
        username: user.username,
        nickname: user.nickname,
        email: user.email,
        avatar: getAvatarUrl(user),
        createdAt: user.createdAt
      }
    });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// === OAuth2 标准协议处理器 ===
function handleOAuth2Authorize(req, res, url) {
  const params = url.searchParams;
  const clientId = params.get('client_id');
  const redirectUri = params.get('redirect_uri');
  const state = params.get('state') || '';
  const client = findOAuth2Client(clientId);
  const deny = (msg) => {
    console.log('[OAuth2] 拒绝:', clientId, msg);
    if (redirectUri) {
      redirect302(res, redirectUri + (redirectUri.includes('?') ? '&' : '?') + 'error=' + encodeURIComponent(msg) + '&state=' + encodeURIComponent(state));
    } else {
      sendJSON(res, 400, { success: false, error: msg });
    }
  };
  if (!client) return deny('应用不存在或已被删除');
  if (!client.redirectUris.includes(redirectUri)) return deny('redirect_uri 不在白名单');
  if (params.get('response_type') !== 'code') return deny('仅支持授权码模式');
  const auth = verifyAuth(req);
  if (!auth) {
    const returnTo = '/api/yaoLing/oauth2/authorize?' + url.search.slice(1);
    return redirect302(res, '/api/yaoLing/oauth2/login?return_to=' + encodeURIComponent(returnTo));
  }
  const code = crypto.randomBytes(24).toString('hex');
  oauth2Codes.set(code, {
    username: auth.user.username,
    clientId,
    redirectUri,
    expiresAt: Date.now() + 10 * 60 * 1000
  });
  // 记录应用最近使用时间（仅用户自建应用有记录）
  try {
    const map = getOAuthClientsMap();
    if (map[clientId]) { map[clientId].lastUsedAt = Date.now(); saveOAuthClientsMap(map); }
  } catch (e) { }
  console.log('[OAuth2] 授权码签发:', auth.user.username, '→', clientId);
  redirect302(res, redirectUri + (redirectUri.includes('?') ? '&' : '?') + 'code=' + code + '&state=' + encodeURIComponent(state));
}

function handleOAuth2LoginPage(req, res, url) {
  const returnTo = url.searchParams.get('return_to') || '/api/yaoLing/oauth2/authorize';
  const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>妖灵通行证登录</title>' +
    '<style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f5f2ec;font-family:system-ui,sans-serif}.card{background:#fff;padding:40px;border-radius:12px;box-shadow:0 4px 20px rgba(0,0,0,.08);width:320px}h1{font-size:20px;margin:0 0 24px;color:#333;text-align:center}input{width:100%;box-sizing:border-box;margin-bottom:12px;padding:10px 12px;border:1px solid #ddd;border-radius:6px;font-size:14px}button{width:100%;padding:10px;background:#2d6a4f;color:#fff;border:none;border-radius:6px;font-size:15px;cursor:pointer}.tip{font-size:12px;color:#888;margin-top:14px;text-align:center}.err{color:#c0392b;font-size:13px;text-align:center;margin-bottom:8px}</style>' +
    '</head><body><div class="card"><h1>妖灵通行证</h1>' +
    '<form method="post" action="/api/yaoLing/oauth2/login">' +
    '<input type="hidden" name="return_to" value="' + escapeHtml(returnTo) + '">' +
    '<input name="username" placeholder="账号" autocomplete="username" required>' +
    '<input name="password" type="password" placeholder="密码" autocomplete="current-password" required>' +
    '<button type="submit">登录并授权</button></form>' +
    '<p class="tip">没有账号？请先在小黑窝聊天室注册通行证</p></div></body></html>';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

async function handleOAuth2LoginSubmit(req, res) {
  try {
    const body = await readForm(req);
    const { username, password, return_to } = body;
    if (!username || !password) return sendJSON(res, 400, { success: false, error: '请输入账号和密码' });
    const users = getUsers();
    const found = findUserByUsername(users, username);
    const user = found ? found.user : null;
    if (!user) return sendJSON(res, 400, { success: false, error: '账号不存在' });
    const canonicalUsername = found.key;
    if (!verifyUserPassword(user, password)) return sendJSON(res, 400, { success: false, error: '密码错误' });
    if (isBanned(user)) return sendJSON(res, 403, { success: false, error: '该账号已被封禁，请联系管理员' });
    const token = generateToken();
    const tokens = getTokens();
    tokens[token] = {
      username: canonicalUsername,
      createdAt: Date.now(),
      expiresAt: Date.now() + PASS_TOKEN_TTL,
      type: 'pass'
    };
    for (const t in tokens) {
      if (tokens[t].expiresAt < Date.now()) delete tokens[t];
    }
    saveTokens(tokens);
    user.loginCount = (user.loginCount || 0) + 1;
    user.lastLoginAt = Date.now();
    saveUsers(users);
    setCookie(res, 'yaoling_token', token, { maxAge: Math.floor(PASS_TOKEN_TTL / 1000), sameSite: 'lax' });
    console.log('[OAuth2] 通行证登录:', canonicalUsername);
    redirect302(res, return_to || '/api/yaoLing/oauth2/authorize');
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleOAuth2Token(req, res) {
  try {
    const body = await readForm(req);
    const { grant_type, code, redirect_uri, client_id, client_secret } = body;
    const client = findOAuth2Client(client_id);
    if (!client || client.secret !== client_secret) return sendJSON(res, 401, { error: 'invalid_client' });
    if (grant_type !== 'authorization_code') return sendJSON(res, 400, { error: 'unsupported_grant_type' });
    const entry = oauth2Codes.get(code);
    if (!entry || entry.expiresAt < Date.now() || entry.clientId !== client_id || entry.redirectUri !== redirect_uri) {
      return sendJSON(res, 400, { error: 'invalid_grant' });
    }
    oauth2Codes.delete(code);
    const accessToken = crypto.randomBytes(32).toString('hex');
    oauth2AccessTokens.set(accessToken, {
      username: entry.username,
      clientId: client_id,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
    console.log('[OAuth2] Access Token 签发:', entry.username, '→', client_id);
    sendJSON(res, 200, {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: 86400,
      scope: 'openid profile email'
    });
  } catch (e) {
    sendJSON(res, 500, { error: 'server_error' });
  }
}

function handleOAuth2Userinfo(req, res) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  const accessToken = m ? m[1] : null;
  if (!accessToken) return sendJSON(res, 401, { error: 'invalid_token' });
  const entry = oauth2AccessTokens.get(accessToken);
  if (!entry || entry.expiresAt < Date.now()) return sendJSON(res, 401, { error: 'invalid_token' });
  const users = getUsers();
  const user = users[entry.username];
  if (!user) return sendJSON(res, 401, { error: 'invalid_token' });
  sendJSON(res, 200, {
    id: oauth2NumericId(user.username),
    login: user.username,
    name: user.nickname || user.username,
    email: user.email || user.username + '@yaoling.local',
    avatar_url: getAvatarUrl(user)
  });
}

// === API: SSO 使用说明 ===
function handleDocs(req, res) {
  sendJSON(res, 200, {
    success: true,
    docs: {
      title: '小黑窝通行证 · 接入文档',
      version: '2.0',
      baseUrl: 'https://xiaoheiwo.cn/api/yaoLing',
      quickStart: [
        '在下方「开发者应用」创建应用，拿到 client_id 与 client_secret，并登记回调地址',
        '站点登录页放一个「用小黑窝通行证登录」按钮，跳到 /api/yaoLing/oauth2/authorize（带 client_id、redirect_uri、response_type=code、state）',
        '用户登录并确认后，浏览器带 code 回到你的回调地址',
        '后端用 code 换 access_token，再调 /api/yaoLing/oauth2/userinfo 拿资料，建立本站会话',
        '不想让用户点按钮就走免登录跳转 /api/yaoLing/sso/launch，已登录时直接带票跳回'
      ],
      sections: [
        {
          title: 'OAuth2 授权登录',
          items: [
            { method: 'GET', path: '/oauth2/authorize', desc: '浏览器跳转，开始授权。参数 client_id、redirect_uri、response_type=code、state' },
            { method: 'POST', path: '/oauth2/token', desc: '用授权码换令牌。表单参数 grant_type=authorization_code、code、redirect_uri、client_id、client_secret' },
            { method: 'GET', path: '/oauth2/userinfo', desc: '取用户资料。请求头 Authorization: Bearer <access_token>，返回 id、login、name、email、avatar_url' }
          ]
        },
        {
          title: '免登录跳转（可选）',
          items: [
            { method: 'GET', path: '/sso/launch?site=&redirect=', desc: '站点直达：已登录 302 带 sso_ticket 回跳，未登录先登录再自动继续' },
            { method: 'POST', path: '/verify', desc: '用 sso_ticket 换 siteToken（一次性，2 分钟有效）' },
            { method: 'POST', path: '/verify/siteToken', desc: '站点后端校验 siteToken 并取用户资料（一次性，30 分钟有效）' },
            { method: 'GET', path: '/sso/me?siteToken=', desc: '用 siteToken 拉最新资料（不消费令牌，30 分钟内可重复调用）' }
          ]
        },
        {
          title: '账号与资料',
          items: [
            { method: 'GET', path: '/user', desc: '取当前登录用户（含头像、邮箱掩码、授权站点）' },
            { method: 'POST', path: '/login', desc: '账号密码登录，参数 username、password' },
            { method: 'POST', path: '/logout', desc: '退出登录，同时作废该账号所有站点令牌' },
            { method: 'GET', path: '/sso/status', desc: '查询登录态，返回 loggedIn 与 user，支持带 Cookie 跨域' }
          ]
        },
        {
          title: '开发者应用管理（需登录）',
          items: [
            { method: 'GET', path: '/oauth/clients', desc: '列出我创建的 OAuth2 应用' },
            { method: 'POST', path: '/oauth/clients', desc: '创建应用，参数 name、redirectUris（最多 5 条）' },
            { method: 'POST', path: '/oauth/clients/update', desc: '修改名称与回调地址' },
            { method: 'POST', path: '/oauth/clients/rotate', desc: '重置 client_secret' },
            { method: 'POST', path: '/oauth/clients/delete', desc: '删除应用，立即失效' }
          ]
        },
        {
          title: '错误码',
          items: [
            { method: 'ERR', path: 'invalid_client', desc: 'client_id 或 client_secret 不正确，或应用已被删除' },
            { method: 'ERR', path: 'redirect_uri', desc: '回调地址不在应用登记的白名单里' },
            { method: 'ERR', path: 'invalid_grant', desc: '授权码无效、已过期或已被使用' },
            { method: 'ERR', path: 'invalid_token', desc: 'access_token 无效或已过期（有效期 24 小时）' }
          ]
        }
      ],
      snippets: {
        authorize: 'GET https://xiaoheiwo.cn/api/yaoLing/oauth2/authorize?client_id=oc_xxxxxxxx&redirect_uri=https%3A%2F%2Fyour.site%2Fcallback&response_type=code&state=abc123',
        token: 'POST https://xiaoheiwo.cn/api/yaoLing/oauth2/token\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=authorization_code&code=CODE&redirect_uri=https://your.site/callback&client_id=oc_xxxxxxxx&client_secret=sec_xxxxxxxx',
        userinfo: 'GET https://xiaoheiwo.cn/api/yaoLing/oauth2/userinfo\nAuthorization: Bearer ACCESS_TOKEN\n\n// return\n{\n  "id": 123456789,\n  "login": "example",\n  "name": "example",\n  "email": "user@example.com",\n  "avatar_url": "https://xiaoheiwo.cn/api/yaoLing/avatar/YaoLing-00001"\n}',
        sdk: '<script src="https://xiaoheiwo.cn/xiaoheiwo/js/sso-client.js"><\/script>\n<script>\nYaolingSSO.init({\n  site: "oc_xxxxxxxx",\n  onLogin: function (user) { /* 建本站会话 */ },\n  onLogout: function () { /* 单点退出 */ },\n  onProfile: function (user) { /* 昵称头像更新 */ }\n});\nYaolingSSO.login();\n<\/script>'
      },
      steps: [
        '第三方站点引导用户跳转到妖灵社区登录页',
        '用户在妖灵社区注册/登录通行证',
        '妖灵社区前端调用 verify 接口生成 siteToken',
        '前端将 siteToken 通过 URL 参数 yaoling_sso 传递给第三方站点',
        '第三方站点后端调用 verify/siteToken 接口验证 siteToken 获取用户信息',
        'siteToken 一次性有效（30分钟过期），验证后立即失效'
      ],
      apis: {
        'POST https://xiaoheiwo.cn/api/yaoLing/sendCode': '发送注册验证码（参数: email）',
        'POST https://xiaoheiwo.cn/api/yaoLing/register': '注册通行证（参数: username, nickname, password, email, code）',
        'POST https://xiaoheiwo.cn/api/yaoLing/login': '登录通行证（参数: username, password）',
        'POST https://xiaoheiwo.cn/api/yaoLing/logout': '退出登录',
        'GET  https://xiaoheiwo.cn/api/yaoLing/user': '获取当前登录用户信息（含头像）',
        'POST https://xiaoheiwo.cn/api/yaoLing/verify': 'SSO验证（参数: token, site）返回 siteToken 和用户信息',
        'POST https://xiaoheiwo.cn/api/yaoLing/verify/siteToken': '第三方站点验证 siteToken（参数: siteToken）返回用户信息',
        'GET  https://xiaoheiwo.cn/api/yaoLing/avatar/:userId': '获取用户头像图片',
        'POST https://xiaoheiwo.cn/api/yaoLing/avatar/upload': '上传头像（需登录，参数: image base64）',
        'POST https://xiaoheiwo.cn/api/yaoLing/oauth/authorize': 'OAuth授权（参数: clientId, redirectUri）',
        'POST https://xiaoheiwo.cn/api/yaoLing/oauth/token': 'OAuth换取Token（参数: code, clientId, clientSecret）',
        'POST https://xiaoheiwo.cn/api/yaoLing/oauth/userinfo': 'OAuth获取用户信息（参数: accessToken）',
        'POST https://xiaoheiwo.cn/api/yaoLing/sites/submit': '提交入驻申请（参数: url, name, description, avatar, ssoCompatible）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sites/list': '获取已入驻站点列表',
        'GET  https://xiaoheiwo.cn/api/yaoLing/identity-sites': '获取已开通反向登录的站点列表',
        'POST https://xiaoheiwo.cn/api/yaoLing/siteLogin': '外部站点账号登录本站（参数: siteId, username, password）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sso/status': '查询当前是否已登录通行证（返回 loggedIn、user，支持带 Cookie 跨域）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sso/launch?site=&redirect=': '跨站免登录：已登录直接带 sso_ticket 跳回站点，未登录先去登录再跳回',
        'POST https://xiaoheiwo.cn/api/yaoLing/verify': '用 sso_ticket 换 siteToken（参数: ticket, site）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sso/me?siteToken=': '站点拉取最新资料（昵称/头像/邮箱，不消费令牌）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sso/grants': '查看当前账号已授权的站点与最近使用时间（需登录）',
        'GET  https://xiaoheiwo.cn/api/yaoLing/sso/activity': '查看最近 SSO 登录记录（需登录）',
        'POST https://xiaoheiwo.cn/api/yaoLing/sso/revoke': '撤销授权（参数: site 或 all=true，需登录）'
      },
      ssoFlow: '用户跳转妖灵社区 → 登录通行证 → 妖灵前端调用 verify 生成 siteToken → 跳转第三方站点?yaoling_sso=xxx → 第三方后端调用 verify/siteToken 验证 → 获取用户信息完成登录',
      reverseSso: {
        title: '反向 SSO：站点自有账号登录小黑窝',
        flow: '用户在小黑窝登录弹窗选择站点并输入站点账号密码 → 小黑窝服务端按共享密钥签名调用站点校验接口 → 站点校验通过返回用户资料 → 小黑窝为该站点账号建立/复用独立通行证账号并登录',
        partnerApi: 'POST <站点校验接口> Content-Type: application/json',
        requestHeaders: {
          'X-Yaoling-Site': '站点 ID（后台登记后由小黑窝提供）',
          'X-Yaoling-Timestamp': '毫秒时间戳',
          'X-Yaoling-Nonce': '一次性随机串',
          'X-Yaoling-Signature': 'HMAC-SHA256(共享密钥, siteId + "\n" + 小写用户名 + "\n" + timestamp + "\n" + nonce) 的十六进制小写'
        },
        requestBody: { site: '站点 ID', username: '站点用户名', password: '用户密码', timestamp: '同请求头', nonce: '同请求头', signature: '同请求头' },
        responseBody: { success: true, user: { username: '必须是请求里的用户名', nickname: '昵称', avatar: 'https://...', uid: '站点内用户 ID' } },
        notes: [
          '站点必须先校验签名与时间戳（建议 ±5 分钟）并拒绝重放 nonce，再校验账号密码。',
          '校验失败返回 { success: false, error: "提示文案" }，小黑窝会把 error 原样提示给用户。',
          '导入账号使用「站点前缀_站点用户名」作为本站用户名，与本站同名账号彼此独立，不会互相登录。',
          '密码仅用于本次校验转发，小黑窝不落库；校验接口必须为 HTTPS。'
        ]
      },
      avatarSync: '通行证头像通过 /api/yaoLing/avatar/:userId 获取，SSO登录时 avatar 字段同步返回',
      autoLogin: '跨站免登录：站点跳转 /api/yaoLing/sso/launch?site=<站点ID>&redirect=<站点回跳地址>，已登录会 302 带 sso_ticket 回到站点，站点用它 POST /verify 换 siteToken 即完成登录；未登录会先跳通行证登录页并在登录后自动继续。也可直接引入 /xiaoheiwo/js/sso-client.js 调用 YaolingSSO.init({site, onLogin, onLogout})。',
      profileSync: '资料同步：后台给站点配置 profileWebhook 后，用户改昵称/头像/邮箱会 POST 事件 {event:"profile.update", changed, user}，请求头 X-Yaoling-Signature 为 HMAC-SHA256(共享密钥, 原始 body)；站点也可用 siteToken 调 sso/me 主动拉取。',
      singleLogout: '单点退出：本站退出会同时作废该账号的全部站点令牌，站点轮询 sso/status 得到 loggedIn=false 时应清理本地登录态。',
      siteTokenNote: 'siteToken 为一次性票据，有效期30分钟，验证后立即失效。第三方站点应在用户首次到达时立即验证并建立本站登录态。'
    }
  });
}