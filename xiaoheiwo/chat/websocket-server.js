#!/usr/bin/env node

const WebSocket = require('ws');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const zlib = require('zlib');
const crypto = require('crypto');
let mammoth = null;
try {
    mammoth = require('mammoth');
} catch (e) {
    console.warn('[Fan] mammoth 未安装，Word 导入功能不可用:', e.message);
}

// 客户端 SDK HTTP API 模块（为 Windows / Android 客户端提供 RESTful API）
const clientApi = require('./client-api');

// 数据库存储层（MySQL 为主 + JSON 双写，连接失败自动降级为纯文件）
const db = require('../../server/db.js');
db.init();

const httpServer = http.createServer(handleHttpRequest);
httpServer.listen(8081, '0.0.0.0', () => {
    console.log('  HTTP 服务地址: http://localhost:8081');
});

// 指向整个 xiaoheiwo 项目根目录
const XIAOHEIWO_ROOT = path.resolve(__dirname, '..');

const uploadDir = path.join(__dirname, 'uploads/avatars');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}
const usersDataFile = path.join(dataDir, 'users.json');
const roomsDataFile = path.join(dataDir, 'rooms.json');
const forumDataFile = path.join(dataDir, 'forum.json');

// 通行证数据（与 server/pass-server.js 同目录，均在项目根 yaoling-data）
const PASS_DATA_DIR = path.resolve(__dirname, '../../../yaoling-data');
const PASS_TOKENS_FILE = path.join(PASS_DATA_DIR, 'yaoling-tokens.json');

// 校验通行证令牌/站点令牌:返回 { username, userId, site, type } 或 null
function verifyPassToken(passToken) {
    if (!passToken || typeof passToken !== 'string') return null;
    try {
        if (!fs.existsSync(PASS_TOKENS_FILE)) return null;
        const tokens = JSON.parse(fs.readFileSync(PASS_TOKENS_FILE, 'utf-8'));
        const entry = tokens[passToken];
        if (!entry) return null;
        if (!entry.expiresAt || entry.expiresAt < Date.now()) {
            delete tokens[passToken];
            fs.writeFileSync(PASS_TOKENS_FILE, JSON.stringify(tokens, null, 2));
            return null;
        }
        return entry;
    } catch (e) {
        console.error('[Chat] 校验通行证凭证失败:', e.message);
        return null;
    }
}

const fanArtDir = path.join(dataDir, 'fan-artworks');
const fanNovelDir = path.join(dataDir, 'fan-novels');
if (!fs.existsSync(fanArtDir)) {
    fs.mkdirSync(fanArtDir, { recursive: true });
}
if (!fs.existsSync(fanNovelDir)) {
    fs.mkdirSync(fanNovelDir, { recursive: true });
}
const fanArtListFile = path.join(dataDir, 'fan-artworks.json');
const fanNovelListFile = path.join(dataDir, 'fan-novels.json');

const FAN_ROOT = path.join(XIAOHEIWO_ROOT, 'fan');
const FAN_DATA_DIR = path.join(FAN_ROOT, 'data');
const FAN_UPLOADS_DIR = path.join(FAN_ROOT, 'uploads');
if (!fs.existsSync(FAN_DATA_DIR)) {
    fs.mkdirSync(FAN_DATA_DIR, { recursive: true });
}
if (!fs.existsSync(FAN_UPLOADS_DIR)) {
    fs.mkdirSync(FAN_UPLOADS_DIR, { recursive: true });
}
const FAN_WORKS_FILE = path.join(FAN_DATA_DIR, 'works.json');
const FAN_COMMENTS_FILE = path.join(FAN_DATA_DIR, 'comments.json');
const FAN_INTERACTIONS_FILE = path.join(FAN_DATA_DIR, 'interactions.json');
const FAN_RELATIONS_FILE = path.join(FAN_DATA_DIR, 'relations.json');
const FAN_TAGS_FILE = path.join(FAN_DATA_DIR, 'tags.json');
const FAN_USERS_FILE = path.join(FAN_DATA_DIR, 'users.json');

// 插件市场
const PLUGIN_DIR = path.join(__dirname, 'plugins');
const PLUGIN_MARKET_META_FILE = path.join(PLUGIN_DIR, 'market-meta.json');
const PLUGIN_CATEGORIES = ['tools', 'fun', 'chat', 'theme', 'media', 'other'];

// 读取插件市场元数据（分类/上传者/下载数等）
function readPluginMarketMeta() {
    const fromDb = db.read(PLUGIN_MARKET_META_FILE);
    if (fromDb !== undefined) return fromDb;
    try {
        if (fs.existsSync(PLUGIN_MARKET_META_FILE)) {
            return JSON.parse(fs.readFileSync(PLUGIN_MARKET_META_FILE, 'utf-8'));
        }
    } catch (e) {
        console.error('[PluginMarket] 读取元数据失败:', e.message);
    }
    return {};
}

function writePluginMarketMeta(meta) {
    db.write(PLUGIN_MARKET_META_FILE, meta);
    try {
        fs.writeFileSync(PLUGIN_MARKET_META_FILE, JSON.stringify(meta, null, 2), 'utf-8');
        return true;
    } catch (e) {
        console.error('[PluginMarket] 写入元数据失败:', e.message);
        return false;
    }
}

// 插件开发者专属头衔
// 开发者上传插件时有几率获得专属头衔，头衔在聊天室/论坛全局通用
const PLUGIN_TITLES = ['插件达人', '模组大师', '创意工坊之星', '黑科技研究员', '造物主'];
// 获得概率（0~1），可用环境变量 PLUGIN_TITLE_RATE 调整，默认 12%
const PLUGIN_TITLE_RATE = Math.min(Math.max(parseFloat(process.env.PLUGIN_TITLE_RATE || '0.12') || 0.12, 0), 1);

// 概率授予头衔：已有头衔的用户不再重复授予；头衔全局唯一（专属）
function maybeGrantPluginTitle(userInfo) {
    if (!userInfo) return null;
    if (userInfo.title) return null;
    if (Math.random() >= PLUGIN_TITLE_RATE) return null;
    const usedTitles = new Set();
    for (const u of users.values()) {
        if (u.id !== userInfo.id && u.title) usedTitles.add(u.title);
    }
    const pool = PLUGIN_TITLES.filter(t => !usedTitles.has(t));
    if (pool.length === 0) return null;
    const title = pool[Math.floor(Math.random() * pool.length)];
    userInfo.title = title;
    saveUsersData();
    console.log(`[Title] ${userInfo.nickname}(${userInfo.username}) 上传插件获得专属头衔: ${title}`);
    return title;
}

// 将头衔同步到该用户的在线连接，并向全房间广播在线列表刷新
function applyTitleToOnlineClients(userId, title) {
    let changed = false;
    onlineUsers.forEach((client) => {
        if (client.clientData && String(client.clientData.id) === String(userId)) {
            client.clientData.title = title || client.clientData.title || '';
            changed = true;
        }
    });
    if (!changed) return;
    rooms.forEach((roomInfo, roomId) => {
        roomInfo.users.forEach((clientId) => {
            const client = onlineUsers.get(clientId);
            if (client) sendOnlineUsers(client, roomId);
        });
    });
}

// 作者快照 + 实时头衔补齐：论坛各处渲染统一带 title
function enrichAuthor(author) {
    if (!author || typeof author !== 'object') return author;
    const out = Object.assign({}, author);
    if (!out.title) {
        const u = findUserByIdentifier(author.id || author.username);
        if (u && u.title) out.title = u.title;
    }
    return out;
}

// 上传插件到插件市场（无需审核，直接入库）
async function pluginMarketUpload(req, res) {
    try {
        const { fields, file } = await parseMultipart(req, 100 * 1024 * 1024);
        if (!file) {
            sendJSON(res, 400, { success: false, error: '缺少插件文件' });
            return;
        }
        const ext = path.extname(file.filename).toLowerCase();
        if (ext !== '.ctpark' && ext !== '.mlpack') {
            sendJSON(res, 400, { success: false, error: '仅支持 .ctpark 或 .mlpack 插件文件' });
            return;
        }
        const category = PLUGIN_CATEGORIES.includes(fields.category) ? fields.category : 'other';
        const type = fields.type === 'miniprogram' ? 'miniprogram' : 'plugin';
        const author = String(fields.author || '').slice(0, 30) || '匿名用户';
        const note = String(fields.note || '').slice(0, 200);

        if (!fs.existsSync(PLUGIN_DIR)) fs.mkdirSync(PLUGIN_DIR, { recursive: true });

        // 生成安全文件名：保留原文件名，若冲突则加时间戳前缀
        let baseName = path.basename(file.filename).replace(/[\\/:"*?<>|]/g, '_').slice(0, 80);
        let targetName = baseName;
        let counter = 1;
        while (fs.existsSync(path.join(PLUGIN_DIR, targetName))) {
            targetName = `${Date.now()}_${baseName}`;
            counter++;
            if (counter > 20) break;
        }

        const targetPath = path.join(PLUGIN_DIR, targetName);
        fs.writeFileSync(targetPath, file.buffer);

        // 更新市场元数据
        const meta = readPluginMarketMeta();
        meta[targetName] = {
            type,
            category,
            author,
            note,
            uploadTime: Date.now(),
            size: file.size,
            downloads: 0,
            originalName: file.filename
        };
        writePluginMarketMeta(meta);

        // 关联登录用户：上传插件有几率获得专属头衔（聊天室/论坛通用）
        let grantee = null;
        const uid = String(fields.userId || '');
        const uname = String(fields.username || '');
        if (uid) grantee = findUserByIdentifier(uid);
        if (!grantee && uname) grantee = findUserByIdentifier(uname);
        let titleGranted = '';
        if (grantee) {
            const granted = maybeGrantPluginTitle(grantee);
            if (granted) {
                titleGranted = granted;
                applyTitleToOnlineClients(grantee.id, granted);
                // 若该用户在线，实时推送个人事件，前端立即更新自己的头衔
                onlineUsers.forEach((client) => {
                    if (client.clientData && String(client.clientData.id) === String(grantee.id)) {
                        sendMessage(client, {
                            type: 'title_granted',
                            data: { success: true, title: granted, message: '恭喜！你上传插件获得了专属头衔：' + granted }
                        });
                    }
                });
            }
        }

        console.log(`[PluginMarket] ${author} 上传插件: ${targetName} (${category})`);
        sendJSON(res, 200, {
            success: true,
            filename: targetName,
            category,
            message: '插件上传成功',
            title: (grantee && grantee.title) || '',
            titleGranted: titleGranted
        });
    } catch (e) {
        console.error('[PluginMarket] 上传失败:', e);
        sendJSON(res, 500, { success: false, error: '上传失败: ' + e.message });
    }
}

// 获取插件市场列表（目录扫描 + 元数据合并）
function pluginMarketList(req, res) {
    try {
        if (!fs.existsSync(PLUGIN_DIR)) {
            sendJSON(res, 200, { success: true, plugins: [] });
            return;
        }
        const meta = readPluginMarketMeta();
        let files = [];
        try {
            files = fs.readdirSync(PLUGIN_DIR).filter(f =>
                (f.endsWith('.ctpark') || f.endsWith('.mlpack')) && !f.startsWith('_')
            );
        } catch (e) {
            files = [];
        }
        const plugins = files.map(f => {
            let stat = null;
            try { stat = fs.statSync(path.join(PLUGIN_DIR, f)); } catch (e) {}
            const m = meta[f] || {};
            return {
                filename: f,
                type: m.type === 'miniprogram' ? 'miniprogram' : 'plugin',
                category: m.category || 'other',
                author: m.author || '未知作者',
                note: m.note || '',
                uploadTime: m.uploadTime || (stat ? stat.mtimeMs : 0),
                size: m.size || (stat ? stat.size : 0),
                downloads: m.downloads || 0
            };
        });
        plugins.sort((a, b) => b.uploadTime - a.uploadTime);
        sendJSON(res, 200, { success: true, plugins });
    } catch (e) {
        console.error('[PluginMarket] 列表获取失败:', e);
        sendJSON(res, 500, { success: false, error: '列表获取失败: ' + e.message });
    }
}

// 下载计数
function pluginMarketDownload(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const filename = url.searchParams.get('file') || '';
        const safeName = path.basename(filename);
        const meta = readPluginMarketMeta();
        if (meta[safeName]) {
            meta[safeName].downloads = (meta[safeName].downloads || 0) + 1;
            writePluginMarketMeta(meta);
        }
        sendJSON(res, 200, { success: true });
    } catch (e) {
        sendJSON(res, 200, { success: false });
    }
}

let roomCounter = 1000;

const wss = new WebSocket.Server({ port: 8080, path: '/ws' });

const onlineUsers = new Map();

const rooms = new Map([
    ['general', {
        id: 'general',
        name: '默认房间',
        description: '所有人都可以加入的公共房间',
        password: null,
        createdBy: 'system',
        createdAt: Date.now(),
        users: new Set(),
        defaultPlugins: [],
        type: 'chat'
    }],
    ['forum', {
        id: 'forum',
        name: '默认房间2 - 论坛',
        description: '论坛模式：多板块讨论区，发帖/回复/点赞/置顶/加精',
        password: null,
        createdBy: 'system',
        createdAt: Date.now(),
        users: new Set(),
        defaultPlugins: [],
        type: 'forum'
    }]
]);

let forumBoards = [
    { id: 'general_discuss', name: '综合讨论', description: '自由话题，什么都可以聊', sortOrder: 1 },
    { id: 'tech_share',      name: '技术分享', description: '技术文章、教程、工具推荐', sortOrder: 2 },
    { id: 'water',           name: '灌水闲聊', description: '日常水帖、闲聊吹水', sortOrder: 5 },
    { id: 'announce',        name: '公告反馈', description: '站点公告、功能建议、Bug反馈', sortOrder: 6 }
];

let forumThreads = [];

let forumThreadIdCounter = 1;

let forumPostIdCounter = 1;

let forumNotes = [];
let forumNoteIdCounter = 1;
const FORUM_MAX_THREADS = 5000;
const FORUM_MAX_POSTS_PER_THREAD = 500;

const users = new Map();

const PASSWORD_SALT = 'luoxiaohei_chat_salt_2026';
const PASSWORD_HASH_PREFIX = 'sha256:';

function hashPassword(password) {
    return crypto.createHash('sha256').update(PASSWORD_SALT + password).digest('hex');
}

function verifyPassword(password, storedPassword, isHashed) {
    if (isHashed || storedPassword.startsWith(PASSWORD_HASH_PREFIX)) {
        const hashValue = storedPassword.startsWith(PASSWORD_HASH_PREFIX) 
            ? storedPassword.substring(PASSWORD_HASH_PREFIX.length) 
            : storedPassword;
        const inputHash = hashPassword(password);
        const hashBuf = Buffer.from(inputHash, 'hex');
        const verifyBuf = Buffer.from(hashValue, 'hex');
        if (hashBuf.length !== verifyBuf.length) return false;
        return crypto.timingSafeEqual(hashBuf, verifyBuf);
    }
    return password === storedPassword;
}

const verificationCodes = new Map();

const emailConfig = {
    host: 'smtpdm.aliyun.com',
    port: 25,
    secure: false,
    auth: {
        user: 'lxhct@umrc.cn',
        pass: '5D7ugrCeM64NjsTu6Fi'
    }
};

const transporter = nodemailer.createTransport(emailConfig);

const bannedUsers = new Map();

const rateLimit = new Map();
const MAX_REQUESTS_PER_MINUTE = 60;

const SENSITIVE_WORDS = [
    'fuck', 'shit', 'bitch', 'asshole', 'porn', 'sex', 'xxx', 'nude',
    'admin', 'root', 'system', 'eval', 'exec', 'javascript', 'script',
    'onload', 'onerror', 'onclick', 'iframe', 'svg/onload', 'data:'
];

// HTML 转义函数（用于 txt 转 HTML 在线阅读）
function escapeHtml(input) {
    if (input === undefined || input === null) return '';
    return String(input)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// XSS过滤函数
function sanitizeInput(input) {
    if (!input || typeof input !== 'string') return input;
    
    return input
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe[^>]*>[\s\S]*?<\/iframe>/gi, '')
        .replace(/<img[^>]*>/gi, '')
        .replace(/<svg[^>]*>[\s\S]*?<\/svg>/gi, '')
        .replace(/javascript:/gi, '')
        .replace(/vbscript:/gi, '')
        .replace(/onload\s*=/gi, '')
        .replace(/onerror\s*=/gi, '')
        .replace(/onclick\s*=/gi, '')
        .replace(/onmouseover\s*=/gi, '')
        .replace(/onkeydown\s*=/gi, '')
        .replace(/data:/gi, '')
        .replace(/alert\(/gi, '')
        .replace(/eval\(/gi, '')
        .replace(/document\.cookie/gi, '')
        .replace(/window\.location/gi, '')
        .trim();
}

function truncateInput(input, maxLength) {
    if (!input) return input;
    if (typeof input === 'string' && input.length > maxLength) {
        return input.substring(0, maxLength);
    }
    return input;
}

// 引用消息快照：仅保留摘要字段并做安全清理，避免注入
function buildReplyTo(rawReplyTo) {
    if (!rawReplyTo || typeof rawReplyTo !== 'object') return null;
    return {
        id: String(rawReplyTo.id || '').slice(0, 100),
        senderName: sanitizeInput(String(rawReplyTo.senderName || '')).slice(0, 50),
        content: truncateInput(sanitizeInput(String(rawReplyTo.content || '')), 200),
        type: String(rawReplyTo.type || 'text').slice(0, 20)
    };
}

function containsSensitiveWords(input) {
    if (!input || typeof input !== 'string') return false;
    const lowerInput = input.toLowerCase();
    return SENSITIVE_WORDS.some(word => lowerInput.includes(word));
}

function containsSQLInjection(input) {
    if (!input || typeof input !== 'string') return false;
    const sqlPatterns = [
        /union\s+select/i, /select\s+\*/i, /insert\s+into/i, /update\s+\w+/i,
        /delete\s+from/i, /drop\s+table/i, /alter\s+table/i, /truncate/i,
        /exec\s+/i, /execute\s+/i, /xp_/i, /sp_/i, /--/, /\|\|/, /&&/,
        /\(\)\s*\{/, /sleep\(/i, /benchmark\(/i, /load_file/i, /outfile/i
    ];
    return sqlPatterns.some(pattern => pattern.test(input));
}

function checkRateLimit(ip) {
    const now = Date.now();
    const record = rateLimit.get(ip);
    
    if (!record) {
        rateLimit.set(ip, { count: 1, lastTime: now });
        return true;
    }
    
    if (now - record.lastTime > 60000) {
        rateLimit.set(ip, { count: 1, lastTime: now });
        return true;
    }
    
    if (record.count >= MAX_REQUESTS_PER_MINUTE) {
        return false;
    }
    
    record.count++;
    return true;
}

function isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
}

function isValidUsername(username) {
    if (!username || typeof username !== 'string') return false;
    const usernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
    return usernameRegex.test(username);
}

function isValidPassword(password) {
    if (!password || typeof password !== 'string') return false;
    return password.length >= 6;
}

function isValidCode(code) {
    if (!code || typeof code !== 'string') return false;
    const codeRegex = /^\d{6}$/;
    return codeRegex.test(code);
}

function sendError(ws, message) {
    ws.send(JSON.stringify({
        type: 'error',
        data: { success: false, message }
    }));
}

const announcements = [];

const friendships = new Map();

// 单向关注系统：Map<userId, Set<targetUserId>>
const followings = new Map();
// 活动记录：Map<userId, Array<{type, target, timestamp}>>
const userActivities = new Map();

const privateMessageHistory = new Map();

const MAX_HISTORY_MESSAGES = 100;

// 历史消息持久化（不驻留内存，old_data 目录）
const HISTORY_DIR = path.join(__dirname, 'old_data');
if (!fs.existsSync(HISTORY_DIR)) {
    fs.mkdirSync(HISTORY_DIR, { recursive: true });
}

function sanitizeRoomIdForFile(roomId) {
    return String(roomId).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getHistoryFilePath(roomId) {
    return path.join(HISTORY_DIR, `messages_${sanitizeRoomIdForFile(roomId)}.json`);
}

// 读取房间历史（以磁盘文件为准，不常驻内存）
function getRoomHistory(roomId) {
    try {
        const fromDb = db.read(getHistoryFilePath(roomId));
        if (fromDb !== undefined) return fromDb;
        const filePath = getHistoryFilePath(roomId);
        if (fs.existsSync(filePath)) {
            const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
            if (Array.isArray(data)) return data;
        }
    } catch (err) {
        console.error(`[历史] 读取房间 ${roomId} 历史失败:`, err.message);
    }
    return [];
}

// 保存房间历史到磁盘
function saveRoomHistory(roomId, history) {
    try {
        db.write(getHistoryFilePath(roomId), history);
        fs.writeFileSync(getHistoryFilePath(roomId), JSON.stringify(history));
    } catch (err) {
        console.error(`[历史] 保存房间 ${roomId} 历史失败:`, err.message);
    }
}

// 追加一条消息并落盘
function pushRoomHistory(roomId, message) {
    let history = getRoomHistory(roomId);
    history.push(message);
    if (history.length > MAX_HISTORY_MESSAGES) {
        history = history.slice(-MAX_HISTORY_MESSAGES);
    }
    saveRoomHistory(roomId, history);
    return history;
}

// 删除房间历史文件
function deleteRoomHistory(roomId) {
    try {
        db.remove(getHistoryFilePath(roomId));
        const filePath = getHistoryFilePath(roomId);
        if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
    } catch (err) {
        console.error(`[历史] 删除房间 ${roomId} 历史失败:`, err.message);
    }
}

// 删除房间内单条消息并落盘
function removeRoomHistoryMessage(roomId, messageId) {
    const history = getRoomHistory(roomId);
    const index = history.findIndex(m => m && ((m.data && m.data.id === messageId) || m.id === messageId));
    if (index === -1) return false;
    history.splice(index, 1);
    saveRoomHistory(roomId, history);
    return true;
}

let messageCount = 0;

function loadUsersData() {
    try {
        // 优先从 MySQL 缓存读取，无则读 JSON 文件
        let savedUsers = db.read(usersDataFile);
        if (savedUsers === undefined && fs.existsSync(usersDataFile)) {
            savedUsers = JSON.parse(fs.readFileSync(usersDataFile, 'utf8'));
        }
        if (savedUsers) {
            savedUsers.forEach(user => {
                users.set(user.username, user);
                // 安全:重建索引,避免重启后关注关系/活动记录缺失
                friendships.set(user.id, friendships.get(user.id) || new Set());
                followings.set(user.id, followings.get(user.id) || new Set());
                userActivities.set(user.id, userActivities.get(user.id) || []);
            });
            console.log(`[${new Date().toLocaleString()}] 已加载 ${savedUsers.length} 个用户数据`);
            return true;
        }
    } catch (err) {
        console.error('加载用户数据失败:', err);
    }
    return false;
}

function saveUsersData() {
    try {
        const usersArray = Array.from(users.values());
        db.write(usersDataFile, usersArray);
        fs.writeFileSync(usersDataFile, JSON.stringify(usersArray, null, 2));
        console.log(`[${new Date().toLocaleString()}] 用户数据已保存`);
    } catch (err) {
        console.error('保存用户数据失败:', err);
    }
}

function loadRoomsData() {
    try {
        // 优先从 MySQL 缓存读取，无则读 JSON 文件
        let savedRooms = db.read(roomsDataFile);
        if (savedRooms === undefined && fs.existsSync(roomsDataFile)) {
            savedRooms = JSON.parse(fs.readFileSync(roomsDataFile, 'utf8'));
        }
        if (savedRooms) {
            savedRooms.forEach(room => {
                room.users = new Set();
                rooms.set(room.id, room);
                const numId = parseInt(room.id);
                if (!isNaN(numId) && numId > roomCounter) {
                    roomCounter = numId;
                }
            });
            console.log(`[${new Date().toLocaleString()}] 已加载 ${savedRooms.length} 个房间数据`);
        }
    } catch (err) {
        console.error('加载房间数据失败:', err);
    }
}

function saveRoomsData() {
    try {
        const roomsArray = [];
        rooms.forEach((roomInfo, roomId) => {
            // general 和 forum 是系统固定房间，不持久化为动态房间
            if (roomId === 'general' || roomId === 'forum') return;
            roomsArray.push({
                id: roomInfo.id,
                name: roomInfo.name,
                description: roomInfo.description || '',
                password: roomInfo.password,
                createdBy: roomInfo.createdBy,
                createdAt: roomInfo.createdAt,
                permanent: roomInfo.permanent || false,
                defaultPlugins: roomInfo.defaultPlugins || []
            });
        });
        fs.writeFileSync(roomsDataFile, JSON.stringify(roomsArray, null, 2));
        db.write(roomsDataFile, roomsArray);
    } catch (err) {
        console.error('保存房间数据失败:', err);
    }
}

function loadForumData() {
    try {
        let saved = db.read(forumDataFile);
        if (saved === undefined && fs.existsSync(forumDataFile)) {
            const data = fs.readFileSync(forumDataFile, 'utf8');
            saved = JSON.parse(data);
        }
        if (Array.isArray(saved.boards) && saved.boards.length > 0) {
            forumBoards = saved.boards;
        }
        if (Array.isArray(saved.threads)) {
            forumThreads = saved.threads;
        }
        if (typeof saved.threadIdCounter === 'number' && saved.threadIdCounter >= forumThreadIdCounter) {
            forumThreadIdCounter = saved.threadIdCounter;
        }
        if (typeof saved.postIdCounter === 'number' && saved.postIdCounter >= forumPostIdCounter) {
            forumPostIdCounter = saved.postIdCounter;
        }

        if (Array.isArray(saved.notes)) {
            forumNotes = saved.notes;
        }
        if (typeof saved.noteIdCounter === 'number' && saved.noteIdCounter >= forumNoteIdCounter) {
            forumNoteIdCounter = saved.noteIdCounter;
        }
        // 为笔记补齐 reactions 字段
        forumNotes.forEach(n => {
            if (!n.reactions) n.reactions = {};
            if (!n.reactionUsers) n.reactionUsers = {};
        });
        forumThreads.forEach(t => {
            t.likedBy = new Set(t.likedBy || []);
            if (Array.isArray(t.posts)) {
                t.posts.forEach(p => { p.likedBy = new Set(p.likedBy || []); });
            }
        });
        console.log(`[${new Date().toLocaleString()}] 已加载论坛数据: ${forumThreads.length} 个帖子`);
    } catch (err) {
        console.error('加载论坛数据失败:', err);
    }
}

function saveForumData() {
    try {
        const serializable = {
            boards: forumBoards,
            threads: forumThreads.map(t => ({
                id: t.id,
                boardId: t.boardId,
                title: t.title,
                content: t.content,
                contentType: t.contentType || 'text',
                author: t.author,
                createdAt: t.createdAt,
                updatedAt: t.updatedAt || null,
                pinned: !!t.pinned,
                essence: !!t.essence,
                locked: !!t.locked,
                views: t.views || 0,
                tags: t.tags || [],
                likedBy: Array.from(t.likedBy || []),
                posts: (t.posts || []).map(p => ({
                    id: p.id,
                    content: p.content,
                    contentType: p.contentType || 'text',
                    author: p.author,
                    createdAt: p.createdAt,
                    updatedAt: p.updatedAt || null,
                    likedBy: Array.from(p.likedBy || []),
                    floor: p.floor || 1
                }))
            })),
            notes: forumNotes.map(n => ({
                id: n.id,
                authorId: n.authorId,
                author: n.author,
                content: n.content,
                createdAt: n.createdAt,
                renoteId: n.renoteId || null,
                quoteId: n.quoteId || null,
                replyId: n.replyId || null,
                reactions: n.reactions || {},
                tags: n.tags || [],
                visibility: n.visibility || 'public'
            })),
            threadIdCounter: forumThreadIdCounter,
            postIdCounter: forumPostIdCounter,
            noteIdCounter: forumNoteIdCounter
        };
        fs.writeFileSync(forumDataFile, JSON.stringify(serializable, null, 2));
        db.write(forumDataFile, serializable);
    } catch (err) {
        console.error('保存论坛数据失败:', err);
    }
}

const hasSavedData = loadUsersData();
loadRoomsData();
loadForumData();

// 初始化客户端 SDK API 模块（依赖注入：传入数据结构与函数）
clientApi.init({
    users, rooms, forumBoards, forumThreads, forumNotes,
    bannedUsers, onlineUsers, friendships, followings, userActivities,
    privateMessageHistory, announcements,
    // 历史消息持久化（不驻留内存）
    getRoomHistory, saveRoomHistory, pushRoomHistory,
    deleteRoomHistory, removeRoomHistoryMessage,
    WebSocket, MAX_HISTORY_MESSAGES, FORUM_MAX_THREADS, FORUM_MAX_POSTS_PER_THREAD,
    // 持久化函数
    saveUsersData, saveForumData, saveRoomsData,
    // 广播函数
    broadcastToRoom, broadcast, broadcastToForumRoom,
    // 序列化函数
    serializeThread, summarizeThread,
    // 用户查询函数
    findUserByIdentifier, findUserById, buildUserBrief,
    getFollowStats, getClientById, generateClientId,
    // 工具函数
    hashPassword, sanitizeInput, truncateInput, isValidUsername,
    recordActivity, getPrivateSessionId, extractHashtags,
    // ID 包装：服务端行内自增，这里包成函数
    nextThreadId: () => ++forumThreadIdCounter,
    nextPostId: () => ++forumPostIdCounter,
    nextNoteId: () => ++forumNoteIdCounter,
    incMessageCount: () => { messageCount++; },
    getMessageCount: () => messageCount
});

if (!hasSavedData) {
    // 安全:默认管理员密码以哈希形式存储,禁止明文落盘
    const defaultAdmin = {
        id: 'admin_001',
        username: 'admin',
        nickname: '管理员',
        password: PASSWORD_HASH_PREFIX + hashPassword('admin123'),
        avatar: '管理员',
        signature: '系统管理员',
        status: 'offline',
        joinedAt: Date.now(),
        isAdmin: true,
        isSuperAdmin: true,
        passwordHashed: true
    };
    users.set('admin', defaultAdmin);
    friendships.set(defaultAdmin.id, new Set());
    followings.set(defaultAdmin.id, new Set());
    userActivities.set(defaultAdmin.id, []);

    const tuanzhangmc = {
        id: 'admin_002',
        username: 'tuanzhangmc',
        nickname: '团长MC',
        password: PASSWORD_HASH_PREFIX + hashPassword('qq520719'),
        avatar: '团长专属',
        signature: '最高管理员',
        status: 'offline',
        joinedAt: Date.now(),
        isAdmin: true,
        isSuperAdmin: true,
        passwordHashed: true
    };
    users.set('tuanzhangmc', tuanzhangmc);
    friendships.set(tuanzhangmc.id, new Set());
    followings.set(tuanzhangmc.id, new Set());
    userActivities.set(tuanzhangmc.id, []);
    
    console.log('[初始化] 使用默认用户数据');
}

function handleHttpRequest(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Session-Token, X-Bili-Cookie, X-Bili-Session, Range');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    // 客户端 SDK API（/api/client/*）
    if (req.url.startsWith('/api/client/')) {
        const url = new URL(req.url, 'http://localhost');
        const pathname = url.pathname;
        const parts = pathname.split('/').filter(Boolean);
        clientApi.handleRequest(req, res, url, pathname, parts).then(handled => {
            if (!handled) {
                res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '未找到匹配的客户端 API 路由' }));
            }
        });
        return;
    }

    // B站 API 代理
    if (req.url.startsWith('/bili-proxy')) {
        handleBiliProxy(req, res);
        return;
    }

    if (req.url === '/upload/avatar' && req.method === 'POST') {
        handleAvatarUpload(req, res);
        return;
    }

    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const parts = pathname.split('/').filter(Boolean);

    if (pathname.startsWith('/api/fan/auth/')) {
        if (pathname === '/api/fan/auth/login' && req.method === 'POST') { fanAuthLogin(req, res); return; }
        if (pathname === '/api/fan/auth/register' && req.method === 'POST') { fanAuthRegister(req, res); return; }
        if (pathname === '/api/fan/auth/me' && req.method === 'GET') { fanAuthMe(req, res); return; }
    }

    // 管理员后台 API
    if (pathname === '/api/fan/admin/login' && req.method === 'POST') { fanAdminLogin(req, res); return; }
    if (pathname === '/api/fan/admin/stats' && req.method === 'GET') { fanAdminStats(req, res); return; }
    if (pathname === '/api/fan/admin/works' && req.method === 'GET') { fanAdminGetWorks(req, res); return; }
    if (pathname === '/api/fan/admin/users' && req.method === 'GET') { fanAdminGetUsers(req, res); return; }
    if (parts.length === 5 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'admin' && parts[3] === 'works' && parts[4]) {
        if (req.method === 'DELETE') { fanAdminDeleteWork(req, res, parts[4]); return; }
    }

    if (parts.length >= 4 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'users') {
        const uid = parts[3];
        if (parts.length === 5 && parts[4] === 'follow' && req.method === 'POST') { fanUserFollow(req, res, uid); return; }
        if (parts.length === 5 && parts[4] === 'followers' && req.method === 'GET') { fanUserFollowers(req, res, uid); return; }
        if (parts.length === 5 && parts[4] === 'followings' && req.method === 'GET') { fanUserFollowings(req, res, uid); return; }
        if (parts.length === 5 && parts[4] === 'favorites' && req.method === 'GET') { fanUserFavorites(req, res, uid); return; }
        if (parts.length === 5 && parts[4] === 'works' && req.method === 'GET') { fanUserWorks(req, res, uid); return; }
        if (parts.length === 4 && req.method === 'GET') { fanUserGet(req, res, uid); return; }
        if (parts.length === 4 && req.method === 'POST') { fanUserEdit(req, res, uid); return; }
    }

    // 同人创作私信 API（与聊天室 WebSocket 私信共享数据）
    if (pathname === '/api/fan/messages/send' && req.method === 'POST') { fanMessageSend(req, res); return; }
    if (pathname === '/api/fan/messages' && req.method === 'GET') { fanMessageHistory(req, res); return; }
    if (pathname === '/api/fan/messages/sessions' && req.method === 'GET') { fanMessageSessions(req, res); return; }

    if (pathname === '/api/fan/upload' && req.method === 'POST') { fanUpload(req, res); return; }

    if (pathname === '/api/fan/upload-avatar' && req.method === 'POST') { fanAvatarUpload(req, res); return; }

    if (pathname === '/api/fan/upload-cover' && req.method === 'POST') { fanCoverUpload(req, res); return; }

    if (pathname === '/api/fan/import-docx' && req.method === 'POST') { fanImportDocx(req, res); return; }

    if (pathname === '/api/fan/upload-banner' && req.method === 'POST') { fanBannerUpload(req, res); return; }

    // 插件市场 API
    if (pathname === '/api/plugins/upload' && req.method === 'POST') { pluginMarketUpload(req, res); return; }
    if (pathname === '/api/plugins/market' && req.method === 'GET') { pluginMarketList(req, res); return; }
    if (pathname === '/api/plugins/download-count' && req.method === 'GET') { pluginMarketDownload(req, res); return; }

    if (parts.length >= 4 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'works') {
        const wid = parts[3];
        if (parts.length === 5 && parts[4] === 'attachment' && req.method === 'POST') { fanWorkAttachment(req, res, wid); return; }
        if (parts.length === 6 && parts[4] === 'comments' && parts[5]) {
            if (req.method === 'DELETE') { fanCommentDelete(req, res, wid, parts[5]); return; }
        }
        if (parts.length === 5 && parts[4] === 'comments') {
            if (req.method === 'GET' || req.method === 'POST') { fanComments(req, res, wid); return; }
        }
        if (parts.length === 5 && parts[4] === 'favorite' && req.method === 'POST') { fanWorkFavorite(req, res, wid); return; }
        if (parts.length === 5 && parts[4] === 'like' && req.method === 'POST') { fanWorkLike(req, res, wid); return; }
        if (parts.length === 5 && parts[4] === 'interactions' && req.method === 'GET') { fanWorkInteractions(req, res, wid); return; }
        if (parts.length === 4) {
            if (req.method === 'GET' || req.method === 'PUT' || req.method === 'DELETE') { fanWorkById(req, res, wid); return; }
        }
    }

    if (pathname === '/api/fan/works' && (req.method === 'GET' || req.method === 'POST')) { fanWorks(req, res); return; }

    if (pathname === '/api/fan/tags' && req.method === 'GET') { fanTags(req, res); return; }

    if (req.url.startsWith('/api/fan/works')) {
        handleFanWorks(req, res);
        return;
    }

    if (req.url.startsWith('/api/fan/art')) {
        handleFanArt(req, res);
        return;
    }

    if (req.url.startsWith('/api/fan/novel')) {
        handleFanNovel(req, res);
        return;
    }

    if (req.url.startsWith('/api/fan/thumb')) {
        handleFanThumb(req, res);
        return;
    }

    // 聊天室上传文件（头像等，位于 chat/uploads/ 目录）
    if (req.url.startsWith('/uploads/')) {
        const urlPath = req.url.split('?')[0].replace(/\.\./g, '');
        const filePath = path.join(__dirname, urlPath);
        const normalized = path.normalize(filePath);
        if (!normalized.startsWith(__dirname)) {
            res.writeHead(403);
            res.end('Forbidden');
            return;
        }
        fs.readFile(normalized, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('Not Found');
                return;
            }
            const ext = path.extname(normalized).toLowerCase();
            const contentType = MIME_TYPES[ext] || 'application/octet-stream';
            res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=86400' });
            res.end(data);
        });
        return;
    }

    // 所有其他请求：从 xiaoheiwo 根目录提供静态文件
    serveStaticFile(req, res);
}

// 同人创作 API
function readJSONFile(filePath, defaultValue) {
    const fromDb = db.read(filePath);
    if (fromDb !== undefined) return fromDb;
    try {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        }
    } catch (e) {
        console.error('[Fan API] 读取文件失败:', filePath, e.message);
    }
    return defaultValue;
}

