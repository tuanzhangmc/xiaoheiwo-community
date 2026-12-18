#!/usr/bin/env node
/* Gitmkc 创作平台后端 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
let nodemailer = null;
try { nodemailer = require('nodemailer'); } catch (e) { /* 未安装则邮件通道不可用 */ }

const PORT = parseInt(process.env.GITMKC_PORT || '8090', 10);

// 邮件（验证码发送；SMTP 支持环境变量覆盖，默认沿用项目现有阿里云邮箱）
const SMTP_HOST = process.env.SMTP_HOST || 'smtpdm.aliyun.com';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '25', 10);
const SMTP_SECURE = process.env.SMTP_SECURE === 'true';
const SMTP_USER = process.env.SMTP_USER || 'lxhct@umrc.cn';
const SMTP_PASS = process.env.SMTP_PASS || '5D7ugrCeM64NjsTu6Fi';
let mailer = null;
try {
  mailer = nodemailer ? nodemailer.createTransport({ host: SMTP_HOST, port: SMTP_PORT, secure: SMTP_SECURE, auth: { user: SMTP_USER, pass: SMTP_PASS } }) : null;
} catch (e) { mailer = null; }
// 调试开关：开启时发送验证码接口直接在响应中返回验证码（仅限测试环境，生产勿开）
const DEV_MAIL_ECHO = process.env.DEV_MAIL_ECHO === '1';

// 验证码（邮箱/手机）：key = mail:xx / phone:xx → { code, at, tries }
const CODE_TTL = 10 * 60 * 1000;      // 10 分钟有效
const CODE_RESEND = 60 * 1000;        // 60 秒后才能重发
const CODE_TRIES_MAX = 5;             // 最多尝试 5 次
const CODES = new Map();

// 短信通道（需短信服务商凭据；未配置时手机验证码不可用）
const SMS_ALI_ACCESS_KEY = process.env.SMS_ALI_ACCESS_KEY || '';
const SMS_ALI_ACCESS_SECRET = process.env.SMS_ALI_ACCESS_SECRET || '';
const SMS_ALI_SIGN = process.env.SMS_ALI_SIGN || '';
const SMS_ALI_TEMPLATE = process.env.SMS_ALI_TEMPLATE || '';
const SMS_ENABLED = !!(SMS_ALI_ACCESS_KEY && SMS_ALI_ACCESS_SECRET && SMS_ALI_SIGN && SMS_ALI_TEMPLATE);

// 站内通知 / 全域公告的邮件推送（发到用户注册或绑定的邮箱）
const PUBLIC_ORIGIN = process.env.GITMKC_PUBLIC_ORIGIN || 'https://xiaoheiwo.cn'; // 邮件里链接用的公开域名
const MAIL_GAP_MS = 800;        // 两封邮件之间的间隔，避免 SMTP 被限流
const MAIL_DAILY_MAX = 30;      // 每人每天最多收到的通知邮件数，超出只留站内通知

// 站点根（htdocs）
const SITE_ROOT = path.resolve(__dirname, '..');
// 数据目录（作品元数据 + 文件），与服务器结构一致：htdocs/gitmkc-data
const DATA_DIR = path.join(SITE_ROOT, 'gitmkc-data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const COVER_DIR = path.join(DATA_DIR, 'covers');
// 个人主页头像 / 横幅（本地上传图片）
const AVATAR_DIR = path.join(DATA_DIR, 'avatars');
const BANNER_DIR = path.join(DATA_DIR, 'banners');
const WORKS_FILE = path.join(DATA_DIR, 'works.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
// 用户公开资料（个人主页），key = login 小写
const USERS_FILE = path.join(DATA_DIR, 'users.json');
// 本地账号（独立注册登录），key = login 小写
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
// SQLite 数据库（little SQL，替代 JSON 存储，完全本地独立）
const DB_FILE = path.join(DATA_DIR, 'gitmkc.db');
const DB_TABLES = { accounts: 'accounts', users: 'users', sessions: 'sessions', works: 'works', notifications: 'notifications', banners: 'banners', notices: 'notices', cfg: 'cfg', cmts: 'cmts' };

// 本站地址（开发 = 本机；部署后由 Apache 反代到 https://xiaoheiwo.cn/gitmkc/api/）
// 账号体系独立（本地账号 / GitHub / Gitee），并支持妖灵通行证 SSO 单向接入（见下方 PASS_BASE）
const SITE_BASE = process.env.GITMKC_SITE_BASE || 'http://127.0.0.1:8090';

const SESSION_TTL = 30 * 24 * 60 * 60 * 1000; // 30 天

// GitHub OAuth（可选；未配置 GITHUB_CLIENT_ID/SECRET 时 GitHub 登录/绑定入口不可用）
const GITHUB_CLIENT_ID = process.env.GITHUB_CLIENT_ID || '';
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const GITHUB_REDIRECT_URI = `${SITE_BASE}/api/auth/github/callback`;

// Gitee OAuth（可选；未配置 GITEE_CLIENT_ID/SECRET 时 Gitee 登录/绑定入口不可用）
const GITEE_CLIENT_ID = process.env.GITEE_CLIENT_ID || '';
const GITEE_CLIENT_SECRET = process.env.GITEE_CLIENT_SECRET || '';
const GITEE_REDIRECT_URI = `${SITE_BASE}/api/auth/gitee/callback`;

// 妖灵通行证 SSO（妖灵社区 / 小黑窝统一账号；PASS_BASE 由 systemd 注入，指向通行证服务）
const PASS_BASE = (process.env.PASS_BASE || 'http://127.0.0.1:8082') + '/api/yaoLing';
const PASS_PUBLIC_BASE = process.env.PASS_PUBLIC_BASE || 'https://xiaoheiwo.cn/api/yaoLing';
const YAOLING_CLIENT_ID = process.env.YAOLING_CLIENT_ID || 'gitmkc';
const YAOLING_CLIENT_SECRET = process.env.YAOLING_CLIENT_SECRET || 'gitmkc_sso_secret_2026';
const YAOLING_REDIRECT_URI = `${SITE_BASE}/api/auth/callback`;

// 代码托管服务（8091）内部建仓接口
const GIT_SERVICE = process.env.GITMKC_GIT_BASE_API || 'http://127.0.0.1:8091';
const GIT_INTERNAL_SECRET = process.env.GITMKC_INTERNAL_SECRET || 'gitmkc_internal_2026';

// 作品分类
const CATEGORIES = ['工具', '小游戏', '模组', '小程序', '其他'];

// 管理员账号（登录名，逗号分隔，可用环境变量覆盖；cfg.adm 中的可后台增删，root=tuanzhangmc 永远在列）
const ADMINS = (process.env.GITMKC_ADMINS || 'tuanzhangmc').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

function ensureDirs() {
  [DATA_DIR, UPLOAD_DIR, COVER_DIR, AVATAR_DIR, BANNER_DIR].forEach(d => {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  });
}

function readJSON(file, def) {
  try {
    if (!fs.existsSync(file)) return def;
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {
    console.error(`[gitmkc] 读取失败 ${file}:`, e.message);
    return def;
  }
}

function writeJSON(file, data) {
  try {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, file);
  } catch (e) {
    console.error(`[gitmkc] 写入失败 ${file}:`, e.message);
  }
}

// ============ SQLite 数据层（little SQL，本地独立存储） ============
// 结构：每表 (key TEXT PRIMARY KEY, data TEXT)，key → 对象 JSON，与 JSON 版语义一致
let db = null;
function initDb() {
  try {
    db = new (require('better-sqlite3'))(DB_FILE);
    db.pragma('journal_mode = WAL');
    for (const t of Object.values(DB_TABLES)) {
      db.exec(`CREATE TABLE IF NOT EXISTS ${t} (key TEXT PRIMARY KEY, data TEXT NOT NULL)`);
    }
    console.log(`[gitmkc] SQLite 就绪 (${DB_FILE})`);
  } catch (e) {
    console.error('[gitmkc] SQLite 初始化失败:', e.message);
    process.exit(1);
  }
}
function dbReadAll(table) {
  const out = {};
  try {
    for (const row of db.prepare('SELECT key, data FROM ' + table).iterate()) {
      try { out[row.key] = JSON.parse(row.data); } catch (e) {}
    }
  } catch (e) { console.error('[gitmkc] dbReadAll 失败:', e.message); }
  return out;
}
function dbWriteAll(table, obj) {
  try {
    const del = db.prepare('DELETE FROM ' + table);
    const ins = db.prepare('INSERT INTO ' + table + ' (key, data) VALUES (?, ?)');
    db.transaction(() => {
      del.run();
      for (const [k, v] of Object.entries(obj)) ins.run(k, JSON.stringify(v));
    })();
  } catch (e) { console.error('[gitmkc] dbWriteAll 失败:', e.message); }
}

function readWorks() {
  const obj = dbReadAll(DB_TABLES.works);
  for (const k of Object.keys(obj)) {
    const w = obj[k];
    if (w && typeof w === 'object') w.stats = Object.assign({ views: 0, likes: 0, downloads: 0 }, w.stats || {});
  }
  return obj;
} // { workId: work }
function writeWorks(w) { dbWriteAll(DB_TABLES.works, w); }
function readSessions() { return dbReadAll(DB_TABLES.sessions); }
function writeSessions(s) { dbWriteAll(DB_TABLES.sessions, s); syncSessionsFile(s); }
// git 服务(8091)仍以 sessions.json 校验 SSO 会话，每次变更同步镜像，避免两边登录态脱节
function syncSessionsFile(sessions) {
  try {
    const tmp = SESSIONS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(sessions || {}, null, 2), 'utf-8');
    fs.renameSync(tmp, SESSIONS_FILE);
  } catch (e) { console.error('[gitmkc] 同步 sessions.json 失败:', e.message); }
}
function readUsers() { return dbReadAll(DB_TABLES.users); }
function writeUsers(u) { dbWriteAll(DB_TABLES.users, u); }
function readAccounts() { return dbReadAll(DB_TABLES.accounts); }
function writeAccounts(a) { dbWriteAll(DB_TABLES.accounts, a); }

// ============ 站点配置（cfg 表：一条 key 一个配置对象） ============
function readCfg() { return dbReadAll(DB_TABLES.cfg); }
function writeCfg(c) { dbWriteAll(DB_TABLES.cfg, c); }
function getCfg(key, def) {
  const c = readCfg();
  return c[key] === undefined ? def : c[key];
}
function setCfg(key, val) {
  const c = readCfg();
  c[key] = val;
  writeCfg(c);
}

// ============ 管理员 / 封禁 ============
// root(tuanzhangmc) 系统级，不可被封闭/降级；其余管理员名单存 cfg.adm，新增需 root 批准（cfg.admreq）
const SYS_ROOT = 'tuanzhangmc';
function adminList() {
  const list = ADMINS.concat(getCfg('adm', []));
  const out = [];
  for (const s of list) {
    const l = String(s || '').toLowerCase();
    if (l && !out.includes(l)) out.push(l);
  }
  if (!out.includes(SYS_ROOT)) out.unshift(SYS_ROOT);
  return out;
}
function isAdmin(user) { return !!(user && adminList().includes(String(user.login || '').toLowerCase())); }
function banInfo(login) {
  const ban = getCfg('ban', {});
  return ban[String(login || '').toLowerCase()] || null;
}
function isBanned(login) { return !!banInfo(login); }

// ============ 等级（B站风简化版：经验值 → Lv0~6） ============
const LV_TAB = [0, 50, 150, 300, 600, 1000, 2000];
// 经验规则：登录/每日活跃+3（同天一次）、发布作品+20、评论+2、作品获赞+1、作品被评论+2
function lvInfo(exp) {
  exp = Number(exp) || 0;
  let lv = 0;
  for (let i = 0; i < LV_TAB.length; i++) if (exp >= LV_TAB[i]) lv = i;
  const next = lv + 1 < LV_TAB.length ? LV_TAB[lv + 1] : null;
  return {
    lv, exp, cur: exp - LV_TAB[lv],
    need: next ? next - exp : 0,
    next,
    pct: next ? Math.min(100, Math.round((exp - LV_TAB[lv]) * 100 / (next - LV_TAB[lv]))) : 100
  };
}
function saveExp(login, exp) {
  const users = readUsers();
  const key = String(login || '').toLowerCase();
  if (!key) return;
  const p = users[key] || { login, name: login, joinedAt: now() };
  p.exp = Math.max(0, Number(exp) || 0);
  p.updatedAt = now();
  users[key] = p;
  writeUsers(users);
}
function addExp(login, n) {
  const key = String(login || '').toLowerCase();
  if (!key) return;
  const users = readUsers();
  const p = users[key] || { login, name: login, joinedAt: now() };
  p.exp = Math.max(0, (Number(p.exp) || 0) + (Number(n) || 0));
  p.updatedAt = now();
  users[key] = p;
  writeUsers(users);
}
function loginBonus(login) {
  // 每日活跃：同一天只加一次（东八区日期）
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  const day = d.toISOString().slice(0, 10);
  const key = String(login || '').toLowerCase();
  if (!key) return;
  const users = readUsers();
  const p = users[key] || { login, name: login, joinedAt: now() };
  if (p.lvDay === day) return;
  p.exp = (Number(p.exp) || 0) + 3;
  p.lvDay = day;
  users[key] = p;
  writeUsers(users);
}

// ============ 轮播图 / 全域公告 / 作品评论（新表） ============
function readBanners() { return dbReadAll(DB_TABLES.banners); }   // key=id → {id,img,link,title,on,ord}
function writeBanners(b) { dbWriteAll(DB_TABLES.banners, b); }
function readNotices() { return dbReadAll(DB_TABLES.notices); }   // key=id → {id,text,link,on,at}
function writeNotices(n) { dbWriteAll(DB_TABLES.notices, n); }
function readCmts() { return dbReadAll(DB_TABLES.cmts); }         // key=id → {id,wid,login,name,text,at,hidden}
function writeCmts(c) { dbWriteAll(DB_TABLES.cmts, c); }
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function cmtCountMap() {
  const m = {};
  for (const c of Object.values(readCmts())) {
    if (!c.hidden) m[c.wid] = (m[c.wid] || 0) + 1;
  }
  return m;
}

// ============ 关怀提醒：节假日（含农历） + 时间段词 ============
// 农历：1900-2100 年数据表 + 公历→农历换算（春节等需按农历算）
const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2, // 1900-1909
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x1ada2, 0x095b0, 0x14977, // 1910-1919
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970, // 1920-1929
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950, // 1930-1939
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557, // 1940-1949
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0, // 1950-1959
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0, // 1960-1969
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6, // 1970-1979
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570, // 1980-1989
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0, // 1990-1999
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5, // 2000-2009
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930, // 2010-2019
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530, // 2020-2029
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45, // 2030-2039
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0, // 2040-2049
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0, // 2050-2059
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4, // 2060-2069
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0, // 2070-2079
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160, // 2080-2089
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252, // 2090-2099
  0x0d520                                                                                        // 2100
];
function lunYearDays(y) { let s = 348; for (let i = 0x8000; i > 0x8; i >>= 1) s += (LUNAR_INFO[y - 1900] & i) ? 1 : 0; return s + lunLeapDays(y); }
function lunLeapMonth(y) { return LUNAR_INFO[y - 1900] & 0xf; }
function lunLeapDays(y) { return lunLeapMonth(y) ? ((LUNAR_INFO[y - 1900] & 0x10000) ? 30 : 29) : 0; }
function lunMonthDays(y, m) { return (LUNAR_INFO[y - 1900] & (0x10000 >> m)) ? 30 : 29; }
// 公历 → 农历 {y, m(1-12), d, leap}
function solar2Lunar(sy, sm, sd) {
  if (sy < 1900 || sy > 2100) return null;
  let offset = Math.floor((Date.UTC(sy, sm - 1, sd) - Date.UTC(1900, 0, 31)) / 86400000);
  let i = 1900, temp = 0;
  for (; i < 2101 && offset > 0; i++) { temp = lunYearDays(i); offset -= temp; }
  if (offset < 0) { offset += temp; i--; }
  const year = i;
  const leap = lunLeapMonth(year);
  let isAdd = false;
  let j = 1;
  for (; j < 13 && offset > 0; j++) {
    if (leap > 0 && j === leap + 1 && !isAdd) { j--; isAdd = true; temp = lunLeapDays(year); }
    else temp = lunMonthDays(year, j);
    if (isAdd && j === leap + 1) isAdd = false;
    offset -= temp;
  }
  if (offset === 0 && leap > 0 && j === leap + 1) {
    if (isAdd) isAdd = false;
    else { isAdd = true; j--; }
  }
  if (offset < 0) { offset += temp; j--; }
  return { y: year, m: j, d: offset + 1, leap: isAdd };
}

