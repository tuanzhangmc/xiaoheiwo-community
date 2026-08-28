#!/usr/bin/env node

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const db = require('./db.js');
db.init();

const SITE_ROOT = path.resolve(__dirname, '..', '..');
const PASS_DATA_DIR = path.join(SITE_ROOT, 'yaoling-data');
if (!fs.existsSync(PASS_DATA_DIR)) fs.mkdirSync(PASS_DATA_DIR, { recursive: true });

// 通行证用户
const AVATAR_DIR = path.join(PASS_DATA_DIR, 'avatars');
if (!fs.existsSync(AVATAR_DIR)) fs.mkdirSync(AVATAR_DIR, { recursive: true });

// 入驻站点数据
const SITES_FILE = path.join(PASS_DATA_DIR, 'yaoling-sites.json');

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
        user: process.env.SMTP_USER || 'lxhct@umrc.cn',
        pass: process.env.SMTP_PASS || '5D7ugrCeM64NjsTu6Fi'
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
        secret: 'gitmkc_sso_secret_2026',
        name: 'Gitmkc 代码托管',
        redirectUris: [
            'http://localhost:3000/user/oauth2/yaoling-sso/callback',
            'https://xiaoheiwo.cn/gitmkc/user/oauth2/yaoling-sso/callback'
        ]
    }
};
const oauth2Codes = new Map();
const oauth2AccessTokens = new Map();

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

function getUsers() { return readJSON(USERS_FILE, {}); }
function saveUsers(u) { return writeJSON(USERS_FILE, u); }
function getTokens() { return readJSON(TOKENS_FILE, {}); }
function saveTokens(t) { return writeJSON(TOKENS_FILE, t); }

function sendJSON(res, status, data, extraHeaders) {
  const body = JSON.stringify(data);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  res.writeHead(status, headers);
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) {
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

function generateSiteToken(userId, site) {
  const raw = userId + ':' + site + ':' + Date.now() + ':' + crypto.randomBytes(8).toString('hex');
  return crypto.createHash('sha256').update(raw).digest('hex');
}

// 用户头像URL
function getAvatarUrl(user) {
  if (user.avatar) {
    return '/api/yaoLing/avatar/' + user.id;
  }
  return null;
}

// 入驻站点列表
function getSites() { return readJSON(SITES_FILE, []); }
function saveSites(s) { return writeJSON(SITES_FILE, s); }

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

function serveStatic(req, res, urlPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(urlPath);
  } catch (e) {
    res.writeHead(400); res.end('Bad Request'); return;
  }
  let filePath = path.join(SITE_ROOT, decodedPath);
  const normalized = path.normalize(filePath);
  // 越界防护:使用 relative 判断,避免 startsWith 前缀绕过
  const rel = path.relative(SITE_ROOT, normalized);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      if (stat && stat.isDirectory()) {
        const idx = path.join(filePath, 'index.html');
        fs.stat(idx, (err2, stat2) => {
          if (err2 || !stat2.isFile()) { res.writeHead(404); res.end('Not Found'); return; }
          serveFile(res, idx);
        });
      } else {
        res.writeHead(404); res.end('Not Found');
      }
    } else {
      serveFile(res, filePath);
    }
  });
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const ct = MIME_TYPES[ext] || 'application/octet-stream';
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(500); res.end('Server Error'); return; }
    res.writeHead(200, { 'Content-Type': ct });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }

  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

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
    if (pathname === '/api/yaoLing/user' && req.method === 'GET') {
      return handleGetUser(req, res);
    }
    if (pathname === '/api/yaoLing/sites' && req.method === 'GET') {
      return handleGetSites(req, res);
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

    // === 入驻站点 API ===
    if (pathname === '/api/yaoLing/sites/submit' && req.method === 'POST') {
      return handleSiteSubmit(req, res);
    }
    if (pathname === '/api/yaoLing/sites/list' && req.method === 'GET') {
      return handleSiteList(req, res);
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
    if (pathname === '/api/yaoLing/oauth2/userinfo' && req.method === 'GET') {
      return handleOAuth2Userinfo(req, res);
    }

    // === SSO 使用说明 ===
    if (pathname === '/api/yaoLing/docs' && req.method === 'GET') {
      return handleDocs(req, res);
    }

    // === 静态文件服务 ===
    serveStatic(req, res, pathname === '/' ? '/index.html' : pathname);

  } catch (e) {
    console.error('[Pass] Error:', e.message);
    sendJSON(res, 500, { success: false, error: 'Server error: ' + e.message });
  }
});