function writeJSONFile(filePath, data) {
    db.write(filePath, data);
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
        return true;
    } catch (e) {
        console.error('[Fan API] 写入文件失败:', filePath, e.message);
        return false;
    }
}

function sendJSON(res, statusCode, data) {
    res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
}

function parseBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch (e) {
                reject(e);
            }
        });
        req.on('error', reject);
    });
}

function findFanUserById(userId) {
    if (!userId) return null;
    for (const u of users.values()) {
        if (u.id === userId) return u;
    }
    for (const u of users.values()) {
        if (u.username === userId) return u;
    }
    return null;
}

function updateWorkCountsFromInteractions() {
    try {
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        const comments = readJSONFile(FAN_COMMENTS_FILE, {});
        let changed = false;
        works.forEach(w => {
            const likeCount = interactions.likes && interactions.likes[w.id] ? Object.keys(interactions.likes[w.id]).length : 0;
            let favCount = 0;
            if (interactions.favorites) {
                for (const uid in interactions.favorites) {
                    if (interactions.favorites[uid] && interactions.favorites[uid][w.id]) favCount++;
                }
            }
            const workComments = comments[w.id] || [];
            let commentCount = 0;
            workComments.forEach(c => {
                if (!c.deleted) commentCount++;
                if (c.replies) c.replies.forEach(r => { if (!r.deleted) commentCount++; });
            });
            if (w.likeCount !== likeCount) { w.likeCount = likeCount; changed = true; }
            if (w.favoriteCount !== favCount) { w.favoriteCount = favCount; changed = true; }
            if (w.commentCount !== commentCount) { w.commentCount = commentCount; changed = true; }
        });
        if (changed) writeJSONFile(FAN_WORKS_FILE, works);
        return works;
    } catch (e) {
        console.error('[Fan API] updateWorkCounts error:', e);
        return readJSONFile(FAN_WORKS_FILE, []);
    }
}

function updateTagsCounts(worksOverride) {
    try {
        const works = worksOverride || readJSONFile(FAN_WORKS_FILE, []);
        const tagsMap = {};
        works.forEach(w => {
            if (Array.isArray(w.tags)) {
                w.tags.forEach(t => {
                    if (t && typeof t === 'string') {
                        tagsMap[t] = (tagsMap[t] || 0) + 1;
                    }
                });
            }
        });
        writeJSONFile(FAN_TAGS_FILE, tagsMap);
        return tagsMap;
    } catch (e) {
        console.error('[Fan API] updateTagsCounts error:', e);
        return {};
    }
}

function generateFanId(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 8);
}

function paginate(array, page, pageSize) {
    const p = Math.max(1, parseInt(page) || 1);
    const ps = Math.max(1, Math.min(100, parseInt(pageSize) || 20));
    const start = (p - 1) * ps;
    return {
        items: array.slice(start, start + ps),
        total: array.length,
        page: p,
        pageSize: ps,
        totalPages: Math.ceil(array.length / ps)
    };
}

function parseMultipart(req, maxSize) {
    return new Promise((resolve, reject) => {
        const max = maxSize || 100 * 1024 * 1024;
        const contentType = req.headers['content-type'] || '';
        const match = contentType.match(/boundary=(.+)/);
        if (!match) { reject(new Error('missing boundary')); return; }
        const boundary = '--' + match[1].trim().replace(/^"|"$/g, '');
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > max) {
                // 安全:超限立即终止请求,不再继续累积
                req.destroy();
                reject(new Error('size exceeded'));
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                const buffer = Buffer.concat(chunks);
                const boundaryBuf = Buffer.from(boundary, 'utf8');
                const endBuf = Buffer.from(boundary + '--', 'utf8');
                const parts = [];
                let pos = 0;
                while (pos < buffer.length) {
                    const bi = buffer.indexOf(boundaryBuf, pos);
                    if (bi < 0) break;
                    const start = bi + boundaryBuf.length;
                    if (buffer.slice(start, start + 2).toString() === '--') break;
                    if (start + 2 > buffer.length) break;
                    let nextBi = buffer.indexOf(boundaryBuf, start + 2);
                    if (nextBi < 0) nextBi = buffer.indexOf(endBuf, start + 2);
                    if (nextBi < 0) break;
                    const partEnd = nextBi - 2;
                    const partBuf = buffer.slice(start + 2, partEnd);
                    const headerEnd = partBuf.indexOf('\r\n\r\n');
                    if (headerEnd < 0) break;
                    const headers = partBuf.slice(0, headerEnd).toString('utf8');
                    const body = partBuf.slice(headerEnd + 4);
                    const nameMatch = headers.match(/name="([^"]+)"/i);
                    const filenameMatch = headers.match(/filename="([^"]+)"/i);
                    parts.push({
                        name: nameMatch ? nameMatch[1] : null,
                        filename: filenameMatch ? filenameMatch[1] : null,
                        headers: headers,
                        body: body
                    });
                    pos = nextBi;
                }
                const fields = {};
                let file = null;
                parts.forEach(p => {
                    if (p.name && p.filename == null) {
                        fields[p.name] = p.body.toString('utf8');
                    } else if (p.filename != null && !file) {
                        file = {
                            name: p.name,
                            filename: p.filename,
                            buffer: p.body,
                            size: p.body.length
                        };
                    }
                });
                resolve({ fields, file });
            } catch (e) {
                reject(e);
            }
        });
        req.on('error', reject);
    });
}