// 内置节日（lun=true 走农历）：公历节日 + 传统农历节日
const FEST_DEFS = [
  { k: 'yy', n: '元旦', m: 1, d: 1, lun: false, txt: '元旦快乐，新的一年继续加油，多多发布好作品' },
  { k: 'fn', n: '妇女节', m: 3, d: 8, lun: false, txt: '今天是妇女节，向身边的她道一声辛苦了' },
  { k: 'ld', n: '劳动节', m: 5, d: 1, lun: false, txt: '劳动节快乐，忙碌之余也别忘了好好休息' },
  { k: 'qn', n: '青年节', m: 5, d: 4, lun: false, txt: '今天是青年节，愿你永远年轻，永远热泪盈眶' },
  { k: 'er', n: '儿童节', m: 6, d: 1, lun: false, txt: '儿童节快乐，愿你出走半生，归来仍是少年' },
  { k: 'jj', n: '建军节', m: 8, d: 1, lun: false, txt: '今天是个特殊的日子——8月1日建军节，致敬最可爱的人' },
  { k: 'js', n: '教师节', m: 9, d: 10, lun: false, txt: '教师节到了，感念师恩，向每一位老师致敬' },
  { k: 'gq', n: '国庆节', m: 10, d: 1, lun: false, txt: '国庆快乐，祝福祖国繁荣昌盛，假期愉快' },
  { k: 'cj', n: '春节', lm: 1, ld: 1, lun: true, txt: '春节快乐！祝你在新的一年万事顺遂，作品多多' },
  { k: 'yx', n: '元宵节', lm: 1, ld: 15, lun: true, txt: '元宵节快乐，团团圆圆，甜甜蜜蜜' },
  { k: 'dw', n: '端午节', lm: 5, ld: 5, lun: true, txt: '端午安康，记得吃粽子哦' },
  { k: 'qx', n: '七夕', lm: 7, ld: 7, lun: true, txt: '七夕快乐，愿有情人终成眷属' },
  { k: 'zq', n: '中秋节', lm: 8, ld: 15, lun: true, txt: '中秋快乐，月圆人团圆，记得吃月饼' },
  { k: 'cy', n: '重阳节', lm: 9, ld: 9, lun: true, txt: '重阳节安康，登高望远，记得陪陪长辈' },
  { k: 'lb', n: '腊八节', lm: 12, ld: 8, lun: true, txt: '腊八节快乐，喝碗热粥暖暖胃' }
];
// 默认时间段提醒（后台可增删改词；h/m=开始，h2/m2=结束，结束早于开始视为跨零点到次日）
const DEF_SLOTS = [
  { h: 7, m: 30, h2: 9, m2: 0, txt: '早上好，新的一天也要元气满满哦', on: 1 },
  { h: 11, m: 30, h2: 13, m2: 0, txt: '中午啦，忙归忙，记得按时吃饭', on: 1 },
  { h: 14, m: 0, h2: 16, m2: 0, txt: '午后容易犯困，起来活动一下肩颈', on: 1 },
  { h: 17, m: 30, h2: 19, m2: 30, txt: '傍晚好，今天辛苦啦，准备吃晚饭吧', on: 1 },
  { h: 22, m: 0, h2: 23, m2: 59, txt: '夜深了，注意休息，别熬夜太晚', on: 1 }
];
function careCfg() {
  const g = getCfg('gx', null);
  const on = g ? (g.on !== 0 ? 1 : 0) : 1;
  const raw = g && Array.isArray(g.slots) && g.slots.length ? g.slots : DEF_SLOTS;
  // 统一补全时间段起止；老数据只有开始点则按 1 小时窗
  const slots = [];
  for (const s of raw) {
    const h = parseInt(s.h, 10);
    const m = parseInt(s.m, 10);
    if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) continue;
    let h2 = parseInt(s.h2, 10);
    let m2 = parseInt(s.m2, 10);
    if (isNaN(h2) || h2 < 0 || h2 > 23 || isNaN(m2) || m2 < 0 || m2 > 59) {
      const em = (h * 60 + m + 60) % 1440;
      h2 = Math.floor(em / 60);
      m2 = em % 60;
    }
    slots.push({ h, m, h2, m2, txt: String(s.txt || ''), on: s.on === 0 ? 0 : 1 });
  }
  const fest = (g && g.fest) || {};
  return { on, slots, fest };
}
// 合并内置节日 + 后台覆盖（改词/关单个）
function festFull() {
  const cfg = careCfg();
  return FEST_DEFS.map(f => {
    const o = cfg.fest[f.k] || {};
    return {
      k: f.k, n: f.n, lun: f.lun, m: f.m, d: f.d, lm: f.lm, ld: f.ld,
      txt: o.txt || f.txt, on: o.on === undefined ? 1 : (o.on !== 0 ? 1 : 0)
    };
  });
}
// 当天命中哪些节日（东八区），除夕用“明天是春节”判定
function festToday() {
  const t = new Date(Date.now() + 8 * 3600 * 1000);
  const y = t.getUTCFullYear(), mo = t.getUTCMonth() + 1, d = t.getUTCDate();
  const hit = [];
  const all = festFull();
  for (const f of all) {
    if (!f.on) continue;
    if (f.lun) {
      const L = solar2Lunar(y, mo, d);
      if (L && L.m === f.lm && L.d === f.ld) hit.push(f);
    } else if (f.m === mo && f.d === d) {
      hit.push(f);
    }
  }
  // 除夕：明天即春节（正月初一）
  const tom = new Date(Date.UTC(y, mo - 1, d) + 86400000);
  const tl = solar2Lunar(tom.getUTCFullYear(), tom.getUTCMonth() + 1, tom.getUTCDate());
  if (tl && tl.m === 1 && tl.d === 1) {
    const o = careCfg().fest.cx || {};
    hit.push({ k: 'cx', n: '除夕', txt: o.txt || '除夕到，辞旧迎新，祝你和家人新年快乐', on: o.on === undefined ? 1 : o.on });
  }
  return hit;
}

// ============ 站内通知 ============
// 表结构同其他：key = 通知 id，data = { id, to(login 小写), text, link, at, read }
function readNotifications() { return dbReadAll(DB_TABLES.notifications); }
function writeNotifications(n) { dbWriteAll(DB_TABLES.notifications, n); }
function notifyUser(login, text, link) {
  try {
    const all = readNotifications();
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    all[id] = { id, to: String(login).toLowerCase(), text, link: link || '', at: now(), read: false };
    writeNotifications(all);
    pushNotifyMail(login, [text], link);
    return true;
  } catch (e) {
    console.error('[gitmkc] notify 写入失败:', e.message);
    return false;
  }
}

// ============ 通知 / 公告的邮件推送 ============
// 收件邮箱：优先注册或绑定的邮箱；用户在个人主页关掉「接收邮件通知」后不再推送
function mailTargetOf(login) {
  const k = String(login || '').toLowerCase();
  if (!k) return '';
  const p = readUsers()[k];
  if (p && p.mailNotify === false) return '';
  const a = readAccounts()[k];
  const email = String((a && a.email) || (p && p.email) || '').trim();
  return validEmail(email) ? email : '';
}

// 通知里的 link 多为站内绝对路径（/gitmkc/xxx），补成公开域名供邮件点击
function mailUrl(link) {
  const l = String(link || '').trim();
  if (/^https?:\/\//i.test(l)) return l;
  if (l.charAt(0) === '/') return PUBLIC_ORIGIN + l;
  return PUBLIC_ORIGIN + '/gitmkc/';
}

// 邮件推送：日志里给收件地址打码，避免邮箱明文进系统日志
function maskMail(email) {
  const s = String(email || '');
  const at = s.lastIndexOf('@');
  if (at <= 0) return '***';
  return s.charAt(0) + '***' + s.slice(at);
}

function mailHtml(lines, url) {
  const body = lines.map(t => '<p style="margin:0 0 10px;line-height:1.75;color:#2b332e;font-size:14px;">' + escapeHtml(t) + '</p>').join('');
  const btn = url
    ? '<p style="margin:20px 0 0;"><a href="' + escapeHtml(url) + '" style="display:inline-block;padding:9px 20px;border-radius:8px;background:#0ea471;color:#ffffff;text-decoration:none;font-size:14px;">查看详情</a></p>'
    : '';
  return '<div style="max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8e4;border-radius:12px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;">' +
    '<div style="font-size:16px;font-weight:600;color:#0ea471;padding-bottom:12px;border-bottom:1px solid #eef2ef;margin-bottom:16px;">Gitmkc 创作平台</div>' +
    body + btn +
    '<p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #eef2ef;font-size:12px;color:#8b958f;line-height:1.8;">本邮件由系统自动发送，请勿直接回复。<br>不想收到邮件通知？到「个人主页 → 登录设置」关闭「接收邮件通知」。</p>' +
    '</div>';
}

// 发信队列：串行 + 间隔发送，避免把 SMTP 打爆
const mailJobs = [];
const mailSentStat = new Map(); // login -> { day, n }
let mailPumping = false;

function mailQuotaOk(login) {
  const k = String(login).toLowerCase();
  const day = new Date().toISOString().slice(0, 10);
  let c = mailSentStat.get(k);
  if (!c || c.day !== day) { c = { day, n: 0 }; mailSentStat.set(k, c); }
  if (c.n >= MAIL_DAILY_MAX) return false;
  c.n++;
  return true;
}

function pumpMail() {
  if (mailPumping) return;
  mailPumping = true;
  const step = () => {
    const job = mailJobs.shift();
    if (!job || !mailer) { mailPumping = false; return; }
    mailer.sendMail({
      from: `Gitmkc 创作平台 <${SMTP_USER}>`,
      to: job.to,
      subject: job.subject,
      text: job.lines.join('\n') + '\n\n' + job.url + '\n\n（不想收到邮件通知？到个人主页 → 登录设置 关闭）',
      html: mailHtml(job.lines, job.url)
    }).then(() => {
      console.log('[gitmkc] 通知邮件已发送 -> ' + maskMail(job.to) + ' | ' + job.subject + ' | ' + String(job.lines[0] || '').replace(/\s+/g, ' ').slice(0, 40) + ' | ' + job.url);
    }).catch(e => {
      console.error('[gitmkc] 通知邮件发送失败 -> ' + maskMail(job.to) + ' : ' + e.message);
    }).then(() => setTimeout(step, MAIL_GAP_MS));
  };
  step();
}

// 把通知/公告排进邮件队列（不阻塞请求；无邮箱或已关闭推送则跳过）
function queueNotifyMail(login, lines, link, subject) {
  try {
    if (!mailer) return false;
    const to = mailTargetOf(login);
    if (!to) return false;
    if (!mailQuotaOk(login)) return false;
    const url = mailUrl(link);
    mailJobs.push({
      to,
      url,
      lines: lines.slice(0, 20),
      subject: subject || ('【Gitmkc】' + String(lines[0] || '').replace(/\s+/g, ' ').slice(0, 40))
    });
    pumpMail();
    return true;
  } catch (e) {
    console.error('[gitmkc] 通知邮件入队失败:', e.message);
    return false;
  }
}

function pushNotifyMail(login, lines, link) { return queueNotifyMail(login, lines, link, ''); }

function listNotificationsFor(login, limit) {
  const key = String(login).toLowerCase();
  const all = readNotifications();
  const mine = Object.values(all).filter(n => String(n.to).toLowerCase() === key);
  const unread = mine.filter(n => !n.read).length;
  mine.sort((a, b) => (b.at || 0) - (a.at || 0));
  return { items: mine.slice(0, limit || 30), unread };
}
function markNotificationsRead(login, id) {
  const key = String(login).toLowerCase();
  const all = readNotifications();
  let changed = false;
  for (const n of Object.values(all)) {
    if (String(n.to).toLowerCase() !== key) continue;
    if (id && n.id !== id) continue;
    if (!n.read) { n.read = true; changed = true; }
  }
  if (changed) writeNotifications(all);
  return changed;
}
// 用户名打码显示（保留首尾，中间省略，避免明文暴露）
function maskName(login) {
  const s = String(login || '');
  if (s.length <= 2) return s.charAt(0) + '***';
  return s.charAt(0) + '***' + s.charAt(s.length - 1);
}

// ============ 本地账号（独立注册/登录） ============
// 密码使用 scrypt 加盐哈希，不存明文
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(String(pw), salt, 32).toString('hex');
}
function verifyPassword(pw, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 2) return false;
  try {
    const h = crypto.scryptSync(String(pw), parts[0], 32);
    return crypto.timingSafeEqual(h, Buffer.from(parts[1], 'hex'));
  } catch (e) {
    return false;
  }
}
// 用户名是否已被占用（本地账号 / 用户档案 / 作品作者）
function loginTaken(key) {
  if (readAccounts()[key]) return true;
  if (readUsers()[key]) return true;
  return Object.values(readWorks()).some(w => String(w.authorLogin || '').toLowerCase() === key);
}

// ============ GitHub OAuth（登录 + 绑定本地账号） ============
// 临时 state（防 CSRF），登录/绑定流程 10 分钟内有效
const GH_STATES = new Map();
function cleanGHStates() {
  const t = now();
  for (const [k, v] of GH_STATES) {
    if (t - v.at > 10 * 60 * 1000) GH_STATES.delete(k);
  }
}
function githubAuthorizeUrl(bind) {
  const state = genToken();
  GH_STATES.set(state, { bind: !!bind, at: now() });
  return `https://github.com/login/oauth/authorize?client_id=${GITHUB_CLIENT_ID}&redirect_uri=${encodeURIComponent(GITHUB_REDIRECT_URI)}&scope=user&state=${state}`;
}
// code 换 access_token 再取用户信息；失败返回 null
async function fetchGitHubUser(code) {
  const tRes = await fetchJSON('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ client_id: GITHUB_CLIENT_ID, client_secret: GITHUB_CLIENT_SECRET, code, redirect_uri: GITHUB_REDIRECT_URI })
  });
  const tData = JSON.parse(tRes.body || '{}');
  if (!tData.access_token) return null;
  const uRes = await fetchJSON('https://api.github.com/user', {
    headers: { 'Authorization': 'Bearer ' + tData.access_token, 'User-Agent': 'Gitmkc', 'Accept': 'application/vnd.github+json' }
  });
  return JSON.parse(uRes.body || '{}');
}
// 由 GitHub id 反查已绑定的本地账号
function findAccountByGithubId(gid) {
  const accounts = readAccounts();
  for (const a of Object.values(accounts)) {
    if (String(a.githubId || '') === String(gid)) return a;
  }
  return null;
}
// 生成未被占用的用户名（base 为初始名，suffix 用于冲突后缀）
function uniqueLogin(base, suffix) {
  const accounts = readAccounts();
  let login = base, i = 2;
  while (accounts[login] || readUsers()[login]) {
    login = base + '_' + suffix + i;
    i++;
    if (i > 20) { login = base + '_' + Math.random().toString(36).slice(2, 8); break; }
  }
  return login;
}
// GitHub 登录自动建号（用户名取 GitHub login，冲突加后缀）
function createAccountFromGitHub(gh, gid) {
  const accounts = readAccounts();
  let login = String(gh.login || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(login)) login = 'gh_' + gid.slice(0, 12);
  login = uniqueLogin(login, 'gh');
  const acc = {
    login,
    name: String(gh.name || gh.login || login).slice(0, 20),
    email: String(gh.email || '').slice(0, 80),
    avatarUrl: String(gh.avatar_url || gh.avatar || '').slice(0, 300), // 第三方头像兜底（本地上传优先）
    passHash: '', // 无密码，仅可通过 GitHub 登录
    createdAt: now(),
    githubId: String(gid),
    githubLogin: String(gh.login || '')
  };
  accounts[login] = acc;
  writeAccounts(accounts);
  return acc;
}

// ============ Gitee OAuth（登录 + 绑定本地账号） ============
// 临时 state（防 CSRF），与 GitHub 同机制
const GE_STATES = new Map();