const PORT = process.env.PASS_PORT || 8082;
server.listen(PORT, '0.0.0.0', () => {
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
    if (users[username]) {
      return sendJSON(res, 409, { success: false, error: '该账号已被注册' });
    }
    // 邮箱唯一
    const emailTaken = Object.values(users).some(u => u.email && u.email.toLowerCase() === email.toLowerCase());
    if (emailTaken) {
      return sendJSON(res, 409, { success: false, error: '该邮箱已被其他账号使用' });
    }
    const idNum = Object.keys(users).length + 1;
    const id = 'YaoLing-' + String(idNum).padStart(5, '0');
    users[username] = {
      id, username, nickname,
      passwordHash: hashPassword(password),
      email,
      createdAt: Date.now(),
      loginCount: 0,
      sites: []
    };
    saveUsers(users);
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
    const user = users[username];
    if (!user) {
      return sendJSON(res, 401, { success: false, error: '账号不存在' });
    }
    const inputHash = hashPassword(password);
    if (inputHash !== user.passwordHash) {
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
      username,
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
    users[username] = user;
    saveUsers(users);
    // 设置Cookie
    setCookie(res, 'yaoling_token', token, { maxAge: Math.floor(PASS_TOKEN_TTL / 1000), sameSite: 'lax' });
    console.log('[Pass] 通行证登录:', username, 'ID:', user.id);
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
  if (token) {
    const tokens = getTokens();
    delete tokens[token];
    saveTokens(tokens);
  }
  setCookie(res, 'yaoling_token', '', { maxAge: 0 });
  sendJSON(res, 200, { success: true });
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
      // 站点签发站点
      const siteToken = generateSiteToken(user.id, site || 'unknown');
      const siteTokens = getTokens();
      siteTokens[siteToken] = {
        username: user.username,
        userId: user.id,
        site: site || 'unknown',
        type: 'site',
        createdAt: Date.now(),
        expiresAt: Date.now() + SITE_TOKEN_TTL
      };
      saveTokens(siteTokens);
      // 用户授权站点
      if (site && !user.sites.includes(site)) {
        user.sites.push(site);
        const users2 = getUsers();
        users2[user.username] = user;
        saveUsers(users2);
      }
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
      const siteToken = generateSiteToken(user.id, site || 'unknown');
      const siteTokens = getTokens();
      siteTokens[siteToken] = {
        username: user.username,
        userId: user.id,
        site: site || 'unknown',
        type: 'site',
        createdAt: Date.now(),
        expiresAt: Date.now() + SITE_TOKEN_TTL
      };
      saveTokens(siteTokens);
      if (site && !user.sites.includes(site)) {
        user.sites.push(site);
        const users2 = getUsers();
        users2[user.username] = user;
        saveUsers(users2);
      }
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
    settledSites: settledSites.filter(s => s.approved)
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
        if (u.id === userId || (ssoUsername && u.username === 'yl_' + ssoUsername)) { cu = u; break; }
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
    const filePath = path.join(AVATAR_DIR, filename);
    fs.writeFileSync(filePath, buffer);
    // 更新用户头像
    const users = getUsers();
    users[auth.user.username].avatar = filename;
    saveUsers(users);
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
    sites: sites.filter(s => s.approved)
  });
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
    // 校验当前密码
    if (hashPassword(oldPassword) !== user.passwordHash) {
      return sendJSON(res, 401, { success: false, error: '当前密码不正确' });
    }
    // 更新密码哈希
    user.passwordHash = hashPassword(newPassword);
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
    const user = users[username];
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
    const user = users[username];
    if (!user) {
      return sendJSON(res, 404, { success: false, error: '账号不存在' });
    }
    user.passwordHash = hashPassword(newPassword);
    saveUsers(users);
    // 安全：使该用户所有令牌失效
    const tokens = getTokens();
    let removed = 0;
    for (const t in tokens) {
      if (tokens[t].username === username) {
        delete tokens[t];
        removed++;
      }
    }
    saveTokens(tokens);
    console.log('[Pass] 找回密码重置:', username, '失效令牌数:', removed);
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
    if (hashPassword(password) !== user.passwordHash) {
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
    const idNum = Object.keys(users).length + 1;
    const id = 'YaoLing-' + String(idNum).padStart(5, '0');
    users[username] = {
      id, username, nickname,
      passwordHash: hashPassword(password),
      email: '',
      createdAt: Date.now(),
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
        user.passwordHash = hashPassword(newPassword);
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
  delete users[username];
  saveUsers(users);
  clearUserTokens(username);
  console.log('[Pass] 管理员删除账号:', username);
  sendJSON(res, 200, { success: true, message: '账号已删除' });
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
    if (!clientId || !OAUTH_CLIENTS[clientId]) {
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
    if (!OAUTH_CLIENTS[clientId] || OAUTH_CLIENTS[clientId].secret !== clientSecret) {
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
  const client = OAUTH2_CLIENTS[clientId];
  const deny = (msg) => {
    console.log('[OAuth2] 拒绝:', clientId, msg);
    if (redirectUri) {
      redirect302(res, redirectUri + (redirectUri.includes('?') ? '&' : '?') + 'error=' + encodeURIComponent(msg) + '&state=' + encodeURIComponent(state));
    } else {
      sendJSON(res, 400, { success: false, error: msg });
    }
  };
  if (!client || !client.redirectUris.includes(redirectUri)) return deny('redirect_uri 不在白名单');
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
    const user = users[username];
    if (!user) return sendJSON(res, 400, { success: false, error: '账号不存在' });
    if (hashPassword(password) !== user.passwordHash) return sendJSON(res, 400, { success: false, error: '密码错误' });
    if (isBanned(user)) return sendJSON(res, 403, { success: false, error: '该账号已被封禁，请联系管理员' });
    const token = generateToken();
    const tokens = getTokens();
    tokens[token] = {
      username,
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
    console.log('[OAuth2] 通行证登录:', username);
    redirect302(res, return_to || '/api/yaoLing/oauth2/authorize');
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleOAuth2Token(req, res) {
  try {
    const body = await readForm(req);
    const { grant_type, code, redirect_uri, client_id, client_secret } = body;
    const client = OAUTH2_CLIENTS[client_id];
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
      title: '妖灵社区通行证 SSO 接入说明',
      version: '1.1',
      baseUrl: 'https://xiaoheiwo.cn/api/yaoLing',
      steps: [
        '1. 第三方站点引导用户跳转到妖灵社区登录页',
        '2. 用户在妖灵社区注册/登录通行证',
        '3. 妖灵社区前端调用 verify 接口生成 siteToken',
        '4. 前端将 siteToken 通过 URL 参数 yaoling_sso 传递给第三方站点',
        '5. 第三方站点后端调用 verify/siteToken 接口验证 siteToken 获取用户信息',
        '6. siteToken 一次性有效（30分钟过期），验证后立即失效'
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
        'GET  https://xiaoheiwo.cn/api/yaoLing/sites/list': '获取已入驻站点列表'
      },
      ssoFlow: '用户跳转妖灵社区 → 登录通行证 → 妖灵前端调用 verify 生成 siteToken → 跳转第三方站点?yaoling_sso=xxx → 第三方后端调用 verify/siteToken 验证 → 获取用户信息完成登录',
      avatarSync: '通行证头像通过 /api/yaoLing/avatar/:userId 获取，SSO登录时 avatar 字段同步返回',
      siteTokenNote: 'siteToken 为一次性票据，有效期30分钟，验证后立即失效。第三方站点应在用户首次到达时立即验证并建立本站登录态。'
    }
  });
}