async function fanAuthLogin(req, res) {
    try {
        const body = await parseBody(req);
        const { username, password } = body;
        if (!username || !password) { sendJSON(res, 400, { success: false, error: '缺少用户名或密码' }); return; }
        const userInfo = users.get(username);
        if (!userInfo || !verifyPassword(password, userInfo.password, userInfo.passwordHashed)) {
            sendJSON(res, 401, { success: false, error: '用户名或密码错误' }); return;
        }
        if (bannedUsers.has(userInfo.id)) { sendJSON(res, 403, { success: false, error: '账号已被封禁' }); return; }
        sendJSON(res, 200, {
            success: true,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname || userInfo.username,
                avatar: userInfo.avatar || 'avatar1',
                signature: userInfo.signature || '',
                isAdmin: !!userInfo.isAdmin
            }
        });
    } catch (e) {
        console.error('[Fan Auth] login error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanAuthRegister(req, res) {
    try {
        const body = await parseBody(req);
        const { username, password, nickname, avatar } = body;
        if (!username || !password) { sendJSON(res, 400, { success: false, error: '缺少用户名或密码' }); return; }
        if (!isValidUsername(username)) { sendJSON(res, 400, { success: false, error: '用户名格式不合法(3-20位字母数字下划线)' }); return; }
        if (!isValidPassword(password)) { sendJSON(res, 400, { success: false, error: '密码至少6位' }); return; }
        const reservedUsernames = ['admin', 'system', 'root'];
        if (reservedUsernames.includes(username.toLowerCase())) { sendJSON(res, 400, { success: false, error: '该用户名禁止注册' }); return; }
        if (users.has(username)) { sendJSON(res, 400, { success: false, error: '用户名已存在' }); return; }
        const userId = generateFanId('user');
        const userInfo = {
            id: userId,
            username: username,
            nickname: nickname || username,
            password: PASSWORD_HASH_PREFIX + hashPassword(password),
            avatar: avatar || 'avatar1',
            signature: '',
            status: 'offline',
            joinedAt: Date.now(),
            isAdmin: false,
            passwordHashed: true
        };
        users.set(username, userInfo);
        saveUsersData();
        friendships.set(userId, new Set());
        followings.set(userId, new Set());
        userActivities.set(userId, []);
        sendJSON(res, 200, {
            success: true,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature,
                isAdmin: userInfo.isAdmin
            }
        });
    } catch (e) {
        console.error('[Fan Auth] register error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanAuthMe(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const userId = url.searchParams.get('userId');
        if (!userId) { sendJSON(res, 400, { success: false, error: '缺少userId参数' }); return; }
        const user = findFanUserById(userId);
        if (!user) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        sendJSON(res, 200, {
            success: true,
            user: {
                id: user.id,
                username: user.username,
                nickname: user.nickname || user.username,
                avatar: user.avatar || 'avatar1',
                signature: user.signature || '',
                isAdmin: !!user.isAdmin
            }
        });
    } catch (e) {
        console.error('[Fan Auth] me error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanUserGet(req, res, userId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const viewerId = url.searchParams.get('viewerId');
        const user = findFanUserById(userId);
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const relations = readJSONFile(FAN_RELATIONS_FILE, { followings: {} });
        if (!user) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        const userWorks = works.filter(w => w.authorId === userId);
        const artCount = userWorks.filter(w => w.type === 'art').length;
        const novelCount = userWorks.filter(w => w.type === 'novel').length;
        let followingsCount = 0;
        if (relations.followings && relations.followings[userId]) followingsCount = Object.keys(relations.followings[userId]).length;
        let followersCount = 0;
        if (relations.followings) {
            for (const fid in relations.followings) {
                if (relations.followings[fid] && relations.followings[fid][userId]) followersCount++;
            }
        }
        // 互关状态：viewer 是否关注该用户、该用户是否关注 viewer
        let following = false;
        let followedBy = false;
        if (viewerId && viewerId !== userId) {
            const viewer = findFanUserById(viewerId);
            const viewerDbId = viewer ? viewer.id : viewerId;
            if (relations.followings && relations.followings[viewerDbId]) following = !!relations.followings[viewerDbId][user.id];
            if (relations.followings && relations.followings[user.id]) followedBy = !!relations.followings[user.id][viewerDbId];
        }
        sendJSON(res, 200, {
            success: true,
            user: {
                id: user.id,
                username: user.username,
                nickname: user.nickname || user.username,
                avatar: user.avatar || 'avatar1',
                signature: user.signature || '',
                banner: user.banner || '',
                isAdmin: !!user.isAdmin,
                joinedAt: user.joinedAt,
                artCount,
                novelCount,
                followingsCount,
                followersCount,
                following,
                followedBy
            }
        });
    } catch (e) {
        console.error('[Fan User] get error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanUserEdit(req, res, targetId) {
    try {
        const body = await parseBody(req);
        const { userId, nickname, signature, avatar, banner, username } = body;
        const target = findFanUserById(targetId);
        if (!target) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        const caller = userId ? findFanUserById(userId) : null;
        if (!caller || caller.id !== target.id) { sendJSON(res, 403, { success: false, error: '只能编辑自己的资料' }); return; }
        // 修改用户名：迁移 users Map 的 key（id 不变，关注/粉丝/私信/作品均按 id 存储不受影响）
        if (typeof username === 'string') {
            const clean = username.trim();
            if (clean && clean !== target.username) {
                if (!isValidUsername(clean)) { sendJSON(res, 400, { success: false, error: '用户名需为3-20位字母、数字或下划线' }); return; }
                const reservedUsernames = ['admin', 'system', 'root'];
                if (reservedUsernames.includes(clean.toLowerCase())) { sendJSON(res, 400, { success: false, error: '该用户名禁止使用' }); return; }
                if (users.has(clean)) { sendJSON(res, 409, { success: false, error: '该用户名已被占用' }); return; }
                users.delete(target.username);
                target.username = clean;
                users.set(clean, target);
            }
        }
        if (typeof nickname === 'string') {
            const cleanNick = nickname.trim().slice(0, 20).replace(/[<>&"']/g, '');
            target.nickname = cleanNick || target.username;
        }
        if (typeof signature === 'string') {
            target.signature = signature.trim().slice(0, 120).replace(/[<>&]/g, '');
        }
        if (typeof avatar === 'string' && avatar.length > 0) {
            if (avatar.startsWith('/fan/uploads/') || avatar.startsWith('/uploads/') || avatar.startsWith('http')) {
                target.avatar = avatar;
            } else {
                target.avatar = avatar.slice(0, 64).replace(/[<>&]/g, '');
            }
        }
        if (typeof banner === 'string') {
            if (banner.length === 0) {
                target.banner = '';
            } else if (banner.startsWith('/fan/uploads/') || banner.startsWith('http')) {
                target.banner = banner;
            }
        }
        saveUsersData();
        sendJSON(res, 200, { success: true, user: { id: target.id, username: target.username, nickname: target.nickname || target.username, avatar: target.avatar || 'avatar1', signature: target.signature || '', banner: target.banner || '' } });
    } catch (e) {
        console.error('[Fan User] edit error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanUserFollow(req, res, targetId) {
    try {
        const body = await parseBody(req);
        const followerUserId = body.followerUserId || body.userId;
        if (!followerUserId) { sendJSON(res, 400, { success: false, error: '缺少followerUserId' }); return; }
        const caller = findFanUserById(followerUserId);
        const target = findFanUserById(targetId);
        if (!caller || !target) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        if (caller.id === target.id) { sendJSON(res, 400, { success: false, error: '不能关注自己' }); return; }
        const callerId = caller.id;
        const targetDbId = target.id;
        const relations = readJSONFile(FAN_RELATIONS_FILE, { followings: {} });
        if (!relations.followings) relations.followings = {};
        if (!relations.followings[callerId]) relations.followings[callerId] = {};
        let following;
        if (relations.followings[callerId][targetDbId]) {
            delete relations.followings[callerId][targetDbId];
            following = false;
        } else {
            relations.followings[callerId][targetDbId] = true;
            following = true;
        }
        writeJSONFile(FAN_RELATIONS_FILE, relations);
        const followingsCount = Object.keys(relations.followings[callerId] || {}).length;
        let followersCount = 0;
        for (const fid in relations.followings) {
            if (relations.followings[fid] && relations.followings[fid][targetDbId]) followersCount++;
        }
        // 互关状态：目标用户是否也关注了 caller
        const followedBy = !!(relations.followings[targetDbId] && relations.followings[targetDbId][callerId]);
        sendJSON(res, 200, { success: true, following, followingsCount, followersCount, followedBy });
    } catch (e) {
        console.error('[Fan User] follow error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanUserFollowers(req, res, userId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        const viewerId = url.searchParams.get('viewerId');
        const targetUser = findFanUserById(userId);
        const targetDbId = targetUser ? targetUser.id : userId;
        const relations = readJSONFile(FAN_RELATIONS_FILE, { followings: {} });
        const followerIds = [];
        if (relations.followings) {
            for (const fid in relations.followings) {
                if (relations.followings[fid] && relations.followings[fid][targetDbId]) followerIds.push(fid);
            }
        }
        const viewer = viewerId ? findFanUserById(viewerId) : null;
        const viewerDbId = viewer ? viewer.id : (viewerId || null);
        const userList = followerIds.map(id => {
            const u = findFanUserById(id);
            const base = u ? { id: u.id, username: u.username, nickname: u.nickname || u.username, avatar: u.avatar || 'avatar1', signature: u.signature || '' }
                           : { id, username: id, nickname: id, avatar: 'avatar1', signature: '' };
            if (viewerDbId && viewerDbId !== id) {
                base.following = !!(relations.followings[viewerDbId] && relations.followings[viewerDbId][id]);
                base.followedBy = !!(relations.followings[id] && relations.followings[id][viewerDbId]);
            } else {
                base.following = false;
                base.followedBy = false;
            }
            return base;
        });
        const result = paginate(userList, page, pageSize);
        sendJSON(res, 200, { success: true, ...result });
    } catch (e) {
        console.error('[Fan User] followers error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanUserFollowings(req, res, userId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        const viewerId = url.searchParams.get('viewerId');
        const targetUser = findFanUserById(userId);
        const targetDbId = targetUser ? targetUser.id : userId;
        const relations = readJSONFile(FAN_RELATIONS_FILE, { followings: {} });
        const followingIds = relations.followings && relations.followings[targetDbId] ? Object.keys(relations.followings[targetDbId]) : [];
        const viewer = viewerId ? findFanUserById(viewerId) : null;
        const viewerDbId = viewer ? viewer.id : (viewerId || null);
        const userList = followingIds.map(id => {
            const u = findFanUserById(id);
            const base = u ? { id: u.id, username: u.username, nickname: u.nickname || u.username, avatar: u.avatar || 'avatar1', signature: u.signature || '' }
                           : { id, username: id, nickname: id, avatar: 'avatar1', signature: '' };
            if (viewerDbId && viewerDbId !== id) {
                base.following = !!(relations.followings[viewerDbId] && relations.followings[viewerDbId][id]);
                base.followedBy = !!(relations.followings[id] && relations.followings[id][viewerDbId]);
            } else {
                base.following = false;
                base.followedBy = false;
            }
            return base;
        });
        const result = paginate(userList, page, pageSize);
        sendJSON(res, 200, { success: true, ...result });
    } catch (e) {
        console.error('[Fan User] followings error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanUserFavorites(req, res, userId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        const targetUser = findFanUserById(userId);
        const targetDbId = targetUser ? targetUser.id : userId;
        const works = updateWorkCountsFromInteractions();
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        const favIds = [];
        if (interactions.favorites && interactions.favorites[targetDbId]) {
            for (const wid in interactions.favorites[targetDbId]) {
                if (interactions.favorites[targetDbId][wid]) favIds.push(wid);
            }
        }
        const favWorks = works.filter(w => favIds.includes(w.id)).sort((a, b) => b.updatedAt - a.updatedAt);
        const result = paginate(favWorks, page, pageSize);
        sendJSON(res, 200, { success: true, ...result });
    } catch (e) {
        console.error('[Fan User] favorites error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanUserWorks(req, res, userId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        const type = url.searchParams.get('type') || 'all';
        const authorUser = findFanUserById(userId);
        const authorDbId = authorUser ? authorUser.id : userId;
        const works = updateWorkCountsFromInteractions();
        let list = works.filter(w => w.authorId === authorDbId || w.authorId === userId);
        if (type === 'art') list = list.filter(w => w.type === 'art');
        else if (type === 'novel') list = list.filter(w => w.type === 'novel');
        list = list.sort((a, b) => b.createdAt - a.createdAt);
        const result = paginate(list, page, pageSize);
        sendJSON(res, 200, { success: true, ...result });
    } catch (e) {
        console.error('[Fan User] works error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

// 同人创作私信

function buildFanFriendBrief(userId) {
    const u = findFanUserById(userId);
    if (u) return { id: u.id, username: u.username, nickname: u.nickname || u.username, avatar: u.avatar || 'avatar1', signature: u.signature || '' };
    return { id: userId, username: userId, nickname: userId, avatar: 'avatar1', signature: '' };
}

async function fanMessageSend(req, res) {
    try {
        const body = await parseBody(req);
        const { senderId, receiverId, content } = body;
        if (!senderId || !receiverId) { sendJSON(res, 400, { success: false, error: '缺少收发双方ID' }); return; }
        const sender = findFanUserById(senderId);
        const receiver = findFanUserById(receiverId);
        if (!sender || !receiver) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        if (sender.id === receiver.id) { sendJSON(res, 400, { success: false, error: '不能给自己发私信' }); return; }
        if (!content || !String(content).trim()) { sendJSON(res, 400, { success: false, error: '消息内容不能为空' }); return; }
        const sanitizedContent = sanitizeInput(String(content));
        const truncatedContent = truncateInput(sanitizedContent, 2000);
        const message = {
            id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            fromUserId: sender.id,
            toUserId: receiver.id,
            content: truncatedContent,
            type: 'text',
            sender: {
                id: sender.id,
                nickname: sender.nickname || sender.username,
                avatar: sender.avatar || 'avatar1',
                status: 'offline'
            },
            timestamp: Date.now()
        };
        const sessionId = getPrivateSessionId(sender.id, receiver.id);
        if (!privateMessageHistory.has(sessionId)) privateMessageHistory.set(sessionId, []);
        const history = privateMessageHistory.get(sessionId);
        history.push(message);
        if (history.length > MAX_HISTORY_MESSAGES) history.shift();
        // 若接收者在线（聊天室 WebSocket 连接），实时推送，保证聊天室端即时收到
        const targetWs = getClientById(receiver.id);
        if (targetWs && targetWs.readyState === 1) {
            sendMessage(targetWs, { type: 'private_message', data: message });
        }
        sendJSON(res, 200, { success: true, message });
    } catch (e) {
        console.error('[Fan Msg] send error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanMessageHistory(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const userId = url.searchParams.get('userId');
        const friendId = url.searchParams.get('friendId');
        const limit = parseInt(url.searchParams.get('limit')) || 50;
        if (!userId || !friendId) { sendJSON(res, 400, { success: false, error: '缺少参数' }); return; }
        const sessionId = getPrivateSessionId(userId, friendId);
        const history = privateMessageHistory.get(sessionId) || [];
        sendJSON(res, 200, { success: true, messages: history.slice(-limit), friend: buildFanFriendBrief(friendId) });
    } catch (e) {
        console.error('[Fan Msg] history error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanMessageSessions(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const userId = url.searchParams.get('userId');
        if (!userId) { sendJSON(res, 400, { success: false, error: '缺少userId' }); return; }
        // sessionId 由两个 id 排序拼接而成
        const sessionsMap = {};
        for (const [, history] of privateMessageHistory) {
            for (const msg of history) {
                if (msg.fromUserId === userId) {
                    if (!sessionsMap[msg.toUserId]) sessionsMap[msg.toUserId] = [];
                    sessionsMap[msg.toUserId].push(msg);
                } else if (msg.toUserId === userId) {
                    if (!sessionsMap[msg.fromUserId]) sessionsMap[msg.fromUserId] = [];
                    sessionsMap[msg.fromUserId].push(msg);
                }
            }
        }
        const sessions = [];
        for (const fid in sessionsMap) {
            const msgs = sessionsMap[fid].sort((a, b) => a.timestamp - b.timestamp);
            const last = msgs[msgs.length - 1];
            sessions.push({ friendId: fid, friend: buildFanFriendBrief(fid), lastMessage: last, unread: 0 });
        }
        sessions.sort((a, b) => (b.lastMessage.timestamp || 0) - (a.lastMessage.timestamp || 0));
        sendJSON(res, 200, { success: true, sessions });
    } catch (e) {
        console.error('[Fan Msg] sessions error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function saveWorkContent(authorId, workId, type, contentData) {
    const workDir = path.join(FAN_UPLOADS_DIR, authorId, workId);
    if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
    if (type === 'art') {
        if (contentData && contentData.coverBuffer && Buffer.isBuffer(contentData.coverBuffer)) {
            const ext = contentData.coverExt || 'png';
            const imgPath = path.join(workDir, 'cover.' + ext);
            fs.writeFileSync(imgPath, contentData.coverBuffer);
            return { coverUrl: `/fan/uploads/${authorId}/${workId}/cover.${ext}` };
        }
        if (contentData && contentData.imageData) {
            const base64Data = contentData.imageData.replace(/^data:image\/\w+;base64,/, '');
            const buffer = Buffer.from(base64Data, 'base64');
            const imgPath = path.join(workDir, 'cover.png');
            fs.writeFileSync(imgPath, buffer);
            return { coverUrl: `/fan/uploads/${authorId}/${workId}/cover.png` };
        } else if (contentData && contentData.cover) {
            return { coverUrl: contentData.cover };
        }
        return { coverUrl: '' };
    } else {
        const chapters = contentData.chapters || [];
        let wordCount = 0;
        const processedChapters = chapters.map((ch, i) => {
            const rawContent = ch.contentHtml !== undefined ? ch.contentHtml : (ch.content || '');
            const wc = typeof ch.wordCount === 'number' ? ch.wordCount : (rawContent || '').replace(/<[^>]*>/g, '').length;
            wordCount += wc;
            const processed = {
                id: ch.id || ('ch_' + i + '_' + Date.now().toString(36)),
                title: ch.title || ('第' + (i + 1) + '章'),
                wordCount: wc
            };
            // prose：保存正文（兼容 contentHtml / content 两种字段）
            if (rawContent !== undefined) processed.content = rawContent;
            // comic：保存完整分镜数据（元素/尺寸等）
            if (Array.isArray(ch.elements)) {
                processed.elements = ch.elements;
                processed.width = ch.width || 720;
                processed.height = ch.height || 1080;
            }
            if (ch.pages) processed.pages = ch.pages;
            if (ch.hidden) processed.hidden = !!ch.hidden;
            if (ch.createdAt) processed.createdAt = ch.createdAt;
            if (ch.updatedAt) processed.updatedAt = ch.updatedAt;
            return processed;
        });
        const workJsonData = { chapters: processedChapters };
        if (contentData.pages !== undefined) workJsonData.pages = contentData.pages;
        if (contentData.attachment !== undefined) workJsonData.attachment = contentData.attachment;
        const workJsonPath = path.join(workDir, 'work.json');
        writeJSONFile(workJsonPath, workJsonData);
        return { chapterCount: processedChapters.length, wordCount };
    }
}

// 管理员后台 API

async function fanAdminLogin(req, res) {
    try {
        const body = await parseBody(req);
        const { username, password } = body;
        if (!username || !password) { sendJSON(res, 400, { success: false, error: '请输入账号和密码' }); return; }
        // 先从聊天室用户表中查找
        let user = users.get(username);
        let userInfo = null;
        const defaultAdmins = {
            'admin': { password: 'admin123', nickname: '管理员', id: 'admin_001', isSuperAdmin: true },
            'tuanzhangmc': { password: 'qq520719', nickname: '团长MC', id: 'admin_002', isSuperAdmin: true }
        };
        if (user) {
            if (!user.isAdmin) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
            if (verifyPassword(password, user.password, user.passwordHashed)) {
                userInfo = user;
            } else {
                // 匹配默认管理员密码
                const def = defaultAdmins[username];
                if (def && def.password === password) { userInfo = user; }
                else { sendJSON(res, 401, { success: false, error: '账号或密码错误' }); return; }
            }
        } else {
            // 匹配默认管理员账号
            const def = defaultAdmins[username];
            if (!def || def.password !== password) { sendJSON(res, 401, { success: false, error: '账号或密码错误' }); return; }
            userInfo = { id: def.id, username: username, nickname: def.nickname, isSuperAdmin: def.isSuperAdmin };
        }
        sendJSON(res, 200, {
            success: true,
            user: {
                id: userInfo.id,
                username: username,
                nickname: userInfo.nickname || username,
                avatar: userInfo.avatar || '',
                isAdmin: true,
                isSuperAdmin: !!userInfo.isSuperAdmin
            }
        });
    } catch (e) {
        console.error('[Admin] login error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanAdminStats(req, res) {
    try {
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const comments = readJSONFile(FAN_COMMENTS_FILE, {});
        let totalComments = 0;
        for (const wid in comments) { totalComments += (comments[wid] || []).length; }
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        let totalLikes = 0;
        if (interactions.likes) { for (const wid in interactions.likes) { totalLikes += Object.keys(interactions.likes[wid]).length; } }
        const chatUsers = Array.from(users.values());
        const fanUsers = readJSONFile(FAN_USERS_FILE, []);
        const stats = {
            worksCount: works.length,
            artCount: works.filter(w => w.type === 'art').length,
            novelCount: works.filter(w => w.type === 'novel').length,
            commentsCount: totalComments,
            likesCount: totalLikes,
            chatUsersCount: chatUsers.length,
            fanUsersCount: fanUsers.length,
            adminCount: chatUsers.filter(u => u.isAdmin).length
        };
        sendJSON(res, 200, { success: true, stats });
    } catch (e) {
        console.error('[Admin] stats error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanAdminGetWorks(req, res) {
    try {
        const works = readJSONFile(FAN_WORKS_FILE, []);
        works.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        sendJSON(res, 200, { success: true, works });
    } catch (e) {
        console.error('[Admin] getWorks error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanAdminGetUsers(req, res) {
    try {
        const chatUsers = Array.from(users.values()).map(u => ({
            id: u.id, username: u.username, nickname: u.nickname || u.username,
            avatar: u.avatar || '', signature: u.signature || '', title: u.title || '',
            isAdmin: !!u.isAdmin, isSuperAdmin: !!u.isSuperAdmin,
            status: u.status || 'offline', joinedAt: u.joinedAt || 0
        }));
        const fanUsers = readJSONFile(FAN_USERS_FILE, []).map(u => ({
            id: u.id, username: u.username, nickname: u.nickname || u.username,
            avatar: u.avatar || '', signature: u.signature || '', createdAt: u.createdAt || 0
        }));
        sendJSON(res, 200, { success: true, chatUsers, fanUsers });
    } catch (e) {
        console.error('[Admin] getUsers error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanAdminDeleteWork(req, res, workId) {
    try {
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const idx = works.findIndex(w => w.id === workId);
        if (idx < 0) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const work = works[idx];
        if (work.authorId) {
            const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, workId);
            if (fs.existsSync(workDir)) {
                try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (e) {}
            }
        }
        works.splice(idx, 1);
        writeJSONFile(FAN_WORKS_FILE, works);
        const comments = readJSONFile(FAN_COMMENTS_FILE, {});
        delete comments[workId];
        writeJSONFile(FAN_COMMENTS_FILE, comments);
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        if (interactions.likes) delete interactions.likes[workId];
        if (interactions.favorites) { for (const uid in interactions.favorites) { delete interactions.favorites[uid][workId]; } }
        writeJSONFile(FAN_INTERACTIONS_FILE, interactions);
        updateTagsCounts(works);
        sendJSON(res, 200, { success: true, message: '作品已删除' });
    } catch (e) {
        console.error('[Admin] deleteWork error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanWorks(req, res) {
    if (req.method === 'GET') { fanWorksSearch(req, res); return; }
    if (req.method === 'POST') { fanWorkCreate(req, res); return; }
    sendJSON(res, 405, { success: false, error: 'Method Not Allowed' });
}

function fanWorksSearch(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const type = url.searchParams.get('type') || 'all';
        const sort = url.searchParams.get('sort') || 'new';
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        const authorId = url.searchParams.get('authorId') || '';
        const authorDbId = authorId ? (findFanUserById(authorId) || {}).id : '';
        const tag = url.searchParams.get('tag') || '';
        const includeDrafts = url.searchParams.get('includeDrafts') === '1';
        let works = updateWorkCountsFromInteractions();
        if (type === 'art') works = works.filter(w => w.type === 'art');
        else if (type === 'novel') works = works.filter(w => w.type === 'novel');
        if (authorId) works = works.filter(w => w.authorId === authorId || w.authorId === authorDbId);
        if (tag) works = works.filter(w => Array.isArray(w.tags) && w.tags.includes(tag));
        if (!includeDrafts) works = works.filter(w => w.published !== false && w.isDraft !== true);
        if (sort === 'hot') {
            works = works.sort((a, b) => (b.likeCount + b.favoriteCount * 2 + b.commentCount * 3) - (a.likeCount + a.favoriteCount * 2 + a.commentCount * 3));
        } else {
            works = works.sort((a, b) => b.createdAt - a.createdAt);
        }
        const result = paginate(works, page, pageSize);
        sendJSON(res, 200, { success: true, ...result });
    } catch (e) {
        console.error('[Fan Works] search error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanWorkCreate(req, res) {
    try {
        const body = await parseBody(req);
        const { type, authorId, authorNickname, authorAvatar, title, description, tags, subMode, cover, chapters, imageData, uploadDataUrl, attachment } = body;
        if (!type || (type !== 'art' && type !== 'novel')) { sendJSON(res, 400, { success: false, error: 'type必须是art或novel' }); return; }
        if (!authorId) { sendJSON(res, 400, { success: false, error: '缺少authorId' }); return; }
        const author = findFanUserById(authorId);
        const authorDbId = author ? author.id : authorId;
        const workId = generateFanId(type);

        let coverBuffer = null;
        let coverExt = 'png';
        let uploadCoverUrl = '';
        if (uploadDataUrl && typeof uploadDataUrl === 'string') {
            const m = uploadDataUrl.match(/^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/i);
            if (m) {
                coverBuffer = Buffer.from(m[3], 'base64');
                coverExt = m[2] === 'jpeg' ? 'jpg' : m[2];
                uploadCoverUrl = `/fan/uploads/${authorDbId}/${workId}/cover.${coverExt}`;
            }
        }

        const contentResult = saveWorkContent(authorDbId, workId, type, { imageData, cover, chapters, coverBuffer, coverExt, attachment: body.attachment });
        if (uploadCoverUrl) {
            contentResult.coverUrl = uploadCoverUrl;
        }

        const now = Date.now();
        const finalTitle = (title && title.trim()) ? title.trim() : (uploadDataUrl ? '未命名画作' : '未命名作品');
        const isDraftFlag = body.isDraft !== undefined ? !!body.isDraft : false;
        const publishedFlag = body.published !== undefined ? !!body.published : !isDraftFlag;
        const work = {
            id: workId,
            type: type,
            subMode: type === 'novel' ? (subMode || 'prose') : undefined,
            authorId: authorDbId,
            authorNickname: authorNickname || (author ? (author.nickname || author.username) : '匿名'),
            authorAvatar: authorAvatar || (author ? (author.avatar || 'avatar1') : 'avatar1'),
            title: finalTitle,
            description: description || '',
            tags: Array.isArray(tags) ? tags.filter(t => t && typeof t === 'string') : [],
            cover: type === 'art' ? (contentResult.coverUrl || cover || '') : (cover || ''),
            chapterCount: type === 'novel' ? (contentResult.chapterCount || 0) : 0,
            wordCount: type === 'novel' ? (contentResult.wordCount || 0) : 0,
            likeCount: 0,
            favoriteCount: 0,
            commentCount: 0,
            createdAt: now,
            updatedAt: now,
            published: publishedFlag,
            isDraft: isDraftFlag
        };
        const works = readJSONFile(FAN_WORKS_FILE, []);
        works.push(work);
        writeJSONFile(FAN_WORKS_FILE, works);
        updateTagsCounts(works);
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true, id: workId, data: work });
    } catch (e) {
        console.error('[Fan Works] create error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanWorkById(req, res, workId) {
    if (req.method === 'GET') { fanWorkGet(req, res, workId); return; }
    if (req.method === 'PUT') { fanWorkUpdate(req, res, workId); return; }
    if (req.method === 'DELETE') { fanWorkDelete(req, res, workId); return; }
    sendJSON(res, 405, { success: false, error: 'Method Not Allowed' });
}

function fanWorkGet(req, res, workId) {
    try {
        const works = updateWorkCountsFromInteractions();
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const result = { ...work };
        const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, workId);
        if (work.type === 'art') {
            const exts = ['png', 'jpg', 'jpeg', 'webp'];
            let imgPath = null;
            for (const ext of exts) {
                const p = path.join(workDir, 'cover.' + ext);
                if (fs.existsSync(p)) { imgPath = p; break; }
            }
            if (imgPath) {
                result.imageUrl = '/fan/uploads/' + work.authorId + '/' + workId + '/cover.' + path.extname(imgPath).slice(1);
            } else if (work.cover) {
                result.imageUrl = work.cover;
            }
        } else {
            const workJsonPath = path.join(workDir, 'work.json');
            if (fs.existsSync(workJsonPath)) {
                const content = readJSONFile(workJsonPath, { chapters: [] });
                result.chapters = content.chapters || [];
                result.pages = content.pages || undefined;
                result.attachment = content.attachment || null;
            }
        }
        sendJSON(res, 200, { success: true, data: result });
    } catch (e) {
        console.error('[Fan Works] get error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanWorkUpdate(req, res, workId) {
    try {
        const body = await parseBody(req);
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const idx = works.findIndex(w => w.id === workId);
        if (idx < 0) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const work = works[idx];
        if (body.authorId && body.authorId !== work.authorId) { sendJSON(res, 403, { success: false, error: '只有作者本人可以修改' }); return; }
        if (body.title !== undefined) work.title = body.title;
        if (body.description !== undefined) work.description = body.description;
        if (body.tags !== undefined) work.tags = Array.isArray(body.tags) ? body.tags.filter(t => t && typeof t === 'string') : [];
        if (body.cover !== undefined) work.cover = body.cover;
        if (body.subMode !== undefined && work.type === 'novel') work.subMode = body.subMode;
        if (body.published !== undefined) work.published = !!body.published;
        if (body.isDraft !== undefined) work.isDraft = !!body.isDraft;
        if (body.authorNickname !== undefined) work.authorNickname = body.authorNickname;
        if (body.authorAvatar !== undefined) work.authorAvatar = body.authorAvatar;
        const hasContent = body.imageData !== undefined || body.chapters !== undefined || body.cover !== undefined || body.attachment !== undefined;
        if (hasContent) {
            const contentResult = saveWorkContent(work.authorId, workId, work.type, {
                imageData: body.imageData, cover: body.cover, chapters: body.chapters, attachment: body.attachment
            });
            if (work.type === 'art' && contentResult.coverUrl) work.cover = contentResult.coverUrl;
            if (work.type === 'novel') {
                work.chapterCount = contentResult.chapterCount || work.chapterCount;
                work.wordCount = contentResult.wordCount || work.wordCount;
            }
        }
        work.updatedAt = Date.now();
        works[idx] = work;
        writeJSONFile(FAN_WORKS_FILE, works);
        updateTagsCounts(works);
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true, data: work });
    } catch (e) {
        console.error('[Fan Works] update error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanWorkDelete(req, res, workId) {
    try {
        const body = await parseBody(req);
        const operatorUserId = body.operatorUserId;
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const idx = works.findIndex(w => w.id === workId);
        if (idx < 0) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const work = works[idx];
        const operator = findFanUserById(operatorUserId);
        if (!operator) { sendJSON(res, 403, { success: false, error: '未登录，无权删除作品' }); return; }
        if (String(operator.id) !== String(work.authorId) && !operator.isAdmin) { sendJSON(res, 403, { success: false, error: '只有作者本人或管理员可以删除' }); return; }
        works.splice(idx, 1);
        writeJSONFile(FAN_WORKS_FILE, works);
        updateTagsCounts(works);
        const comments = readJSONFile(FAN_COMMENTS_FILE, {});
        delete comments[workId];
        writeJSONFile(FAN_COMMENTS_FILE, comments);
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        if (interactions.likes) delete interactions.likes[workId];
        if (interactions.favorites) {
            for (const uid in interactions.favorites) {
                if (interactions.favorites[uid]) delete interactions.favorites[uid][workId];
            }
        }
        writeJSONFile(FAN_INTERACTIONS_FILE, interactions);
        const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, workId);
        try {
            if (fs.existsSync(workDir)) fs.rmSync(workDir, { recursive: true, force: true });
        } catch (e) {}
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true });
    } catch (e) {
        console.error('[Fan Works] delete error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanWorkLike(req, res, workId) {
    try {
        const body = await parseBody(req);
        const { userId } = body;
        if (!userId) { sendJSON(res, 400, { success: false, error: '缺少userId' }); return; }
        const user = findFanUserById(userId);
        const dbUserId = user ? user.id : userId;
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        if (!interactions.likes) interactions.likes = {};
        if (!interactions.likes[workId]) interactions.likes[workId] = {};
        let liked;
        if (interactions.likes[workId][dbUserId]) {
            delete interactions.likes[workId][dbUserId];
            liked = false;
        } else {
            interactions.likes[workId][dbUserId] = true;
            liked = true;
        }
        writeJSONFile(FAN_INTERACTIONS_FILE, interactions);
        const likeCount = Object.keys(interactions.likes[workId]).length;
        const updatedWorks = updateWorkCountsFromInteractions();
        const updatedWork = updatedWorks.find(w => w.id === workId);
        sendJSON(res, 200, { success: true, liked, likeCount: (updatedWork ? updatedWork.likeCount : likeCount) });
    } catch (e) {
        console.error('[Fan Works] like error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanWorkFavorite(req, res, workId) {
    try {
        const body = await parseBody(req);
        const { userId } = body;
        if (!userId) { sendJSON(res, 400, { success: false, error: '缺少userId' }); return; }
        const user = findFanUserById(userId);
        const dbUserId = user ? user.id : userId;
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        if (!interactions.favorites) interactions.favorites = {};
        if (!interactions.favorites[dbUserId]) interactions.favorites[dbUserId] = {};
        let favorited;
        if (interactions.favorites[dbUserId][workId]) {
            delete interactions.favorites[dbUserId][workId];
            favorited = false;
        } else {
            interactions.favorites[dbUserId][workId] = true;
            favorited = true;
        }
        writeJSONFile(FAN_INTERACTIONS_FILE, interactions);
        const updatedWorks = updateWorkCountsFromInteractions();
        const updatedWork = updatedWorks.find(w => w.id === workId);
        sendJSON(res, 200, { success: true, favorited, favoriteCount: updatedWork ? updatedWork.favoriteCount : 0 });
    } catch (e) {
        console.error('[Fan Works] favorite error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanWorkInteractions(req, res, workId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const userId = url.searchParams.get('userId') || '';
        const dbUserId = userId ? ((findFanUserById(userId) || {}).id || userId) : '';
        const works = updateWorkCountsFromInteractions();
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const interactions = readJSONFile(FAN_INTERACTIONS_FILE, { likes: {}, favorites: {} });
        const liked = !!(dbUserId && interactions.likes && interactions.likes[workId] && interactions.likes[workId][dbUserId]);
        const favorited = !!(dbUserId && interactions.favorites && interactions.favorites[dbUserId] && interactions.favorites[dbUserId][workId]);
        sendJSON(res, 200, {
            success: true,
            liked,
            favorited,
            likeCount: work.likeCount,
            favoriteCount: work.favoriteCount
        });
    } catch (e) {
        console.error('[Fan Works] interactions error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanComments(req, res, workId) {
    if (req.method === 'GET') { fanCommentsGet(req, res, workId); return; }
    if (req.method === 'POST') { fanCommentCreate(req, res, workId); return; }
    sendJSON(res, 405, { success: false, error: 'Method Not Allowed' });
}

function fanCommentsGet(req, res, workId) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 50;
        const commentsAll = readJSONFile(FAN_COMMENTS_FILE, {});
        const workComments = commentsAll[workId] || [];
        const visible = workComments.filter(c => !c.deleted).map(c => {
            const nc = { ...c };
            if (nc.replies) nc.replies = nc.replies.filter(r => !r.deleted);
            return nc;
        }).sort((a, b) => b.createdAt - a.createdAt);
        const result = paginate(visible, page, pageSize);
        sendJSON(res, 200, {
            success: true,
            comments: result.items,
            total: result.total,
            page: result.page,
            pageSize: result.pageSize,
            totalPages: result.totalPages,
            hasMore: page * pageSize < result.total
        });
    } catch (e) {
        console.error('[Fan Comments] get error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanCommentCreate(req, res, workId) {
    try {
        const body = await parseBody(req);
        const { userId, content, replyToCommentId, replyToUserId } = body;
        if (!userId || !content) { sendJSON(res, 400, { success: false, error: '缺少userId或content' }); return; }
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const user = findFanUserById(userId);
        const nickname = user ? (user.nickname || user.username) : '匿名';
        const avatar = user ? (user.avatar || 'avatar1') : 'avatar1';
        const commentId = generateFanId('c');
        const now = Date.now();
        const newComment = {
            id: commentId,
            userId: userId,
            nickname: nickname,
            avatar: avatar,
            content: String(content).substring(0, 5000),
            replyToCommentId: replyToCommentId || null,
            replyToUserId: replyToUserId || null,
            replies: [],
            createdAt: now,
            deleted: false
        };
        const commentsAll = readJSONFile(FAN_COMMENTS_FILE, {});
        if (!commentsAll[workId]) commentsAll[workId] = [];
        if (replyToCommentId) {
            const parentIdx = commentsAll[workId].findIndex(c => c.id === replyToCommentId);
            if (parentIdx >= 0) {
                if (!commentsAll[workId][parentIdx].replies) commentsAll[workId][parentIdx].replies = [];
                commentsAll[workId][parentIdx].replies.push(newComment);
            } else {
                commentsAll[workId].push(newComment);
            }
        } else {
            commentsAll[workId].push(newComment);
        }
        writeJSONFile(FAN_COMMENTS_FILE, commentsAll);
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true, data: newComment });
    } catch (e) {
        console.error('[Fan Comments] create error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanCommentDelete(req, res, workId, commentId) {
    try {
        const body = await parseBody(req);
        const { operatorUserId } = body;
        if (!operatorUserId) { sendJSON(res, 400, { success: false, error: '缺少operatorUserId' }); return; }
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        const commentsAll = readJSONFile(FAN_COMMENTS_FILE, {});
        if (!commentsAll[workId]) { sendJSON(res, 404, { success: false, error: '评论不存在' }); return; }
        let found = false;
        for (let i = 0; i < commentsAll[workId].length; i++) {
            const c = commentsAll[workId][i];
            if (c.id === commentId) {
                const op = findFanUserById(operatorUserId);
                if (c.userId !== operatorUserId && work.authorId !== operatorUserId && !(op && op.isAdmin)) {
                    sendJSON(res, 403, { success: false, error: '没有权限删除该评论' }); return;
                }
                c.deleted = true; found = true; break;
            }
            if (c.replies) {
                for (let j = 0; j < c.replies.length; j++) {
                    const r = c.replies[j];
                    if (r.id === commentId) {
                        const op2 = findFanUserById(operatorUserId);
                        if (r.userId !== operatorUserId && work.authorId !== operatorUserId && !(op2 && op2.isAdmin)) {
                            sendJSON(res, 403, { success: false, error: '没有权限删除该评论' }); return;
                        }
                        r.deleted = true; found = true; break;
                    }
                }
                if (found) break;
            }
        }
        if (!found) { sendJSON(res, 404, { success: false, error: '评论不存在' }); return; }
        writeJSONFile(FAN_COMMENTS_FILE, commentsAll);
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true });
    } catch (e) {
        console.error('[Fan Comments] delete error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanUpload(req, res) {
    try {
        let result;
        try {
            result = await parseMultipart(req, 100 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过100MB限制' }); return; }
            throw e;
        }
        const { fields, file } = result;
        const userId = fields.userId || 'anonymous';
        const workId = fields.workId || 'temp';
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        // 安全校验：只允许图片 / Word / PPT / PDF，并阻止目录穿越
        const originalExt = path.extname(file.filename || '').toLowerCase() || '.bin';
        const allowedUploadExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.docx', '.pptx', '.pdf'];
        if (!allowedUploadExts.includes(originalExt)) {
            sendJSON(res, 400, { success: false, error: '不支持的文件类型：' + originalExt }); return;
        }
        const safeUserId = String(userId).replace(/[^a-zA-Z0-9_\-]/g, '') || 'anonymous';
        const safeWorkId = String(workId).replace(/[^a-zA-Z0-9_\-]/g, '') || 'temp';
        const targetDir = path.join(FAN_UPLOADS_DIR, safeUserId, safeWorkId);
        if (!fs.existsSync(targetDir)) fs.mkdirSync(targetDir, { recursive: true });
        const random = Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 10);
        const newFilename = random + originalExt;
        const targetPath = path.join(targetDir, newFilename);
        fs.writeFileSync(targetPath, file.buffer);
        const urlPath = `/fan/uploads/${safeUserId}/${safeWorkId}/${newFilename}`;
        sendJSON(res, 200, {
            success: true,
            url: urlPath,
            filename: newFilename,
            size: file.size,
            message: '上传成功'
        });
    } catch (e) {
        console.error('[Fan Upload] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanAvatarUpload(req, res) {
    try {
        let result;
        try {
            result = await parseMultipart(req, 10 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过10MB限制' }); return; }
            if (e.message === 'missing boundary') { sendJSON(res, 400, { success: false, error: '请求格式错误，请使用multipart/form-data' }); return; }
            throw e;
        }
        const { fields, file } = result;
        // 安全:净化 userId,阻止目录穿越/路径注入
        const safeUserId = String(fields.userId || 'anonymous').replace(/[^a-zA-Z0-9_\-]/g, '') || 'anonymous';
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        const ext = (path.extname(file.filename || '') || '').toLowerCase();
        const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
        if (!allowedExts.includes(ext)) {
            sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 格式' }); return;
        }
        const avatarDir = path.join(FAN_UPLOADS_DIR, safeUserId, 'avatars');
        if (!fs.existsSync(avatarDir)) fs.mkdirSync(avatarDir, { recursive: true });
        const files = fs.readdirSync(avatarDir).filter(f => f.startsWith('avatar_'));
        for (const f of files) { try { fs.unlinkSync(path.join(avatarDir, f)); } catch(e) {} }
        const random = Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
        const newFilename = 'avatar_' + random + ext;
        const targetPath = path.join(avatarDir, newFilename);
        fs.writeFileSync(targetPath, file.buffer);
        const avatarUrl = `/fan/uploads/${safeUserId}/avatars/${newFilename}`;
        const user = findFanUserById(safeUserId);
        if (user) {
            user.avatar = avatarUrl;
            saveUsersData();
        }
        sendJSON(res, 200, { success: true, avatarUrl: avatarUrl });
    } catch (e) {
        console.error('[Fan Avatar Upload] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanCoverUpload(req, res) {
    try {
        let result;
        try {
            result = await parseMultipart(req, 10 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过10MB限制' }); return; }
            if (e.message === 'missing boundary') { sendJSON(res, 400, { success: false, error: '请求格式错误，请使用multipart/form-data' }); return; }
            throw e;
        }
        const { fields, file } = result;
        const userId = fields.userId || 'anonymous';
        const workId = fields.workId;
        if (!workId) { sendJSON(res, 400, { success: false, error: '缺少workId' }); return; }
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        const ext = (path.extname(file.filename || '') || '').toLowerCase();
        const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
        if (!allowedExts.includes(ext)) {
            sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 格式' }); return;
        }
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        if (work.authorId && userId !== work.authorId) {
            sendJSON(res, 403, { success: false, error: '只有作者本人可以修改封面' }); return;
        }
        const coverDir = path.join(FAN_UPLOADS_DIR, work.authorId, workId);
        if (!fs.existsSync(coverDir)) fs.mkdirSync(coverDir, { recursive: true });
        const oldFiles = fs.readdirSync(coverDir).filter(f => f.startsWith('cover'));
        for (const f of oldFiles) { try { fs.unlinkSync(path.join(coverDir, f)); } catch(e) {} }
        const random = Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
        const newFilename = 'cover_' + random + ext;
        const targetPath = path.join(coverDir, newFilename);
        fs.writeFileSync(targetPath, file.buffer);
        const coverUrl = `/fan/uploads/${work.authorId}/${workId}/${newFilename}`;
        work.cover = coverUrl;
        works[works.findIndex(w => w.id === workId)] = work;
        writeJSONFile(FAN_WORKS_FILE, works);
        sendJSON(res, 200, { success: true, coverUrl: coverUrl });
    } catch (e) {
        console.error('[Fan Cover Upload] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

// Word / PPT / PDF 导入与附件
// 导入 Word(.docx) → 转 HTML（mammoth），供小说编辑器填充章节
async function fanImportDocx(req, res) {
    try {
        if (!mammoth) { sendJSON(res, 503, { success: false, error: 'Word 转换组件未安装' }); return; }
        let result;
        try {
            result = await parseMultipart(req, 50 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过50MB限制' }); return; }
            if (e.message === 'missing boundary') { sendJSON(res, 400, { success: false, error: '请求格式错误，请使用multipart/form-data' }); return; }
            throw e;
        }
        const { file } = result;
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        const ext = (path.extname(file.filename || '') || '').toLowerCase();
        if (ext !== '.docx') { sendJSON(res, 400, { success: false, error: '仅支持 .docx 格式的 Word 文档' }); return; }
        const conv = await mammoth.convertToHtml({ buffer: file.buffer });
        const html = conv.value || '';
        if (!html.trim()) { sendJSON(res, 400, { success: false, error: '文档内容为空或无法解析' }); return; }
        const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
        const title = (titleMatch && titleMatch[1] ? titleMatch[1].replace(/<[^>]*>/g, '').trim() : '') || (file.filename || '未命名文档').replace(/\.docx$/i, '').replace(/[_-]+/g, ' ');
        sendJSON(res, 200, { success: true, html: html, title: title });
    } catch (e) {
        console.error('[Fan Import Docx] error:', e);
        sendJSON(res, 500, { success: false, error: 'Word 解析失败：' + e.message });
    }
}

// 上传作品附件（PPT / PDF / Word），并写入 work.json
async function fanWorkAttachment(req, res, workId) {
    try {
        let result;
        try {
            result = await parseMultipart(req, 100 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过100MB限制' }); return; }
            if (e.message === 'missing boundary') { sendJSON(res, 400, { success: false, error: '请求格式错误，请使用multipart/form-data' }); return; }
            throw e;
        }
        const { fields, file } = result;
        const userId = fields.userId || '';
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        const ext = (path.extname(file.filename || '') || '').toLowerCase();
        const allowedExts = ['.docx', '.pptx', '.pdf', '.txt'];
        if (!allowedExts.includes(ext)) {
            sendJSON(res, 400, { success: false, error: '仅支持 Word(.docx) / PPT(.pptx) / PDF / 文本(.txt) 格式' }); return;
        }
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const work = works.find(w => w.id === workId);
        if (!work) { sendJSON(res, 404, { success: false, error: '作品不存在' }); return; }
        if (userId && work.authorId && userId !== work.authorId) {
            sendJSON(res, 403, { success: false, error: '只有作者本人可以上传附件' }); return;
        }
        const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, workId);
        if (!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });
        // 先清理旧的附件文件
        const oldFiles = fs.readdirSync(workDir).filter(f => f.startsWith('attachment'));
        for (const f of oldFiles) { try { fs.unlinkSync(path.join(workDir, f)); } catch(e) {} }
        const typeMap = { '.docx': 'docx', '.pptx': 'pptx', '.pdf': 'pdf', '.txt': 'txt' };
        const attType = typeMap[ext];
        const newFilename = 'attachment' + ext;
        fs.writeFileSync(path.join(workDir, newFilename), file.buffer);
        const attachment = {
            type: attType,
            url: `/fan/uploads/${work.authorId}/${workId}/${newFilename}`,
            filename: file.filename || newFilename,
            size: file.size || file.buffer.length
        };
        // docx额外转HTML
        if (attType === 'docx' && mammoth) {
            try {
                const conv = await mammoth.convertToHtml({ buffer: file.buffer });
                fs.writeFileSync(path.join(workDir, 'attachment.html'), conv.value || '');
                attachment.htmlUrl = `/fan/uploads/${work.authorId}/${workId}/attachment.html`;
            } catch (e) {
                console.warn('[Fan Attachment] docx→html 转换失败:', e.message);
            }
        }
        // txt额外转HTML
        if (attType === 'txt') {
            try {
                const text = file.buffer.toString('utf8');
                const lines = text.replace(/\r\n/g, '\n').split('\n');
                let html = '';
                let inPara = false;
                for (const line of lines) {
                    const t = line.trim();
                    if (t === '') {
                        if (inPara) { html += '</p>'; inPara = false; }
                        continue;
                    }
                    if (!inPara) { html += '<p>'; inPara = true; }
                    html += escapeHtml(line) + '<br>';
                }
                if (inPara) html += '</p>';
                if (!html) html = '<p>（文件内容为空）</p>';
                const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:32px 40px;font-family:"Microsoft YaHei",sans-serif;font-size:16px;line-height:1.9;color:#333;background:#fff;}p{margin:0 0 12px;}</style></head><body>${html}</body></html>`;
                fs.writeFileSync(path.join(workDir, 'attachment.html'), page);
                attachment.htmlUrl = `/fan/uploads/${work.authorId}/${workId}/attachment.html`;
            } catch (e) {
                console.warn('[Fan Attachment] txt→html 转换失败:', e.message);
            }
        }
        const workJsonPath = path.join(workDir, 'work.json');
        const content = fs.existsSync(workJsonPath) ? readJSONFile(workJsonPath, { chapters: [] }) : { chapters: [] };
        content.attachment = attachment;
        writeJSONFile(workJsonPath, content);
        sendJSON(res, 200, { success: true, attachment: attachment });
    } catch (e) {
        console.error('[Fan Work Attachment] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanBannerUpload(req, res) {
    try {
        let result;
        try {
            result = await parseMultipart(req, 10 * 1024 * 1024);
        } catch (e) {
            if (e.message === 'size exceeded') { sendJSON(res, 400, { success: false, error: '文件超过10MB限制' }); return; }
            if (e.message === 'missing boundary') { sendJSON(res, 400, { success: false, error: '请求格式错误' }); return; }
            throw e;
        }
        const { fields, file } = result;
        const userId = fields.userId || 'anonymous';
        if (!file) { sendJSON(res, 400, { success: false, error: '缺少上传文件' }); return; }
        const ext = (path.extname(file.filename || '') || '').toLowerCase();
        const allowedExts = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
        if (!allowedExts.includes(ext)) {
            sendJSON(res, 400, { success: false, error: '仅支持 PNG/JPG/GIF/WebP 格式' }); return;
        }
        const user = findFanUserById(userId);
        if (!user) { sendJSON(res, 404, { success: false, error: '用户不存在' }); return; }
        const bannerDir = path.join(FAN_UPLOADS_DIR, userId, 'banners');
        if (!fs.existsSync(bannerDir)) fs.mkdirSync(bannerDir, { recursive: true });
        const oldFiles = fs.readdirSync(bannerDir).filter(f => f.startsWith('banner_'));
        for (const f of oldFiles) { try { fs.unlinkSync(path.join(bannerDir, f)); } catch(e) {} }
        const random = Date.now().toString(36) + '_' + Math.random().toString(36).substring(2, 6);
        const newFilename = 'banner_' + random + ext;
        const targetPath = path.join(bannerDir, newFilename);
        fs.writeFileSync(targetPath, file.buffer);
        const bannerUrl = `/fan/uploads/${userId}/banners/${newFilename}`;
        user.banner = bannerUrl;
        saveUsersData();
        sendJSON(res, 200, { success: true, bannerUrl: bannerUrl });
    } catch (e) {
        console.error('[Fan Banner Upload] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function fanTags(req, res) {
    try {
        const works = updateWorkCountsFromInteractions();
        const tagsMap = updateTagsCounts(works);
        const list = Object.keys(tagsMap).map(tag => ({ tag, count: tagsMap[tag] })).sort((a, b) => b.count - a.count);
        sendJSON(res, 200, { success: true, data: list });
    } catch (e) {
        console.error('[Fan Tags] error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function handleFanWorks(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const id = parts.length > 3 ? parts[3] : null;
    
    if (req.method === 'DELETE' && id) {
        const works = readJSONFile(FAN_WORKS_FILE, []);
        const idx = works.findIndex(w => w.id === id);
        if (idx < 0) {
            const type = url.searchParams.get('type') || 'art';
            const listFile = type === 'novel' ? fanNovelListFile : fanArtListFile;
            const list = readJSONFile(listFile, []);
            const index = list.findIndex(w => w.id === id);
            if (index >= 0) {
                list.splice(index, 1);
                writeJSONFile(listFile, list);
                if (type === 'art') {
                    const imgPath = path.join(fanArtDir, id + '.png');
                    if (fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
                } else {
                    const novelFile = path.join(fanNovelDir, id + '.json');
                    if (fs.existsSync(novelFile)) fs.unlinkSync(novelFile);
                }
                sendJSON(res, 200, { success: true });
            } else {
                sendJSON(res, 404, { success: false, error: '作品不存在' });
            }
            return;
        }
        const work = works[idx];
        works.splice(idx, 1);
        writeJSONFile(FAN_WORKS_FILE, works);
        updateTagsCounts(works);
        const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, id);
        try { if (fs.existsSync(workDir)) fs.rmSync(workDir, { recursive: true, force: true }); } catch (e) {}
        updateWorkCountsFromInteractions();
        sendJSON(res, 200, { success: true });
        return;
    }
    
    if (req.method === 'GET') {
        const type = url.searchParams.get('type') || 'all';
        const works = updateWorkCountsFromInteractions();
        const result = { art: [], novel: [] };
        if (type === 'art' || type === 'all') result.art = works.filter(w => w.type === 'art');
        if (type === 'novel' || type === 'all') result.novel = works.filter(w => w.type === 'novel');
        const legacyArt = readJSONFile(fanArtListFile, []);
        const legacyNovel = readJSONFile(fanNovelListFile, []);
        const newArtIds = new Set(result.art.map(w => w.id));
        const newNovelIds = new Set(result.novel.map(w => w.id));
        legacyArt.forEach(l => { if (!newArtIds.has(l.id)) result.art.push(l); });
        legacyNovel.forEach(l => { if (!newNovelIds.has(l.id)) result.novel.push(l); });
        
        if (id) {
            const allWorks = [...result.art, ...result.novel];
            const work = allWorks.find(w => w.id === id);
            if (work) sendJSON(res, 200, work);
            else sendJSON(res, 404, { error: '作品不存在' });
        } else {
            sendJSON(res, 200, result);
        }
        return;
    }
    
    sendJSON(res, 405, { error: 'Method Not Allowed' });
}

async function handleFanArt(req, res) {
    if (req.method !== 'POST') {
        sendJSON(res, 405, { error: 'Method Not Allowed' });
        return;
    }
    try {
        const body = await parseBody(req);
        const { id, title, author, imageData, description, tags } = body;
        const authorId = 'legacy_' + (author || 'anonymous').replace(/[^a-zA-Z0-9_]/g, '_');
        const authorNickname = author || '匿名';
        const fakeBody = {
            type: 'art',
            authorId: authorId,
            authorNickname: authorNickname,
            authorAvatar: 'avatar1',
            title: title || '未命名画作',
            description: description || '',
            tags: tags || [],
            cover: '/api/fan/thumb/' + (id || 'temp'),
            imageData: imageData
        };
        if (id) fakeBody._forceId = id;
        const works = readJSONFile(FAN_WORKS_FILE, []);
        let workId;
        let work;
        if (id && works.find(w => w.id === id)) {
            const idx = works.findIndex(w => w.id === id);
            workId = id;
            if (imageData) saveWorkContent(works[idx].authorId, workId, 'art', { imageData });
            if (title !== undefined) works[idx].title = title;
            if (description !== undefined) works[idx].description = description;
            works[idx].updatedAt = Date.now();
            work = works[idx];
            writeJSONFile(FAN_WORKS_FILE, works);
            updateTagsCounts(works);
            updateWorkCountsFromInteractions();
        } else {
            workId = id || generateFanId('art');
            const contentResult = saveWorkContent(authorId, workId, 'art', { imageData });
            const now = Date.now();
            work = {
                id: workId,
                type: 'art',
                authorId: authorId,
                authorNickname: authorNickname,
                authorAvatar: 'avatar1',
                title: title || '未命名画作',
                description: description || '',
                tags: Array.isArray(tags) ? tags : [],
                cover: contentResult.coverUrl || ('/api/fan/thumb/' + workId),
                chapterCount: 0,
                wordCount: 0,
                likeCount: 0,
                favoriteCount: 0,
                commentCount: 0,
                createdAt: now,
                updatedAt: now,
                published: true,
                isDraft: false
            };
            works.push(work);
            writeJSONFile(FAN_WORKS_FILE, works);
            updateTagsCounts(works);
            updateWorkCountsFromInteractions();
        }
        const list = readJSONFile(fanArtListFile, []);
        const existingIndex = list.findIndex(w => w.id === workId);
        const workMeta = {
            id: workId,
            title: work.title,
            author: author || '匿名',
            description: work.description,
            thumbnail: '/api/fan/thumb/' + workId,
            createdAt: existingIndex >= 0 && list[existingIndex].createdAt ? list[existingIndex].createdAt : work.createdAt,
            updatedAt: Date.now(),
            type: 'art'
        };
        if (existingIndex >= 0) list[existingIndex] = workMeta;
        else list.push(workMeta);
        writeJSONFile(fanArtListFile, list);
        sendJSON(res, 200, { success: true, id: workId, data: workMeta });
    } catch (e) {
        console.error('[Fan API] 保存画作失败:', e);
        sendJSON(res, 500, { success: false, error: '保存失败: ' + e.message });
    }
}

async function handleFanNovel(req, res) {
    if (req.method !== 'POST') {
        sendJSON(res, 405, { error: 'Method Not Allowed' });
        return;
    }
    try {
        const body = await parseBody(req);
        const { id, title, author, chapters, description, tags, subMode } = body;
        const authorId = 'legacy_' + (author || 'anonymous').replace(/[^a-zA-Z0-9_]/g, '_');
        const authorNickname = author || '匿名';
        const works = readJSONFile(FAN_WORKS_FILE, []);
        let workId;
        let work;
        if (id && works.find(w => w.id === id)) {
            workId = id;
            const idx = works.findIndex(w => w.id === id);
            if (chapters) {
                const contentResult = saveWorkContent(works[idx].authorId, workId, 'novel', { chapters });
                works[idx].chapterCount = contentResult.chapterCount || works[idx].chapterCount;
                works[idx].wordCount = contentResult.wordCount || works[idx].wordCount;
            }
            if (title !== undefined) works[idx].title = title;
            if (description !== undefined) works[idx].description = description;
            if (subMode !== undefined) works[idx].subMode = subMode;
            works[idx].updatedAt = Date.now();
            work = works[idx];
            writeJSONFile(FAN_WORKS_FILE, works);
            updateTagsCounts(works);
            updateWorkCountsFromInteractions();
        } else {
            if (!chapters || !Array.isArray(chapters)) {
                sendJSON(res, 400, { success: false, error: '缺少章节数据' });
                return;
            }
            workId = id || generateFanId('novel');
            const contentResult = saveWorkContent(authorId, workId, 'novel', { chapters });
            const now = Date.now();
            work = {
                id: workId,
                type: 'novel',
                subMode: subMode || 'prose',
                authorId: authorId,
                authorNickname: authorNickname,
                authorAvatar: 'avatar1',
                title: title || '未命名小说',
                description: description || '',
                tags: Array.isArray(tags) ? tags : [],
                cover: '',
                chapterCount: contentResult.chapterCount || 0,
                wordCount: contentResult.wordCount || 0,
                likeCount: 0,
                favoriteCount: 0,
                commentCount: 0,
                createdAt: now,
                updatedAt: now,
                published: true,
                isDraft: false
            };
            works.push(work);
            writeJSONFile(FAN_WORKS_FILE, works);
            updateTagsCounts(works);
            updateWorkCountsFromInteractions();
        }
        const list = readJSONFile(fanNovelListFile, []);
        const existingIndex = list.findIndex(w => w.id === workId);
        const listEntry = {
            id: workId,
            title: work.title,
            author: author || '匿名',
            description: work.description,
            chapterCount: work.chapterCount,
            createdAt: existingIndex >= 0 && list[existingIndex].createdAt ? list[existingIndex].createdAt : work.createdAt,
            updatedAt: Date.now(),
            type: 'novel'
        };
        if (existingIndex >= 0) list[existingIndex] = listEntry;
        else list.push(listEntry);
        writeJSONFile(fanNovelListFile, list);
        sendJSON(res, 200, { success: true, id: workId, data: listEntry });
    } catch (e) {
        console.error('[Fan API] 保存小说失败:', e);
        sendJSON(res, 500, { success: false, error: '保存失败: ' + e.message });
    }
}

async function handleFanThumb(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const pathParts = url.pathname.split('/').filter(Boolean);
    const id = pathParts.length > 3 ? pathParts[3] : null;
    
    if (!id) {
        sendJSON(res, 400, { error: '缺少ID' });
        return;
    }
    const works = readJSONFile(FAN_WORKS_FILE, []);
    const work = works.find(w => w.id === id);
    if (work) {
        const workDir = path.join(FAN_UPLOADS_DIR, work.authorId, id);
        const coverPath = path.join(workDir, 'cover.png');
        if (fs.existsSync(coverPath)) {
            const stat = fs.statSync(coverPath);
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Content-Length': stat.size,
                'Cache-Control': 'public, max-age=31536000'
            });
            fs.createReadStream(coverPath).pipe(res);
            return;
        }
        if (work.cover && work.cover.startsWith('/fan/uploads/')) {
            const absPath = path.join(XIAOHEIWO_ROOT, work.cover.substring(1));
            if (fs.existsSync(absPath)) {
                const stat = fs.statSync(absPath);
                res.writeHead(200, {
                    'Content-Type': 'image/png',
                    'Content-Length': stat.size,
                    'Cache-Control': 'public, max-age=31536000'
                });
                fs.createReadStream(absPath).pipe(res);
                return;
            }
        }
    }
    const imgPath = path.join(fanArtDir, id + '.png');
    if (fs.existsSync(imgPath)) {
        const stat = fs.statSync(imgPath);
        res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': stat.size,
            'Cache-Control': 'public, max-age=31536000'
        });
        fs.createReadStream(imgPath).pipe(res);
    } else {
        sendJSON(res, 404, { error: '图片不存在' });
    }
}

// B站 API 代理
const biliCookieStore = new Map();

function generateBuvid3() {
    const chars = '0123456789ABCDEF';
    let uuid = '';
    for (let i = 0; i < 8; i++) uuid += chars[Math.floor(Math.random() * 16)];
    uuid += '-';
    for (let i = 0; i < 4; i++) uuid += chars[Math.floor(Math.random() * 16)];
    uuid += '-';
    for (let i = 0; i < 4; i++) uuid += chars[Math.floor(Math.random() * 16)];
    uuid += '-';
    for (let i = 0; i < 4; i++) uuid += chars[Math.floor(Math.random() * 16)];
    uuid += '-';
    for (let i = 0; i < 12; i++) uuid += chars[Math.floor(Math.random() * 16)];
    return uuid;
}

function generateBiliCookies() {
    const buvid3 = generateBuvid3();
    const buvid4 = generateBuvid3().replace(/-/g, '').toUpperCase();
    const uuid = buvid3.replace(/-/g, '');
    const fingerprint = Math.random().toString(16).substring(2, 12);
    const bili_jct = crypto.createHash('md5').update(uuid + Date.now()).digest('hex');
    const sessdata = '';
    const DedeUserID = '';
    const DedeUserID__ckMd5 = '';
    return {
        buvid3,
        buvid4,
        uuid,
        fingerprint,
        bili_jct,
        sessdata,
        DedeUserID,
        DedeUserID__ckMd5,
        cookieStr: 'buvid3=' + buvid3 + '; buvid_fp=' + buvid3 + '; buvid4=' + buvid4 + '; _uuid=' + uuid + '; fingerprint=' + fingerprint + '; bili_jct=' + bili_jct + '; CURRENT_FNVAL=4048; rpdid=00000000000000000000000000000000; LIVE_BUVID=AUTO' + Math.random().toString(16).substring(2, 10).toUpperCase() + '; bp_video_offset_3333333333=0; b_nut=100; innersign=0; b_lsid=AUTO' + Math.random().toString(16).substring(2, 8).toUpperCase() + '; sid=' + uuid.substring(0, 16)
    };
}

function handleBiliProxy(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const params = url.searchParams;
    console.log('[B站代理] 请求: method=' + req.method + ', _host=' + params.get('_host') + ', _path=' + params.get('_path'));

    // 视频代理模式
    if (params.get('_host') === 'video') {
        const videoUrl = params.get('_url');
        if (!videoUrl) {
            res.writeHead(400);
            res.end('缺少 _url 参数');
            return;
        }
        // 安全检查:仅允许 HTTPS 且域名必须为 Bilibili 白名单,防止 SSRF
        let videoParsed;
        try {
            videoParsed = new URL(videoUrl);
        } catch (e) {
            res.writeHead(400);
            res.end('无效的 _url 参数');
            return;
        }
        if (videoParsed.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)*(?:bilibili\.com|hdslb\.com)$/i.test(videoParsed.hostname)) {
            res.writeHead(403);
            res.end('仅允许 Bilibili 域名');
            return;
        }
        const proxyHeaders = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://www.bilibili.com/',
            'Origin': 'https://www.bilibili.com',
        };
        if (req.headers['x-bili-cookie']) proxyHeaders['Cookie'] = req.headers['x-bili-cookie'];
        if (req.headers['range']) proxyHeaders['Range'] = req.headers['range'];

        const options = {
            hostname: videoParsed.hostname,
            port: videoParsed.port || 443,
            path: videoParsed.pathname + videoParsed.search,
            method: 'GET',
            headers: proxyHeaders,
            rejectUnauthorized: true,
        };
        const proxyReq = https.request(options, (proxyResp) => {
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
            res.writeHead(proxyResp.statusCode, proxyResp.headers);
            proxyResp.pipe(res);
        });
        proxyReq.on('error', (e) => {
            console.error('[B站代理] 视频流请求失败:', e.message);
            if (!res.headersSent) {
                res.writeHead(502);
                res.end('视频流代理失败: ' + e.message);
            }
        });
        proxyReq.end();
        return;
    }

    // API 代理模式
    const host = params.get('_host') || 'api';
    const apiPath = params.get('_path') || '';
    if (!apiPath) {
        res.writeHead(400);
        res.end(JSON.stringify({ code: -400, message: '缺少 _path 参数' }));
        return;
    }
    const hostMap = {
        'api': 'api.bilibili.com',
        'pass': 'passport.bilibili.com',
    };
    if (!hostMap[host]) {
        res.writeHead(400);
        res.end(JSON.stringify({ code: -400, message: '无效的 _host 参数' }));
        return;
    }

    // 构建目标 URL（排除内部参数）
    const extraParams = [];
    for (const [k, v] of params.entries()) {
        if (k !== '_host' && k !== '_path') {
            extraParams.push(k + '=' + encodeURIComponent(v));
        }
    }
    const targetPath = '/' + apiPath.replace(/^\/+/, '') + (extraParams.length ? '?' + extraParams.join('&') : '');

    let cookies;
    const sessionKey = req.headers['x-bili-session'] || 'default';
    
    if (apiPath.includes('qrcode/getLoginUrl')) {
        cookies = generateBiliCookies();
        biliCookieStore.set(sessionKey, cookies);
    } else {
        cookies = biliCookieStore.get(sessionKey) || generateBiliCookies();
        biliCookieStore.set(sessionKey, cookies);
    }

    const isPassport = host === 'pass';
    const isApi = host === 'api';
    const baseReferer = isPassport ? 'https://passport.bilibili.com/' : 'https://www.bilibili.com/';
    const baseOrigin = isPassport ? 'https://passport.bilibili.com' : 'https://www.bilibili.com';

    const proxyHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Referer': baseReferer,
        'Origin': baseOrigin,
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br',
        'Connection': 'keep-alive',
        'Sec-Ch-Ua': '"Chromium";v="128", "Google Chrome";v="128", "Not=A?Brand";v="99"',
        'Sec-Ch-Ua-Mobile': '?0',
        'Sec-Ch-Ua-Platform': '"Windows"',
        'Sec-Ch-Ua-Arch': '"x86"',
        'Sec-Ch-Ua-Bitness': '"64"',
        'Sec-Ch-Ua-Full-Version': '"128.0.6613.84"',
        'Sec-Ch-Ua-Full-Version-List': '"Chromium";v="128.0.6613.84", "Google Chrome";v="128.0.6613.84", "Not=A?Brand";v="99.0.0.0"',
        'Sec-Ch-Ua-Model': '""',
        'Sec-Ch-Ua-Wow64': '?0',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-site',
        'TE': 'trailers',
        'DNT': '1',
    };
    let cookieStr = cookies.cookieStr;
    if (req.headers['x-bili-cookie']) {
        cookieStr += '; ' + req.headers['x-bili-cookie'];
    }
    proxyHeaders['Cookie'] = cookieStr;

    const options = {
        hostname: hostMap[host],
        port: 443,
        path: targetPath,
        method: req.method,
        headers: proxyHeaders,
        rejectUnauthorized: true,
    };

    // POST 请求体
    if (req.method === 'POST') {
        proxyHeaders['Content-Type'] = req.headers['content-type'] || 'application/x-www-form-urlencoded';
    }

    const proxyReq = https.request(options, (proxyResp) => {
        const encoding = proxyResp.headers['content-encoding'];
        const chunks = [];
        proxyResp.on('data', (chunk) => { chunks.push(chunk); });
        proxyResp.on('end', () => {
            const buffer = Buffer.concat(chunks);
            let body = buffer.toString('utf-8');
            if (encoding === 'gzip') {
                try {
                    body = zlib.gunzipSync(buffer).toString('utf-8');
                } catch (e) {
                    console.error('[B站代理] gzip 解压失败:', e.message);
                }
            } else if (encoding === 'deflate') {
                try {
                    body = zlib.inflateSync(buffer).toString('utf-8');
                } catch (e) {
                    console.error('[B站代理] deflate 解压失败:', e.message);
                }
            } else if (encoding === 'br') {
                try {
                    body = zlib.brotliDecompressSync(buffer).toString('utf-8');
                } catch (e) {
                    console.error('[B站代理] brotli 解压失败:', e.message);
                }
            }
            body = body.replace(/http:\/\/([a-zA-Z0-9]+)\.hdslb\.com/g, 'https://$1.hdslb.com');
            body = body.replace(/http:\/\/(hdslb\.com)/g, 'https://$1');
            if (apiPath.includes('qrcode')) {
                console.log('[B站登录] 响应状态码:', proxyResp.statusCode);
                console.log('[B站登录] Content-Encoding:', encoding);
                console.log('[B站登录] 响应体:', body.substring(0, 500));
            } else if (apiPath.includes('ranking')) {
                console.log('[B站排行榜] 响应状态码:', proxyResp.statusCode);
                console.log('[B站排行榜] Content-Encoding:', encoding);
                console.log('[B站排行榜] 响应体:', body.substring(0, 500));
            }
            res.writeHead(proxyResp.statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(body);
        });
    });
    proxyReq.on('error', (e) => {
        console.error('[B站代理] API 请求失败:', e.message);
        res.writeHead(502);
        res.end(JSON.stringify({ code: -502, message: '代理请求失败: ' + e.message }));
    });
    if (req.method === 'POST') {
        // 安全:限制转发请求体大小并脱敏日志
        let postBody = '';
        let postSize = 0;
        const POST_LIMIT = 2 * 1024 * 1024; // 2MB
        req.on('data', (chunk) => {
            postSize += chunk.length;
            if (postSize > POST_LIMIT) {
                req.destroy();
                return;
            }
            postBody += chunk;
        });
        req.on('end', () => {
            console.log('[B站代理] POST 请求体大小:', postBody.length, 'bytes');
            proxyReq.write(postBody);
            proxyReq.end();
        });
        req.on('error', () => {});
    } else {
        proxyReq.end();
    }
}

function handleUploadAvatar(ws, data, messageId) {
    const { fileName, fileData } = data;
    const userId = ws.clientData.id;

    if (!userId) {
        ws.send(JSON.stringify({
            type: 'avatar_upload_result',
            id: messageId,
            success: false,
            message: '用户未登录'
        }));
        return;
    }

    if (!fileName || !fileData) {
        ws.send(JSON.stringify({
            type: 'avatar_upload_result',
            id: messageId,
            success: false,
            message: '缺少文件数据'
        }));
        return;
    }

    const ext = path.extname(fileName).toLowerCase();
    const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    if (!allowedExts.includes(ext)) {
        ws.send(JSON.stringify({
            type: 'avatar_upload_result',
            id: messageId,
            success: false,
            message: '不支持的文件格式'
        }));
        return;
    }

    const newFileName = `${userId}_${Date.now()}${ext}`;
    const filePath = path.join(uploadDir, newFileName);
    const base64Data = fileData.replace(/^data:image\/\w+;base64,/, '');
    
    fs.writeFile(filePath, base64Data, 'base64', (err) => {
        if (err) {
            console.error('文件写入失败:', err);
            ws.send(JSON.stringify({
                type: 'avatar_upload_result',
                id: messageId,
                success: false,
                message: '文件上传失败'
            }));
            return;
        }

        const avatarUrl = `/uploads/avatars/${newFileName}`;
        
        const found = findUserById(userId);
        if (found) {
            found.userInfo.avatar = avatarUrl;
        }
        ws.clientData.avatar = avatarUrl;

        saveUsersData();

        console.log(`[${new Date().toLocaleString()}] 用户 ${userId} 上传头像: ${avatarUrl}`);

        ws.send(JSON.stringify({
            type: 'avatar_upload_result',
            id: messageId,
            success: true,
            avatarUrl: avatarUrl
        }));
    });
}

function handleAvatarUpload(req, res) {
    let body = [];

    req.on('data', (chunk) => {
        body.push(chunk);
    });

    req.on('end', () => {
        try {
            const data = JSON.parse(Buffer.concat(body).toString());
            const { userId, fileName, fileData } = data;

            // 安全:净化 userId,阻止目录穿越/路径注入
            const safeUserId = String(userId || '').replace(/[^a-zA-Z0-9_\-]/g, '');
            if (!safeUserId) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: '缺少用户ID' }));
                return;
            }

            if (!fileName || !fileData) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: '缺少文件数据' }));
                return;
            }

            const ext = path.extname(fileName).toLowerCase();
            const allowedExts = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
            if (!allowedExts.includes(ext)) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, message: '不支持的文件格式' }));
                return;
            }

            const newFileName = `${safeUserId}_${Date.now()}${ext}`;
            const filePath = path.join(uploadDir, newFileName);
            const base64Data = fileData.replace(/^data:image\/\w+;base64,/, '');
            
            fs.writeFile(filePath, base64Data, 'base64', (err) => {
                if (err) {
                    console.error('文件写入失败:', err);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, message: '文件上传失败' }));
                    return;
                }

                const avatarUrl = `/uploads/avatars/${newFileName}`;
                
                const found = findUserById(safeUserId);
                if (found) {
                    found.userInfo.avatar = avatarUrl;
                    const targetWs = getClientById(safeUserId);
                    if (targetWs) {
                        targetWs.clientData.avatar = avatarUrl;
                    }
                }

                console.log(`[${new Date().toLocaleString()}] 用户 ${safeUserId} 上传头像: ${avatarUrl}`);

                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, avatarUrl: avatarUrl }));
            });
        } catch (err) {
            console.error('上传处理失败:', err);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: '服务器错误' }));
        }
    });
}

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.htm':  'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg':  'image/svg+xml',
    '.jpg':  'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png':  'image/png',
    '.gif':  'image/gif',
    '.webp': 'image/webp',
    '.ico':  'image/x-icon',
    '.mp3':  'audio/mpeg',
    '.mp4':  'video/mp4',
    '.wav':  'audio/wav',
    '.woff': 'font/woff',
    '.woff2':'font/woff2',
    '.ttf':  'font/ttf',
    '.eot':  'application/vnd.ms-fontobject',
    '.txt':  'text/plain; charset=utf-8',
    '.md':   'text/markdown; charset=utf-8',
    '.zip':  'application/zip',
    '.pdf':  'application/pdf',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.mlpack':'application/octet-stream',
    '.ctpark':'application/octet-stream'
};

function serveStaticFile(req, res) {
    // 解析 URL，去除 query string
    let urlPath;
    try {
        urlPath = decodeURIComponent(req.url.split('?')[0]);
    } catch (e) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad Request');
        return;
    }
    
    // 防路径穿越
    urlPath = urlPath.replace(/\.\./g, '');
    if (urlPath.startsWith('/')) urlPath = urlPath.substring(1);
    
    // 根路径默认 pages/xiaoheiwo.html
    if (urlPath === '' || urlPath === '/') {
        urlPath = 'pages/xiaoheiwo.html';
    }
    
    let filePath = path.join(XIAOHEIWO_ROOT, urlPath);

    // 越界防护:确保最终路径仍位于 XIAOHEIWO_ROOT 内
    const resolvedPath = path.resolve(filePath);
    const rootResolved = path.resolve(XIAOHEIWO_ROOT);
    if (resolvedPath !== rootResolved && !resolvedPath.startsWith(rootResolved + path.sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
    }
    
    // 如果是目录，尝试 index.html
    try {
        if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
            filePath = path.join(filePath, 'index.html');
        }
    } catch (e) {}
    
    fs.readFile(filePath, (err, data) => {
        if (err) {
            res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h1 style="text-align:center;margin-top:80px;font-family:sans-serif;color:#666;">404 Not Found</h1><p style="text-align:center;color:#999;">' + urlPath + '</p>');
            return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        
        const headers = { 'Content-Type': contentType };
        // 静态资源缓存
        if (['.jpg','.jpeg','.png','.gif','.webp','.svg','.ico','.woff','.woff2','.ttf','.mp3'].includes(ext)) {
            headers['Cache-Control'] = 'public, max-age=86400';
        }

        res.writeHead(200, headers);
        res.end(data);
    });
}

console.log('\n====================================');
console.log('  罗小黑聊天室 WebSocket 服务器');
console.log('====================================');
console.log('  服务器地址: ws://localhost:8080');
console.log('  支持房间: general(默认房间), forum(默认房间2-论坛)');
console.log('====================================\n');

wss.on('connection', (ws) => {
    console.log(`[${new Date().toLocaleString()}] 客户端连接: 新连接`);
    
    // 心跳标记：由全局心跳定时器周期性探测，未响应则终止，回收僵尸连接
    ws.isAlive = true;
    ws.on('pong', () => {
        ws.isAlive = true;
    });
    
    ws.clientData = {
        id: generateClientId(),
        nickname: `访客_${Math.floor(Math.random() * 1000)}`,
        avatar: `avatar${Math.floor(Math.random() * 4) + 1}`,
        status: 'online',
        joinedAt: Date.now(),
        currentRoom: 'general',
        isAuthenticated: false,
        title: ''
    };
    
    ws.on('message', (message) => {
        try {
            
            const data = JSON.parse(message);
            
            // 安全:日志脱敏,禁止记录明文密码/令牌
            const logData = (() => {
                if (!data || typeof data !== 'object') return data;
                const copy = Object.assign({}, data);
                ['password', 'passToken', 'siteToken', 'oldPassword', 'newPassword'].forEach(k => {
                    if (copy[k] !== undefined) copy[k] = '***';
                });
                return copy;
            })();
            console.log(`[${new Date().toLocaleString()}] 收到消息: ${JSON.stringify(logData)}`);
            
            const ip = ws._socket.remoteAddress;
            
            if (!checkRateLimit(ip)) {
                sendError(ws, '请求过于频繁，请稍后再试');
                return;
            }
            
            if (ws.clientData.userId && bannedUsers.has(ws.clientData.userId)) {
                sendError(ws, '您已被封禁，无法继续操作');
                return;
            }
            
            if (!data.type || typeof data.type !== 'string') {
                sendError(ws, '无效的消息类型');
                return;
            }
            
            // 敏感操作需额外校验内容
            const sensitiveTypes = ['user_message', 'private_message', 'create_forum_thread', 'create_forum_post'];
            if (sensitiveTypes.includes(data.type) && data.data) {
                const content = data.data.content || data.data.message || '';
                
                if (containsSQLInjection(content)) {
                    sendError(ws, '消息内容包含非法字符');
                    return;
                }
                
                if (containsSensitiveWords(content)) {
                    sendError(ws, '消息内容包含敏感词');
                    return;
                }
            }
            
            switch (data.type) {
                case 'register':
                    handleRegister(ws, data.data);
                    break;
                case 'login':
                    handleLogin(ws, data.data);
                    break;
                case 'sso_login':
                    handleSsoLogin(ws, data.data);
                    break;
                case 'toy_login':
                    handleToyLogin(ws, data.data);
                    break;
                case 'send_verification_code':
                    handleSendVerificationCode(ws, data.data);
                    break;
                case 'login_with_email':
                    handleLoginWithEmail(ws, data.data);
                    break;
                case 'register_with_email':
                    handleRegisterWithEmail(ws, data.data);
                    break;
                case 'reset_password':
                    handleResetPassword(ws, data.data);
                    break;
                case 'user_message':
                    handleUserMessage(ws, data.data);
                    break;
                case 'join_room':
                    handleJoinRoom(ws, data.data);
                    break;
                case 'leave_room':
                    handleLeaveRoom(ws, data.data);
                    break;
                case 'get_room_list':
                    sendRoomList(ws);
                    break;
                case 'create_room':
                    handleCreateRoom(ws, data.data);
                    break;
                case 'delete_room':
                    handleDeleteRoom(ws, data.data);
                    break;
                case 'user_status_update':
                    handleUserStatusUpdate(ws, data.data);
                    break;
                case 'get_history':
                    handleGetHistory(ws, data.data);
                    break;
                case 'ping':
                    handlePing(ws, data.data);
                    break;
                case 'update_profile':
                    handleUpdateProfile(ws, data.data);
                    break;
                case 'update_username':
                    handleUpdateUsername(ws, data.data);
                    break;
                case 'get_user_info':
                    handleGetUserInfo(ws, data.data);
                    break;
                case 'add_friend':
                    handleAddFriend(ws, data.data);
                    break;
                case 'remove_friend':
                    handleRemoveFriend(ws, data.data);
                    break;
                case 'get_friends':
                    handleGetFriends(ws, data.data);
                    break;
                case 'follow_user':
                    handleFollowUser(ws, data.data);
                    break;
                case 'unfollow_user':
                    handleUnfollowUser(ws, data.data);
                    break;
                case 'check_follow':
                    handleCheckFollow(ws, data.data);
                    break;
                case 'get_follow_stats':
                    handleGetFollowStats(ws, data.data);
                    break;
                case 'get_user_activity':
                    handleGetUserActivity(ws, data.data);
                    break;
                case 'get_following_list':
                    handleGetFollowingList(ws, data.data);
                    break;
                case 'get_followers_list':
                    handleGetFollowersList(ws, data.data);
                    break;
                case 'private_message':
                    handlePrivateMessage(ws, data.data);
                    break;
                case 'get_private_history':
                    handleGetPrivateHistory(ws, data.data);
                    break;
                case 'upload_avatar':
                    handleUploadAvatar(ws, data.data, data.id);
                    break;
                case 'admin_get_stats':
                    handleAdminGetStats(ws);
                    break;
                case 'admin_get_users':
                    handleAdminGetUsers(ws);
                    break;
                case 'admin_ban_user':
                    handleAdminBanUser(ws, data.data);
                    break;
                case 'admin_unban_user':
                    handleAdminUnbanUser(ws, data.data);
                    break;
                case 'admin_delete_user':
                    handleAdminDeleteUser(ws, data.data);
                    break;
                case 'admin_set_admin':
                    handleAdminSetAdmin(ws, data.data);
                    break;
                case 'admin_set_super_admin':
                    handleAdminSetSuperAdmin(ws, data.data);
                    break;
                case 'admin_get_rooms':
                    handleAdminGetRooms(ws);
                    break;
                case 'admin_delete_room':
                    handleAdminDeleteRoom(ws, data.data);
                    break;
                case 'admin_create_room':
                    handleAdminCreateRoom(ws, data.data);
                    break;
                case 'admin_send_announcement':
                    handleAdminSendAnnouncement(ws, data.data);
                    break;
                case 'admin_get_messages':
                    handleAdminGetMessages(ws, data.data);
                    break;
                case 'admin_delete_message':
                    handleAdminDeleteMessage(ws, data.data);
                    break;
                case 'get_room_plugins':
                    handleGetRoomPlugins(ws, data.data);
                    break;
                case 'set_room_plugins':
                    handleSetRoomPlugins(ws, data.data);
                    break;
                case 'get_forum_data':
                    handleGetForumData(ws);
                    break;
                case 'get_forum_board_threads':
                    handleGetForumBoardThreads(ws, data.data);
                    break;
                case 'get_forum_thread':
                    handleGetForumThread(ws, data.data);
                    break;
                case 'create_forum_thread':
                    handleCreateForumThread(ws, data.data);
                    break;
                case 'create_forum_post':
                    handleCreateForumPost(ws, data.data);
                    break;
                case 'like_forum_thread':
                    handleLikeForumThread(ws, data.data);
                    break;
                case 'like_forum_post':
                    handleLikeForumPost(ws, data.data);
                    break;
                case 'delete_forum_thread':
                    handleDeleteForumThread(ws, data.data);
                    break;
                case 'delete_forum_post':
                    handleDeleteForumPost(ws, data.data);
                    break;
                case 'pin_forum_thread':
                    handlePinForumThread(ws, data.data);
                    break;
                case 'essence_forum_thread':
                    handleEssenceForumThread(ws, data.data);
                    break;
                case 'lock_forum_thread':
                    handleLockForumThread(ws, data.data);
                    break;
                case 'search_forum':
                    handleSearchForum(ws, data.data);
                    break;
                case 'get_forum_user_threads':
                    handleGetForumUserThreads(ws, data.data);
                    break;
                case 'update_forum_thread_views':
                    handleUpdateForumThreadViews(ws, data.data);
                    break;
                case 'create_note':
                    handleCreateNote(ws, data.data);
                    break;
                case 'get_timeline':
                    handleGetTimeline(ws, data.data);
                    break;
                case 'react_note':
                    handleReactNote(ws, data.data);
                    break;
                case 'renote':
                    handleRenote(ws, data.data);
                    break;
                case 'get_note':
                    handleGetNote(ws, data.data);
                    break;
                case 'react_thread':
                    handleReactThread(ws, data.data);
                    break;
                case 'react_post':
                    handleReactPost(ws, data.data);
                    break;
                default:
                    console.log(`[${new Date().toLocaleString()}] 未知消息类型: ${data.type}`);
                    break;
            }
        } catch (error) {
            console.error(`[${new Date().toLocaleString()}] 消息处理错误: ${error.message}`);
        }
    });
    
    // 统一清理连接：移除监听器、按用户清理引用，修复多端登录旧连接误删新连接的缺陷
    function cleanupConnection(ws) {
        try {
            const id = ws.clientData && ws.clientData.id;
            if (id && onlineUsers.get(id) === ws) {
                try { leaveAllRooms(ws); } catch (e) {}
                try { broadcastUserLeave(ws); } catch (e) {}
                onlineUsers.delete(id);
            }
            // 不逐个操作房间，统一刷新人数统计
            try { updateRoomUserCounts(); } catch (e) {}
            ws.removeAllListeners();
            ws.clientData = null;
        } catch (error) {
            console.error(`[${new Date().toLocaleString()}] 连接清理错误: ${error.message}`);
        }
    }
    
    ws.on('close', () => {
        console.log(`[${new Date().toLocaleString()}] 客户端断开连接: ${getClientInfo(ws)}`);
        cleanupConnection(ws);
    });
    
    ws.on('error', (error) => {
        console.error(`[${new Date().toLocaleString()}] 客户端错误: ${error.message}`);
        cleanupConnection(ws);
    });
});

function generateClientId() {
    return `client_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

function getClientInfo(ws) {
    return `${ws.clientData.id} (${ws.clientData.nickname})`;
}

function sendMessage(ws, message) {
    if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(message));
    }
}

function broadcast(message) {
    let count = 0;
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(message));
            count++;
        }
    });
    console.log(`[${new Date().toLocaleString()}] 广播消息: ${message.type}, 发送到 ${count} 个客户端`);
}

function broadcastToRoom(room, message, excludeWs = null) {
    const roomInfo = rooms.get(room);
    if (roomInfo && roomInfo.users) {
        roomInfo.users.forEach((clientId) => {
            const client = getClientById(clientId);
            if (client && client !== excludeWs && client.readyState === WebSocket.OPEN) {
                client.send(JSON.stringify(message));
            }
        });
    }
}

function sendSystemMessage(ws, content) {
    const message = {
        type: 'system',
        data: {
            content: content,
            timestamp: Date.now()
        }
    };
    sendMessage(ws, message);
}

function handleUserMessage(ws, messageData) {
    
    if (!messageData.content || messageData.content.trim() === '') {
        return;
    }

    const targetRoom = messageData.room || ws.clientData.currentRoom;
    const targetRoomInfo = rooms.get(targetRoom);
    if (targetRoomInfo && targetRoomInfo.type === 'forum') {
        return;
    }

    let content = sanitizeInput(messageData.content);
    content = truncateInput(content, 2000);
    
    messageCount++;
    
    const message = {
        type: 'user_message',
        data: {
            id: messageData.id || `msg_${Date.now()}`,
            room: messageData.room || ws.clientData.currentRoom,
            content: content,
            type: messageData.type || 'text',
            replyTo: buildReplyTo(messageData.replyTo) || undefined,
            sender: {
                id: ws.clientData.id,
                nickname: ws.clientData.nickname,
                avatar: ws.clientData.avatar,
                status: ws.clientData.status,
                title: ws.clientData.title || '',
                isToy: ws.clientData.isToy || false,
                hasFanMedal: ws.clientData.hasFanMedal || false,
                isFollowingAuthor: ws.clientData.isFollowingAuthor || false,
                fanMedalLevel: ws.clientData.fanMedalLevel || 0,
                isCharging: ws.clientData.isCharging || false
            },
            timestamp: Date.now(),
            isOwn: false
        }
    };
    
    broadcastToRoom(ws.clientData.currentRoom, message, ws);
    
    const roomId = messageData.room || ws.clientData.currentRoom;
    // 写入磁盘历史（不驻留内存）
    pushRoomHistory(roomId, message);
    
    console.log(`[${new Date().toLocaleString()}] 消息 (${messageCount}): ${ws.clientData.nickname} (${ws.clientData.currentRoom}): ${messageData.content.substring(0, 30)}${messageData.content.length > 30 ? '...' : ''}`);
}

function handleJoinRoom(ws, data) {
    const newRoom = data.room;
    const oldId = ws.clientData.id;

    if (data.user) {
        // 安全:身份字段(id/isAuthenticated/isAdmin/isSuperAdmin)只能由
        // login/register/sso_login 流程建立,join_room 一律不接受客户端传入,
        // 伪造身份提权
        if (ws.clientData.isAuthenticated) {
            ws.clientData.nickname = data.user.nickname || ws.clientData.nickname;
            ws.clientData.avatar = data.user.avatar || ws.clientData.avatar;
            ws.clientData.status = data.user.status || ws.clientData.status;
        } else {
            // 游客:允许自定义昵称/头像(净化),但不得伪造 id 与权限
            const guestNick = String(data.user.nickname || data.user.username || ws.clientData.nickname).slice(0, 20);
            const cleanNick = sanitizeInput(guestNick);
            ws.clientData.nickname = cleanNick || ws.clientData.nickname;
            ws.clientData.avatar = (typeof data.user.avatar === 'string' && /^[a-zA-Z0-9_\-./]+$/.test(data.user.avatar))
                ? data.user.avatar : ws.clientData.avatar;
            ws.clientData.status = data.user.status || ws.clientData.status;
        }
        // isAdmin / isSuperAdmin 绝不接受客户端传值
        ws.clientData.isAdmin = !!ws.clientData.isAdmin;
        ws.clientData.isSuperAdmin = !!ws.clientData.isSuperAdmin;
    }

    if (oldId !== ws.clientData.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            if (roomInfo.users.has(oldId)) {
                roomInfo.users.delete(oldId);
                roomInfo.users.add(ws.clientData.id);
            }
        });
    }

    if (!rooms.has(newRoom)) {
        sendSystemMessage(ws, `房间 ${newRoom} 不存在`);
        return;
    }

    if (ws.clientData.currentRoom === newRoom) {
        joinRoom(ws, newRoom);
        broadcastUserJoin(ws);
        sendOnlineUsers(ws, newRoom);
        sendRoomPlugins(ws, newRoom);
        updateRoomUserCounts();
        return;
    }
    
    leaveRoom(ws, ws.clientData.currentRoom);
    
    joinRoom(ws, newRoom);
    
    ws.clientData.currentRoom = newRoom;
    
    sendSystemMessage(ws, `您已进入房间: ${getRoomName(newRoom)}`);
    
    sendOnlineUsers(ws, newRoom);
    
    sendRoomPlugins(ws, newRoom);
    
    broadcastUserJoin(ws);
    
    updateRoomUserCounts();
}

function handleLeaveRoom(ws, data) {
    const room = data.room || ws.clientData.currentRoom;
    
    if (!rooms.has(room)) {
        return;
    }
    
    leaveRoom(ws, room);
    
    sendSystemMessage(ws, `您已离开房间: ${getRoomName(room)}`);
    
    broadcastUserLeave(ws);
    
    updateRoomUserCounts();
}

function handleUserStatusUpdate(ws, data) {
    
    ws.clientData.status = data.status;
    
    const message = {
        type: 'user_status_update',
        data: {
            user: {
                id: ws.clientData.id,
                status: data.status
            },
            timestamp: Date.now()
        }
    };
    
    broadcast(message);
    
    console.log(`[${new Date().toLocaleString()}] 用户状态更新: ${ws.clientData.nickname} -> ${data.status}`);
}

function handlePing(ws, data) {
    
    const message = {
        type: 'pong',
        data: {
            timestamp: Date.now()
        }
    };
    sendMessage(ws, message);
}

// 设置在线用户：若同账号已有连接（多端登录），先终止旧连接再替换，防止连接对象与监听器泄漏
function setOnlineUser(userId, ws) {
    const existing = onlineUsers.get(userId);
    if (existing && existing !== ws && existing.readyState !== WebSocket.CLOSED) {
        try { existing.terminate(); } catch (e) {}
    }
    onlineUsers.set(userId, ws);
}

function joinRoom(ws, room) {
    
    const roomInfo = rooms.get(room);
    if (roomInfo) {
        roomInfo.users.add(ws.clientData.id);
    }
    
    setOnlineUser(ws.clientData.id, ws);
    
    console.log(`[${new Date().toLocaleString()}] 加入房间: ${getClientInfo(ws)} -> ${room}`);
}

function leaveRoom(ws, room) {
    
    const roomInfo = rooms.get(room);
    if (roomInfo) {
        roomInfo.users.delete(ws.clientData.id);
    }
    
    console.log(`[${new Date().toLocaleString()}] 离开房间: ${getClientInfo(ws)} -> ${room}`);
}

function leaveAllRooms(ws) {
    const roomsToDelete = [];
    rooms.forEach((roomInfo, room) => {
        roomInfo.users.delete(ws.clientData.id);
        
        if (room !== 'general' && room !== 'forum' && !roomInfo.permanent && roomInfo.users.size === 0) {
            roomsToDelete.push(room);
        }
    });
    roomsToDelete.forEach(roomId => {
        rooms.delete(roomId);
        deleteRoomHistory(roomId);
        broadcast({
            type: 'room_deleted',
            data: { roomId: roomId, timestamp: Date.now() }
        });
        console.log(`[${new Date().toLocaleString()}] 房间已自动删除(无人): ${roomId}`);
    });
    if (roomsToDelete.length > 0) {
        saveRoomsData();
    }
}

function getRoomName(room) {
    
    const roomInfo = rooms.get(room);
    if (roomInfo && roomInfo.name) return roomInfo.name;
    
    const roomNames = {
        'general': '默认房间',
        'forum': '默认房间2 - 论坛'
    };
    return roomNames[room] || room;
}

function getClientById(clientId) {
    return onlineUsers.get(clientId) || null;
}

function getOnlineUsersInRoom(room) {
    const users = [];
    const roomInfo = rooms.get(room);
    
    if (roomInfo) {
        roomInfo.users.forEach((clientId) => {
            const client = onlineUsers.get(clientId);
            if (client) {
                users.push({
                    id: client.clientData.id,
                    username: client.clientData.username,
                    nickname: client.clientData.nickname,
                    avatar: client.clientData.avatar,
                    title: client.clientData.title || '',
                    status: client.clientData.status,
                    joinedAt: client.clientData.joinedAt
                });
            }
        });
    }
    
    return users;
}

function sendOnlineUsers(ws, room) {
    const users = getOnlineUsersInRoom(room);
    const message = {
        type: 'online_users',
        data: {
            room: room,
            users: users,
            timestamp: Date.now()
        }
    };
    sendMessage(ws, message);
}

function sendRoomList(ws) {
    const roomList = [];
    rooms.forEach((roomInfo, room) => {
        roomList.push({
            id: room,
            name: roomInfo.name || getRoomName(room),
            displayName: roomInfo.name || getRoomName(room),
            description: roomInfo.description || '',
            createdBy: roomInfo.createdBy || 'system',
            permanent: roomInfo.permanent || false,
            hasPassword: !!roomInfo.password,
            userCount: roomInfo.users.size,
            type: roomInfo.type || 'chat'
        });
    });

    const message = {
        type: 'room_list',
        data: {
            rooms: roomList,
            timestamp: Date.now()
        }
    };
    sendMessage(ws, message);
}

function broadcastUserJoin(ws) {
    const message = {
        type: 'user_join',
        data: {
            room: ws.clientData.currentRoom,
            user: {
                id: ws.clientData.id,
                nickname: ws.clientData.nickname,
                avatar: ws.clientData.avatar,
                status: ws.clientData.status,
                joinedAt: ws.clientData.joinedAt
            },
            timestamp: Date.now()
        }
    };
    
    broadcastToRoom(ws.clientData.currentRoom, message, ws);

    updateRoomUserCounts();
}

function broadcastUserLeave(ws) {
    const message = {
        type: 'user_leave',
        data: {
            room: ws.clientData.currentRoom,
            user: {
                id: ws.clientData.id,
                nickname: ws.clientData.nickname
            },
            timestamp: Date.now()
        }
    };
    
    broadcastToRoom(ws.clientData.currentRoom, message, ws);
    
    updateRoomUserCounts();
}

function updateRoomUserCounts() {
    const roomCounts = {};
    rooms.forEach((roomInfo, room) => {
        roomCounts[room] = roomInfo.users.size;
    });
    
    const message = {
        type: 'room_counts',
        data: {
            counts: roomCounts,
            timestamp: Date.now()
        }
    };
    
    broadcast(message);
}

function handleRegister(ws, data) {
    const { username, password, avatar } = data;
    
    if (!username || !password || !avatar) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：参数不完整'
            }
        });
        return;
    }
    
    const reservedUsernames = ['admin', 'system', 'root'];
    if (reservedUsernames.includes(username.toLowerCase())) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：该用户名是保留用户名，不可注册'
            }
        });
        return;
    }
    
    if (users.has(username)) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：用户名已存在'
            }
        });
        return;
    }
    
    const userId = generateClientId();
    
    const userInfo = {
        id: userId,
        username: username,
        nickname: username, 
        password: PASSWORD_HASH_PREFIX + hashPassword(password), 
        avatar: avatar,
        signature: '', 
        status: 'online',
        joinedAt: Date.now(),
        isAdmin: false,
        passwordHashed: true
    };

    users.set(username, userInfo);
    saveUsersData();

    friendships.set(userId, new Set());
    followings.set(userId, new Set());
    userActivities.set(userId, []);
    
    const oldId = ws.clientData.id;
    
    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: ws.clientData.currentRoom || 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false
    };
    
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }
    
    joinRoom(ws, ws.clientData.currentRoom);
    
    sendMessage(ws, {
        type: 'register_result',
        data: {
            success: true,
            message: '注册成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin
            }
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 用户注册成功: ${username} (${userId})`);
}

function handleLogin(ws, data) {
    const { username, password } = data;
    
    if (!username || !password) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：参数不完整'
            }
        });
        return;
    }
    
    const userInfo = users.get(username);
    if (!userInfo) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：用户名或密码错误'
            }
        });
        return;
    }
    
    if (!verifyPassword(password, userInfo.password, userInfo.passwordHashed)) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：用户名或密码错误'
            }
        });
        return;
    }
    
    if (bannedUsers.has(userInfo.id)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: `登录失败：账号已被封禁，原因：${banInfo.reason || '违规操作'}`
            }
        });
        return;
    }
    
    const oldId = ws.clientData.id;
    
    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // C. 粉丝身份信息
        isToy: true,
        isFollowingAuthor: userInfo.isFollowingAuthor || false,
        hasFanMedal: userInfo.hasFanMedal || false,
        fanMedalLevel: userInfo.fanMedalLevel || 0,
        isCharging: userInfo.isCharging || false
    };
    
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }
    
    joinRoom(ws, 'general');
    
    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '登录成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false
            }
        }
    });
    
    sendSystemMessage(ws, `欢迎回来，${userInfo.nickname}！`);

    sendOnlineUsers(ws, 'general');

    sendRoomList(ws);
    
    broadcastUserJoin(ws);
    
    console.log(`[${new Date().toLocaleString()}] 用户登录成功: ${username} (${userInfo.id})`);
}