// Gitee 换绑（bound_other 时「解绑旧账号并关联到当前账号」）
// 一次性关联凭证：授权失败页点按钮时签发，5 分钟有效，单次使用，且绑定发起账号防止被他人盗用
const CLAIM_TTL = 5 * 60 * 1000;
const CLAIM_REBIND_WINDOW = 24 * 60 * 60 * 1000; // 同一 Gitee 换绑冷却：24 小时内不可反复解绑/绑定
const CLAIM_TOKENS = new Map();
function cleanClaims() {
  const t = now();
  for (const [k, v] of CLAIM_TOKENS) if (t - v.at > CLAIM_TTL) CLAIM_TOKENS.delete(k);
}
function cleanGEStates() {
  const t = now();
  for (const [k, v] of GE_STATES) {
    if (t - v.at > 10 * 60 * 1000) GE_STATES.delete(k);
  }
}
function giteeAuthorizeUrl(bind) {
  const state = genToken();
  GE_STATES.set(state, { bind: !!bind, at: now() });
  return `https://gitee.com/oauth/authorize?client_id=${GITEE_CLIENT_ID}&redirect_uri=${encodeURIComponent(GITEE_REDIRECT_URI)}&response_type=code&state=${state}`;
}
// code 换 access_token 再取用户信息；失败返回 null
async function fetchGiteeUser(code) {
  const form = `grant_type=authorization_code&code=${encodeURIComponent(code)}&client_id=${GITEE_CLIENT_ID}&redirect_uri=${encodeURIComponent(GITEE_REDIRECT_URI)}&client_secret=${GITEE_CLIENT_SECRET}`;
  const tRes = await fetchJSON('https://gitee.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) },
    body: form
  });
  const tData = JSON.parse(tRes.body || '{}');
  if (!tData.access_token) return null;
  const uRes = await fetchJSON('https://gitee.com/api/v5/user?access_token=' + encodeURIComponent(tData.access_token), {
    headers: { 'User-Agent': 'Gitmkc' }
  });
  return JSON.parse(uRes.body || '{}');
}
// 由 Gitee id 反查已绑定的本地账号
function findAccountByGiteeId(gid) {
  const accounts = readAccounts();
  for (const a of Object.values(accounts)) {
    if (String(a.giteeId || '') === String(gid)) return a;
  }
  return null;
}
// Gitee 登录自动建号（用户名取 Gitee login，冲突加后缀）
function createAccountFromGitee(ge, gid) {
  const accounts = readAccounts();
  let login = String(ge.login || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(login)) login = 'ge_' + gid.slice(0, 12);
  login = uniqueLogin(login, 'ge');
  const acc = {
    login,
    name: String(ge.name || ge.login || login).slice(0, 20),
    email: String(ge.email || '').slice(0, 80),
    avatarUrl: String(ge.avatar_url || ge.avatar || '').slice(0, 300), // 第三方头像兜底（本地上传优先）
    passHash: '', // 无密码，仅可通过 Gitee 登录
    createdAt: now(),
    giteeId: String(gid),
    giteeLogin: String(ge.login || '')
  };
  accounts[login] = acc;
  writeAccounts(accounts);
  return acc;
}

// 认证登录成功后，把第三方最新昵称/头像同步到本地账号
// 头像仅作兜底展示：用户在平台上传过头像时，前端始终优先用上传文件
// 昵称只在「纯第三方建档、尚无本地密码」的账号上跟随第三方；已设密码的本地账号保留自己的昵称
function syncOAuthIdentity(acc, usr) {
  const accounts = readAccounts();
  const cur = accounts[String(acc.login).toLowerCase()];
  if (!cur) return acc;
  const oauthOnly = !cur.passHash; // 无本地密码 = 认证登录自动建档
  let changed = false;
  const n = String(usr.name || usr.login || cur.name || cur.login).slice(0, 20);
  const av = String(usr.avatar_url || usr.avatar || cur.avatarUrl || '').slice(0, 300);
  const em = String(usr.email || '').slice(0, 80);
  if (oauthOnly && cur.name !== n) { cur.name = n; changed = true; }
  if (av && (oauthOnly || !cur.avatarUrl) && cur.avatarUrl !== av) { cur.avatarUrl = av; changed = true; }
  if (em && !cur.email) { cur.email = em; changed = true; }
  if (changed) { cur.updatedAt = now(); writeAccounts(accounts); }
  return cur;
}

// ============ 妖灵通行证 SSO（妖灵社区统一账号） ============
// 通行证用户结构归一化：token 校验与 OAuth2 userinfo 字段名不同，此处抹平
function normYaoling(d) {
  if (!d) return null;
  const username = String(d.username || d.login || '').trim();
  if (!username) return null;
  return {
    username,
    nickname: String(d.nickname || d.name || username),
    avatar: String(d.avatar || d.avatar_url || ''),
    email: String(d.email || ''),
    userId: String(d.userId || d.id || '')
  };
}
// 用通行证令牌（浏览器 yaoling_token Cookie）校验身份
async function fetchYaolingByToken(token) {
  if (!token) return null;
  const r = await fetchJSON(PASS_BASE + '/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, site: 'gitmkc' })
  });
  const d = JSON.parse(r.body || '{}');
  return d && d.success ? normYaoling(d) : null;
}
// OAuth2 授权码换通行证身份（通行证未登录时走浏览器跳转授权）
async function fetchYaolingByCode(code) {
  const form = new URLSearchParams({
    grant_type: 'authorization_code', code,
    redirect_uri: YAOLING_REDIRECT_URI, client_id: YAOLING_CLIENT_ID, client_secret: YAOLING_CLIENT_SECRET
  }).toString();
  const tRes = await fetchJSON(PASS_BASE + '/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(form) },
    body: form
  });
  const tData = JSON.parse(tRes.body || '{}');
  if (!tData.access_token) return null;
  const uRes = await fetchJSON(PASS_BASE + '/oauth2/userinfo', { headers: { 'Authorization': 'Bearer ' + tData.access_token } });
  return normYaoling(JSON.parse(uRes.body || '{}'));
}
// 由通行证用户名反查已关联的本站账号
function findAccountByYaoling(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return null;
  for (const a of Object.values(readAccounts())) {
    if (String(a.yaolingUser || '').toLowerCase() === n) return a;
  }
  return null;
}
// 通行证身份 → 本站账号（同名视为同一人：直接关联；用户名被他人占用则另取用户名）
function ensureYaolingAccount(yl) {
  const uname = String(yl.username || '').trim();
  if (!uname) return null;
  const linked = findAccountByYaoling(uname);
  if (linked) return linked;
  const accounts = readAccounts();
  let base = uname.toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(base)) {
    const tail = String(yl.userId || '').replace(/\D/g, '').slice(-12) || genToken().slice(0, 10);
    base = 'yl' + tail;
  }
  let login = base;
  if (accounts[login]) {
    const same = accounts[login];
    if (!same.yaolingUser) { // 同名且未关联：视为同一人，直接绑定
      same.yaolingUser = uname;
      accounts[login] = same;
      writeAccounts(accounts);
      return accounts[login];
    }
    if (String(same.yaolingUser).toLowerCase() !== uname.toLowerCase()) login = uniqueLogin(base, 'yl');
    else return same;
  } else if (readUsers()[login]) {
    login = uniqueLogin(base, 'yl');
  }
  const acc = {
    login,
    name: String(yl.nickname || uname).slice(0, 20),
    email: String(yl.email || '').slice(0, 80),
    avatarUrl: String(yl.avatar || '').slice(0, 300),
    passHash: '', // 无本地密码，仅可通过通行证登录
    createdAt: now(),
    yaolingUser: uname
  };
  accounts[login] = acc;
  writeAccounts(accounts);
  return acc;
}
// 通行证身份登录本站：建档 / 同步昵称头像 / 封禁校验，返回会话用户
function yaolingSignIn(yl) {
  const acc = syncOAuthIdentity(ensureYaolingAccount(yl), {
    name: yl.nickname, avatar_url: yl.avatar, login: yl.username, email: yl.email
  });
  const reason = banInfo(acc.login);
  if (reason) return { banned: reason.reason || '违反平台规则' };
  const u = {
    id: 'local_' + String(acc.login).toLowerCase(),
    login: acc.login,
    name: acc.name || acc.login,
    email: acc.email || '',
    avatarUrl: acc.avatarUrl || ''
  };
  ensureUserProfile(u);
  loginBonus(u.login);
  return { user: u };
}
// 通行证 OAuth2 授权 state（防 CSRF），10 分钟有效
const YA_STATES = new Map();
function cleanYaStates() {
  const t = now();
  for (const [k, v] of YA_STATES) {
    if (t - v.at > 10 * 60 * 1000) YA_STATES.delete(k);
  }
}

function genCode() { return String(Math.floor(100000 + Math.random() * 900000)); }
function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e)); }
function validPhone(p) { return /^1[3-9]\d{9}$/.test(String(p)); }
function cleanCodes() {
  const t = now();
  for (const [k, v] of CODES) {
    if (t - v.at > CODE_TTL) CODES.delete(k);
  }
}
function codeKey(type, target) {
  return (type === 'phone' ? 'phone:' : 'mail:') + String(target).trim().toLowerCase();
}
// 发送邮箱验证码（成功返回 true）
function sendMailCode(email) {
  const code = genCode();
  const key = codeKey('mail', email);
  CODES.set(key, { code, at: now(), tries: 0 });
  if (DEV_MAIL_ECHO) return Promise.resolve({ ok: true, devCode: code });
  if (!mailer) { CODES.delete(key); return Promise.resolve({ ok: false, error: '邮件服务不可用' }); }
  return mailer.sendMail({
    from: `Gitmkc 创作平台 <${SMTP_USER}>`,
    to: email,
    subject: '【Gitmkc】登录验证码',
    text: `你的 Gitmkc 登录验证码是：${code}，10 分钟内有效。若非本人操作，请忽略本邮件。`
  }).then(() => ({ ok: true })).catch(e => { CODES.delete(key); return { ok: false, error: '邮件发送失败' }; });
}
// 发送手机验证码（需短信通道；未配置返回 false）
function sendSmsCode(phone) {
  const code = genCode();
  const key = codeKey('phone', phone);
  CODES.set(key, { code, at: now(), tries: 0 });
  if (DEV_MAIL_ECHO) return Promise.resolve({ ok: true, devCode: code });
  if (!SMS_ENABLED) { CODES.delete(key); return Promise.resolve({ ok: false, error: '短信通道未配置' }); }
  // 阿里云短信（Dysmsapi）签名调用
  return new Promise((resolve) => {
    const Timestamp = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const params = {
      AccessKeyId: SMS_ALI_ACCESS_KEY,
      Action: 'SendSms',
      Format: 'JSON',
      PhoneNumbers: phone,
      RegionId: 'cn-hangzhou',
      SignatureMethod: 'HMAC-SHA1',
      SignatureNonce: crypto.randomBytes(16).toString('hex'),
      SignatureVersion: '1.0',
      SignName: SMS_ALI_SIGN,
      TemplateCode: SMS_ALI_TEMPLATE,
      TemplateParam: JSON.stringify({ code }),
      Timestamp,
      Version: '2017-05-25'
    };
    const q = Object.keys(params).sort().map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    const strToSign = 'POST&%2F&' + encodeURIComponent(q);
    params.Signature = crypto.createHmac('sha1', SMS_ALI_ACCESS_SECRET + '&').update(strToSign).digest('base64');
    const body = new URLSearchParams(params).toString();
    http.request({ host: 'dysmsapi.aliyuncs.com', path: '/', method: 'POST', headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(body)
    } }, (res) => {
      let s = '';
      res.on('data', c => s += c);
      res.on('end', () => {
        try {
          const d = JSON.parse(s);
          resolve({ ok: d.Code === 'OK', error: d.Code === 'OK' ? '' : ('短信发送失败：' + (d.Message || d.Code)) });
        } catch (e) { resolve({ ok: false, error: '短信服务响应异常' }); }
      });
    }).on('error', () => { CODES.delete(key); resolve({ ok: false, error: '短信服务不可用' }); }).end(body);
  });
}
function findAccountByEmail(email) {
  const e = String(email).trim().toLowerCase();
  return Object.values(readAccounts()).find(a => String(a.email || '').trim().toLowerCase() === e) || null;
}
function findAccountByPhone(phone) {
  const p = String(phone).trim();
  return Object.values(readAccounts()).find(a => String(a.phone || '') === p) || null;
}
// 验证码登录自动建号
function createAccountFromMail(email, name) {
  const accounts = readAccounts();
  const prefix = String(email).split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
  const login = uniqueLogin(prefix || 'mail_user', 'm');
  const acc = {
    login,
    name: String(name || prefix || login).slice(0, 20),
    email: String(email).trim().toLowerCase(),
    phone: '',
    passHash: '',
    createdAt: now()
  };
  accounts[login] = acc;
  writeAccounts(accounts);
  return acc;
}
function createAccountFromPhone(phone, name) {
  const accounts = readAccounts();
  const login = uniqueLogin('m' + String(phone).slice(-6), 'p');
  const acc = {
    login,
    name: String(name || '用户' + String(phone).slice(-4)).slice(0, 20),
    email: '',
    phone: String(phone).trim(),
    passHash: '',
    createdAt: now()
  };
  accounts[login] = acc;
  writeAccounts(accounts);
  return acc;
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
  });
}

function sendHTML(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function genToken() {
  return crypto.randomBytes(24).toString('hex');
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > (limit || 50 * 1024 * 1024)) {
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

// 简易 multipart 解析（字段 + 单文件）
function parseMultipart(req, limit) {
  return new Promise(async (resolve, reject) => {
    try {
      const ct = req.headers['content-type'] || '';
      const m = ct.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
      if (!m) return reject(new Error('不是 multipart 请求'));
      const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
      const raw = await readBody(req, limit);
      const result = { fields: {}, file: null };
      // 按 boundary 切分
      let start = raw.indexOf(boundary);
      while (start !== -1) {
        const next = raw.indexOf(boundary, start + boundary.length);
        if (next === -1) break;
        const part = raw.subarray(start + boundary.length + 2, next - 2); // 去掉首尾 \r\n
        const headerEnd = part.indexOf('\r\n\r\n');
        if (headerEnd === -1) { start = next; continue; }
        const header = part.subarray(0, headerEnd).toString('utf-8');
        const content = part.subarray(headerEnd + 4);
        const nameMatch = header.match(/name="([^"]+)"/);
        const filenameMatch = header.match(/filename="([^"]+)"/);
        if (filenameMatch) {
          result.file = {
            fieldname: nameMatch ? nameMatch[1] : 'file',
            filename: filenameMatch[1],
            buffer: content,
            size: content.length
          };
        } else if (nameMatch) {
          result.fields[nameMatch[1]] = content.toString('utf-8').replace(/\r$/, '');
        }
        start = next;
      }
      resolve(result);
    } catch (e) {
      reject(e);
    }
  });
}

function now() { return Date.now(); }

