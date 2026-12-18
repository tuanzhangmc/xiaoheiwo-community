#!/usr/bin/env node
/* Gitmkc 代码托管后端（原生 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { URL } = require('url');
const { LICENSES } = require('./gitmkc-licenses');

const PORT = parseInt(process.env.GITMKC_GIT_PORT || '8091', 10);

const SITE_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(SITE_ROOT, 'gitmkc-data');
const REPO_ROOT = path.join(DATA_DIR, 'repos');
const META_DIR = path.join(DATA_DIR, 'meta');
const WORKS_FILE = path.join(DATA_DIR, 'works.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const TOKENS_FILE = path.join(DATA_DIR, 'git-tokens.json');

// 本站 git 地址（clone 命令展示用；线上 = https://xiaoheiwo.cn/gitmkc/git）
const GIT_BASE = process.env.GITMKC_GIT_BASE || 'http://127.0.0.1/gitmkc/git';

// git-http-backend 可执行文件（Windows = Git for Windows；Linux 用 git --exec-path 探测）
function detectGitBackend() {
  if (process.env.GIT_HTTP_BACKEND) return process.env.GIT_HTTP_BACKEND;
  if (process.platform !== 'win32') {
    try {
      const r = require('child_process').spawnSync('git', ['--exec-path'], { encoding: 'utf-8' });
      if (r.status === 0) {
        const p = path.join(r.stdout.trim(), 'git-http-backend');
        if (fs.existsSync(p)) return p;
      }
    } catch (e) {}
  }
  return 'C:\\Program Files\\Git\\mingw64\\libexec\\git-core\\git-http-backend.exe';
}
const GIT_BACKEND = detectGitBackend();

// 8090 内部调用建仓的密钥
const INTERNAL_SECRET = process.env.GITMKC_INTERNAL_SECRET || 'gitmkc_internal_2026';

// 管理员账号（SSO login，逗号分隔，可用环境变量覆盖）
const ADMINS = (process.env.GITMKC_ADMINS || 'tuanzhangmc').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
function isAdmin(user) { return !!(user && ADMINS.includes(String(user.login || '').toLowerCase())); }

const TOKEN_TTL = 365 * 24 * 60 * 60 * 1000; // 令牌 1 年有效
const MAX_PUSH = 300 * 1024 * 1024;          // push 体上限 300MB
const MAX_FILE_SHOW = 500 * 1024;             // 在线查看单文件上限 500KB
const MAX_BODY = 60 * 1024 * 1024;            // JSON 请求体上限 60MB

function ensureDirs() {
  [DATA_DIR, REPO_ROOT, META_DIR].forEach(d => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
}

function readJSON(file, def) {
  try {
    if (!fs.existsSync(file)) return def;
    let s = fs.readFileSync(file, 'utf-8');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    return JSON.parse(s);
  } catch (e) {
    return def;
  }
}

function writeJSON(file, data) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error('[git] 写入失败', file, e.message);
  }
}

function readWorks() { return readJSON(WORKS_FILE, {}); }
function readSessions() { return readJSON(SESSIONS_FILE, {}); }
function readTokens() { return readJSON(TOKENS_FILE, {}); }
function writeTokens(t) { writeJSON(TOKENS_FILE, t); }

// ============ 仓库元数据（meta / issues / prs / releases） ============
function metaFile(owner, repo) { return path.join(META_DIR, owner, repo + '.json'); }
function issuesFile(owner, repo) { return path.join(META_DIR, owner, repo + '.issues.json'); }
function prsFile(owner, repo) { return path.join(META_DIR, owner, repo + '.prs.json'); }
function releasesFile(owner, repo) { return path.join(META_DIR, owner, repo + '.releases.json'); }

function readMetaData(owner, repo) { return readJSON(metaFile(owner, repo), null); }
function writeMetaData(owner, repo, m) {
  const f = metaFile(owner, repo);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeJSON(f, m);
}
function removeMetaData(owner, repo) {
  [metaFile(owner, repo), issuesFile(owner, repo), prsFile(owner, repo), releasesFile(owner, repo)].forEach(f => {
    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
  });
  try { fs.rmdirSync(path.join(META_DIR, owner), { recursive: false }); } catch (e) {}
}

// 是否有写权限：本人 / 协作者 / 管理员
function canW(ownerArg, meta, user) {
  if (!user) return false;
  const login = String(user.login || '').toLowerCase();
  if (login === String(ownerArg || '').toLowerCase()) return true;
  if (((meta && meta.collaborators) || []).includes(login)) return true;
  return isAdmin(user);
}

// 追加仓库动态 + 异步通知所有 webhook（投递失败忽略）
function pushEvt(ownerArg, repo, meta, who, kind, text) {
  if (!meta.activity) meta.activity = [];
  meta.activity.unshift({ at: now(), who, kind, repo: ownerArg + '/' + repo, text });
  if (meta.activity.length > 200) meta.activity.length = 200;
  writeMetaData(ownerArg, repo, meta);
  const payload = { event: kind, owner: ownerArg, repo, who, at: text };
  (meta.webhooks || []).forEach(u => {
    if (typeof fetch !== 'function') return;
    fetch(u, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(2000)
    }).catch(() => {});
  });
}

// 按 ref 读仓库文件，返回 Buffer（失败抛错）
async function readFileByRef(ownerArg, repo, ref, p) {
  const dir = repoDir(ownerArg, repo);
  if (!dir || !fs.existsSync(dir)) throw new Error('仓库不存在');
  const r = await git(dir, ['show', ref + ':' + p]);
  if (r.code !== 0) throw new Error('文件不存在');
  return r.stdout;
}

// 摘要截断（事件 text 用）
function cut(s, n) {
  const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '...' : t;
}

function repoMetaData(owner, repo) {
  const m = readMetaData(owner, repo) || {};
  const def = {
    visibility: 'public', description: '', defaultBranch: '',
    stars: [], forks: [], forkOf: null, createdAt: now(),
    collaborators: [], watchers: [], webhooks: [], activity: []
  };
  return Object.assign({}, def, m);
}

function readIssues(owner, repo) { return readJSON(issuesFile(owner, repo), []); }
function writeIssues(owner, repo, list) {
  const f = issuesFile(owner, repo);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeJSON(f, list);
}
function readPRs(owner, repo) { return readJSON(prsFile(owner, repo), []); }
function writePRs(owner, repo, list) {
  const f = prsFile(owner, repo);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeJSON(f, list);
}
function readReleases(owner, repo) { return readJSON(releasesFile(owner, repo), []); }
function writeReleases(owner, repo, list) {
  const f = releasesFile(owner, repo);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  writeJSON(f, list);
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendHTML(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function genToken() {
  return crypto.randomBytes(24).toString('hex');
}

function now() { return Date.now(); }

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > (limit || MAX_BODY)) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// 仓库名 / 用户名安全化
function safeOwner(name) {
  const o = String(name || '').toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[-._]+|[-._]+$/g, '');
  return (o || 'user').slice(0, 39);
}

function safeRepo(name) {
  const r = String(name || '').toLowerCase().replace(/[^a-z0-9_-]/g, '-').replace(/^-+|-+$/g, '');
  return (r || 'repo').slice(0, 64);
}

// 仓库目录（校验路径，防穿越）；返回绝对路径或 null
function repoDir(owner, repo) {
  if (!/^[a-z0-9][a-z0-9._-]{0,38}$/i.test(owner)) return null;
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(repo)) return null;
  const root = path.resolve(REPO_ROOT);
  const p = path.resolve(root, owner, repo + '.git');
  if (!p.startsWith(root + path.sep)) return null;
  return p;
}

// 仓库存在检查
function repoExists(owner, repo) {
  const dir = repoDir(owner, repo);
  return !!(dir && fs.existsSync(dir));
}

function git(cwd, args) {
  return new Promise(resolve => {
    const child = spawn('git', args, { cwd: cwd || undefined });
    const out = [];
    let err = '';
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => resolve({ code: -1, stdout: Buffer.alloc(0), stderr: String(e) }));
    child.on('close', code => resolve({ code, stdout: Buffer.concat(out), stderr: err }));
  });
}

const LOG_FMT = '%H\x1f%an\x1f%ad\x1f%s';
const LOG_DATE = '--date=format:%Y-%m-%d %H:%M';

function parseLogLine(line) {
  const p = line.split('\x1f');
  if (p.length < 4) return null;
  return { sha: p[0], author: p[1], date: p[2], subject: p[3] };
}

// 仓库元信息（默认分支 / 最后提交 / 提交数）
async function repoMeta(dir) {
  try {
    const head = await git(dir, ['symbolic-ref', 'HEAD']);
    const branch = head.code === 0 ? head.stdout.toString().trim().replace('refs/heads/', '') : 'main';
    const last = await git(dir, ['log', '-1', '--format=' + LOG_FMT, LOG_DATE]);
    const count = await git(dir, ['rev-list', '--count', 'HEAD']);
    return {
      branch,
      lastCommit: parseLogLine(last.stdout.toString().split('\n')[0]) || null,
      commitCount: count.code === 0 ? parseInt(count.stdout.toString().trim(), 10) || 0 : 0
    };
  } catch (e) {
    return { branch: 'main', lastCommit: null, commitCount: 0 };
  }
}

// ============ 认证 ============
// Web 页面/API：读平台 SSO 会话（cookie 按域共享，8090 写入 sessions.json）
function getUser(cookie) {
  if (!cookie) return null;
  const m = cookie.match(/(?:^|;\s*)gitmkc_session=([^;]+)/);
  if (!m) return null;
  const sessions = readSessions();
  const s = sessions[m[1]];
  if (!s) return null;
  if (s.expiresAt < now()) return null;
  return s.user;
}

function userOwner(user) { return user ? safeOwner(user.login) : ''; }

// git 协议：Basic Auth 校验令牌
function checkToken(auth) {
  if (!auth || !auth.startsWith('Basic ')) return null;
  let dec;
  try { dec = Buffer.from(auth.slice(6), 'base64').toString('utf-8'); } catch (e) { return null; }
  const i = dec.indexOf(':');
  const pass = i === -1 ? dec : dec.slice(i + 1);
  const tokens = readTokens();
  const t = tokens[pass];
  if (!t) return null;
  if (t.expiresAt < now()) { delete tokens[pass]; writeTokens(tokens); return null; }
  return t; // { owner, name, ... }
}

function unauthGit(res, msg) {
  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'WWW-Authenticate': 'Basic realm="Gitmkc Git"'
  });
  res.end(JSON.stringify({ success: false, error: msg || '需要有效的 Git 令牌' }));
}

// ============ smart HTTP（git-http-backend 转发） ============
function sendCgi(res, buf) {
  let sep = buf.indexOf('\r\n\r\n');
  let sepLen = 4;
  if (sep === -1) { sep = buf.indexOf('\n\n'); sepLen = 2; }
  let status = 200;
  const headers = {};
  let body = buf;
  if (sep !== -1) {
    const head = buf.subarray(0, sep).toString('latin1');
    body = buf.subarray(sep + sepLen);
    for (const line of head.split(/\r?\n/)) {
      if (!line) continue;
      if (/^status:/i.test(line)) {
        const mm = line.match(/^status:\s*(\d+)/i);
        if (mm) status = parseInt(mm[1], 10);
      } else {
        const i = line.indexOf(':');
        if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
      }
    }
  }
  if (!headers['content-type']) headers['content-type'] = 'text/plain';
  res.writeHead(status, headers);
  res.end(body);
}

async function handleGitProtocol(req, res, pathInfo, query, body) {
  // pathInfo 形如 /{owner}/{repo}.git/info/refs
  const m = pathInfo.match(/^\/([^/]+)\/([^/]+)\.git\/(info\/refs|git-upload-pack|git-receive-pack)$/);
  if (!m) return sendJSON(res, 404, { success: false, error: '无效的 git 路径' });
  const owner = m[1], repo = m[2], service = m[3];
  const dir = repoDir(owner, repo);
  if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });

  // push 必须认证（令牌属于该仓库的 owner），并把认证用户传给 git-http-backend
  let remoteUser = '';
  const isReceive = service === 'git-receive-pack' || (service === 'info/refs' && (query || '').includes('service=git-receive-pack'));
  if (isReceive) {
    const t = checkToken(req.headers['authorization'] || '');
    if (!t) return unauthGit(res, '需要有效的 Git 令牌（在代码托管首页生成）');
    if (t.owner !== owner) return sendJSON(res, 403, { success: false, error: '令牌只能推送到本人名下的仓库' });
    remoteUser = t.owner;
  } else {
    // 私有仓库：clone/fetch 也需要 owner 令牌
    const meta = readMetaData(owner, repo);
    if (meta && meta.visibility === 'private') {
      const t = checkToken(req.headers['authorization'] || '');
      if (!t || t.owner !== owner) return unauthGit(res, '私有仓库，需要仓库拥有者的 Git 令牌');
    }
  }

  const env = Object.assign({}, process.env, {
    GIT_PROJECT_ROOT: REPO_ROOT,
    GIT_HTTP_EXPORT_ALL: '1',
    REQUEST_METHOD: req.method,
    QUERY_STRING: query || '',
    PATH_INFO: pathInfo,
    GIT_PROTOCOL: req.headers['git-protocol'] || '',
    REMOTE_USER: remoteUser
  });
  if (req.method === 'POST') {
    env.CONTENT_TYPE = req.headers['content-type'] || 'application/x-git-upload-pack-request';
    env.CONTENT_LENGTH = String(body ? body.length : 0);
  }
  try {
    const child = spawn(GIT_BACKEND, [], { env });
    const out = [];
    child.stdout.on('data', d => out.push(d));
    child.stderr.on('data', () => {});
    child.on('error', e => sendJSON(res, 500, { success: false, error: 'git-http-backend 启动失败: ' + e.message }));
    child.on('close', () => sendCgi(res, Buffer.concat(out)));
    child.stdin.end(body || undefined);
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

// ============ 内部接口（8090 调用：建仓 / 删仓 / 全量仓库列表） ============
function checkInternal(req) {
  return req.headers['x-internal-secret'] === INTERNAL_SECRET;
}

async function handleInternalCreate(req, res) {
  if (!checkInternal(req)) return sendJSON(res, 403, { success: false, error: '拒绝访问' });
  const body = await readBody(req, 10 * 1024 * 1024);
  let d;
  try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
  const owner = safeOwner(d.owner);
  const repo = safeRepo(d.repo || d.name);
  const dir = repoDir(owner, repo);
  if (!dir) return sendJSON(res, 400, { success: false, error: '仓库名不合法' });
  if (fs.existsSync(dir)) return sendJSON(res, 200, { success: true, owner, repo, existed: true });
  try {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    let r = await git('', ['init', '--bare', '-b', 'main', dir]);
    if (r.code !== 0) throw new Error('初始化仓库失败: ' + r.stderr);
    const files = [];
    if (d.readme) {
      files.push({ path: 'README.md', content: Buffer.from('# ' + repo + '\n\n' + (d.description || '') + '\n', 'utf-8') });
    }
    const licKey = d.license && d.license !== 'none' && LICENSES[d.license] ? d.license : '';
    if (licKey) {
      files.push({ path: 'LICENSE', content: Buffer.from(LICENSES[licKey].body(d.authorName || owner), 'utf-8') });
    }
    if (d.fileBase64 && d.fileName) {
      files.push({ path: d.fileName, content: Buffer.from(d.fileBase64, 'base64') });
    }
    if (files.length) {
      await commitToRepo(owner, repo, 'main', d.authorName || owner, (d.authorEmail || owner + '@gitmkc.local'), '初始提交', files);
    }
    const meta = repoMetaData(owner, repo);
    meta.description = d.description || '';
    meta.visibility = d.visibility === 'private' ? 'private' : 'public';
    meta.license = licKey || 'none';
    meta.createdAt = now();
    writeMetaData(owner, repo, meta);
    console.log('[git] 内部建仓:', owner + '/' + repo);
    sendJSON(res, 200, { success: true, owner, repo });
  } catch (e) {
    console.error('[git] 内部建仓失败:', e.message);
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e2) {}
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleInternalDelete(req, res) {
  if (!checkInternal(req)) return sendJSON(res, 403, { success: false, error: '拒绝访问' });
  const body = await readBody(req, 1 * 1024 * 1024);
  let d;
  try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
  try {
    await deleteRepo(safeOwner(d.owner), safeRepo(d.repo || d.name));
    sendJSON(res, 200, { success: true, message: '已删除' });
  } catch (e) {
    sendJSON(res, 500, { success: false, error: e.message });
  }
}

async function handleInternalRepos(req, res) {
  if (!checkInternal(req)) return sendJSON(res, 403, { success: false, error: '拒绝访问' });
  const list = [];
  let ownersArr = [];
  try { ownersArr = fs.readdirSync(REPO_ROOT); } catch (e) {}
  for (const ow of ownersArr) {
    if (ow.startsWith('.') || ow === '.tmp') continue;
    const oDir = path.join(REPO_ROOT, ow);
    let st;
    try { st = fs.statSync(oDir); } catch (e) { continue; }
    if (!st.isDirectory()) continue;
    let repos = [];
    try { repos = fs.readdirSync(oDir); } catch (e) { continue; }
    for (const r of repos) {
      if (!r.endsWith('.git')) continue;
      const repo = r.slice(0, -4);
      const dir = repoDir(ow, repo);
      if (!dir) continue;
      const meta = repoMetaData(ow, repo);
      const m2 = await repoMeta(dir);
      list.push({
        owner: ow,
        repo,
        visibility: meta.visibility || 'public',
        description: meta.description || '',
        branch: (m2 && m2.branch) || 'main',
        commitCount: (m2 && m2.commitCount) || 0,
        lastCommit: (m2 && m2.lastCommit) || null,
        createdAt: meta.createdAt || 0,
        stars: (meta.stars || []).length,
        forks: (meta.forks || []).length,
        forkOf: meta.forkOf || null
      });
    }
  }
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  sendJSON(res, 200, { success: true, repos: list });
}

function lsTreeToEntries(stdout) {
  return stdout.toString('utf-8').split('\n')
    .filter(Boolean)
    .map(line => {
      const i = line.indexOf('\t');
      if (i === -1) return null;
      const meta = line.slice(0, i).split(/\s+/); // mode type sha
      return { name: line.slice(i + 1), type: meta[1] || 'blob', sha: meta[2] || '' };
    })
    .filter(Boolean);
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

// 从仓库找 README 路径
async function findReadme(dir) {
  const r = await git(dir, ['ls-tree', '-r', '--name-only', 'HEAD']);
  if (r.code !== 0) return '';
  const files = r.stdout.toString('utf-8').split('\n');
  return files.find(f => /^readme(\.md|\.txt|\.markdown|\.rst)?$/i.test(f)) || '';
}

// 分支 / 标签
async function listBranches(dir) {
  const r = await git(dir, ['for-each-ref', '--format=%(refname:short)%09%(objectname:short)', 'refs/heads']);
  if (r.code !== 0) return [];
  return r.stdout.toString('utf-8').split('\n').filter(Boolean).map(l => {
    const i = l.indexOf('\t');
    return { name: l.slice(0, i), sha: l.slice(i + 1) };
  });
}

async function listTags(dir) {
  const r = await git(dir, ['for-each-ref', '--format=%(refname:short)%09%(objectname:short)', 'refs/tags']);
  if (r.code !== 0) return [];
  return r.stdout.toString('utf-8').split('\n').filter(Boolean).map(l => {
    const i = l.indexOf('\t');
    return { name: l.slice(0, i), sha: l.slice(i + 1) };
  });
}

// 代码搜索（git grep）
async function searchCode(dir, q, ref) {
  const args = ['grep', '-n', '-i', '-I', '--no-color', '-e', q, ref || 'HEAD'];
  const r = await git(dir, args);
  if (r.code === 0) {
    return r.stdout.toString('utf-8').split('\n').filter(Boolean).map(l => {
      const i = l.indexOf(':');
      const j = i > -1 ? l.indexOf(':', i + 1) : -1;
      if (i === -1) return { file: l, line: 0, text: '' };
      if (j === -1) return { file: l.slice(0, i), line: 0, text: l.slice(i + 1) };
      return { file: l.slice(0, i), line: parseInt(l.slice(i + 1, j), 10) || 0, text: l.slice(j + 1) };
    });
  }
  return null; // 无匹配或错误
}

// ============ 提交到仓库（Web 编辑，临时 clone） ============
// files: [{ path, content(Buffer|string|null=删除) }]
async function commitToRepo(owner, repo, branch, authorName, authorEmail, message, files) {
  const dir = repoDir(owner, repo);
  if (!dir || !fs.existsSync(dir)) throw new Error('仓库不存在');
  const tmp = path.join(REPO_ROOT, '.tmp', 'edit-' + owner + '-' + repo + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8));
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  try {
    let r = await git('', ['clone', dir, tmp]);
    if (r.code !== 0) throw new Error('克隆仓库失败: ' + r.stderr);
    const branches = await listBranches(dir);
    const isEmpty = branches.length === 0;
    if (branch && !isEmpty) {
      if (branches.some(b => b.name === branch)) {
        r = await git(tmp, ['checkout', branch]);
      } else {
        // 分支不存在则自动从当前默认分支创建（对齐 GitHub 提交到新分支）
        r = await git(tmp, ['checkout', '-b', branch]);
      }
      if (r.code !== 0) throw new Error('切换分支失败: ' + r.stderr);
    }
    for (const f of files) {
      const fp = path.join(tmp, f.path);
      if (f.content === null) {
        if (fs.existsSync(fp)) fs.rmSync(fp);
      } else {
        fs.mkdirSync(path.dirname(fp), { recursive: true });
        fs.writeFileSync(fp, f.content);
      }
    }
    await git(tmp, ['add', '-A']);
    r = await git(tmp, ['-c', 'user.name=' + authorName, '-c', 'user.email=' + authorEmail, 'commit', '-m', message]);
    if (r.code !== 0) throw new Error('提交失败: ' + r.stderr);
    r = await git(tmp, ['push', 'origin', 'HEAD:' + (branch || 'HEAD')]);
    if (r.code !== 0) throw new Error('推送失败: ' + r.stderr);
    return { ok: true };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
}

async function forkRepo(fromOwner, fromRepo, toOwner) {
  const src = repoDir(fromOwner, fromRepo);
  const dst = repoDir(toOwner, fromRepo);
  if (!src || !fs.existsSync(src)) throw new Error('源仓库不存在');
  if (!dst || fs.existsSync(dst)) throw new Error('你已 fork 过该仓库');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const r = await git('', ['clone', '--bare', src, dst]);
  if (r.code !== 0) throw new Error('fork 失败: ' + r.stderr);
  const srcMeta = repoMetaData(fromOwner, fromRepo);
  if (!srcMeta.forks) srcMeta.forks = [];
  if (!srcMeta.forks.some(f => f.owner === toOwner)) {
    srcMeta.forks.push({ owner: toOwner, repo: fromRepo, createdAt: now() });
    writeMetaData(fromOwner, fromRepo, srcMeta);
  }
  const dstMeta = repoMetaData(toOwner, fromRepo);
  dstMeta.forkOf = { owner: fromOwner, repo: fromRepo };
  writeMetaData(toOwner, fromRepo, dstMeta);
  return { owner: toOwner, repo: fromRepo };
}

// 合并 PR：base 仓库合并 head 分支（--no-ff）
async function mergePRBranch(owner, repo, pr) {
  const baseDir = repoDir(owner, repo);
  const headDir = repoDir(pr.headOwner, pr.headRepo);
  if (!baseDir || !headDir) throw new Error('仓库不存在');
  const tmp = path.join(REPO_ROOT, '.tmp', 'merge-' + owner + '-' + repo + '-' + pr.number + '-' + Date.now());
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  try {
    let r = await git('', ['clone', baseDir, tmp]);
    if (r.code !== 0) throw new Error('克隆仓库失败');
    const tmpBranch = '_pr_' + pr.number;
    r = await git(tmp, ['fetch', headDir, pr.headBranch + ':' + tmpBranch]);
    if (r.code !== 0) throw new Error('获取 PR 分支失败: ' + r.stderr);
    r = await git(tmp, ['checkout', pr.base]);
    if (r.code !== 0) throw new Error('基础分支不存在: ' + pr.base);
    r = await git(tmp, ['merge', '--no-ff', '-m', 'Merge pull request #' + pr.number + ' from ' + pr.headOwner + ':' + pr.headBranch, tmpBranch]);
    if (r.code !== 0) {
      try { await git(tmp, ['merge', '--abort']); } catch (e) {}
      throw new Error('合并冲突，无法自动合并');
    }
    r = await git(tmp, ['push', 'origin', 'HEAD:' + pr.base]);
    if (r.code !== 0) throw new Error('推送合并结果失败: ' + r.stderr);
    return { ok: true };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
}

// PR 试合并（判断是否可自动合并，不写入任何内容）
async function trialMergePR(baseDir, pr) {
  const headDir = repoDir(pr.headOwner, pr.headRepo);
  if (!headDir || !fs.existsSync(headDir)) return false;
  const tmp = path.join(REPO_ROOT, '.tmp', 'trial-' + pr.number + '-' + Date.now());
  fs.mkdirSync(path.dirname(tmp), { recursive: true });
  try {
    let r = await git('', ['clone', baseDir, tmp]);
    if (r.code !== 0) return false;
    const tb = '_trial_' + pr.number;
    r = await git(tmp, ['fetch', headDir, pr.headBranch + ':' + tb]);
    if (r.code !== 0) return false;
    r = await git(tmp, ['checkout', pr.base]);
    if (r.code !== 0) return false;
    r = await git(tmp, ['merge', '--no-ff', '-m', 'trial', tb]);
    return r.code === 0;
  } catch (e) {
    return false;
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  }
}

// PR diff 信息：base sha / head sha / 变更 diff / 是否可合并
async function prDiffInfo(baseDir, pr) {
  const headDir = repoDir(pr.headOwner, pr.headRepo);
  if (!headDir || !fs.existsSync(headDir)) return { mergeable: false, diff: '', error: 'head 仓库不存在（可能已被删除）' };
  const bs = await git(baseDir, ['rev-parse', '--verify', pr.base + '^{commit}']);
  if (bs.code !== 0) return { mergeable: false, diff: '', error: 'base 分支不存在: ' + pr.base };
  const hs = await git(headDir, ['rev-parse', '--verify', pr.headBranch + '^{commit}']);
  if (hs.code !== 0) return { mergeable: false, diff: '', error: 'head 分支不存在: ' + pr.headBranch };
  const baseSha = bs.stdout.toString().trim();
  const headSha = hs.stdout.toString().trim();
  const dr = await git(baseDir, ['diff', '--no-color', baseSha + '...' + headSha]);
  const mergeable = await trialMergePR(baseDir, pr);
  return { baseSha, headSha, mergeable, diff: dr.code === 0 ? dr.stdout.toString('utf-8') : '' };
}

async function deleteRepo(owner, repo) {
  const dir = repoDir(owner, repo);
  if (!dir || !fs.existsSync(dir)) throw new Error('仓库不存在');
  const meta = readMetaData(owner, repo);
  if (meta && meta.forkOf) {
    const srcMeta = repoMetaData(meta.forkOf.owner, meta.forkOf.repo);
    if (srcMeta.forks) {
      srcMeta.forks = srcMeta.forks.filter(f => !(f.owner === owner && f.repo === repo));
      writeMetaData(meta.forkOf.owner, meta.forkOf.repo, srcMeta);
    }
  }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  removeMetaData(owner, repo);
}

// ============ 页面（SPA 外壳，git-ui.js 负责路由渲染） ============
const PAGE_APP = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>代码托管 · Gitmkc 创作平台</title>
<link rel="icon" href="/gitmkc/img/logo.png" type="image/png">
<link rel="stylesheet" href="/gitmkc/css/gitmkc-ui.css?v=24">
<link rel="stylesheet" href="/gitmkc/css/gitmkc-git.css?v=9">
</head>
<body>
<nav class="g-nav" id="g-nav"></nav>
<div class="g-container"><div id="app"></div></div>
<footer class="g-footer">©2026 墨盒立方工作室 · <a href="/gitmkc/terms.html">用户协议</a> · <a href="/gitmkc/privacy.html">隐私政策</a></footer>
<script src="/gitmkc/js/common.js?v=20260912sso"></script>
<script src="/gitmkc/js/markdown.js"></script>
<script src="/gitmkc/js/git-ui.js?v=20260907up"></script>
</body>
</html>`;

// 预览响应 Content-Type（按扩展名）
function previewType(file) {
  const ext = String(String(file).split('.').pop() || '').toLowerCase();
  switch (ext) {
    case 'png': return 'image/png';
    case 'jpg': case 'jpeg': return 'image/jpeg';
    case 'gif': return 'image/gif';
    case 'webp': return 'image/webp';
    case 'svg': return 'image/svg+xml';
    case 'css': return 'text/css';
    case 'js': case 'mjs': return 'text/javascript';
    case 'html': case 'htm': return 'text/html; charset=utf-8';
    case 'md': case 'markdown': case 'txt': return 'text/plain; charset=utf-8';
    case 'json': return 'application/json';
    default: return 'application/octet-stream';
  }
}

// 预览静态文件路由（/p/{owner}/{repo}/{ref}/{path...}）
async function handlePreview(req, res, m) {
  const ref = m[3];
  let p = m[4] || '';
  if (!ref || ref.includes('..') || ref.startsWith('.')) return sendJSON(res, 404, { success: false, error: '文件不存在' });
  const dir = repoDir(m[1], m[2]);
  if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '文件不存在' });
  const meta = repoMetaData(m[1], m[2]);
  if (meta.visibility === 'private') {
    const user = getUser(req.headers.cookie || '');
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '私有仓库' });
  }
  if (!p) p = 'index.html';
  let buf;
  try {
    buf = await readFileByRef(m[1], m[2], ref, p);
  } catch (e) {
    return sendJSON(res, 404, { success: false, error: '文件不存在' });
  }
  const type = previewType(p);
  const headers = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' };
  if (type.startsWith('text/html')) headers['Content-Security-Policy'] = 'sandbox allow-scripts allow-forms';
  res.writeHead(200, headers);
  res.end(buf);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:' + PORT);
    const pathname = decodeURIComponent(url.pathname);
    const query = url.search.replace(/^\?/, '');

    const gitProto = pathname.match(/^\/([^/]+)\/([^/]+\.git)\/(info\/refs|git-upload-pack|git-receive-pack)$/);
    if (gitProto) {
      const body = req.method === 'POST' ? await readBody(req, MAX_PUSH) : null;
      await handleGitProtocol(req, res, pathname, query, body);
      return;
    }

    // ---- 文件预览 /p/{owner}/{repo}/{ref}/{path...} ----
    const pv = pathname.match(/^\/p\/([^/]+)\/([^/]+)\/([^/]+)(?:\/(.*))?$/);
    if (pv) {
      await handlePreview(req, res, pv);
      return;
    }

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname, query, url);
      return;
    }

    if (pathname === '/internal/create' && req.method === 'POST') {
      await handleInternalCreate(req, res);
      return;
    }
    if (pathname === '/internal/delete' && req.method === 'POST') {
      await handleInternalDelete(req, res);
      return;
    }
    if (pathname === '/internal/repos' && req.method === 'GET') {
      await handleInternalRepos(req, res);
      return;
    }

    // ---- 页面（所有非 API 路径交给前端 SPA） ----
    sendHTML(res, 200, PAGE_APP);
  } catch (e) {
    console.error('[git] 请求异常:', e);
    try { sendJSON(res, 500, { success: false, error: '服务器内部错误' }); } catch (e2) {}
  }
});

async function handleApi(req, res, pathname, query, url) {
  const cookie = req.headers.cookie || '';
  const user = getUser(cookie);
  const owner = userOwner(user);
  const sp = new URLSearchParams(query);

  if (pathname === '/api/health') {
    sendJSON(res, 200, { success: true, service: 'gitmkc-git', time: now() });
    return;
  }

  if (pathname === '/api/me') {
    sendJSON(res, 200, { success: true, user: user || null, owner: user ? owner : null, admin: isAdmin(user) });
    return;
  }

  if (pathname === '/api/repos' && req.method === 'GET') {
    const works = readWorks();
    const list = [];
    let ownersArr = [];
    try { ownersArr = fs.readdirSync(REPO_ROOT); } catch (e) {}
    for (const ow of ownersArr) {
      if (ow.startsWith('.') || ow === '.tmp') continue;
      const oDir = path.join(REPO_ROOT, ow);
      let st;
      try { st = fs.statSync(oDir); } catch (e) { continue; }
      if (!st.isDirectory()) continue;
      let repos = [];
      try { repos = fs.readdirSync(oDir); } catch (e) { continue; }
      for (const r of repos) {
        if (!r.endsWith('.git')) continue;
        const repo = r.slice(0, -4);
        const dir = repoDir(ow, repo);
        if (!dir) continue;
        const meta = repoMetaData(ow, repo);
        if (meta.visibility === 'private' && owner !== ow) continue;
        const m2 = await repoMeta(dir);
        const work = works[repo];
        list.push({
          owner: ow, repo, branch: m2.branch,
          lastCommit: m2.lastCommit, commitCount: m2.commitCount,
          title: work ? work.title : repo,
          description: meta.description || (work ? work.description || '' : ''),
          authorName: work ? work.authorName : ow,
          type: work ? work.type : '',
          category: work ? work.category : '',
          visibility: meta.visibility,
          stars: (meta.stars || []).length,
          forks: (meta.forks || []).length,
          forkOf: meta.forkOf
        });
      }
    }
    list.sort((a, b) => {
      const ta = a.lastCommit ? a.lastCommit.date : '';
      const tb = b.lastCommit ? b.lastCommit.date : '';
      return ta < tb ? 1 : ta > tb ? -1 : 0;
    });
    sendJSON(res, 200, { success: true, repos: list });
    return;
  }

  if (pathname === '/api/myrepos' && req.method === 'GET') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const mine = [];
    const oDir = path.join(REPO_ROOT, owner);
    let repos = [];
    try { repos = fs.readdirSync(oDir); } catch (e) {}
    for (const r of repos) {
      if (!r.endsWith('.git')) continue;
      const repo = r.slice(0, -4);
      const dir = repoDir(owner, repo);
      if (!dir) continue;
      const m2 = await repoMeta(dir);
      const meta = repoMetaData(owner, repo);
      const work = readWorks()[repo];
      mine.push({
        owner, repo, branch: m2.branch, lastCommit: m2.lastCommit, commitCount: m2.commitCount,
        title: work ? work.title : repo,
        description: meta.description || (work ? work.description || '' : ''),
        visibility: meta.visibility, stars: (meta.stars || []).length,
        forks: (meta.forks || []).length, forkOf: meta.forkOf, createdAt: meta.createdAt
      });
    }
    mine.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    sendJSON(res, 200, { success: true, repos: mine });
    return;
  }

  // ---- 我的通知（own + watch 仓库的动态） ----
  if (pathname === '/api/notifs' && req.method === 'GET') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const items = [];
    let ownersArr = [];
    try { ownersArr = fs.readdirSync(REPO_ROOT); } catch (e) {}
    for (const ow of ownersArr) {
      if (ow.startsWith('.') || ow === '.tmp') continue;
      const oDir = path.join(REPO_ROOT, ow);
      let st;
      try { st = fs.statSync(oDir); } catch (e) { continue; }
      if (!st.isDirectory()) continue;
      let repos = [];
      try { repos = fs.readdirSync(oDir); } catch (e) { continue; }
      for (const r of repos) {
        if (!r.endsWith('.git')) continue;
        const repo = r.slice(0, -4);
        if (!repoDir(ow, repo)) continue;
        const meta = repoMetaData(ow, repo);
        const isOwn = String(ow).toLowerCase() === owner;
        const watched = (meta.watchers || []).includes(owner);
        if (!isOwn && !watched) continue;
        for (const ev of (meta.activity || [])) items.push(ev);
      }
    }
    items.sort((x, y) => (y.at || 0) - (x.at || 0));
    sendJSON(res, 200, { success: true, items: items.slice(0, 50) });
    return;
  }

  if (pathname === '/api/repos' && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const body = await readBody(req, 20 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const repo = safeRepo(d.name);
    const dir = repoDir(owner, repo);
    if (!dir) return sendJSON(res, 400, { success: false, error: '仓库名不合法' });
    if (fs.existsSync(dir)) return sendJSON(res, 400, { success: false, error: '仓库已存在' });
    try {
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      const r = await git('', ['init', '--bare', '-b', 'main', dir]);
      if (r.code !== 0) throw new Error('初始化仓库失败: ' + r.stderr);
      if (d.initReadme) {
        await commitToRepo(owner, repo, 'main', user.name || user.login, (user.email || user.login + '@gitmkc.local'), '初始提交', [
          { path: 'README.md', content: Buffer.from('# ' + repo + '\n\n' + (d.description || '') + '\n', 'utf-8') }
        ]);
      }
      const meta = repoMetaData(owner, repo);
      meta.description = d.description || '';
      meta.visibility = d.visibility === 'private' ? 'private' : 'public';
      meta.createdAt = now();
      writeMetaData(owner, repo, meta);
      console.log('[git] 手动创建仓库:', owner + '/' + repo);
      sendJSON(res, 200, { success: true, owner, repo });
    } catch (e) {
      console.error('[git] 建仓失败:', e.message);
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e2) {}
      sendJSON(res, 500, { success: false, error: e.message });
    }
    return;
  }

  let m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/(?:info|meta)$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const m2 = await repoMeta(dir);
    const work = readWorks()[m[2]];
    const branches = await listBranches(dir);
    const tags = await listTags(dir);
    const readme = await findReadme(dir);
    const stars = meta.stars || [];
    const issues = readIssues(m[1], m[2]);
    const prs = readPRs(m[1], m[2]);
    sendJSON(res, 200, {
      success: true,
      repo: {
        owner: m[1], repo: m[2], branch: m2.branch,
        lastCommit: m2.lastCommit, commitCount: m2.commitCount,
        visibility: meta.visibility, description: meta.description,
        license: meta.license || 'none',
        stars: stars.length, forks: (meta.forks || []).length,
        forkOf: meta.forkOf, starred: stars.includes(owner), mine: owner === m[1],
        collaborators: meta.collaborators || [],
        canWrite: canW(m[1], meta, user),
        watched: (meta.watchers || []).includes(owner),
        watchers: (meta.watchers || []).length,
        hasWeb: (meta.webhooks || []).length,
        createdAt: meta.createdAt, branches, tags, readme,
        issuesOpen: issues.filter(i => i.state === 'open').length,
        prsOpen: prs.filter(p => p.state === 'open').length,
        work: work ? { title: work.title, description: work.description, authorName: work.authorName, type: work.type, category: work.category } : null
      }
    });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/settings$/);
  if (m && req.method === 'PATCH') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1] && !isAdmin(user)) return sendJSON(res, 403, { success: false, error: '只能操作自己的仓库' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const meta = repoMetaData(m[1], m[2]);
    if (typeof d.description === 'string') meta.description = d.description.slice(0, 500);
    if (d.visibility === 'public' || d.visibility === 'private') meta.visibility = d.visibility;
    if (typeof d.defaultBranch === 'string' && d.defaultBranch) {
      const branches = await listBranches(dir);
      if (branches.some(b => b.name === d.defaultBranch)) {
        await git(dir, ['symbolic-ref', 'HEAD', 'refs/heads/' + d.defaultBranch]);
        meta.defaultBranch = d.defaultBranch;
      }
    }
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, message: '已保存' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/settings\/collab$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const action = d.action;
    const login = String(d.login || '').toLowerCase().trim();
    if ((action !== 'add' && action !== 'rm') || !login) return sendJSON(res, 400, { success: false, error: '参数错误' });
    if (action === 'rm' && login === String(m[1]).toLowerCase()) return sendJSON(res, 400, { success: false, error: '不能移除仓库拥有者' });
    if (!meta.collaborators) meta.collaborators = [];
    if (action === 'add') {
      if (!meta.collaborators.includes(login)) meta.collaborators.push(login);
    } else {
      meta.collaborators = meta.collaborators.filter(c => c !== login);
    }
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, collaborators: meta.collaborators });
    return;
  }

  // ---- Webhook 管理（仅 owner / 管理员） ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/settings\/webhook$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1] && !isAdmin(user)) return sendJSON(res, 403, { success: false, error: '仅仓库拥有者或管理员可配置 Webhook' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const action = d.action;
    const url = String(d.url || '').trim().slice(0, 1000);
    if ((action !== 'add' && action !== 'rm') || !url || !/^https?:\/\//i.test(url)) return sendJSON(res, 400, { success: false, error: '参数错误' });
    if (!meta.webhooks) meta.webhooks = [];
    if (action === 'add') {
      if (!meta.webhooks.includes(url)) meta.webhooks.push(url);
    } else {
      meta.webhooks = meta.webhooks.filter(w => w !== url);
    }
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, webhooks: meta.webhooks });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/delete$/);
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1] && !isAdmin(user)) return sendJSON(res, 403, { success: false, error: '只能删除自己的仓库' });
    try {
      await deleteRepo(m[1], m[2]);
      sendJSON(res, 200, { success: true, message: '已删除' });
    } catch (e) {
      sendJSON(res, 500, { success: false, error: e.message });
    }
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/star$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!meta.stars) meta.stars = [];
    if (!meta.stars.includes(owner)) meta.stars.push(owner);
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, starred: true, stars: meta.stars.length });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/unstar$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.stars) meta.stars = meta.stars.filter(s => s !== owner);
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, starred: false, stars: (meta.stars || []).length });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/watch$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!meta.watchers) meta.watchers = [];
    if (!meta.watchers.includes(owner)) meta.watchers.push(owner);
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, watched: true, watchers: meta.watchers.length });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/unwatch$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.watchers) meta.watchers = meta.watchers.filter(w => w !== owner);
    writeMetaData(m[1], m[2], meta);
    sendJSON(res, 200, { success: true, watched: false, watchers: (meta.watchers || []).length });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/fork$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner === m[1]) return sendJSON(res, 400, { success: false, error: '不能 fork 自己的仓库' });
    try {
      const r = await forkRepo(m[1], m[2], owner);
      sendJSON(res, 200, { success: true, owner: r.owner, repo: r.repo });
    } catch (e) {
      sendJSON(res, 400, { success: false, error: e.message });
    }
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/compare$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && !canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const a = (sp.get('a') || '').trim();
    const b = (sp.get('b') || '').trim();
    if (!a || !b) return sendJSON(res, 200, { success: true, a, b, diff: '', count: 0 });
    const dr = await git(dir, ['diff', '--no-color', a + '...' + b]);
    const cr = await git(dir, ['rev-list', '--count', a + '..' + b]);
    sendJSON(res, 200, {
      success: true, a, b,
      diff: dr.code === 0 ? dr.stdout.toString('utf-8') : '',
      count: cr.code === 0 ? (parseInt(cr.stdout.toString().trim(), 10) || 0) : 0
    });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/tree$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const p = sp.get('path') || '';
    const ref = (sp.get('ref') || '').trim() || 'HEAD';
    const target = (ref === 'HEAD' ? 'HEAD' : ref) + ':' + p;
    const r = await git(dir, ['ls-tree', target]);
    if (r.code !== 0) return sendJSON(res, 404, { success: false, error: '目录不存在或仓库为空' });
    sendJSON(res, 200, { success: true, path: p, ref, entries: lsTreeToEntries(r.stdout) });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/file$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const p = sp.get('path') || '';
    const ref = (sp.get('ref') || '').trim() || 'HEAD';
    const target = (ref === 'HEAD' ? 'HEAD' : ref) + ':' + p;
    const r = await git(dir, ['show', target]);
    if (r.code !== 0) return sendJSON(res, 404, { success: false, error: '文件不存在' });
    const buf = r.stdout;
    const size = buf.length;
    const truncated = size > MAX_FILE_SHOW;
    const head = truncated ? buf.subarray(0, MAX_FILE_SHOW) : buf;
    if (isBinary(head)) {
      sendJSON(res, 200, { success: true, path: p, size, truncated, encoding: 'base64', content: head.toString('base64') });
    } else {
      let text = head.toString('utf-8').replace(/^\uFEFF/, '');
      if (truncated) text += '\n\n...（文件过大，仅显示前 ' + MAX_FILE_SHOW + ' 字节）';
      sendJSON(res, 200, { success: true, path: p, size, truncated, encoding: 'text', content: text });
    }
    return;
  }

  // ---- Web 在线编辑：新建 / 修改文件 ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/file$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const body = await readBody(req, 10 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const p = String(d.path || '').replace(/^\/+/, '').replace(/\//g, '/');
    if (!p || p.includes('..') || p.startsWith('.git')) return sendJSON(res, 400, { success: false, error: '路径不合法' });
    try {
      const msg = String(d.message || ('更新文件 ' + p)).slice(0, 200);
      await commitToRepo(m[1], m[2], d.branch || 'main', user.name || user.login, (user.email || user.login + '@gitmkc.local'), msg, [
        { path: p, content: Buffer.from(String(d.content == null ? '' : d.content), 'utf-8') }
      ]);
      pushEvt(m[1], m[2], meta, user.login, 'push', msg);
      sendJSON(res, 200, { success: true, message: '已提交' });
    } catch (e) {
      sendJSON(res, 400, { success: false, error: e.message });
    }
    return;
  }

  // ---- Web 在线上传：一次选多个文件，提交到当前分支 ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/upload$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const body = await readBody(req, 96 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const raw = Array.isArray(d.files) ? d.files : [];
    if (!raw.length) return sendJSON(res, 400, { success: false, error: '至少上传一个文件' });
    if (raw.length > 200) return sendJSON(res, 400, { success: false, error: '一次最多上传 200 个文件' });
    const files = [];
    for (const f of raw) {
      const p = String((f && f.path) || '').replace(/\\/g, '/').replace(/^\/+/, '').split('/').filter(Boolean).join('/');
      const segs = p.split('/');
      if (!p || segs.some(s => s === '..' || s === '.git')) return sendJSON(res, 400, { success: false, error: '路径不合法: ' + (f && f.path) });
      if (typeof (f && f.b64) !== 'string' || !f.b64) return sendJSON(res, 400, { success: false, error: '文件内容缺失: ' + p });
      files.push({ path: p, content: Buffer.from(f.b64, 'base64') });
    }
    try {
      const msg = String(d.message || ('上传 ' + files.length + ' 个文件')).slice(0, 200);
      await commitToRepo(m[1], m[2], d.branch || 'main', user.name || user.login, (user.email || user.login + '@gitmkc.local'), msg, files);
      pushEvt(m[1], m[2], meta, user.login, 'push', msg);
      sendJSON(res, 200, { success: true, message: '已上传 ' + files.length + ' 个文件并提交' });
    } catch (e) {
      sendJSON(res, 400, { success: false, error: e.message });
    }
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/file$/);
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const p = String(d.path || '').replace(/^\/+/, '').replace(/\//g, '/');
    if (!p || p.includes('..') || p.startsWith('.git')) return sendJSON(res, 400, { success: false, error: '路径不合法' });
    try {
      const msg = String(d.message || ('删除文件 ' + p)).slice(0, 200);
      await commitToRepo(m[1], m[2], d.branch || 'main', user.name || user.login, (user.email || user.login + '@gitmkc.local'), msg, [
        { path: p, content: null }
      ]);
      pushEvt(m[1], m[2], meta, user.login, 'push', msg);
      sendJSON(res, 200, { success: true, message: '已删除并提交' });
    } catch (e) {
      sendJSON(res, 400, { success: false, error: e.message });
    }
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/commits$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const p = sp.get('path') || '';
    const ref = (sp.get('ref') || '').trim() || '';
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(sp.get('size') || '20', 10)));
    const args = ['log', '--format=' + LOG_FMT, LOG_DATE, '--skip=' + ((page - 1) * size), '-n', size];
    if (ref) args.push(ref);
    if (p) args.push('--', p);
    const r = await git(dir, args);
    const commits = r.stdout.toString('utf-8').split('\n').filter(Boolean).map(parseLogLine).filter(Boolean);
    sendJSON(res, 200, { success: true, path: p, ref, page, size, commits });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/commit\/([0-9a-f]+)$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const sha = m[3];
    const l = await git(dir, ['log', '-1', '--format=' + LOG_FMT + '\x1f%b', LOG_DATE, sha]);
    if (l.code !== 0) return sendJSON(res, 404, { success: false, error: '提交不存在' });
    const line = l.stdout.toString('utf-8').split('\n')[0];
    const parts = line.split('\x1f');
    const diff = await git(dir, ['show', '--no-color', '--format=', '--unified=3', sha]);
    sendJSON(res, 200, {
      success: true,
      commit: { sha: parts[0], author: parts[1], date: parts[2], subject: parts[3], body: parts[4] || '' },
      diff: diff.stdout.toString('utf-8')
    });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/branches$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const branches = await listBranches(dir);
    sendJSON(res, 200, { success: true, branches });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/branches$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1]) return sendJSON(res, 403, { success: false, error: '只能操作自己的仓库' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const name = String(d.name || '').replace(/[^a-zA-Z0-9._\/-]/g, '');
    if (!name) return sendJSON(res, 400, { success: false, error: '分支名不合法' });
    const from = d.from || 'HEAD';
    const r = await git(dir, ['branch', name, from]);
    if (r.code !== 0) return sendJSON(res, 400, { success: false, error: r.stderr.trim() || '创建分支失败' });
    sendJSON(res, 200, { success: true, name });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/branches\/([^/]+)$/);
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1]) return sendJSON(res, 403, { success: false, error: '只能操作自己的仓库' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const name = decodeURIComponent(m[3]);
    const r = await git(dir, ['branch', '-D', name]);
    if (r.code !== 0) return sendJSON(res, 400, { success: false, error: r.stderr.trim() || '删除分支失败' });
    sendJSON(res, 200, { success: true, message: '已删除分支' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/tags$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const tags = await listTags(dir);
    sendJSON(res, 200, { success: true, tags });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/archive$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const ref = (sp.get('ref') || '').trim() || 'HEAD';
    const tmpZip = path.join(REPO_ROOT, '.tmp', 'arch-' + m[1] + '-' + m[2] + '-' + Date.now() + '.zip');
    fs.mkdirSync(path.dirname(tmpZip), { recursive: true });
    const r = await git(dir, ['archive', '--format=zip', '-o', tmpZip, ref]);
    if (r.code !== 0) {
      try { fs.unlinkSync(tmpZip); } catch (e) {}
      return sendJSON(res, 404, { success: false, error: '归档失败：分支或标签不存在' });
    }
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="' + m[1] + '-' + m[2] + '-' + String(ref).replace(/[^\w.-]/g, '_') + '.zip"'
    });
    const stream = fs.createReadStream(tmpZip);
    stream.on('close', () => { try { fs.unlinkSync(tmpZip); } catch (e) {} });
    stream.on('error', () => { try { fs.unlinkSync(tmpZip); } catch (e) {} });
    stream.pipe(res);
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/search$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const q = sp.get('q') || '';
    if (!q) return sendJSON(res, 200, { success: true, results: [] });
    const ref = (sp.get('ref') || '').trim() || 'HEAD';
    const results = await searchCode(dir, q, ref);
    if (results === null) return sendJSON(res, 200, { success: true, results: [] });
    sendJSON(res, 200, { success: true, ref, results });
    return;
  }

  if (pathname === '/api/git/tokens' && req.method === 'GET') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const tokens = readTokens();
    const mine = Object.values(tokens).filter(t => t.owner === owner);
    sendJSON(res, 200, { success: true, tokens: mine.map(t => ({ name: t.name, token: t.token, createdAt: t.createdAt, expiresAt: t.expiresAt })) });
    return;
  }
  if (pathname === '/api/git/tokens' && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const name = (sp.get('name') || '我的令牌').slice(0, 50);
    const tokens = readTokens();
    const token = genToken();
    tokens[token] = { owner, name, token, createdAt: now(), expiresAt: now() + TOKEN_TTL };
    writeTokens(tokens);
    sendJSON(res, 200, { success: true, token, name, expiresAt: now() + TOKEN_TTL });
    return;
  }
  let mt = pathname.match(/^\/api\/git\/tokens\/([0-9a-f]+)$/);
  if (mt && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const tokens = readTokens();
    const t = tokens[mt[1]];
    if (!t || t.owner !== owner) return sendJSON(res, 404, { success: false, error: '令牌不存在' });
    delete tokens[mt[1]];
    writeTokens(tokens);
    sendJSON(res, 200, { success: true, message: '已删除' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/issues$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const state = sp.get('state') || 'open';
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(sp.get('size') || '20', 10)));
    let list = readIssues(m[1], m[2]);
    list = list.filter(i => state === 'all' || i.state === state);
    list.sort((a, b) => b.number - a.number);
    const total = list.length;
    sendJSON(res, 200, { success: true, state, page, size, total, issues: list.slice((page - 1) * size, page * size) });
    return;
  }
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const title = String(d.title || '').trim().slice(0, 200);
    if (!title) return sendJSON(res, 400, { success: false, error: '标题不能为空' });
    const list = readIssues(m[1], m[2]);
    const number = (list.reduce((a, i) => Math.max(a, i.number), 0) || 0) + 1;
    list.push({ number, title, body: String(d.body || '').slice(0, 50000), author: user.login, authorName: user.name || user.login, createdAt: now(), updatedAt: now(), state: 'open', closedAt: null, comments: [] });
    writeIssues(m[1], m[2], list);
    pushEvt(m[1], m[2], meta, user.login, 'issue_open', cut(title, 30));
    sendJSON(res, 200, { success: true, number });
    return;
  }

  // ---- Issue 详情 / 关闭重开 / 删除 ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const list = readIssues(m[1], m[2]);
    const it = list.find(i => i.number === parseInt(m[3], 10));
    if (!it) return sendJSON(res, 404, { success: false, error: 'Issue 不存在' });
    sendJSON(res, 200, { success: true, issue: it, mine: owner === m[1] });
    return;
  }
  if (m && req.method === 'PATCH') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const list = readIssues(m[1], m[2]);
    const it = list.find(i => i.number === parseInt(m[3], 10));
    if (!it) return sendJSON(res, 404, { success: false, error: 'Issue 不存在' });
    const meta = repoMetaData(m[1], m[2]);
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    if (d.state && !canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有关闭或重开的权限' });
    const was = it.state;
    if (d.state === 'open' || d.state === 'closed') { it.state = d.state; it.closedAt = d.state === 'closed' ? now() : null; }
    if (typeof d.title === 'string' && d.title.trim()) it.title = d.title.trim().slice(0, 200);
    if (typeof d.body === 'string') it.body = d.body.slice(0, 50000);
    it.updatedAt = now();
    writeIssues(m[1], m[2], list);
    if (d.state && was !== it.state) pushEvt(m[1], m[2], meta, user.login, it.state === 'closed' ? 'issue_close' : 'issue_open', cut(it.title, 30));
    sendJSON(res, 200, { success: true, issue: it });
    return;
  }
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    let list = readIssues(m[1], m[2]);
    list = list.filter(i => i.number !== parseInt(m[3], 10));
    writeIssues(m[1], m[2], list);
    sendJSON(res, 200, { success: true, message: '已删除' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/issues\/(\d+)\/comments$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const meta = repoMetaData(m[1], m[2]);
    const list = readIssues(m[1], m[2]);
    const it = list.find(i => i.number === parseInt(m[3], 10));
    if (!it) return sendJSON(res, 404, { success: false, error: 'Issue 不存在' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const text = String(d.body || '').trim().slice(0, 50000);
    if (!text) return sendJSON(res, 400, { success: false, error: '评论不能为空' });
    it.comments.push({ author: user.login, authorName: user.name || user.login, body: text, createdAt: now() });
    it.updatedAt = now();
    writeIssues(m[1], m[2], list);
    pushEvt(m[1], m[2], meta, user.login, 'issue_cmt', cut(text, 30));
    sendJSON(res, 200, { success: true, message: '已评论' });
    return;
  }

  // ---- Pull Requests：列表 / 新建 ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/pulls$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const state = sp.get('state') || 'open';
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10));
    const size = Math.min(50, Math.max(1, parseInt(sp.get('size') || '20', 10)));
    let list = readPRs(m[1], m[2]);
    list = list.filter(p => state === 'all' || p.state === state);
    list.sort((a, b) => b.number - a.number);
    const total = list.length;
    sendJSON(res, 200, { success: true, state, page, size, total, pulls: list.slice((page - 1) * size, page * size) });
    return;
  }
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const title = String(d.title || '').trim().slice(0, 200);
    if (!title) return sendJSON(res, 400, { success: false, error: '标题不能为空' });
    const base = String(d.base || 'main').trim();
    const headOwner = String(d.headOwner || owner).trim();
    const headRepo = String(d.headRepo || m[2]).trim();
    const headBranch = String(d.headBranch || '').trim();
    if (!headBranch) return sendJSON(res, 400, { success: false, error: '请选择 head 分支' });
    if (base === headBranch && m[1] === headOwner && m[2] === headRepo) return sendJSON(res, 400, { success: false, error: 'base 和 head 不能是同一分支' });
    const baseDir = repoDir(m[1], m[2]);
    const headDir = repoDir(headOwner, headRepo);
    if (!headDir || !fs.existsSync(headDir)) return sendJSON(res, 400, { success: false, error: 'head 仓库不存在' });
    const br = await git(baseDir, ['rev-parse', '--verify', base + '^{commit}']);
    if (br.code !== 0) return sendJSON(res, 400, { success: false, error: 'base 分支不存在: ' + base });
    const hr = await git(headDir, ['rev-parse', '--verify', headBranch + '^{commit}']);
    if (hr.code !== 0) return sendJSON(res, 400, { success: false, error: 'head 分支不存在: ' + headBranch });
    const list = readPRs(m[1], m[2]);
    const number = (list.reduce((a, p) => Math.max(a, p.number), 0) || 0) + 1;
    list.push({ number, title, body: String(d.body || '').slice(0, 50000), author: user.login, authorName: user.name || user.login, base, headOwner, headRepo, headBranch, state: 'open', createdAt: now(), updatedAt: now(), mergedAt: null, mergedBy: null, comments: [] });
    writePRs(m[1], m[2], list);
    pushEvt(m[1], m[2], meta, user.login, 'pr_open', cut(title, 30));
    sendJSON(res, 200, { success: true, number });
    return;
  }

  // ---- PR 详情（含 diff / 可合并性）/ 关闭重开 ----
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const list = readPRs(m[1], m[2]);
    const pr = list.find(p => p.number === parseInt(m[3], 10));
    if (!pr) return sendJSON(res, 404, { success: false, error: 'PR 不存在' });
    const info = await prDiffInfo(dir, pr);
    sendJSON(res, 200, { success: true, pull: Object.assign({}, pr, info), mine: owner === m[1] });
    return;
  }
  if (m && req.method === 'PATCH') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const list = readPRs(m[1], m[2]);
    const pr = list.find(p => p.number === parseInt(m[3], 10));
    if (!pr) return sendJSON(res, 404, { success: false, error: 'PR 不存在' });
    const meta = repoMetaData(m[1], m[2]);
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    if (pr.state === 'merged') return sendJSON(res, 400, { success: false, error: '已合并的 PR 不能修改状态' });
    if (d.state && !canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有关闭或重开的权限' });
    const was = pr.state;
    if (d.state === 'open' || d.state === 'closed') pr.state = d.state;
    if (typeof d.title === 'string' && d.title.trim()) pr.title = d.title.trim().slice(0, 200);
    if (typeof d.body === 'string') pr.body = d.body.slice(0, 50000);
    pr.updatedAt = now();
    writePRs(m[1], m[2], list);
    if (d.state && was !== pr.state) pushEvt(m[1], m[2], meta, user.login, pr.state === 'closed' ? 'pr_close' : 'pr_open', cut(pr.title, 30));
    sendJSON(res, 200, { success: true, pull: pr });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/comments$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const meta = repoMetaData(m[1], m[2]);
    const list = readPRs(m[1], m[2]);
    const pr = list.find(p => p.number === parseInt(m[3], 10));
    if (!pr) return sendJSON(res, 404, { success: false, error: 'PR 不存在' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const text = String(d.body || '').trim().slice(0, 50000);
    if (!text) return sendJSON(res, 400, { success: false, error: '评论不能为空' });
    pr.comments.push({ author: user.login, authorName: user.name || user.login, body: text, createdAt: now() });
    pr.updatedAt = now();
    writePRs(m[1], m[2], list);
    pushEvt(m[1], m[2], meta, user.login, 'pr_cmt', cut(text, 30));
    sendJSON(res, 200, { success: true, message: '已评论' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/pulls\/(\d+)\/merge$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有合并该 PR 的权限' });
    const list = readPRs(m[1], m[2]);
    const pr = list.find(p => p.number === parseInt(m[3], 10));
    if (!pr) return sendJSON(res, 404, { success: false, error: 'PR 不存在' });
    if (pr.state !== 'open') return sendJSON(res, 400, { success: false, error: '该 PR 已关闭或已合并' });
    try {
      await mergePRBranch(m[1], m[2], pr);
      pr.state = 'merged'; pr.mergedAt = now(); pr.mergedBy = user.login; pr.updatedAt = now();
      writePRs(m[1], m[2], list);
      pushEvt(m[1], m[2], meta, user.login, 'pr_merge', cut(pr.title, 30));
      sendJSON(res, 200, { success: true, message: '已合并' });
    } catch (e) {
      sendJSON(res, 400, { success: false, error: e.message });
    }
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/tags$/);
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1]) return sendJSON(res, 403, { success: false, error: '只能操作自己的仓库' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const body = await readBody(req, 1 * 1024 * 1024);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const name = String(d.name || '').trim().replace(/\s+/g, '-');
    if (!/^[a-zA-Z0-9._\-\/]+$/.test(name)) return sendJSON(res, 400, { success: false, error: '标签名不合法' });
    const r = await git(dir, ['tag', name, d.ref || 'HEAD']);
    if (r.code !== 0) return sendJSON(res, 400, { success: false, error: r.stderr.trim() || '创建标签失败' });
    sendJSON(res, 200, { success: true, name });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/tags\/([^/]+)$/);
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    if (owner !== m[1]) return sendJSON(res, 403, { success: false, error: '只能操作自己的仓库' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const name = decodeURIComponent(m[3]);
    const r = await git(dir, ['tag', '-d', name]);
    if (r.code !== 0) return sendJSON(res, 400, { success: false, error: r.stderr.trim() || '删除标签失败' });
    const list = readReleases(m[1], m[2]);
    const kept = [];
    for (const rel of list) {
      if (rel.tag === name) {
        try { fs.rmSync(path.join(DATA_DIR, 'releases', m[1], m[2], rel.id), { recursive: true, force: true }); } catch (e) {}
      } else kept.push(rel);
    }
    writeReleases(m[1], m[2], kept);
    sendJSON(res, 200, { success: true, message: '已删除标签' });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/releases$/);
  if (m && req.method === 'GET') {
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (meta.visibility === 'private' && owner !== m[1]) return sendJSON(res, 403, { success: false, error: '私有仓库' });
    const list = readReleases(m[1], m[2]);
    list.sort((a, b) => b.createdAt - a.createdAt);
    sendJSON(res, 200, {
      success: true,
      releases: list.map(x => ({ id: x.id, tag: x.tag, name: x.name, body: x.body, author: x.author, authorName: x.authorName, createdAt: x.createdAt, assets: (x.assets || []).map(a => ({ name: a.name, size: a.size })) })),
      tags: await listTags(dir)
    });
    return;
  }
  if (m && req.method === 'POST') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const dir = repoDir(m[1], m[2]);
    if (!dir || !fs.existsSync(dir)) return sendJSON(res, 404, { success: false, error: '仓库不存在' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const body = await readBody(req, MAX_BODY);
    let d;
    try { d = JSON.parse(body.toString('utf-8')); } catch (e) { return sendJSON(res, 400, { success: false, error: '参数错误' }); }
    const tag = String(d.tag || '').trim().slice(0, 100);
    if (!tag) return sendJSON(res, 400, { success: false, error: '标签名不能为空' });
    const tags = await listTags(dir);
    if (!tags.some(t => t.name === tag)) {
      const r = await git(dir, ['tag', tag, d.target || 'HEAD']);
      if (r.code !== 0) return sendJSON(res, 400, { success: false, error: '打标签失败: ' + (r.stderr.trim() || '分支或提交不存在') });
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const assets = [];
    if (Array.isArray(d.assets)) {
      const base = path.join(DATA_DIR, 'releases', m[1], m[2], id);
      fs.mkdirSync(base, { recursive: true });
      for (const a of d.assets) {
        const name = String(a.name || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 100);
        if (!name || a.data == null) continue;
        const data = Buffer.from(String(a.data), 'base64');
        fs.writeFileSync(path.join(base, name), data);
        assets.push({ name, size: data.length });
      }
    }
    const list = readReleases(m[1], m[2]);
    list.push({ id, tag, name: String(d.name || tag).slice(0, 200), body: String(d.body || '').slice(0, 50000), author: user.login, authorName: user.name || user.login, createdAt: now(), assets });
    writeReleases(m[1], m[2], list);
    pushEvt(m[1], m[2], meta, user.login, 'release_new', cut(String(d.name || tag), 30));
    sendJSON(res, 200, { success: true, id, tag });
    return;
  }

  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/releases\/([^/]+)$/);
  if (m && req.method === 'DELETE') {
    if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
    const meta = repoMetaData(m[1], m[2]);
    if (!canW(m[1], meta, user)) return sendJSON(res, 403, { success: false, error: '没有该仓库的写权限' });
    const list = readReleases(m[1], m[2]);
    const idx = list.findIndex(x => x.id === m[3]);
    if (idx === -1) return sendJSON(res, 404, { success: false, error: 'Release 不存在' });
    const [rel] = list.splice(idx, 1);
    writeReleases(m[1], m[2], list);
    try { fs.rmSync(path.join(DATA_DIR, 'releases', m[1], m[2], rel.id), { recursive: true, force: true }); } catch (e) {}
    sendJSON(res, 200, { success: true, message: '已删除' });
    return;
  }
  m = pathname.match(/^\/api\/repos\/([^/]+)\/([^/]+)\/releases\/([^/]+)\/assets\/(.+)$/);
  if (m && req.method === 'GET') {
    const list = readReleases(m[1], m[2]);
    const rel = list.find(x => x.id === m[3]);
    if (!rel) return sendJSON(res, 404, { success: false, error: 'Release 不存在' });
    const name = m[4];
    const file = path.join(DATA_DIR, 'releases', m[1], m[2], rel.id, name);
    if (!fs.existsSync(file)) return sendJSON(res, 404, { success: false, error: '附件不存在' });
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': 'attachment; filename="' + name.replace(/"/g, '') + '"'
    });
    fs.createReadStream(file).pipe(res);
    return;
  }
}

ensureDirs();
server.listen(PORT, () => {
  console.log('[git] 代码托管后端已启动: http://127.0.0.1:' + PORT);
  console.log('[git] git-http-backend: ' + GIT_BACKEND);
  console.log('[git] 仓库根目录: ' + REPO_ROOT);
  console.log('[git] GIT_BASE: ' + GIT_BASE);
});