// SSO 通行证登录（无需密码，妖灵社区通行证认证）
function handleSsoLogin(ws, data) {
    const { passId, username, nickname } = data;
    const passToken = data.passToken || data.siteToken;

    if (!passId || !username) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'SSO登录失败：参数不完整' }
        });
        return;
    }

    // 安全:SSO 登录必须携带有效通行证凭证(siteToken/passToken)，
    // 凭证无效或已过期则拒绝登录
    const tokenEntry = verifyPassToken(passToken);
    if (!tokenEntry) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'SSO登录失败：通行证凭证无效或已过期，请重新登录通行证' }
        });
        return;
    }
    if (!tokenEntry.username || tokenEntry.username !== String(username)) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'SSO登录失败：通行证身份不匹配' }
        });
        return;
    }

    const ssoUsername = 'yl_' + username;
    const existingUser = users.get(ssoUsername);

    if (existingUser && bannedUsers.has(existingUser.id)) {
        const banInfo = bannedUsers.get(existingUser.id);
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: `登录失败：账号已被封禁，原因：${banInfo.reason || '违规操作'}` }
        });
        return;
    }

    let userInfo;
    if (existingUser) {
        userInfo = existingUser;
        userInfo.nickname = nickname || userInfo.nickname;
        userInfo.status = 'online';
    } else {
        // 首次SSO登录，自动创建账号
        const userId = generateClientId();
        userInfo = {
            id: userId,
            username: ssoUsername,
            nickname: nickname || username,
            password: PASSWORD_HASH_PREFIX + hashPassword(passId + '_sso_' + Date.now()),
            avatar: '',
            signature: '妖灵社区通行证用户',
            status: 'online',
            joinedAt: Date.now(),
            isAdmin: false,
            passwordHashed: true,
            ssoPassId: passId
        };
        users.set(ssoUsername, userInfo);
        saveUsersData();
        friendships.set(userId, new Set());
        followings.set(userId, new Set());
        userActivities.set(userId, []);
    }

    // 从通行证同步最新资料（昵称/签名/邮箱/头像）
    try {
        const passUsersFile = path.join(PASS_DATA_DIR, 'yaoling-users.json');
        if (fs.existsSync(passUsersFile)) {
            const passUsers = JSON.parse(fs.readFileSync(passUsersFile, 'utf-8'));
            const passUserData = passUsers[username];
            if (passUserData) {
                userInfo.nickname = passUserData.nickname || userInfo.nickname;
                if (passUserData.signature) userInfo.signature = passUserData.signature;
                if (passUserData.email) userInfo.email = passUserData.email;
                userInfo.ssoPassId = passUserData.id;
                // 头像：聊天室自定义头像优先，否则跟随通行证头像
                const passAvatar = passUserData.avatar ? '/api/yaoLing/avatar/' + passUserData.id : '';
                const hasCustomAvatar = userInfo.avatar && !String(userInfo.avatar).startsWith('/api/yaoLing/avatar/');
                userInfo.avatar = hasCustomAvatar ? userInfo.avatar : passAvatar;
            }
        }
    } catch (e) {
        console.error('[Chat] 同步通行证资料失败:', e.message);
    }
    saveUsersData();

    const oldId = ws.clientData.id;

    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false
    };

    // 清理旧连接（与 handleLogin 逻辑一致）
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }

    setOnlineUser(userInfo.id, ws);
    joinRoom(ws, 'general');

    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '社区账号登录成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false,
                isSso: true
            }
        }
    });

    sendSystemMessage(ws, `欢迎回来，${userInfo.nickname}！（社区账号登录）`);
    sendOnlineUsers(ws, 'general');
    sendRoomList(ws);
    broadcastUserJoin(ws);

    console.log(`[${new Date().toLocaleString()}] SSO通行证登录: ${ssoUsername} (${userInfo.id})`);
}