function workId() {
  return Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

function safeName(name) {
  return path.basename(String(name || '')).replace(/[\\/:"*?<>|]/g, '_').slice(0, 80);
}

// 用户名 → 仓库 owner（仅保留安全字符）
function safeOwner(name) {
  const o = String(name || '').toLowerCase().replace(/[^a-z0-9_.-]/g, '-').replace(/^[-._]+|[-._]+$/g, '');
  return (o || 'user').slice(0, 39);
}

// 用户公开资料（个人主页）
function mediaUrl(key, kind, fname) {
  if (!fname) return '';
  const dir = kind === 'avatar' ? AVATAR_DIR : BANNER_DIR;
  const fp = path.join(dir, fname);
  const v = fs.existsSync(fp) ? Math.round(fs.statSync(fp).mtimeMs) : 0;
  return '/gitmkc/api/users/' + encodeURIComponent(key) + '/' + kind + '?v=' + v;
}

function ensureUserProfile(user) {
  const users = readUsers();
  const key = String(user.login || '').toLowerCase();
  if (!key) return null;
  if (!users[key]) {
    users[key] = {
      login: user.login,
      name: String(user.name || user.login).slice(0, 30),
      email: String(user.email || '').slice(0, 80),
      avatarUrl: String(user.avatarUrl || ''),
      bio: '',
      joinedAt: now(),
      updatedAt: now()
    };
    writeUsers(users);
  } else {
    // 同步最新的昵称/头像
    let changed = false;
    if (user.name && users[key].name !== user.name) { users[key].name = String(user.name).slice(0, 30); changed = true; }
    if (user.avatarUrl && users[key].avatarUrl !== user.avatarUrl) { users[key].avatarUrl = String(user.avatarUrl); changed = true; }
    if (changed) { users[key].updatedAt = now(); writeUsers(users); }
  }
  return users[key];
}

// 按 login（不区分大小写）取用户资料；查无资料但存在作品时用作品作者信息兜底建档
function findUser(login) {
  const users = readUsers();
  const key = String(login || '').toLowerCase();
  if (!key) return null;
  if (users[key]) return users[key];
  // 从作品作者反查（旧作品作者可能从未登录建档）
  const works = readWorks();
  for (const w of Object.values(works)) {
    if (String(w.authorLogin || '').toLowerCase() === key) {
      return ensureUserProfile({ login: w.authorLogin, name: w.authorName || w.authorLogin, email: '', avatarUrl: '' });
    }
  }
  return null;
}

// 聚合用户统计（作品 + 仓库）
async function collectUserStats(login) {
  const key = String(login || '').toLowerCase();
  const works = Object.values(readWorks()).filter(w => String(w.authorLogin || '').toLowerCase() === key);
  const stats = {
    works: works.length,
    worksHidden: works.filter(w => w.hidden).length,
    likes: works.reduce((s, w) => s + (w.stats.likes || 0), 0),
    downloads: works.reduce((s, w) => s + (w.stats.downloads || 0), 0),
    views: works.reduce((s, w) => s + (w.stats.views || 0), 0),
    repos: 0
  };
  try {
    const g = await fetchJSON(GIT_SERVICE + '/internal/repos', {
      method: 'GET', headers: { 'X-Internal-Secret': GIT_INTERNAL_SECRET }
    });
    const gData = JSON.parse(g.body || '{}');
    if (Array.isArray(gData.repos)) {
      stats.repos = gData.repos.filter(r => String(r.owner || '').toLowerCase() === key).length;
    }
  } catch (e) {}
  return stats;
}

function parsePluginMeta(buffer, filename) {
  // 尝试解析 .ctpark/.mlpack（JSON 清单），取 name/description/version 做作品信息
  try {
    const txt = buffer.toString('utf-8');
    if (txt.trim().startsWith('{')) {
      const j = JSON.parse(txt);
      return {
        name: String(j.name || '').slice(0, 60),
        description: String(j.description || '').slice(0, 200),
        version: String(j.version || '')
      };
    }
  } catch (e) { /* 非 JSON 文件，忽略 */ }
  return {};
}

// ============ 通用工具 ============
// 通用 JSON 请求（自动支持 http/https）
function fetchJSON(url, options) {
  const mod = String(url).startsWith('https:') ? https : http;
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = mod.request({
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      method: (options && options.method) || 'GET',
      headers: (options && options.headers) || {}
    }, r => resolve(r));
    req.on('error', reject);
    const body = options && options.body;
    if (body) req.write(body);
    req.end();
  }).then(async res => {
    let body = '';
    for await (const c of res) body += c;
    return { status: res.statusCode, body };
  });
}

function createSession(user) {
  const sessions = readSessions();
  const token = genToken();
  sessions[token] = {
    user,
    createdAt: now(),
    expiresAt: now() + SESSION_TTL
  };
  writeSessions(sessions);
  return token;
}

function getSession(token) {
  if (!token) return null;
  const sessions = readSessions();
  const s = sessions[token];
  if (!s) return null;
  if (s.expiresAt < now()) {
    delete sessions[token];
    writeSessions(sessions);
    return null;
  }
  return s.user;
}

function destroySession(token) {
  if (!token) return;
  const sessions = readSessions();
  if (sessions[token]) {
    delete sessions[token];
    writeSessions(sessions);
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
    const pathname = url.pathname;
    const cookie = req.headers.cookie || '';
    const sessionToken = (cookie.match(/(?:^|;\s*)gitmkc_session=([^;]+)/) || [])[1] || '';
    const user = getSession(sessionToken);
    // 封禁拦截：被封禁用户除退出/查看自己信息外一律 403（root/管理员不受此限）
    const banNow = user ? banInfo(user.login) : null;
    const banAllow = ['/api/auth/me', '/api/auth/logout', '/api/auth/providers'];
    if (banNow && !isAdmin(user) && !banAllow.includes(pathname)) {
      return sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (banNow.reason || '违反平台规则') });
    }

    if (pathname.startsWith('/api/works/file/')) {
      const id = pathname.slice('/api/works/file/'.length);
      const works = readWorks();
      const w = works[id];
      if (!w) return sendJSON(res, 404, { success: false, error: '作品不存在' });
      const filePath = path.join(UPLOAD_DIR, w.file);
      if (!fs.existsSync(filePath)) return sendJSON(res, 404, { success: false, error: '文件不存在' });
      const mime = w.file.endsWith('.zip') ? 'application/zip' :
                   w.file.endsWith('.mlpack') ? 'application/octet-stream' : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    if (pathname.startsWith('/api/works/cover/')) {
      const id = pathname.slice('/api/works/cover/'.length);
      const works = readWorks();
      const w = works[id];
      const coverFile = w && w.cover ? path.join(COVER_DIR, w.cover) : path.join(COVER_DIR, 'default.svg');
      if (!fs.existsSync(coverFile)) return sendJSON(res, 404, { success: false, error: '封面不存在' });
      const mime = coverFile.endsWith('.svg') ? 'image/svg+xml' :
                   coverFile.endsWith('.png') ? 'image/png' : 'image/jpeg';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(coverFile).pipe(res);
      return;
    }

    if (pathname.startsWith('/api/banners/img/')) {
      const fn = path.basename(pathname.slice('/api/banners/img/'.length));
      const fp = path.join(BANNER_DIR, fn);
      if (!fs.existsSync(fp)) return sendJSON(res, 404, { success: false, error: '图片不存在' });
      const mime = /\.(png|jpe?g|gif|webp)$/i.test(fn) ? 'image/' + (/png$/i.test(fn) ? 'png' : /gif$/i.test(fn) ? 'gif' : /webp$/i.test(fn) ? 'webp' : 'jpeg') : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(fp).pipe(res);
      return;
    }

    switch (pathname) {

      // ============ 认证 ============
      // 独立注册（本地账号，需邮箱/手机验证码）
      case '/api/register': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        const login = String(body.login || '').trim();
        const password = String(body.password || '');
        const name = String(body.name || '').trim().slice(0, 20) || login;
        const email = String(body.email || '').trim().slice(0, 80);
        const phone = String(body.phone || '').trim();
        const code = String(body.code || '').trim();
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(login)) {
          return sendJSON(res, 400, { success: false, error: '用户名需为 3-20 位字母、数字或下划线' });
        }
        if (password.length < 6) {
          return sendJSON(res, 400, { success: false, error: '密码至少 6 位' });
        }
        // 注册必须提供邮箱或手机号，并通过对应验证码
        let type;
        if (email && validEmail(email)) {
          type = 'mail';
        } else if (phone && validPhone(phone)) {
          type = 'phone';
        } else {
          return sendJSON(res, 400, { success: false, error: '注册需提供有效的邮箱或手机号' });
        }
        cleanCodes();
        const key = codeKey(type, type === 'phone' ? phone : email);
        const entry = CODES.get(key);
        if (!entry) return sendJSON(res, 400, { success: false, error: '请先获取验证码' });
        if (now() - entry.at > CODE_TTL) { CODES.delete(key); return sendJSON(res, 400, { success: false, error: '验证码已过期，请重新获取' }); }
        if (entry.tries >= CODE_TRIES_MAX) { CODES.delete(key); return sendJSON(res, 400, { success: false, error: '验证码错误次数过多，请重新获取' }); }
        if (entry.code !== code) { entry.tries++; return sendJSON(res, 400, { success: false, error: '验证码错误' }); }
        CODES.delete(key);
        const key0 = login.toLowerCase();
        if (loginTaken(key0)) {
          return sendJSON(res, 400, { success: false, error: '该用户名已被注册' });
        }
        // 邮箱/手机号不可重复绑定其他账号
        if (type === 'mail' && findAccountByEmail(email)) {
          return sendJSON(res, 400, { success: false, error: '该邮箱已被注册，请直接登录' });
        }
        if (type === 'phone' && findAccountByPhone(phone)) {
          return sendJSON(res, 400, { success: false, error: '该手机号已被注册，请直接登录' });
        }
        const accounts = readAccounts();
        accounts[key0] = {
          login, name,
          email: type === 'mail' ? email : '',
          phone: type === 'phone' ? phone : '',
          passHash: hashPassword(password), createdAt: now()
        };
        writeAccounts(accounts);
        const u = { id: 'local_' + key0, login, name, email: type === 'mail' ? email : '', avatarUrl: '' };
        ensureUserProfile(u);
        loginBonus(key0);
        const token = createSession(u);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `gitmkc_session=${token}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end(JSON.stringify({ success: true, user: u }));
        return;
      }

      // 独立登录（本地账号）
      case '/api/login': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        const key = String(body.login || '').trim().toLowerCase();
        const password = String(body.password || '');
        const accounts = readAccounts();
        const acc = accounts[key];
        if (!acc || !verifyPassword(password, acc.passHash)) {
          return sendJSON(res, 401, { success: false, error: '用户名或密码错误' });
        }
        const bInfo = banInfo(key);
        if (bInfo) return sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (bInfo.reason || '违反平台规则') });
        const u = { id: 'local_' + key, login: acc.login, name: acc.name || acc.login, email: acc.email || '', avatarUrl: acc.avatarUrl || '' };
        ensureUserProfile(u);
        loginBonus(key);
        const token = createSession(u);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `gitmkc_session=${token}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end(JSON.stringify({ success: true, user: u }));
        return;
      }

      // 登录方式探测（前端据此显示对应登录/绑定入口）
      case '/api/auth/providers': {
        sendJSON(res, 200, { success: true, providers: {
          github: !!(GITHUB_CLIENT_ID && GITHUB_CLIENT_SECRET),
          gitee: !!(GITEE_CLIENT_ID && GITEE_CLIENT_SECRET),
          yaoling: true,
          mail: !!mailer,
          sms: SMS_ENABLED
        } });
        return;
      }

      // 发送验证码（邮箱 / 手机）
      case '/api/auth/send-code': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        cleanCodes();
        let type, target;
        if (body.email) {
          target = String(body.email).trim();
          if (!validEmail(target)) return sendJSON(res, 400, { success: false, error: '邮箱格式不正确' });
          type = 'mail';
        } else if (body.phone) {
          target = String(body.phone).trim();
          if (!validPhone(target)) return sendJSON(res, 400, { success: false, error: '手机号格式不正确' });
          type = 'phone';
        } else {
          return sendJSON(res, 400, { success: false, error: '请提供邮箱或手机号' });
        }
        const key = codeKey(type, target);
        const prev = CODES.get(key);
        if (prev && now() - prev.at < CODE_RESEND) {
          return sendJSON(res, 429, { success: false, error: '发送过于频繁，请 60 秒后再试' });
        }
        const r = type === 'phone' ? await sendSmsCode(target) : await sendMailCode(target);
        if (!r.ok) return sendJSON(res, 400, { success: false, error: r.error });
        sendJSON(res, 200, { success: true, devCode: r.devCode });
        return;
      }

      // 校验验证码并登录/注册（首次校验自动建档）
      case '/api/auth/verify-code': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        cleanCodes();
        let type, target;
        if (body.email) {
          target = String(body.email).trim();
          if (!validEmail(target)) return sendJSON(res, 400, { success: false, error: '邮箱格式不正确' });
          type = 'mail';
        } else if (body.phone) {
          target = String(body.phone).trim();
          if (!validPhone(target)) return sendJSON(res, 400, { success: false, error: '手机号格式不正确' });
          type = 'phone';
        } else {
          return sendJSON(res, 400, { success: false, error: '请提供邮箱或手机号' });
        }
        const code = String(body.code || '').trim();
        const key = codeKey(type, target);
        const entry = CODES.get(key);
        if (!entry) return sendJSON(res, 400, { success: false, error: '验证码不存在或已过期，请重新获取' });
        if (now() - entry.at > CODE_TTL) { CODES.delete(key); return sendJSON(res, 400, { success: false, error: '验证码已过期，请重新获取' }); }
        if (entry.tries >= CODE_TRIES_MAX) { CODES.delete(key); return sendJSON(res, 400, { success: false, error: '验证码错误次数过多，请重新获取' }); }
        if (entry.code !== code) { entry.tries++; return sendJSON(res, 400, { success: false, error: '验证码错误' }); }
        CODES.delete(key);
        // 已绑定该邮箱/手机的账号直接登录；首次验证码自动注册
        let acc = type === 'phone' ? findAccountByPhone(target) : findAccountByEmail(target);
        if (!acc) {
          acc = type === 'phone'
            ? createAccountFromPhone(target, String(body.name || '').trim())
            : createAccountFromMail(target, String(body.name || '').trim());
        }
        const u = {
          id: 'local_' + String(acc.login).toLowerCase(),
          login: acc.login,
          name: acc.name || acc.login,
          email: acc.email || '',
          avatarUrl: ''
        };
        const vb = banInfo(u.login);
        if (vb) return sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (vb.reason || '违反平台规则') });
        ensureUserProfile(u);
        loginBonus(u.login);
        const token = createSession(u);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `gitmkc_session=${token}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end(JSON.stringify({ success: true, user: u }));
        return;
      }

      // 妖灵通行证 SSO · 静默登录（浏览器已登录通行证时由前端自动调用，无感进入）
      case '/api/auth/yaoling/auto': {
        if (user) return sendJSON(res, 200, { success: true, user, already: true });
        const pt = (cookie.match(/(?:^|;\s*)yaoling_token=([^;]+)/) || [])[1] || '';
        if (!pt) return sendJSON(res, 200, { success: false, r: 'no_pass' });
        let yl = null;
        try { yl = await withTimeout(fetchYaolingByToken(decodeURIComponent(pt)), 8000); } catch (e) { yl = null; }
        if (!yl) return sendJSON(res, 200, { success: false, r: 'no_pass' });
        const r1 = yaolingSignIn(yl);
        if (r1.banned) return sendJSON(res, 403, { success: false, r: 'banned', error: '账号已被封禁：' + r1.banned });
        const st1 = createSession(r1.user);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `gitmkc_session=${st1}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end(JSON.stringify({ success: true, user: r1.user }));
        return;
      }

      // 妖灵通行证 SSO · 跳转授权（通行证未登录 / 主动点击「通行证登录」）
      case '/api/auth/yaoling': {
        cleanYaStates();
        const state = genToken();
        YA_STATES.set(state, { at: now() });
        const q = new URLSearchParams({
          client_id: YAOLING_CLIENT_ID, redirect_uri: YAOLING_REDIRECT_URI, response_type: 'code', state
        });
        res.writeHead(302, { Location: PASS_PUBLIC_BASE + '/oauth2/authorize?' + q.toString() });
        res.end();
        return;
      }

      // 妖灵通行证 SSO · OAuth2 回调（授权码换会话后跳回本站）
      case '/api/auth/callback': {
        const code = url.searchParams.get('code') || '';
        const state = url.searchParams.get('state') || '';
        const stateOk = !!state && YA_STATES.has(state); // 校验本次授权由本站发起
        YA_STATES.delete(state);
        if (!code || !stateOk) {
          res.writeHead(302, { Location: '/gitmkc/auth.html?e=yaoling' });
          res.end();
          return;
        }
        let yl2 = null;
        try { yl2 = await withTimeout(fetchYaolingByCode(code), 8000); } catch (e) { yl2 = null; }
        if (!yl2) {
          res.writeHead(302, { Location: '/gitmkc/auth.html?e=yaoling' });
          res.end();
          return;
        }
        const r2 = yaolingSignIn(yl2);
        if (r2.banned) {
          res.writeHead(302, { Location: '/gitmkc/auth.html?e=ban' });
          res.end();
          return;
        }
        const st2 = createSession(r2.user);
        res.writeHead(302, {
          Location: '/gitmkc/',
          'Set-Cookie': `gitmkc_session=${st2}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end();
        return;
      }

      // GitHub 登录 / 绑定（跳转 GitHub 授权）
      case '/api/auth/github': {
        if (!GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) {
          return sendJSON(res, 503, { success: false, error: 'GitHub 登录尚未配置' });
        }
        cleanGHStates();
        const bind = url.searchParams.get('bind') === '1';
        if (bind) {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          if (!readAccounts()[String(user.login).toLowerCase()]) {
            return sendJSON(res, 403, { success: false, error: '仅本地账号支持绑定 GitHub' });
          }
        }
        res.writeHead(302, { Location: githubAuthorizeUrl(bind) });
        res.end();
        return;
      }

      // GitHub OAuth 回调（仅校验入参并交给 oauth.html 客户端兑换，避免回调期间白屏）
      case '/api/auth/github/callback': {
        const code = url.searchParams.get('code') || '';
        const state = url.searchParams.get('state') || '';
        const err = url.searchParams.get('error') || '';
        let target = '/gitmkc/oauth.html?provider=github';
        if (err === 'access_denied') target += '&r=cancel';
        else if (!code) target += '&r=missing';
        else if (!state) target += '&r=bad_state';
        else target += '&code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(state);
        res.writeHead(302, { Location: target });
        res.end();
        return;
      }

      // 解绑 GitHub（仅本人本地账号）
      case '/api/auth/github/unbind': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
        const key = String(user.login).toLowerCase();
        const accounts = readAccounts();
        if (!accounts[key]) return sendJSON(res, 403, { success: false, error: '仅本地账号可解绑 GitHub' });
        delete accounts[key].githubId;
        delete accounts[key].githubLogin;
        writeAccounts(accounts);
        sendJSON(res, 200, { success: true });
        return;
      }

      // Gitee 登录 / 绑定（跳转 Gitee 授权）
      case '/api/auth/gitee': {
        if (!GITEE_CLIENT_ID || !GITEE_CLIENT_SECRET) {
          return sendJSON(res, 503, { success: false, error: 'Gitee 登录尚未配置' });
        }
        cleanGEStates();
        const bind = url.searchParams.get('bind') === '1';
        if (bind) {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          if (!readAccounts()[String(user.login).toLowerCase()]) {
            return sendJSON(res, 403, { success: false, error: '仅本地账号支持绑定 Gitee' });
          }
        }
        res.writeHead(302, { Location: giteeAuthorizeUrl(bind) });
        res.end();
        return;
      }

      // Gitee OAuth 回调（仅校验入参并交给 oauth.html 客户端兑换，避免回调期间白屏）
      case '/api/auth/gitee/callback': {
        const code = url.searchParams.get('code') || '';
        const state = url.searchParams.get('state') || '';
        const err = url.searchParams.get('error') || '';
        let target = '/gitmkc/oauth.html?provider=gitee';
        if (err === 'access_denied') target += '&r=cancel';
        else if (!code) target += '&r=missing';
        else if (!state) target += '&r=bad_state';
        else target += '&code=' + encodeURIComponent(code) + '&state=' + encodeURIComponent(state);
        res.writeHead(302, { Location: target });
        res.end();
        return;
      }

      // OAuth 兑换（oauth.html 调用：code 换会话，全程 JSON，前端展示加载/错误状态）
      case '/api/auth/oauth/exchange': {
        const prov = String(url.searchParams.get('provider') || '').toLowerCase();
        const oauth = prov === 'gitee' ? 'Gitee' : 'GitHub';
        const fail = (r, msg) => sendJSON(res, 400, { success: false, r, error: msg });
        if (prov !== 'github' && prov !== 'gitee') return fail('bad_provider', '未知的授权来源');
        const code = url.searchParams.get('code') || '';
        const state = url.searchParams.get('state') || '';
        if (!code) return fail('missing', '缺少授权码');
        const store = prov === 'github' ? GH_STATES : GE_STATES;
        const st = store.get(state);
        store.delete(state);
        if (!st) return fail('bad_state', '授权状态校验未通过，请重新发起授权');

        // 请求第三方用户信息（12s 超时，避免网络卡顿导致长时间白屏）
        let usr = null;
        try {
          usr = prov === 'github'
            ? await withTimeout(fetchGitHubUser(code), 12000)
            : await withTimeout(fetchGiteeUser(code), 12000);
        } catch (e) {
          return fail('net', '连接 ' + oauth + ' 超时，请重试');
        }
        if (!usr || !usr.id) return fail('no_user', '未能从 ' + oauth + ' 获取到账号信息，请重试');

        // 绑定模式：把第三方账号关联到当前登录的本地账号
        if (st.bind) {
          if (!user) return fail('need_login', '登录已过期，请先登录后再绑定');
          const key = String(user.login).toLowerCase();
          const accounts = readAccounts();
          if (!accounts[key]) return fail('no_local', '仅本地账号支持绑定第三方账号');
          const holder = prov === 'github' ? findAccountByGithubId(String(usr.id)) : findAccountByGiteeId(String(usr.id));
          if (holder && holder.login !== accounts[key].login) {
            // 该第三方账号已绑定其他用户：绑定流程（已登录）下签发一次性换绑凭证，
            // 让用户在授权失败页直接「解绑旧账号并关联到当前账号」，无需绕回旧账号解绑
            if (prov === 'gitee') {
              cleanClaims();
              const claim = genToken();
              CLAIM_TOKENS.set(claim, {
                gid: String(usr.id),
                giteeLogin: String(usr.login || ''),
                holderKey: String(holder.login).toLowerCase(),
                ownerKey: key,
                at: now()
              });
              return sendJSON(res, 400, {
                success: false,
                r: 'bound_other',
                error: '该 Gitee 账号已绑定其他用户，可一键解绑并关联到当前账号',
                holder: { login: maskName(holder.login), name: maskName(holder.name || holder.login) },
                claim
              });
            }
            return fail('bound_other', '该 ' + oauth + ' 账号已绑定其他用户，请先解绑');
          }
          if (prov === 'github') {
            accounts[key].githubId = String(usr.id);
            accounts[key].githubLogin = String(usr.login || '');
          } else {
            accounts[key].giteeId = String(usr.id);
            accounts[key].giteeLogin = String(usr.login || '');
          }
          writeAccounts(accounts);
          sendJSON(res, 200, { success: true, location: '/gitmkc/user.html?u=' + encodeURIComponent(accounts[key].login) + '&bound=1' });
          return;
        }

        // 登录模式：已绑定 → 登录对应账号；未绑定 → 自动创建本地账号并绑定
        const acc0 = prov === 'github'
          ? (findAccountByGithubId(String(usr.id)) || createAccountFromGitHub(usr, String(usr.id)))
          : (findAccountByGiteeId(String(usr.id)) || createAccountFromGitee(usr, String(usr.id)));
        const acc = syncOAuthIdentity(acc0, usr);
        const eb = banInfo(acc.login);
        if (eb) return sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (eb.reason || '违反平台规则') });
        const u = {
          id: 'local_' + String(acc.login).toLowerCase(),
          login: acc.login,
          name: acc.name || acc.login,
          email: acc.email || '',
          avatarUrl: acc.avatarUrl || String(usr.avatar_url || usr.avatar || '')
        };
        ensureUserProfile(u);
        loginBonus(u.login);
        const token = createSession(u);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Set-Cookie': `gitmkc_session=${token}; Path=/; HttpOnly; Max-Age=${Math.floor(SESSION_TTL / 1000)}`
        });
        res.end(JSON.stringify({ success: true, location: '/gitmkc/' }));
        return;
      }

      // 解绑 Gitee（仅本人本地账号）
      case '/api/auth/gitee/unbind': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
        const key = String(user.login).toLowerCase();
        const accounts = readAccounts();
        if (!accounts[key]) return sendJSON(res, 403, { success: false, error: '仅本地账号可解绑 Gitee' });
        delete accounts[key].giteeId;
        delete accounts[key].giteeLogin;
        writeAccounts(accounts);
        sendJSON(res, 200, { success: true });
        return;
      }

      // Gitee 换绑（oauth.html bound_other 面板「解绑并关联到此账号」调用）
      // 前置：当前已登录某本地账号（目标账号）+ 持有一次性 claim 凭证（签发时已绑定该账号）
      case '/api/auth/oauth/claim': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        if (!user) return sendJSON(res, 401, { success: false, r: 'need_login', error: '请先登录' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        const claimTok = String(body.token || '');
        const prov = String(body.provider || '').toLowerCase();
        if (prov !== 'gitee') return sendJSON(res, 400, { success: false, error: '暂仅支持 Gitee 账号关联调整' });
        cleanClaims();
        const c = CLAIM_TOKENS.get(claimTok);
        CLAIM_TOKENS.delete(claimTok); // 单次使用，无论成败都作废
        if (!c) return sendJSON(res, 400, { success: false, r: 'expired', error: '关联请求已失效，请重新发起授权绑定' });
        const key = String(user.login).toLowerCase();
        if (c.ownerKey !== key) return sendJSON(res, 403, { success: false, error: '该关联请求不属于当前登录账号' });
        const accounts = readAccounts();
        if (!accounts[key]) return sendJSON(res, 403, { success: false, error: '仅本地账号可关联 Gitee 账号' });
        // 在当前 accounts 实例内定位持有者，保证解绑+绑定同一次 writeAccounts 原子提交
        let holder = null;
        let hKey = '';
        for (const [k, a] of Object.entries(accounts)) {
          if (String(a.giteeId || '') === c.gid) { holder = a; hKey = k; break; }
        }
        if (!holder) return sendJSON(res, 400, { success: false, error: '该 Gitee 账号当前未绑定任何用户' });
        if (hKey === key) return sendJSON(res, 400, { success: false, error: '该 Gitee 账号已关联到当前账号' });
        // 24h 冷却：防止同一 Gitee 被反复换绑（冷却标记记录在持有者账号上，链条场景同样生效）
        if (holder.giteeClaimAt && now() - holder.giteeClaimAt < CLAIM_REBIND_WINDOW) {
          return sendJSON(res, 429, { success: false, error: '该 Gitee 账号 24 小时内刚完成过关联调整，请稍后再试' });
        }
        // 原子换绑：解绑旧账号 + 绑定当前账号，一次写库（SQLite 事务），要么都成功要么都回滚
        delete holder.giteeId;
        delete holder.giteeLogin;
        accounts[key].giteeId = c.gid;
        accounts[key].giteeLogin = c.giteeLogin;
        accounts[key].giteeClaimAt = now();
        writeAccounts(accounts);
        // 通知原账号（尽力而为，不阻塞换绑成功）
        notifyUser(hKey, '你的 Gitee 账号「' + (c.giteeLogin || c.gid) + '」已被解绑并关联至其他 Gitmkc 账号。如非本人操作，请及时修改密码并重新绑定。', '/gitmkc/user.html?u=' + encodeURIComponent(hKey));
        sendJSON(res, 200, { success: true, location: '/gitmkc/user.html?u=' + encodeURIComponent(accounts[key].login) + '&rebind=1' });
        return;
      }

      case '/api/auth/me': {
        if (!user) return sendJSON(res, 200, { success: true, user: null });
        ensureUserProfile(user); // 惰性建档（仅缺失时写盘）
        const me = Object.assign({}, user, { admin: isAdmin(user) });
        const acc = readAccounts()[String(user.login).toLowerCase()];
        me.isLocal = !!acc;
        me.githubBound = !!(acc && acc.githubId);
        me.githubLogin = (acc && acc.githubLogin) || '';
        me.giteeBound = !!(acc && acc.giteeId);
        me.giteeLogin = (acc && acc.giteeLogin) || '';
        me.yaolingBound = !!(acc && acc.yaolingUser);
        me.yaolingUser = (acc && acc.yaolingUser) || '';
        // 已绑定的邮箱/手机号（本人可见）
        me.email = (acc && acc.email) || '';
        me.phone = (acc && acc.phone) || '';
        // 头像优先级：本地上传文件 > 第三方认证来源（资料里的头像链接）> 会话默认
        const meKey = String(user.login).toLowerCase();
        const meProfile = readUsers()[meKey];
        if (meProfile && meProfile.avatarFile) {
          me.avatarUrl = mediaUrl(meKey, 'avatar', meProfile.avatarFile);
        } else if (!me.avatarUrl && meProfile && meProfile.avatarUrl) {
          me.avatarUrl = meProfile.avatarUrl;
        }
        me.hasPassword = !!(acc && acc.passHash); // 是否已设置本地登录密码（认证登录用户初始无密码）
        me.lvInfo = lvInfo(meProfile ? meProfile.exp : 0); // 等级/经验（简化版 B 站风）
        sendJSON(res, 200, { success: true, user: me });
        return;
      }

      case '/api/auth/logout': {
        destroySession(sessionToken);
        res.writeHead(302, {
          Location: '/gitmkc/',
          'Set-Cookie': 'gitmkc_session=; Path=/; Max-Age=0'
        });
        res.end();
        return;
      }

      // 我的通知列表（含未读数）
      case '/api/notifications': {
        if (req.method !== 'GET') return sendJSON(res, 405, { success: false, error: '仅支持 GET' });
        if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
        const limit = Math.min(parseInt(url.searchParams.get('limit') || '30', 10) || 30, 50);
        sendJSON(res, 200, Object.assign({ success: true }, listNotificationsFor(user.login, limit)));
        return;
      }

      // 标记通知已读（body.id 为空 = 全部已读）
      case '/api/notifications/read': {
        if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
        if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
        const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
        markNotificationsRead(user.login, body.id ? String(body.id) : '');
        sendJSON(res, 200, { success: true, unread: listNotificationsFor(user.login, 1).unread });
        return;
      }

      case '/api/banners': {
        const items = Object.values(readBanners())
          .filter(b => b.on && b.img)
          .sort((a, b) => (a.ord || 0) - (b.ord || 0))
          .map(b => ({ id: b.id, title: b.title || '', img: b.img, link: b.link || '' }));
        sendJSON(res, 200, { success: true, items });
        return;
      }

      // ============ 全域公告（全站公开，客户端渲染顶栏公告条） ============
      case '/api/notices': {
        const items = Object.values(readNotices())
          .filter(n => n.on && n.text)
          .sort((a, b) => (b.at || 0) - (a.at || 0))
          .slice(0, 20)
          .map(n => ({ id: n.id, text: n.text, link: n.link || '', at: n.at }));
        sendJSON(res, 200, { success: true, items });
        return;
      }

      // ============ 关怀提醒（公开：当天节日 + 时间段词，前端自匹配当前时间） ============
      case '/api/care': {
        const c = careCfg();
        const today = festToday().filter(x => x.on !== 0).map(f => ({ k: f.k, n: f.n, txt: f.txt }));
        const slots = c.slots.filter(s => s.on).map(s => ({ h: s.h, m: s.m, h2: s.h2, m2: s.m2, txt: s.txt }));
        sendJSON(res, 200, { success: true, on: c.on, today, slots });
        return;
      }

      // ============ 首页精选（公开）：站长指定作品/仓库 + 未设满按热度自动补位 ============
      case '/api/jx': {
        const jx = getCfg('jx', null) || { top: 8, list: [] };
        const top = Math.max(1, Math.min(30, Number(jx.top) || 8));
        const worksMap = readWorks();
        const cc = cmtCountMap();
        const wCard = w => ({
          id: w.id, title: w.title, category: w.category, type: w.type,
          authorName: w.authorName, authorLogin: w.authorLogin || '', createdAt: w.createdAt,
          stats: w.stats, hasCover: !!w.cover, description: w.description
        });
        let reposMap = {};
        try {
          const g = await fetchJSON(GIT_SERVICE + '/internal/repos', {
            method: 'GET', headers: { 'X-Internal-Secret': GIT_INTERNAL_SECRET }
          });
          const gd = JSON.parse(g.body || '{}');
          if (Array.isArray(gd.repos)) {
            for (const r of gd.repos) reposMap[r.owner + '/' + r.repo] = r;
          }
        } catch (e) {}
        const list = [];
        const usedW = {};
        for (const it of (Array.isArray(jx.list) ? jx.list : [])) {
          if (!it || list.length >= top) break;
          if (it.t === 'w' && it.id && worksMap[it.id] && !worksMap[it.id].hidden) {
            usedW[it.id] = 1;
            list.push(Object.assign({ kind: 'w' }, wCard(worksMap[it.id])));
          } else if (it.t === 'r' && it.owner && it.repo && reposMap[it.owner + '/' + it.repo]) {
            const r = reposMap[it.owner + '/' + it.repo];
            list.push({ kind: 'r', owner: r.owner, repo: r.repo, desc: r.description || '', stars: r.stars || 0, forks: r.forks || 0, createdAt: r.createdAt || 0 });
          }
        }
        // 不足上限：按 点赞数 + 评论数*2 综合取热度最高作品补位
        if (list.length < top) {
          const score = w => (w.stats.likes || 0) + ((cc[w.id] || 0) * 2);
          const cands = Object.values(worksMap).filter(w => !w.hidden && !usedW[w.id]).sort((a, b) => score(b) - score(a));
          for (const w of cands) {
            if (list.length >= top) break;
            list.push(Object.assign({ kind: 'w' }, wCard(w)));
          }
        }
        sendJSON(res, 200, { success: true, top, list });
        return;
      }

      case '/api/categories': {
        sendJSON(res, 200, { success: true, categories: CATEGORIES });
        return;
      }

      case '/api/works': {
        const works = readWorks();
        const list = Object.values(works).filter(w => !w.hidden);
        const cat = url.searchParams.get('cat');
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const type = url.searchParams.get('type');
        const sort = url.searchParams.get('sort') || 'new';
        let out = list;
        if (cat && cat !== '全部') out = out.filter(w => w.category === cat);
        if (type) out = out.filter(w => w.type === type);
        if (q) out = out.filter(w =>
          (w.title || '').toLowerCase().includes(q) ||
          (w.description || '').toLowerCase().includes(q) ||
          (w.authorName || '').toLowerCase().includes(q)
        );
        if (sort === 'hot') out.sort((a, b) => (b.stats.downloads + b.stats.likes * 5) - (a.stats.downloads + a.stats.likes * 5));
        else if (sort === 'like') out.sort((a, b) => b.stats.likes - a.stats.likes);
        else out.sort((a, b) => b.createdAt - a.createdAt);
        const page = parseInt(url.searchParams.get('page') || '1', 10);
        const pageSize = parseInt(url.searchParams.get('size') || '12', 10);
        const total = out.length;
        const slice = out.slice((page - 1) * pageSize, page * pageSize).map(w => ({
          id: w.id, title: w.title, category: w.category, type: w.type,
          authorName: w.authorName, authorLogin: w.authorLogin || '', createdAt: w.createdAt,
          stats: w.stats, hasCover: !!w.cover, description: w.description
        }));
        sendJSON(res, 200, { success: true, works: slice, total, page, pageSize });
        return;
      }

      default: {
        const detailMatch = req.method === 'GET' ? pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)$/) : null;
        if (detailMatch) {
          const works = readWorks();
          const w = works[detailMatch[1]];
          if (!w || w.hidden) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          w.stats.views = (w.stats.views || 0) + 1;
          writeWorks(works);
          sendJSON(res, 200, {
            success: true,
            work: {
              id: w.id, title: w.title, description: w.description, category: w.category,
              type: w.type, version: w.version, authorName: w.authorName,
              authorLogin: w.authorLogin, createdAt: w.createdAt,
              stats: w.stats, file: w.file, hasCover: !!w.cover,
              fileName: w.fileName, gitRepo: w.gitRepo, repoOwner: w.repoOwner
            }
          });
          return;
        }

        // ============ 作品评论（公开查看；登录发表；作者本人或管理员删除） ============
        const cmtMatch = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/cmts?$/);
        if (cmtMatch) {
          const wid = cmtMatch[1];
          const works = readWorks();
          const w = works[wid];
          if (!w || w.hidden) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          if (req.method === 'GET') {
            const all = readCmts();
            const comments = Object.values(all)
              .filter(c => c.wid === wid && !c.hidden)
              .sort((a, b) => a.at - b.at)
              .map(c => ({ id: c.id, login: c.login, name: c.name, text: c.text, at: c.at }));
            sendJSON(res, 200, { success: true, comments, count: comments.length });
            return;
          }
          if (req.method === 'POST') {
            if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
            const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
            const text = String(body.text || '').trim();
            if (!text) return sendJSON(res, 400, { success: false, error: '评论内容不能为空' });
            if (text.length > 500) return sendJSON(res, 400, { success: false, error: '评论最多 500 字' });
            const all = readCmts();
            const id = newId();
            all[id] = { id, wid, login: user.login, name: user.name || user.login, text, at: now(), hidden: false };
            writeCmts(all);
            addExp(user.login, 2);
            const ak = String(w.authorLogin || '').toLowerCase();
            if (ak && ak !== String(user.login).toLowerCase()) {
              addExp(w.authorLogin, 2);
              notifyUser(w.authorLogin, '有人评论了你的作品《' + (w.title || '') + '》：「' + text.slice(0, 30) + '」', '/gitmkc/work.html?id=' + encodeURIComponent(wid));
            }
            sendJSON(res, 200, { success: true, id, count: Object.values(all).filter(c => c.wid === wid && !c.hidden).length });
            return;
          }
          return sendJSON(res, 405, { success: false, error: '不支持的方法' });
        }
        // 删除评论（作者本人 / 作品作者 / 管理员）
        const cmtDel = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/cmt\/([A-Za-z0-9]+)\/delete$/);
        if (cmtDel && req.method === 'POST') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const all = readCmts();
          const c = all[cmtDel[2]];
          if (!c) return sendJSON(res, 404, { success: false, error: '评论不存在' });
          const works = readWorks();
          const w = works[cmtDel[1]];
          const mine = String(c.login).toLowerCase() === String(user.login).toLowerCase() ||
            (w && String(w.authorLogin || '').toLowerCase() === String(user.login).toLowerCase()) ||
            isAdmin(user);
          if (!mine) return sendJSON(res, 403, { success: false, error: '无权删除该评论' });
          delete all[cmtDel[2]];
          writeCmts(all);
          sendJSON(res, 200, { success: true, message: '评论已删除' });
          return;
        }

        if (pathname === '/api/works/publish' && req.method === 'POST') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const { fields, file } = await parseMultipart(req, 100 * 1024 * 1024);
          if (!file) return sendJSON(res, 400, { success: false, error: '缺少作品文件' });
          const ext = path.extname(file.filename).toLowerCase();
          if (!['.ctpark', '.mlpack', '.zip'].includes(ext)) {
            return sendJSON(res, 400, { success: false, error: '仅支持 .ctpark / .mlpack / .zip 作品文件' });
          }
          // 从插件清单解析信息
          const meta = parsePluginMeta(file.buffer, file.filename);
          const id = workId();
          const fileName = `${id}${ext}`;
          fs.writeFileSync(path.join(UPLOAD_DIR, fileName), file.buffer);

          // 封面（可选）
          let coverName = '';
          if (fields.coverFile && fields.coverFile.startsWith('data:image/')) {
            const m2 = fields.coverFile.match(/^data:image\/(\w+);base64,(.+)$/);
            if (m2) {
              coverName = `${id}.${m2[1] === 'jpeg' ? 'jpg' : m2[1]}`;
              fs.writeFileSync(path.join(COVER_DIR, coverName), Buffer.from(m2[2], 'base64'));
            }
          }

          const works = readWorks();
          const repoOwner = safeOwner(user.login);
          works[id] = {
            id,
            title: String(fields.title || meta.name || file.filename).slice(0, 60),
            description: String(fields.description || meta.description || '').slice(0, 500),
            category: CATEGORIES.includes(fields.category) ? fields.category : '其他',
            type: ext === '.ctpark' ? 'plugin' : ext === '.mlpack' ? 'miniprogram' : 'toy',
            version: String(meta.version || fields.version || '1.0.0').slice(0, 20),
            authorId: user.id,
            authorLogin: user.login,
            authorName: String(fields.authorName || user.name || user.login).slice(0, 30),
            file: fileName,
            fileName: safeName(file.filename),
            cover: coverName || '',
            createdAt: now(),
            updatedAt: now(),
            hidden: false,
            repoOwner,
            gitRepo: null,
            stats: { views: 0, likes: 0, downloads: 0 }
          };
          writeWorks(works);
          console.log(`[gitmkc] 作品发布: ${works[id].title} (${id}) by ${user.login}`);
          addExp(user.login, 20); // 发布作品经验

          // 勾选"创建代码仓库"时调用代码托管服务建仓（失败不阻塞发布）
          if (String(fields.createRepo) === '1') {
            try {
              const gRes = await fetchJSON(GIT_SERVICE + '/internal/create', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': GIT_INTERNAL_SECRET },
                body: JSON.stringify({
                  owner: repoOwner,
                  repo: id,
                  title: works[id].title,
                  description: works[id].description,
                  authorName: works[id].authorName,
                  fileName: safeName(file.filename),
                  fileBase64: file.buffer.toString('base64'),
                  visibility: fields.repoVisibility === 'private' ? 'private' : 'public',
                  license: String(fields.repoLicense || 'mit')
                })
              });
              const gData = JSON.parse(gRes.body || '{}');
              if (gData.success) {
                works[id].gitRepo = id;
                writeWorks(works);
                addExp(user.login, 10); // 建仓经验
              } else {
                console.error(`[gitmkc] 建仓失败: ${gData.error || gRes.status}`);
              }
            } catch (e) {
              console.error('[gitmkc] 建仓异常:', e.message);
            }
          }

          sendJSON(res, 200, { success: true, id, message: '发布成功' });
          return;
        }

        const likeMatch = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/like$/);
        if (likeMatch && req.method === 'POST') {
          const works = readWorks();
          const w = works[likeMatch[1]];
          if (!w) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          w.stats.likes = (w.stats.likes || 0) + 1;
          writeWorks(works);
          // 作品作者被赞 +1 经验（自己赞自己不计）
          if (user && w.authorLogin && String(w.authorLogin).toLowerCase() !== String(user.login).toLowerCase()) {
            addExp(w.authorLogin, 1);
          }
          sendJSON(res, 200, { success: true, likes: w.stats.likes });
          return;
        }

        const dlMatch = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/download$/);
        if (dlMatch) {
          const works = readWorks();
          const w = works[dlMatch[1]];
          if (!w || w.hidden) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          w.stats.downloads = (w.stats.downloads || 0) + 1;
          writeWorks(works);
          const filePath = path.join(UPLOAD_DIR, w.file);
          if (!fs.existsSync(filePath)) return sendJSON(res, 404, { success: false, error: '文件不存在' });
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${encodeURIComponent(w.fileName || w.file)}"`
          });
          fs.createReadStream(filePath).pipe(res);
          return;
        }

        if (pathname === '/api/my/works') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const works = readWorks();
          const mine = Object.values(works)
            .filter(w => String(w.authorId) === String(user.id))
            .sort((a, b) => b.createdAt - a.createdAt)
            .map(w => ({ id: w.id, title: w.title, category: w.category, type: w.type,
              createdAt: w.createdAt, stats: w.stats, hidden: w.hidden,
              gitRepo: w.gitRepo, repoOwner: w.repoOwner }));
          sendJSON(res, 200, { success: true, works: mine });
          return;
        }

        const hideMatch = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/hide$/);
        if (hideMatch && req.method === 'POST') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const works = readWorks();
          const w = works[hideMatch[1]];
          if (!w) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          if (String(w.authorId) !== String(user.id)) return sendJSON(res, 403, { success: false, error: '无权操作' });
          w.hidden = !w.hidden;
          writeWorks(works);
          sendJSON(res, 200, { success: true, hidden: w.hidden });
          return;
        }

        // ============ 删除（作者或管理员，联动清理文件/封面/git 仓库） ============
        const delMatch = pathname.match(/^\/api\/works\/([A-Za-z0-9_-]+)\/delete$/);
        if (delMatch && req.method === 'POST') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const works = readWorks();
          const w = works[delMatch[1]];
          if (!w) return sendJSON(res, 404, { success: false, error: '作品不存在' });
          if (String(w.authorId) !== String(user.id) && !isAdmin(user)) return sendJSON(res, 403, { success: false, error: '无权操作' });
          // 清理作品文件与封面
          if (w.file) { try { fs.rmSync(path.join(UPLOAD_DIR, w.file)); } catch (e) {} }
          if (w.cover) { try { fs.rmSync(path.join(COVER_DIR, w.cover)); } catch (e) {} }
          // 联动删除关联代码仓库（失败不阻塞作品删除）
          if (w.gitRepo && w.repoOwner) {
            try {
              await fetchJSON(GIT_SERVICE + '/internal/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': GIT_INTERNAL_SECRET },
                body: JSON.stringify({ owner: w.repoOwner, repo: w.gitRepo })
              });
            } catch (e) {
              console.error('[gitmkc] 删除关联仓库失败:', e.message);
            }
          }
          delete works[delMatch[1]];
          writeWorks(works);
          console.log(`[gitmkc] 作品删除: ${delMatch[1]} by ${user.login}${isAdmin(user) ? ' (管理员)' : ''}`);
          sendJSON(res, 200, { success: true, message: '已删除' });
          return;
        }

        if (pathname.startsWith('/api/admin/')) {
          if (!user || !isAdmin(user)) return sendJSON(res, 403, { success: false, error: '需要管理员权限' });

          // 统计
          if (pathname === '/api/admin/stats') {
            const works = readWorks();
            const list = Object.values(works);
            const authors = new Set(list.map(w => w.authorId).filter(Boolean));
            let gRes;
            try {
              const g = await fetchJSON(GIT_SERVICE + '/internal/repos', {
                method: 'GET', headers: { 'X-Internal-Secret': GIT_INTERNAL_SECRET }
              });
              gRes = JSON.parse(g.body || '{}');
            } catch (e) { gRes = { repos: [] }; }
            const repos = Array.isArray(gRes.repos) ? gRes.repos : [];
            const stats = {
              works: list.length,
              worksHidden: list.filter(w => w.hidden).length,
              repos: repos.length,
              users: authors.size,
              views: list.reduce((s, w) => s + (w.stats.views || 0), 0),
              likes: list.reduce((s, w) => s + (w.stats.likes || 0), 0),
              downloads: list.reduce((s, w) => s + (w.stats.downloads || 0), 0)
            };
            sendJSON(res, 200, { success: true, stats });
            return;
          }

          // 全部作品（含隐藏，可搜索）
          if (pathname === '/api/admin/works') {
            const works = readWorks();
            const q = (url.searchParams.get('q') || '').toLowerCase();
            let list = Object.values(works).sort((a, b) => b.createdAt - a.createdAt);
            if (q) {
              list = list.filter(w => (w.title || '').toLowerCase().includes(q) ||
                (w.authorLogin || '').toLowerCase().includes(q) || (w.authorName || '').toLowerCase().includes(q));
            }
            sendJSON(res, 200, {
              success: true,
              works: list.map(w => ({
                id: w.id, title: w.title, category: w.category, type: w.type,
                authorName: w.authorName, authorLogin: w.authorLogin,
                createdAt: w.createdAt, hidden: w.hidden, gitRepo: w.gitRepo, repoOwner: w.repoOwner,
                stats: w.stats
              }))
            });
            return;
          }

          // 全部仓库（经 8091 内部接口）
          if (pathname === '/api/admin/repos') {
            const g = await fetchJSON(GIT_SERVICE + '/internal/repos', {
              method: 'GET', headers: { 'X-Internal-Secret': GIT_INTERNAL_SECRET }
            });
            let gData;
            try { gData = JSON.parse(g.body || '{}'); } catch (e) { gData = { repos: [] }; }
            if (!gData.success) return sendJSON(res, 502, { success: false, error: '代码托管服务异常' });
            sendJSON(res, 200, { success: true, repos: gData.repos });
            return;
          }

          // 删除任意仓库（经 8091 内部接口）
          const admRepoDel = pathname.match(/^\/api\/admin\/repos\/([^/]+)\/([^/]+)\/delete$/);
          if (admRepoDel && req.method === 'POST') {
            const g = await fetchJSON(GIT_SERVICE + '/internal/delete', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Internal-Secret': GIT_INTERNAL_SECRET },
              body: JSON.stringify({ owner: admRepoDel[1], repo: admRepoDel[2] })
            });
            let gData;
            try { gData = JSON.parse(g.body || '{}'); } catch (e) { gData = {}; }
            if (!gData.success) return sendJSON(res, 502, { success: false, error: gData.error || '删除仓库失败' });
            sendJSON(res, 200, { success: true, message: '已删除' });
            return;
          }

          // 删除任意评论
          const admCmtDel = pathname.match(/^\/api\/admin\/cmts\/([A-Za-z0-9]+)\/delete$/);
          if (admCmtDel && req.method === 'POST') {
            const all = readCmts();
            if (!all[admCmtDel[1]]) return sendJSON(res, 404, { success: false, error: '评论不存在' });
            delete all[admCmtDel[1]];
            writeCmts(all);
            sendJSON(res, 200, { success: true, message: '评论已删除' });
            return;
          }

          // 评论列表（跨作品）
          if (pathname === '/api/admin/cmts') {
            const q = (url.searchParams.get('q') || '').toLowerCase();
            const all = readCmts();
            const works = readWorks();
            const rows = Object.values(all).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 300);
            const items = [];
            for (const c of rows) {
              if (q && !(c.text || '').toLowerCase().includes(q) && !(c.login || '').toLowerCase().includes(q)) continue;
              items.push({
                id: c.id, wid: c.wid, login: c.login, name: c.name, text: c.text, at: c.at,
                workTitle: works[c.wid] ? works[c.wid].title : ''
              });
            }
            sendJSON(res, 200, { success: true, items });
            return;
          }

          // 轮播图列表 / 全量保存
          if (pathname === '/api/admin/banners') {
            if (req.method === 'GET') {
              const items = Object.values(readBanners()).sort((a, b) => (a.ord || 0) - (b.ord || 0));
              sendJSON(res, 200, { success: true, items });
              return;
            }
            if (req.method === 'POST') {
              const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
              const obj = {};
              for (const b of (Array.isArray(body.items) ? body.items : [])) {
                const id = b.id || newId();
                obj[id] = {
                  id,
                  title: String(b.title || '').slice(0, 60),
                  img: String(b.img || '').slice(0, 400),
                  link: String(b.link || '').slice(0, 200),
                  on: b.on === undefined ? 1 : (b.on ? 1 : 0),
                  ord: Number(b.ord) || 0
                };
              }
              writeBanners(obj);
              sendJSON(res, 200, { success: true, count: Object.keys(obj).length });
              return;
            }
            return sendJSON(res, 405, { success: false, error: '不支持的方法' });
          }

          // 轮播图图片上传（单文件）
          if (pathname === '/api/admin/banners/up' && req.method === 'POST') {
            const { file } = await parseMultipart(req, 6 * 1024 * 1024);
            if (!file || !file.buffer || !file.buffer.length) return sendJSON(res, 400, { success: false, error: '缺少图片文件' });
            const ext = path.extname(file.filename || '').toLowerCase();
            if (!['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) return sendJSON(res, 400, { success: false, error: '仅支持图片文件' });
            const fn = 'bn_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) + ext;
            fs.writeFileSync(path.join(BANNER_DIR, fn), file.buffer);
            sendJSON(res, 200, { success: true, url: '/gitmkc/api/banners/img/' + fn });
            return;
          }

          // 全域公告列表 / 全量保存
          if (pathname === '/api/admin/notices') {
            if (req.method === 'GET') {
              const items = Object.values(readNotices()).sort((a, b) => (b.at || 0) - (a.at || 0));
              sendJSON(res, 200, { success: true, items });
              return;
            }
            if (req.method === 'POST') {
              const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
              const obj = {};
              for (const n of (Array.isArray(body.items) ? body.items : [])) {
                if (!String(n.text || '').trim()) continue;
                const id = n.id || newId();
                obj[id] = { id, text: String(n.text).trim().slice(0, 120), link: String(n.link || '').slice(0, 200), on: n.on ? 1 : 0, at: n.at || now() };
              }
              writeNotices(obj);
              // 可选：把启用中的公告合并成一封邮件推送给所有绑了邮箱的用户
              let mailTo = 0;
              const onList = Object.values(obj).filter(n => n.on && n.text);
              if (body.mail && onList.length) {
                const lines = onList.map(n => '【公告】' + n.text);
                const link = onList[0].link || '';
                const keys = {};
                for (const k of Object.keys(readUsers())) keys[k] = 1;
                for (const k of Object.keys(readAccounts())) keys[k] = 1;
                for (const k of Object.keys(keys)) {
                  if (queueNotifyMail(k, lines, link, '【Gitmkc】全站公告（' + onList.length + ' 条）')) mailTo++;
                }
              }
              sendJSON(res, 200, { success: true, count: Object.keys(obj).length, mailTo });
              return;
            }
            return sendJSON(res, 405, { success: false, error: '不支持的方法' });
          }

          // 首页精选配置（作品/仓库清单 + 上限）
          if (pathname === '/api/admin/jx') {
            if (req.method === 'GET') {
              sendJSON(res, 200, { success: true, jx: getCfg('jx', null) || { top: 8, list: [] } });
              return;
            }
            if (req.method === 'POST') {
              const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
              const list = [];
              for (const it of (Array.isArray(body.list) ? body.list : [])) {
                if (it && it.t === 'w' && String(it.id || '').slice(0, 60)) list.push({ t: 'w', id: String(it.id).slice(0, 60) });
                else if (it && it.t === 'r' && String(it.owner || '').slice(0, 60) && String(it.repo || '').slice(0, 60)) {
                  list.push({ t: 'r', owner: String(it.owner).slice(0, 60), repo: String(it.repo).slice(0, 60) });
                }
              }
              setCfg('jx', { top: Math.max(1, Math.min(30, Number(body.top) || 8)), list });
              sendJSON(res, 200, { success: true, message: '精选已保存' });
              return;
            }
            return sendJSON(res, 405, { success: false, error: '不支持的方法' });
          }

          // 关怀提醒设置（时间段词 + 节日词覆盖）
          if (pathname === '/api/admin/care') {
            if (req.method === 'GET') {
              const c = careCfg();
              const fests = festFull();
              const cx = c.fest.cx;
              fests.push({ k: 'cx', n: '除夕', lun: true, txt: cx && cx.txt || '除夕到，辞旧迎新，祝你和家人新年快乐', on: cx ? (cx.on === undefined ? 1 : cx.on) : 1 });
              sendJSON(res, 200, { success: true, on: c.on, slots: c.slots, fests });
              return;
            }
            if (req.method === 'POST') {
              const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
              const slots = [];
              for (const s of (Array.isArray(body.slots) ? body.slots : [])) {
                const h = parseInt(s.h, 10);
                const m = parseInt(s.m, 10);
                if (isNaN(h) || isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) continue;
                if (!String(s.txt || '').trim()) continue;
                let h2 = parseInt(s.h2, 10);
                let m2 = parseInt(s.m2, 10);
                if (isNaN(h2) || isNaN(m2) || h2 < 0 || h2 > 23 || m2 < 0 || m2 > 59) {
                  // 旧数据无结束时间：按开始后 1 小时窗补
                  let em = h * 60 + m + 60;
                  h2 = Math.floor(em / 60) % 24;
                  m2 = em % 60;
                }
                slots.push({ h, m, h2, m2, txt: String(s.txt).trim().slice(0, 80), on: s.on ? 1 : 0 });
              }
              slots.sort((a, b) => (a.h * 60 + a.m) - (b.h * 60 + b.m));
              const fest = {};
              for (const [k, v] of Object.entries((body.fest) || {})) {
                if (!v || typeof v !== 'object') continue;
                if (v.txt) fest[k] = { txt: String(v.txt).slice(0, 80), on: v.on === undefined ? 1 : (v.on ? 1 : 0) };
                else fest[k] = { on: v.on ? 1 : 0 };
              }
              setCfg('gx', { on: body.on ? 1 : 0, slots, fest });
              sendJSON(res, 200, { success: true, message: '关怀提醒已保存' });
              return;
            }
            return sendJSON(res, 405, { success: false, error: '不支持的方法' });
          }

          // 用户列表（合并 profiles + accounts）
          if (pathname === '/api/admin/users') {
            const q = (url.searchParams.get('q') || '').toLowerCase();
            const users = readUsers();
            const accounts = readAccounts();
            const ban = getCfg('ban', {});
            const admins = adminList();
            const map = {};
            const put = k => {
              const p = users[k];
              const a = accounts[k];
              const r = {
                login: (p && p.login) || (a && a.login) || k,
                name: (p && p.name) || (a && a.name) || k,
                email: (a && a.email) || (p && p.email) || '',
                phone: (a && a.phone) || '',
                avatar: (p && p.avatarUrl) || '',
                exp: (p && Number(p.exp)) || 0,
                lv: lvInfo((p && p.exp) || 0).lv,
                joined: (p && p.joinedAt) || (a && a.createdAt) || 0,
                admin: admins.includes(k),
                root: k === SYS_ROOT,
                ban: ban[k] ? { reason: ban[k].reason, by: ban[k].by, at: ban[k].at } : null,
                gh: !!(a && a.githubId),
                ge: !!(a && a.giteeId)
              };
              if (!q || r.login.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)) map[k] = r;
            };
            for (const k of Object.keys(users)) put(k);
            for (const k of Object.keys(accounts)) if (!users[k]) put(k);
            const items = Object.values(map).sort((a, b) => (b.joined || 0) - (a.joined || 0));
            sendJSON(res, 200, { success: true, items, me: String(user.login).toLowerCase(), root: SYS_ROOT });
            return;
          }

          // 添加纯本地账号（无第三方绑定，参考妖灵社区添加账号）
          if (pathname === '/api/admin/users/add' && req.method === 'POST') {
            const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
            const login = String(body.login || '').trim();
            const password = String(body.password || '');
            if (!/^[a-zA-Z0-9_]{3,20}$/.test(login)) return sendJSON(res, 400, { success: false, error: '用户名需 3-20 位字母数字或下划线' });
            if (password.length < 6) return sendJSON(res, 400, { success: false, error: '密码至少 6 位' });
            const key = login.toLowerCase();
            if (loginTaken(key)) return sendJSON(res, 400, { success: false, error: '该用户名已被占用' });
            const name = String(body.name || '').trim().slice(0, 20) || login;
            const accounts = readAccounts();
            accounts[key] = { login, name, email: String(body.email || '').trim().slice(0, 80), phone: '', passHash: hashPassword(password), createdAt: now() };
            writeAccounts(accounts);
            const users = readUsers();
            users[key] = { login, name, email: '', avatarUrl: '', bio: '', joinedAt: now(), updatedAt: now() };
            writeUsers(users);
            notifyUser(key, '管理员已为你开通账号，用户名：' + login + '，可用用户名+密码登录。', '/gitmkc/auth.html');
            sendJSON(res, 200, { success: true, message: '账号已创建' });
            return;
          }

          // 封禁 / 解封（root 不可被封；管理员仅 root 可封）
          const admBan = pathname.match(/^\/api\/admin\/users\/([^/]+)\/ban$/);
          if (admBan && req.method === 'POST') {
            const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
            const tk = admBan[1].toLowerCase();
            const meK = String(user.login).toLowerCase();
            const isRoot = meK === SYS_ROOT;
            if (tk === SYS_ROOT) return sendJSON(res, 403, { success: false, error: '系统级管理员不可被封禁' });
            if (!isRoot && adminList().includes(tk)) return sendJSON(res, 403, { success: false, error: '无权封禁管理员（仅系统级管理员可）' });
            const ban = getCfg('ban', {});
            if (body.on) {
              ban[tk] = { reason: String(body.reason || '').slice(0, 60) || '违反平台规则', by: meK, at: now() };
            } else {
              delete ban[tk];
            }
            setCfg('ban', ban);
            sendJSON(res, 200, { success: true, message: body.on ? '已封禁' : '已解封' });
            return;
          }

          // 删除账号（仅系统级管理员；只删账号，作品与代码仓库保留）
          const admDelUser = pathname.match(/^\/api\/admin\/users\/([^/]+)\/delete$/);
          if (admDelUser && req.method === 'POST') {
            const meK = String(user.login).toLowerCase();
            const tk = admDelUser[1].toLowerCase();
            if (meK !== SYS_ROOT) return sendJSON(res, 403, { success: false, error: '仅系统级管理员可删除账号' });
            if (tk === SYS_ROOT) return sendJSON(res, 403, { success: false, error: '系统级管理员账号不可删除' });
            if (tk === meK) return sendJSON(res, 403, { success: false, error: '不能删除自己的账号' });
            const accounts = readAccounts();
            const users = readUsers();
            if (!accounts[tk] && !users[tk]) return sendJSON(res, 404, { success: false, error: '账号不存在' });
            const loginName = (users[tk] && users[tk].login) || (accounts[tk] && accounts[tk].login) || tk;
            delete accounts[tk];
            delete users[tk];
            writeAccounts(accounts);
            writeUsers(users);
            // 该用户所有会话失效（强制下线）
            const sessions = readSessions();
            let sessHit = 0;
            for (const t of Object.keys(sessions)) {
              const s = sessions[t];
              if (s && s.user && String(s.user.login || '').toLowerCase() === tk) { delete sessions[t]; sessHit++; }
            }
            if (sessHit) writeSessions(sessions);
            // 封禁记录 / 管理员名单 / 待批申请 / 站内通知一并清理
            const banCfg = getCfg('ban', {});
            if (banCfg[tk]) { delete banCfg[tk]; setCfg('ban', banCfg); }
            const admCfg = getCfg('adm', []);
            const admIdx = admCfg.indexOf(tk);
            if (admIdx >= 0) { admCfg.splice(admIdx, 1); setCfg('adm', admCfg); }
            const reqCfg = getCfg('admreq', []);
            const reqKept = reqCfg.filter(r => r.target !== tk && r.by !== tk);
            if (reqKept.length !== reqCfg.length) setCfg('admreq', reqKept);
            const nAll = readNotifications();
            let nHit = 0;
            for (const id of Object.keys(nAll)) {
              if (nAll[id] && String(nAll[id].to || '').toLowerCase() === tk) { delete nAll[id]; nHit++; }
            }
            if (nHit) writeNotifications(nAll);
            sendJSON(res, 200, { success: true, message: '账号「' + loginName + '」已删除（作品与仓库保留）' });
            return;
          }

          // 管理员：root 直接增删 / 批准，其他管理员发起申请（root 批准）
          const admRole = pathname.match(/^\/api\/admin\/users\/([^/]+)\/admin$/);
          if (admRole && req.method === 'POST') {
            const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
            const act = String(body.action || '');
            const tk = admRole[1].toLowerCase();
            const meK = String(user.login).toLowerCase();
            const isRoot = meK === SYS_ROOT;
            const admins = getCfg('adm', []);
            const reqs = getCfg('admreq', []);
            const already = adminList().includes(tk);
            if (tk === SYS_ROOT) return sendJSON(res, 403, { success: false, error: '系统级管理员无需操作' });
            const save = () => { setCfg('adm', admins); setCfg('admreq', reqs); };
            if (isRoot) {
              if (act === 'grant' || act === 'req' || act === 'approve') {
                if (!already) admins.push(tk);
                for (let i = reqs.length - 1; i >= 0; i--) if (reqs[i].target === tk) reqs.splice(i, 1);
                save();
                notifyUser(tk, '你已成为 Gitmkc 管理员。', '/gitmkc/admin.html');
                sendJSON(res, 200, { success: true, message: '已设为管理员' });
                return;
              }
              if (act === 'del') {
                if (!already) return sendJSON(res, 400, { success: false, error: '该用户不是管理员' });
                for (let i = admins.length - 1; i >= 0; i--) if (admins[i] === tk) admins.splice(i, 1);
                save();
                notifyUser(tk, '你的 Gitmkc 管理员权限已被收回。', '/gitmkc/');
                sendJSON(res, 200, { success: true, message: '已移除管理员' });
                return;
              }
              if (act === 'deny') {
                for (let i = reqs.length - 1; i >= 0; i--) if (reqs[i].target === tk && (!body.by || reqs[i].by === body.by)) reqs.splice(i, 1);
                save();
                sendJSON(res, 200, { success: true, message: '已拒绝该申请' });
                return;
              }
              return sendJSON(res, 400, { success: false, error: '未知操作' });
            }
            // 非 root：只能申请
            if (act !== 'req') return sendJSON(res, 403, { success: false, error: '仅系统级管理员可增删管理员' });
            if (already) return sendJSON(res, 400, { success: false, error: '该用户已是管理员' });
            if (reqs.some(r => r.target === tk && r.by === meK)) return sendJSON(res, 400, { success: false, error: '已提交过申请，等待批准中' });
            reqs.push({ target: tk, by: meK, at: now() });
            save();
            notifyUser(SYS_ROOT, '管理员 ' + meK + ' 申请将用户「' + tk + '」设为管理员，请在后台处理。', '/gitmkc/admin.html?p=users');
            sendJSON(res, 200, { success: true, message: '已提交申请，等待系统级管理员批准' });
            return;
          }

          // 管理员名单 / 待批准申请
          if (pathname === '/api/admin/roles') {
            const reqs = getCfg('admreq', []);
            const users = readUsers();
            const list = adminList().map(l => ({ login: l, root: l === SYS_ROOT, name: (users[l] && users[l].name) || l }));
            const reqItems = reqs.map(r => ({
              by: r.by, target: r.target, at: r.at,
              byName: (users[r.by] && users[r.by].name) || r.by,
              name: (users[r.target] && users[r.target].name) || r.target
            }));
            sendJSON(res, 200, { success: true, admins: list, reqs: reqItems, root: SYS_ROOT, isRoot: String(user.login).toLowerCase() === SYS_ROOT });
            return;
          }

          // 通知：发送（全体/单个）+ 列表 + 删除
          if (pathname === '/api/admin/nnotifs') {
            if (req.method === 'GET') {
              const q = (url.searchParams.get('q') || '').toLowerCase();
              const all = readNotifications();
              const items = Object.values(all).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 300)
                .filter(n => !q || String(n.text).toLowerCase().includes(q) || String(n.to).toLowerCase().includes(q));
              sendJSON(res, 200, { success: true, items });
              return;
            }
            if (req.method === 'POST') {
              const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
              const text = String(body.text || '').trim();
              if (!text) return sendJSON(res, 400, { success: false, error: '通知内容不能为空' });
              const link = String(body.link || '').slice(0, 200);
              let sent = 0;
              if (body.to === '*' || !body.to) {
                for (const k of Object.keys(readUsers())) { if (notifyUser(k, text, link)) sent++; }
              } else {
                const k = String(body.to).toLowerCase();
                if (!readUsers()[k] && !readAccounts()[k]) return sendJSON(res, 400, { success: false, error: '该用户不存在' });
                notifyUser(k, text, link);
                sent = 1;
              }
              sendJSON(res, 200, { success: true, sent });
              return;
            }
            return sendJSON(res, 405, { success: false, error: '不支持的方法' });
          }
          const admNdel = pathname.match(/^\/api\/admin\/nnotifs\/([A-Za-z0-9]+)\/delete$/);
          if (admNdel && req.method === 'POST') {
            const all = readNotifications();
            if (all[admNdel[1]]) delete all[admNdel[1]];
            writeNotifications(all);
            sendJSON(res, 200, { success: true, message: '已删除' });
            return;
          }

          // 作品隐藏/显示（管理）
          const admHide = pathname.match(/^\/api\/admin\/works\/([A-Za-z0-9_-]+)\/(hide|show)$/);
          if (admHide && req.method === 'POST') {
            const works = readWorks();
            const w = works[admHide[1]];
            if (!w) return sendJSON(res, 404, { success: false, error: '作品不存在' });
            w.hidden = admHide[2] === 'hide';
            w.updatedAt = now();
            writeWorks(works);
            sendJSON(res, 200, { success: true, hidden: w.hidden });
            return;
          }

          sendJSON(res, 404, { success: false, error: '管理接口不存在' });
          return;
        }

        // ============ 个人主页 ============
        // 绑定/解绑邮箱、手机号（个人主页补绑，仅本人；验证码复用 send-code）
        const bindMatch = pathname.match(/^\/api\/users\/([^/]+)\/(bind-email|bind-phone|unbind-email|unbind-phone)$/);
        if (bindMatch) {
          if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          const key = bindMatch[1].toLowerCase();
          if (String(user.login).toLowerCase() !== key) {
            return sendJSON(res, 403, { success: false, error: '只能修改自己的账号' });
          }
          const action = bindMatch[2]; // bind-email | bind-phone | unbind-email | unbind-phone
          const kind = action.slice(action.indexOf('-') + 1); // email | phone
          const isBind = action.startsWith('bind-');
          const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
          const accounts = readAccounts();
          const acc = accounts[key] || { login: key, passHash: '', name: user.name || user.login, createdAt: now() };

          if (isBind) {
            const target = String((kind === 'email' ? body.email : body.phone) || '').trim();
            if (kind === 'email') {
              if (!validEmail(target)) return sendJSON(res, 400, { success: false, error: '邮箱格式不正确' });
              const owner = findAccountByEmail(target);
              if (owner && String(owner.login).toLowerCase() !== key) {
                return sendJSON(res, 400, { success: false, error: '该邮箱已被其他账号绑定' });
              }
            } else {
              if (!validPhone(target)) return sendJSON(res, 400, { success: false, error: '手机号格式不正确' });
              const owner = findAccountByPhone(target);
              if (owner && String(owner.login).toLowerCase() !== key) {
                return sendJSON(res, 400, { success: false, error: '该手机号已被其他账号绑定' });
              }
            }
            const code = String(body.code || '').trim();
            const codeK = codeKey(kind === 'email' ? 'mail' : 'phone', target);
            cleanCodes();
            const entry = CODES.get(codeK);
            if (!entry) return sendJSON(res, 400, { success: false, error: '验证码不存在或已过期，请重新获取' });
            if (now() - entry.at > CODE_TTL) { CODES.delete(codeK); return sendJSON(res, 400, { success: false, error: '验证码已过期，请重新获取' }); }
            if (entry.tries >= CODE_TRIES_MAX) { CODES.delete(codeK); return sendJSON(res, 400, { success: false, error: '验证码错误次数过多，请重新获取' }); }
            if (entry.code !== code) { entry.tries++; return sendJSON(res, 400, { success: false, error: '验证码错误' }); }
            CODES.delete(codeK);
            if (kind === 'email') acc.email = target; else acc.phone = target;
          } else {
            // 解绑
            if (kind === 'email') delete acc.email; else delete acc.phone;
          }
          acc.updatedAt = now();
          accounts[key] = acc;
          writeAccounts(accounts);
          sendJSON(res, 200, { success: true, email: acc.email || '', phone: acc.phone || '' });
          return;
        }

        // 设置 / 修改登录密码（认证登录用户初始无密码，可在此补设；已设密码的需验证原密码）
        const pwMatch = pathname.match(/^\/api\/users\/([^/]+)\/password$/);
        if (pwMatch) {
          if (req.method !== 'POST') return sendJSON(res, 405, { success: false, error: '仅支持 POST' });
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          if (String(user.login).toLowerCase() !== pwMatch[1].toLowerCase()) {
            return sendJSON(res, 403, { success: false, error: '只能设置自己的密码' });
          }
          const body = JSON.parse((await readBody(req, 20000)).toString('utf-8') || '{}');
          const np = String(body.password || '');
          if (np.length < 6) return sendJSON(res, 400, { success: false, error: '密码至少 6 位' });
          if (body.confirm !== undefined && np !== String(body.confirm)) {
            return sendJSON(res, 400, { success: false, error: '两次输入的密码不一致' });
          }
          const accounts = readAccounts();
          const acc = accounts[pwMatch[1].toLowerCase()];
          if (!acc) return sendJSON(res, 403, { success: false, error: '仅本地账号可设置登录密码' });
          const hadPw = !!acc.passHash;
          if (hadPw && !verifyPassword(String(body.oldPassword || ''), acc.passHash)) {
            return sendJSON(res, 400, { success: false, error: '原密码不正确' });
          }
          acc.passHash = hashPassword(np);
          acc.updatedAt = now();
          writeAccounts(accounts);
          sendJSON(res, 200, { success: true, hasPassword: true, message: hadPw ? '密码已修改' : '密码已设置' });
          return;
        }

        // 更新简介（本人）
        const profMatch = pathname.match(/^\/api\/users\/([^/]+)\/profile$/);
        if (profMatch && req.method === 'PUT') {
          if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
          if (String(user.login).toLowerCase() !== profMatch[1].toLowerCase()) {
            return sendJSON(res, 403, { success: false, error: '只能编辑自己的资料' });
          }
          const body = JSON.parse((await readBody(req, 20000)) || '{}');
          let users = readUsers();
          const key = String(user.login).toLowerCase();
          if (!users[key]) {
            ensureUserProfile(user);
            users = readUsers();
          }
          const p = users[key];
          if (typeof body.bio === 'string') p.bio = body.bio.slice(0, 120).trim();
          if (typeof body.mailNotify === 'boolean') p.mailNotify = body.mailNotify;
          p.updatedAt = now();
          writeUsers(users);
          sendJSON(res, 200, { success: true, profile: { login: p.login, name: p.name, bio: p.bio, mailNotify: p.mailNotify !== false } });
          return;
        }

        // 头像 / 横幅：GET 公开读图，POST 仅本人上传
        const uMediaMatch = pathname.match(/^\/api\/users\/([^/]+)\/(avatar|banner)$/);
        if (uMediaMatch) {
          const key = uMediaMatch[1].toLowerCase();
          const kind = uMediaMatch[2]; // avatar | banner
          const dir = kind === 'avatar' ? AVATAR_DIR : BANNER_DIR;
          if (req.method === 'GET') {
            const p = readUsers()[key];
            const fname = p && (kind === 'avatar' ? p.avatarFile : p.bannerFile);
            if (!fname) return sendJSON(res, 404, { success: false, error: '未设置' });
            const filePath = path.join(dir, fname);
            if (!fs.existsSync(filePath)) return sendJSON(res, 404, { success: false, error: '文件不存在' });
            const ext = path.extname(fname).slice(1).toLowerCase();
            const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[ext] || 'application/octet-stream';
            res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
            fs.createReadStream(filePath).pipe(res);
            return;
          }
          if (req.method === 'POST') {
            if (!user) return sendJSON(res, 401, { success: false, error: '请先登录' });
            if (String(user.login).toLowerCase() !== key) {
              return sendJSON(res, 403, { success: false, error: '只能修改自己的头像/横幅' });
            }
            const MAX = kind === 'avatar' ? 2 * 1024 * 1024 : 4 * 1024 * 1024;
            let fd;
            try {
              fd = await parseMultipart(req, MAX + 65536);
            } catch (e) {
              return sendJSON(res, 400, { success: false, error: '上传失败: ' + e.message });
            }
            const file = fd.file;
            if (!file || !file.buffer || !file.buffer.length) {
              return sendJSON(res, 400, { success: false, error: '未收到图片文件' });
            }
            if (file.size > MAX) {
              return sendJSON(res, 400, { success: false, error: '图片过大，最大 ' + Math.round(MAX / 1048576) + 'MB' });
            }
            const ext = (path.extname(file.filename || '').slice(1) || '').toLowerCase();
            if (!['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) {
              return sendJSON(res, 400, { success: false, error: '仅支持 jpg/png/gif/webp 图片' });
            }
            const fname = key + '-' + Date.now() + '.' + ext;
            fs.writeFileSync(path.join(dir, fname), file.buffer);
            // 清理该用户旧文件（同名前缀）
            try {
              for (const f of fs.readdirSync(dir)) {
                if (f.startsWith(key + '-') && f !== fname) fs.rmSync(path.join(dir, f), { force: true });
              }
            } catch (e) {}
            let users = readUsers();
            if (!users[key]) {
              ensureUserProfile(user); // 首次建档并写盘
              users = readUsers();     // 重新读取，避免覆盖新档案
            }
            const p = users[key];
            if (kind === 'avatar') p.avatarFile = fname; else p.bannerFile = fname;
            p.updatedAt = now();
            writeUsers(users);
            sendJSON(res, 200, { success: true, url: mediaUrl(key, kind, fname) });
            return;
          }
        }

        // 用户作品列表
        const uWorksMatch = pathname.match(/^\/api\/users\/([^/]+)\/works$/);
        if (uWorksMatch && req.method === 'GET') {
          const key = uWorksMatch[1].toLowerCase();
          let list = Object.values(readWorks())
            .filter(w => String(w.authorLogin || '').toLowerCase() === key)
            .sort((a, b) => b.createdAt - a.createdAt);
          if (!user || (String(user.login).toLowerCase() !== key && !isAdmin(user))) {
            list = list.filter(w => !w.hidden);
          }
          sendJSON(res, 200, {
            success: true,
            works: list.map(w => ({
              id: w.id, title: w.title, category: w.category, type: w.type,
              authorName: w.authorName, authorLogin: w.authorLogin || '',
              createdAt: w.createdAt, hidden: w.hidden, hasCover: !!w.cover,
              description: w.description, stats: w.stats
            }))
          });
          return;
        }

        // 用户仓库列表（经 8091，公开 + 本人/管理员可见私有）
        const uReposMatch = pathname.match(/^\/api\/users\/([^/]+)\/repos$/);
        if (uReposMatch && req.method === 'GET') {
          const key = uReposMatch[1].toLowerCase();
          let gData;
          try {
            const g = await fetchJSON(GIT_SERVICE + '/internal/repos', {
              method: 'GET', headers: { 'X-Internal-Secret': GIT_INTERNAL_SECRET }
            });
            gData = JSON.parse(g.body || '{}');
          } catch (e) { gData = { repos: [] }; }
          let repos = Array.isArray(gData.repos) ? gData.repos.filter(r => String(r.owner || '').toLowerCase() === key) : [];
          if (!user || (String(user.login).toLowerCase() !== key && !isAdmin(user))) {
            repos = repos.filter(r => r.visibility !== 'private');
          }
          repos.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          sendJSON(res, 200, { success: true, repos });
          return;
        }

        // 用户资料 + 统计
        const uMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
        if (uMatch && req.method === 'GET') {
          let p = findUser(uMatch[1]);
          // 本人访问自己但资料尚未建档：用会话用户信息兜底建档
          if (!p && user && String(user.login || '').toLowerCase() === uMatch[1].toLowerCase()) {
            p = ensureUserProfile(user);
          }
          if (!p) return sendJSON(res, 404, { success: false, error: '用户不存在' });
          const key = String(p.login).toLowerCase();
          const isSelf = !!(user && String(user.login).toLowerCase() === key);
          const stats = await collectUserStats(key);
          const u = {
            login: p.login,
            name: p.name || p.login,
            avatarUrl: mediaUrl(key, 'avatar', p.avatarFile) || (p.avatarUrl || ''),
            bannerUrl: mediaUrl(key, 'banner', p.bannerFile) || '',
            bio: p.bio || '',
            joinedAt: p.joinedAt || 0,
            admin: isAdmin(p),
            lvInfo: lvInfo(p.exp || 0),
            isSelf,
            stats
          };
          // 绑定信息仅本人可见
          if (isSelf) {
            const acc = readAccounts()[key];
            u.isLocal = !!acc;
            u.githubBound = !!(acc && acc.githubId);
            u.githubLogin = (acc && acc.githubLogin) || '';
            u.giteeBound = !!(acc && acc.giteeId);
            u.giteeLogin = (acc && acc.giteeLogin) || '';
            u.email = (acc && acc.email) || '';
            u.phone = (acc && acc.phone) || '';
            u.hasPassword = !!(acc && acc.passHash);
            u.mailNotify = p.mailNotify !== false;
          }
          sendJSON(res, 200, { success: true, user: u });
          return;
        }

        if (pathname === '/api/health') {
          sendJSON(res, 200, { success: true, service: 'gitmkc', time: now() });
          return;
        }

        sendJSON(res, 404, { success: false, error: '接口不存在: ' + pathname });
      }
    }
  } catch (e) {
    console.error('[gitmkc] 请求异常:', e);
    try { sendJSON(res, 500, { success: false, error: '服务器内部错误' }); } catch (e2) {}
  }
});

ensureDirs();
initDb();
server.listen(PORT, () => {
  console.log(`[gitmkc] 创作平台后端已启动: http://127.0.0.1:${PORT}`);
  console.log('[gitmkc] 已启用 SQLite 存储，与小黑窝完全隔离');
  syncSessionsFile(readSessions()); // 启动回填，让 8091 git 服务立即读到现有会话
});