// Toy (B站) 登录 —— 通过 toy.getUserProfile 的 toyOpenId 建立聊天室账号
//
// 重要安全说明（Toy 平台限制）：
// Toy JS SDK 的官方文档明确声明：toyOpenId 是"当前 Toy 内稳定假名标识"，
// 它不是鉴权凭证，平台未提供任何服务端校验 API。因此本接口只能做"信任前端"
// 的名称映射——攻击者理论上可伪造 toyOpenId 抢占他人账号。
// 已加最低限度防护：toyOpenId 格式/长度校验 + 按 IP 速率限制，避免被暴力枚举。
// 若后续 B站 开放可校验凭证，应替换本实现。
const TOY_LOGIN_MIN_INTERVAL_MS = 2000;      // 同一来源的两次 toy_login 最小间隔
const TOY_OPENID_MIN_LEN = 8;
const TOY_OPENID_MAX_LEN = 128;
const TOY_RATE_LIMIT = new Map();

function sanitizeToyNickname(input) {
    if (!input) return '';
    let s = String(input).replace(/[\r\n\t]/g, '').trim();
    if (s.length > 32) s = s.slice(0, 32);
    return s;
}

function handleToyLogin(ws, data) {
    const rawOpenId = data && data.toyOpenId ? String(data.toyOpenId).trim() : '';
    const rawNickname = data && data.nickname ? String(data.nickname) : '';
    let avatar = data && data.avatar ? String(data.avatar) : '';

    // C. 粉丝身份信息
    const fanInfo = {
        isFollowingAuthor: !!(data && data.isFollowingAuthor),
        hasFanMedal: !!(data && data.hasFanMedal),
        fanMedalLevel: parseInt(data && data.fanMedalLevel) || 0,
        isCharging: !!(data && data.isCharging)
    };

    // 1) 格式与长度校验
    if (!rawOpenId || rawOpenId.length < TOY_OPENID_MIN_LEN || rawOpenId.length > TOY_OPENID_MAX_LEN) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'Toy登录失败：身份标识缺失或格式不正确' }
        });
        return;
    }
    if (!/^[\w\-]+$/.test(rawOpenId)) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'Toy登录失败：身份标识包含非法字符' }
        });
        return;
    }

    // 2) 按 IP 速率限制（防暴力枚举/抢占）
    const remote = ws._socket
        ? (ws._socket.remoteAddress || 'unknown')
        : (ws._remoteAddress || 'unknown');
    const now = Date.now();
    const last = TOY_RATE_LIMIT.get(remote) || 0;
    if (now - last < TOY_LOGIN_MIN_INTERVAL_MS) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'Toy登录过于频繁，请稍后再试' }
        });
        return;
    }
    TOY_RATE_LIMIT.set(remote, now);

    // 3) 头像白名单：只接受可信域名，防外链挂马
    if (avatar && avatar.length > 512) avatar = '';
    if (avatar && !/^https?:\/\//i.test(avatar)) avatar = '';

    // 4) 昵称清理
    const cleanNickname = sanitizeToyNickname(rawNickname);
    if (!cleanNickname) {
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: 'Toy登录失败：昵称为空' }
        });
        return;
    }

    const ssoUsername = 'toy_' + rawOpenId;
    const existingUser = users.get(ssoUsername);

    if (existingUser && bannedUsers.has(existingUser.id)) {
        const banInfo = bannedUsers.get(existingUser.id);
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: `登录失败：账号已被封禁，原因：${banInfo.reason || '违规操作'}` }
        });
        return;
    }

    let userInfo;
    let isNewUser = false;
    if (existingUser) {
        userInfo = existingUser;
        // Toy 端昵称可能已更新，跟随更新
        if (cleanNickname && cleanNickname !== userInfo.nickname) {
            userInfo.nickname = cleanNickname;
        }
        userInfo.status = 'online';
        // Toy 头像：仅当用户在聊天室内未自定义头像时才覆盖
        const hasCustomAvatar = userInfo.avatar && !String(userInfo.avatar).startsWith('/api/yaoLing/avatar/');
        if (avatar && !hasCustomAvatar) userInfo.avatar = avatar;
        userInfo.toyOpenId = rawOpenId;
        // C. 更新粉丝身份信息（每次登录刷新）
        if (fanInfo) {
            userInfo.isFollowingAuthor = fanInfo.isFollowingAuthor;
            userInfo.hasFanMedal = fanInfo.hasFanMedal;
            userInfo.fanMedalLevel = fanInfo.fanMedalLevel || 0;
            userInfo.isCharging = fanInfo.isCharging;
        }
    } else {
        // 首次 Toy 登录，自动创建账号
        const userId = generateClientId();
        userInfo = {
            id: userId,
            username: ssoUsername,
            nickname: cleanNickname,
            // 生成不可能碰撞的密码哈希：前端不校验，仅作为字段占位
            password: PASSWORD_HASH_PREFIX + hashPassword(rawOpenId + '_toy_' + Date.now() + '_' + userId),
            avatar: avatar || '',
            signature: 'B站Toy用户',
            status: 'online',
            joinedAt: Date.now(),
            isAdmin: false,
            isSuperAdmin: false,
            passwordHashed: true,
            toyOpenId: rawOpenId,
            // C. 粉丝身份信息
            isFollowingAuthor: fanInfo ? fanInfo.isFollowingAuthor : false,
            hasFanMedal: fanInfo ? fanInfo.hasFanMedal : false,
            fanMedalLevel: fanInfo ? (fanInfo.fanMedalLevel || 0) : 0,
            isCharging: fanInfo ? fanInfo.isCharging : false
        };
        users.set(ssoUsername, userInfo);
        saveUsersData();
        friendships.set(userId, new Set());
        followings.set(userId, new Set());
        userActivities.set(userId, []);
        isNewUser = true;
    }
    saveUsersData();

    const oldId = ws.clientData.id;

    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // C. 粉丝身份信息
        isToy: true,
        isFollowingAuthor: userInfo.isFollowingAuthor || false,
        hasFanMedal: userInfo.hasFanMedal || false,
        fanMedalLevel: userInfo.fanMedalLevel || 0,
        isCharging: userInfo.isCharging || false
    };

    // 清理旧连接（与 handleLogin 一致）
    if (oldId && oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }

    setOnlineUser(userInfo.id, ws);
    joinRoom(ws, 'general');

    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: isNewUser ? 'B站Toy用户首次登录成功' : `欢迎回来，${userInfo.nickname}！`,
            isNewUser: isNewUser,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false,
                isToy: true,
                // C. 粉丝身份信息
                isFollowingAuthor: userInfo.isFollowingAuthor || false,
                hasFanMedal: userInfo.hasFanMedal || false,
                fanMedalLevel: userInfo.fanMedalLevel || 0,
                isCharging: userInfo.isCharging || false
            }
        }
    });

    sendSystemMessage(ws, `欢迎${isNewUser ? '新' : '回'}来的 ${userInfo.nickname}！（B站Toy登录）`);
    sendOnlineUsers(ws, 'general');
    sendRoomList(ws);
    broadcastUserJoin(ws);

    console.log(`[${new Date().toLocaleString()}] Toy登录: ${ssoUsername} (${userInfo.id})${isNewUser ? ' [新用户]' : ''}`);
}

function sendVerificationEmail(email, code, type) {
    let subject = '';
    let html = '';
    let text = '';
    
    switch (type) {
        case 'register':
            subject = '罗小黑聊天室 - 注册验证码';
            html = `<p>您好！感谢您注册罗小黑聊天室。</p><p>您的注册验证码是：<strong>${code}</strong></p><p>验证码有效期为5分钟，请及时使用。</p>`;
            text = `您好！感谢您注册罗小黑聊天室。\n\n您的注册验证码是：${code}\n\n验证码有效期为5分钟，请及时使用。`;
            break;
        case 'login':
            subject = '罗小黑聊天室 - 登录验证码';
            html = `<p>您好！您正在使用邮箱验证码登录罗小黑聊天室。</p><p>您的登录验证码是：<strong>${code}</strong></p><p>验证码有效期为5分钟，请及时使用。</p>`;
            text = `您好！您正在使用邮箱验证码登录罗小黑聊天室。\n\n您的登录验证码是：${code}\n\n验证码有效期为5分钟，请及时使用。`;
            break;
        case 'forgot':
            subject = '罗小黑聊天室 - 找回密码验证码';
            html = `<p>您好！您正在找回罗小黑聊天室的密码。</p><p>您的验证码是：<strong>${code}</strong></p><p>验证码有效期为5分钟，请及时使用。</p>`;
            text = `您好！您正在找回罗小黑聊天室的密码。\n\n您的验证码是：${code}\n\n验证码有效期为5分钟，请及时使用。`;
            break;
        case 'profile':
            subject = '罗小黑聊天室 - 邮箱验证';
            html = `<p>您好！您正在绑定或更改罗小黑聊天室的邮箱。</p><p>您的验证码是：<strong>${code}</strong></p><p>验证码有效期为5分钟，请及时使用。</p>`;
            text = `您好！您正在绑定或更改罗小黑聊天室的邮箱。\n\n您的验证码是：${code}\n\n验证码有效期为5分钟，请及时使用。`;
            break;
        default:
            subject = '罗小黑聊天室 - 验证码';
            html = `<p>您好！您的验证码是：<strong>${code}</strong></p><p>验证码有效期为5分钟，请及时使用。</p>`;
            text = `您好！您的验证码是：${code}\n\n验证码有效期为5分钟，请及时使用。`;
            break;
    }
    
    const mailOptions = {
        from: '罗小黑聊天室 <' + emailConfig.auth.user + '>',
        to: email,
        subject: subject,
        text: text,
        html: html
    };
    
    transporter.sendMail(mailOptions, (error, info) => {
        if (error) {
            console.error(`[${new Date().toLocaleString()}] 发送验证码邮件失败: ${error.message}`);
        } else {
            console.log(`[${new Date().toLocaleString()}] 验证码邮件发送成功: ${email}`);
        }
    });
}

function handleSendVerificationCode(ws, data) {
    const { email, type } = data;
    
    if (!email || !type) {
        sendMessage(ws, {
            type: 'verification_code_result',
            data: {
                success: false,
                message: '参数不完整'
            }
        });
        return;
    }
    
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        sendMessage(ws, {
            type: 'verification_code_result',
            data: {
                success: false,
                message: '请输入有效的邮箱地址'
            }
        });
        return;
    }
    
    if (type === 'register') {
        const existingUser = Array.from(users.values()).find(u => u.email === email);
        if (existingUser) {
            sendMessage(ws, {
                type: 'verification_code_result',
                data: {
                    success: false,
                    message: '该邮箱已被注册'
                }
            });
            return;
        }
    } else if (type === 'login' || type === 'forgot') {
        const existingUser = Array.from(users.values()).find(u => u.email === email);
        if (!existingUser) {
            sendMessage(ws, {
                type: 'verification_code_result',
                data: {
                    success: false,
                    message: '该邮箱未注册'
                }
            });
            return;
        }
    }
    
    const existingCode = verificationCodes.get(email);
    if (existingCode && Date.now() < existingCode.expiresAt) {
        sendMessage(ws, {
            type: 'verification_code_result',
            data: {
                success: false,
                message: '验证码发送过于频繁，请稍后再试'
            }
        });
        return;
    }
    
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = Date.now() + 5 * 60 * 1000;
    
    verificationCodes.set(email, { code, type, expiresAt });
    
    sendVerificationEmail(email, code, type);
    
    sendMessage(ws, {
        type: 'verification_code_result',
        data: {
            success: true,
            message: '验证码已发送到您的邮箱，请查收'
        }
    });
}

function handleLoginWithEmail(ws, data) {
    const { email, code } = data;
    
    if (!email || !code) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：参数不完整'
            }
        });
        return;
    }
    
    const storedCode = verificationCodes.get(email);
    if (!storedCode) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：验证码不存在，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.type !== 'login') {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：验证码类型不正确'
            }
        });
        return;
    }
    
    if (Date.now() > storedCode.expiresAt) {
        verificationCodes.delete(email);
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：验证码已过期，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.code !== code) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：验证码错误'
            }
        });
        return;
    }
    
    const userInfo = Array.from(users.values()).find(u => u.email === email);
    if (!userInfo) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：该邮箱未绑定账号，请先注册或在个人资料中绑定邮箱'
            }
        });
        return;
    }
    
    if (bannedUsers.has(userInfo.id)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: `登录失败：账号已被封禁，原因：${banInfo.reason || '违规操作'}`
            }
        });
        return;
    }
    
    verificationCodes.delete(email);
    
    const oldId = ws.clientData.id;
    
    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false
    };
    
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }
    
    joinRoom(ws, 'general');
    
    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '登录成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false
            }
        }
    });
    
    sendSystemMessage(ws, `欢迎回来，${userInfo.nickname}！`);
    sendOnlineUsers(ws, 'general');
    sendRoomList(ws);
    broadcastUserJoin(ws);
    
    console.log(`[${new Date().toLocaleString()}] 用户邮箱登录成功: ${userInfo.username} (${userInfo.id})`);
}

function handleRegisterWithEmail(ws, data) {
    const { username, password, email, code, avatar } = data;
    
    if (!username || !password || !email || !code || !avatar) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：参数不完整'
            }
        });
        return;
    }
    
    const reservedUsernames = ['admin', 'system', 'root'];
    if (reservedUsernames.includes(username.toLowerCase())) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：该用户名是保留用户名，不可注册'
            }
        });
        return;
    }
    
    if (users.has(username)) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：用户名已存在'
            }
        });
        return;
    }
    
    const existingUser = Array.from(users.values()).find(u => u.email === email);
    if (existingUser) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：该邮箱已被注册'
            }
        });
        return;
    }
    
    const storedCode = verificationCodes.get(email);
    if (!storedCode) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：验证码不存在，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.type !== 'register') {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：验证码类型不正确'
            }
        });
        return;
    }
    
    if (Date.now() > storedCode.expiresAt) {
        verificationCodes.delete(email);
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：验证码已过期，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.code !== code) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：验证码错误'
            }
        });
        return;
    }
    
    verificationCodes.delete(email);
    
    const userId = generateClientId();
    
    const userInfo = {
        id: userId,
        username: username,
        nickname: username,
        password: password,
        email: email,
        avatar: avatar,
        signature: '',
        status: 'online',
        joinedAt: Date.now(),
        isAdmin: false
    };
    
    users.set(username, userInfo);
    saveUsersData();
    
    friendships.set(userId, new Set());
    followings.set(userId, new Set());
    userActivities.set(userId, []);
    
    const oldId = ws.clientData.id;
    
    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: ws.clientData.currentRoom || 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false
    };
    
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }
    
    joinRoom(ws, ws.clientData.currentRoom);
    
    sendMessage(ws, {
        type: 'register_result',
        data: {
            success: true,
            message: '注册成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin
            }
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 用户邮箱注册成功: ${username} (${userId})`);
}

function handleResetPassword(ws, data) {
    const { email, code, newPassword } = data;
    
    if (!email || !code || !newPassword) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：参数不完整'
            }
        });
        return;
    }
    
    if (newPassword.length < 6) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：密码长度至少6个字符'
            }
        });
        return;
    }
    
    const storedCode = verificationCodes.get(email);
    if (!storedCode) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：验证码不存在，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.type !== 'forgot') {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：验证码类型不正确'
            }
        });
        return;
    }
    
    if (Date.now() > storedCode.expiresAt) {
        verificationCodes.delete(email);
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：验证码已过期，请重新获取'
            }
        });
        return;
    }
    
    if (storedCode.code !== code) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：验证码错误'
            }
        });
        return;
    }
    
    const userInfo = Array.from(users.values()).find(u => u.email === email);
    if (!userInfo) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：用户不存在'
            }
        });
        return;
    }
    
    verificationCodes.delete(email);
    
    userInfo.password = PASSWORD_HASH_PREFIX + hashPassword(newPassword);
    userInfo.passwordHashed = true;
    saveUsersData();
    
    sendMessage(ws, {
        type: 'reset_password_result',
        data: {
            success: true,
            message: '密码重置成功，请使用新密码登录'
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 用户密码重置成功: ${userInfo.username} (${userInfo.id})`);
}

function handleCreateRoom(ws, data) {
    const { name, description, password, permanent } = data;

    if (!name || name.trim() === '') {
        sendSystemMessage(ws, '创建房间失败：房间名称不能为空');
        return;
    }

    // 安全:限制房间总数与永久房间创建权限,防止资源耗尽
    if (rooms.size >= 200) {
        sendSystemMessage(ws, '创建房间失败：房间数量已达上限(200)');
        return;
    }
    if (permanent && !(ws.clientData.isAdmin || ws.clientData.isSuperAdmin)) {
        sendSystemMessage(ws, '创建房间失败：只有管理员可以创建永久房间');
        return;
    }
    if (!ws.clientData.isAuthenticated && !ws.clientData.id) {
        sendSystemMessage(ws, '创建房间失败：请先登录');
        return;
    }

    const roomId = String(++roomCounter);

    const room = {
        id: roomId,
        name: name,
        description: description || '',
        password: password || null,
        createdBy: ws.clientData.id,
        createdAt: Date.now(),
        permanent: !!permanent,
        users: new Set(),
        defaultPlugins: []
    };

    rooms.set(roomId, room);

    saveRoomHistory(roomId, []);

    saveRoomsData();

    sendMessage(ws, {
        type: 'create_room_result',
        data: {
            success: true,
            message: '房间创建成功',
            room: {
                id: room.id,
                name: room.name,
                description: room.description,
                createdBy: room.createdBy,
                createdAt: room.createdAt,
                permanent: room.permanent,
                hasPassword: !!room.password
            }
        }
    });

    broadcast({
        type: 'room_created',
        data: {
            room: {
                id: room.id,
                name: room.name,
                description: room.description,
                createdBy: room.createdBy,
                createdAt: room.createdAt,
                permanent: room.permanent,
                hasPassword: !!room.password
            },
            timestamp: Date.now()
        }
    });

    console.log(`[${new Date().toLocaleString()}] 房间创建成功: ${name} (#${roomId}) by ${ws.clientData.nickname}${permanent ? ' [永久]' : ''}`);
}

function handleDeleteRoom(ws, data) {
    const { roomId } = data;

    if (!roomId) {
        sendSystemMessage(ws, '删除房间失败：参数不完整');
        return;
    }

    if (roomId === 'general' || roomId === 'forum') {
        sendSystemMessage(ws, '删除房间失败：该房间为系统默认房间，不可删除');
        return;
    }

    const room = rooms.get(roomId);
    if (!room) {
        sendSystemMessage(ws, '删除房间失败：房间不存在');
        return;
    }

    if (room.createdBy !== ws.clientData.id) {
        sendSystemMessage(ws, '删除房间失败：只有房间创建者才能删除房间');
        return;
    }
    
    rooms.delete(roomId);

    deleteRoomHistory(roomId);

    saveRoomsData();
    
    sendMessage(ws, {
        type: 'delete_room_result',
        data: {
            success: true,
            message: '房间删除成功',
            roomId: roomId
        }
    });
    
    broadcast({
        type: 'room_deleted',
        data: {
            roomId: roomId,
            timestamp: Date.now()
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 房间删除成功: ${room.name} (${roomId}) by ${ws.clientData.nickname}`);
}

function handleGetHistory(ws, data) {
    const { roomId, limit = 50 } = data;
    
    if (!roomId) {
        sendSystemMessage(ws, '获取历史消息失败：参数不完整');
        return;
    }
    
    if (!rooms.has(roomId)) {
        sendSystemMessage(ws, '获取历史消息失败：房间不存在');
        return;
    }
    
    const history = getRoomHistory(roomId);
    
    // 安全:limit 上限限制,防止一次性读取全部历史
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
    sendMessage(ws, {
        type: 'history_messages',
        data: {
            roomId: roomId,
            messages: history.slice(-safeLimit), 
            timestamp: Date.now()
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 发送历史消息: ${roomId} ${history.length}条 -> ${ws.clientData.nickname}`);
}

function findUserByIdentifier(identifier) {
    
    if (users.has(identifier)) {
        return users.get(identifier);
    }
    
    for (const user of users.values()) {
        if (user.id === identifier || user.username === identifier) {
            return user;
        }
    }
    return null;
}

function getPrivateSessionId(userId1, userId2) {
    return [userId1, userId2].sort().join('_');
}

function handleUpdateProfile(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { nickname, avatar, signature, email, emailCode } = data;
    const username = ws.clientData.username;
    const userInfo = users.get(username);

    if (!userInfo) {
        sendSystemMessage(ws, '用户不存在');
        return;
    }

    if (nickname !== undefined) {
        if (nickname.length < 2 || nickname.length > 20) {
            sendSystemMessage(ws, '昵称长度需在2-20个字符之间');
            return;
        }
        userInfo.nickname = nickname;
        ws.clientData.nickname = nickname;
    }

    if (avatar !== undefined) {
        const validAvatars = ['avatar1', 'avatar2', 'avatar3', 'avatar4'];
        if (!validAvatars.includes(avatar) && !avatar.startsWith('/uploads/avatars/')) {
            sendSystemMessage(ws, '无效的头像');
            return;
        }
        userInfo.avatar = avatar;
        ws.clientData.avatar = avatar;
        
        forumThreads.forEach(t => {
            if (t.author && t.author.id === userInfo.id) {
                t.author.avatar = avatar;
            }
            if (t.posts) {
                t.posts.forEach(p => {
                    if (p.author && p.author.id === userInfo.id) {
                        p.author.avatar = avatar;
                    }
                });
            }
        });
        saveForumData();
    }

    if (signature !== undefined) {
        if (signature.length > 100) {
            sendSystemMessage(ws, '个性签名不能超过100个字符');
            return;
        }
        userInfo.signature = signature;
    }

    if (email !== undefined) {
        if (!isValidEmail(email)) {
            sendMessage(ws, {
                type: 'profile_updated',
                data: {
                    success: false,
                    message: '无效的邮箱地址'
                }
            });
            return;
        }
        
        for (const [existingUsername, existingUser] of users) {
            if (existingUser.email === email && existingUsername !== username) {
                sendMessage(ws, {
                    type: 'profile_updated',
                    data: {
                        success: false,
                        message: '该邮箱已被其他用户绑定'
                    }
                });
                return;
            }
        }
        
        if (!emailCode) {
            sendMessage(ws, {
                type: 'profile_updated',
                data: {
                    success: false,
                    message: '请输入验证码'
                }
            });
            return;
        }
        
        const codeData = verificationCodes.get(email);
        if (!codeData || codeData.code !== emailCode) {
            sendMessage(ws, {
                type: 'profile_updated',
                data: {
                    success: false,
                    message: '验证码错误'
                }
            });
            return;
        }
        
        userInfo.email = email;
        ws.clientData.email = email;
        verificationCodes.delete(email);
    }

    users.set(username, userInfo);
    saveUsersData();

    sendMessage(ws, {
        type: 'profile_updated',
        data: {
            success: true,
            message: '资料更新成功',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature,
                title: userInfo.title || '',
                email: userInfo.email,
                status: userInfo.status,
                joinedAt: userInfo.joinedAt
            }
        }
    });

    if (ws.clientData.currentRoom) {
        const updateMessage = {
            type: 'user_status_update',
            data: {
                user: {
                    id: userInfo.id,
                    nickname: userInfo.nickname,
                    avatar: userInfo.avatar,
                    status: ws.clientData.status
                },
                room: ws.clientData.currentRoom
            }
        };
        broadcastToRoom(ws.clientData.currentRoom, updateMessage, ws);
    }

    console.log(`[${new Date().toLocaleString()}] 用户资料更新: ${username}`);
}

// 修改用户名
function handleUpdateUsername(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '请先登录' } });
        return;
    }
    const oldUsername = ws.clientData.username;
    const userInfo = users.get(oldUsername);
    if (!userInfo) {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '用户不存在' } });
        return;
    }
    const newUsername = data && data.username;
    if (!newUsername || typeof newUsername !== 'string') {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '请输入新用户名' } });
        return;
    }
    const trimmed = newUsername.trim();
    if (!isValidUsername(trimmed)) {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '用户名需为3-20位字母、数字或下划线' } });
        return;
    }
    const reservedUsernames = ['admin', 'system', 'root'];
    if (reservedUsernames.includes(trimmed.toLowerCase())) {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '该用户名禁止使用' } });
        return;
    }
    if (trimmed === oldUsername) {
        sendMessage(ws, { type: 'update_username_result', data: { success: true, username: trimmed, message: '用户名未变化' } });
        return;
    }
    if (users.has(trimmed)) {
        sendMessage(ws, { type: 'update_username_result', data: { success: false, message: '该用户名已被占用' } });
        return;
    }

    // 迁移 users Map 的 key（id 保持不变，关注/私信等按 id 存储不受影响）
    users.delete(oldUsername);
    userInfo.username = trimmed;
    users.set(trimmed, userInfo);

    ws.clientData.username = trimmed;

    saveUsersData();

    sendMessage(ws, {
        type: 'update_username_result',
        data: {
            success: true,
            username: trimmed,
            message: '用户名修改成功'
        }
    });

    // 广播给同房间其他用户，刷新其显示的昵称/用户名
    if (ws.clientData.currentRoom) {
        broadcastToRoom(ws.clientData.currentRoom, {
            type: 'user_status_update',
            data: {
                user: {
                    id: userInfo.id,
                    username: userInfo.username,
                    nickname: userInfo.nickname,
                    avatar: userInfo.avatar,
                    title: userInfo.title || '',
                    status: ws.clientData.status
                },
                room: ws.clientData.currentRoom
            }
        }, ws);
    }

    console.log(`[${new Date().toLocaleString()}] 用户名修改: ${oldUsername} -> ${trimmed} (ID: ${userInfo.id})`);
}

function handleGetUserInfo(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { identifier } = data;
    if (!identifier) {
        sendSystemMessage(ws, '请输入用户名或用户ID');
        return;
    }

    const user = findUserByIdentifier(identifier);
    if (!user) {
        sendMessage(ws, {
            type: 'user_info',
            data: {
                success: false,
                message: '用户不存在'
            }
        });
        return;
    }

    const myFriends = friendships.get(ws.clientData.id);
    const isFriend = myFriends ? myFriends.has(user.id) : false;

    // 统计用户发布的帖子数
    let threadCount = 0;
    if (Array.isArray(forumThreads)) {
        threadCount = forumThreads.filter(t => t.author && t.author.id === user.id).length;
    }

    sendMessage(ws, {
        type: 'user_info',
        data: {
            success: true,
            user: {
                id: user.id,
                username: user.username,
                nickname: user.nickname,
                avatar: user.avatar,
                signature: user.signature || '',
                title: user.title || '',
                status: onlineUsers.has(user.id) ? 'online' : 'offline',
                isFriend: isFriend,
                joinedAt: user.joinedAt,
                threadCount: threadCount
            }
        }
    });
}

function handleAddFriend(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { identifier } = data;
    if (!identifier) {
        sendSystemMessage(ws, '请输入用户名或用户ID');
        return;
    }

    const targetUser = findUserByIdentifier(identifier);
    if (!targetUser) {
        sendMessage(ws, {
            type: 'friend_added',
            data: {
                success: false,
                message: '用户不存在'
            }
        });
        return;
    }

    if (targetUser.id === ws.clientData.id) {
        sendMessage(ws, {
            type: 'friend_added',
            data: {
                success: false,
                message: '不能添加自己为好友'
            }
        });
        return;
    }

    if (!friendships.has(ws.clientData.id)) {
        friendships.set(ws.clientData.id, new Set());
    }
    if (!friendships.has(targetUser.id)) {
        friendships.set(targetUser.id, new Set());
    }

    const myFriends = friendships.get(ws.clientData.id);
    if (myFriends.has(targetUser.id)) {
        sendMessage(ws, {
            type: 'friend_added',
            data: {
                success: false,
                message: '该用户已经是你的好友'
            }
        });
        return;
    }

    myFriends.add(targetUser.id);
    friendships.get(targetUser.id).add(ws.clientData.id);

    const friendInfo = {
        id: targetUser.id,
        username: targetUser.username,
        nickname: targetUser.nickname,
        avatar: targetUser.avatar,
        signature: targetUser.signature || '',
        title: targetUser.title || '',
        status: onlineUsers.has(targetUser.id) ? 'online' : 'offline'
    };

    sendMessage(ws, {
        type: 'friend_added',
        data: {
            success: true,
            message: '添加好友成功',
            friend: friendInfo
        }
    });

    const targetWs = getClientById(targetUser.id);
    if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        const myInfo = {
            id: ws.clientData.id,
            username: ws.clientData.username,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar,
            signature: users.get(ws.clientData.username)?.signature || '',
            title: ws.clientData.title || '',
            status: 'online'
        };
        sendMessage(targetWs, {
            type: 'friend_request',
            data: {
                friend: myInfo,
                message: `${ws.clientData.nickname} 添加你为好友`
            }
        });
    }

    console.log(`[${new Date().toLocaleString()}] 添加好友: ${ws.clientData.username} -> ${targetUser.username}`);
}

function handleRemoveFriend(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { friendId } = data;
    if (!friendId) {
        sendSystemMessage(ws, '请提供好友ID');
        return;
    }

    const myFriends = friendships.get(ws.clientData.id);
    if (!myFriends || !myFriends.has(friendId)) {
        sendMessage(ws, {
            type: 'friend_removed',
            data: {
                success: false,
                message: '该用户不是你的好友'
            }
        });
        return;
    }

    myFriends.delete(friendId);
    const targetFriends = friendships.get(friendId);
    if (targetFriends) {
        targetFriends.delete(ws.clientData.id);
    }

    sendMessage(ws, {
        type: 'friend_removed',
        data: {
            success: true,
            message: '删除好友成功',
            friendId: friendId
        }
    });

    console.log(`[${new Date().toLocaleString()}] 删除好友: ${ws.clientData.username} -> ${friendId}`);
}

function handleGetFriends(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const myFriends = friendships.get(ws.clientData.id);
    const friendList = [];

    if (myFriends) {
        for (const friendId of myFriends) {
            const friendInfo = findUserByIdentifier(friendId);
            if (friendInfo) {
                friendList.push({
                    id: friendInfo.id,
                    username: friendInfo.username,
                    nickname: friendInfo.nickname,
                    avatar: friendInfo.avatar,
                    signature: friendInfo.signature || '',
                    title: friendInfo.title || '',
                    status: onlineUsers.has(friendId) ? 'online' : 'offline'
                });
            }
        }
    }

    friendList.sort((a, b) => a.nickname.localeCompare(b.nickname));

    sendMessage(ws, {
        type: 'friends_list',
        data: {
            friends: friendList,
            onlineCount: friendList.filter(f => f.status === 'online').length,
            totalCount: friendList.length
        }
    });
}

// 关注功能
function handleFollowUser(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'follow_result', data: { success: false, message: '目标用户不存在' } });
        return;
    }
    if (String(targetId) === String(ws.clientData.id)) {
        sendMessage(ws, { type: 'follow_result', data: { success: false, message: '不能关注自己' } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'follow_result', data: { success: false, message: '目标用户不存在' } });
        return;
    }
    if (!followings.has(ws.clientData.id)) followings.set(ws.clientData.id, new Set());
    const myFollow = followings.get(ws.clientData.id);
    if (myFollow.has(targetUser.id)) {
        sendMessage(ws, { type: 'follow_result', data: { success: false, message: '已经关注了该用户', isFollowing: true } });
        return;
    }
    myFollow.add(targetUser.id);
    recordActivity(ws.clientData.id, 'follow', targetUser.id);

    const stats = getFollowStats(targetUser.id);
    sendMessage(ws, {
        type: 'follow_result',
        data: {
            success: true,
            message: '关注成功',
            userId: targetUser.id,
            isFollowing: true,
            followerCount: stats.followers
        }
    });

    // 通知被关注用户
    const targetWs = getClientById(targetUser.id);
    if (targetWs && targetWs.readyState === 1) {
        sendMessage(targetWs, {
            type: 'new_follower',
            data: {
                user: {
                    id: ws.clientData.id,
                    username: ws.clientData.username,
                    nickname: ws.clientData.nickname,
                    avatar: ws.clientData.avatar
                },
                message: `${ws.clientData.nickname} 关注了你`
            }
        });
    }
    console.log(`[${new Date().toLocaleString()}] 关注: ${ws.clientData.username} -> ${targetUser.username}`);
}

function handleUnfollowUser(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'unfollow_result', data: { success: false, message: '目标用户不存在' } });
        return;
    }
    if (!followings.has(ws.clientData.id)) {
        sendMessage(ws, { type: 'unfollow_result', data: { success: true, isFollowing: false } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'unfollow_result', data: { success: false, message: '目标用户不存在' } });
        return;
    }
    followings.get(ws.clientData.id).delete(targetUser.id);
    const stats = getFollowStats(targetUser.id);
    sendMessage(ws, {
        type: 'unfollow_result',
        data: {
            success: true,
            message: '已取消关注',
            userId: targetUser.id,
            isFollowing: false,
            followerCount: stats.followers
        }
    });
    console.log(`[${new Date().toLocaleString()}] 取消关注: ${ws.clientData.username} -> ${targetUser.username}`);
}

function handleCheckFollow(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendMessage(ws, { type: 'check_follow_result', data: { isFollowing: false } });
        return;
    }
    const targetId = data && data.userId;
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'check_follow_result', data: { isFollowing: false } });
        return;
    }
    const myFollow = followings.get(ws.clientData.id);
    const isFollowing = myFollow ? myFollow.has(targetUser.id) : false;
    // 互关检测：目标用户是否也关注了我
    let isFollowingBack = false;
    if (ws.clientData.isAuthenticated && followings.has(targetUser.id)) {
        isFollowingBack = followings.get(targetUser.id).has(ws.clientData.id);
    }
    const stats = getFollowStats(targetUser.id);
    sendMessage(ws, {
        type: 'check_follow_result',
        data: {
            userId: targetUser.id,
            isFollowing: isFollowing,
            isFollowingBack: isFollowingBack,
            followingCount: stats.following,
            followerCount: stats.followers
        }
    });
}

function handleGetFollowStats(ws, data) {
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'follow_stats', data: { following: 0, followers: 0 } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'follow_stats', data: { following: 0, followers: 0 } });
        return;
    }
    const stats = getFollowStats(targetUser.id);
    // 如果已登录，顺便返回是否已关注
    let isFollowing = false;
    if (ws.clientData.isAuthenticated && followings.has(ws.clientData.id)) {
        isFollowing = followings.get(ws.clientData.id).has(targetUser.id);
    }
    // 互关检测：目标用户是否也关注了我
    let isFollowingBack = false;
    if (ws.clientData.isAuthenticated && followings.has(targetUser.id)) {
        isFollowingBack = followings.get(targetUser.id).has(ws.clientData.id);
    }
    sendMessage(ws, {
        type: 'follow_stats',
        data: {
            userId: targetUser.id,
            followingCount: stats.following,
            followerCount: stats.followers,
            isFollowing: isFollowing,
            isFollowingBack: isFollowingBack
        }
    });
}

function getFollowStats(userId) {
    let following = 0;
    let followers = 0;
    if (followings.has(userId)) following = followings.get(userId).size;
    for (const [, set] of followings) {
        if (set.has(userId)) followers++;
    }
    return { following, followers };
}

// 用户活动记录
function recordActivity(userId, type, target) {
    if (!userActivities.has(userId)) userActivities.set(userId, []);
    const list = userActivities.get(userId);
    list.unshift({ type, target, timestamp: Date.now() });
    if (list.length > 200) list.length = 200;
}

function handleGetUserActivity(ws, data) {
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'user_activity', data: { activities: [], weekly: [] } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'user_activity', data: { activities: [], weekly: [] } });
        return;
    }
    const activities = userActivities.get(targetUser.id) || [];
    // 近7天活动
    const daily = {};
    const now = Date.now();
    const oneDay = 86400000;
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now - i * oneDay);
        const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        daily[key] = 0;
    }
    for (const act of activities) {
        const d = new Date(act.timestamp);
        const key = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        if (key in daily) daily[key]++;
    }
    const weekly = Object.values(daily);
    // 构造详细活动列表，附带目标用户/帖子概要
    const detailed = activities.slice(0, 30).map(act => {
        const item = { type: act.type, timestamp: act.timestamp };
        if (act.type === 'follow' && act.target) {
            const u = findUserByIdentifier(act.target);
            if (u) {
                item.targetUser = {
                    id: u.id, username: u.username,
                    nickname: u.nickname, avatar: u.avatar,
                    title: u.title || ''
                };
            }
        } else if ((act.type === 'post' || act.type === 'reply') && act.target) {
            // target 为 threadId，尝试从 forumThreads 中找到帖子标题
            const t = Array.isArray(forumThreads)
                ? forumThreads.find(x => x.id === act.target)
                : null;
            if (t) {
                item.thread = { id: t.id, title: t.title };
            } else {
                item.thread = { id: act.target, title: '' };
            }
        }
        return item;
    });
    const stats = { post: 0, reply: 0, follow: 0 };
    for (const act of activities) {
        if (stats[act.type] !== undefined) stats[act.type]++;
    }
    sendMessage(ws, {
        type: 'user_activity',
        data: {
            userId: targetUser.id,
            activities: detailed,
            weekly: weekly,
            total: activities.length,
            stats: stats
        }
    });
}

// 关注列表 / 粉丝列表
function buildUserBrief(userId) {
    const u = findUserByIdentifier(userId);
    if (!u) return null;
    return {
        id: u.id,
        username: u.username,
        nickname: u.nickname,
        avatar: u.avatar,
        signature: u.signature || '',
        title: u.title || '',
        status: onlineUsers.has(u.id) ? 'online' : 'offline'
    };
}

function handleGetFollowingList(ws, data) {
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'following_list', data: { userId: null, list: [] } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'following_list', data: { userId: null, list: [] } });
        return;
    }
    const set = followings.get(targetUser.id) || new Set();
    const list = [];
    for (const uid of set) {
        const brief = buildUserBrief(uid);
        if (brief) list.push(brief);
    }
    sendMessage(ws, {
        type: 'following_list',
        data: { userId: targetUser.id, list: list }
    });
}

function handleGetFollowersList(ws, data) {
    const targetId = data && data.userId;
    if (!targetId) {
        sendMessage(ws, { type: 'followers_list', data: { userId: null, list: [] } });
        return;
    }
    const targetUser = findUserByIdentifier(targetId);
    if (!targetUser) {
        sendMessage(ws, { type: 'followers_list', data: { userId: null, list: [] } });
        return;
    }
    const followers = [];
    for (const [followerId, set] of followings) {
        if (set.has(targetUser.id)) {
            const brief = buildUserBrief(followerId);
            if (brief) followers.push(brief);
        }
    }
    sendMessage(ws, {
        type: 'followers_list',
        data: { userId: targetUser.id, list: followers }
    });
}

function handlePrivateMessage(ws, messageData) {
    console.log('handlePrivateMessage:', { isAuthenticated: ws.clientData.isAuthenticated, messageData });
    
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { toUserId, content, type = 'text' } = messageData;

    console.log('handlePrivateMessage params:', { toUserId, content, type });

    if (!toUserId || !content) {
        return;
    }

    const sanitizedContent = sanitizeInput(content);
    const truncatedContent = truncateInput(sanitizedContent, 2000);

    const message = {
        id: messageData.id || `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        fromUserId: ws.clientData.id,
        toUserId: toUserId,
        content: truncatedContent,
        type: type,
        replyTo: buildReplyTo(messageData.replyTo) || undefined,
        sender: {
            id: ws.clientData.id,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar,
            title: ws.clientData.title || '',
            status: ws.clientData.status
        },
        timestamp: Date.now()
    };

    const sessionId = getPrivateSessionId(ws.clientData.id, toUserId);
    if (!privateMessageHistory.has(sessionId)) {
        privateMessageHistory.set(sessionId, []);
    }
    const history = privateMessageHistory.get(sessionId);
    history.push(message);
    
    if (history.length > MAX_HISTORY_MESSAGES) {
        history.shift();
    }

    const targetWs = getClientById(toUserId);
    console.log('handlePrivateMessage target:', { toUserId, targetWs: !!targetWs, onlineUsersKeys: Array.from(onlineUsers.keys()) });
    
    if (targetWs && targetWs.readyState === WebSocket.OPEN) {
        sendMessage(targetWs, {
            type: 'private_message',
            data: message
        });
        console.log('handlePrivateMessage: message sent to target');
    } else {
        console.log('handlePrivateMessage: target not online or not connected');
    }

    sendMessage(ws, {
        type: 'private_message_sent',
        data: message
    });
    console.log('handlePrivateMessage: message sent back to sender');

    const contentPreview = content.length > 30 ? content.substring(0, 30) + '...' : content;
    console.log(`[${new Date().toLocaleString()}] 私聊: ${ws.clientData.nickname} -> ${toUserId}: ${contentPreview}`);
}

function handleGetPrivateHistory(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }

    const { friendId, limit = 50 } = data;
    if (!friendId) {
        sendSystemMessage(ws, '请提供好友ID');
        return;
    }

    const sessionId = getPrivateSessionId(ws.clientData.id, friendId);
    const history = privateMessageHistory.get(sessionId) || [];

    sendMessage(ws, {
        type: 'private_history',
        data: {
            friendId: friendId,
            messages: history.slice(-limit),
            timestamp: Date.now()
        }
    });

    console.log(`[${new Date().toLocaleString()}] 获取私聊历史: ${ws.clientData.username} <-> ${friendId} (${history.length}条)`);
}

function isAdmin(ws) {
    return ws.clientData && ws.clientData.isAdmin === true;
}

function isSuperAdmin(userInfo) {
    return userInfo && userInfo.isSuperAdmin === true;
}

function findUserById(userId) {
    for (const [username, userInfo] of users) {
        if (userInfo.id === userId) {
            return { username, userInfo };
        }
    }
    return null;
}

function handleAdminGetStats(ws) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_stats',
            data: {
                error: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const registeredUsers = users.size;
    const onlineCount = onlineUsers.size;
    const roomCount = rooms.size;
    const totalMessages = messageCount;

    sendMessage(ws, {
        type: 'admin_stats',
        data: {
            registeredUsers: registeredUsers,
            onlineUsers: onlineCount,
            roomCount: roomCount,
            totalMessages: totalMessages,
            bannedUsers: bannedUsers.size,
            announcements: announcements.length,
            timestamp: Date.now()
        }
    });
}

function handleAdminGetUsers(ws) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_users',
            data: {
                error: '无权限：仅管理员可操作',
                users: []
            }
        });
        return;
    }

    const userList = [];
    
    for (const [username, userInfo] of users) {
        const isOnline = onlineUsers.has(userInfo.id);
        const isBanned = bannedUsers.has(userInfo.id);
        userList.push({
            id: userInfo.id,
            username: userInfo.username,
            nickname: userInfo.nickname,
            avatar: userInfo.avatar,
            signature: userInfo.signature || '',
            status: isOnline ? 'online' : 'offline',
            joinedAt: userInfo.joinedAt,
            isAdmin: userInfo.isAdmin || false,
            isSuperAdmin: userInfo.isSuperAdmin || false,
            isBanned: isBanned,
            banInfo: bannedUsers.get(userInfo.id) || null,
            isRegistered: true
        });
    }
    
    for (const [clientId, clientWs] of onlineUsers) {
        const clientData = clientWs.clientData;
        
        let isRegistered = false;
        for (const [, userInfo] of users) {
            if (userInfo.id === clientId) {
                isRegistered = true;
                break;
            }
        }
        
        if (!isRegistered) {
            userList.push({
                id: clientData.id,
                username: clientData.username || '未知',
                nickname: clientData.nickname || '访客',
                avatar: clientData.avatar || 'avatar1',
                signature: clientData.signature || '',
                status: 'online',
                joinedAt: clientData.joinedAt || Date.now(),
                isAdmin: clientData.isAdmin || false,
                isBanned: false,
                banInfo: null,
                isRegistered: false
            });
        }
    }

    sendMessage(ws, {
        type: 'admin_users',
        data: {
            users: userList,
            total: userList.length,
            timestamp: Date.now()
        }
    });
}

function handleAdminBanUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_ban_user_result',
            data: {
                success: false,
                message: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const { userId, reason = '违规操作' } = data;
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_ban_user_result',
            data: {
                success: false,
                message: '请提供用户ID'
            }
        });
        return;
    }

    let found = findUserById(userId);
    let targetWs = getClientById(userId);
    
    if (!found && targetWs) {
        found = {
            username: targetWs.clientData.username || '访客',
            userInfo: {
                id: targetWs.clientData.id,
                username: targetWs.clientData.username || '访客',
                nickname: targetWs.clientData.nickname || '访客',
                isAdmin: targetWs.clientData.isAdmin || false
            }
        };
    }

    if (!found) {
        sendMessage(ws, {
            type: 'admin_ban_user_result',
            data: {
                success: false,
                message: '用户不存在'
            }
        });
        return;
    }

    if (isSuperAdmin(found.userInfo)) {
        sendMessage(ws, {
            type: 'admin_ban_user_result',
            data: {
                success: false,
                message: '不能封禁超级管理员账号'
            }
        });
        return;
    }

    if (found.userInfo.isAdmin) {
        sendMessage(ws, {
            type: 'admin_ban_user_result',
            data: {
                success: false,
                message: '不能封禁管理员账号'
            }
        });
        return;
    }

    bannedUsers.set(userId, {
        reason: reason,
        bannedAt: Date.now(),
        bannedBy: ws.clientData.username
    });

    if (targetWs) {
        sendSystemMessage(targetWs, `您的账号已被封禁，原因：${reason}`);
        setTimeout(() => {
            if (targetWs.readyState === WebSocket.OPEN) {
                targetWs.close();
            }
        }, 1000);
    }

    sendMessage(ws, {
        type: 'admin_ban_user_result',
        data: {
            success: true,
            userId: userId,
            message: `已封禁用户 ${found.userInfo.nickname}`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 封禁用户: ${found.username} (${userId}), 原因: ${reason}`);
}

function handleAdminUnbanUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_unban_user_result',
            data: {
                success: false,
                message: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const { userId } = data;
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_unban_user_result',
            data: {
                success: false,
                message: '请提供用户ID'
            }
        });
        return;
    }

    if (!bannedUsers.has(userId)) {
        sendMessage(ws, {
            type: 'admin_unban_user_result',
            data: {
                success: false,
                message: '该用户未被封禁'
            }
        });
        return;
    }

    bannedUsers.delete(userId);

    const found = findUserById(userId);
    const nickname = found ? found.userInfo.nickname : userId;

    sendMessage(ws, {
        type: 'admin_unban_user_result',
        data: {
            success: true,
            userId: userId,
            message: `已解封用户 ${nickname}`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 解封用户: ${nickname} (${userId})`);
}

function handleAdminDeleteUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_delete_user_result',
            data: {
                success: false,
                message: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const { userId } = data;
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_delete_user_result',
            data: {
                success: false,
                message: '请提供用户ID'
            }
        });
        return;
    }

    const found = findUserById(userId);
    if (!found) {
        sendMessage(ws, {
            type: 'admin_delete_user_result',
            data: {
                success: false,
                message: '用户不存在'
            }
        });
        return;
    }

    if (isSuperAdmin(found.userInfo)) {
        sendMessage(ws, {
            type: 'admin_delete_user_result',
            data: {
                success: false,
                message: '不能删除超级管理员账号'
            }
        });
        return;
    }

    if (found.userInfo.isAdmin) {
        sendMessage(ws, {
            type: 'admin_delete_user_result',
            data: {
                success: false,
                message: '不能删除管理员账号'
            }
        });
        return;
    }

    users.delete(found.username);
    friendships.delete(userId);
    bannedUsers.delete(userId);

    const targetWs = getClientById(userId);
    if (targetWs) {
        sendSystemMessage(targetWs, '您的账号已被管理员删除');
        setTimeout(() => {
            if (targetWs.readyState === WebSocket.OPEN) {
                targetWs.close();
            }
        }, 1000);
    }

    sendMessage(ws, {
        type: 'admin_delete_user_result',
        data: {
            success: true,
            userId: userId,
            message: `已删除用户 ${found.userInfo.nickname}`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 删除用户: ${found.username} (${userId})`);
}

function handleAdminSetAdmin(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_set_admin_result',
            data: {
                success: false,
                message: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const { userId, isAdmin: newIsAdmin } = data;
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_set_admin_result',
            data: {
                success: false,
                message: '请提供用户ID'
            }
        });
        return;
    }

    const found = findUserById(userId);
    if (!found) {
        sendMessage(ws, {
            type: 'admin_set_admin_result',
            data: {
                success: false,
                message: '用户不存在（访客用户不能设为管理员，请先让用户注册）'
            }
        });
        return;
    }

    if (!newIsAdmin && isSuperAdmin(found.userInfo)) {
        sendMessage(ws, {
            type: 'admin_set_admin_result',
            data: {
                success: false,
                message: '不能取消超级管理员的权限'
            }
        });
        return;
    }

    found.userInfo.isAdmin = newIsAdmin;
    saveUsersData();

    const targetWs = getClientById(userId);
    if (targetWs) {
        targetWs.clientData.isAdmin = newIsAdmin;
        sendMessage(targetWs, {
            type: 'profile_updated',
            data: {
                success: true,
                message: newIsAdmin ? '您已被设为管理员，可在设置中进入后台管理' : '您已被取消管理员权限',
                user: {
                    id: found.userInfo.id,
                    username: found.userInfo.username,
                    nickname: found.userInfo.nickname,
                    avatar: found.userInfo.avatar,
                    signature: found.userInfo.signature || '',
                    email: found.userInfo.email || '',
                    status: found.userInfo.status,
                    joinedAt: found.userInfo.joinedAt,
                    isAdmin: newIsAdmin,
                    isSuperAdmin: found.userInfo.isSuperAdmin || false
                }
            }
        });
    }

    sendMessage(ws, {
        type: 'admin_set_admin_result',
        data: {
            success: true,
            userId: userId,
            isAdmin: newIsAdmin,
            message: newIsAdmin ? `已将 ${found.userInfo.nickname} 设为管理员` : `已取消 ${found.userInfo.nickname} 的管理员权限`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} ${newIsAdmin ? '设置' : '取消'}管理员: ${found.username} (${userId})`);
}

function handleAdminSetSuperAdmin(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_set_super_admin_result',
            data: {
                success: false,
                message: '无权限：仅管理员可操作'
            }
        });
        return;
    }

    const { userId, isSuperAdmin: newIsSuperAdmin } = data;
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_set_super_admin_result',
            data: {
                success: false,
                message: '请提供用户ID'
            }
        });
        return;
    }

    const found = findUserById(userId);
    if (!found) {
        sendMessage(ws, {
            type: 'admin_set_super_admin_result',
            data: {
                success: false,
                message: '用户不存在'
            }
        });
        return;
    }

    found.userInfo.isSuperAdmin = newIsSuperAdmin;
    found.userInfo.isAdmin = newIsSuperAdmin ? true : found.userInfo.isAdmin;
    saveUsersData();

    const targetWs = getClientById(userId);
    if (targetWs) {
        targetWs.clientData.isSuperAdmin = newIsSuperAdmin;
        targetWs.clientData.isAdmin = newIsSuperAdmin ? true : targetWs.clientData.isAdmin;
        sendMessage(targetWs, {
            type: 'profile_updated',
            data: {
                success: true,
                message: newIsSuperAdmin ? '您已被设为超级管理员' : '您已被取消超级管理员权限',
                user: {
                    id: found.userInfo.id,
                    username: found.userInfo.username,
                    nickname: found.userInfo.nickname,
                    avatar: found.userInfo.avatar,
                    signature: found.userInfo.signature || '',
                    email: found.userInfo.email || '',
                    status: found.userInfo.status,
                    joinedAt: found.userInfo.joinedAt,
                    isAdmin: found.userInfo.isAdmin || false,
                    isSuperAdmin: newIsSuperAdmin
                }
            }
        });
    }

    sendMessage(ws, {
        type: 'admin_set_super_admin_result',
        data: {
            success: true,
            userId: userId,
            isSuperAdmin: newIsSuperAdmin,
            message: newIsSuperAdmin ? `已将 ${found.userInfo.nickname} 设为超级管理员` : `已取消 ${found.userInfo.nickname} 的超级管理员权限`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} ${newIsSuperAdmin ? '设置' : '取消'}超级管理员: ${found.username} (${userId})`);
}

function handleAdminGetRooms(ws) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const roomList = [];
    for (const [roomId, roomInfo] of rooms) {
        roomList.push({
            id: roomId,
            name: roomInfo.name,
            description: roomInfo.description || '',
            hasPassword: !!roomInfo.password,
            createdBy: roomInfo.createdBy || 'system',
            createdAt: roomInfo.createdAt || Date.now(),
            userCount: roomInfo.users ? roomInfo.users.size : 0
        });
    }

    sendMessage(ws, {
        type: 'admin_rooms',
        data: {
            rooms: roomList,
            total: roomList.length,
            timestamp: Date.now()
        }
    });
}

function handleAdminDeleteRoom(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const { roomId } = data;
    if (!roomId) {
        sendSystemMessage(ws, '请提供房间ID');
        return;
    }

    if (roomId === 'general') {
        sendSystemMessage(ws, '不能删除默认房间');
        return;
    }

    if (roomId === 'forum') {
        sendSystemMessage(ws, '不能删除论坛房间');
        return;
    }

    if (!rooms.has(roomId)) {
        sendSystemMessage(ws, '房间不存在');
        return;
    }

    const roomInfo = rooms.get(roomId);
    const roomUsers = roomInfo.users ? Array.from(roomInfo.users) : [];

    roomUsers.forEach((clientId) => {
        const client = getClientById(clientId);
        if (client) {
            client.clientData.currentRoom = 'general';
            joinRoom(client, 'general');
            sendSystemMessage(client, `您所在的房间 "${roomInfo.name}" 已被管理员删除，已自动转移到默认房间`);
            sendOnlineUsers(client, 'general');
            broadcastUserJoin(client);
        }
    });

    rooms.delete(roomId);
    deleteRoomHistory(roomId);

    saveRoomsData();

    updateRoomUserCounts();

    sendMessage(ws, {
        type: 'admin_delete_room_result',
        data: {
            success: true,
            roomId: roomId,
            message: `已删除房间 ${roomInfo.name}`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 删除房间: ${roomInfo.name} (${roomId})`);
}

function handleAdminCreateRoom(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const { name, description = '', password = null } = data;
    if (!name) {
        sendSystemMessage(ws, '请提供房间名称');
        return;
    }

    const roomId = `room_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

    const newRoom = {
        id: roomId,
        name: name,
        description: description,
        password: password,
        createdBy: 'admin',
        createdAt: Date.now(),
        users: new Set()
    };

    rooms.set(roomId, newRoom);
    saveRoomHistory(roomId, []);

    sendMessage(ws, {
        type: 'admin_create_room_result',
        data: {
            success: true,
            roomId: roomId,
            name: name,
            message: `已创建房间 ${name}`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 创建房间: ${name} (${roomId})`);
}

function handleAdminSendAnnouncement(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const { content, target = 'all', roomId = null } = data;
    if (!content || content.trim() === '') {
        sendSystemMessage(ws, '公告内容不能为空');
        return;
    }

    const announcement = {
        id: `ann_${Date.now()}`,
        content: content,
        sender: ws.clientData.nickname,
        senderId: ws.clientData.id,
        target: target,
        roomId: roomId,
        timestamp: Date.now()
    };

    announcements.push(announcement);

    const message = {
        type: 'announcement',
        data: announcement
    };

    if (target === 'all') {
        broadcast(message);
    } else if (target === 'room' && roomId) {
        broadcastToRoom(roomId, message);
    }

    sendMessage(ws, {
        type: 'admin_announcement_result',
        data: {
            success: true,
            message: '公告已发送',
            announcement: announcement
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 发送公告 (${target}): ${content.substring(0, 50)}`);
}

function handleAdminGetMessages(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const { roomId = 'general', limit = 100 } = data;

    const history = getRoomHistory(roomId);
    const recentMessages = history.slice(-limit);

    sendMessage(ws, {
        type: 'admin_messages',
        data: {
            roomId: roomId,
            messages: recentMessages,
            total: history.length,
            timestamp: Date.now()
        }
    });
}

function handleAdminDeleteMessage(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const { roomId, messageId } = data;
    if (!roomId || !messageId) {
        sendSystemMessage(ws, '请提供房间ID和消息ID');
        return;
    }

    if (!removeRoomHistoryMessage(roomId, messageId)) {
        sendSystemMessage(ws, '消息不存在');
        return;
    }

    broadcastToRoom(roomId, {
        type: 'message_deleted',
        data: {
            roomId: roomId,
            messageId: messageId
        }
    });

    sendMessage(ws, {
        type: 'admin_delete_message_result',
        data: {
            success: true,
            message: '消息已删除',
            messageId: messageId
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 删除消息: ${messageId} (房间: ${roomId})`);
}

process.on('SIGINT', () => {
    console.log('\n\n====================================');
    console.log('  罗小黑聊天室 WebSocket 服务器');
    console.log('====================================');
    console.log('  正在关闭服务器...');
    console.log('  在线用户数: ' + onlineUsers.size);
    console.log('  总消息数: ' + messageCount);
    console.log('====================================\n');
    
    wss.clients.forEach((client) => {
        client.close();
    });
    
    wss.close(() => {
        console.log('  服务器已关闭');
        process.exit(0);
    });
});

function sendRoomPlugins(ws, roomId) {
    const room = rooms.get(roomId);
    if (!room) return;

    sendMessage(ws, {
        type: 'room_plugins',
        data: {
            roomId: roomId,
            plugins: room.defaultPlugins || [],
            isDefaultRoom: roomId === 'general',
            timestamp: Date.now()
        }
    });
}

function handleGetRoomPlugins(ws, data) {
    const roomId = data.roomId || ws.clientData.currentRoom;
    if (!roomId || !rooms.has(roomId)) {
        sendMessage(ws, {
            type: 'room_plugins',
            data: {
                success: false,
                message: '房间不存在'
            }
        });
        return;
    }

    sendRoomPlugins(ws, roomId);
}

function handleSetRoomPlugins(ws, data) {
    const roomId = data.roomId || ws.clientData.currentRoom;
    const plugins = data.plugins || [];

    if (!roomId || !rooms.has(roomId)) {
        sendMessage(ws, {
            type: 'set_room_plugins_result',
            data: {
                success: false,
                message: '房间不存在'
            }
        });
        return;
    }

    const room = rooms.get(roomId);

    const isRoomOwner = room.createdBy === ws.clientData.id;
    const isAdminUser = ws.clientData.isAdmin === true;

    if (!isRoomOwner && !isAdminUser) {
        sendMessage(ws, {
            type: 'set_room_plugins_result',
            data: {
                success: false,
                message: '无权限：只有房间创建者或管理员可以设置房间插件'
            }
        });
        return;
    }

    if (!Array.isArray(plugins)) {
        sendMessage(ws, {
            type: 'set_room_plugins_result',
            data: {
                success: false,
                message: '插件数据格式错误'
            }
        });
        return;
    }

    const maxPlugins = 20;
    const validPlugins = plugins.slice(0, maxPlugins).map(p => ({
        id: p.id,
        name: p.name || p.id,
        version: p.version || '1.0.0',
        description: p.description || '',
        css: p.css || '',
        js: p.js || '',
        ui: p.ui || null,
        permissions: p.permissions || [],
        author: p.author || ''
    }));

    room.defaultPlugins = validPlugins;

    sendMessage(ws, {
        type: 'set_room_plugins_result',
        data: {
            success: true,
            message: '房间插件设置成功',
            plugins: validPlugins
        }
    });

    const updateMessage = {
        type: 'room_plugins_updated',
        data: {
            roomId: roomId,
            plugins: validPlugins,
            isDefaultRoom: roomId === 'general',
            updatedBy: {
                id: ws.clientData.id,
                nickname: ws.clientData.nickname
            },
            timestamp: Date.now()
        }
    };

    broadcastToRoom(roomId, updateMessage, ws);

    console.log(`[${new Date().toLocaleString()}] 房间插件更新: ${room.name} (${roomId}) by ${ws.clientData.nickname}, 共 ${validPlugins.length} 个插件`);
}

function serializeThread(thread, includePosts = true) {
    if (!thread) return null;
    const obj = {
        id: thread.id,
        boardId: thread.boardId,
        title: thread.title,
        content: thread.content,
        contentType: thread.contentType || 'text',
        author: enrichAuthor(thread.author),
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt || null,
        pinned: !!thread.pinned,
        essence: !!thread.essence,
        locked: !!thread.locked,
        views: thread.views || 0,
        tags: thread.tags || [],
        likeCount: (thread.likedBy ? thread.likedBy.size : 0),
        postCount: (thread.posts ? thread.posts.length : 0)
    };
    if (includePosts && thread.posts) {
        obj.posts = thread.posts.map(p => ({
            id: p.id,
            content: p.content,
            contentType: p.contentType || 'text',
            author: enrichAuthor(p.author),
            createdAt: p.createdAt,
            updatedAt: p.updatedAt || null,
            floor: p.floor || 1,
            likeCount: (p.likedBy ? p.likedBy.size : 0)
        }));
    }
    return obj;
}

function summarizeThread(thread) {
    return {
        id: thread.id,
        boardId: thread.boardId,
        title: thread.title,
        content: thread.content || '',
        author: enrichAuthor(thread.author),
        createdAt: thread.createdAt,
        updatedAt: thread.updatedAt || null,
        pinned: !!thread.pinned,
        essence: !!thread.essence,
        locked: !!thread.locked,
        views: thread.views || 0,
        tags: thread.tags || [],
        likeCount: (thread.likedBy ? thread.likedBy.size : 0),
        postCount: (thread.posts ? thread.posts.length : 0),
        lastReplyAt: (thread.posts && thread.posts.length > 0)
            ? thread.posts[thread.posts.length - 1].createdAt
            : thread.createdAt,
        lastReplyBy: (thread.posts && thread.posts.length > 0)
            ? enrichAuthor(thread.posts[thread.posts.length - 1].author)
            : enrichAuthor(thread.author)
    };
}

function requireForumAuth(ws) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '请先登录后再操作', timestamp: Date.now() }
        });
        return false;
    }
    return true;
}

function handleGetForumData(ws) {
    const boardStats = forumBoards.map(board => {
        const boardThreads = forumThreads.filter(t => t.boardId === board.id);
        const totalPosts = boardThreads.reduce((sum, t) => sum + (t.posts ? t.posts.length : 0), 0);
        const lastThread = boardThreads
            .slice()
            .sort((a, b) => {
                const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
                const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
                return bTime - aTime;
            })[0];
        return {
            id: board.id,
            name: board.name,
            description: board.description,
            sortOrder: board.sortOrder,
            threadCount: boardThreads.length,
            postCount: totalPosts,
            lastThread: lastThread ? summarizeThread(lastThread) : null
        };
    });

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const hot = forumThreads
        .filter(t => t.createdAt >= sevenDaysAgo)
        .map(t => ({
            thread: summarizeThread(t),
            score: (t.posts ? t.posts.length * 2 : 0) + (t.views || 0) + (t.essence ? 50 : 0)
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map(item => item.thread);

    // 最近帖子：按最后回复时间排序，不限创建时间，确保旧帖也能在首页显示
    const recent = forumThreads
        .slice()
        .sort((a, b) => {
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        })
        .slice(0, 20)
        .map(t => summarizeThread(t));

    const pinned = forumThreads
        .filter(t => t.pinned)
        .map(t => summarizeThread(t));

    sendMessage(ws, {
        type: 'forum_data',
        data: {
            boards: boardStats,
            hotThreads: hot,
            recentThreads: recent,
            pinnedThreads: pinned,
            totalThreads: forumThreads.length,
            timestamp: Date.now()
        }
    });
}

function handleGetForumBoardThreads(ws, data) {
    const boardId = data && data.boardId;
    const page = Math.max(1, parseInt(data && data.page) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(data && data.pageSize) || 20));

    if (!boardId) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '缺少板块ID', timestamp: Date.now() }
        });
        return;
    }

    const board = forumBoards.find(b => b.id === boardId);
    if (!board) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '板块不存在', timestamp: Date.now() }
        });
        return;
    }

    const all = forumThreads
        .filter(t => t.boardId === boardId)
        .sort((a, b) => {
            
            if (a.pinned && !b.pinned) return -1;
            if (!a.pinned && b.pinned) return 1;
            
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        });

    const total = all.length;
    const start = (page - 1) * pageSize;
    const list = all.slice(start, start + pageSize).map(t => summarizeThread(t));

    sendMessage(ws, {
        type: 'forum_board_threads',
        data: {
            boardId: boardId,
            board: board,
            page: page,
            pageSize: pageSize,
            total: total,
            threads: list,
            timestamp: Date.now()
        }
    });
}

function handleGetForumThread(ws, data) {
    const threadId = data && data.threadId;
    const page = Math.max(1, parseInt(data && data.page) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(data && data.pageSize) || 30));

    if (!threadId) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '缺少帖子ID', timestamp: Date.now() }
        });
        return;
    }

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '帖子不存在或已被删除', timestamp: Date.now() }
        });
        return;
    }

    const board = forumBoards.find(b => b.id === thread.boardId);

    const currentUserId = ws.clientData && ws.clientData.id;
    const likedByMe = currentUserId && thread.likedBy ? thread.likedBy.has(currentUserId) : false;

    const allPosts = thread.posts || [];
    const totalPosts = allPosts.length;
    const start = (page - 1) * pageSize;
    const pagePosts = allPosts.slice(start, start + pageSize).map(p => ({
        id: p.id,
        content: p.content,
        contentType: p.contentType || 'text',
        author: p.author,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt || null,
        floor: p.floor || 1,
        likeCount: (p.likedBy ? p.likedBy.size : 0),
        likedByMe: currentUserId && p.likedBy ? p.likedBy.has(currentUserId) : false
    }));

    const threadSummary = serializeThread(thread, false);
    threadSummary.likedByMe = likedByMe;
    threadSummary.board = board || null;

    sendMessage(ws, {
        type: 'forum_thread',
        data: {
            thread: threadSummary,
            posts: pagePosts,
            page: page,
            pageSize: pageSize,
            totalPosts: totalPosts,
            timestamp: Date.now()
        }
    });
}

function handleCreateForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { boardId, title, content, contentType = 'text', tags = [] } = data || {};

    if (!boardId || !forumBoards.find(b => b.id === boardId)) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '板块不存在', timestamp: Date.now() }
        });
        return;
    }

    if (boardId === 'announce' && !ws.clientData.isAdmin) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限：仅管理员可在公告板块发帖', timestamp: Date.now() }
        });
        return;
    }

    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 100) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '标题长度需在 1-100 字符之间', timestamp: Date.now() }
        });
        return;
    }

    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '内容长度需在 1-100000 字符之间', timestamp: Date.now() }
        });
        return;
    }

    const sanitizedTitle = sanitizeInput(title.trim());
    const sanitizedContent = sanitizeInput(content);
    const truncatedContent = truncateInput(sanitizedContent, 100000);

    if (forumThreads.length >= FORUM_MAX_THREADS) {
        
        const idx = forumThreads.findIndex(t => !t.pinned && !t.essence);
        if (idx >= 0) forumThreads.splice(idx, 1);
    }

    const threadId = ++forumThreadIdCounter;
    const now = Date.now();
    const thread = {
        id: threadId,
        boardId: boardId,
        title: sanitizedTitle,
        content: truncatedContent,
        contentType: contentType,
        author: {
            id: ws.clientData.id,
            username: ws.clientData.username,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar,
            title: ws.clientData.title || ''
        },
        createdAt: now,
        updatedAt: null,
        pinned: false,
        essence: false,
        locked: false,
        views: 0,
        tags: Array.isArray(tags) ? tags.slice(0, 5).map(String) : [],
        likedBy: new Set(),
        posts: []
    };

    forumThreads.push(thread);
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_created',
        data: {
            success: true,
            thread: serializeThread(thread, true),
            timestamp: now
        }
    });

    broadcastToRoom('forum', {
        type: 'forum_thread_created',
        data: {
            success: true,
            thread: summarizeThread(thread),
            timestamp: now
        }
    }, ws);

    console.log(`[${new Date().toLocaleString()}] 论坛新帖: ${ws.clientData.nickname} - ${title.substring(0, 30)}`);
    recordActivity(ws.clientData.id, 'post', thread.id);
}

function handleCreateForumPost(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { threadId, content, contentType = 'text' } = data || {};

    if (!threadId) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '缺少帖子ID', timestamp: Date.now() }
        });
        return;
    }

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '帖子不存在或已被删除', timestamp: Date.now() }
        });
        return;
    }

    if (thread.locked) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '该帖子已被锁定，无法回复', timestamp: Date.now() }
        });
        return;
    }

    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '回复内容长度需在 1-100000 字符之间', timestamp: Date.now() }
        });
        return;
    }

    const sanitizedContent = sanitizeInput(content);
    const truncatedContent = truncateInput(sanitizedContent, 100000);

    if (thread.posts.length >= FORUM_MAX_POSTS_PER_THREAD) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '该帖子回复数已达上限', timestamp: Date.now() }
        });
        return;
    }

    const postId = ++forumPostIdCounter;
    const now = Date.now();
    const post = {
        id: postId,
        content: truncatedContent,
        contentType: contentType,
        author: {
            id: ws.clientData.id,
            username: ws.clientData.username,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar,
            title: ws.clientData.title || ''
        },
        createdAt: now,
        updatedAt: null,
        likedBy: new Set(),
        floor: thread.posts.length + 1
    };

    thread.posts.push(post);
    thread.updatedAt = now;
    saveForumData();

    sendMessage(ws, {
        type: 'forum_post_created',
        data: {
            success: true,
            threadId: threadId,
            post: {
                id: post.id,
                content: post.content,
                contentType: post.contentType,
                author: post.author,
                createdAt: post.createdAt,
                updatedAt: null,
                floor: post.floor,
                likeCount: 0,
                likedByMe: false
            },
            timestamp: now
        }
    });

    broadcastToRoom('forum', {
        type: 'forum_post_created',
        data: {
            success: true,
            threadId: threadId,
            post: {
                id: post.id,
                content: post.content,
                contentType: post.contentType,
                author: post.author,
                createdAt: post.createdAt,
                updatedAt: null,
                floor: post.floor,
                likeCount: 0
            },
            timestamp: now
        }
    }, ws);

    console.log(`[${new Date().toLocaleString()}] 论坛回复: ${ws.clientData.nickname} -> 帖子#${threadId}`);
    recordActivity(ws.clientData.id, 'reply', threadId);
}

function handleLikeForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { threadId } = data || {};
    if (!threadId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '帖子不存在', timestamp: Date.now() }
        });
        return;
    }

    if (!thread.likedBy) thread.likedBy = new Set();
    const userId = ws.clientData.id;
    let liked;
    if (thread.likedBy.has(userId)) {
        thread.likedBy.delete(userId);
        liked = false;
    } else {
        thread.likedBy.add(userId);
        liked = true;
    }
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_liked',
        data: {
            threadId: threadId,
            liked: liked,
            likeCount: thread.likedBy.size,
            timestamp: Date.now()
        }
    });
}

function handleLikeForumPost(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { threadId, postId } = data || {};
    if (!threadId || !postId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;

    const post = (thread.posts || []).find(p => p.id === postId);
    if (!post) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '回复不存在', timestamp: Date.now() }
        });
        return;
    }

    if (!post.likedBy) post.likedBy = new Set();
    const userId = ws.clientData.id;
    let liked;
    if (post.likedBy.has(userId)) {
        post.likedBy.delete(userId);
        liked = false;
    } else {
        post.likedBy.add(userId);
        liked = true;
    }
    saveForumData();

    sendMessage(ws, {
        type: 'forum_post_liked',
        data: {
            threadId: threadId,
            postId: postId,
            liked: liked,
            likeCount: post.likedBy.size,
            timestamp: Date.now()
        }
    });
}

function handleDeleteForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { threadId } = data || {};
    if (!threadId) return;

    const idx = forumThreads.findIndex(t => t.id === threadId);
    if (idx === -1) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '帖子不存在', timestamp: Date.now() }
        });
        return;
    }

    const thread = forumThreads[idx];
    const isOwner = thread.author && thread.author.id === ws.clientData.id;
    const isAdminUser = ws.clientData.isAdmin === true;
    if (!isOwner && !isAdminUser) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限删除该帖子', timestamp: Date.now() }
        });
        return;
    }

    forumThreads.splice(idx, 1);
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_deleted',
        data: {
            success: true,
            threadId: threadId,
            timestamp: Date.now()
        }
    });

    broadcastToRoom('forum', {
        type: 'forum_thread_deleted',
        data: { success: true, threadId: threadId, timestamp: Date.now() }
    }, ws);

    console.log(`[${new Date().toLocaleString()}] 论坛删帖: 帖子#${threadId} by ${ws.clientData.nickname}`);
}

function handleDeleteForumPost(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { threadId, postId } = data || {};
    if (!threadId || !postId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;

    const idx = (thread.posts || []).findIndex(p => p.id === postId);
    if (idx === -1) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '回复不存在', timestamp: Date.now() }
        });
        return;
    }

    const post = thread.posts[idx];
    const isOwner = post.author && post.author.id === ws.clientData.id;
    const isAdminUser = ws.clientData.isAdmin === true;
    if (!isOwner && !isAdminUser) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限删除该回复', timestamp: Date.now() }
        });
        return;
    }

    thread.posts.splice(idx, 1);
    
    thread.posts.forEach((p, i) => { p.floor = i + 1; });
    saveForumData();

    sendMessage(ws, {
        type: 'forum_post_deleted',
        data: {
            success: true,
            threadId: threadId,
            postId: postId,
            timestamp: Date.now()
        }
    });

    broadcastToRoom('forum', {
        type: 'forum_post_deleted',
        data: { success: true, threadId: threadId, postId: postId, timestamp: Date.now() }
    }, ws);
}

function handlePinForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;
    if (!ws.clientData.isAdmin) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限：仅管理员可置顶', timestamp: Date.now() }
        });
        return;
    }

    const { threadId, pinned } = data || {};
    if (!threadId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;

    thread.pinned = !!pinned;
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_pinned',
        data: { success: true, threadId: threadId, pinned: thread.pinned, timestamp: Date.now() }
    });

    broadcastToRoom('forum', {
        type: 'forum_thread_pinned',
        data: { success: true, threadId: threadId, pinned: thread.pinned, timestamp: Date.now() }
    }, ws);
}

function handleEssenceForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;
    if (!ws.clientData.isAdmin) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限：仅管理员可加精', timestamp: Date.now() }
        });
        return;
    }

    const { threadId, essence } = data || {};
    if (!threadId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;

    thread.essence = !!essence;
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_essenced',
        data: { success: true, threadId: threadId, essence: thread.essence, timestamp: Date.now() }
    });

    broadcastToRoom('forum', {
        type: 'forum_thread_essenced',
        data: { success: true, threadId: threadId, essence: thread.essence, timestamp: Date.now() }
    }, ws);
}

function handleLockForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;
    if (!ws.clientData.isAdmin) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '无权限：仅管理员可锁定帖子', timestamp: Date.now() }
        });
        return;
    }

    const { threadId, locked } = data || {};
    if (!threadId) return;

    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;

    thread.locked = !!locked;
    saveForumData();

    sendMessage(ws, {
        type: 'forum_thread_locked',
        data: { success: true, threadId: threadId, locked: thread.locked, timestamp: Date.now() }
    });

    broadcastToRoom('forum', {
        type: 'forum_thread_locked',
        data: { success: true, threadId: threadId, locked: thread.locked, timestamp: Date.now() }
    }, ws);
}

function handleSearchForum(ws, data) {
    const keyword = (data && data.keyword || '').trim().toLowerCase();
    const boardId = data && data.boardId;
    const page = Math.max(1, parseInt(data && data.page) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(data && data.pageSize) || 20));
    const listAll = !!(data && data.listAll);

    if (!keyword && !boardId && !listAll) {
        sendMessage(ws, {
            type: 'forum_search_result',
            data: {
                keyword: keyword,
                results: [],
                page: page,
                pageSize: pageSize,
                total: 0,
                _adminReqId: data && data._adminReqId,
                timestamp: Date.now()
            }
        });
        return;
    }

    const matched = forumThreads
        .filter(t => {
            if (boardId && t.boardId !== boardId) return false;
            if (keyword) {
                const inTitle = (t.title || '').toLowerCase().includes(keyword);
                const inContent = (t.content || '').toLowerCase().includes(keyword);
                const inAuthor = (t.author && (t.author.nickname || '').toLowerCase().includes(keyword));
                if (!inTitle && !inContent && !inAuthor) return false;
            }
            return true;
        })
        .sort((a, b) => {
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        });

    const total = matched.length;
    const start = (page - 1) * pageSize;
    const results = matched.slice(start, start + pageSize).map(t => {
        const s = summarizeThread(t);
        
        const plainContent = (t.content || '').replace(/<[^>]+>/g, '').substring(0, 120);
        s.excerpt = plainContent + ((t.content || '').length > 120 ? '...' : '');
        return s;
    });

    sendMessage(ws, {
        type: 'forum_search_result',
        data: {
            keyword: keyword,
            results: results,
            page: page,
            pageSize: pageSize,
            total: total,
            _adminReqId: data && data._adminReqId,
            timestamp: Date.now()
        }
    });
}

// 获取指定用户的帖子列表
function handleGetForumUserThreads(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录');
        return;
    }
    const identifier = data && data.identifier;
    if (!identifier) {
        sendMessage(ws, { type: 'forum_user_threads', data: { threads: [], timestamp: Date.now() } });
        return;
    }

    const targetUser = findUserByIdentifier(identifier);
    const targetUserId = targetUser ? targetUser.id : identifier;

    const matched = forumThreads
        .filter(t => {
            if (!t.author) return false;
            return t.author.id === targetUserId ||
                   t.author.id === identifier ||
                   t.author.username === identifier;
        })
        .sort((a, b) => {
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        })
        .map(t => {
            const s = summarizeThread(t);
            const plainContent = (t.content || '').replace(/<[^>]+>/g, '').substring(0, 120);
            s.excerpt = plainContent + ((t.content || '').length > 120 ? '...' : '');
            return s;
        });

    sendMessage(ws, {
        type: 'forum_user_threads',
        data: {
            threads: matched,
            userId: targetUserId,
            total: matched.length,
            timestamp: Date.now()
        }
    });
}

function handleUpdateForumThreadViews(ws, data) {
    const { threadId } = data || {};
    if (!threadId) return;
    const thread = forumThreads.find(t => t.id === threadId);
    if (!thread) return;
    thread.views = (thread.views || 0) + 1;
    
    if (thread.views % 10 === 0) {
        saveForumData();
    }
    sendMessage(ws, {
        type: 'forum_thread_views',
        data: { threadId: threadId, views: thread.views, timestamp: Date.now() }
    });
}

// 笔记/动态系统

function handleCreateNote(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return sendMessage(ws, { type: 'note_error', data: { message: '请先登录' } });
    }
    const content = (data.content || '').trim();
    if (!content && !data.renoteId && !data.quoteId) {
        return sendMessage(ws, { type: 'note_error', data: { message: '内容不能为空' } });
    }
    if (content.length > 10000) {
        return sendMessage(ws, { type: 'note_error', data: { message: '内容过长（最多10000字符）' } });
    }

    const user = ws.clientData;
    const note = {
        id: forumNoteIdCounter++,
        authorId: user.id,
        author: { id: user.id, username: user.username, nickname: user.nickname, avatar: user.avatar },
        content: content,
        createdAt: Date.now(),
        renoteId: data.renoteId || null,
        quoteId: data.quoteId || null,
        replyId: data.replyId || null,
        reactions: {},
        tags: extractHashtags(content),
        visibility: 'public'
    };
    forumNotes.unshift(note);
    if (forumNotes.length > 2000) forumNotes.splice(2000);
    saveForumData();

    sendMessage(ws, { type: 'note_created', data: { note, message: '发布成功' } });

    broadcastToForumRoom({
        type: 'new_note',
        data: { note }
    }, ws);
}

function handleGetTimeline(ws, data) {
    const page = (data && data.page) || 1;
    const limit = 20;
    const offset = (page - 1) * limit;
    const userId = ws.clientData && ws.clientData.id;

    let notes = forumNotes;

    if (data && data.userId) {
        notes = notes.filter(n => n.authorId === data.userId);
    }
    // 关注时间线：只看我关注的人
    else if (data && data.timeline === 'following' && userId) {
        const followingSet = followings.get(userId) || new Set();
        notes = notes.filter(n => followingSet.has(n.authorId) || n.authorId === userId);
    }

    const total = notes.length;
    const pageNotes = notes.slice(offset, offset + limit);

    sendMessage(ws, {
        type: 'timeline',
        data: {
            notes: pageNotes,
            page,
            totalPages: Math.ceil(total / limit) || 1,
            total,
            hasMore: offset + limit < total
        }
    });
}

function handleReactNote(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return sendMessage(ws, { type: 'note_error', data: { message: '请先登录' } });
    }
    const note = forumNotes.find(n => n.id === data.noteId);
    if (!note) {
        return sendMessage(ws, { type: 'note_error', data: { message: '动态不存在' } });
    }
    const emoji = data.emoji || '👍';
    const userId = ws.clientData.id;
    if (!note.reactions) note.reactions = {};
    if (!note.reactions[emoji]) note.reactions[emoji] = 0;

    // 切换反应
    if (note.reactions[emoji] > 0 && data.reacted === false) {
        note.reactions[emoji] = Math.max(0, note.reactions[emoji] - 1);
        if (note.reactions[emoji] === 0) delete note.reactions[emoji];
    } else if (data.reacted === true || data.reacted === undefined) {
        note.reactions[emoji] = (note.reactions[emoji] || 0) + 1;
    }

    saveForumData();

    sendMessage(ws, {
        type: 'note_reacted',
        data: { noteId: note.id, reactions: note.reactions }
    });

    broadcastToForumRoom({
        type: 'note_reaction_update',
        data: { noteId: note.id, reactions: note.reactions }
    }, ws);
}

function handleRenote(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return sendMessage(ws, { type: 'note_error', data: { message: '请先登录' } });
    }
    const originalNote = forumNotes.find(n => n.id === data.noteId);
    if (!originalNote) {
        return sendMessage(ws, { type: 'note_error', data: { message: '原动态不存在' } });
    }

    const user = ws.clientData;
    const content = (data.content || '').trim();
    const note = {
        id: forumNoteIdCounter++,
        authorId: user.id,
        author: { id: user.id, username: user.username, nickname: user.nickname, avatar: user.avatar },
        content: content,
        createdAt: Date.now(),
        renoteId: content ? null : data.noteId,  // 纯转帖
        quoteId: content ? data.noteId : null,   // 引用转帖（带评论）
        replyId: null,
        reactions: {},
        tags: [],
        visibility: 'public'
    };
    forumNotes.unshift(note);
    if (forumNotes.length > 2000) forumNotes.splice(2000);
    saveForumData();

    sendMessage(ws, { type: 'note_created', data: { note, message: content ? '引用成功' : '转帖成功' } });

    broadcastToForumRoom({
        type: 'new_note',
        data: { note }
    }, ws);
}

function handleGetNote(ws, data) {
    const note = forumNotes.find(n => n.id === data.noteId);
    if (!note) {
        return sendMessage(ws, { type: 'note_error', data: { message: '动态不存在' } });
    }
    let renoteNote = null;
    if (note.renoteId) renoteNote = forumNotes.find(n => n.id === note.renoteId);
    if (note.quoteId) renoteNote = forumNotes.find(n => n.id === note.quoteId);

    const replies = forumNotes.filter(n => n.replyId === note.id);

    sendMessage(ws, {
        type: 'note_detail',
        data: { note, renoteNote, replies }
    });
}

function handleReactThread(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return sendMessage(ws, { type: 'note_error', data: { message: '请先登录' } });
    }
    const thread = forumThreads.find(t => t.id === data.threadId);
    if (!thread) {
        return sendMessage(ws, { type: 'note_error', data: { message: '帖子不存在' } });
    }
    const emoji = data.emoji || '👍';
    if (!thread.reactions) thread.reactions = {};
    if (!thread.reactions[emoji]) thread.reactions[emoji] = 0;

    if (data.reacted === false) {
        thread.reactions[emoji] = Math.max(0, thread.reactions[emoji] - 1);
        if (thread.reactions[emoji] === 0) delete thread.reactions[emoji];
    } else {
        thread.reactions[emoji] = (thread.reactions[emoji] || 0) + 1;
    }
    saveForumData();

    sendMessage(ws, {
        type: 'thread_reacted',
        data: { threadId: thread.id, reactions: thread.reactions }
    });
}

function handleReactPost(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return sendMessage(ws, { type: 'note_error', data: { message: '请先登录' } });
    }
    const thread = forumThreads.find(t => t.id === data.threadId);
    if (!thread) return sendMessage(ws, { type: 'note_error', data: { message: '帖子不存在' } });
    const post = thread.posts.find(p => p.id === data.postId);
    if (!post) return sendMessage(ws, { type: 'note_error', data: { message: '回复不存在' } });

    const emoji = data.emoji || '👍';
    if (!post.reactions) post.reactions = {};
    if (!post.reactions[emoji]) post.reactions[emoji] = 0;

    if (data.reacted === false) {
        post.reactions[emoji] = Math.max(0, post.reactions[emoji] - 1);
        if (post.reactions[emoji] === 0) delete post.reactions[emoji];
    } else {
        post.reactions[emoji] = (post.reactions[emoji] || 0) + 1;
    }
    saveForumData();

    sendMessage(ws, {
        type: 'post_reacted',
        data: { threadId: thread.id, postId: post.id, reactions: post.reactions }
    });
}

function extractHashtags(content) {
    const tags = [];
    const regex = /#([^\s#<>]{1,30})/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
        if (!tags.includes(match[1])) tags.push(match[1]);
    }
    return tags;
}

function broadcastToForumRoom(message, excludeWs) {
    const forumRoom = rooms.get('forum');
    if (!forumRoom || !forumRoom.users) return;
    forumRoom.users.forEach((clientId) => {
        const client = getClientById(clientId);
        if (client && client !== excludeWs && client.readyState === WebSocket.OPEN) {
            sendMessage(client, message);
        }
    });
}

process.on('error', (error) => {
    console.error('服务器错误:', error);
});

process.on('uncaughtException', (error) => {
    console.error('未捕获的异常:', error);
});

process.on('unhandledRejection', (reason, promise) => {
    console.error('未处理的 Promise 拒绝:', reason);
});

// 心跳探测 + 全局内存清扫

// 心跳：每 30 秒探测所有连接，连续一个周期未响应（isAlive=false）则终止，
// 回收断网/断电等非正常断开产生的僵尸连接（否则 wss.clients / onlineUsers / 房间 users 只增不减）
const heartbeatTimer = setInterval(() => {
    wss.clients.forEach((client) => {
        if (client.isAlive === false) {
            try { client.terminate(); } catch (e) {}
            return;
        }
        client.isAlive = false;
        try { client.ping(); } catch (e) {}
    });
}, 30000);
if (heartbeatTimer.unref) heartbeatTimer.unref();

// 定时清扫：防止 rateLimit / 验证码 / 活动记录 / 私聊历史 / B站Cookie / 公告等全局 Map/数组无限增长
function sweepMemoryMaps() {
    const now = Date.now();
    const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

    // 速率限制记录：清理超过 2 分钟未活动的 IP
    for (const [ip, rec] of rateLimit) {
        if (!rec || now - rec.lastTime > 120000) rateLimit.delete(ip);
    }

    // 邮箱验证码：清理已过期的
    for (const [k, v] of verificationCodes) {
        if (!v || now > v.expiresAt) verificationCodes.delete(k);
    }

    // 用户活动记录：清理空数组
    for (const [uid, list] of userActivities) {
        if (!list || list.length === 0) userActivities.delete(uid);
    }

    // 私聊历史：清理空会话及超过 30 天无消息的会话，控制会话数上限
    for (const [sid, list] of privateMessageHistory) {
        if (!list || list.length === 0) {
            privateMessageHistory.delete(sid);
            continue;
        }
        const last = list[list.length - 1];
        if (last && now - last.timestamp > THIRTY_DAYS) privateMessageHistory.delete(sid);
    }

    // B站代理 Cookie：清理非默认 session 的缓存
    for (const [k] of biliCookieStore) {
        if (k !== 'default') biliCookieStore.delete(k);
    }

    // 公告：只保留最近 100 条
    if (announcements.length > 100) {
        announcements.splice(0, announcements.length - 100);
    }
}
const memorySweepTimer = setInterval(sweepMemoryMaps, 60 * 60 * 1000);
if (memorySweepTimer.unref) memorySweepTimer.unref();

