#!/usr/bin/env node

const WebSocket = require('ws');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const zlib = require('zlib');
const crypto = require('crypto');
const JSZip = require('jszip');
let mammoth = null;
try {
    mammoth = require('mammoth');
} catch (e) {
    console.warn('[Fan] mammoth 未安装，Word 导入功能不可用:', e.message);
}

// 客户端 SDK HTTP API 模块（为 Windows / Android 客户端提供 RESTful API）
const clientApi = require('./client-api');

// Minecraft ↔ 聊天室 / 论坛 桥接（服务端模组与客户端模组共用）
const mcBridge = require('./mc-bridge');

// 数据库存储层（MySQL 为主 + JSON 双写，连接失败自动降级为纯文件）
const db = require('../../server/db.js');
db.init();

// 罗小黑 AI（OpenAI 兼容接口，管理员后台配置）
const aiBot = require('./ai/luoxiaohei');
aiBot.init({
    // 小黑的回复也要实时推给 MC 客户端（SSE），所以广播后补一次桥接
    broadcastToRoom: (roomId, message) => {
        broadcastToRoom(roomId, message);
        try { mcBridge.onChatMessage(message); } catch (e) { /* ignore */ }
    },
    pushHistory: (roomId, message) => pushRoomHistory(roomId, message),
    listRooms: () => listRoomsForAI(),
    getRoomContext: (roomId) => buildRoomContextForAI(roomId),
    getRoomHistory: (roomId) => getRoomHistory(roomId),
    createForumThread: (payload) => aiCreateForumThread(payload),
    createForumPost: (payload) => aiCreateForumPost(payload),
    updateSignature: (signature) => aiUpdateSignature(signature),
    // 群管能力：小黑发现违规可禁言 / 按指令解封
    muteUserByIdentifier: (identifier, opts) => aiMuteUserByIdentifier(identifier, opts),
    unmuteUserByIdentifier: (identifier) => aiUnmuteUserByIdentifier(identifier),
    getMuteInfoByIdentifier: (identifier) => aiGetMuteInfoByIdentifier(identifier),
    isUserMuted: (userId) => !!getActiveMute(userId),
    getMuteHoursForUser: (userId) => nextMuteHours(userId),
    announceSystem: (roomId, content) => broadcastToRoom(roomId, {
        type: 'system',
        data: { content: content, timestamp: Date.now() }
    })
});

// 插件 Agent 能力层：让插件也能用上 AI（读上下文、查资料、发帖回帖、记忆）
// 复用上面 aiBot 的模型配置，不额外引入 Key；权限与配额在模块内独立管控
const aiAgent = require('./ai/agent-api');
aiAgent.init({
    listRooms: () => listRoomsForAI(),
    getRoomInfo: (roomId) => {
        const r = rooms.get(roomId);
        return r ? { id: roomId, name: r.name || roomId, type: r.type || 'chat', description: r.description || '', userCount: (r.users ? r.users.size : 0) } : null;
    },
    getRoomHistory: (roomId) => getRoomHistory(roomId),
    getOnlineUsers: (roomId) => getOnlineUsersInRoom(roomId).map((u) => ({ id: u.id, nickname: u.nickname, avatar: u.avatar })),
    sendPluginMessage: (payload) => sendPluginRoomMessage(payload),
    listBoards: () => forumBoards.map((b) => ({ id: b.id, name: b.name, description: b.description || '' })),
    listThreads: (opts) => listThreadsForPlugin(opts),
    getThread: (threadId) => {
        const t = forumThreads.find((x) => x.id === threadId);
        return t ? serializeThread(t, true) : null;
    },
    searchForum: (keyword) => {
        const kw = String(keyword || '').toLowerCase();
        return forumThreads
            .filter((t) => (t.title || '').toLowerCase().includes(kw) || (t.content || '').toLowerCase().includes(kw))
            .slice(0, 20)
            .map((t) => summarizeThread(t));
    },
    createThread: (payload) => createPluginForumThread(payload),
    createPost: (payload) => createPluginForumPost(payload),
    getUserBrief: (userId) => {
        const u = users.get(userId);
        return u ? { id: u.id, nickname: u.nickname, username: u.username, avatar: u.avatar || '', title: u.title || '' } : null;
    },
    isKnownPlugin: (pluginId) => isKnownPluginId(pluginId)
});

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

/* 插件身份票据密钥：与 BiliTerminal 共享，用于把聊天室登录身份传给伴侣服务，
   实现「每个用户一份 B 站登录态」的隔离（不再所有人共用一个账号）。 */
const PLUGIN_SECRET_FILE = process.env.PLUGIN_SECRET_FILE || path.join(dataDir, 'plugin-secret.key');
function getPluginSecret() {
    try {
        if (fs.existsSync(PLUGIN_SECRET_FILE)) {
            const s = fs.readFileSync(PLUGIN_SECRET_FILE, 'utf-8').trim();
            if (s) return s;
        }
        const s = crypto.randomBytes(32).toString('hex');
        fs.mkdirSync(path.dirname(PLUGIN_SECRET_FILE), { recursive: true });
        fs.writeFileSync(PLUGIN_SECRET_FILE, s, { mode: 0o600 });
        return s;
    } catch (e) {
        return '';
    }
}
const PLUGIN_SECRET = getPluginSecret();
function signPluginTicket(userId, ts) {
    return crypto.createHmac('sha256', PLUGIN_SECRET).update(String(userId) + '.' + ts).digest('hex');
}
// 给伴侣服务签发身份票据（只对已登录用户）
function handleGetPluginTicket(ws, data) {
    const plugin = String((data && data.plugin) || '');
    const me = ws && ws.clientData;
    if (!me || !me.id) {
        return sendMessage(ws, { type: 'plugin_ticket', data: { success: false, plugin, message: '请先登录' } });
    }
    if (!PLUGIN_SECRET) {
        return sendMessage(ws, { type: 'plugin_ticket', data: { success: false, plugin, message: '票据密钥不可用' } });
    }
    const ts = Date.now();
    sendMessage(ws, {
        type: 'plugin_ticket',
        data: {
            success: true,
            plugin,
            uid: String(me.id),
            ts,
            sig: signPluginTicket(me.id, ts)
        }
    });
}

const roomsDataFile = path.join(dataDir, 'rooms.json');
const forumDataFile = path.join(dataDir, 'forum.json');
const checkinsDataFile = path.join(dataDir, 'checkins.json');
const friendLinksDataFile = path.join(dataDir, 'friend-links.json');
const siteConfigDataFile = path.join(dataDir, 'site-config.json');
const reportsDataFile = path.join(dataDir, 'reports.json');

// ===== 登录会话令牌（刷新/重连后恢复登录用，避免频繁被踢成未登录）=====
const sessionsDataFile = path.join(dataDir, 'sessions.json');
let sessionTokens = {};
function loadSessionTokens() {
    try {
        if (fs.existsSync(sessionsDataFile)) {
            sessionTokens = JSON.parse(fs.readFileSync(sessionsDataFile, 'utf-8')) || {};
        }
    } catch (e) {
        sessionTokens = {};
    }
}
function saveSessionTokens() {
    try {
        fs.writeFileSync(sessionsDataFile, JSON.stringify(sessionTokens, null, 2));
    } catch (e) { /* ignore */ }
}
function issueSessionToken(userInfo) {
    const token = crypto.randomBytes(24).toString('hex');
    sessionTokens[token] = {
        userId: userInfo.id,
        username: userInfo.username,
        expiresAt: Date.now() + 30 * 24 * 3600 * 1000
    };
    // 同一账号最多保留 5 个有效令牌，超出的按过期时间淘汰
    const mine = Object.entries(sessionTokens).filter(([, v]) => String(v.userId) === String(userInfo.id));
    if (mine.length > 5) {
        mine.sort((a, b) => b[1].expiresAt - a[1].expiresAt)
            .slice(5)
            .forEach(([k]) => { delete sessionTokens[k]; });
    }
    saveSessionTokens();
    return token;
}
function verifySessionToken(token, userId) {
    const entry = token && sessionTokens[token];
    if (!entry) return false;
    if (entry.expiresAt < Date.now()) {
        delete sessionTokens[token];
        saveSessionTokens();
        return false;
    }
    return String(entry.userId) === String(userId);
}
loadSessionTokens();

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

// 同人作品数据与图片已并入聊天室（原独立同人站已下线）
const FAN_DATA_DIR = path.join(dataDir, 'fan');
const FAN_UPLOADS_DIR = path.join(__dirname, 'uploads', 'fan');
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
// 官方素材库（创作页「官方海报」「官方立绘」），仅管理员可维护
const FAN_OFFICIAL_FILE = path.join(FAN_DATA_DIR, 'official-gallery.json');
const OFFICIAL_UPLOAD_DIR = path.join(__dirname, 'uploads', 'official');
const OFFICIAL_KINDS = ['poster', 'lihui'];
// 同人作品缓存（作品 → 创作板块帖子关联用，按文件 mtime 失效）
let fanWorksCache = { mtime: 0, works: [] };

// 插件市场
const PLUGIN_DIR = path.join(__dirname, 'plugins');
// 伴侣服务插件只能以 .mlpack 打包，companion/ 目录随包上传后落在这里（按插件 id 分目录）
const COMPANION_DIR = path.join(PLUGIN_DIR, 'companions');
const COMPANION_MAX_FILE = 8 * 1024 * 1024;
const COMPANION_MAX_TOTAL = 48 * 1024 * 1024;
const COMPANION_MAX_FILES = 400;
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

// 自写人机验证（服务端拼图滑块
const CAPTCHA_TTL_MS = 600000;              // 挑战有效期 10 分钟（多端确认/输入密码留足时间）
const CAPTCHA_MAX_PENDING = 2000;           // 防内存膨胀：最多缓存 2000 个未用挑战
const CAPTCHA_TOLERANCE = 4;                // 滑块对齐容差（像素）
const captchaStore = new Map();             // challengeId -> { targetX, expires, seed }
// 简单可复现伪随机（LCG），仅用于生成拼图背景/缺口的装饰图案，无需密码学强度
function captchaRng(seed) {
    let s = seed >>> 0;
    return function () {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

// 生成新挑战：返回 { challengeId, targetX }。前端据此绘制拼图。
function createCaptchaChallenge() {
    if (captchaStore.size >= CAPTCHA_MAX_PENDING) {
        // 达到上限，清理已过期的
        const now = Date.now();
        for (const [id, c] of captchaStore) {
            if (c.expires < now) captchaStore.delete(id);
        }
    }
    // 缺口目标位置：留出滑块宽度左右的边距，避免太贴边
    const targetX = 40 + Math.floor(Math.random() * 180); // 40~219
    const seed = Math.floor(Math.random() * 0xffffffff);
    const challengeId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    captchaStore.set(challengeId, {
        targetX,
        seed,
        expires: Date.now() + CAPTCHA_TTL_MS
    });
    return { challengeId, targetX, seed };
}

// 点击模式校验
function verifyCaptcha(challengeId, offset, consume = true) {
    if (!challengeId || typeof challengeId !== 'string') return false;
    const c = captchaStore.get(challengeId);
    if (!c) return false;
    // 过期挑战：视为无效（无论是否消费都删除，避免占内存）
    if (c.expires < Date.now()) {
        captchaStore.delete(challengeId);
        return false;
    }
    if (consume) {
        // 校验通过才消费，防止重放；预检（consume=false）保留挑战
        captchaStore.delete(challengeId);
    }
    return true;
}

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
function applyTitleToOnlineClients(userId, title, titleColor) {
    let changed = false;
    onlineUsers.forEach((client) => {
        if (client.clientData && String(client.clientData.id) === String(userId)) {
            client.clientData.title = title || '';
            if (typeof titleColor === 'string') client.clientData.titleColor = titleColor;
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
    if (out.isAI === true || String(out.id || '') === 'ai_luoxiaohei') {
        out.title = '';
        out.titleColor = '';
    }
    const u = findUserByIdentifier(author.id || author.username);
    if (u) {
        if (!out.title && u.title) out.title = u.title;
        out.titleColor = u.titleColor || '';
        // 认证状态实时取用户当前资料：帖子里的历史作者快照不会带认证字段
        const ov = u.officialVerify;
        if (ov && ov.status === 'approved') {
            out.verified = true;
            out.verifyType = 'official';
            out.verifyLabel = ov.label || '';
        } else if (u.biliAccount && u.biliAccount.upVerified) {
            out.verified = true;
            out.verifyType = 'up';
            out.biliUid = u.biliAccount.uid || null;
        } else {
            out.verified = false;
        }
    }
    return out;
}

// 给一批历史/持久化消息的 sender 实时补认证字段（历史快照不含 verified，需按当前用户资料实时 enrich）
function enrichHistoryMessages(messages) {
    if (!Array.isArray(messages)) return messages;
    return messages.map((m) => {
        if (m && m.sender) {
            return Object.assign({}, m, { sender: enrichAuthor(m.sender) });
        }
        return m;
    });
}

// 读取插件包内的 manifest 基础信息（用于校验更新包与旧插件是否为同一插件）
async function readPluginManifest(buffer, ext) {
    try {
        if (ext === '.ctpark') {
            const data = JSON.parse(buffer.toString('utf8'));
            return { id: String(data.id || ''), version: String(data.version || ''), icon: String((data.ui && data.ui.icon) || '').slice(0, 300) };
        }
        if (ext === '.mlpack') {
            const zip = await JSZip.loadAsync(buffer);
            const entry = zip.file('manifest.json');
            if (!entry) return null;
            const data = JSON.parse(await entry.async('text'));
            return { id: String(data.id || ''), version: String(data.version || ''), icon: String((data.ui && data.ui.icon) || '').slice(0, 300) };
        }
    } catch (e) {
        return null;
    }
    return null;
}

// 检测 .mlpack 是否包含 companion/ 目录（伴侣服务插件需要管理员审核）
async function mlpackHasCompanion(buffer, ext) {
    if (ext !== '.mlpack') return false;
    try {
        const zip = await JSZip.loadAsync(buffer);
        return Object.keys(zip.files).some(n => String(n).replace(/\\/g, '/').startsWith('companion/'));
    } catch (e) {
        return false;
    }
}

// 给插件作者推送审核通知（写入消息中心 notifications）
function notifyPluginAuthor(uploaderId, title, content) {
    if (!uploaderId) return;
    try {
        pushForumNotification(
            String(uploaderId),
            { id: 'plugin-audit', username: 'plugin-audit', nickname: '插件审核', avatar: 'avatar1' },
            'system',
            title,
            content,
            null,
            ''
        );
    } catch (e) {
        console.error('[PluginAudit] 通知作者失败:', e.message);
    }
}

// 上传插件到插件市场（普通插件直接通过；含伴侣服务的插件进入待审核）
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
        // 解析插件包 manifest 的图标（用户未上传图标时作为回退）
        const manifestInfo = await readPluginManifest(file.buffer, ext);
        // 发布工作台扩展字段
        const publishMeta = {
            displayName: String(fields.displayName || '').slice(0, 60),
            cover: /^data:image\/(jpeg|png);base64,/i.test(fields.cover || '') ? String(fields.cover).slice(0, 900000) : '',
            icon: /^data:image\/(jpeg|png);base64,/i.test(fields.icon || '') ? String(fields.icon).slice(0, 400000) : '',
            manifestIcon: (manifestInfo && manifestInfo.icon) ? manifestInfo.icon : '',
            activity: fields.activity === '1',
            watermark: fields.watermark === '1',
            accessScope: fields.accessScope === 'app' ? 'app' : 'all',
            theme: fields.theme === 'light' ? 'light' : 'dark',
            visibility: ['link', 'password'].includes(fields.visibility) ? fields.visibility : 'public',
            passwordHash: ['link', 'password'].includes(fields.visibility) && fields.password
                ? hashAccessCode(String(fields.password).slice(0, 20)) : ''
        };

        if (!fs.existsSync(PLUGIN_DIR)) fs.mkdirSync(PLUGIN_DIR, { recursive: true });

        const replaceFilename = String(fields.replaceFilename || '').trim();
        const isReplace = !!replaceFilename;
        let targetName = '';
        let targetPath = '';
        let prevMeta = {};
        let oldTargetPath = '';
        let oldManifestId = '';

        if (isReplace) {
            // 更新已有插件：校验目标文件合法且存在
            if (replaceFilename !== path.basename(replaceFilename) || replaceFilename === '.' || replaceFilename === '..') {
                sendJSON(res, 400, { success: false, error: '更新目标不合法' });
                return;
            }
            oldTargetPath = path.join(PLUGIN_DIR, replaceFilename);
            if (!fs.existsSync(oldTargetPath) || !fs.statSync(oldTargetPath).isFile()) {
                sendJSON(res, 400, { success: false, error: '要更新的插件不存在' });
                return;
            }
            // 更新必须登录，避免匿名覆盖他人插件
            const auth = readCompanionAuth(req);
            if (!auth) {
                sendJSON(res, 401, { success: false, error: '请先登录后再上传插件更新' });
                return;
            }
            // 校验插件 ID 一致（用户数据按 ID 存储，ID 不变才能保留数据）
            const newManifest = await readPluginManifest(file.buffer, ext);
            const oldManifest = await readPluginManifest(fs.readFileSync(oldTargetPath), path.extname(replaceFilename).toLowerCase());
            if (newManifest && oldManifest && newManifest.id && oldManifest.id && newManifest.id !== oldManifest.id) {
                sendJSON(res, 400, { success: false, error: '上传的插件 ID 与原插件不一致，无法更新' });
                return;
            }
            oldManifestId = (oldManifest && oldManifest.id) || (newManifest && newManifest.id) || '';
            const meta0 = readPluginMarketMeta();
            prevMeta = meta0[replaceFilename] || {};
            if (prevMeta.uploaderId && String(prevMeta.uploaderId) !== String(auth.id) && !auth.isAdmin) {
                sendJSON(res, 403, { success: false, error: '只能更新自己上传的插件' });
                return;
            }
        }

        // 生成安全文件名：保留上传文件名，若冲突则加时间戳前缀
        // 更新场景：若新文件名与旧文件名相同则覆盖同名；不同则"删旧写新"，旧文件在写入成功后删除
        {
            let baseName = path.basename(file.filename).replace(/[\\/:"*?<>|]/g, '_').slice(0, 80);
            let candidate = baseName;
            let counter = 1;
            while (candidate !== replaceFilename && fs.existsSync(path.join(PLUGIN_DIR, candidate))) {
                candidate = `${Date.now()}_${baseName}`;
                counter++;
                if (counter > 20) break;
            }
            targetName = candidate;
            targetPath = path.join(PLUGIN_DIR, targetName);
        }

        // 先写临时文件再原子落盘，避免下载到半个文件
        const tmpPath = targetPath + '.uploading';
        fs.writeFileSync(tmpPath, file.buffer);
        fs.renameSync(tmpPath, targetPath);

        // 更新且文件名变化：删除旧插件文件（用户数据按插件 ID 存储，不受文件名变化影响）
        const filenameChanged = isReplace && targetName !== replaceFilename;
        if (filenameChanged) {
            try {
                fs.unlinkSync(oldTargetPath);
            } catch (e) {
                console.error('[PluginMarket] 删除旧插件文件失败:', e.message);
            }
        }

        // 更新市场元数据：更新保留下载数与首次上传时间，并刷新排序时间
        const meta = readPluginMarketMeta();
        const authUser = readCompanionAuth(req);
        // 审核状态：含 companion/ 的伴侣服务插件需管理员审核；普通插件直接通过
        const hasCompanion = await mlpackHasCompanion(file.buffer, ext);
        const prevAudit = (prevMeta && prevMeta.audit) || null;
        const audit = {
            status: hasCompanion ? 'pending' : 'approved',
            requireReview: hasCompanion,
            reason: hasCompanion ? (isReplace ? '插件已更新，需重新审核' : '伴侣服务插件需管理员审核') : '',
            operatorId: '',
            operatorName: '',
            updatedAt: Date.now(),
            feedback: null,
            history: (prevAudit && Array.isArray(prevAudit.history)) ? prevAudit.history.slice(-50) : []
        };
        // 普通插件若此前被驳回，更新后保持驳回，等待作者反馈或管理员重审
        if (!hasCompanion && isReplace && prevAudit && prevAudit.status === 'rejected') {
            audit.status = 'rejected';
            audit.reason = prevAudit.reason || '';
            audit.operatorId = prevAudit.operatorId || '';
            audit.operatorName = prevAudit.operatorName || '';
            audit.feedback = prevAudit.feedback || null;
        }
        meta[targetName] = {
            type,
            category,
            author,
            note,
            uploadTime: Date.now(),
            firstUploadTime: prevMeta.uploadTime || (prevMeta.firstUploadTime || Date.now()),
            size: file.size,
            downloads: prevMeta.downloads || 0,
            originalName: file.filename,
            uploaderId: (authUser && authUser.id) || prevMeta.uploaderId || undefined,
            publishMeta,
            audit
        };
        // 文件名变化：移除旧元数据键，避免残留孤儿记录
        if (filenameChanged) {
            delete meta[replaceFilename];
            // 同步修正广场动态里指向旧文件名的引用
            try {
                forumNotes.forEach(n => {
                    if (n.pluginFilename === replaceFilename) n.pluginFilename = targetName;
                });
                saveForumData();
            } catch (e) {
                console.error('[PluginMarket] 修正动态文件名引用失败:', e.message);
            }
        }
        writePluginMarketMeta(meta);

        // 关联登录用户：上传插件有几率获得专属头衔（聊天室/论坛通用）
        let grantee = null;
        const uid = String(fields.userId || '');
        const uname = String(fields.username || '');
        if (uid) grantee = findUserByIdentifier(uid);
        if (!grantee && uname) grantee = findUserByIdentifier(uname);
        let titleGranted = '';
        if (grantee && !isReplace) {
            const granted = maybeGrantPluginTitle(grantee);
            if (granted) {
                titleGranted = granted;
                applyTitleToOnlineClients(grantee.id, granted, grantee.titleColor || '');
                // 若该用户在线，实时推送个人事件，前端立即更新自己的头衔
                onlineUsers.forEach((client) => {
                    if (client.clientData && String(client.clientData.id) === String(grantee.id)) {
                        sendMessage(client, {
                            type: 'title_granted',
                            data: { success: true, title: granted, titleColor: grantee.titleColor || '', message: '恭喜！你上传插件获得了专属头衔：' + granted }
                        });
                    }
                });
            }
        }

        // 所有人可见：发布时同步生成动态（广场/个人主页可见）
        if (!isReplace && publishMeta.visibility === 'public') {
            try {
                const foundNoteUser = authUser && findUserById(String(authUser.id));
                const noteUser = (foundNoteUser && foundNoteUser.userInfo) || grantee || null;
                if (noteUser) {
                    const display = publishMeta.displayName || targetName.replace(/\.(ctpark|mlpack)$/i, '');
                    const noteText = `发布了新插件「${String(display).slice(0, 60)}」${note ? '：' + String(note).slice(0, 120) : ''}\n#插件发布 #${category}`;
                    // 插件跳转卡片数据自带封面（publishMeta.cover 为 base64 data URL），避免前端依赖市场缓存异步加载
                    const autoNote = {
                        id: forumNoteIdCounter++,
                        authorId: noteUser.id,
                        author: { id: noteUser.id, username: noteUser.username, nickname: noteUser.nickname, avatar: noteUser.avatar },
                        content: noteText,
                        createdAt: Date.now(),
                        renoteId: null,
                        quoteId: null,
                        replyId: null,
                        reactions: {},
                        tags: extractHashtags(noteText),
                        visibility: 'public',
                        pluginFilename: targetName,
                        pluginCard: {
                            filename: targetName,
                            name: String(display).slice(0, 60),
                            author: author,
                            note: String(note || '').slice(0, 120),
                            category: category,
                            downloads: 0,
                            cover: publishMeta.cover || ''
                        }
                    };
                    forumNotes.unshift(autoNote);
                    if (forumNotes.length > 2000) forumNotes.splice(2000);
                    saveForumData();
                    broadcastToForumRoom({ type: 'new_note', data: { note: autoNote } });
                }
            } catch (e) {
                console.error('[PluginMarket] 生成发布动态失败:', e.message);
            }
        }

        console.log(`[PluginMarket] ${author} ${isReplace ? '更新' : '上传'}插件: ${targetName} (${category})`);
        sendJSON(res, 200, {
            success: true,
            updated: isReplace,
            filename: targetName,
            oldFilename: filenameChanged ? replaceFilename : undefined,
            category,
            message: isReplace ? (filenameChanged ? '插件更新成功（文件名已变更）' : '插件更新成功') : '插件上传成功',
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
        // 识别请求者：链接访问的插件仅上传者本人/管理员可见于列表（"不会出现在广场"）
        const viewer = readCompanionAuth(req);
        const viewerId = viewer && String(viewer.id || '');
        const viewerIsAdmin = !!(viewer && (viewer.isAdmin || viewer.isSuperAdmin));

        const plugins = files.map(f => {
            let stat = null;
            try { stat = fs.statSync(path.join(PLUGIN_DIR, f)); } catch (e) {}
            const m = meta[f] || {};
            const vis = (m.publishMeta && m.publishMeta.visibility) || 'public';
            const isOwner = !!(viewerId && viewerId === String(m.uploaderId || ''));
            if (vis === 'link' && !(viewerIsAdmin || isOwner)) {
                return null;
            }
            // 未通过审核的插件仅作者本人和管理员可见
            const auditStatus = (m.audit && m.audit.status) || 'approved';
            if (auditStatus !== 'approved' && !(viewerIsAdmin || isOwner)) {
                return null;
            }
            const item = {
                filename: f,
                type: m.type === 'miniprogram' ? 'miniprogram' : 'plugin',
                category: m.category || 'other',
                author: m.author || '未知作者',
                note: m.note || '',
                uploadTime: m.uploadTime || (stat ? stat.mtimeMs : 0),
                size: m.size || (stat ? stat.size : 0),
                downloads: m.downloads || 0,
                uploaderId: m.uploaderId || '',
                publishMeta: publicPublishMeta(m.publishMeta),
                auditStatus
            };
            // 作者本人与管理员可看到完整审核详情（理由/反馈/历史）
            if (viewerIsAdmin || isOwner) {
                item.audit = m.audit || { status: 'approved', requireReview: false, reason: '', feedback: null, history: [] };
            }
            return item;
        }).filter(Boolean);
        plugins.sort((a, b) => b.uploadTime - a.uploadTime);
        sendJSON(res, 200, { success: true, plugins });
    } catch (e) {
        console.error('[PluginMarket] 列表获取失败:', e);
        sendJSON(res, 500, { success: false, error: '列表获取失败: ' + e.message });
    }
}

// 插件审核操作（管理员）：通过 / 驳回 / 重新审核 / 删除，均需填写理由并通知作者
function pluginAuditAction(req, res) {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
        size += c.length;
        if (size > 1024 * 1024) { try { req.destroy(); } catch (e) {} return; }
        chunks.push(c);
    });
    req.on('end', () => {
        try {
            const auth = readCompanionAuth(req);
            if (!auth || !auth.isAdmin) {
                sendJSON(res, 403, { success: false, error: '无管理员权限' });
                return;
            }
            let payload = {};
            try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
            const filename = String(payload.filename || '').trim();
            const action = String(payload.action || '').trim();
            const reason = String(payload.reason || '').trim().slice(0, 500);
            if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
                sendJSON(res, 400, { success: false, error: '非法插件文件名' });
                return;
            }
            if (!['approve', 'reject', 'reaudit', 'delete'].includes(action)) {
                sendJSON(res, 400, { success: false, error: '非法操作' });
                return;
            }
            if (!reason) {
                sendJSON(res, 400, { success: false, error: '请填写操作理由' });
                return;
            }
            const meta = readPluginMarketMeta();
            const m = meta[filename];
            if (!m) {
                sendJSON(res, 404, { success: false, error: '插件不存在' });
                return;
            }
            const displayName = (m.publishMeta && m.publishMeta.displayName) || m.originalName || filename;
            const targetPath = path.join(PLUGIN_DIR, filename);

            if (action === 'delete') {
                if (!fs.existsSync(targetPath) || !fs.statSync(targetPath).isFile()) {
                    sendJSON(res, 404, { success: false, error: '插件文件不存在' });
                    return;
                }
                fs.unlinkSync(targetPath);
                delete meta[filename];
                writePluginMarketMeta(meta);
                notifyPluginAuthor(m.uploaderId, '插件已被删除',
                    `你的插件「${displayName}」已被管理员删除。理由：${reason}`);
                console.log(`[PluginAudit] 已删除插件 ${filename} (${auth.username})`);
                sendJSON(res, 200, { success: true });
                return;
            }

            const audit = (m.audit && typeof m.audit === 'object') ? m.audit : { history: [] };
            const labels = { approve: '审核通过', reject: '未通过', reaudit: '重新审核通过' };
            audit.status = (action === 'reject') ? 'rejected' : 'approved';
            audit.requireReview = (action === 'reject');
            audit.reason = reason;
            audit.operatorId = auth.id;
            audit.operatorName = auth.username || '';
            audit.updatedAt = Date.now();
            audit.feedback = null;
            if (!Array.isArray(audit.history)) audit.history = [];
            audit.history.push({ action, reason, operatorId: auth.id, operatorName: auth.username || '', time: Date.now() });
            audit.history = audit.history.slice(-50);
            m.audit = audit;
            meta[filename] = m;
            writePluginMarketMeta(meta);
            notifyPluginAuthor(m.uploaderId, `插件${labels[action]}`,
                `你的插件「${displayName}」${labels[action]}。理由：${reason}`);
            console.log(`[PluginAudit] ${filename} -> ${audit.status} (${auth.username})`);
            sendJSON(res, 200, { success: true, status: audit.status });
        } catch (e) {
            console.error('[PluginAudit] 操作失败:', e);
            sendJSON(res, 500, { success: false, error: e.message });
        }
    });
    req.on('error', () => {});
}

// 插件作者对审核结果提交反馈（提交后回到待审核，等待管理员重审）
function pluginAuditFeedback(req, res) {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
        size += c.length;
        if (size > 1024 * 1024) { try { req.destroy(); } catch (e) {} return; }
        chunks.push(c);
    });
    req.on('end', () => {
        try {
            const auth = readCompanionAuth(req);
            if (!auth) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
            let payload = {};
            try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
            const filename = String(payload.filename || '').trim();
            const content = String(payload.content || '').trim().slice(0, 1000);
            if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
                sendJSON(res, 400, { success: false, error: '非法插件文件名' });
                return;
            }
            if (!content) { sendJSON(res, 400, { success: false, error: '请填写反馈内容' }); return; }
            const meta = readPluginMarketMeta();
            const m = meta[filename];
            if (!m) { sendJSON(res, 404, { success: false, error: '插件不存在' }); return; }
            if (String(m.uploaderId || '') !== String(auth.id) && !auth.isAdmin) {
                sendJSON(res, 403, { success: false, error: '只能反馈自己发布的插件' });
                return;
            }
            const audit = (m.audit && typeof m.audit === 'object') ? m.audit : { history: [] };
            audit.feedback = { content, createdAt: Date.now(), authorId: auth.id, authorName: auth.username || '' };
            audit.status = 'pending';
            audit.updatedAt = Date.now();
            if (!Array.isArray(audit.history)) audit.history = [];
            audit.history.push({ action: 'feedback', reason: content, operatorId: auth.id, operatorName: auth.username || '', time: Date.now() });
            audit.history = audit.history.slice(-50);
            m.audit = audit;
            meta[filename] = m;
            writePluginMarketMeta(meta);
            console.log(`[PluginAudit] 作者反馈 ${filename} (${auth.username})`);
            sendJSON(res, 200, { success: true });
        } catch (e) {
            console.error('[PluginAudit] 反馈失败:', e);
            sendJSON(res, 500, { success: false, error: e.message });
        }
    });
    req.on('error', () => {});
}

// 插件作者下架/删除自己上传的插件（同时清理随包部署的伴侣服务目录）
function pluginMarketRemoveOwn(req, res) {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
        size += c.length;
        if (size > 1024 * 1024) { try { req.destroy(); } catch (e) {} return; }
        chunks.push(c);
    });
    req.on('end', async () => {
        try {
            const auth = readCompanionAuth(req);
            if (!auth) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
            let payload = {};
            try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch (e) {}
            const filename = String(payload.filename || '').trim();
            if (!filename || filename !== path.basename(filename) || filename.startsWith('_')) {
                sendJSON(res, 400, { success: false, error: '非法插件文件名' });
                return;
            }
            const meta = readPluginMarketMeta();
            const m = meta[filename];
            if (!m) { sendJSON(res, 404, { success: false, error: '插件不存在或已下架' }); return; }
            if (String(m.uploaderId || '') !== String(auth.id) && !auth.isAdmin) {
                sendJSON(res, 403, { success: false, error: '只能下架自己上传的插件' });
                return;
            }
            const displayName = (m.publishMeta && m.publishMeta.displayName) || m.originalName || filename;
            const targetPath = path.join(PLUGIN_DIR, filename);
            // 删文件前先解析插件 ID，用于清理它的伴侣服务目录
            let pluginId = '';
            try {
                if (fs.existsSync(targetPath)) {
                    const manifest = await readPluginManifest(fs.readFileSync(targetPath), path.extname(filename).toLowerCase());
                    pluginId = (manifest && manifest.id) || '';
                }
            } catch (e) { /* 解析失败不影响下架 */ }
            if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) fs.unlinkSync(targetPath);
            delete meta[filename];
            writePluginMarketMeta(meta);
            if (/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(pluginId)) {
                const companionDir = path.join(COMPANION_DIR, pluginId);
                if (path.normalize(companionDir).startsWith(path.normalize(COMPANION_DIR) + path.sep) && fs.existsSync(companionDir)) {
                    let cm = null;
                    try { cm = JSON.parse(fs.readFileSync(path.join(companionDir, 'companion-meta.json'), 'utf8')); } catch (e) {}
                    if (!cm || !cm.ownerId || String(cm.ownerId) === String(auth.id) || auth.isAdmin) {
                        try { fs.rmSync(companionDir, { recursive: true, force: true }); } catch (e) {}
                    }
                }
            }
            console.log(`[PluginMarket] ${auth.username || auth.id} 下架插件 ${filename}`);
            sendJSON(res, 200, { success: true, name: displayName });
        } catch (e) {
            console.error('[PluginMarket] 下架失败:', e);
            sendJSON(res, 500, { success: false, error: e.message });
        }
    });
    req.on('error', () => {});
}

// 跨域读取插件文件（Toy 静态托管不提供 .ctpark/.mlpack，会 404）
function pluginFileServe(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const raw = String(url.searchParams.get('name') || '').replace(/\\/g, '/');
        // 允许中文等非 ASCII 文件名，但禁止路径穿越
        if (!raw || raw.includes('..') || !/^(miniprograms\/)?[^\/\\]+\.(ctpark|mlpack)$/i.test(raw)) {
            sendJSON(res, 400, { success: false, error: '非法文件名' });
            return;
        }
        const filePath = path.join(PLUGIN_DIR, raw);
        if (!filePath.startsWith(PLUGIN_DIR + path.sep) || !fs.existsSync(filePath)) {
            sendJSON(res, 404, { success: false, error: '插件不存在' });
            return;
        }

        // 访问控制：密码 / 链接 / 仅客户端
        const meta = readPluginMarketMeta();
        const pm = (meta[raw] || {}).publishMeta || {};
        if (pm.visibility === 'password' && pm.passwordHash) {
            if (!verifyAccessCode(url.searchParams.get('accessPassword'), pm.passwordHash)) {
                sendJSON(res, 403, { success: false, error: '需要访问密码', locked: true });
                return;
            }
        }
        if (pm.accessScope === 'app') {
            const ct = url.searchParams.get('clientType') || '';
            if (ct !== 'app' && ct !== 'toy') {
                sendJSON(res, 403, { success: false, error: '该插件仅在客户端内可访问', restricted: true });
                return;
            }
        }

        const ext = path.extname(raw).toLowerCase();
        res.setHeader('Content-Type', ext === '.mlpack' ? 'application/zip' : 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.writeHead(200);
        res.end(fs.readFileSync(filePath));
    } catch (e) {
        console.error('[PluginMarket] 读取插件文件失败:', e.message);
        sendJSON(res, 500, { success: false, error: '读取失败: ' + e.message });
    }
}

// ===== B站视频链接卡片：解析 BV 号 + 拉取公开视频信息 =====
const BILI_META_CACHE = new Map();
const BILI_CACHE_MAX = 300;

function biliHttpsGet(targetUrl, redirects = 0) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(targetUrl); } catch (e) { reject(e); return; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') { reject(new Error('非法链接')); return; }
        const req = https.get(u, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
                'Referer': 'https://www.bilibili.com/'
            },
            timeout: 6000
        }, (res) => {
            if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 3) {
                res.resume();
                let next = res.headers.location;
                if (next.startsWith('//')) next = u.protocol + next;
                else if (next.startsWith('/')) next = u.origin + next;
                biliHttpsGet(next, redirects + 1).then(resolve, reject);
                return;
            }
            const chunks = [];
            let size = 0;
            res.on('data', (c) => {
                size += c.length;
                if (size > 2 * 1024 * 1024) { req.destroy(new Error('响应过大')); return; }
                chunks.push(c);
            });
            res.on('end', () => resolve({ url: u.href, text: Buffer.concat(chunks).toString('utf8') }));
        });
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
    });
}

async function biliVideoInfo(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const rawUrl = String(url.searchParams.get('url') || '').trim();
        let bvid = String(url.searchParams.get('bvid') || '').trim();
        if (!bvid && rawUrl) {
            let shortUrl;
            try { shortUrl = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl); } catch (e) {}
            if (!shortUrl || !/(^|\.)b23\.tv$/i.test(shortUrl.hostname)) {
                sendJSON(res, 400, { success: false, error: '仅支持 b23.tv 短链接' });
                return;
            }
            const followed = await biliHttpsGet(shortUrl.href);
            const m = followed.url.match(/BV[0-9A-Za-z]{10}/) || followed.text.match(/BV[0-9A-Za-z]{10}/);
            bvid = m ? m[0] : '';
        }
        if (!/^BV[0-9A-Za-z]{10}$/.test(bvid)) {
            sendJSON(res, 400, { success: false, error: 'BV号不合法' });
            return;
        }
        const cached = BILI_META_CACHE.get(bvid);
        if (cached && Date.now() - cached.at < 3600 * 1000) {
            sendJSON(res, 200, Object.assign({ success: true, bvid }, cached.data));
            return;
        }
        let data = {};
        try {
            const resp = await biliHttpsGet('https://api.bilibili.com/x/web-interface/view?bvid=' + encodeURIComponent(bvid));
            const json = JSON.parse(resp.text);
            if (json && json.code === 0 && json.data) {
                const d = json.data;
                data = {
                    title: String(d.title || '').slice(0, 200),
                    author: String((d.owner && d.owner.name) || '').slice(0, 60),
                    pic: /^https?:\/\//i.test(String(d.pic || '')) ? String(d.pic).slice(0, 500).replace(/^http:\/\//i, 'https://') : '',
                    duration: Math.max(0, parseInt(d.duration, 10) || 0)
                };
            }
        } catch (e) { /* 拉取失败时前端用兜底卡片 */ }
        if (BILI_META_CACHE.size >= BILI_CACHE_MAX) BILI_META_CACHE.delete(BILI_META_CACHE.keys().next().value);
        BILI_META_CACHE.set(bvid, { at: Date.now(), data });
        sendJSON(res, 200, Object.assign({ success: true, bvid }, data));
    } catch (e) {
        console.error('[Bili] 解析失败:', e.message);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

// HTTP 接口没有 ws.clientData，用会话令牌解析当前用户（伴侣服务部署/卸载的归属校验）
function readCompanionAuth(req) {
    const headers = req.headers || {};
    let token = String(headers['x-session-token'] || '').trim();
    if (!token) {
        const auth = String(headers['authorization'] || '');
        if (/^Bearer\s+/i.test(auth)) token = auth.replace(/^Bearer\s+/i, '').trim();
    }
    const entry = token && sessionTokens[token];
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        delete sessionTokens[token];
        saveSessionTokens();
        return null;
    }
    const found = findUserById(String(entry.userId));
    const info = found ? found.userInfo : null;
    return {
        id: String(entry.userId),
        username: entry.username || (found ? found.username : ''),
        isAdmin: !!(info && (info.isAdmin === true || info.isSuperAdmin === true))
    };
}

// 接收插件加载器从 .mlpack 里抽出的 companion/ 文件，落盘并登记（不自动启动进程）
function pluginCompanionDeploy(req, res) {
    const limit = 80 * 1024 * 1024;
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
        size += chunk.length;
        if (size > limit) {
            req.destroy();
            sendJSON(res, 413, { success: false, error: '伴侣服务文件过大' });
            return;
        }
        chunks.push(chunk);
    });
    req.on('end', () => {
        if (res.writableEnded) return;
        let tmpDir = '';
        try {
            // 伴侣服务是服务端代码，必须登录后才能落盘，避免匿名写入任意插件目录
            const auth = readCompanionAuth(req);
            if (!auth) {
                sendJSON(res, 401, { success: false, error: '请先登录后再安装带伴侣服务的插件' });
                return;
            }
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
            const pluginId = String(payload.pluginId || '').trim();
            if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(pluginId)) {
                sendJSON(res, 400, { success: false, error: 'pluginId 不合法' });
                return;
            }
            const files = payload.files;
            if (!files || typeof files !== 'object' || Array.isArray(files)) {
                sendJSON(res, 400, { success: false, error: '缺少 companion 文件' });
                return;
            }
            const names = Object.keys(files);
            if (!names.length) {
                sendJSON(res, 400, { success: false, error: '缺少 companion 文件' });
                return;
            }
            if (names.length > COMPANION_MAX_FILES) {
                sendJSON(res, 400, { success: false, error: 'companion 文件数量过多' });
                return;
            }

            // 先解码并校验全部文件，确认无误后再落盘
            const prepared = [];
            let total = 0;
            for (const rel of names) {
                const posixRel = String(rel).replace(/\\/g, '/').replace(/^\.\//, '');
                if (!posixRel || posixRel.startsWith('/') || /^[A-Za-z]:/.test(posixRel) ||
                    posixRel.split('/').some((seg) => seg === '..' || seg === '')) {
                    sendJSON(res, 400, { success: false, error: '非法文件路径: ' + rel });
                    return;
                }
                const buf = Buffer.from(String(files[rel] || ''), 'base64');
                if (!buf.length) {
                    sendJSON(res, 400, { success: false, error: '空文件或 base64 解析失败: ' + rel });
                    return;
                }
                if (buf.length > COMPANION_MAX_FILE) {
                    sendJSON(res, 400, { success: false, error: '单文件超过 8MB: ' + rel });
                    return;
                }
                total += buf.length;
                if (total > COMPANION_MAX_TOTAL) {
                    sendJSON(res, 400, { success: false, error: '伴侣服务文件总大小超过 48MB' });
                    return;
                }
                prepared.push({ rel: posixRel, buf });
            }

            if (!fs.existsSync(COMPANION_DIR)) fs.mkdirSync(COMPANION_DIR, { recursive: true });
            const targetDir = path.join(COMPANION_DIR, pluginId);
            const companionRoot = path.normalize(COMPANION_DIR) + path.sep;
            if (!path.normalize(targetDir).startsWith(companionRoot)) {
                sendJSON(res, 403, { success: false, error: '非法插件目录' });
                return;
            }

            // 归属隔离：已有部署者且不是本人、也不是管理员时，拒绝覆盖别人的伴侣服务
            let prevMeta = null;
            try { prevMeta = JSON.parse(fs.readFileSync(path.join(targetDir, 'companion-meta.json'), 'utf8')); } catch (e) {}
            if (prevMeta && prevMeta.ownerId && String(prevMeta.ownerId) !== auth.id && !auth.isAdmin) {
                sendJSON(res, 403, { success: false, error: '该伴侣服务已由其他用户部署，无法覆盖' });
                return;
            }

            // 端口冲突检查：避免两个伴侣服务抢同一端口（同一插件更新自身不算冲突）
            const wantPort = Number(payload.companion && payload.companion.port) || 0;
            if (wantPort > 0) {
                let conflict = '';
                try {
                    for (const dir of fs.readdirSync(COMPANION_DIR)) {
                        if (dir === pluginId || dir.includes('.tmp-')) continue;
                        try {
                            const m = JSON.parse(fs.readFileSync(path.join(COMPANION_DIR, dir, 'companion-meta.json'), 'utf8'));
                            if (m && m.companion && Number(m.companion.port) === wantPort) { conflict = dir; break; }
                        } catch (e) { /* 跳过无登记的目录 */ }
                    }
                } catch (e) { /* COMPANION_DIR 尚不存在 */ }
                if (conflict) {
                    sendJSON(res, 409, { success: false, error: `端口 ${wantPort} 已被插件 ${conflict} 的伴侣服务占用` });
                    return;
                }
            }

            // 先写临时目录，成功后再整体替换，避免留下半成品
            tmpDir = targetDir + '.tmp-' + Date.now();
            fs.mkdirSync(tmpDir, { recursive: true });
            const written = [];
            for (const item of prepared) {
                const dest = path.normalize(path.join(tmpDir, item.rel));
                if (!dest.startsWith(path.normalize(tmpDir) + path.sep)) {
                    sendJSON(res, 400, { success: false, error: '非法文件路径: ' + item.rel });
                    return;
                }
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                fs.writeFileSync(dest, item.buf);
                written.push(item.rel);
            }

            const companion = payload.companion && typeof payload.companion === 'object' ? payload.companion : {};
            const meta = {
                pluginId,
                pluginName: String(payload.pluginName || '').slice(0, 80),
                version: String(payload.version || '').slice(0, 32),
                companion: {
                    basePath: String(companion.basePath || '').slice(0, 200),
                    entry: String(companion.entry || '').slice(0, 200),
                    health: String(companion.health || '').slice(0, 200),
                    main: String(companion.main || '').slice(0, 200),
                    port: Number(companion.port) || 0,
                    startHint: String(companion.startHint || '').slice(0, 500),
                    description: String(companion.description || '').slice(0, 500)
                },
                files: written,
                totalBytes: total,
                // 归属只认首次部署者：管理员覆盖只更新内容，不夺走原作者的更新/删除权
                ownerId: (prevMeta && prevMeta.ownerId) ? String(prevMeta.ownerId) : auth.id,
                ownerName: (prevMeta && prevMeta.ownerName) ? String(prevMeta.ownerName).slice(0, 40) : String(auth.username || '').slice(0, 40),
                deployedBy: auth.id,
                deployedAt: Date.now()
            };
            fs.writeFileSync(path.join(tmpDir, 'companion-meta.json'), JSON.stringify(meta, null, 2), 'utf8');
            // 兜底：即使 plugins/.htaccess 的 Rewrite 未生效，也禁止 Apache 直接读出服务源码
            try { fs.writeFileSync(path.join(tmpDir, '.htaccess'), 'Require all denied\n', 'utf8'); } catch (e) {}

            if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
            fs.renameSync(tmpDir, targetDir);
            tmpDir = '';

            console.log(`[Companion] ${pluginId} 已部署 ${written.length} 个文件（${total} 字节）`);
            sendJSON(res, 200, {
                success: true,
                path: 'plugins/companions/' + pluginId + '/',
                files: written.length,
                totalBytes: total
            });
        } catch (e) {
            if (tmpDir && fs.existsSync(tmpDir)) {
                try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (err) {}
            }
            console.error('[Companion] 部署失败:', e.message);
            sendJSON(res, 400, { success: false, error: '部署失败: ' + e.message });
        }
    });
    req.on('error', () => {
        try { sendJSON(res, 400, { success: false, error: '请求中断' }); } catch (e) {}
    });
}

// 卸载插件时清理它自己的伴侣服务目录（仅部署者本人或管理员可删）
function pluginCompanionRemove(req, res) {
    try {
        const auth = readCompanionAuth(req);
        if (!auth) {
            sendJSON(res, 401, { success: false, error: '请先登录' });
            return;
        }
        const url = new URL(req.url, 'http://localhost');
        const pluginId = String(url.searchParams.get('pluginId') || '').trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(pluginId)) {
            sendJSON(res, 400, { success: false, error: 'pluginId 不合法' });
            return;
        }
        const targetDir = path.join(COMPANION_DIR, pluginId);
        if (!path.normalize(targetDir).startsWith(path.normalize(COMPANION_DIR) + path.sep)) {
            sendJSON(res, 403, { success: false, error: '非法插件目录' });
            return;
        }
        if (!fs.existsSync(targetDir)) {
            sendJSON(res, 200, { success: true, removed: false });
            return;
        }
        let meta = null;
        try { meta = JSON.parse(fs.readFileSync(path.join(targetDir, 'companion-meta.json'), 'utf8')); } catch (e) {}
        if (meta && meta.ownerId && String(meta.ownerId) !== auth.id && !auth.isAdmin) {
            sendJSON(res, 403, { success: false, error: '只能清理自己部署的伴侣服务' });
            return;
        }
        fs.rmSync(targetDir, { recursive: true, force: true });
        console.log(`[Companion] ${pluginId} 的伴侣服务目录已清理`);
        sendJSON(res, 200, { success: true, removed: true });
    } catch (e) {
        console.error('[Companion] 清理失败:', e.message);
        sendJSON(res, 500, { success: false, error: '清理失败: ' + e.message });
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

// 发布密码（访问密码）哈希：存 SHA-256，校验时用 hashPassword 对比
function hashAccessCode(code) {
    return 'ac:' + hashPassword(String(code));
}
function verifyAccessCode(input, stored) {
    if (!stored || !String(stored).startsWith('ac:')) return false;
    const a = Buffer.from(String(stored).slice(3), 'hex');
    const b = Buffer.from(hashPassword(String(input || '')), 'hex');
    return a.length === b.length && a.length === 32 && crypto.timingSafeEqual(a, b);
}
// 输出给前端时剔除密码字段，避免明文/哈希泄露
function publicPublishMeta(meta) {
    if (!meta) return null;
    const out = { ...meta };
    delete out.password;
    delete out.passwordHash;
    return out;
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

// 默认管理员密码只从环境变量读取，不在仓库里保留明文
const DEFAULT_ADMIN_PASSWORD = process.env.CHAT_ADMIN_PASSWORD || '';
const DEFAULT_SUPERADMIN_PASSWORD = process.env.CHAT_SUPERADMIN_PASSWORD || '';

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

const bannedUsers = new Map();

// 限时禁言：userId -> { reason, until, mutedAt, mutedBy }
// 与封禁不同，禁言只是不能发消息，用户仍可登录、在线、看消息。
const mutedUsers = new Map();
const mutesDataFile = path.join(dataDir, 'mutes.json');

function saveMutes() {
    try {
        const data = {};
        for (const [userId, info] of mutedUsers) {
            data[userId] = info;
        }
        fs.writeFileSync(mutesDataFile, JSON.stringify(data, null, 2));
    } catch (e) {
        console.error('保存禁言数据失败:', e.message);
    }
}

function loadMutes() {
    try {
        if (!fs.existsSync(mutesDataFile)) return;
        const raw = JSON.parse(fs.readFileSync(mutesDataFile, 'utf-8'));
        const now = Date.now();
        let changed = false;
        for (const [userId, info] of Object.entries(raw || {})) {
            if (!info || !info.until || info.until <= now) { changed = true; continue; }
            mutedUsers.set(userId, info);
        }
        if (changed) saveMutes();
        console.log(`已加载 ${mutedUsers.size} 条禁言记录`);
    } catch (e) {
        console.error('加载禁言数据失败:', e.message);
    }
}

// 取有效禁言；已过期则顺手清理
function getActiveMute(userId) {
    if (!userId) return null;
    const info = mutedUsers.get(userId);
    if (!info) return null;
    if (!info.until || info.until <= Date.now()) {
        mutedUsers.delete(userId);
        saveMutes();
        return null;
    }
    return info;
}

function formatUntil(ts) {
    try {
        return new Date(ts).toLocaleString('zh-CN', { hour12: false });
    } catch (e) {
        return String(ts);
    }
}

// ===== 禁言升级机制（小黑自动执法用）=====
// userId -> [禁言时间戳]；30 天内重复违规按 2h → 4h → 8h → ... 翻倍，上限 7 天
const muteCountsFile = path.join(dataDir, 'mute_counts.json');
let muteCounts = {};

function saveMuteCounts() {
    try {
        fs.writeFileSync(muteCountsFile, JSON.stringify(muteCounts, null, 2));
    } catch (e) {
        console.error('保存禁言次数失败:', e.message);
    }
}

function loadMuteCounts() {
    try {
        if (!fs.existsSync(muteCountsFile)) return;
        const raw = JSON.parse(fs.readFileSync(muteCountsFile, 'utf-8'));
        const now = Date.now();
        for (const [userId, list] of Object.entries(raw || {})) {
            const kept = (Array.isArray(list) ? list : []).filter((t) => now - t < 30 * 24 * 3600 * 1000);
            if (kept.length) muteCounts[userId] = kept;
        }
    } catch (e) {
        console.error('加载禁言次数失败:', e.message);
    }
}

function nextMuteHours(userId) {
    const now = Date.now();
    const list = (muteCounts[userId] || []).filter((t) => now - t < 30 * 24 * 3600 * 1000);
    return Math.min(2 * Math.pow(2, list.length), 168);
}

function recordMute(userId) {
    const now = Date.now();
    const list = (muteCounts[userId] || []).filter((t) => now - t < 30 * 24 * 3600 * 1000);
    list.push(now);
    muteCounts[userId] = list;
    saveMuteCounts();
}

// 统一写入禁言并通知在线目标（供管理端与小黑复用）
function setUserMute(userId, hours, reason, operatorName) {
    const until = Date.now() + Math.round(hours * 3600 * 1000);
    const muteInfo = {
        reason: reason,
        until: until,
        mutedAt: Date.now(),
        mutedBy: operatorName || '系统'
    };
    mutedUsers.set(userId, muteInfo);
    saveMutes();

    const targetWs = getClientById(userId);
    if (targetWs) {
        sendMessage(targetWs, {
            type: 'mute_status',
            data: { muted: true, until: until, reason: reason }
        });
        sendSystemMessage(targetWs, `您已被禁言，原因：${reason}，解除时间：${formatUntil(until)}`);
    }
    return muteInfo;
}

function setUserUnmute(userId) {
    mutedUsers.delete(userId);
    saveMutes();
    const targetWs = getClientById(userId);
    if (targetWs) {
        sendMessage(targetWs, { type: 'mute_status', data: { muted: false } });
        sendSystemMessage(targetWs, '您的禁言已解除，现在可以正常发言了');
    }
}

// 按 id / 用户名 / 昵称解析用户（含在线访客），供小黑指令使用
function resolveUserForModeration(identifier) {
    if (!identifier) return null;
    const raw = String(identifier).trim().replace(/^@/, '');
    if (!raw) return null;

    const byId = findUserById(raw);
    if (byId) return byId;

    for (const [username, userInfo] of users) {
        if (username === raw || userInfo.nickname === raw) {
            return { username, userInfo };
        }
    }

    for (const ws of onlineUsers.values()) {
        const d = ws.clientData || {};
        if (d.id === raw || d.username === raw || d.nickname === raw) {
            return {
                username: d.username || d.nickname || raw,
                userInfo: {
                    id: d.id,
                    username: d.username,
                    nickname: d.nickname || d.username || '访客',
                    isAdmin: d.isAdmin === true,
                    isSuperAdmin: d.isSuperAdmin === true
                }
            };
        }
    }
    return null;
}

function userDisplayName(found) {
    return (found && found.userInfo && (found.userInfo.nickname || found.userInfo.username)) || '该用户';
}

// 小黑自动禁言：默认按升级规则决定时长
function aiMuteUserByIdentifier(identifier, opts = {}) {
    const found = resolveUserForModeration(identifier);
    if (!found) return { success: false, message: `没找到用户「${identifier}」` };
    const info = found.userInfo;
    if (isSuperAdmin(info)) return { success: false, message: '不能禁言站长账号' };
    if (info.isAdmin) return { success: false, message: '不能禁言管理员账号' };

    const hours = Number(opts.hours) > 0
        ? Math.min(Number(opts.hours), 168)
        : nextMuteHours(info.id);
    const reason = String(opts.reason || '违反聊天室规定').slice(0, 50);
    const muteInfo = setUserMute(info.id, hours, reason, '罗小黑');
    recordMute(info.id);
    return {
        success: true,
        userId: info.id,
        nickname: userDisplayName(found),
        hours: hours,
        until: muteInfo.until,
        message: `${userDisplayName(found)} 已被禁言 ${hours >= 24 ? (hours / 24) + ' 天' : hours + ' 小时'}（原因：${reason}）`
    };
}

function aiUnmuteUserByIdentifier(identifier) {
    const found = resolveUserForModeration(identifier);
    if (!found) return { success: false, message: `没找到用户「${identifier}」` };
    if (!getActiveMute(found.userInfo.id)) {
        return { success: false, message: `${userDisplayName(found)} 当前没有被禁言` };
    }
    setUserUnmute(found.userInfo.id);
    return { success: true, userId: found.userInfo.id, nickname: userDisplayName(found), message: `已解除 ${userDisplayName(found)} 的禁言` };
}

function aiGetMuteInfoByIdentifier(identifier) {
    const found = resolveUserForModeration(identifier);
    if (!found) return { success: false, message: `没找到用户「${identifier}」` };
    const m = getActiveMute(found.userInfo.id);
    if (!m) return { success: true, muted: false, message: `${userDisplayName(found)} 当前没有被禁言` };
    return {
        success: true,
        muted: true,
        nickname: userDisplayName(found),
        until: m.until,
        reason: m.reason,
        message: `${userDisplayName(found)} 正被禁言，原因：${m.reason}，解除时间：${formatUntil(m.until)}`
    };
}


const rateLimit = new Map();
// 60 次/分钟太低：登录页的验证码轮询 + 正常连发消息很容易撑满，
// 撑满后聊天消息会被静默丢弃（表现为「发了没反应」），放宽到 200。
const MAX_REQUESTS_PER_MINUTE = 200;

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

// 论坛正文（HTML）过滤：保留安全的 <img>，避免 sanitizeInput 把图片整段删除。
const SAFE_FORUM_IMG_SRC = /^(https?:\/\/|\/xiaoheiwo\/chat\/uploads\/|\/xiaoheiwo\/fan\/uploads\/)/i;
function sanitizeForumContent(input) {
    if (!input || typeof input !== 'string') return input;
    let out = input
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe[^>]*>[\s\S]*?<\/iframe>/gi, '')
        .replace(/<svg[^>]*>[\s\S]*?<\/svg>/gi, '')
        .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(javascript|vbscript):/gi, '');

    out = out.replace(/<img\b[^>]*>/gi, (tag) => {
        const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const src = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || '') : '';
        if (!SAFE_FORUM_IMG_SRC.test(src)) return '';
        const altMatch = tag.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const alt = altMatch ? (altMatch[1] || altMatch[2] || '') : '';
        return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" referrerpolicy="no-referrer">`;
    });

    return out.trim();
}

// 图片 data URL 校验：客户端发送的图片消息内容必须是 data:image/...;base64,...
// 或 http(s) 图片地址。图片内容不做 sanitize（会删掉 data: 前缀）与截断（会破坏 base64）。
const IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;
function isSafeImageContent(raw) {
    if (!raw || typeof raw !== 'string') return false;
    return IMAGE_DATA_URL_RE.test(raw) || /^https?:\/\/[^\s<>"']+$/i.test(raw);
}

// 聊天图片落盘：商汤多模态只接受可下载的 HTTP(S) 图片地址，不接受 base64 / data URL。
// 同时把消息里的巨量 base64 换成短 URL，避免历史文件膨胀与重复推送。
const CHAT_IMG_DIR = path.join(__dirname, 'uploads', 'ai');
const CHAT_IMG_URL_BASE = process.env.CHAT_IMG_URL_BASE || 'https://xiaoheiwo.cn/xiaoheiwo/chat/uploads/ai/';
const CHAT_IMG_TTL_MS = 90 * 24 * 3600 * 1000;
let lastChatImgCleanup = 0;

function cleanupChatImages() {
    const now = Date.now();
    if (now - lastChatImgCleanup < 3600 * 1000) return;
    lastChatImgCleanup = now;
    fs.readdir(CHAT_IMG_DIR, (err, files) => {
        if (err || !files) return;
        files.forEach((f) => {
            const fp = path.join(CHAT_IMG_DIR, f);
            fs.stat(fp, (e, st) => {
                if (!e && st && now - st.mtimeMs > CHAT_IMG_TTL_MS) fs.unlink(fp, () => {});
            });
        });
    });
}

// 近期图片缓存：消息广播后 content 被替换成短 URL，但引用该消息时仍需原始 base64
// 交给多模态模型，这里按 URL 反查（1 小时过期）。
const chatImageDataCache = new Map();
const CHAT_IMG_CACHE_TTL = 3600 * 1000;
function rememberChatImage(url, dataUrl) {
    if (!url || !dataUrl) return;
    chatImageDataCache.set(url, { dataUrl, exp: Date.now() + CHAT_IMG_CACHE_TTL });
    if (chatImageDataCache.size > 200) {
        const now = Date.now();
        for (const [k, v] of chatImageDataCache) {
            if (v.exp < now) chatImageDataCache.delete(k);
        }
        while (chatImageDataCache.size > 200) {
            chatImageDataCache.delete(chatImageDataCache.keys().next().value);
        }
    }
}
function getChatImageDataUrl(url) {
    const item = chatImageDataCache.get(url);
    if (!item) return null;
    if (item.exp < Date.now()) {
        chatImageDataCache.delete(url);
        return null;
    }
    return item.dataUrl;
}

// 把 data:image/... 存入本地并返回公网 URL；已是 http(s) 地址则原样返回
function storeChatImage(raw) {
    if (!raw || typeof raw !== 'string') return null;
    if (/^https?:\/\//i.test(raw)) return { url: raw, mime: '' };
    const m = raw.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) return null;
    const mime = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    try {
        const buf = Buffer.from(m[2], 'base64');
        if (!buf.length || buf.length > 8 * 1024 * 1024) return null;
        const hash = crypto.createHash('sha1').update(buf).digest('hex');
        const ext = mime === 'jpeg' ? 'jpg' : mime;
        const filename = hash + '.' + ext;
        const filePath = path.join(CHAT_IMG_DIR, filename);
        fs.mkdirSync(CHAT_IMG_DIR, { recursive: true });
        if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, buf);
        const url = CHAT_IMG_URL_BASE + filename;
        rememberChatImage(url, raw);
        cleanupChatImages();
        return { url, mime: 'image/' + mime };
    } catch (e) {
        console.error('[图片] 落盘失败:', e.message);
        return null;
    }
}

// AI 识图：模型（商汤）只接受 data URL 或可公网下载的图片地址，本站图片地址它下载不到，
// 因此优先给原始 base64 data URL；引用旧图时用缓存还原。base64 绝不截断（截断即坏图）。
const AI_IMG_MAX_CHARS = 1200000; // 实测模型可接受约 1.2M 字符的 base64
function extractImageForAI(raw) {
    if (!raw || typeof raw !== 'string') return null;
    if (/^https?:\/\//i.test(raw)) {
        const cached = getChatImageDataUrl(raw);
        if (cached) return extractImageForAI(cached);
        // 缓存已过期：若命中本站图片目录，从磁盘读回，保证引用历史图片时 AI 仍能识图
        if (raw.startsWith(CHAT_IMG_URL_BASE)) {
            const filename = raw.slice(CHAT_IMG_URL_BASE.length).split(/[?#]/)[0];
            if (/^[a-f0-9]{40}\.(png|jpe?g|gif|webp)$/i.test(filename)) {
                try {
                    const buf = fs.readFileSync(path.join(CHAT_IMG_DIR, filename));
                    if (buf.length && buf.length <= 8 * 1024 * 1024) {
                        const ext = path.extname(filename).slice(1).toLowerCase();
                        const mime = ext === 'jpg' ? 'jpeg' : ext;
                        return { mime: 'image/' + mime, url: 'data:image/' + mime + ';base64,' + buf.toString('base64') };
                    }
                } catch (e) { /* 文件不存在则忽略 */ }
            }
        }
        return null;
    }
    const m = raw.match(/^data:image\/(png|jpeg|jpg|gif|webp);base64,([A-Za-z0-9+/=]+)$/i);
    if (!m) return null;
    if (m[2].length > AI_IMG_MAX_CHARS) return null;
    const mime = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
    return { mime: 'image/' + mime, url: 'data:image/' + mime + ';base64,' + m[2] };
}

// 引用消息快照：仅保留摘要字段并做安全清理，避免注入
// 图片引用保留缩略图地址（微信风格），其他客户端据此渲染缩略图；原始 base64 落盘后换成短 URL。
function buildReplyTo(rawReplyTo) {
    if (!rawReplyTo || typeof rawReplyTo !== 'object') return null;
    const type = String(rawReplyTo.type || 'text').slice(0, 20);
    const rawContent = String(rawReplyTo.content || '');
    const isImage = type === 'image' || /^data:image\//i.test(rawContent);
    let content;
    if (isImage) {
        const stored = storeChatImage(rawContent);
        content = stored ? stored.url : '[图片]';
    } else {
        content = truncateInput(sanitizeInput(rawContent), 200);
    }
    return {
        id: String(rawReplyTo.id || '').slice(0, 100),
        senderName: sanitizeInput(String(rawReplyTo.senderName || '')).slice(0, 50),
        content: content,
        type: isImage ? 'image' : type
    };
}

// 引用消息快照（供 AI 使用）：图片引用会把原图 base64 一并带给多模态模型，
// 让罗小黑既能看到当前图，也能看到「正在回复的那张图」。
function buildQuoteForAI(rawReplyTo) {
    if (!rawReplyTo || typeof rawReplyTo !== 'object') return null;
    const type = String(rawReplyTo.type || 'text').slice(0, 20);
    const rawContent = String(rawReplyTo.content || '');
    const isImage = type === 'image' || /^data:image\//i.test(rawContent);
    const out = {
        senderName: sanitizeInput(String(rawReplyTo.senderName || '')).slice(0, 50),
        type: isImage ? 'image' : type,
        content: isImage ? '[图片]' : truncateInput(sanitizeInput(rawContent), 200),
        image: null,
        imageMime: null
    };
    if (isImage) {
        const img = extractImageForAI(rawContent);
        if (img) {
            out.image = img.url;
            out.imageMime = img.mime;
        }
    }
    return out;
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

// 更新日志：管理员通过 admin_send_changelog 发布，forum_data 下发给所有端
const changelogs = [
    {
        id: 'log_20261101',
        version: '2026.11.01',
        items: ['论坛新增动态广场、关注流与个人主页', '帖子支持置顶、加精、锁定与搜索'],
        sender: 'system',
        timestamp: 1761955200000
    },
    {
        id: 'log_20261107',
        version: '2026.11.07',
        items: [
            '论坛侧栏升级：板块、消息与反馈、站内、管理分组导航',
            '公告改为帖子顶部公告条，支持「换一换」与手动关闭',
            '实心按钮统一改为绿色描边风格',
            '新增综合频道贴边入口与论坛内聊天小窗'
        ],
        sender: 'system',
        timestamp: 1762473600000
    }
];

const friendships = new Map();

// 单向关注系统：Map<userId, Set<targetUserId>>
const followings = new Map();
// 活动记录：Map<userId, Array<{type, target, timestamp}>>
const userActivities = new Map();

const privateMessageHistory = new Map();

const MAX_HISTORY_MESSAGES = 500;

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

// 与通行证进程共享 users.json：保存时做三方合并，避免两个进程互相覆盖
let lastDiskUsersSnapshot = new Map();

function setDiskSnapshot(list) {
    lastDiskUsersSnapshot = new Map();
    for (const u of list) {
        if (u && u.id !== undefined) lastDiskUsersSnapshot.set(String(u.id), u);
    }
}

function readDiskUsersArray() {
    try {
        if (!fs.existsSync(usersDataFile)) return [];
        const parsed = JSON.parse(fs.readFileSync(usersDataFile, 'utf8'));
        if (Array.isArray(parsed)) return parsed;
        if (parsed && typeof parsed === 'object') return Object.values(parsed);
    } catch (err) {
        console.error('读取磁盘用户数据失败:', err.message);
    }
    return [];
}

// 通行证侧新建的账号可能尚未进入聊天室内存：按用户名从磁盘加载
function loadUserFromDisk(username) {
    if (!username) return null;
    const du = readDiskUsersArray().find(u => u && u.username === username);
    if (!du) return null;
    users.set(du.username, du);
    friendships.set(du.id, friendships.get(du.id) || new Set());
    followings.set(du.id, followings.get(du.id) || new Set());
    userActivities.set(du.id, userActivities.get(du.id) || []);
    return du;
}

// 按用户名查找账号：先精确匹配，再忽略大小写（Toy 注册可能含大写字母，登录时可能输成小写）
function findUserByUsername(username) {
    if (!username) return null;
    const key = String(username).trim();
    if (!key) return null;
    const exact = users.get(key) || loadUserFromDisk(key);
    if (exact) return exact;
    const lower = key.toLowerCase();
    for (const u of users.values()) {
        if (u && u.username && String(u.username).toLowerCase() === lower) return u;
    }
    const du = readDiskUsersArray().find(u => u && u.username && String(u.username).toLowerCase() === lower);
    if (du) {
        users.set(du.username, du);
        friendships.set(du.id, friendships.get(du.id) || new Set());
        followings.set(du.id, followings.get(du.id) || new Set());
        userActivities.set(du.id, userActivities.get(du.id) || []);
        return du;
    }
    return null;
}

// 登录前刷新通行证侧可能修改过的关键字段（密码/封禁/邮箱）
function refreshSharedAuthFields(userInfo) {
    if (!userInfo) return;
    const diskUser = readDiskUsersArray().find(u => u && (String(u.id) === String(userInfo.id) || u.username === userInfo.username));
    if (!diskUser) return;
    if (diskUser.password !== undefined) {
        userInfo.password = diskUser.password;
        userInfo.passwordHashed = diskUser.passwordHashed;
    }
    if (diskUser.passwordHash !== undefined) userInfo.passwordHash = diskUser.passwordHash;
    if (diskUser.email !== undefined) userInfo.email = diskUser.email;
    if (diskUser.banned !== undefined) userInfo.banned = diskUser.banned;
}

// 封禁判断：聊天室内存封禁 或 通行证后台写入用户记录的 banned
function isUserBanned(userInfo) {
    return !!userInfo && (bannedUsers.has(userInfo.id) || userInfo.banned === true);
}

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
            // 补齐通行证进程写入、聊天室内存中缺失的账号
            for (const du of readDiskUsersArray()) {
                if (du && du.username && !users.has(du.username)) {
                    users.set(du.username, du);
                    friendships.set(du.id, friendships.get(du.id) || new Set());
                    followings.set(du.id, followings.get(du.id) || new Set());
                    userActivities.set(du.id, userActivities.get(du.id) || []);
                }
            }
            setDiskSnapshot(readDiskUsersArray());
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
        const diskUsers = readDiskUsersArray();
        const diskById = new Map();
        for (const d of diskUsers) {
            if (d && d.id !== undefined) diskById.set(String(d.id), d);
        }
        const merged = [];
        const seenIds = new Set();
        for (const u of usersArray) {
            const key = String(u.id);
            const d = diskById.get(key);
            seenIds.add(key);
            if (!d) {
                // 磁盘上已不存在：此前存在过说明被通行证后台删除，同步移除内存
                if (lastDiskUsersSnapshot.has(key)) { users.delete(u.username); continue; }
                merged.push(u);
                continue;
            }
            // 三方合并：内存相对上次落盘有变化的字段以内存为准，
            // 未变化的字段以磁盘为准（吸收通行证进程的修改）
            const prev = lastDiskUsersSnapshot.get(key) || {};
            const out = Object.assign({}, d);
            const keys = new Set([...Object.keys(d), ...Object.keys(u)]);
            for (const k of keys) {
                const mem = u[k], old = prev[k];
                const memChanged = JSON.stringify(mem) !== JSON.stringify(old);
                if (memChanged) out[k] = mem;
                else out[k] = d[k] !== undefined ? d[k] : mem;
            }
            merged.push(out);
        }
        // 通行证侧新建、聊天室内存里没有的账号：保留；
        // 但上次快照中存在而内存已无的，视为本进程已删除，不复活
        for (const d of diskUsers) {
            if (!d || d.id === undefined) continue;
            const key = String(d.id);
            if (seenIds.has(key)) continue;
            if (lastDiskUsersSnapshot.has(key)) continue;
            merged.push(d);
        }
        db.write(usersDataFile, merged);
        fs.writeFileSync(usersDataFile, JSON.stringify(merged, null, 2));
        setDiskSnapshot(merged);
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
        // 公告与更新日志：重启后从论坛数据中恢复
        if (Array.isArray(saved.announcements)) {
            announcements.length = 0;
            announcements.push(...saved.announcements);
        }
        if (Array.isArray(saved.changelogs) && saved.changelogs.length > 0) {
            changelogs.length = 0;
            changelogs.push(...saved.changelogs);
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
        // 兼容旧数据：插件发布动态曾因 findUserById 返回包装对象导致 author 缺头像/昵称/ID，按用户名补全
        let authorFixed = 0;
        forumNotes.forEach(n => {
            if (!n || !n.pluginFilename || !n.author) return;
            if (n.authorId && n.author.avatar && n.author.nickname) return;
            const u = findUserByIdentifier(String(n.author.username || n.authorId || ''));
            if (!u) return;
            n.authorId = u.id;
            n.author = {
                id: u.id,
                username: u.username,
                nickname: u.nickname,
                avatar: u.avatar || '',
                title: u.title || '',
                titleColor: u.titleColor || '',
            };
            authorFixed++;
        });
        if (authorFixed) {
            saveForumData();
            console.log(`[Forum] 已修复 ${authorFixed} 条插件动态的头像/昵称`);
        }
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
                workId: t.workId || null,
                workType: t.workType || null,
                workSubMode: t.workSubMode || '',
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
                visibility: n.visibility || 'public',
                pluginFilename: n.pluginFilename || null,
                pluginCard: n.pluginCard || null
            })),
            threadIdCounter: forumThreadIdCounter,
            postIdCounter: forumPostIdCounter,
            noteIdCounter: forumNoteIdCounter,
            announcements: announcements.slice(),
            changelogs: changelogs.slice()
        };
        fs.writeFileSync(forumDataFile, JSON.stringify(serializable, null, 2));
        db.write(forumDataFile, serializable);
    } catch (err) {
        console.error('保存论坛数据失败:', err);
    }
}

// ===== 论坛站点侧栏：签到与站点数据（P0）=====
const CHECKIN_DEFAULT_RULES = { enabled: true, basePoints: 3, streakBonus: 1, maxStreakBonus: 10 };
let checkinStore = { rules: Object.assign({}, CHECKIN_DEFAULT_RULES), users: {} };
// 今日在线峰值：进程内按自然日统计（重启后从当日重新累计）
let onlinePeakState = { date: '', peak: 0 };

// 统一用北京时间做「今天」的判定，避免服务器时区不同导致跨天错乱
function getChinaDateKey(ts = Date.now()) {
    const shifted = new Date(ts + 8 * 60 * 60 * 1000);
    return shifted.toISOString().slice(0, 10);
}

function getChinaDayStart(ts = Date.now()) {
    return new Date(getChinaDateKey(ts) + 'T00:00:00+08:00').getTime();
}

function loadCheckinData() {
    try {
        let saved = db.read(checkinsDataFile);
        if (saved === undefined && fs.existsSync(checkinsDataFile)) {
            saved = JSON.parse(fs.readFileSync(checkinsDataFile, 'utf8'));
        }
        if (saved && typeof saved === 'object') {
            checkinStore.rules = Object.assign({}, CHECKIN_DEFAULT_RULES, saved.rules || {});
            checkinStore.users = (saved.users && typeof saved.users === 'object') ? saved.users : {};
        }
        console.log(`[${new Date().toLocaleString()}] 已加载签到数据: ${Object.keys(checkinStore.users).length} 位成员`);
    } catch (err) {
        console.error('加载签到数据失败:', err.message);
    }
}

function saveCheckinData() {
    try {
        const payload = { rules: checkinStore.rules, users: checkinStore.users };
        fs.writeFileSync(checkinsDataFile, JSON.stringify(payload, null, 2));
        db.write(checkinsDataFile, payload);
    } catch (err) {
        console.error('保存签到数据失败:', err.message);
    }
}

function getCheckinRecord(userId) {
    const key = String(userId || '');
    if (!key) return null;
    if (!checkinStore.users[key]) {
        checkinStore.users[key] = { lastDate: '', streak: 0, totalDays: 0, points: 0, ledger: [] };
    }
    return checkinStore.users[key];
}

function calcCheckinPoints(rules, streak) {
    const base = Math.max(0, Number(rules.basePoints) || 0);
    const bonus = Math.max(0, Number(rules.streakBonus) || 0);
    const cap = Math.max(0, Number(rules.maxStreakBonus) || 0);
    return base + Math.min(Math.max(streak - 1, 0), cap) * bonus;
}

// ===== 签到核心逻辑（WebSocket 指令与 HTTP 客户端接口共用）=====
// 执行一次签到，返回 { success, alreadyChecked?, gained?, streak?, totalDays?, balance?, message }
function performCheckin(userId) {
    const rules = checkinStore.rules;
    if (rules.enabled === false) {
        return { success: false, message: '签到功能暂未开放' };
    }
    if (!userId) {
        return { success: false, message: '请先登录后再签到' };
    }
    const today = getChinaDateKey();
    const rec = getCheckinRecord(userId);
    if (rec.lastDate === today) {
        return { success: false, alreadyChecked: true, message: '今天已经签过啦' };
    }
    const yesterday = getChinaDateKey(Date.now() - 24 * 60 * 60 * 1000);
    const streak = rec.lastDate === yesterday ? (rec.streak || 0) + 1 : 1;
    const gained = calcCheckinPoints(rules, streak);
    rec.lastDate = today;
    rec.streak = streak;
    rec.totalDays = (rec.totalDays || 0) + 1;
    rec.points = (rec.points || 0) + gained;
    rec.ledger = (rec.ledger || []).concat([{ date: today, points: gained, streak: streak, at: Date.now() }]).slice(-60);
    saveCheckinData();
    return {
        success: true,
        gained: gained,
        streak: streak,
        totalDays: rec.totalDays,
        balance: rec.points,
        message: `签到成功，+${gained} 积分`
    };
}

// 签到状态快照（只读）
function getCheckinState(userId) {
    const rules = checkinStore.rules;
    const rec = userId ? getCheckinRecord(userId) : null;
    const today = getChinaDateKey();
    return {
        enabled: rules.enabled !== false,
        points: Math.max(0, Number(rules.basePoints) || 0),
        streakBonus: Math.max(0, Number(rules.streakBonus) || 0),
        maxStreakBonus: Math.max(0, Number(rules.maxStreakBonus) || 0),
        today: today,
        checkedToday: !!(rec && rec.lastDate === today),
        streak: rec ? (rec.streak || 0) : 0,
        totalDays: rec ? (rec.totalDays || 0) : 0,
        balance: rec ? (rec.points || 0) : 0,
        lastDate: rec ? (rec.lastDate || '') : '',
        ledger: rec ? (rec.ledger || []).slice().reverse().slice(0, 30) : []
    };
}

// 站点侧栏聚合：一次算完，随 forum_data 下发，前端不再额外请求
function buildForumSidebarData(userId) {
    const today = getChinaDateKey();
    const dayStart = getChinaDayStart();

    const userList = Array.from(users.values()).filter(u => u && u.username);
    const usersToday = userList.filter(u => (u.joinedAt || 0) >= dayStart).length;

    let posts = 0;
    let postsToday = 0;
    let threadsToday = 0;
    forumThreads.forEach(t => {
        if ((t.createdAt || 0) >= dayStart) threadsToday++;
        const list = t.posts || [];
        posts += list.length;
        list.forEach(p => {
            if ((p.createdAt || 0) >= dayStart) postsToday++;
        });
    });

    const online = getDistinctOnlineUserCount();
    if (onlinePeakState.date !== today) {
        onlinePeakState = { date: today, peak: online };
    } else if (online > onlinePeakState.peak) {
        onlinePeakState.peak = online;
    }

    const latestUsers = userList
        .slice()
        .sort((a, b) => (b.joinedAt || 0) - (a.joinedAt || 0))
        .slice(0, 8)
        .map(u => ({
            id: u.id,
            username: u.username,
            nickname: u.nickname || u.username,
            avatar: u.avatar || '',
            joinedAt: u.joinedAt || 0
        }));

    const rules = checkinStore.rules;
    const rec = userId ? getCheckinRecord(userId) : null;
    return {
        stats: {
            users: users.size,
            usersToday: usersToday,
            threads: forumThreads.length,
            threadsToday: threadsToday,
            posts: posts,
            postsToday: postsToday,
            online: online,
            onlinePeak: onlinePeakState.peak
        },
        latestUsers: latestUsers,
        activeMembers: buildActiveMembers(5),
        links: getApprovedFriendLinks(6),
        about: {
            title: siteConfigStore.about.title,
            desc: siteConfigStore.about.desc,
            docsUrl: siteConfigStore.about.docsUrl,
            docsLabel: siteConfigStore.about.docsLabel
        },
        modules: {
            checkin: siteConfigStore.modules.checkin !== false,
            activeMembers: siteConfigStore.modules.activeMembers !== false,
            friendLinks: siteConfigStore.modules.friendLinks !== false
        },
        checkin: {
            enabled: rules.enabled !== false,
            points: Math.max(0, Number(rules.basePoints) || 0),
            streakBonus: Math.max(0, Number(rules.streakBonus) || 0),
            today: today,
            checkedToday: !!(rec && rec.lastDate === today),
            streak: rec ? (rec.streak || 0) : 0,
            totalDays: rec ? (rec.totalDays || 0) : 0,
            balance: rec ? (rec.points || 0) : 0,
            lastDate: rec ? (rec.lastDate || '') : ''
        }
    };
}

let friendLinkStore = { links: [] };

function loadFriendLinksData() {
    try {
        let saved = db.read(friendLinksDataFile);
        if (saved === undefined && fs.existsSync(friendLinksDataFile)) {
            saved = JSON.parse(fs.readFileSync(friendLinksDataFile, 'utf8'));
        }
        if (saved && Array.isArray(saved.links)) {
            friendLinkStore.links = saved.links.filter(l => l && l.id && l.url);
        }
        console.log(`[${new Date().toLocaleString()}] 已加载友情链接: ${friendLinkStore.links.length} 条`);
    } catch (err) {
        console.error('加载友情链接失败:', err.message);
    }
}

function saveFriendLinksData() {
    try {
        const payload = { links: friendLinkStore.links };
        fs.writeFileSync(friendLinksDataFile, JSON.stringify(payload, null, 2));
        db.write(friendLinksDataFile, payload);
    } catch (err) {
        console.error('保存友情链接失败:', err.message);
    }
}

function getApprovedFriendLinks(limit) {
    const list = friendLinkStore.links
        .filter(l => l && l.status === 'approved')
        .sort((a, b) => (a.sort || 0) - (b.sort || 0) || (a.createdAt || 0) - (b.createdAt || 0));
    return typeof limit === 'number' ? list.slice(0, limit) : list;
}

// 本周（北京时间周一 00:00 起）活跃成员：发帖 ×3 + 回复 ×1
function getChinaWeekStart(ts = Date.now()) {
    const shifted = new Date(ts + 8 * 60 * 60 * 1000);
    const dow = shifted.getUTCDay(); // 0=周日
    const diff = (dow + 6) % 7;
    const dayStartShifted = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - diff * 86400000;
    return dayStartShifted - 8 * 60 * 60 * 1000;
}

function buildActiveMembers(limit = 5) {
    const weekStart = getChinaWeekStart();
    const map = new Map();
    const bump = (author, field) => {
        if (!author || !author.id) return;
        const key = String(author.id);
        let item = map.get(key);
        if (!item) {
            item = {
                id: author.id,
                username: author.username || '',
                nickname: author.nickname || author.username || '匿名',
                avatar: author.avatar || '',
                threads: 0,
                posts: 0,
                points: 0
            };
            map.set(key, item);
        }
        item[field] += 1;
    };
    forumThreads.forEach(t => {
        if ((t.createdAt || 0) >= weekStart) bump(t.author, 'threads');
        (t.posts || []).forEach(p => {
            if ((p.createdAt || 0) >= weekStart) bump(p.author, 'posts');
        });
    });
    return Array.from(map.values())
        .map(i => Object.assign({}, i, { points: i.threads * 3 + i.posts }))
        .sort((a, b) => b.points - a.points || b.threads - a.threads || b.posts - a.posts)
        .slice(0, limit);
}

function handleGetFriendLinks(ws) {
    sendMessage(ws, {
        type: 'friend_links',
        data: { links: getApprovedFriendLinks(), timestamp: Date.now() }
    });
}

function handleApplyFriendLink(ws, data) {
    const fail = (message) => sendMessage(ws, {
        type: 'friend_link_applied',
        data: { success: false, message: message, timestamp: Date.now() }
    });
    if (!ws.clientData || !ws.clientData.isAuthenticated) return fail('请先登录后再提交友链申请');
    const name = String((data && data.name) || '').trim().slice(0, 24);
    const url = String((data && data.url) || '').trim();
    const desc = String((data && data.desc) || '').trim().slice(0, 60);
    if (name.length < 2) return fail('请填写站点名称（至少 2 个字）');
    if (!/^https?:\/\/[^\s]+$/i.test(url)) return fail('请填写以 http:// 或 https:// 开头的完整链接');
    if (url.length > 200) return fail('链接过长');
    if (friendLinkStore.links.some(l => l.url === url && (l.status === 'pending' || l.status === 'approved'))) {
        return fail('该站点已在列表或审核中');
    }
    const minePending = friendLinkStore.links.filter(l => l.status === 'pending' && String(l.applicantId) === String(ws.clientData.id)).length;
    if (minePending >= 2) return fail('你还有待审核的申请，请等待处理');
    friendLinkStore.links.push({
        id: 'fl_' + Date.now(),
        name: name,
        url: url,
        desc: desc,
        status: 'pending',
        applicantId: ws.clientData.id,
        applicantName: ws.clientData.nickname || ws.clientData.username || '',
        createdAt: Date.now(),
        reviewedAt: null,
        sort: 0
    });
    saveFriendLinksData();
    sendMessage(ws, {
        type: 'friend_link_applied',
        data: { success: true, message: '申请已提交，等待审核', timestamp: Date.now() }
    });
}

function handleAdminGetFriendLinks(ws) {
    if (!isAdmin(ws)) {
        sendMessage(ws, { type: 'admin_friend_links', data: { success: false, message: '无权限' } });
        return;
    }
    const links = friendLinkStore.links.slice().sort((a, b) => {
        if (a.status !== b.status) {
            if (a.status === 'pending') return -1;
            if (b.status === 'pending') return 1;
        }
        return (b.createdAt || 0) - (a.createdAt || 0);
    });
    sendMessage(ws, {
        type: 'admin_friend_links',
        data: { success: true, links: links, timestamp: Date.now() }
    });
}

function handleAdminReviewFriendLink(ws, data) {
    if (!isAdmin(ws)) return;
    const id = String((data && data.id) || '');
    const action = String((data && data.action) || '');
    const link = friendLinkStore.links.find(l => String(l.id) === id);
    if (!link) {
        sendMessage(ws, { type: 'admin_friend_link_result', data: { success: false, message: '记录不存在' } });
        return;
    }
    if (action === 'approve') {
        link.status = 'approved';
    } else if (action === 'reject') {
        link.status = 'rejected';
    } else if (action === 'delete') {
        friendLinkStore.links = friendLinkStore.links.filter(l => String(l.id) !== id);
    } else {
        sendMessage(ws, { type: 'admin_friend_link_result', data: { success: false, message: '未知操作' } });
        return;
    }
    link.reviewedAt = Date.now();
    saveFriendLinksData();
    sendMessage(ws, {
        type: 'admin_friend_link_result',
        data: { success: true, message: action === 'approve' ? '已通过' : (action === 'reject' ? '已拒绝' : '已删除'), timestamp: Date.now() }
    });
    handleAdminGetFriendLinks(ws);
}

const SITE_CONFIG_DEFAULT = {
    about: {
        title: '关于本站',
        desc: '小黑窝是罗小黑爱好者的交流社区，聊天、论坛、同人一应俱全。',
        docsUrl: '',
        docsLabel: '站点文档'
    },
    modules: {
        checkin: true,
        activeMembers: true,
        friendLinks: true
    }
};
let siteConfigStore = JSON.parse(JSON.stringify(SITE_CONFIG_DEFAULT));

function loadSiteConfigData() {
    try {
        let saved = db.read(siteConfigDataFile);
        if (saved === undefined && fs.existsSync(siteConfigDataFile)) {
            saved = JSON.parse(fs.readFileSync(siteConfigDataFile, 'utf8'));
        }
        if (saved && typeof saved === 'object') {
            siteConfigStore.about = Object.assign({}, SITE_CONFIG_DEFAULT.about, saved.about || {});
            siteConfigStore.modules = Object.assign({}, SITE_CONFIG_DEFAULT.modules, saved.modules || {});
        }
        console.log(`[${new Date().toLocaleString()}] 已加载站点配置`);
    } catch (err) {
        console.error('加载站点配置失败:', err.message);
    }
}

function saveSiteConfigData() {
    try {
        const payload = { about: siteConfigStore.about, modules: siteConfigStore.modules };
        fs.writeFileSync(siteConfigDataFile, JSON.stringify(payload, null, 2));
        db.write(siteConfigDataFile, payload);
    } catch (err) {
        console.error('保存站点配置失败:', err.message);
    }
}

// 后台数据看板：站点规模、今日与本周增量、活跃成员
function buildAdminSiteStats() {
    const dayStart = getChinaDayStart();
    const weekStart = getChinaWeekStart();
    const userList = Array.from(users.values()).filter(u => u && u.username);
    let posts = 0, postsToday = 0, postsWeek = 0, threadsToday = 0, threadsWeek = 0;
    forumThreads.forEach(t => {
        const ta = t.createdAt || 0;
        if (ta >= dayStart) threadsToday++;
        if (ta >= weekStart) threadsWeek++;
        (t.posts || []).forEach(p => {
            const pa = p.createdAt || 0;
            posts++;
            if (pa >= dayStart) postsToday++;
            if (pa >= weekStart) postsWeek++;
        });
    });
    return {
        users: users.size,
        usersToday: userList.filter(u => (u.joinedAt || 0) >= dayStart).length,
        usersWeek: userList.filter(u => (u.joinedAt || 0) >= weekStart).length,
        threads: forumThreads.length,
        threadsToday: threadsToday,
        threadsWeek: threadsWeek,
        posts: posts,
        postsToday: postsToday,
        postsWeek: postsWeek,
        online: getDistinctOnlineUserCount(),
        onlinePeak: onlinePeakState.peak,
        activeMembers: buildActiveMembers(5),
        links: {
            total: friendLinkStore.links.length,
            pending: friendLinkStore.links.filter(l => l.status === 'pending').length,
            approved: friendLinkStore.links.filter(l => l.status === 'approved').length
        }
    };
}

function handleAdminGetSiteConfig(ws) {
    if (!isAdmin(ws)) {
        sendMessage(ws, { type: 'admin_site_config', data: { success: false, message: '无权限' } });
        return;
    }
    sendMessage(ws, {
        type: 'admin_site_config',
        data: { success: true, config: siteConfigStore, checkinRules: checkinStore.rules, stats: buildAdminSiteStats(), timestamp: Date.now() }
    });
}

function handleAdminSaveSiteConfig(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, { type: 'admin_site_config_result', data: { success: false, message: '无权限' } });
        return;
    }
    const payload = data || {};
    if (payload.about && typeof payload.about === 'object') {
        const about = payload.about;
        if (typeof about.title === 'string') siteConfigStore.about.title = about.title.trim().slice(0, 20) || SITE_CONFIG_DEFAULT.about.title;
        if (typeof about.desc === 'string') siteConfigStore.about.desc = about.desc.trim().slice(0, 120) || SITE_CONFIG_DEFAULT.about.desc;
        if (typeof about.docsUrl === 'string') {
            const url = about.docsUrl.trim();
            siteConfigStore.about.docsUrl = !url || /^https?:\/\/[^\s]+$/i.test(url) ? url.slice(0, 300) : siteConfigStore.about.docsUrl;
        }
        if (typeof about.docsLabel === 'string') siteConfigStore.about.docsLabel = about.docsLabel.trim().slice(0, 20) || SITE_CONFIG_DEFAULT.about.docsLabel;
    }
    if (payload.modules && typeof payload.modules === 'object') {
        ['checkin', 'activeMembers', 'friendLinks'].forEach(k => {
            if (typeof payload.modules[k] === 'boolean') siteConfigStore.modules[k] = payload.modules[k];
        });
    }
    if (payload.checkinRules && typeof payload.checkinRules === 'object') {
        const r = payload.checkinRules;
        if (typeof r.enabled === 'boolean') checkinStore.rules.enabled = r.enabled;
        if (r.basePoints !== undefined) checkinStore.rules.basePoints = Math.min(Math.max(Number(r.basePoints) || 0, 0), 100);
        if (r.streakBonus !== undefined) checkinStore.rules.streakBonus = Math.min(Math.max(Number(r.streakBonus) || 0, 0), 100);
        if (r.maxStreakBonus !== undefined) checkinStore.rules.maxStreakBonus = Math.min(Math.max(Number(r.maxStreakBonus) || 0, 0), 100);
        saveCheckinData();
    }
    saveSiteConfigData();
    sendMessage(ws, {
        type: 'admin_site_config_result',
        data: { success: true, message: '站点配置已保存', timestamp: Date.now() }
    });
    sendMessage(ws, {
        type: 'admin_site_config',
        data: { success: true, config: siteConfigStore, checkinRules: checkinStore.rules, stats: buildAdminSiteStats(), timestamp: Date.now() }
    });
}

const hasSavedData = loadUsersData();
loadRoomsData();
loadForumData();

// 修正创作板块旧的“技术分享”命名
{
    const techShareBoard = forumBoards.find(b => b && b.id === 'tech_share');
    if (techShareBoard && (techShareBoard.name !== '创作' || techShareBoard.description !== '画作、小说、漫画创作分享')) {
        techShareBoard.name = '创作';
        techShareBoard.description = '画作、小说、漫画创作分享';
        saveForumData();
    }
}
loadCheckinData();
loadFriendLinksData();
loadSiteConfigData();
loadMutes();
loadMuteCounts();

// 同人作品与创作板块帖子建立关联（幂等，旧作品自动补建帖子）
ensureFanWorksLinked();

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
    getApprovedFriendLinks, getOnlineUsersInRoom,
    // 签到（WebSocket 指令与 HTTP 客户端接口共用同一套逻辑）
    getCheckinState, performCheckin,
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

// 初始化 Minecraft 桥接（依赖注入，接口见 mc-bridge.js）
mcBridge.init({
    rooms,
    listBoards: () => forumBoards,
    listThreads: () => forumThreads,
    getRoomHistory,
    pushRoomHistory,
    broadcastToRoom,
    notifyChatUnread,
    enrichAuthor,
    sanitizeInput,
    truncateInput,
    getOnlineUsersInRoom,
    getActiveMute,
    findUserByIdentifier,
    handleCreateForumThread,
    handleCreateForumPost,
    serializeThread,
    summarizeThread,
    // MC 聊天图片上传 / 小黑触发复用网页同一套实现
    storeChatImage,
    aiBot,
    countOtherOnlineHumans,
    // 通用 Web ↔ 游戏底层指令通道：结果/事件推送给在线面板
    notifyMcResult: (result) => {
        if (!result || !result.mcUuid) return;
        const target = mcBridge.resolveMcUuidByUsername ? findUsernameByMcUuid(result.mcUuid) : '';
        const payload = { type: 'mc_action_result', data: result };
        console.log(`[MC] 指令结果 ${result.action} ok=${result.ok} -> ${target || '无在线面板'} (${result.error || ''})`);
        let n = 0;
        wss.clients.forEach((client) => {
            if (client.readyState !== WebSocket.OPEN || !client.clientData) return;
            if (target && client.clientData.username !== target) return;
            try { client.send(JSON.stringify(payload)); n++; } catch (e) {}
        });
        return n;
    },
    broadcastMcEvent: (event) => {
        if (!event) return;
        broadcast({ type: 'mc_event', data: event });
    }
});

// mcUuid → 通行证用户名（通知指令结果时定位在线面板连接）
function findUsernameByMcUuid(mcUuid) {
    try {
        const dir = process.env.XHW_PASS_DATA_DIR
            ? path.resolve(process.env.XHW_PASS_DATA_DIR)
            : path.resolve(__dirname, '../../../yaoling-data');
        const bindings = JSON.parse(fs.readFileSync(path.join(dir, 'yaoling-mc-bindings.json'), 'utf-8') || '{}');
        const entry = bindings[String(mcUuid || '').toLowerCase()];
        return entry && entry.username ? entry.username : '';
    } catch (e) {
        return '';
    }
}

// 面板 → 游戏底层：通用指令入队（身份来自已登录的 WebSocket，权限/绑定校验在服务端）
function handleMcAction(ws, data) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        sendError(ws, '请先登录后再使用游戏内功能');
        return;
    }
    data = data && typeof data === 'object' ? data : {};
    const r = mcBridge.enqueueCommand({
        username: ws.clientData.username || ws.clientData.nickname || '',
        action: data.action,
        payload: data.payload,
        requestId: data.requestId
    });
    if (!r.ok) {
        sendMessage(ws, { type: 'mc_action_result', data: Object.assign({ ok: false, error: r.error }, {
            requestId: data.requestId || '', action: data.action || '', timestamp: Date.now()
        }) });
        return;
    }
    sendMessage(ws, { type: 'mc_action_queued', data: { id: r.id, action: data.action, requestId: data.requestId || '' } });
}

if (!hasSavedData && DEFAULT_ADMIN_PASSWORD) {
    // 安全:默认管理员密码以哈希形式存储,禁止明文落盘
    const defaultAdmin = {
        id: 'admin_001',
        username: 'admin',
        nickname: '管理员',
        password: PASSWORD_HASH_PREFIX + hashPassword(DEFAULT_ADMIN_PASSWORD),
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
        password: PASSWORD_HASH_PREFIX + hashPassword(DEFAULT_SUPERADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD),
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

    // Minecraft 桥接 API（/api/mc/*）
    if (req.url.startsWith('/api/mc/')) {
        const mcUrl = new URL(req.url, 'http://localhost');
        mcBridge.handleRequest(req, res, mcUrl, mcUrl.pathname).then(handled => {
            if (!handled) {
                res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: false, error: '未找到匹配的 MC API 路由' }));
            }
        }).catch(e => {
            console.error('[MC] 接口异常:', e.message);
            if (!res.headersSent) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: false, error: e.message }));
            } else {
                res.end();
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
    if (pathname === '/api/fan/admin/chat-history/clear' && req.method === 'POST') { fanAdminClearChatHistory(req, res); return; }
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

    // 论坛反馈中心 API
    if (pathname === '/api/fan/forum/feedback') {
        if (req.method === 'GET') { forumFeedbackList(req, res); return; }
        if (req.method === 'POST') { forumFeedbackCreate(req, res); return; }
    }
    if (parts.length === 6 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'forum' && parts[3] === 'feedback' && parts[4] && parts[5] === 'append' && req.method === 'POST') {
        forumFeedbackAppend(req, res, parts[4]); return;
    }
    if (parts.length === 5 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'forum' && parts[3] === 'feedback' && parts[4] && req.method === 'GET') {
        forumFeedbackDetail(req, res, parts[4]); return;
    }
    if (pathname === '/api/fan/forum/admin/feedback' && req.method === 'GET') { forumFeedbackAdminList(req, res); return; }
    if (parts.length === 6 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'forum' && parts[3] === 'admin' && parts[4] === 'feedback' && parts[5]) {
        if (req.method === 'PATCH' || req.method === 'PUT' || req.method === 'POST') { forumFeedbackAdminUpdate(req, res, parts[5]); return; }
    }

    // 论坛消息中心 API
    if (pathname === '/api/fan/forum/messages' && req.method === 'GET') { forumMessageFeed(req, res); return; }
    if (pathname === '/api/fan/forum/messages/read' && req.method === 'POST') { forumMessagesRead(req, res); return; }
    if (parts.length === 6 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'forum' && parts[3] === 'messages' && parts[4]) {
        if (parts[5] === 'reply' && req.method === 'POST') { forumMessageReply(req, res, parts[4]); return; }
        if (parts[5] === 'click' && req.method === 'POST') { forumMessageClick(req, res, parts[4]); return; }
    }
    if (pathname === '/api/fan/forum/admin/messages') {
        if (req.method === 'GET') { forumAdminMessages(req, res); return; }
        if (req.method === 'POST') { forumAdminMessageCreate(req, res); return; }
    }
    if (parts.length === 6 && parts[0] === 'api' && parts[1] === 'fan' && parts[2] === 'forum' && parts[3] === 'admin' && parts[4] === 'messages' && parts[5]) {
        if (req.method === 'PUT' || req.method === 'PATCH') { forumAdminMessageUpdate(req, res, parts[5]); return; }
        if (req.method === 'DELETE') { forumAdminMessageDelete(req, res, parts[5]); return; }
    }

    if (pathname === '/api/fan/upload' && req.method === 'POST') { fanUpload(req, res); return; }

    if (pathname === '/api/fan/upload-avatar' && req.method === 'POST') { fanAvatarUpload(req, res); return; }

    if (pathname === '/api/fan/upload-cover' && req.method === 'POST') { fanCoverUpload(req, res); return; }

    if (pathname === '/api/fan/import-docx' && req.method === 'POST') { fanImportDocx(req, res); return; }

    if (pathname === '/api/fan/upload-banner' && req.method === 'POST') { fanBannerUpload(req, res); return; }

    // 插件市场 API
    if (pathname === '/api/plugins/upload' && req.method === 'POST') { pluginMarketUpload(req, res); return; }
    // 伴侣服务插件（.mlpack 内的 companion/ 目录）由加载器抽出后发到这里落盘
    if (pathname === '/api/plugins/companion' && req.method === 'POST') { pluginCompanionDeploy(req, res); return; }
    if (pathname === '/api/plugins/companion' && req.method === 'DELETE') { pluginCompanionRemove(req, res); return; }
    if (pathname === '/api/plugins/market' && req.method === 'GET') { pluginMarketList(req, res); return; }
    if (pathname === '/api/fan/bilibili/video' && req.method === 'GET') { biliVideoInfo(req, res); return; }
    if (pathname === '/api/plugins/download-count' && req.method === 'GET') { pluginMarketDownload(req, res); return; }
    // 供 Toy 等静态托管页面跨域读取插件文件（.ctpark/.mlpack 在 Toy 域名下会 404）
    if (pathname === '/api/plugins/file' && req.method === 'GET') { pluginFileServe(req, res); return; }
    // 插件审核：管理员操作（通过/驳回/删除）与作者反馈
    if (pathname === '/api/plugins/audit/action' && req.method === 'POST') { pluginAuditAction(req, res); return; }
    if (pathname === '/api/plugins/audit/feedback' && req.method === 'POST') { pluginAuditFeedback(req, res); return; }
    // 作者下架/删除自己上传的插件
    if (pathname === '/api/plugins/market/remove' && req.method === 'POST') { pluginMarketRemoveOwn(req, res); return; }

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
        const userInfo = findUserByUsername(username);
        if (userInfo) refreshSharedAuthFields(userInfo);
        if (!userInfo || !verifyPassword(password, userInfo.password, userInfo.passwordHashed)) {
            sendJSON(res, 401, { success: false, error: '用户名或密码错误' }); return;
        }
        if (isUserBanned(userInfo)) { sendJSON(res, 403, { success: false, error: '账号已被封禁' }); return; }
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
            if (avatar.startsWith('/chat/uploads/fan/') || avatar.startsWith('/uploads/') || avatar.startsWith('http')) {
                target.avatar = avatar;
            } else {
                target.avatar = avatar.slice(0, 64).replace(/[<>&]/g, '');
            }
        }
        if (typeof banner === 'string') {
            if (banner.length === 0) {
                target.banner = '';
            } else if (banner.startsWith('/chat/uploads/fan/') || banner.startsWith('http')) {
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
    // 封面：画作 / 小说 / 漫画通用
    let uploadedCoverUrl = '';
    if (contentData && contentData.coverBuffer && Buffer.isBuffer(contentData.coverBuffer)) {
        const ext = contentData.coverExt || 'png';
        fs.writeFileSync(path.join(workDir, 'cover.' + ext), contentData.coverBuffer);
        uploadedCoverUrl = `/chat/uploads/fan/${authorId}/${workId}/cover.${ext}`;
    }
    if (type === 'art') {
        if (uploadedCoverUrl) {
            return { coverUrl: uploadedCoverUrl };
        }
        if (contentData && contentData.imageData) {
            const base64Data = contentData.imageData.replace(/^data:image\/\w+;base64,/, '');
            const buffer = Buffer.from(base64Data, 'base64');
            const imgPath = path.join(workDir, 'cover.png');
            fs.writeFileSync(imgPath, buffer);
            return { coverUrl: `/chat/uploads/fan/${authorId}/${workId}/cover.png` };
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

        // 漫画多图成页：把上传的图片按顺序写入作品目录，并记录为 pages
        let savedPages = null;
        if (Array.isArray(contentData.pageImages) && contentData.pageImages.length) {
            savedPages = [];
            contentData.pageImages.forEach((dataUrl, i) => {
                const m = String(dataUrl || '').match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/i);
                if (!m) return;
                const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
                try {
                    const fileName = 'page_' + (i + 1) + '.' + ext;
                    fs.writeFileSync(path.join(workDir, fileName), Buffer.from(m[2], 'base64'));
                    savedPages.push({ imageUrl: `/chat/uploads/fan/${authorId}/${workId}/${fileName}` });
                } catch (e) {
                    console.error('[Fan] 保存漫画页失败:', e.message);
                }
            });
            if (savedPages.length) workJsonData.pages = savedPages;
        }

        if (contentData.attachment !== undefined) workJsonData.attachment = contentData.attachment;
        const workJsonPath = path.join(workDir, 'work.json');
        writeJSONFile(workJsonPath, workJsonData);
        const result = { chapterCount: processedChapters.length, wordCount };
        if (uploadedCoverUrl) result.coverUrl = uploadedCoverUrl;
        if (savedPages && savedPages.length) {
            result.pages = savedPages;
            result.pageCount = savedPages.length;
            result.coverUrl = result.coverUrl || savedPages[0].imageUrl;
        }
        return result;
    }
}

/* ===== 论坛反馈中心 & 消息中心（v2.1） ===== */

const FORUM_FEEDBACK_FILE = path.join(dataDir, 'forum-feedback.json');
const FORUM_MESSAGES_FILE = path.join(dataDir, 'forum-messages.json');
const FEEDBACK_STATUSES = ['pending', 'processing', 'resolved', 'closed'];
const FEEDBACK_STATUS_LABELS = { pending: '未处理', processing: '处理中', resolved: '已处理', closed: '关闭' };
const FEEDBACK_TYPES = ['bug', 'idea', 'content', 'other'];
const MESSAGE_CATEGORIES = ['dm', 'reply', 'at', 'like', 'system', 'official'];

function readFeedbackList() {
    const list = readJSONFile(FORUM_FEEDBACK_FILE, []);
    return Array.isArray(list) ? list : [];
}
function saveFeedbackList(list) {
    writeJSONFile(FORUM_FEEDBACK_FILE, list);
}
function readMessageStore() {
    const data = readJSONFile(FORUM_MESSAGES_FILE, {});
    return {
        official: Array.isArray(data.official) ? data.official : [],
        notifications: Array.isArray(data.notifications) ? data.notifications : [],
        dmRead: (data.dmRead && typeof data.dmRead === 'object') ? data.dmRead : {},
        clicks: (data.clicks && typeof data.clicks === 'object') ? data.clicks : {}
    };
}
function saveMessageStore(store) {
    writeJSONFile(FORUM_MESSAGES_FILE, store);
}
function getForumMember(userId) {
    return userId ? findFanUserById(userId) : null;
}
function isForumAdminId(userId) {
    const u = getForumMember(userId);
    return !!(u && (u.isAdmin || u.isSuperAdmin));
}
function feedbackClientMeta(req) {
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    return {
        ip: fwd || (req.socket && req.socket.remoteAddress) || '',
        ua: truncateInput(String(req.headers['user-agent'] || ''), 300)
    };
}
function publicFeedback(f) {
    return {
        id: f.id,
        type: f.type,
        title: f.title,
        content: f.content,
        attachments: f.attachments || [],
        status: f.status,
        createdAt: f.createdAt,
        updatedAt: f.updatedAt,
        anonymous: !!f.anonymous,
        author: f.anonymous ? null : (f.authorNickname || '用户'),
        processLogs: (f.processLogs || []).map(l => ({
            action: l.action,
            content: l.content,
            operator: (f.anonymous && l.fromUser) ? '' : (l.operator || ''),
            createdAt: l.createdAt,
            fromUser: !!l.fromUser,
            statusFrom: l.statusFrom || null,
            statusTo: l.statusTo || null
        }))
    };
}
function adminFeedback(f) {
    return Object.assign(publicFeedback(f), {
        userId: f.userId || '',
        userName: f.authorNickname || '',
        contact: f.contact || '',
        ip: f.ip || '',
        ua: f.ua || '',
        internalNotes: f.internalNotes || []
    });
}

function forumFeedbackList(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const status = url.searchParams.get('status') || 'all';
        const type = url.searchParams.get('type') || 'all';
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        let list = readFeedbackList();
        const stats = { all: list.length, pending: 0, processing: 0, resolved: 0, closed: 0 };
        list.forEach(f => { if (stats[f.status] !== undefined) stats[f.status]++; });
        if (FEEDBACK_STATUSES.includes(status)) list = list.filter(f => f.status === status);
        if (FEEDBACK_TYPES.includes(type)) list = list.filter(f => f.type === type);
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const result = paginate(list, page, pageSize);
        sendJSON(res, 200, {
            success: true,
            stats,
            items: result.items.map(publicFeedback),
            total: result.total,
            page: result.page,
            totalPages: result.totalPages
        });
    } catch (e) {
        console.error('[Forum Feedback] list error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumFeedbackCreate(req, res) {
    try {
        const body = await parseBody(req);
        const user = getForumMember(body.userId);
        if (!user) { sendJSON(res, 401, { success: false, error: '请先登录后再提交反馈' }); return; }
        const type = FEEDBACK_TYPES.includes(body.type) ? body.type : 'bug';
        const title = truncateInput(sanitizeInput(String(body.title || '')), 60).trim();
        const content = truncateInput(sanitizeInput(String(body.content || '')), 5000).trim();
        if (!title) { sendJSON(res, 400, { success: false, error: '请填写反馈标题（60字以内）' }); return; }
        if (!content) { sendJSON(res, 400, { success: false, error: '请填写反馈描述' }); return; }
        const attachments = Array.isArray(body.attachments)
            ? body.attachments.slice(0, 5).map(a => truncateInput(sanitizeInput(String(a)), 500)).filter(Boolean)
            : [];
        const now = Date.now();
        const meta = feedbackClientMeta(req);
        const item = {
            id: 'fb_' + now + '_' + Math.random().toString(36).slice(2, 9),
            type,
            title,
            content,
            attachments,
            contact: truncateInput(sanitizeInput(String(body.contact || '')), 100),
            anonymous: body.anonymous !== false,
            userId: user.id,
            authorNickname: user.nickname || user.username,
            ip: meta.ip,
            ua: meta.ua,
            status: 'pending',
            createdAt: now,
            updatedAt: now,
            processLogs: [{
                action: '提交反馈',
                content: '反馈已提交，等待处理（未处理）',
                operator: '',
                createdAt: now
            }],
            internalNotes: []
        };
        const list = readFeedbackList();
        list.unshift(item);
        saveFeedbackList(list);
        sendJSON(res, 200, { success: true, item: publicFeedback(item) });
    } catch (e) {
        console.error('[Forum Feedback] create error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function forumFeedbackDetail(req, res, id) {
    try {
        const item = readFeedbackList().find(f => f.id === id);
        if (!item) { sendJSON(res, 404, { success: false, error: '反馈不存在' }); return; }
        const url = new URL(req.url, 'http://localhost');
        const viewerId = url.searchParams.get('viewerId') || '';
        const payload = publicFeedback(item);
        payload.mine = !!(viewerId && item.userId === viewerId);
        sendJSON(res, 200, { success: true, item: payload });
    } catch (e) {
        console.error('[Forum Feedback] detail error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumFeedbackAppend(req, res, id) {
    try {
        const body = await parseBody(req);
        const user = getForumMember(body.userId);
        if (!user) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
        const content = truncateInput(sanitizeInput(String(body.content || '')), 2000).trim();
        if (!content) { sendJSON(res, 400, { success: false, error: '请填写补充说明' }); return; }
        const list = readFeedbackList();
        const item = list.find(f => f.id === id);
        if (!item) { sendJSON(res, 404, { success: false, error: '反馈不存在' }); return; }
        if (item.userId !== user.id) { sendJSON(res, 403, { success: false, error: '只能补充自己的反馈' }); return; }
        if (item.status === 'closed') { sendJSON(res, 400, { success: false, error: '该反馈已关闭，无法补充' }); return; }
        const now = Date.now();
        item.processLogs = item.processLogs || [];
        item.processLogs.push({
            action: '补充说明',
            content,
            operator: user.nickname || user.username,
            createdAt: now,
            fromUser: true
        });
        item.updatedAt = now;
        saveFeedbackList(list);
        sendJSON(res, 200, { success: true, item: publicFeedback(item) });
    } catch (e) {
        console.error('[Forum Feedback] append error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function forumFeedbackAdminList(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const adminId = url.searchParams.get('adminId');
        if (!isForumAdminId(adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const status = url.searchParams.get('status') || 'all';
        const type = url.searchParams.get('type') || 'all';
        const keyword = (url.searchParams.get('keyword') || '').trim();
        const page = parseInt(url.searchParams.get('page')) || 1;
        const pageSize = parseInt(url.searchParams.get('pageSize')) || 20;
        let list = readFeedbackList();
        if (FEEDBACK_STATUSES.includes(status)) list = list.filter(f => f.status === status);
        if (FEEDBACK_TYPES.includes(type)) list = list.filter(f => f.type === type);
        if (keyword) {
            const kw = keyword.toLowerCase();
            list = list.filter(f =>
                String(f.title || '').toLowerCase().includes(kw) ||
                String(f.content || '').toLowerCase().includes(kw) ||
                String(f.authorNickname || '').toLowerCase().includes(kw)
            );
        }
        list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const result = paginate(list, page, pageSize);
        sendJSON(res, 200, {
            success: true,
            items: result.items.map(adminFeedback),
            total: result.total,
            page: result.page,
            totalPages: result.totalPages
        });
    } catch (e) {
        console.error('[Forum Feedback] admin list error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumFeedbackAdminUpdate(req, res, id) {
    try {
        const body = await parseBody(req);
        if (!isForumAdminId(body.adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const list = readFeedbackList();
        const item = list.find(f => f.id === id);
        if (!item) { sendJSON(res, 404, { success: false, error: '反馈不存在' }); return; }
        const admin = getForumMember(body.adminId);
        const operator = (admin && (admin.nickname || admin.username)) || '管理员';
        const now = Date.now();
        let changed = false;
        const newStatus = FEEDBACK_STATUSES.includes(body.status) ? body.status : null;
        const reply = typeof body.reply === 'string' ? truncateInput(sanitizeInput(body.reply), 2000).trim() : '';
        const note = typeof body.internalNote === 'string' ? truncateInput(sanitizeInput(body.internalNote), 2000).trim() : '';
        if (newStatus && newStatus !== item.status) {
            const prev = item.status;
            item.status = newStatus;
            item.processLogs = item.processLogs || [];
            item.processLogs.push({
                action: '状态变更为' + (FEEDBACK_STATUS_LABELS[newStatus] || newStatus),
                content: reply || '',
                operator,
                createdAt: now,
                fromUser: false,
                statusFrom: prev,
                statusTo: newStatus
            });
            changed = true;
        } else if (reply) {
            item.processLogs = item.processLogs || [];
            item.processLogs.push({
                action: '处理回复',
                content: reply,
                operator,
                createdAt: now,
                fromUser: false
            });
            changed = true;
        }
        if (note) {
            item.internalNotes = item.internalNotes || [];
            item.internalNotes.push({ content: note, operator, createdAt: now });
            changed = true;
        }
        if (!changed) { sendJSON(res, 400, { success: false, error: '没有需要保存的变更' }); return; }
        item.updatedAt = now;
        saveFeedbackList(list);
        sendJSON(res, 200, { success: true, item: adminFeedback(item) });
    } catch (e) {
        console.error('[Forum Feedback] admin update error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function messageTargetMatch(m, userId, user) {
    const scope = m.targetScope || { type: 'all' };
    if (scope.type === 'users') return (scope.userIds || []).includes(userId);
    if (scope.type === 'role') {
        if (scope.role === 'admin') return !!(user && user.isAdmin);
        return !(user && user.isAdmin);
    }
    return true;
}
function messageVisible(m, userId, user) {
    if (m.recalled || m.withdrawn) return false;
    const now = Date.now();
    if (m.publishAt && m.publishAt > now) return false;
    if (m.expireAt && m.expireAt < now) return false;
    return messageTargetMatch(m, userId, user);
}
function sendPrivateMessageRecord(sender, receiver, content) {
    const message = {
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9),
        fromUserId: sender.id,
        toUserId: receiver.id,
        content,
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
    const targetWs = getClientById(receiver.id);
    if (targetWs && targetWs.readyState === 1) {
        sendMessage(targetWs, { type: 'private_message', data: message });
    }
    return message;
}

function forumMessageFeed(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const userId = url.searchParams.get('userId');
        const category = url.searchParams.get('category') || 'all';
        const user = getForumMember(userId);
        if (!user) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
        const store = readMessageStore();
        const items = [];
        const dmReadAt = store.dmRead[user.id] || 0;
        // 私信（复用聊天室私信会话数据）
        try {
            for (const [, history] of privateMessageHistory) {
                if (!history || history.length === 0) continue;
                const last = history[history.length - 1];
                if (last.fromUserId !== user.id && last.toUserId !== user.id) continue;
                const friendId = last.fromUserId === user.id ? last.toUserId : last.fromUserId;
                const friend = buildFanFriendBrief(friendId);
                const unread = (last.fromUserId !== user.id) && (last.timestamp > dmReadAt);
                items.push({
                    id: 'dm_' + friendId,
                    category: 'dm',
                    title: friend.nickname || friend.username,
                    content: last.content || '',
                    createdAt: last.timestamp,
                    read: !unread,
                    replyable: true,
                    link: '#private/' + friendId,
                    threadId: null,
                    sender: { id: friendId, nickname: friend.nickname || friend.username, avatar: friend.avatar || 'avatar1' },
                    pinned: false
                });
            }
        } catch (e) {
            console.error('[Forum Messages] dm aggregate error:', e.message);
        }
        // 回复 / @ / 赞 等站内通知
        store.notifications.forEach(n => {
            if (n.userId !== user.id) return;
            items.push({
                id: n.id,
                category: n.category || 'reply',
                title: n.title || '',
                titleColor: n.titleColor || '',
                content: n.content || '',
                createdAt: n.createdAt || 0,
                read: !!n.read,
                replyable: true,
                link: n.link || '',
                threadId: n.threadId || null,
                sender: n.sender || null,
                pinned: false
            });
        });
        // 系统消息 / 官方通知
        store.official.forEach(m => {
            if (!messageVisible(m, user.id, user)) return;
            items.push({
                id: m.id,
                category: m.category || 'official',
                title: m.title || '',
                titleColor: m.titleColor || '',
                content: m.content || '',
                createdAt: m.publishAt || m.createdAt || 0,
                read: !!(m.readBy && m.readBy[user.id]),
                replyable: m.replyable !== false,
                link: m.link || '',
                threadId: null,
                sender: { id: 'official', nickname: '小黑窝官方', avatar: 'avatar1' },
                pinned: !!m.pinned
            });
        });
        const stats = { total: {}, unread: {} };
        MESSAGE_CATEGORIES.forEach(c => { stats.total[c] = 0; stats.unread[c] = 0; });
        items.forEach(it => {
            if (!stats.total[it.category]) stats.total[it.category] = 0;
            if (!stats.unread[it.category]) stats.unread[it.category] = 0;
            stats.total[it.category]++;
            if (!it.read) stats.unread[it.category]++;
        });
        let list = items;
        if (MESSAGE_CATEGORIES.includes(category)) list = list.filter(it => it.category === category);
        list.sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return (b.createdAt || 0) - (a.createdAt || 0);
        });
        const unreadTotal = MESSAGE_CATEGORIES.reduce((s, c) => s + (stats.unread[c] || 0), 0);
        sendJSON(res, 200, { success: true, items: list, stats, unreadTotal, category });
    } catch (e) {
        console.error('[Forum Messages] feed error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumMessagesRead(req, res) {
    try {
        const body = await parseBody(req);
        const user = getForumMember(body.userId);
        if (!user) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
        const store = readMessageStore();
        const now = Date.now();
        const targetId = body.id ? String(body.id) : '';
        const category = MESSAGE_CATEGORIES.includes(body.category) ? body.category : '';
        const all = !!body.all;
        if (targetId) {
            const n = store.notifications.find(n => n.id === targetId && n.userId === user.id);
            if (n) n.read = true;
            const m = store.official.find(m => m.id === targetId);
            if (m) {
                m.readBy = m.readBy || {};
                m.readBy[user.id] = now;
            }
            if (targetId.startsWith('dm_')) store.dmRead[user.id] = now;
        } else if (category === 'dm') {
            store.dmRead[user.id] = now;
        } else if (category && category !== 'all') {
            store.notifications.forEach(n => {
                if (n.userId === user.id && n.category === category) n.read = true;
            });
            store.official.forEach(m => {
                if (m.category === category && messageVisible(m, user.id, user)) {
                    m.readBy = m.readBy || {};
                    m.readBy[user.id] = now;
                }
            });
        } else if (all) {
            store.notifications.forEach(n => { if (n.userId === user.id) n.read = true; });
            store.official.forEach(m => {
                if (messageVisible(m, user.id, user)) {
                    m.readBy = m.readBy || {};
                    m.readBy[user.id] = now;
                }
            });
            store.dmRead[user.id] = now;
        }
        saveMessageStore(store);
        sendJSON(res, 200, { success: true });
    } catch (e) {
        console.error('[Forum Messages] read error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumMessageReply(req, res, id) {
    try {
        const body = await parseBody(req);
        const user = getForumMember(body.userId);
        if (!user) { sendJSON(res, 401, { success: false, error: '请先登录' }); return; }
        const content = truncateInput(sanitizeInput(String(body.content || '')), 2000).trim();
        if (!content) { sendJSON(res, 400, { success: false, error: '回复内容不能为空' }); return; }
        const store = readMessageStore();
        if (id.startsWith('dm_')) {
            const friendId = id.slice(3);
            const friend = getForumMember(friendId);
            if (!friend) { sendJSON(res, 404, { success: false, error: '对方用户不存在' }); return; }
            const message = sendPrivateMessageRecord(user, friend, content);
            store.dmRead[user.id] = Date.now();
            saveMessageStore(store);
            sendJSON(res, 200, { success: true, reply: message });
            return;
        }
        const notif = store.notifications.find(n => n.id === id && n.userId === user.id);
        if (notif) {
            if (notif.category === 'reply' || notif.category === 'at') {
                const thread = forumThreads.find(t => t.id === notif.threadId);
                if (!thread) { sendJSON(res, 404, { success: false, error: '原帖已不存在' }); return; }
                const postId = ++forumPostIdCounter;
                const now = Date.now();
                const post = {
                    id: postId,
                    content,
                    contentType: 'text',
                    author: {
                        id: user.id,
                        username: user.username,
                        nickname: user.nickname || user.username,
                        avatar: user.avatar || 'avatar1',
                        title: user.title || '',
                        titleColor: user.titleColor || '',
                    },
                    createdAt: now,
                    updatedAt: null,
                    likedBy: new Set(),
                    floor: (thread.posts || []).length + 1
                };
                if (!thread.posts) thread.posts = [];
                thread.posts.push(post);
                thread.updatedAt = now;
                saveForumData();
                broadcastToRoom('forum', {
                    type: 'forum_post_created',
                    data: {
                        success: true,
                        threadId: thread.id,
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
                });
                notif.read = true;
                saveMessageStore(store);
                sendJSON(res, 200, { success: true, threadId: thread.id });
                return;
            }
            // 点赞等其他通知：以私信回复发送者
            if (notif.sender && notif.sender.id) {
                const friend = getForumMember(notif.sender.id);
                if (friend) {
                    const message = sendPrivateMessageRecord(user, friend, content);
                    notif.read = true;
                    saveMessageStore(store);
                    sendJSON(res, 200, { success: true, reply: message });
                    return;
                }
            }
            sendJSON(res, 400, { success: false, error: '该消息暂不支持回复' });
            return;
        }
        const official = store.official.find(m => m.id === id);
        if (official) {
            if (official.replyable === false) { sendJSON(res, 403, { success: false, error: '该官方消息未开放回复' }); return; }
            // 官方消息回复进入反馈中心，由管理员处理
            const now = Date.now();
            const list = readFeedbackList();
            list.unshift({
                id: 'fb_' + now + '_' + Math.random().toString(36).slice(2, 9),
                type: 'other',
                title: truncateInput('回复官方消息：' + (official.title || ''), 60),
                content,
                attachments: [],
                contact: '',
                anonymous: false,
                userId: user.id,
                authorNickname: user.nickname || user.username,
                ip: '',
                ua: 'official-message-reply',
                status: 'pending',
                createdAt: now,
                updatedAt: now,
                processLogs: [{
                    action: '提交反馈',
                    content: '来自官方消息回复，等待处理（未处理）',
                    operator: '',
                    createdAt: now
                }],
                internalNotes: []
            });
            saveFeedbackList(list);
            official.readBy = official.readBy || {};
            official.readBy[user.id] = now;
            saveMessageStore(store);
            sendJSON(res, 200, { success: true, feedbackId: list[0].id });
            return;
        }
        sendJSON(res, 404, { success: false, error: '消息不存在' });
    } catch (e) {
        console.error('[Forum Messages] reply error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function forumMessageClick(req, res, id) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const store = readMessageStore();
        store.clicks[id] = (store.clicks[id] || 0) + 1;
        saveMessageStore(store);
        sendJSON(res, 200, { success: true });
    } catch (e) {
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function forumAdminMessages(req, res) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const adminId = url.searchParams.get('adminId');
        if (!isForumAdminId(adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const store = readMessageStore();
        const list = store.official.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        const items = list.map(m => ({
            id: m.id,
            category: m.category,
            title: m.title,
            content: m.content,
            link: m.link || '',
            replyable: m.replyable !== false,
            pinned: !!m.pinned,
            publishAt: m.publishAt || m.createdAt || 0,
            expireAt: m.expireAt || 0,
            targetScope: m.targetScope || { type: 'all' },
            recalled: !!m.recalled,
            createdAt: m.createdAt || 0,
            stats: {
                delivered: (m.targetScope && m.targetScope.type === 'users') ? (m.targetScope.userIds || []).length : users.size,
                read: Object.keys(m.readBy || {}).length,
                clicked: store.clicks[m.id] || 0
            }
        }));
        sendJSON(res, 200, { success: true, items });
    } catch (e) {
        console.error('[Forum Admin Messages] list error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumAdminMessageCreate(req, res) {
    try {
        const body = await parseBody(req);
        if (!isForumAdminId(body.adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const admin = getForumMember(body.adminId);
        const title = truncateInput(sanitizeInput(String(body.title || '')), 80).trim();
        const content = truncateInput(sanitizeInput(String(body.content || '')), 5000).trim();
        if (!title || !content) { sendJSON(res, 400, { success: false, error: '请填写标题与内容' }); return; }
        const category = ['system', 'official', 'activity'].includes(body.category) ? body.category : 'official';
        const now = Date.now();
        const publishAt = body.publishAt ? parseInt(body.publishAt) || now : now;
        const store = readMessageStore();
        const item = {
            id: 'ofm_' + now + '_' + Math.random().toString(36).slice(2, 9),
            category,
            title,
            content,
            link: truncateInput(String(body.link || ''), 500),
            replyable: body.replyable !== false,
            pinned: !!body.pinned,
            publishAt,
            expireAt: body.expireAt ? parseInt(body.expireAt) || 0 : 0,
            targetScope: (body.targetScope && typeof body.targetScope === 'object')
                ? {
                    type: ['all', 'users', 'role'].includes(body.targetScope.type) ? body.targetScope.type : 'all',
                    role: body.targetScope.role || '',
                    userIds: Array.isArray(body.targetScope.userIds) ? body.targetScope.userIds.slice(0, 500) : []
                }
                : { type: 'all' },
            createdAt: now,
            createdBy: (admin && (admin.nickname || admin.username)) || '管理员',
            recalled: false,
            readBy: {}
        };
        store.official.unshift(item);
        saveMessageStore(store);
        sendJSON(res, 200, { success: true, item });
    } catch (e) {
        console.error('[Forum Admin Messages] create error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumAdminMessageUpdate(req, res, id) {
    try {
        const body = await parseBody(req);
        if (!isForumAdminId(body.adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const store = readMessageStore();
        const item = store.official.find(m => m.id === id);
        if (!item) { sendJSON(res, 404, { success: false, error: '消息不存在' }); return; }
        if (typeof body.title === 'string') item.title = truncateInput(sanitizeInput(body.title), 80).trim();
        if (typeof body.content === 'string') item.content = truncateInput(sanitizeInput(body.content), 5000).trim();
        if (typeof body.link === 'string') item.link = truncateInput(body.link, 500);
        if (typeof body.replyable === 'boolean') item.replyable = body.replyable;
        if (typeof body.pinned === 'boolean') item.pinned = body.pinned;
        if (body.publishAt) item.publishAt = parseInt(body.publishAt) || item.publishAt;
        if (body.expireAt !== undefined) item.expireAt = parseInt(body.expireAt) || 0;
        if (body.targetScope && typeof body.targetScope === 'object') {
            item.targetScope = {
                type: ['all', 'users', 'role'].includes(body.targetScope.type) ? body.targetScope.type : 'all',
                role: body.targetScope.role || '',
                userIds: Array.isArray(body.targetScope.userIds) ? body.targetScope.userIds.slice(0, 500) : []
            };
        }
        if (typeof body.recalled === 'boolean') {
            item.recalled = body.recalled;
            if (body.recalled) item.recalledAt = Date.now();
        }
        saveMessageStore(store);
        sendJSON(res, 200, { success: true, item });
    } catch (e) {
        console.error('[Forum Admin Messages] update error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function forumAdminMessageDelete(req, res, id) {
    try {
        const url = new URL(req.url, 'http://localhost');
        const adminId = url.searchParams.get('adminId');
        if (!isForumAdminId(adminId)) { sendJSON(res, 403, { success: false, error: '无管理员权限' }); return; }
        const store = readMessageStore();
        const item = store.official.find(m => m.id === id);
        if (!item) { sendJSON(res, 404, { success: false, error: '消息不存在' }); return; }
        item.recalled = true;
        item.recalledAt = Date.now();
        saveMessageStore(store);
        sendJSON(res, 200, { success: true });
    } catch (e) {
        console.error('[Forum Admin Messages] delete error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

function pushForumNotification(receiverId, sender, category, title, content, threadId, link) {
    try {
        if (!receiverId || !sender || !sender.id) return;
        if (receiverId === sender.id) return;
        const store = readMessageStore();
        const now = Date.now();
        store.notifications.push({
            id: 'nf_' + now + '_' + Math.random().toString(36).slice(2, 9),
            userId: receiverId,
            category: category || 'reply',
            title: title || '',
            content: truncateInput(String(content || ''), 500),
            link: link || (threadId ? '#forum/thread/' + threadId : ''),
            threadId: threadId || null,
            sender: {
                id: sender.id,
                username: sender.username || '',
                nickname: sender.nickname || sender.username || '用户',
                avatar: sender.avatar || 'avatar1'
            },
            createdAt: now,
            read: false
        });
        const mine = store.notifications.filter(n => n.userId === receiverId);
        if (mine.length > 300) {
            const drop = mine.slice(0, mine.length - 300).map(n => n.id);
            store.notifications = store.notifications.filter(n => !drop.includes(n.id));
        }
        saveMessageStore(store);
    } catch (e) {
        console.error('[Forum Notify] push error:', e.message);
    }
}

// 管理员后台 API

// 校验管理员账号密码（后台登录与删除历史等敏感操作共用）
function verifyAdminAccount(username, password) {
    if (!username || !password) return { error: '请输入账号和密码', status: 400 };
    const defaultAdmins = {
        'admin': { password: DEFAULT_ADMIN_PASSWORD, nickname: '管理员', id: 'admin_001', isSuperAdmin: true },
        'tuanzhangmc': { password: DEFAULT_SUPERADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD, nickname: '团长MC', id: 'admin_002', isSuperAdmin: true }
    };
    // 先从聊天室用户表中查找
    const user = users.get(username);
    if (user) {
        if (!user.isAdmin) return { error: '无管理员权限', status: 403 };
        if (verifyPassword(password, user.password, user.passwordHashed)) return { userInfo: user };
        // 匹配默认管理员密码
        const def = defaultAdmins[username];
        if (def && def.password === password) return { userInfo: user };
        return { error: '账号或密码错误', status: 401 };
    }
    // 匹配默认管理员账号
    const def = defaultAdmins[username];
    if (!def || def.password !== password) return { error: '账号或密码错误', status: 401 };
    return { userInfo: { id: def.id, username: username, nickname: def.nickname, isSuperAdmin: def.isSuperAdmin } };
}

async function fanAdminLogin(req, res) {
    try {
        const body = await parseBody(req);
        const { username, password } = body;
        const check = verifyAdminAccount(username, password);
        if (!check.userInfo) {
            sendJSON(res, check.status || 401, { success: false, error: check.error || '账号或密码错误' });
            return;
        }
        const userInfo = check.userInfo;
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

// ===== 官方素材库：创作页「官方海报」「官方立绘」 =====
// 站点「海报与立绘」资源（xiaoheiwo/data/resources.json）首次导入为初始素材
function buildOfficialGalleryFromResources() {
    const store = { poster: { items: [] }, lihui: { items: [] } };
    try {
        const resFile = path.resolve(__dirname, '../data/resources.json');
        if (fs.existsSync(resFile)) {
            const data = JSON.parse(fs.readFileSync(resFile, 'utf-8'));
            (data.groups || []).forEach((group) => {
                const kind = group.id === 'lihui' ? 'lihui' : 'poster';
                (group.items || []).forEach((item, i) => {
                    if (!item || !item.src) return;
                    store[kind].items.push({
                        id: `${kind}_${group.id}_${i + 1}`,
                        src: `images/resources/${item.src}`,
                        thumb: item.thumb ? `images/resources/${item.thumb}` : '',
                        title: item.title || '',
                        group: group.title || '',
                        w: item.w || 0,
                        h: item.h || 0
                    });
                });
            });
        }
    } catch (e) {
        console.error('[Official] 导入官方素材失败:', e.message);
    }
    return store;
}

function getOfficialGallery() {
    let store = readJSONFile(FAN_OFFICIAL_FILE, null);
    if (!store || typeof store !== 'object') {
        store = buildOfficialGalleryFromResources();
        writeJSONFile(FAN_OFFICIAL_FILE, store);
    }
    OFFICIAL_KINDS.forEach((k) => {
        if (!store[k] || !Array.isArray(store[k].items)) store[k] = { items: [] };
    });
    return store;
}

function saveOfficialGallery(store) {
    return writeJSONFile(FAN_OFFICIAL_FILE, store);
}

function officialGalleryPayload(store) {
    return {
        success: true,
        gallery: { poster: store.poster.items, lihui: store.lihui.items },
        timestamp: Date.now()
    };
}

function handleGetOfficialGallery(ws) {
    sendMessage(ws, { type: 'official_gallery', data: officialGalleryPayload(getOfficialGallery()) });
}

function handleAdminOfficialUpload(ws, data) {
    const reply = (payload) => sendMessage(ws, {
        type: 'admin_official_gallery_result',
        data: Object.assign({ timestamp: Date.now() }, payload)
    });
    if (!isAdmin(ws)) return reply({ success: false, message: '无权限' });
    const kind = String((data && data.kind) || '');
    if (!OFFICIAL_KINDS.includes(kind)) return reply({ success: false, message: '未知素材分类' });
    const fileName = String((data && data.fileName) || '');
    const fileData = String((data && data.fileData) || '');
    const title = String((data && data.title) || '').trim().slice(0, 60);
    if (!fileData) return reply({ success: false, message: '缺少图片数据' });
    const ext = path.extname(fileName).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) {
        return reply({ success: false, message: '仅支持 jpg / png / gif / webp' });
    }
    const buf = Buffer.from(fileData.replace(/^data:image\/[a-z+]+;base64,/i, ''), 'base64');
    if (!buf.length) return reply({ success: false, message: '图片为空' });
    if (buf.length > 8 * 1024 * 1024) return reply({ success: false, message: '图片不能超过 8MB' });
    const dir = path.join(OFFICIAL_UPLOAD_DIR, kind);
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* 目录已存在 */ }
    const name = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
    try {
        fs.writeFileSync(path.join(dir, name), buf);
    } catch (e) {
        console.error('[Official] 图片保存失败:', e.message);
        return reply({ success: false, message: '保存失败' });
    }
    const store = getOfficialGallery();
    store[kind].items.unshift({
        id: `og_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        src: `/xiaoheiwo/chat/uploads/official/${kind}/${name}`,
        title,
        createdAt: Date.now()
    });
    saveOfficialGallery(store);
    reply({ success: true, message: '已上传' });
    sendMessage(ws, { type: 'official_gallery', data: officialGalleryPayload(store) });
}

function handleAdminOfficialDelete(ws, data) {
    const reply = (payload) => sendMessage(ws, {
        type: 'admin_official_gallery_result',
        data: Object.assign({ timestamp: Date.now() }, payload)
    });
    if (!isAdmin(ws)) return reply({ success: false, message: '无权限' });
    const kind = String((data && data.kind) || '');
    const id = String((data && data.id) || '');
    if (!OFFICIAL_KINDS.includes(kind) || !id) return reply({ success: false, message: '参数错误' });
    const store = getOfficialGallery();
    const idx = store[kind].items.findIndex((it) => String(it.id) === id);
    if (idx < 0) return reply({ success: false, message: '素材不存在' });
    const item = store[kind].items[idx];
    store[kind].items.splice(idx, 1);
    saveOfficialGallery(store);
    const prefix = '/xiaoheiwo/chat/uploads/official/';
    if (item && typeof item.src === 'string' && item.src.startsWith(prefix)) {
        const rel = item.src.slice(prefix.length).split('/').filter(Boolean);
        if (rel.length === 2) {
            try { fs.unlinkSync(path.join(OFFICIAL_UPLOAD_DIR, rel[0], rel[1])); } catch (e) { /* 文件可能已不存在 */ }
        }
    }
    reply({ success: true, message: '已删除' });
    sendMessage(ws, { type: 'official_gallery', data: officialGalleryPayload(store) });
}

function handleAdminOfficialMove(ws, data) {
    const reply = (payload) => sendMessage(ws, {
        type: 'admin_official_gallery_result',
        data: Object.assign({ timestamp: Date.now() }, payload)
    });
    if (!isAdmin(ws)) return reply({ success: false, message: '无权限' });
    const kind = String((data && data.kind) || '');
    const id = String((data && data.id) || '');
    const dir = data && data.dir === 'up' ? -1 : (data && data.dir === 'down' ? 1 : 0);
    if (!OFFICIAL_KINDS.includes(kind) || !id || !dir) return reply({ success: false, message: '参数错误' });
    const store = getOfficialGallery();
    const items = store[kind].items;
    const idx = items.findIndex((it) => String(it.id) === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= items.length) return reply({ success: false, message: '已经到头了' });
    const tmp = items[idx];
    items[idx] = items[target];
    items[target] = tmp;
    saveOfficialGallery(store);
    reply({ success: true, message: '已调整顺序' });
    sendMessage(ws, { type: 'official_gallery', data: officialGalleryPayload(store) });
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
        // 同步删除创作板块中关联的帖子
        const linked = forumThreads.filter(t => t.workId && String(t.workId) === String(workId));
        if (linked.length) {
            forumThreads = forumThreads.filter(t => !(t.workId && String(t.workId) === String(workId)));
            saveForumData();
        }
        sendJSON(res, 200, { success: true, message: '作品已删除' });
    } catch (e) {
        console.error('[Admin] deleteWork error:', e);
        sendJSON(res, 500, { success: false, error: e.message });
    }
}

async function fanAdminClearChatHistory(req, res) {
    try {
        const body = await parseBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const check = verifyAdminAccount(username, password);
        if (!check.userInfo) {
            sendJSON(res, check.status || 401, { success: false, error: check.error || '账号或密码错误' });
            return;
        }

        // 1. 清空所有已知房间的历史（内存/MySQL/JSON 文件）
        const clearedRooms = [];
        rooms.forEach((roomInfo, roomId) => {
            clearedRooms.push(roomId);
            deleteRoomHistory(roomId);
        });

        // 2. 清空 old_data 下所有遗留历史文件（含已删除房间/超时失效的历史）
        let removedFiles = 0;
        try {
            const files = fs.readdirSync(HISTORY_DIR).filter(f => /^messages_.*\.json$/.test(f));
            for (const f of files) {
                const full = path.join(HISTORY_DIR, f);
                db.remove(full);
                try { fs.unlinkSync(full); removedFiles++; } catch (e) {}
            }
        } catch (e) {
            console.error('[Admin] 清理历史目录失败:', e.message);
        }

        // 3. 清空私聊历史（含已超时的会话）
        const privateSessions = privateMessageHistory.size;
        privateMessageHistory.clear();

        // 4. 通知所有在线客户端清屏
        broadcast({
            type: 'history_cleared',
            data: {
                by: check.userInfo.nickname || check.userInfo.username || username,
                rooms: clearedRooms,
                timestamp: Date.now()
            }
        });

        console.log(`[Admin] ${username} 清空了全部聊天室历史：房间 ${clearedRooms.length} 个，历史文件 ${removedFiles} 个，私聊会话 ${privateSessions} 个`);
        sendJSON(res, 200, {
            success: true,
            message: '已清空所有聊天室历史',
            clearedRooms: clearedRooms.length,
            removedFiles: removedFiles,
            privateSessions: privateSessions
        });
    } catch (e) {
        console.error('[Admin] clearChatHistory error:', e);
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
        const { type, authorId, authorNickname, authorAvatar, title, description, tags, subMode, cover, chapters, imageData, uploadDataUrl, attachment, pageImages } = body;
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
                uploadCoverUrl = `/chat/uploads/fan/${authorDbId}/${workId}/cover.${coverExt}`;
            }
        }

        const contentResult = saveWorkContent(authorDbId, workId, type, {
            imageData, cover, chapters, coverBuffer, coverExt, attachment: body.attachment, pageImages
        });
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
            cover: (contentResult.coverUrl || cover || ''),
            chapterCount: type === 'novel' ? (contentResult.chapterCount || 0) : 0,
            wordCount: type === 'novel' ? (contentResult.wordCount || 0) : 0,
            pageCount: contentResult.pageCount || 0,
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
        let threadId = null;
        try { threadId = syncFanWorkThread(workId); } catch (e) { console.error('[Fan] 同步创作帖子失败:', e.message); }
        sendJSON(res, 200, { success: true, id: workId, threadId, data: { ...work, threadId } });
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
                result.imageUrl = '/chat/uploads/fan/' + work.authorId + '/' + workId + '/cover.' + path.extname(imgPath).slice(1);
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
        const hasContent = body.imageData !== undefined || body.chapters !== undefined || body.cover !== undefined || body.attachment !== undefined || Array.isArray(body.pageImages);
        if (hasContent) {
            const contentResult = saveWorkContent(work.authorId, workId, work.type, {
                imageData: body.imageData, cover: body.cover, chapters: body.chapters, attachment: body.attachment, pageImages: body.pageImages
            });
            if (work.type === 'art' && contentResult.coverUrl) work.cover = contentResult.coverUrl;
            if (work.type === 'novel') {
                work.chapterCount = contentResult.chapterCount || work.chapterCount;
                work.wordCount = contentResult.wordCount || work.wordCount;
                if (contentResult.pageCount) {
                    work.pageCount = contentResult.pageCount;
                    work.cover = contentResult.coverUrl || work.cover;
                }
            }
        }
        work.updatedAt = Date.now();
        works[idx] = work;
        writeJSONFile(FAN_WORKS_FILE, works);
        updateTagsCounts(works);
        updateWorkCountsFromInteractions();
        let threadId = null;
        try { threadId = syncFanWorkThread(workId); } catch (e) { console.error('[Fan] 同步创作帖子失败:', e.message); }
        sendJSON(res, 200, { success: true, threadId, data: { ...work, threadId } });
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
        // 同步删除创作板块中关联的帖子
        const linked = forumThreads.filter(t => t.workId && String(t.workId) === String(workId));
        if (linked.length) {
            forumThreads = forumThreads.filter(t => !(t.workId && String(t.workId) === String(workId)));
            saveForumData();
        }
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
        const urlPath = `/chat/uploads/fan/${safeUserId}/${safeWorkId}/${newFilename}`;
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
        const avatarUrl = `/chat/uploads/fan/${safeUserId}/avatars/${newFilename}`;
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
        const coverUrl = `/chat/uploads/fan/${work.authorId}/${workId}/${newFilename}`;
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
            url: `/chat/uploads/fan/${work.authorId}/${workId}/${newFilename}`,
            filename: file.filename || newFilename,
            size: file.size || file.buffer.length
        };
        // docx额外转HTML
        if (attType === 'docx' && mammoth) {
            try {
                const conv = await mammoth.convertToHtml({ buffer: file.buffer });
                fs.writeFileSync(path.join(workDir, 'attachment.html'), conv.value || '');
                attachment.htmlUrl = `/chat/uploads/fan/${work.authorId}/${workId}/attachment.html`;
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
                attachment.htmlUrl = `/chat/uploads/fan/${work.authorId}/${workId}/attachment.html`;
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
        const bannerUrl = `/chat/uploads/fan/${userId}/banners/${newFilename}`;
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
        if (work.cover && (work.cover.startsWith('/chat/uploads/fan/') || work.cover.startsWith('/fan/uploads/'))) {
            const absPath = work.cover.startsWith('/chat/uploads/fan/')
                ? path.join(FAN_UPLOADS_DIR, work.cover.slice('/chat/uploads/fan/'.length))
                : path.join(XIAOHEIWO_ROOT, work.cover.substring(1));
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
    
    ws.on('message', async (message) => {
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
            
            if (ws.clientData.userId && (bannedUsers.has(ws.clientData.userId) || ((findUserByIdentifier(ws.clientData.userId) || {}).banned === true))) {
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
                // 图片消息的 content 是 data URL（含 data: 与 base64 随机串），
                // 不能当文本做敏感词/注入检测，否则会被 'data:' 规则误判拦截。
                const isImagePayload = data.data.type === 'image' && /^data:image\//i.test(String(content));
                // 论坛正文是 HTML：先去掉标签再检测，避免图片地址里的 "admin"/"root"
                // 等路径片段、以及 alt/属性内容被误判为敏感词导致发帖失败。
                const scanContent = (data.type === 'create_forum_thread' || data.type === 'create_forum_post')
                    ? String(content).replace(/<[^>]*>/g, ' ')
                    : content;

                if (!isImagePayload && containsSQLInjection(scanContent)) {
                    sendError(ws, '消息内容包含非法字符');
                    return;
                }

                if (!isImagePayload && containsSensitiveWords(scanContent)) {
                    sendError(ws, '消息内容包含敏感词');
                    return;
                }
            }
            
            switch (data.type) {
                case 'get_captcha':
                    handleGetCaptcha(ws);
                    break;
                case 'verify_captcha':
                    handleVerifyCaptcha(ws, data.data);
                    break;
                case 'register':
                    await handleRegister(ws, data.data);
                    break;
                case 'login':
                    await handleLogin(ws, data.data);
                    break;
                case 'sso_login':
                    handleSsoLogin(ws, data.data);
                    break;
                case 'toy_login':
                    handleToyLogin(ws, data.data);
                    break;
                case 'toy_register':
                    handleToyRegister(ws, data.data);
                    break;
                case 'toy_bind':
                    handleToyBind(ws, data.data);
                    break;
                case 'toy_unbind':
                    handleToyUnbind(ws, data.data);
                    break;
                case 'toy_upgrade':
                    handleToyUpgrade(ws, data.data);
                    break;
                case 'change_password':
                    handleChangePassword(ws, data.data);
                    break;
                case 'send_verification_code':
                    handleSendVerificationCode(ws, data.data);
                    break;
                case 'login_with_email':
                    await handleLoginWithEmail(ws, data.data);
                    break;
                case 'register_with_email':
                    await handleRegisterWithEmail(ws, data.data);
                    break;
                case 'reset_password':
                    await handleResetPassword(ws, data.data);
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
                case 'admin_create_user':
                    handleAdminCreateUser(ws, data.data);
                    break;
                case 'admin_ban_user':
                    handleAdminBanUser(ws, data.data);
                    break;
                case 'admin_unban_user':
                    handleAdminUnbanUser(ws, data.data);
                    break;
                case 'admin_mute_user':
                    handleAdminMuteUser(ws, data.data);
                    break;
                case 'admin_unmute_user':
                    handleAdminUnmuteUser(ws, data.data);
                    break;
                case 'get_mute_status':
                    handleGetMuteStatus(ws);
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
                case 'get_announcements':
                    sendAnnouncements(ws, (data.data && data.data.roomId) || ws.clientData.currentRoom || 'general');
                    break;
                case 'admin_send_announcement':
                    handleAdminSendAnnouncement(ws, data.data);
                    break;
                case 'admin_send_changelog':
                    handleAdminSendChangelog(ws, data.data);
                    break;
                case 'admin_get_announcements':
                    handleAdminGetAnnouncements(ws, data.data);
                    break;
                case 'admin_delete_announcement':
                    handleAdminDeleteAnnouncement(ws, data.data);
                    break;
                case 'admin_get_messages':
                    handleAdminGetMessages(ws, data.data);
                    break;
                case 'admin_delete_message':
                    handleAdminDeleteMessage(ws, data.data);
                    break;
                case 'recall_message':
                    handleRecallMessage(ws, data.data);
                    break;
                case 'edit_message':
                    handleEditMessage(ws, data.data);
                    break;
                case 'admin_get_ai_config':
                    handleAdminGetAIConfig(ws);
                    break;
                case 'admin_set_ai_config':
                    handleAdminSetAIConfig(ws, data.data);
                    break;
                case 'admin_get_agent_config':
                    handleAdminGetAgentConfig(ws);
                    break;
                case 'admin_set_agent_config':
                    handleAdminSetAgentConfig(ws, data.data);
                    break;
                case 'get_room_plugins':
                    handleGetRoomPlugins(ws, data.data);
                    break;
                case 'set_room_plugins':
                    handleSetRoomPlugins(ws, data.data);
                    break;
                // 插件 Agent：插件通过它调用 AI / 房间 / 论坛 / 记忆等能力
                case 'plugin_agent':
                    handlePluginAgent(ws, data.data);
                    break;
                case 'get_forum_data':
                    handleGetForumData(ws, data.data);
                    break;
                case 'get_profile_overview':
                    handleGetProfileOverview(ws, data.data);
                    break;
                case 'start_bili_bind':
                    await handleStartBiliBind(ws, data.data);
                    break;
                case 'verify_bili_bind':
                    await handleVerifyBiliBind(ws);
                    break;
                case 'unbind_bili':
                    handleUnbindBili(ws);
                    break;
                case 'apply_bili_up':
                    await handleApplyBiliUp(ws);
                    break;
                case 'start_official_verify':
                    handleStartOfficialVerify(ws, data.data);
                    break;
                case 'submit_official_verify':
                    handleSubmitOfficialVerify(ws, data.data);
                    break;
                case 'admin_get_verify_requests':
                    handleAdminGetVerifyRequests(ws);
                    break;
                case 'admin_review_verify':
                    handleAdminReviewVerify(ws, data.data);
                    break;
                case 'admin_find_verify_user':
                    handleAdminFindVerifyUser(ws, data.data);
                    break;
                case 'admin_grant_verify':
                    handleAdminGrantVerify(ws, data.data);
                    break;
                case 'admin_find_title_user':
                    handleAdminFindTitleUser(ws, data.data);
                    break;
                case 'admin_set_user_title':
                    handleAdminSetUserTitle(ws, data.data);
                    break;
                case 'upload_forum_image':
                    handleForumImageUpload(ws, data.data);
                    break;
                case 'get_official_gallery':
                    handleGetOfficialGallery(ws);
                    break;
                case 'get_plugin_ticket':
                    handleGetPluginTicket(ws, data.data);
                    break;
                case 'admin_official_upload':
                    handleAdminOfficialUpload(ws, data.data);
                    break;
                case 'admin_official_delete':
                    handleAdminOfficialDelete(ws, data.data);
                    break;
                case 'admin_official_move':
                    handleAdminOfficialMove(ws, data.data);
                    break;
                case 'forum_checkin':
                    handleForumCheckin(ws);
                    break;
                case 'get_checkin_log':
                    handleGetCheckinLog(ws);
                    break;
                case 'get_forum_sidebar':
                    handleGetForumSidebar(ws);
                    break;
                case 'get_friend_links':
                    handleGetFriendLinks(ws);
                    break;
                case 'apply_friend_link':
                    handleApplyFriendLink(ws, data.data);
                    break;
                case 'admin_get_friend_links':
                    handleAdminGetFriendLinks(ws);
                    break;
                case 'admin_review_friend_link':
                    handleAdminReviewFriendLink(ws, data.data);
                    break;
                case 'admin_get_site_config':
                    handleAdminGetSiteConfig(ws);
                    break;
                case 'admin_save_site_config':
                    handleAdminSaveSiteConfig(ws, data.data);
                    break;
                case 'get_forum_board_threads':
                    handleGetForumBoardThreads(ws, data.data);
                    break;
                case 'get_forum_thread':
                    handleGetForumThread(ws, data.data);
                    break;
                case 'get_forum_thread_card':
                    handleGetForumThreadCard(ws, data.data);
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
                case 'submit_report':
                    handleSubmitReport(ws, data.data);
                    break;
                case 'admin_report_list':
                    handleAdminReportList(ws);
                    break;
                case 'admin_report_handle':
                    handleAdminReportHandle(ws, data.data);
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
                case 'mc_action':
                    handleMcAction(ws, data.data);
                    break;
                default:
                    console.log(`[${new Date().toLocaleString()}] 未知消息类型: ${data.type}`);
                    break;
            }
        } catch (error) {
            console.error(`[${new Date().toLocaleString()}] 消息处理错误: ${error.stack || error.message}`);
        }
    });
    
    // 统一清理连接：移除监听器、按用户清理引用，修复多端登录旧连接误删新连接的缺陷
    function cleanupConnection(ws) {
        try {
            const connId = getConnId(ws);
            if (connId && onlineUsers.get(connId) === ws) {
                try { leaveAllRooms(ws); } catch (e) {}
                try { broadcastUserLeave(ws); } catch (e) {}
            }
            // 无论 connId 是否变化，清掉所有指向本连接的在线记录，
            // 避免留下 clientData 已被置空的僵尸连接（会导致在线列表为 0）
            onlineUsers.forEach((client, key) => {
                if (client === ws) onlineUsers.delete(key);
            });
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

// 聊天未读提醒
function notifyChatUnread(message, excludeWs = null) {
    const data = message && message.data;
    if (!data || !data.room) return;
    const payload = JSON.stringify({
        type: 'chat_unread_ping',
        data: {
            room: data.room,
            id: data.id,
            senderId: data.sender ? data.sender.id : null,
            messageType: data.type || 'text',
            timestamp: data.timestamp || Date.now()
        }
    });
    wss.clients.forEach((client) => {
        if (client === excludeWs) return;
        if (client.readyState !== WebSocket.OPEN) return;
        if (!client.clientData || !client.clientData.isAuthenticated) return;
        if (client.clientData.currentRoom === data.room) return;
        try {
            client.send(payload);
        } catch (e) { /* 忽略单个客户端发送失败 */ }
    });
}

// 统计房间内除指定用户外的真实在线用户数（去重、排除游客与机器人）
function countOtherOnlineHumans(roomId, excludeUserId) {
    const roomInfo = rooms.get(roomId);
    if (!roomInfo || !roomInfo.users) return 0;
    const ids = new Set();
    roomInfo.users.forEach((clientId) => {
        const client = getClientById(clientId);
        if (!client || !client.clientData) return;
        if (client.clientData.isAI || client.clientData.isBot) return;
        if (!client.clientData.isAuthenticated) return;
        const uid = String(client.clientData.id);
        if (excludeUserId !== undefined && uid === String(excludeUserId)) return;
        ids.add(uid);
    });
    return ids.size;
}

// 供 AI 主动发言挑选房间：返回有真实在线用户的房间及人数
function listRoomsForAI() {
    const out = [];
    rooms.forEach((roomInfo, roomId) => {
        if (!roomInfo || roomInfo.type === 'forum') return;
        const count = countOtherOnlineHumans(roomId);
        if (count > 0) out.push({ id: roomId, name: roomInfo.name || roomId, humanCount: count });
    });
    return out;
}

// 为 AI 构建房间上下文摘要：房间名/描述 + 当前在线成员昵称
// 让 AI 能回答「刚才那张卡片讲的啥」「现在屋里都有谁」这类只有房间上下文才能答的问题
function buildRoomContextForAI(roomId) {
    try {
        const roomInfo = rooms.get(roomId);
        if (!roomInfo) return '';
        const lines = [];
        lines.push(`房间名称：${roomInfo.name || roomId}`);
        if (roomInfo.description) lines.push(`房间简介：${String(roomInfo.description).slice(0, 200)}`);
        // 当前在线成员昵称（排除游客、机器人）
        const nicknames = [];
        if (roomInfo.users && typeof roomInfo.users.forEach === 'function') {
            roomInfo.users.forEach((clientId) => {
                const client = getClientById(clientId);
                if (!client || !client.clientData) return;
                if (client.clientData.isAI || client.clientData.isBot) return;
                if (!client.clientData.isAuthenticated) return;
                const n = client.clientData.nickname || client.clientData.username;
                if (n) nicknames.push(n);
            });
        }
        const unique = [...new Set(nicknames)];
        if (unique.length) lines.push(`当前在线成员：${unique.join('、')}`);
        else lines.push('当前在线成员：无');
        return lines.join('\n');
    } catch (e) {
        console.error('[AI] 构建房间上下文失败:', e.message);
        return '';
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
    // 访客不允许发送任何消息（含图片、视频、文件）
    if (!ws.clientData.isAuthenticated) {
        sendMessage(ws, {
            type: 'auth_required',
            data: { message: '请先登录后再发送消息' }
        });
        return;
    }

    // 限时禁言：仍可在线看消息，但不能发言
    const activeMute = getActiveMute(ws.clientData.id);
    if (activeMute) {
        sendMessage(ws, {
            type: 'error',
            data: {
                message: `您已被禁言，解除时间：${formatUntil(activeMute.until)}`,
                code: 'muted',
                muteUntil: activeMute.until
            }
        });
        return;
    }

    if (!messageData.content || messageData.content.trim() === '') {
        return;
    }

    const targetRoom = messageData.room || ws.clientData.currentRoom;
    const targetRoomInfo = rooms.get(targetRoom);
    if (targetRoomInfo && targetRoomInfo.type === 'forum') {
        return;
    }

    const rawContent = messageData.content;
    // 图片消息：data URL 不能 sanitize（会删掉 data: 前缀）也不能截断（会破坏 base64）。
    // 统一落盘为公网 URL 后再广播：前端 <img> 可正常渲染，历史不膨胀，AI 多模态也能直接读取。
    const isImageMsg = messageData.type === 'image';
    let content;
    let imageInfo = null;
    let imageMime = null;
    if (isImageMsg) {
        if (!isSafeImageContent(rawContent)) {
            sendMessage(ws, { type: 'error', data: { message: '图片格式不支持' } });
            return;
        }
        // 消息内容用短 URL（前端渲染 + 历史存储都省流量），AI 用原始 base64（模型只认 data URL）
        const stored = storeChatImage(rawContent);
        if (!stored) {
            sendMessage(ws, { type: 'error', data: { message: '图片处理失败，请重试' } });
            return;
        }
        content = stored.url;
        imageMime = stored.mime;
        imageInfo = extractImageForAI(rawContent);
        if (imageInfo) imageMime = imageInfo.mime;
    } else {
        content = truncateInput(sanitizeInput(rawContent), 2000);
    }

    // 纯文字消息：若本人最近 5 分钟内发过图片，把该图片一并交给 AI，
    // 支持「先发图，再叫小黑看看」这种连续操作，避免 AI 看不到图。
    if (!imageInfo) {
        try {
            const recent = getRoomHistory(messageData.room || ws.clientData.currentRoom);
            if (Array.isArray(recent)) {
                for (let i = recent.length - 1; i >= 0 && i >= recent.length - 8; i--) {
                    const d = recent[i] && recent[i].data;
                    if (!d || d.type !== 'image') continue;
                    if (!d.sender || String(d.sender.id) !== String(ws.clientData.id)) break;
                    if (Date.now() - (d.timestamp || 0) > 5 * 60 * 1000) break;
                    const info = extractImageForAI(d.content);
                    if (info) {
                        imageInfo = info;
                        imageMime = info.mime;
                    }
                    break;
                }
            }
        } catch (e) { /* 忽略 */ }
    }

    // 上一条发言者（供 AI 判断「是否在跟自己说话」）
    let lastSpeaker = null;
    try {
        const recent = getRoomHistory(messageData.room || ws.clientData.currentRoom);
        if (Array.isArray(recent) && recent.length) {
            const last = recent[recent.length - 1];
            lastSpeaker = last?.data?.sender?.id || null;
        }
    } catch (e) { /* 忽略 */ }
    
    messageCount++;
    
    const message = {
        type: 'user_message',
        data: {
            id: messageData.id || `msg_${Date.now()}`,
            room: messageData.room || ws.clientData.currentRoom,
            content: content,
            type: messageData.type || 'text',
            replyTo: buildReplyTo(messageData.replyTo) || undefined,
            sender: enrichAuthor({
                id: ws.clientData.id,
                nickname: ws.clientData.nickname,
                avatar: ws.clientData.avatar,
                status: ws.clientData.status,
                title: ws.clientData.title || '',
                titleColor: ws.clientData.titleColor || '',
                isToy: ws.clientData.isToy || false,
                hasFanMedal: ws.clientData.hasFanMedal || false,
                isFollowingAuthor: ws.clientData.isFollowingAuthor || false,
                fanMedalLevel: ws.clientData.fanMedalLevel || 0,
                isCharging: ws.clientData.isCharging || false
            }),
            timestamp: Date.now(),
            isOwn: false
        }
    };
    
    broadcastToRoom(ws.clientData.currentRoom, message, ws);

    // 不在当前房间的在线用户（如论坛内的用户）收到未读提醒
    notifyChatUnread(message, ws);
    
    const roomId = messageData.room || ws.clientData.currentRoom;
    // 写入磁盘历史（不驻留内存）
    pushRoomHistory(roomId, message);

    // 转发给 MC 客户端模组的实时订阅（SSE）
    mcBridge.onChatMessage(message);

    // 小黑巡逻：自动判断脏话 / 辱骂 / 敏感信息，按 2h→4h→8h 阶梯禁言
    if (typeof aiBot.moderateMessage === 'function') {
        aiBot.moderateMessage({
            roomId: roomId,
            content: isImageMsg ? '' : content,
            sender: {
                id: ws.clientData.id,
                nickname: ws.clientData.nickname,
                username: ws.clientData.username,
                isAdmin: ws.clientData.isAdmin === true,
                isSuperAdmin: ws.clientData.isSuperAdmin === true
            }
        }).catch(() => {});
    }

    // 罗小黑 AI：命中关键词/被针对说话时异步生成回复（房间内无其他在线用户则沉默）
    aiBot.onUserMessage({
        roomId: roomId,
        content: isImageMsg ? '' : content,
        image: imageInfo ? imageInfo.url : null,
        imageMime: imageMime,
        quoted: buildQuoteForAI(messageData.replyTo),
        lastSpeaker: lastSpeaker,
        sender: {
            id: ws.clientData.id,
            nickname: ws.clientData.nickname,
            username: ws.clientData.username,
            isAdmin: ws.clientData.isAdmin === true,
            isSuperAdmin: ws.clientData.isSuperAdmin === true
        },
        otherOnlineCount: countOtherOnlineHumans(roomId, ws.clientData.id),
        roomOnlineCount: countOtherOnlineHumans(roomId)
    });
    
    const logPreview = isImageMsg ? '[图片]' : String(content).substring(0, 30) + (content.length > 30 ? '...' : '');
    console.log(`[${new Date().toLocaleString()}] 消息 (${messageCount}): ${ws.clientData.nickname} (${ws.clientData.currentRoom}): ${logPreview}`);
}

function handleJoinRoom(ws, data) {
    // 游客（未经 login/register/sso_login 认证）只允许进入综合频道围观（只读，不进在线列表）
    if (!ws.clientData.isAuthenticated && (data.room || '') !== 'general') {
        sendMessage(ws, {
            type: 'auth_required',
            data: { message: '请先登录后再进入聊天室' }
        });
        return;
    }

    const newRoom = data.room;
    const oldId = ws.clientData.id;

    if (data.user) {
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
        // 迁移到当前连接 id（Toy 端为 userId@toy），避免残留旧的游客连接
        const newConnId = getConnId(ws);
        rooms.forEach((roomInfo) => {
            if (roomInfo.users.has(oldId)) {
                roomInfo.users.delete(oldId);
                roomInfo.users.add(newConnId);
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
        sendAnnouncements(ws, newRoom);
        sendRoomHistory(ws, newRoom);
        updateRoomUserCounts();
        return;
    }
    
    leaveRoom(ws, ws.clientData.currentRoom);
    
    joinRoom(ws, newRoom);
    
    ws.clientData.currentRoom = newRoom;
    
    sendSystemMessage(ws, `您已进入房间: ${getRoomName(newRoom)}`);
    
    sendOnlineUsers(ws, newRoom);
    
    sendRoomPlugins(ws, newRoom);

    // 聊天室公告条：进入/切换房间时下发当前房间可见公告
    sendAnnouncements(ws, newRoom);

    // 进入房间补发历史消息（不依赖客户端请求时机）
    sendRoomHistory(ws, newRoom);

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
    if (!userId) return;
    const existing = onlineUsers.get(userId);
    if (existing && existing !== ws && existing.readyState !== WebSocket.CLOSED) {
        try { existing.terminate(); } catch (e) {}
    }
    onlineUsers.set(userId, ws);
}

function joinRoom(ws, room) {
    
    const roomInfo = rooms.get(room);
    if (roomInfo) {
        roomInfo.users.add(getConnId(ws));
    }
    
    setOnlineUser(getConnId(ws), ws);
    
    console.log(`[${new Date().toLocaleString()}] 加入房间: ${getClientInfo(ws)} -> ${room}`);
}

function leaveRoom(ws, room) {
    
    const roomInfo = rooms.get(room);
    if (roomInfo) {
        roomInfo.users.delete(getConnId(ws));
    }
    
    console.log(`[${new Date().toLocaleString()}] 离开房间: ${getClientInfo(ws)} -> ${room}`);
}

function leaveAllRooms(ws) {
    const roomsToDelete = [];
    rooms.forEach((roomInfo, room) => {
        roomInfo.users.delete(getConnId(ws));
        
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

// 连接标识：同一账号在网页端 / Toy 端各占一个独立连接，避免互相顶号；
// 在线列表与人数仍按用户 id 去重（getOnlineUsersInRoom 已按 id 去重）。
function getConnId(ws) {
    if (!ws || !ws.clientData) return '';
    const cd = ws.clientData;
    if (cd.connId) return cd.connId;
    cd.connId = cd.isToy ? (cd.id + '@toy') : cd.id;
    return cd.connId;
}

// 判断某个用户是否在线（网页端或 Toy 端任一在线即算在线）
function isUserOnline(userId) {
    if (!userId) return false;
    return onlineUsers.has(userId) || onlineUsers.has(userId + '@toy');
}

// 去重后的在线用户数（同一账号多端只算一人）
function getDistinctOnlineUserCount() {
    const ids = new Set();
    onlineUsers.forEach((client) => {
        if (client && client.clientData && client.clientData.id) {
            ids.add(String(client.clientData.id));
        }
    });
    return ids.size;
}

function getOnlineUsersInRoom(room) {
    const users = [];
    const seen = new Set();
    const roomInfo = rooms.get(room);
    
    if (roomInfo) {
        roomInfo.users.forEach((clientId) => {
            const client = onlineUsers.get(clientId);
            if (!client) return;
            const cd = client.clientData;
            // 连接已清理（clientData 置空）但仍残留的旧引用：直接跳过
            if (!cd) return;
            if (!cd.isAuthenticated) return; // 游客不进在线列表
            // 同一账号多开按 userId 去重
            const key = `u:${cd.id}`;
            if (seen.has(key)) return;
            seen.add(key);
            users.push(enrichAuthor({
                id: client.clientData.id,
                username: client.clientData.username,
                nickname: client.clientData.nickname,
                avatar: client.clientData.avatar,
                title: client.clientData.title || '',
                titleColor: client.clientData.titleColor || '',
                signature: client.clientData.signature || '',
                status: client.clientData.status,
                joinedAt: client.clientData.joinedAt
            }));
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
            userCount: getOnlineUsersInRoom(room).length,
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
    if (!ws.clientData || !ws.clientData.isAuthenticated) return; // 游客进出不广播

    const roomId = ws.clientData.currentRoom;
    const joinUser = {
        id: ws.clientData.id,
        nickname: ws.clientData.nickname,
        username: ws.clientData.username,
        avatar: ws.clientData.avatar,
        status: ws.clientData.status,
        joinedAt: ws.clientData.joinedAt
    };

    // 罗小黑接管欢迎语：AI 能开口时，前端不再显示生硬的「XXX 加入了聊天室」
    // 已按需求关闭罗小黑的进房欢迎（AI 不再开口），前端恢复显示系统「XXX 加入了聊天室」。
    // 需要恢复时取消下面 5 行注释，并把 silent 改回 aiGreets。
    // let aiGreets = false;
    // try {
    //     aiGreets = typeof aiBot.canGreetJoin === 'function' && aiBot.canGreetJoin(roomId, joinUser);
    // } catch (e) {
    //     aiGreets = false;
    // }
    const aiGreets = false;

    const message = {
        type: 'user_join',
        data: {
            room: roomId,
            user: joinUser,
            silent: false,
            timestamp: Date.now()
        }
    };

    broadcastToRoom(roomId, message, ws);

    updateRoomUserCounts();

    if (aiGreets) {
        Promise.resolve(aiBot.onUserJoined({ roomId, user: joinUser }))
            .catch((e) => console.error('[AI] 欢迎新用户失败:', e.message));
    }
}

function broadcastUserLeave(ws) {
    if (!ws.clientData || !ws.clientData.isAuthenticated) return; // 游客进出不广播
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
        roomCounts[room] = getOnlineUsersInRoom(room).length;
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

// 客户端请求新的人机验证挑战
function handleGetCaptcha(ws) {
    const ch = createCaptchaChallenge();
    sendMessage(ws, {
        type: 'captcha_challenge',
        data: ch
    });
}

// 处理独立的拼图滑块校验请求（点击「我不是机器人」预检：只判有效不消费，
// 挑战保留，待登录/注册/找回提交时由 handleLogin 等再消费，避免点击后登录失败）
function handleVerifyCaptcha(ws, data) {
    if (!data) return;
    const success = verifyCaptcha(data.challengeId, data.offset, false);
    sendMessage(ws, {
        type: 'captcha_verify_result',
        data: {
            success,
            timestamp: Date.now()
        }
    });
}

async function handleRegister(ws, data) {
    const { username, password, avatar, captchaId, captchaAnswer } = data;

    // 用户名：3-20 位，仅字母/数字/下划线（不允许中文）
    const usernameErr = validateUsernameFormat(username);
    if (usernameErr) {
        sendMessage(ws, {
            type: 'register_result',
            data: { success: false, message: '注册失败：' + usernameErr }
        });
        return;
    }
    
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
    
    // 人机验证：服务端校验自写算术验证码
    if (!verifyCaptcha(captchaId, captchaAnswer)) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：人机验证未通过，请刷新后重试'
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
    
    if (users.has(username) || findUserByUsername(username)) {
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
        titleColor: userInfo.titleColor || '',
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
                titleColor: userInfo.titleColor || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin
            }
        }
    });
    
    console.log(`[${new Date().toLocaleString()}] 用户注册成功: ${username} (${userId})`);
}

async function handleLogin(ws, data) {
    const { username, password, captchaId, captchaAnswer, sessionRestore, token: resumeToken } = data;
    const clientId = String(data.clientId || '').slice(0, 80);

    // 设备类型：Toy 端登录时传 device='toy'，与网页端各占一个连接，可同时在线
    const device = (data && data.device === 'toy') ? 'toy' : 'web';

    
    if (!username || (!password && !resumeToken)) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：参数不完整'
            }
        });
        return;
    }
    
    // 人机验证
    const captchaRequired = !sessionRestore && device !== 'toy';
    const failCaptcha = () => sendMessage(ws, {
        type: 'login_result',
        data: {
            success: false,
            message: '登录失败：人机验证已失效，请重新点击「我不是机器人」再登录'
        }
    });
    // 先做「只校验不消费」的预检
    if (captchaRequired && !verifyCaptcha(captchaId, captchaAnswer, false)) {
        failCaptcha();
        return;
    }
    
    const userInfo = findUserByUsername(username);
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
    // 通行证与聊天室共用账号：登录前刷新通行证侧可能修改过的密码/封禁状态
    refreshSharedAuthFields(userInfo);
    
    // 会话令牌有效时免密码（页面刷新/重连恢复登录）
    const tokenOk = !!resumeToken && verifySessionToken(resumeToken, userInfo.id);
    if (!tokenOk && !verifyPassword(password, userInfo.password, userInfo.passwordHashed)) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：用户名或密码错误'
            }
        });
        return;
    }
    
    if (isUserBanned(userInfo)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: `登录失败：账号已被封禁，原因：${(banInfo && banInfo.reason) || '违规操作'}`
            }
        });
        return;
    }
    
    // 单点登录：同账号 **同设备** 已在别处在线时先提示，用户确认（force）后再替换旧连接。
    // 网页端与 Toy 端互不顶号，可同时在线，但在线列表/人数仍按账号去重。
    const connKey = device === 'toy' ? (userInfo.id + '@toy') : userInfo.id;
    const existingWs = onlineUsers.get(connKey);
    let captchaConsumed = false;
    if (existingWs && existingWs !== ws) {
        // 旧连接可能已是僵尸（socket 已断但还没清理）：刷新页面/断线重连时最常见，
        // 这种情况不能判成「已在别处登录」，否则用户会被反复踢成未登录。
        const existingOpen = existingWs.readyState === 1;
        // 只有同一个标签页的重连/刷新（clientId 相同）才静默替换；
        // 其他标签页或设备发来的自动恢复不再抢号，避免多端来回互踢。
        const existingClientId = (existingWs.clientData && existingWs.clientData.clientId) || '';
        const sameClient = !!(clientId && existingClientId && clientId === existingClientId);
        const replaceSilently = !existingOpen || (!!data.sessionRestore && sameClient) || !!data.force;
        if (!replaceSilently) {
            sendMessage(ws, {
                type: 'login_result',
                data: {
                    success: false,
                    needConfirm: true,
                    code: 'ALREADY_ONLINE',
                    message: `该账号（${userInfo.nickname}）已在另一处登录。继续登录将强制退出之前的登录。`
                }
            });
            return;
        }
        // 确认接管后先消费验证码，再踢旧连接：避免「旧连接已踢掉、自己却因验证码过期登录失败」
        if (captchaRequired) {
            if (!verifyCaptcha(captchaId, captchaAnswer, true)) {
                failCaptcha();
                return;
            }
            captchaConsumed = true;
        }
        // 只有其它标签页/设备顶号时才提示；同一标签页刷新重连静默替换，避免误弹「已退出」
        if (existingOpen && !sameClient) {
            // 通知旧连接被顶下线，并清理其在线状态（不广播 user_leave，避免在线列表抖动）
            sendMessage(existingWs, {
                type: 'session_kicked',
                data: {
                    message: '您的账号已在另一处登录，当前页面已自动退出。',
                    timestamp: Date.now()
                }
            });
        }
        rooms.forEach((roomInfo) => {
            if (roomInfo.users) roomInfo.users.delete(connKey);
        });
        onlineUsers.delete(connKey);
        setTimeout(() => {
            try {
                existingWs.removeAllListeners();
                existingWs.close(4001, 'replaced');
            } catch (e) {}
        }, 300);
        if (existingOpen) {
            console.log(`[${new Date().toLocaleString()}] 账号 ${userInfo.username} 多端登录，旧连接已被新登录替换`);
        }
    }

    // 没有多端登录冲突时，在这一步正式消费一次性验证码挑战
    if (!captchaConsumed && captchaRequired && !verifyCaptcha(captchaId, captchaAnswer, true)) {
        failCaptcha();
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
        titleColor: userInfo.titleColor || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // 连接身份：网页端与 Toy 端各自独立，可同时在线
        connId: connKey,
        device: device,
        clientId,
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
    
    const issuedToken = issueSessionToken(userInfo);
    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '登录成功',
            token: issuedToken,
            toyBound: !!userInfo.toyOpenId,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                titleColor: userInfo.titleColor || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false,
                toyBound: !!userInfo.toyOpenId,
                isToyAccount: !!userInfo.isToyAccount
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
    const clientId = String(data.clientId || '').slice(0, 80);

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

    // 统一用户库：直接用通行证用户名匹配聊天室账号（同名即同一人）
    let userInfo = findUserByUsername(username);
    // 兼容历史 SSO 生成的 yl_ 前缀账号：无同名账号时接管并改回原名
    if (!userInfo) {
        const legacy = users.get('yl_' + username);
        if (legacy) {
            users.delete('yl_' + username);
            legacy.username = username;
            users.set(username, legacy);
            userInfo = legacy;
        }
    }

    // 通行证后台可能修改过密码/封禁状态
    refreshSharedAuthFields(userInfo);

    if (userInfo && isUserBanned(userInfo)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: `登录失败：账号已被封禁，原因：${(banInfo && banInfo.reason) || '违规操作'}` }
        });
        return;
    }

    if (!userInfo) {
        // 首次SSO登录：创建与通行证同名的聊天室账号（凭通行证登录，无需聊天室密码）
        const userId = generateClientId();
        userInfo = {
            id: userId,
            username,
            nickname: nickname || username,
            password: '',
            passwordHashed: false,
            avatar: '',
            signature: '妖灵社区通行证用户',
            status: 'online',
            joinedAt: Date.now(),
            isAdmin: false,
            ssoPassId: passId
        };
        users.set(username, userInfo);
        friendships.set(userId, new Set());
        followings.set(userId, new Set());
        userActivities.set(userId, []);
    } else {
        userInfo.ssoPassId = userInfo.ssoPassId || passId;
        if (!userInfo.nicknameCustomized && nickname) userInfo.nickname = nickname;
    }

    // 从统一用户库同步最新资料（昵称/邮箱/头像）
    try {
        const diskUser = readDiskUsersArray().find(u => u && (u.username === username || String(u.id) === String(userInfo.id)));
        if (diskUser) {
            if (!userInfo.nicknameCustomized && diskUser.nickname) userInfo.nickname = diskUser.nickname;
            if (diskUser.email) userInfo.email = diskUser.email;
            userInfo.ssoPassId = diskUser.id || userInfo.ssoPassId;
            userInfo.yaolingId = diskUser.id || userInfo.yaolingId;
            const passAvatar = diskUser.avatar ? '/api/yaoLing/avatar/' + diskUser.id : '';
            const hasCustomAvatar = userInfo.avatar && !String(userInfo.avatar).startsWith('/api/yaoLing/avatar/');
            if (!hasCustomAvatar && passAvatar) userInfo.avatar = passAvatar;
        }
    } catch (e) {
        console.error('[Chat] 同步通行证资料失败:', e.message);
    }
    userInfo.status = 'online';
    saveUsersData();

    const oldId = ws.clientData.id;

    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        titleColor: userInfo.titleColor || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // 连接身份：社区账号属于网页端
        connId: userInfo.id,
        device: 'web',
        clientId
    };

    // 清理旧连接（与 handleLogin 逻辑一致）
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }

    // 同一账号已有其它标签页/设备在线时，不让自动 SSO 静默抢号：
    // 否则两端会在每次刷新时互相顶下线，表现为“莫名其妙退出又重进”。
    const existingSsoWs = onlineUsers.get(userInfo.id);
    if (existingSsoWs && existingSsoWs !== ws && existingSsoWs.readyState === 1) {
        const existingClientId = (existingSsoWs.clientData && existingSsoWs.clientData.clientId) || '';
        const sameClient = !!(clientId && existingClientId && clientId === existingClientId);
        if (!sameClient) {
            sendMessage(ws, {
                type: 'login_result',
                data: {
                    success: false,
                    code: 'ALREADY_ONLINE',
                    message: '该账号已在另一处登录，当前页面保持未登录'
                }
            });
            return;
        }
        // 同一个标签页刷新后留下的旧连接：静默接管，不提示「被顶下线」
        rooms.forEach((roomInfo) => {
            if (roomInfo.users) roomInfo.users.delete(userInfo.id);
        });
        onlineUsers.delete(userInfo.id);
        setTimeout(() => {
            try {
                existingSsoWs.removeAllListeners();
                existingSsoWs.close(4001, 'replaced');
            } catch (e) {}
        }, 300);
    }

    setOnlineUser(userInfo.id, ws);
    joinRoom(ws, 'general');

    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '社区账号登录成功',
            // SSO/通行证账号没有密码，必须下发会话令牌，刷新后才能免密码恢复登录
            token: issueSessionToken(userInfo),
            toyBound: !!userInfo.toyOpenId,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                titleColor: userInfo.titleColor || '',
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

    console.log(`[${new Date().toLocaleString()}] SSO通行证登录: ${userInfo.username} (${userInfo.id})`);
}

// Toy (B站) 登录 —— 通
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

// 用户名规则：3-20 位，仅字母/数字/下划线（不允许中文）
const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
function validateUsernameFormat(username) {
    if (typeof username !== 'string' || !USERNAME_PATTERN.test(username)) {
        return '用户名需为 3-20 位字母、数字或下划线';
    }
    return '';
}

// 按 toyOpenId 查找已绑定账号（一个 B站身份只对应一个聊天室账号）
function findUserByToyOpenId(openId) {
    if (!openId) return null;
    for (const u of users.values()) {
        if (u && u.toyOpenId === openId) return u;
    }
    return null;
}

// 昵称是否已被占用（全局唯一）
function isNicknameTaken(nickname, excludeUserId) {
    for (const u of users.values()) {
        if (!u || !u.nickname) continue;
        if (String(u.id) === String(excludeUserId)) continue;
        if (u.nickname === nickname) return true;
    }
    return false;
}

// 生成唯一昵称：撞名时自动加后缀（Toy 建号时使用）
function uniqueNickname(base, excludeUserId) {
    let n = sanitizeToyNickname(base) || '新用户';
    n = n.slice(0, 20);
    if (n.length < 2) n = n + '_1';
    if (!isNicknameTaken(n, excludeUserId)) return n;
    const root = n.slice(0, 16);
    for (let i = 2; i < 1000; i++) {
        const cand = root + '_' + i;
        if (!isNicknameTaken(cand, excludeUserId)) return cand;
    }
    return root + '_' + Date.now().toString(36).slice(-4);
}

// Toy 端统一登录完成流程（openId 登录 / Toy 注册共用）
function completeToyLogin(ws, userInfo, opts) {
    opts = opts || {};
    const oldId = ws.clientData ? ws.clientData.id : null;

    ws.clientData = {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        title: userInfo.title || '',
        titleColor: userInfo.titleColor || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // 连接身份：Toy 端使用专属连接 id，与网页端可同时在线
        connId: userInfo.id + '@toy',
        device: 'toy',
        isToy: true,
        toyBound: !!userInfo.toyOpenId,
        isFollowingAuthor: userInfo.isFollowingAuthor || false,
        hasFanMedal: userInfo.hasFanMedal || false,
        fanMedalLevel: userInfo.fanMedalLevel || 0,
        isCharging: userInfo.isCharging || false
    };

    if (oldId && oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }

    setOnlineUser(userInfo.id + '@toy', ws);
    joinRoom(ws, 'general');

    // Toy 账号没有密码，刷新/重连只能靠服务端会话令牌恢复登录，必须和网页端一样下发 token
    const issuedToken = issueSessionToken(userInfo);
    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: opts.message || `欢迎回来，${userInfo.nickname}！`,
            token: issuedToken,
            isNewUser: !!opts.isNewUser,
            needUpgrade: !!opts.needUpgrade,
            toyBound: !!userInfo.toyOpenId,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                titleColor: userInfo.titleColor || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false,
                isToy: true,
                toyBound: !!userInfo.toyOpenId,
                isToyAccount: !!userInfo.isToyAccount,
                isFollowingAuthor: userInfo.isFollowingAuthor || false,
                hasFanMedal: userInfo.hasFanMedal || false,
                fanMedalLevel: userInfo.fanMedalLevel || 0,
                isCharging: userInfo.isCharging || false
            }
        }
    });

    sendSystemMessage(ws, `欢迎${opts.isNewUser ? '新' : '回'}来的 ${userInfo.nickname}！（B站Toy登录）`);
    sendOnlineUsers(ws, 'general');
    sendRoomList(ws);
    broadcastUserJoin(ws);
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

    // 5) 按 toyOpenId 查找已绑定账号：绝不自动建号
    let userInfo = findUserByToyOpenId(rawOpenId);
    let legacyAccount = false;
    if (!userInfo) {
        // 兼容早期自动创建的 toy_<openId> 账号（可能尚未写入 toyOpenId 字段）
        const legacy = users.get('toy_' + rawOpenId);
        if (legacy) {
            userInfo = legacy;
            legacyAccount = true;
        }
    }

    if (!userInfo) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                code: 'TOY_NOT_BOUND',
                message: '该B站身份尚未绑定聊天室账号，请先注册或使用账号密码登录后绑定'
            }
        });
        return;
    }

    if (isUserBanned(userInfo)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: { success: false, message: `登录失败：账号已被封禁，原因：${(banInfo && banInfo.reason) || '违规操作'}` }
        });
        return;
    }

    // 绑定只是"多一种登录方式"，不修改昵称/头像：资料始终以聊天室账号为准
    userInfo.toyOpenId = rawOpenId;
    if (!userInfo.toyBoundAt) userInfo.toyBoundAt = Date.now();
    userInfo.status = 'online';
    if (fanInfo) {
        userInfo.isFollowingAuthor = fanInfo.isFollowingAuthor;
        userInfo.hasFanMedal = fanInfo.hasFanMedal;
        userInfo.fanMedalLevel = fanInfo.fanMedalLevel || 0;
        userInfo.isCharging = fanInfo.isCharging;
    }

    // 早期 toy_<openId> 自动账号：登录后引导完善用户名与密码（id/好友/消息/作品不变）
    const needUpgrade = legacyAccount || String(userInfo.username || '') === ('toy_' + rawOpenId);

    saveUsersData();

    completeToyLogin(ws, userInfo, {
        isNewUser: false,
        needUpgrade: needUpgrade,
        message: needUpgrade ? '登录成功，请完善账号信息' : `欢迎回来，${userInfo.nickname}！`
    });

    console.log(`[${new Date().toLocaleString()}] Toy登录: ${userInfo.username} (${userInfo.id})${needUpgrade ? ' [待完善账号]' : ''}`);
}

// Toy 内注册：创建聊天室账号并绑定 B站身份（无需邮箱、无需人机验证）
function handleToyRegister(ws, data) {
    data = data || {};
    const username = String(data.username || '').trim();
    const password = String(data.password || '');
    const rawOpenId = String(data.toyOpenId || '').trim();
    let avatar = String(data.avatar || '');
    const fanInfo = {
        isFollowingAuthor: !!data.isFollowingAuthor,
        hasFanMedal: !!data.hasFanMedal,
        fanMedalLevel: parseInt(data.fanMedalLevel) || 0,
        isCharging: !!data.isCharging
    };

    const fail = (msg, code) => sendMessage(ws, {
        type: 'login_result',
        data: { success: false, message: msg, code: code || 'TOY_REGISTER_FAILED' }
    });

    const unameErr = validateUsernameFormat(username);
    if (unameErr) { fail(unameErr); return; }
    if (password.length < 6) { fail('密码至少需要 6 位'); return; }
    if (!rawOpenId || rawOpenId.length < TOY_OPENID_MIN_LEN || rawOpenId.length > TOY_OPENID_MAX_LEN || !/^[\w\-]+$/.test(rawOpenId)) {
        fail('B站身份标识无效，请重试'); return;
    }
    const reservedUsernames = ['admin', 'system', 'root'];
    if (reservedUsernames.includes(username.toLowerCase())) { fail('该用户名不可注册'); return; }
    if (users.has(username) || findUserByUsername(username)) { fail('用户名已被占用，请换一个'); return; }

    const existing = findUserByToyOpenId(rawOpenId);
    if (existing) { fail('该B站身份已绑定聊天室账号，请直接使用一键登录', 'TOY_ALREADY_BOUND'); return; }

    // 头像白名单：只接受可信 URL
    if (avatar && avatar.length > 512) avatar = '';
    if (avatar && !/^https?:\/\//i.test(avatar)) avatar = '';

    const nickname = uniqueNickname(sanitizeToyNickname(data.nickname) || username, null);
    const userId = generateClientId();
    const userInfo = {
        id: userId,
        username: username,
        nickname: nickname,
        password: PASSWORD_HASH_PREFIX + hashPassword(password),
        passwordHashed: true,
        avatar: avatar,
        signature: '',
        status: 'online',
        joinedAt: Date.now(),
        isAdmin: false,
        isSuperAdmin: false,
        toyOpenId: rawOpenId,
        toyBoundAt: Date.now(),
        isToyAccount: true,
        nicknameCustomized: false,
        isFollowingAuthor: fanInfo.isFollowingAuthor,
        hasFanMedal: fanInfo.hasFanMedal,
        fanMedalLevel: fanInfo.fanMedalLevel,
        isCharging: fanInfo.isCharging
    };

    users.set(username, userInfo);
    saveUsersData();
    friendships.set(userId, new Set());
    followings.set(userId, new Set());
    userActivities.set(userId, []);

    completeToyLogin(ws, userInfo, {
        isNewUser: true,
        message: '注册成功，已绑定B站身份'
    });

    console.log(`[${new Date().toLocaleString()}] Toy注册并绑定: ${username} (${userId})`);
}

// 已登录账号绑定 B站身份（只为 Toy 内一键登录，不改任何资料）
function handleToyBind(ws, data) {
    data = data || {};
    const fail = (msg, code) => sendMessage(ws, {
        type: 'toy_bind_result',
        data: { success: false, message: msg, code: code || 'TOY_BIND_FAILED' }
    });

    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }

    const rawOpenId = String(data.toyOpenId || '').trim();
    if (!rawOpenId || rawOpenId.length < TOY_OPENID_MIN_LEN || rawOpenId.length > TOY_OPENID_MAX_LEN || !/^[\w\-]+$/.test(rawOpenId)) {
        fail('B站身份标识无效，请重试'); return;
    }

    if (userInfo.toyOpenId && userInfo.toyOpenId !== rawOpenId && data.rebind !== true) {
        fail('当前账号已绑定其他B站身份，可改绑到当前B站身份', 'TOY_ACCOUNT_BOUND_OTHER');
        return;
    }
    const owner = findUserByToyOpenId(rawOpenId);
    if (owner && String(owner.id) !== String(userInfo.id) && data.rebind !== true) {
        fail('该B站身份已绑定其他聊天室账号，可改绑到当前账号', 'TOY_OPENID_TAKEN');
        return;
    }

    // 改绑：旧账号（老 Toy 自动账号或当前账号的旧身份）先解绑，再把当前B站身份绑到本账号
    if (data.rebind === true) {
        if (owner && String(owner.id) !== String(userInfo.id)) {
            delete owner.toyOpenId;
            delete owner.toyBoundAt;
        }
        if (userInfo.toyOpenId && userInfo.toyOpenId !== rawOpenId) {
            delete userInfo.toyOpenId;
        }
    }

    if (!userInfo.toyOpenId) {
        userInfo.toyOpenId = rawOpenId;
        userInfo.toyBoundAt = Date.now();
        saveUsersData();
    }

    ws.clientData.toyBound = true;
    sendMessage(ws, {
        type: 'toy_bind_result',
        data: { success: true, message: data.rebind === true ? '已改绑到当前账号' : '绑定成功，之后可在 Toy 内一键登录', toyBound: true }
    });
    console.log(`[${new Date().toLocaleString()}] 绑定B站身份: ${userInfo.username} (${userInfo.id})`);
}

// 解绑 B站身份（自助，需验证登录密码）
function handleToyUnbind(ws, data) {
    data = data || {};
    const fail = (msg) => sendMessage(ws, {
        type: 'toy_unbind_result',
        data: { success: false, message: msg }
    });

    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }
    if (!userInfo.toyOpenId) { fail('当前账号未绑定B站身份'); return; }

    const password = String(data.password || '');
    if (!password) { fail('请输入登录密码'); return; }
    if (!verifyPassword(password, userInfo.password, userInfo.passwordHashed)) { fail('密码错误'); return; }

    delete userInfo.toyOpenId;
    delete userInfo.toyBoundAt;
    saveUsersData();

    ws.clientData.toyBound = false;
    sendMessage(ws, {
        type: 'toy_unbind_result',
        data: { success: true, message: '已解绑B站身份', toyBound: false }
    });
    console.log(`[${new Date().toLocaleString()}] 解绑B站身份: ${userInfo.username} (${userInfo.id})`);
}

// 老 Toy 自动账号完善用户名与密码（保留 id/好友/消息/作品）
function handleToyUpgrade(ws, data) {
    data = data || {};
    const fail = (msg) => sendMessage(ws, {
        type: 'toy_upgrade_result',
        data: { success: false, message: msg }
    });

    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }

    const username = String(data.username || '').trim();
    const password = String(data.password || '');
    const unameErr = validateUsernameFormat(username);
    if (unameErr) { fail(unameErr); return; }
    if (password.length < 6) { fail('密码至少需要 6 位'); return; }
    if (users.has(username) && String(users.get(username).id) !== String(userInfo.id)) {
        fail('用户名已被占用，请换一个'); return;
    }

    const oldUsername = userInfo.username;
    if (oldUsername !== username) {
        users.delete(oldUsername);
        userInfo.username = username;
        users.set(username, userInfo);
    }
    userInfo.password = PASSWORD_HASH_PREFIX + hashPassword(password);
    userInfo.passwordHashed = true;
    userInfo.upgradedFromToy = true;
    if (ws.clientData) ws.clientData.username = username;
    saveUsersData();

    sendMessage(ws, {
        type: 'toy_upgrade_result',
        data: {
            success: true,
            message: '账号已完善',
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                toyBound: !!userInfo.toyOpenId
            }
        }
    });
    console.log(`[${new Date().toLocaleString()}] Toy老账号完善: ${oldUsername} -> ${username} (${userInfo.id})`);
}

// 修改密码（无需邮箱；已有真实密码的账号需验证旧密码）
function handleChangePassword(ws, data) {
    data = data || {};
    const fail = (msg) => sendMessage(ws, {
        type: 'password_changed',
        data: { success: false, message: msg }
    });

    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }

    const oldPassword = String(data.oldPassword || '');
    const newPassword = String(data.newPassword || '');
    if (!newPassword || newPassword.length < 6) { fail('新密码至少需要 6 位'); return; }

    // 老 Toy 自动账号的密码是占位值，允许不验证旧密码直接设置
    const isPlaceholder = !userInfo.password || String(userInfo.username || '').startsWith('toy_');
    if (!isPlaceholder && !verifyPassword(oldPassword, userInfo.password, userInfo.passwordHashed)) {
        fail('原密码错误');
        return;
    }

    userInfo.password = PASSWORD_HASH_PREFIX + hashPassword(newPassword);
    userInfo.passwordHashed = true;
    saveUsersData();

    sendMessage(ws, {
        type: 'password_changed',
        data: { success: true, message: '密码已更新' }
    });
    console.log(`[${new Date().toLocaleString()}] 修改密码: ${userInfo.username} (${userInfo.id})`);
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

async function handleLoginWithEmail(ws, data) {
    const { email, code, captchaId, captchaAnswer } = data;

    // 设备类型：Toy 端登录时传 device='toy'，与网页端各占一个连接，可同时在线
    const device = (data && data.device === 'toy') ? 'toy' : 'web';
    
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
    
    // 人机验证：服务端校验自写算术验证码
    if (!verifyCaptcha(captchaId, captchaAnswer)) {
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: '登录失败：人机验证已失效，请重新点击「我不是机器人」再登录'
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
    
    let userInfo = Array.from(users.values()).find(u => u.email === email);
    if (!userInfo) {
        const du = readDiskUsersArray().find(u => u && u.email === email);
        if (du) userInfo = loadUserFromDisk(du.username);
    }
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
    
    if (isUserBanned(userInfo)) {
        const banInfo = bannedUsers.get(userInfo.id);
        sendMessage(ws, {
            type: 'login_result',
            data: {
                success: false,
                message: `登录失败：账号已被封禁，原因：${(banInfo && banInfo.reason) || '违规操作'}`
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
        titleColor: userInfo.titleColor || '',
        email: userInfo.email || '',
        status: 'online',
        joinedAt: userInfo.joinedAt,
        currentRoom: 'general',
        isAuthenticated: true,
        isAdmin: userInfo.isAdmin || false,
        isSuperAdmin: userInfo.isSuperAdmin || false,
        // 连接身份：网页端与 Toy 端各自独立，可同时在线
        connId: device === 'toy' ? (userInfo.id + '@toy') : userInfo.id,
        device: device
    };
    
    if (oldId !== userInfo.id) {
        onlineUsers.delete(oldId);
        rooms.forEach((roomInfo) => {
            roomInfo.users.delete(oldId);
        });
    }
    
    joinRoom(ws, 'general');
    
    const issuedToken = issueSessionToken(userInfo);
    sendMessage(ws, {
        type: 'login_result',
        data: {
            success: true,
            message: '登录成功',
            token: issuedToken,
            toyBound: !!userInfo.toyOpenId,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                signature: userInfo.signature || '',
                title: userInfo.title || '',
                titleColor: userInfo.titleColor || '',
                email: userInfo.email || '',
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                isAdmin: userInfo.isAdmin || false,
                isSuperAdmin: userInfo.isSuperAdmin || false,
                toyBound: !!userInfo.toyOpenId,
                isToyAccount: !!userInfo.isToyAccount
            }
        }
    });
    
    sendSystemMessage(ws, `欢迎回来，${userInfo.nickname}！`);
    sendOnlineUsers(ws, 'general');
    sendRoomList(ws);
    broadcastUserJoin(ws);
    
    console.log(`[${new Date().toLocaleString()}] 用户邮箱登录成功: ${userInfo.username} (${userInfo.id})`);
}

async function handleRegisterWithEmail(ws, data) {
    const { username, password, email, code, avatar, captchaId, captchaAnswer } = data;

    // 用户名：3-20 位，仅字母/数字/下划线（不允许中文）
    const usernameErr = validateUsernameFormat(username);
    if (usernameErr) {
        sendMessage(ws, {
            type: 'register_result',
            data: { success: false, message: '注册失败：' + usernameErr }
        });
        return;
    }
    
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
    
    // 人机验证：服务端校验自写算术验证码
    if (!verifyCaptcha(captchaId, captchaAnswer)) {
        sendMessage(ws, {
            type: 'register_result',
            data: {
                success: false,
                message: '注册失败：人机验证未通过，请刷新后重试'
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
    
    if (users.has(username) || findUserByUsername(username)) {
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

async function handleResetPassword(ws, data) {
    const { email, code, newPassword, captchaId, captchaAnswer } = data;
    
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
    
    // 人机验证：服务端校验自写算术验证码
    if (!verifyCaptcha(captchaId, captchaAnswer)) {
        sendMessage(ws, {
            type: 'reset_password_result',
            data: {
                success: false,
                message: '重置密码失败：人机验证未通过，请刷新后重试'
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
    
    let userInfo = Array.from(users.values()).find(u => u.email === email);
    if (!userInfo) {
        const du = readDiskUsersArray().find(u => u && u.email === email);
        if (du) userInfo = loadUserFromDisk(du.username);
    }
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
    // 游客只允许读取综合频道历史（限量围观），其余房间需登录
    if (!ws.clientData.isAuthenticated) {
        if (!data || data.roomId !== 'general') {
            sendMessage(ws, {
                type: 'auth_required',
                data: { message: '请先登录后再查看聊天记录' }
            });
            return;
        }
        data.limit = Math.min(Number(data.limit) || 30, 30);
    }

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
    const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), MAX_HISTORY_MESSAGES);
    sendMessage(ws, {
        type: 'history_messages',
        data: {
            roomId: roomId,
            messages: enrichHistoryMessages(history.slice(-safeLimit)), 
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
        let finalNickname = nickname;
        if (isNicknameTaken(nickname, userInfo.id)) {
            // 昵称全局唯一：Toy 账号撞名自动加后缀，普通账号提示更换
            if (userInfo.toyOpenId || userInfo.isToyAccount) {
                finalNickname = uniqueNickname(nickname, userInfo.id);
            } else {
                sendSystemMessage(ws, '该昵称已被占用，请换一个');
                return;
            }
        }
        userInfo.nickname = finalNickname;
        userInfo.nicknameCustomized = true;
        ws.clientData.nickname = finalNickname;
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
        // 同步到在线连接的 clientData（供在线列表/广播带出）
        ws.clientData.signature = signature;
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
                titleColor: userInfo.titleColor || '',
                email: userInfo.email,
                status: userInfo.status,
                joinedAt: userInfo.joinedAt,
                toyBound: !!userInfo.toyOpenId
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
                    titleColor: userInfo.titleColor || '',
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
                titleColor: user.titleColor || '',
                status: isUserOnline(user.id) ? 'online' : 'offline',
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
        titleColor: targetUser.titleColor || '',
        status: isUserOnline(targetUser.id) ? 'online' : 'offline'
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
            titleColor: ws.clientData.titleColor || '',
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
                    titleColor: friendInfo.titleColor || '',
                    status: isUserOnline(friendId) ? 'online' : 'offline'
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
                    title: u.title || '',
                    titleColor: u.titleColor || '',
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
        titleColor: u.titleColor || '',
        status: isUserOnline(u.id) ? 'online' : 'offline'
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

    // 限时禁言同样限制私聊
    const activeMutePrivate = getActiveMute(ws.clientData.id);
    if (activeMutePrivate) {
        sendMessage(ws, {
            type: 'error',
            data: {
                message: `您已被禁言，解除时间：${formatUntil(activeMutePrivate.until)}`,
                code: 'muted',
                muteUntil: activeMutePrivate.until
            }
        });
        return;
    }

    const { toUserId, content, type = 'text' } = messageData;

    console.log('handlePrivateMessage params:', { toUserId, content, type });

    if (!toUserId || !content) {
        return;
    }

    // 图片消息：data URL 不能 sanitize（会删掉 data: 前缀）也不能截断（会破坏 base64）。
    // 与房间消息一致，统一落盘为公网 URL，避免私聊历史膨胀。
    let safeContent;
    if (type === 'image') {
        if (!isSafeImageContent(content)) {
            sendSystemMessage(ws, '图片格式不支持');
            return;
        }
        const img = storeChatImage(content);
        if (!img) {
            sendSystemMessage(ws, '图片处理失败，请重试');
            return;
        }
        safeContent = img.url;
    } else {
        safeContent = truncateInput(sanitizeInput(content), 2000);
    }

    const message = {
        id: messageData.id || `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        fromUserId: ws.clientData.id,
        toUserId: toUserId,
        content: safeContent,
        type: type,
        replyTo: buildReplyTo(messageData.replyTo) || undefined,
        sender: {
            id: ws.clientData.id,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar,
            title: ws.clientData.title || '',
            titleColor: ws.clientData.titleColor || '',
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
    const onlineCount = getDistinctOnlineUserCount();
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
        const isOnline = isUserOnline(userInfo.id);
        const isBanned = bannedUsers.has(userInfo.id);
        const muteInfo = getActiveMute(userInfo.id);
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
            isMuted: !!muteInfo,
            muteInfo: muteInfo,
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
            const guestMute = getActiveMute(clientData.id);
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
                isMuted: !!guestMute,
                muteInfo: guestMute,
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

// 管理员创建用户（参考妖灵社区后台添加账号功能）
function handleAdminCreateUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_create_user_result',
            data: { success: false, message: '无权限：仅管理员可操作' }
        });
        return;
    }

    const username = String(data.username || '').trim();
    const nickname = String(data.nickname || '').trim();
    const password = String(data.password || '');
    const avatar = String(data.avatar || 'avatar1').trim() || 'avatar1';

    if (!username || username.length < 2) {
        sendMessage(ws, { type: 'admin_create_user_result', data: { success: false, message: '用户名至少 2 个字符' } });
        return;
    }
    if (!/^[\u4e00-\u9fa5a-zA-Z0-9_]{2,20}$/.test(username)) {
        sendMessage(ws, { type: 'admin_create_user_result', data: { success: false, message: '用户名只能包含中文、字母、数字或下划线（2-20位）' } });
        return;
    }
    if (!password || password.length < 6) {
        sendMessage(ws, { type: 'admin_create_user_result', data: { success: false, message: '密码至少 6 位' } });
        return;
    }
    if (users.has(username)) {
        sendMessage(ws, { type: 'admin_create_user_result', data: { success: false, message: '该用户名已被占用' } });
        return;
    }
    const reservedUsernames = ['admin', 'system', 'root'];
    if (reservedUsernames.includes(username.toLowerCase())) {
        sendMessage(ws, { type: 'admin_create_user_result', data: { success: false, message: '该用户名是保留用户名，不可使用' } });
        return;
    }

    const userId = generateClientId();
    const userInfo = {
        id: userId,
        username: username,
        nickname: nickname || username,
        password: PASSWORD_HASH_PREFIX + hashPassword(password),
        avatar: avatar,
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

    sendMessage(ws, {
        type: 'admin_create_user_result',
        data: {
            success: true,
            message: `已创建用户 ${userInfo.nickname}（${username}）`,
            user: {
                id: userInfo.id,
                username: userInfo.username,
                nickname: userInfo.nickname,
                avatar: userInfo.avatar,
                joinedAt: userInfo.joinedAt,
                isAdmin: false,
                isRegistered: true
            }
        }
    });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 创建用户: ${username} (${userId})`);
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
    // 同步写入用户记录，通行证后台与重启后仍保持封禁
    const bannedUserInfo = users.get(found.username) || findUserByIdentifier(userId);
    if (bannedUserInfo) { bannedUserInfo.banned = true; saveUsersData(); }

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
    // 同步解除用户记录上的封禁标记
    const unbannedUserInfo = findUserByIdentifier(userId);
    if (unbannedUserInfo) { unbannedUserInfo.banned = false; saveUsersData(); }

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

function handleAdminMuteUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_mute_user_result',
            data: { success: false, message: '无权限：仅管理员可操作' }
        });
        return;
    }

    const { userId, reason = '违规操作' } = data || {};
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_mute_user_result',
            data: { success: false, message: '请提供用户ID' }
        });
        return;
    }

    // 时长：优先小时，其次天；限制 5 分钟 ~ 365 天
    let hours = Number(data.durationHours);
    if (!Number.isFinite(hours) || hours <= 0) {
        hours = Number(data.durationDays) * 24;
    }
    if (!Number.isFinite(hours) || hours < 5 / 60 || hours > 365 * 24) {
        sendMessage(ws, {
            type: 'admin_mute_user_result',
            data: { success: false, message: '禁言时长需在 5 分钟到 365 天之间' }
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
            type: 'admin_mute_user_result',
            data: { success: false, message: '用户不存在' }
        });
        return;
    }

    if (isSuperAdmin(found.userInfo)) {
        sendMessage(ws, {
            type: 'admin_mute_user_result',
            data: { success: false, message: '不能禁言超级管理员账号' }
        });
        return;
    }

    if (found.userInfo.isAdmin) {
        sendMessage(ws, {
            type: 'admin_mute_user_result',
            data: { success: false, message: '不能禁言管理员账号' }
        });
        return;
    }

    const until = Date.now() + Math.round(hours * 3600 * 1000);
    const muteInfo = {
        reason: reason,
        until: until,
        mutedAt: Date.now(),
        mutedBy: ws.clientData.username
    };
    mutedUsers.set(userId, muteInfo);
    saveMutes();
    // 计入升级次数：后续再违规，小黑自动禁言时长会翻倍
    recordMute(userId);

    const durText = hours >= 24
        ? `${+(hours / 24).toFixed(1)} 天`
        : (hours >= 1 ? `${+hours.toFixed(2)} 小时` : `${Math.round(hours * 60)} 分钟`);

    if (targetWs) {
        sendMessage(targetWs, {
            type: 'mute_status',
            data: { muted: true, until: until, reason: reason }
        });
        sendSystemMessage(targetWs, `您已被禁言 ${durText}，原因：${reason}，解除时间：${formatUntil(until)}`);
    }

    sendMessage(ws, {
        type: 'admin_mute_user_result',
        data: {
            success: true,
            userId: userId,
            muteInfo: muteInfo,
            message: `已禁言用户 ${found.userInfo.nickname}（${durText}）`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 禁言用户: ${found.username} (${userId}), 时长: ${durText}, 原因: ${reason}`);
}

function handleAdminUnmuteUser(ws, data) {
    if (!isAdmin(ws)) {
        sendMessage(ws, {
            type: 'admin_unmute_user_result',
            data: { success: false, message: '无权限：仅管理员可操作' }
        });
        return;
    }

    const { userId } = data || {};
    if (!userId) {
        sendMessage(ws, {
            type: 'admin_unmute_user_result',
            data: { success: false, message: '请提供用户ID' }
        });
        return;
    }

    if (!getActiveMute(userId)) {
        sendMessage(ws, {
            type: 'admin_unmute_user_result',
            data: { success: false, message: '该用户当前未被禁言' }
        });
        return;
    }

    mutedUsers.delete(userId);
    saveMutes();

    const targetWs = getClientById(userId);
    if (targetWs) {
        sendMessage(targetWs, { type: 'mute_status', data: { muted: false } });
        sendSystemMessage(targetWs, '您的禁言已解除，现在可以正常发言了');
    }

    const found = findUserById(userId);
    const nickname = found ? found.userInfo.nickname : userId;

    sendMessage(ws, {
        type: 'admin_unmute_user_result',
        data: {
            success: true,
            userId: userId,
            message: `已解除 ${nickname} 的禁言`
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 解除禁言: ${nickname} (${userId})`);
}

function handleGetMuteStatus(ws) {
    const userId = ws.clientData && ws.clientData.id;
    const mute = getActiveMute(userId);
    sendMessage(ws, {
        type: 'mute_status',
        data: mute
            ? { muted: true, until: mute.until, reason: mute.reason }
            : { muted: false }
    });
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

// 公告按房间过滤：全员公告 + 指定房间公告
function getRoomAnnouncements(roomId) {
    return announcements
        .filter(a => !a.target || a.target === 'all' || (a.target === 'room' && a.roomId === roomId))
        .slice(-5);
}

// 进入房间时主动补发最近历史，避免客户端拉取时机不对导致聊天记录空白
function sendRoomHistory(ws, roomId) {
    if (!rooms.has(roomId)) return;
    if (!ws.clientData || (!ws.clientData.isAuthenticated && roomId !== 'general')) return;
    const history = getRoomHistory(roomId);
    const limit = ws.clientData.isAuthenticated ? MAX_HISTORY_MESSAGES : 30;
    if (history.length === 0) return;
    sendMessage(ws, {
        type: 'history_messages',
        data: {
            roomId: roomId,
            messages: enrichHistoryMessages(history.slice(-limit)),
            timestamp: Date.now()
        }
    });
    console.log(`[${new Date().toLocaleString()}] 进入房间补发历史: ${roomId} ${history.length}条 -> ${ws.clientData.nickname}`);
}

// 聊天室顶部公告条数据
function sendAnnouncements(ws, roomId) {
    sendMessage(ws, {
        type: 'announcements_list',
        data: {
            roomId: roomId,
            announcements: getRoomAnnouncements(roomId)
        }
    });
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
    saveForumData();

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

// 管理员：读取 AI 配置（密钥掩码返回）
function handleAdminGetAIConfig(ws) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    sendMessage(ws, {
        type: 'admin_ai_config',
        data: {
            success: true,
            config: aiBot.getPublicConfig()
        }
    });
}

// 管理员：保存 AI 配置
function handleAdminSetAIConfig(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    aiBot.updateConfig(data || {});
    sendMessage(ws, {
        type: 'admin_ai_config',
        data: {
            success: true,
            message: 'AI 配置已保存',
            config: aiBot.getPublicConfig()
        }
    });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 更新了罗小黑 AI 配置`);
}

// 管理员：读取 / 保存插件 Agent 配置（总开关、默认配额、插件级白名单与配额）
function handleAdminGetAgentConfig(ws) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    sendMessage(ws, {
        type: 'admin_agent_config',
        data: { success: true, config: aiAgent.getConfig(), actions: aiAgent.ACTION_CAPS }
    });
}

function handleAdminSetAgentConfig(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    const config = aiAgent.updateConfig(data || {});
    sendMessage(ws, {
        type: 'admin_agent_config',
        data: { success: true, message: '插件 Agent 配置已保存', config, actions: aiAgent.ACTION_CAPS }
    });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 更新了插件 Agent 配置`);
}

function handleAdminGetAnnouncements(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    // 后台分离：聊天室后台只看 general（含全体公告，全体公告也是从聊天室后台发的），
    // 论坛后台只看 forum。带 scope 时严格不混入另一个房间的公告。
    const scope = String((data && data.scope) || '').trim();
    let list = announcements;
    if (scope === 'forum') {
        list = announcements.filter(a => a.target === 'room' && a.roomId === 'forum');
    } else if (scope === 'general') {
        list = announcements.filter(a => a.target === 'all' || (a.target === 'room' && a.roomId === 'general'));
    }
    sendMessage(ws, {
        type: 'admin_announcements_list',
        data: { announcements: list.slice().reverse(), scope: scope || null }
    });
}

function handleAdminDeleteAnnouncement(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }
    const id = String((data && data.id) || '');
    const idx = announcements.findIndex(a => a.id === id);
    if (idx === -1) {
        sendMessage(ws, {
            type: 'admin_delete_announcement_result',
            data: { success: false, message: '公告不存在或已删除' }
        });
        return;
    }
    const removed = announcements.splice(idx, 1)[0];
    saveForumData();

    // 全端广播删除，公告条实时移除该条
    broadcast({
        type: 'announcement_deleted',
        data: { id: removed.id }
    });

    sendMessage(ws, {
        type: 'admin_delete_announcement_result',
        data: { success: true, message: '公告已删除', id: removed.id }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 删除公告: ${removed.id}`);
}

function handleAdminSendChangelog(ws, data) {
    if (!isAdmin(ws)) {
        sendSystemMessage(ws, '无权限：仅管理员可操作');
        return;
    }

    const version = String((data && data.version) || '').trim();
    let items = Array.isArray(data && data.items) ? data.items : [];
    items = items.map(t => String(t || '').trim()).filter(t => t.length > 0).slice(0, 30);

    if (!version) {
        sendMessage(ws, {
            type: 'admin_changelog_result',
            data: { success: false, message: '版本号不能为空' }
        });
        return;
    }
    if (items.length === 0) {
        sendMessage(ws, {
            type: 'admin_changelog_result',
            data: { success: false, message: '更新内容不能为空' }
        });
        return;
    }

    const entry = {
        id: `log_${Date.now()}`,
        version: version,
        items: items,
        sender: ws.clientData.nickname,
        senderId: ws.clientData.id,
        timestamp: Date.now()
    };

    changelogs.push(entry);
    if (changelogs.length > 50) {
        changelogs.splice(0, changelogs.length - 50);
    }
    saveForumData();

    // 全端广播，在线端实时更新日志面板
    broadcast({
        type: 'changelog_updated',
        data: { changelogs: changelogs.slice(-20) }
    });

    sendMessage(ws, {
        type: 'admin_changelog_result',
        data: {
            success: true,
            message: '更新日志已发布',
            changelog: entry
        }
    });

    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 发布更新日志: ${version} (${items.length} 条)`);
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
            messages: enrichHistoryMessages(recentMessages),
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

// 用户撤回自己的消息：从服务端历史移除并广播，避免刷新后「复活」
function handleRecallMessage(ws, data) {
    if (!ws.clientData.isAuthenticated) {
        sendSystemMessage(ws, '请先登录后再撤回消息');
        return;
    }

    const { roomId, messageId } = data || {};
    if (!roomId || !messageId) {
        sendSystemMessage(ws, '撤回失败：参数不完整');
        return;
    }

    const history = getRoomHistory(roomId);
    const target = history.find(m => m && ((m.data && m.data.id === messageId) || m.id === messageId));
    if (!target) {
        sendSystemMessage(ws, '消息不存在或已被撤回');
        return;
    }

    const targetSenderId = (target.data && target.data.sender && target.data.sender.id) || (target.sender && target.sender.id);
    const isOwner = String(targetSenderId) === String(ws.clientData.id);
    const moderator = isAdmin(ws) || (ws.clientData && ws.clientData.isSuperAdmin === true);
    if (!isOwner && !moderator) {
        sendSystemMessage(ws, '只能撤回自己的消息');
        return;
    }

    const ts = Number((target.data && target.data.timestamp) || target.timestamp || 0);
    if (isOwner && !moderator && ts && Date.now() - ts > 2 * 60 * 1000) {
        sendSystemMessage(ws, '消息已超过撤回时间限制（2分钟）');
        return;
    }

    if (!removeRoomHistoryMessage(roomId, messageId)) {
        sendSystemMessage(ws, '撤回失败：消息不存在');
        return;
    }

    const nickname = (target.data && target.data.sender && target.data.sender.nickname) || ws.clientData.nickname;
    broadcastToRoom(roomId, {
        type: 'message_deleted',
        data: {
            roomId: roomId,
            messageId: messageId,
            by: 'recall',
            nickname: nickname,
            byAdmin: !isOwner,
            operator: ws.clientData.nickname
        }
    });

    console.log(`[${new Date().toLocaleString()}] ${ws.clientData.nickname} ${isOwner ? '撤回' : '（管理员）撤回'}消息: ${messageId} (房间: ${roomId})`);
}

// 用户编辑自己的文本消息：更新服务端历史并广播给房间内所有人，
// 保证刷新/多端同步后仍显示编辑后的内容（带「已编辑」标记）。
function handleEditMessage(ws, data) {
    const replyFail = (message) => sendMessage(ws, {
        type: 'message_edit_result',
        data: { success: false, message: message, messageId: data && data.messageId }
    });

    if (!ws.clientData.isAuthenticated) {
        replyFail('请先登录后再编辑消息');
        return;
    }

    const { roomId, messageId } = data || {};
    const content = (data && data.content) || '';
    if (!roomId || !messageId) { replyFail('编辑失败：参数不完整'); return; }
    if (!content || !String(content).trim()) { replyFail('消息内容不能为空'); return; }

    const roomInfo = rooms.get(roomId);
    if (roomInfo && roomInfo.type === 'forum') { replyFail('该房间不支持编辑消息'); return; }

    const history = getRoomHistory(roomId);
    const target = history.find(m => m && ((m.data && m.data.id === messageId) || m.id === messageId));
    if (!target || !target.data || !target.data.id) { replyFail('消息不存在或已被撤回'); return; }
    if (target.data.type !== 'text') { replyFail('只支持编辑文本消息'); return; }

    const targetSenderId = target.data.sender && target.data.sender.id;
    const moderator = isAdmin(ws) || (ws.clientData && ws.clientData.isSuperAdmin === true);
    if (String(targetSenderId) !== String(ws.clientData.id) && !moderator) {
        replyFail('只能编辑自己的消息');
        return;
    }

    const safeContent = truncateInput(sanitizeInput(String(content)), 2000);
    if (!safeContent || !safeContent.trim()) { replyFail('消息内容不能为空'); return; }

    target.data.content = safeContent;
    target.data.edited = true;
    target.data.editedAt = Date.now();
    saveRoomHistory(roomId, history);

    broadcastToRoom(roomId, {
        type: 'message_edited',
        data: {
            roomId: roomId,
            messageId: messageId,
            content: safeContent,
            edited: true,
            editedAt: target.data.editedAt
        }
    });

    sendMessage(ws, {
        type: 'message_edit_result',
        data: { success: true, messageId: messageId }
    });

    console.log(`[${new Date().toLocaleString()}] ${ws.clientData.nickname} 编辑消息: ${messageId} (房间: ${roomId})`);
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

// 帖子 TZ 号（类似 B 站 B
const TZ_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const TZ_BASE = TZ_ALPHABET.length; // 58
const TZ_OFFSET = Math.pow(TZ_BASE, 5); // 656356768

function encodeThreadTz(id) {
    let n = Number(id);
    if (!Number.isFinite(n) || n <= 0) return '';
    n = Math.floor(n) * 131 + TZ_OFFSET + 7;
    let s = '';
    while (n > 0) {
        s = TZ_ALPHABET[n % TZ_BASE] + s;
        n = Math.floor(n / TZ_BASE);
    }
    return 'TZ' + s;
}

function decodeThreadTz(tz) {
    if (!tz || typeof tz !== 'string') return 0;
    const s = tz.trim().replace(/^TZ/i, '');
    if (!s) return 0;
    let n = 0;
    for (const ch of s) {
        const i = TZ_ALPHABET.indexOf(ch);
        if (i < 0) return 0;
        n = n * TZ_BASE + i;
        if (!Number.isSafeInteger(n)) return 0;
    }
    n = (n - TZ_OFFSET - 7) / 131;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

function serializeThread(thread, includePosts = true) {
    if (!thread) return null;
    const obj = {
        id: thread.id,
        tz: encodeThreadTz(thread.id),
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
        postCount: (thread.posts ? thread.posts.length : 0),
        workType: thread.workType || null,
        workId: thread.workId || null,
        work: thread.workId ? buildFanWorkCard(thread.workId) : null,
        publishSettings: publicPublishMeta(thread.publishSettings)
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

// ===== 同人作品 → 创作板块帖子 关联 =====
// 作品写入 fan/data/works.json，论坛帖子通过 workId 关联；这里提供轻量缓存与卡片摘要
function getFanWorksCached() {
    try {
        const stat = fs.statSync(FAN_WORKS_FILE);
        if (stat.mtimeMs !== fanWorksCache.mtime) {
            fanWorksCache = { mtime: stat.mtimeMs, works: readJSONFile(FAN_WORKS_FILE, []) || [] };
        }
    } catch (e) {
        fanWorksCache = { mtime: 0, works: [] };
    }
    return fanWorksCache.works;
}

function buildFanWorkCard(workId) {
    if (!workId) return null;
    const work = getFanWorksCached().find(w => String(w.id) === String(workId));
    if (!work) return null;
    return {
        id: work.id,
        type: work.type || 'art',
        subMode: work.subMode || '',
        title: work.title || '',
        titleColor: work.titleColor || '',
        cover: work.cover || '',
        tags: work.tags || [],
        chapterCount: work.chapterCount || 0,
        pageCount: work.pageCount || 0,
        wordCount: work.wordCount || 0,
        likeCount: work.likeCount || 0,
        favoriteCount: work.favoriteCount || 0,
        commentCount: work.commentCount || 0
    };
}

// 将单个已发布作品同步为创作板块帖子（新建或更新），并回写 work.threadId
function syncFanWorkThread(workId) {
    if (!workId) return null;
    const works = readJSONFile(FAN_WORKS_FILE, []);
    const idx = works.findIndex(w => String(w.id) === String(workId));
    if (idx < 0) return null;
    const work = works[idx];
    if (!work || work.isDraft || work.published === false) return null;

    const authorUser = users.get(work.authorId) || users.get(String(work.authorId));
    const title = String(work.title || '未命名作品').slice(0, 256);
    const description = String(work.description || '').trim();
    const content = description ? `<p>${escapeHtml(description)}</p>` : `<p>${escapeHtml(title)}</p>`;

    let thread = forumThreads.find(t => t.workId && String(t.workId) === String(work.id));
    let forumChanged = false;

    // 兼容旧数据：作品记录了 threadId，但帖子尚未写入 workId
    if (!thread && work.threadId) {
        const legacy = forumThreads.find(t => String(t.id) === String(work.threadId));
        if (legacy) {
            legacy.workId = work.id;
            legacy.workType = work.type || 'art';
            legacy.workSubMode = work.subMode || '';
            thread = legacy;
            forumChanged = true;
        }
    }

    if (thread) {
        if (thread.title !== title) { thread.title = title; forumChanged = true; }
        if (thread.content !== content) { thread.content = content; forumChanged = true; }
        if (thread.workType !== (work.type || 'art')) { thread.workType = work.type || 'art'; forumChanged = true; }
        if (thread.workSubMode !== (work.subMode || '')) { thread.workSubMode = work.subMode || ''; forumChanged = true; }
        if (forumChanged) saveForumData();
    } else {
        const now = work.createdAt || Date.now();
        const threadId = ++forumThreadIdCounter;
        thread = {
            id: threadId,
            boardId: 'tech_share',
            workId: work.id,
            workType: work.type || 'art',
            workSubMode: work.subMode || '',
            title: title,
            content: content,
            contentType: 'fan_work',
            author: {
                id: work.authorId || '',
                username: (authorUser && authorUser.username) || work.authorId || '',
                nickname: (authorUser && authorUser.nickname) || work.authorNickname || '匿名',
                avatar: (authorUser && authorUser.avatar) || work.authorAvatar || '',
                title: (authorUser && authorUser.title) || '',
                signature: (authorUser && authorUser.signature) || ''
            },
            createdAt: now,
            updatedAt: work.updatedAt || null,
            pinned: false,
            essence: false,
            locked: false,
            views: work.views || 0,
            tags: Array.isArray(work.tags) ? work.tags.slice(0, 5).map(String) : [],
            likedBy: new Set(),
            posts: []
        };
        forumThreads.push(thread);
        saveForumData();
    }

    if (String(work.threadId) !== String(thread.id)) {
        works[idx].threadId = thread.id;
        try { writeJSONFile(FAN_WORKS_FILE, works); } catch (e) { console.error('[Fan] 写回作品关联失败:', e.message); }
    }
    return thread.id;
}

// 为尚未关联帖子的已发布作品补建创作板块帖子（服务启动时执行一次，幂等）
function ensureFanWorksLinked() {
    const works = getFanWorksCached();
    if (!works || works.length === 0) return;
    works.forEach((work) => {
        if (!work || !work.id) return;
        if (work.isDraft || work.published === false) return;
        try { syncFanWorkThread(work.id); } catch (e) { console.error('[Fan] 同步创作帖子失败:', e.message); }
    });
}

function summarizeThread(thread) {
    const ps = thread.publishSettings || {};
    const restricted = ps.visibility === 'password' || ps.visibility === 'link';
    return {
        id: thread.id,
        tz: encodeThreadTz(thread.id),
        boardId: thread.boardId,
        title: thread.title,
        content: restricted ? '' : (thread.content || ''),
        restricted: restricted,
        visibility: ps.visibility || 'public',
        cover: ps.cover || '',
        icon: ps.icon || '',
        theme: ps.theme || 'dark',
        activity: !!ps.activity,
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
        workType: thread.workType || null,
        workId: thread.workId || null,
        work: thread.workId ? buildFanWorkCard(thread.workId) : null,
        publishSettings: publicPublishMeta(thread.publishSettings),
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

// 论坛编辑器图片上传：base64 写入 chat/uploads/forum/，返回可直接引用的 URL
function handleForumImageUpload(ws, data) {
    const { fileName, fileData } = data || {};
    const reply = (payload) => sendMessage(ws, {
        type: 'forum_image_uploaded',
        data: Object.assign({ fileName: fileName || '' }, payload)
    });
    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        return reply({ success: false, message: '请先登录' });
    }
    if (!fileName || !fileData) return reply({ success: false, message: '缺少文件数据' });

    const ext = path.extname(String(fileName)).toLowerCase();
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    if (!allowed.includes(ext)) return reply({ success: false, message: '仅支持 jpg / png / gif / webp' });

    const buf = Buffer.from(String(fileData).replace(/^data:image\/[a-z+]+;base64,/i, ''), 'base64');
    if (!buf.length) return reply({ success: false, message: '文件为空' });
    if (buf.length > 5 * 1024 * 1024) return reply({ success: false, message: '图片不能超过 5MB' });

    const dir = path.join(__dirname, 'uploads', 'forum');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* 目录已存在 */ }
    const uid = ws.clientData.id || 'anon';
    const name = `${uid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
    fs.writeFile(path.join(dir, name), buf, (err) => {
        if (err) {
            console.error('[Forum] 图片保存失败:', err.message);
            return reply({ success: false, message: '保存失败' });
        }
        reply({ success: true, url: `/xiaoheiwo/chat/uploads/forum/${name}`, fileName });
    });
}

function handleGetForumData(ws, payload) {
    payload = payload || {};
    const page = Math.max(1, parseInt(payload.page, 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(payload.pageSize, 10) || 20));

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

    const lastActiveTime = (t) => (t.posts && t.posts.length > 0) ? t.posts[t.posts.length - 1].createdAt : t.createdAt;

    // 置顶帖单独下发（首页固定在最前），不参与「最近帖子」分页，避免重复/挤占分页
    const pinned = forumThreads
        .filter(t => t.pinned)
        .slice()
        .sort((a, b) => lastActiveTime(b) - lastActiveTime(a))
        .map(t => summarizeThread(t));

    // 最近帖子：按最后回复时间排序，不限创建时间，确保旧帖也能在首页显示
    const sortedRecent = forumThreads
        .filter(t => !t.pinned)
        .slice()
        .sort((a, b) => lastActiveTime(b) - lastActiveTime(a));
    const recentTotal = sortedRecent.length;
    const recent = sortedRecent
        .slice((page - 1) * pageSize, page * pageSize)
        .map(t => summarizeThread(t));

    sendMessage(ws, {
        type: 'forum_data',
        data: {
            boards: boardStats,
            hotThreads: hot,
            recentThreads: recent,
            page: page,
            pageSize: pageSize,
            recentTotal: recentTotal,
            pinnedThreads: pinned,
            totalThreads: forumThreads.length,
            // 论坛公告独立：只下发发布到论坛的公告（聊天室公告不进入论坛）
            announcements: announcements
                .filter(a => a.target === 'room' && a.roomId === 'forum')
                .slice(-5),
            changelogs: changelogs.slice(-20),
            // 站点侧栏（站点数据 / 最新注册 / 签到状态）
            sidebar: buildForumSidebarData(ws.clientData && ws.clientData.isAuthenticated ? ws.clientData.id : null),
            timestamp: Date.now()
        }
    });
}

// 签到：每人每天一次，连签第 2 天起按规则加成长分
function handleForumCheckin(ws) {
    if (!requireForumAuth(ws)) return;
    const userId = ws.clientData.id;
    const result = performCheckin(userId);
    if (!result.success) {
        sendMessage(ws, {
            type: 'forum_checkin_result',
            data: {
                success: false,
                alreadyChecked: !!result.alreadyChecked,
                message: result.message,
                checkin: buildForumSidebarData(userId).checkin,
                timestamp: Date.now()
            }
        });
        return;
    }
    sendMessage(ws, {
        type: 'forum_checkin_result',
        data: {
            success: true,
            gained: result.gained,
            message: result.message,
            checkin: buildForumSidebarData(userId).checkin,
            timestamp: Date.now()
        }
    });
}

function handleGetCheckinLog(ws) {
    if (!requireForumAuth(ws)) return;
    const rec = getCheckinRecord(ws.clientData.id);
    sendMessage(ws, {
        type: 'checkin_log',
        data: {
            ledger: (rec.ledger || []).slice().reverse().slice(0, 30),
            balance: rec.points || 0,
            totalDays: rec.totalDays || 0,
            streak: rec.streak || 0,
            timestamp: Date.now()
        }
    });
}

// 登录后单独刷新侧栏（不改动论坛主视图）
function handleGetForumSidebar(ws) {
    sendMessage(ws, {
        type: 'forum_sidebar',
        data: {
            sidebar: buildForumSidebarData(ws.clientData && ws.clientData.isAuthenticated ? ws.clientData.id : null),
            timestamp: Date.now()
        }
    });
}


// 拉取 B站 用户名片：昵称 / 头像 / 签名 / 粉丝数 / 投稿数
function fetchBilibiliCard(uid) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const done = (fn, val) => { if (settled) return; settled = true; fn(val); };
        const url = `https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(uid)}&photo=false`;
        const req = https.get(url, {
            timeout: 8000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': `https://space.bilibili.com/${uid}`
            }
        }, (res) => {
            let raw = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
                raw += chunk;
                if (raw.length > 512 * 1024) { req.destroy(); done(reject, new Error('B站接口返回数据过大')); }
            });
            res.on('end', () => {
                try {
                    const json = JSON.parse(raw);
                    if (!json || json.code !== 0 || !json.data || !json.data.card) {
                        done(reject, new Error((json && json.message) || 'B站账号不存在'));
                        return;
                    }
                    const card = json.data.card;
                    done(resolve, {
                        uid: String(card.mid || uid),
                        name: String(card.name || ''),
                        avatar: String(card.face || '').replace(/^http:\/\//, 'https://'),
                        sign: String(card.sign || ''),
                        fans: Number(json.data.follower) || Number(card.fans) || 0,
                        archiveCount: Number(json.data.archive_count) || 0
                    });
                } catch (e) {
                    done(reject, new Error('B站接口返回异常'));
                }
            });
        });
        req.on('timeout', () => { req.destroy(); done(reject, new Error('B站接口超时，请稍后重试')); });
        req.on('error', (e) => done(reject, new Error(e.message || '无法连接 B站接口')));
    });
}

function serializeBiliAccount(account, isSelf) {
    if (!account || !account.uid) return { bound: false };
    return {
        bound: true,
        uid: String(account.uid),
        name: account.name || '',
        avatar: account.avatar || '',
        fans: Number(account.fans) || 0,
        archiveCount: Number(account.archiveCount) || 0,
        verified: !!account.verified,
        upVerified: !!account.upVerified,
        upVerifiedAt: account.upVerifiedAt || null,
        pendingCode: isSelf ? (account._pendingCode || '') : ''
    };
}

function serializeOfficialVerify(ov, isSelf) {
    if (!ov || !ov.status || ov.status === 'none') return { status: 'none' };
    const out = {
        status: ov.status, // draft | pending | approved | rejected
        siteName: ov.siteName || '',
        siteUrl: ov.siteUrl || '',
        role: ov.role || '',
        label: ov.status === 'approved' ? (ov.label || '') : '',
        appliedAt: ov.appliedAt || null,
        reviewedAt: ov.reviewedAt || null
    };
    if (isSelf) {
        out.proofUrl = ov.proofUrl || '';
        out.proofCode = ov.proofCode || '';
        out.codeExpires = ov.codeExpires || null;
        out.rejectReason = ov.rejectReason || '';
    }
    return out;
}

function buildProfileOverview(ws, targetUser, requestedId) {
    const uid = targetUser.id;
    let posts = 0;
    let replies = 0;
    let likes = 0;
    const recentReplies = [];
    for (const t of forumThreads) {
        if (!t) continue;
        if (t.author && String(t.author.id) === String(uid)) {
            posts++;
            if (t.likedBy) likes += t.likedBy.size || 0;
        }
        if (Array.isArray(t.posts)) {
            for (const p of t.posts) {
                if (!p || !p.author || String(p.author.id) !== String(uid)) continue;
                replies++;
                if (p.likedBy) likes += p.likedBy.size || 0;
                if (recentReplies.length < 100) {
                    recentReplies.push({
                        threadId: t.id,
                        threadTitle: t.title || '',
                        content: String(p.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120),
                        createdAt: p.createdAt || 0
                    });
                }
            }
        }
    }
    recentReplies.sort((a, b) => b.createdAt - a.createdAt);
    const follow = getFollowStats(uid);
    const rec = getCheckinRecord(uid);
    const isSelf = !!(ws.clientData && ws.clientData.isAuthenticated && String(ws.clientData.id) === String(uid));
    const bili = targetUser.biliAccount || null;
    const pending = targetUser.biliPending || null;
    const pendingValid = !!(pending && pending.expires > Date.now());
    const activity = posts + replies + likes;
    return {
        success: true,
        requestedId: requestedId ? String(requestedId) : '',
        userId: uid,
        username: targetUser.username || uid,
        role: targetUser.isAdmin ? '管理员' : '普通用户',
        joinedAt: targetUser.joinedAt || null,
        email: isSelf ? (targetUser.email || '') : '',
        isSelf: isSelf,
        level: Math.max(1, Math.min(99, 1 + Math.floor(activity / 20))),
        counts: {
            posts: posts,
            replies: replies,
            favorites: 0,
            following: follow.following,
            followers: follow.followers,
            likes: likes
        },
        points: Number(rec.points) || 0,
        streak: Number(rec.streak) || 0,
        totalCheckinDays: Number(rec.totalDays) || 0,
        recentReplies: recentReplies.slice(0, 20),
        bili: serializeBiliAccount(bili, isSelf),
        official: serializeOfficialVerify(targetUser.officialVerify, isSelf),
        biliPendingUid: isSelf && pendingValid ? String(pending.uid) : '',
        timestamp: Date.now()
    };
}

function handleGetProfileOverview(ws, data) {
    const identifier = data && (data.userId || data.identifier);
    if (!identifier) {
        sendMessage(ws, { type: 'profile_overview', data: { success: false, message: '缺少用户标识', timestamp: Date.now() } });
        return;
    }
    const targetUser = findUserByIdentifier(String(identifier));
    if (!targetUser) {
        sendMessage(ws, { type: 'profile_overview', data: { success: false, message: '用户不存在', timestamp: Date.now() } });
        return;
    }
    sendMessage(ws, { type: 'profile_overview', data: buildProfileOverview(ws, targetUser, String(identifier)) });
}

// B站绑定第一步：校验 UID 并生成归属验证码
async function handleStartBiliBind(ws, data) {
    const fail = (msg) => sendMessage(ws, { type: 'bili_bind_started', data: { success: false, message: msg, timestamp: Date.now() } });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }
    const uid = String((data && data.uid) || '').trim();
    if (!/^\d{3,20}$/.test(uid)) { fail('请输入正确的 B站 UID（纯数字）'); return; }

    let card;
    try {
        card = await fetchBilibiliCard(uid);
    } catch (e) {
        fail(e.message || '无法获取 B站 账号信息');
        return;
    }
    for (const u of users.values()) {
        if (u.biliAccount && String(u.biliAccount.uid) === card.uid && String(u.id) !== String(userInfo.id)) {
            fail('该 B站 账号已绑定其他用户');
            return;
        }
    }
    const code = 'XHW-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    userInfo.biliPending = {
        uid: card.uid,
        code: code,
        name: card.name,
        avatar: card.avatar,
        fans: card.fans,
        archiveCount: card.archiveCount,
        expires: Date.now() + 10 * 60 * 1000
    };
    saveUsersData();
    sendMessage(ws, {
        type: 'bili_bind_started',
        data: {
            success: true,
            code: code,
            uid: card.uid,
            name: card.name,
            avatar: card.avatar,
            fans: card.fans,
            archiveCount: card.archiveCount,
            currentSign: card.sign,
            timestamp: Date.now()
        }
    });
}

// B站绑定第二步：校验验证码是否出现在 B站 个人签名中
async function handleVerifyBiliBind(ws) {
    const fail = (msg) => sendMessage(ws, { type: 'bili_bind_result', data: { success: false, message: msg, timestamp: Date.now() } });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }
    const pending = userInfo.biliPending;
    if (!pending || !pending.uid || pending.expires < Date.now()) {
        userInfo.biliPending = null;
        saveUsersData();
        fail('验证码已过期，请重新获取');
        return;
    }

    let card;
    try {
        card = await fetchBilibiliCard(pending.uid);
    } catch (e) {
        fail(e.message || '无法获取 B站 账号信息');
        return;
    }
    const sign = String(card.sign || '').toUpperCase();
    if (!sign || sign.indexOf(String(pending.code).toUpperCase()) === -1) {
        fail('未在 B站 个人签名中找到验证码，请修改签名后重试');
        return;
    }

    const prevUpVerified = !!(userInfo.biliAccount && String(userInfo.biliAccount.uid) === String(pending.uid) && userInfo.biliAccount.upVerified);
    userInfo.biliAccount = {
        uid: card.uid,
        name: card.name,
        avatar: card.avatar,
        fans: card.fans,
        archiveCount: card.archiveCount,
        verified: true,
        verifiedAt: Date.now(),
        upVerified: prevUpVerified,
        upVerifiedAt: prevUpVerified ? (userInfo.biliAccount.upVerifiedAt || Date.now()) : null
    };
    userInfo.biliPending = null;
    saveUsersData();
    sendMessage(ws, {
        type: 'bili_bind_result',
        data: {
            success: true,
            message: 'B站账号绑定成功',
            bili: serializeBiliAccount(userInfo.biliAccount, true),
            timestamp: Date.now()
        }
    });
    console.log(`[${new Date().toLocaleString()}] 绑定B站账号: ${userInfo.username} -> ${card.uid} (${card.name})`);
}

function handleUnbindBili(ws) {
    const fail = (msg) => sendMessage(ws, { type: 'bili_unbind_result', data: { success: false, message: msg, timestamp: Date.now() } });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }
    userInfo.biliAccount = null;
    userInfo.biliPending = null;
    saveUsersData();
    sendMessage(ws, { type: 'bili_unbind_result', data: { success: true, message: '已解绑 B站 账号', timestamp: Date.now() } });
}

// B站UP认证：粉丝 ≥500 且投稿 ≥10 个视频
async function handleApplyBiliUp(ws) {
    const fail = (msg, extra) => sendMessage(ws, { type: 'bili_up_result', data: Object.assign({ success: false, message: msg, timestamp: Date.now() }, extra || {}) });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { fail('请先登录'); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { fail('用户不存在'); return; }
    const account = userInfo.biliAccount;
    if (!account || !account.verified) { fail('请先绑定并验证 B站 账号'); return; }
    if (account.upVerified) { fail('你已获得认证'); return; }

    let card;
    try {
        card = await fetchBilibiliCard(account.uid);
    } catch (e) {
        fail(e.message || '无法获取 B站 账号信息');
        return;
    }
    account.name = card.name || account.name;
    account.avatar = card.avatar || account.avatar;
    account.fans = card.fans;
    account.archiveCount = card.archiveCount;
    if (card.fans < 500 || card.archiveCount < 10) {
        saveUsersData();
        fail(`暂不满足认证条件：粉丝 ${card.fans}/500，投稿 ${card.archiveCount}/10`, {
            fans: card.fans,
            archiveCount: card.archiveCount
        });
        return;
    }
    account.upVerified = true;
    account.upVerifiedAt = Date.now();
    saveUsersData();
    sendMessage(ws, {
        type: 'bili_up_result',
        data: {
            success: true,
            message: 'B站UP认证已通过',
            bili: serializeBiliAccount(account, true),
            timestamp: Date.now()
        }
    });
    console.log(`[${new Date().toLocaleString()}] B站UP认证通过: ${userInfo.username} (${account.uid})`);
}

const OFFICIAL_VERIFY_ROLES = ['站长', '管理员', '版主', '开发者', '媒体', '其他'];
const OFFICIAL_CODE_TTL = 30 * 60 * 1000;

function isHttpUrl(value) {
    if (typeof value !== 'string') return false;
    const s = value.trim();
    if (s.length < 8 || s.length > 300) return false;
    return /^https?:\/\/[^\s<>"']+$/i.test(s);
}

function generateOfficialCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return 'XHW-VERIFY-' + code;
}

function sendToUserSockets(userId, message) {
    const payload = JSON.stringify(message);
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.clientData && String(client.clientData.id) === String(userId)) {
            client.send(payload);
        }
    });
}

function notifyAdmins(message) {
    const payload = JSON.stringify(message);
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN && client.clientData && client.clientData.isAdmin) {
            client.send(payload);
        }
    });
}

function handleStartOfficialVerify(ws, data) {
    const reply = (payload) => sendMessage(ws, { type: 'official_verify_started', data: Object.assign({ timestamp: Date.now() }, payload) });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { reply({ success: false, message: '请先登录' }); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { reply({ success: false, message: '用户不存在' }); return; }

    const current = userInfo.officialVerify;
    if (current && current.status === 'approved') {
        reply({ success: false, message: '你已获得官方认证', official: serializeOfficialVerify(current, true) });
        return;
    }

    let siteName = String((data && data.siteName) || '').trim();
    let siteUrl = String((data && data.siteUrl) || '').trim();
    let role = String((data && data.role) || '').trim();

    if (current && current.status === 'pending') {
        // 审核中重复点击：直接回显已提交的信息与验证码
        reply({
            success: true,
            message: '申请正在审核中',
            code: current.proofCode || '',
            expiresAt: current.codeExpires || 0,
            official: serializeOfficialVerify(current, true)
        });
        return;
    }

    // 沿用驳回/草稿时的信息，便于用户修改后重新生成
    if (!siteName && current && current.siteName) siteName = current.siteName;
    if (!siteUrl && current && current.siteUrl) siteUrl = current.siteUrl;
    if (!role && current && current.role) role = current.role;

    if (siteName.length < 2 || siteName.length > 40) { reply({ success: false, message: '站点名称需 2-40 个字符' }); return; }
    if (!isHttpUrl(siteUrl)) { reply({ success: false, message: '站点网址需以 http:// 或 https:// 开头' }); return; }
    if (!OFFICIAL_VERIFY_ROLES.includes(role)) { reply({ success: false, message: '请选择身份角色' }); return; }

    const code = generateOfficialCode();
    const now = Date.now();
    userInfo.officialVerify = {
        status: 'draft',
        siteName: sanitizeInput(siteName),
        siteUrl: siteUrl,
        role: role,
        proofCode: code,
        codeExpires: now + OFFICIAL_CODE_TTL,
        appliedAt: now,
        proofUrl: '',
        rejectReason: ''
    };
    saveUsersData();

    reply({
        success: true,
        message: '验证码已生成',
        code: code,
        expiresAt: now + OFFICIAL_CODE_TTL,
        official: serializeOfficialVerify(userInfo.officialVerify, true)
    });
}

function handleSubmitOfficialVerify(ws, data) {
    const reply = (payload) => sendMessage(ws, { type: 'official_verify_submitted', data: Object.assign({ timestamp: Date.now() }, payload) });
    if (!ws.clientData || !ws.clientData.isAuthenticated) { reply({ success: false, message: '请先登录' }); return; }
    const userInfo = findUserByIdentifier(ws.clientData.id);
    if (!userInfo) { reply({ success: false, message: '用户不存在' }); return; }

    const ov = userInfo.officialVerify;
    if (!ov || !ov.siteName) { reply({ success: false, message: '请先填写认证信息并生成验证码' }); return; }
    if (ov.status === 'approved') { reply({ success: false, message: '你已获得官方认证' }); return; }
    if (ov.status === 'pending') { reply({ success: false, message: '申请正在审核中，请勿重复提交' }); return; }
    if (!ov.codeExpires || ov.codeExpires < Date.now()) {
        reply({ success: false, message: '验证码已过期，请重新生成' });
        return;
    }
    const proofUrl = String((data && data.proofUrl) || '').trim();
    if (!isHttpUrl(proofUrl)) { reply({ success: false, message: '证明链接需以 http:// 或 https:// 开头' }); return; }

    ov.status = 'pending';
    ov.proofUrl = proofUrl;
    ov.submittedAt = Date.now();
    ov.rejectReason = '';
    saveUsersData();

    reply({
        success: true,
        message: '认证申请已提交，请等待管理员审核',
        official: serializeOfficialVerify(ov, true)
    });

    notifyAdmins({
        type: 'official_verify_new',
        data: {
            userId: userInfo.id,
            username: userInfo.username || '',
            nickname: userInfo.nickname || userInfo.username || '',
            avatar: userInfo.avatar || '',
            siteName: ov.siteName,
            siteUrl: ov.siteUrl,
            role: ov.role,
            proofUrl: ov.proofUrl,
            proofCode: ov.proofCode,
            submittedAt: ov.submittedAt,
            timestamp: Date.now()
        }
    });
    console.log(`[${new Date().toLocaleString()}] 官方认证申请: ${userInfo.username} - ${ov.siteName} (${ov.role})`);
}

function handleAdminGetVerifyRequests(ws) {
    if (!isAdmin(ws)) { sendSystemMessage(ws, '无权限：仅管理员可操作'); return; }
    const pending = [];
    const processed = [];
    for (const user of users.values()) {
        const ov = user.officialVerify;
        if (!ov || !ov.status || ov.status === 'none' || ov.status === 'draft') continue;
        const item = {
            userId: user.id,
            username: user.username || '',
            nickname: user.nickname || user.username || '',
            avatar: user.avatar || '',
            status: ov.status,
            siteName: ov.siteName || '',
            siteUrl: ov.siteUrl || '',
            role: ov.role || '',
            proofUrl: ov.proofUrl || '',
            proofCode: ov.proofCode || '',
            label: ov.label || '',
            rejectReason: ov.rejectReason || '',
            submittedAt: ov.submittedAt || ov.appliedAt || 0,
            reviewedAt: ov.reviewedAt || null,
            reviewer: ov.reviewer || ''
        };
        if (ov.status === 'pending') pending.push(item);
        else processed.push(item);
    }
    pending.sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));
    processed.sort((a, b) => (b.reviewedAt || 0) - (a.reviewedAt || 0));
    sendMessage(ws, {
        type: 'admin_verify_requests',
        data: { pending: pending, processed: processed.slice(0, 50), timestamp: Date.now() }
    });
}

function handleAdminReviewVerify(ws, data) {
    const reply = (payload) => sendMessage(ws, { type: 'admin_verify_result', data: Object.assign({ timestamp: Date.now() }, payload) });
    if (!isAdmin(ws)) { reply({ success: false, message: '无权限：仅管理员可操作' }); return; }

    const targetId = String((data && data.userId) || '').trim();
    const action = String((data && data.action) || '').trim();
    const target = findUserByIdentifier(targetId);
    if (!target) { reply({ success: false, message: '用户不存在' }); return; }
    const ov = target.officialVerify;
    if (!ov || !ov.siteName) { reply({ success: false, message: '该用户没有认证申请' }); return; }

    if (action === 'approve') {
        const label = sanitizeInput(String((data && data.label) || '').trim()).slice(0, 12);
        if (!label) { reply({ success: false, message: '请填写认证标签（最多12字）' }); return; }
        ov.status = 'approved';
        ov.label = label;
        ov.reviewedAt = Date.now();
        ov.reviewer = ws.clientData.username || '';
        ov.rejectReason = '';
    } else if (action === 'reject') {
        const reason = sanitizeInput(String((data && data.reason) || '').trim()).slice(0, 100);
        if (!reason) { reply({ success: false, message: '请填写驳回原因' }); return; }
        ov.status = 'rejected';
        ov.rejectReason = reason;
        ov.reviewedAt = Date.now();
        ov.reviewer = ws.clientData.username || '';
    } else if (action === 'revoke') {
        // 保留记录用于审核历史，但不再生效
        ov.status = 'revoked';
        ov.label = '';
        ov.reviewedAt = Date.now();
        ov.reviewer = ws.clientData.username || '';
    } else {
        reply({ success: false, message: '未知操作' });
        return;
    }
    saveUsersData();

    reply({ success: true, message: action === 'approve' ? '已通过认证' : (action === 'reject' ? '已驳回认证' : '已撤回认证'), userId: target.id, status: ov.status });
    sendToUserSockets(target.id, {
        type: 'official_verify_result',
        data: { success: true, action: action, official: serializeOfficialVerify(ov, true), timestamp: Date.now() }
    });
    broadcast({ type: 'official_verify_updated', data: { userId: target.id, status: ov.status, timestamp: Date.now() } });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} ${action} 认证: ${target.username}`);
}


function handleAdminFindVerifyUser(ws, data) {
    const reply = (payload) => sendMessage(ws, { type: 'admin_verify_user', data: Object.assign({ timestamp: Date.now() }, payload) });
    if (!isAdmin(ws)) { reply({ success: false, message: '无权限：仅管理员可操作' }); return; }
    const ident = String((data && data.identifier) || '').trim();
    if (!ident) { reply({ success: false, message: '请输入用户名或昵称' }); return; }

    let user = findUserByIdentifier(ident);
    if (!user) {
        const lower = ident.toLowerCase();
        for (const u of users.values()) {
            if (String(u.nickname || '').toLowerCase() === lower || String(u.username || '').toLowerCase() === lower) {
                user = u;
                break;
            }
        }
    }
    if (!user) { reply({ success: false, message: '未找到该用户，请检查用户名或昵称' }); return; }

    const ov = user.officialVerify || { status: 'none' };
    reply({
        success: true,
        user: {
            userId: user.id,
            username: user.username || '',
            nickname: user.nickname || user.username || '',
            avatar: user.avatar || '',
            status: ov.status || 'none',
            label: ov.status === 'approved' ? (ov.label || '') : '',
            siteName: ov.status === 'approved' ? (ov.siteName || '') : '',
            role: ov.status === 'approved' ? (ov.role || '') : ''
        }
    });
}

function handleAdminGrantVerify(ws, data) {
    const reply = (payload) => sendMessage(ws, { type: 'admin_verify_granted', data: Object.assign({ timestamp: Date.now() }, payload) });
    if (!isAdmin(ws)) { reply({ success: false, message: '无权限：仅管理员可操作' }); return; }

    const targetId = String((data && (data.userId || data.identifier)) || '').trim();
    const target = findUserByIdentifier(targetId);
    if (!target) { reply({ success: false, message: '用户不存在' }); return; }

    const label = sanitizeInput(String((data && data.label) || '').trim()).slice(0, 12);
    if (!label) { reply({ success: false, message: '请填写认证标签（最多12字）' }); return; }
    const siteName = sanitizeInput(String((data && data.siteName) || '').trim()).slice(0, 40) || '管理员授予';

    const now = Date.now();
    target.officialVerify = {
        status: 'approved',
        label: label,
        siteName: siteName,
        role: '',
        siteUrl: '',
        proofCode: '',
        codeExpires: 0,
        appliedAt: now,
        submittedAt: now,
        reviewedAt: now,
        reviewer: ws.clientData.username || '',
        rejectReason: '',
        source: 'admin'
    };
    saveUsersData();

    reply({
        success: true,
        message: `已为 ${target.nickname || target.username} 开通官方认证`,
        userId: target.id,
        official: serializeOfficialVerify(target.officialVerify, true)
    });
    sendToUserSockets(target.id, {
        type: 'official_verify_result',
        data: { success: true, action: 'approve', official: serializeOfficialVerify(target.officialVerify, true), timestamp: now }
    });
    broadcast({ type: 'official_verify_updated', data: { userId: target.id, status: 'approved', timestamp: now } });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 直接授予认证: ${target.username} (${label})`);
}

// 后台「头衔管理」：参照认证授予流程，按用户名/昵称查找用户
function handleAdminFindTitleUser(ws, data) {
    const reply = (payload) => sendMessage(ws, {
        type: 'admin_title_user',
        data: Object.assign({ timestamp: Date.now() }, payload)
    });
    if (!isAdmin(ws)) { reply({ success: false, message: '无权限：仅管理员可操作' }); return; }
    const ident = String((data && data.identifier) || '').trim();
    if (!ident) { reply({ success: false, message: '请输入用户名或昵称' }); return; }
    let user = findUserByIdentifier(ident);
    if (!user) {
        const lower = ident.toLowerCase();
        for (const u of users.values()) {
            if (String(u.nickname || '').toLowerCase() === lower || String(u.username || '').toLowerCase() === lower) {
                user = u;
                break;
            }
        }
    }
    if (!user) { reply({ success: false, message: '未找到该用户，请检查用户名或昵称' }); return; }
    reply({
        success: true,
        user: {
            userId: user.id,
            username: user.username || '',
            nickname: user.nickname || user.username || '',
            avatar: user.avatar || '',
            title: user.title || '',
            titleColor: user.titleColor || '',
        }
    });
}

function handleAdminSetUserTitle(ws, data) {
    const reply = (payload) => sendMessage(ws, {
        type: 'admin_title_set_result',
        data: Object.assign({ timestamp: Date.now() }, payload)
    });
    if (!isAdmin(ws)) { reply({ success: false, message: '无权限：仅管理员可操作' }); return; }
    const targetId = String((data && (data.userId || data.identifier)) || '').trim();
    const target = findUserByIdentifier(targetId);
    if (!target) { reply({ success: false, message: '用户不存在' }); return; }
    const title = sanitizeInput(String((data && data.title) || '').trim()).slice(0, 12);
    // 已下线的头衔不允许再通过后台发出
    if (title === '\u63d2\u4ef6\u8fbe\u4eba') { reply({ success: false, message: '该头衔已停用' }); return; }
    const rawColor = String((data && data.titleColor) || '').trim();
    let color = '';
    if (rawColor) {
        if (!/^#?(?:[0-9a-f]{6}|[0-9a-f]{3})$/i.test(rawColor)) {
            reply({ success: false, message: '颜色格式不正确，请输入十六进制色值' }); return;
        }
        color = (rawColor.startsWith('#') ? rawColor : '#' + rawColor).toLowerCase();
    }
    if (!title) color = '';
    target.title = title;
    target.titleColor = color;
    saveUsersData();
    applyTitleToOnlineClients(target.id, title, color);
    onlineUsers.forEach((client) => {
        if (client.clientData && String(client.clientData.id) === String(target.id)) {
            sendMessage(client, {
                type: 'title_granted',
                data: {
                    success: true,
                    title: title,
                    titleColor: color,
                    message: title ? ('管理员已为你设置小标签：' + title) : '管理员已撤销你的小标签',
                    timestamp: Date.now()
                }
            });
        }
    });
    reply({ success: true, message: title ? ('已设置小标签：' + title) : '已撤销用户小标签', userId: target.id, title: title, titleColor: color });
    console.log(`[${new Date().toLocaleString()}] 管理员 ${ws.clientData.username} 设置头衔: ${target.username} -> ${title || '(清除)'}${color ? ' (' + color + ')' : ''}`);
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

    const lastActive = (t) => (t.posts && t.posts.length > 0) ? t.posts[t.posts.length - 1].createdAt : t.createdAt;
    const pinned = forumThreads
        .filter(t => t.boardId === boardId && t.pinned)
        .filter(t => !(t.publishSettings && t.publishSettings.visibility === 'link'))
        .sort((a, b) => lastActive(b) - lastActive(a));
    const rest = forumThreads
        .filter(t => t.boardId === boardId && !t.pinned)
        .filter(t => !(t.publishSettings && t.publishSettings.visibility === 'link'))
        .sort((a, b) => lastActive(b) - lastActive(a));

    const total = pinned.length + rest.length;
    // 置顶帖只占第一页；后续页从普通帖的剩余位置继续，避免重复或漏帖
    const firstPageRestCount = Math.max(0, pageSize - pinned.length);
    const start = page === 1 ? 0 : firstPageRestCount + (page - 2) * pageSize;
    const ordered = page === 1
        ? pinned.concat(rest.slice(0, firstPageRestCount))
        : rest.slice(start, start + pageSize);
    const list = ordered.map(t => summarizeThread(t));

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

    const thread = forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '帖子不存在或已被删除', timestamp: Date.now() }
        });
        return;
    }

    // ===== 访问控制：密码 / 链接 / 仅客户端 =====
    const ps = thread.publishSettings || {};
    const requesterId = ws.clientData && ws.clientData.id;
    const isOwner = requesterId && thread.author && String(thread.author.id) === String(requesterId);
    const isAdminUser = !!(ws.clientData && (ws.clientData.isAdmin || ws.clientData.isSuperAdmin));
    const privileged = isOwner || isAdminUser;

    if (ps.visibility === 'password' && ps.passwordHash && !privileged) {
        if (!verifyAccessCode(data && data.accessPassword, ps.passwordHash)) {
            sendMessage(ws, {
                type: 'forum_thread_password_required',
                data: {
                    threadId: thread.id,
                    visibility: 'password',
                    preview: summarizeThread(thread),
                    message: '该帖子需要访问密码',
                    timestamp: Date.now()
                }
            });
            return;
        }
    }
    if (ps.accessScope === 'app' && !privileged) {
        const clientType = (data && data.clientType) || (ws.clientData && ws.clientData.clientType) || '';
        if (clientType !== 'app' && clientType !== 'toy') {
            sendMessage(ws, {
                type: 'forum_error',
                data: { message: '该内容仅在客户端内可访问', restricted: true, timestamp: Date.now() }
            });
            return;
        }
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
        author: enrichAuthor(p.author),
        createdAt: p.createdAt,
        updatedAt: p.updatedAt || null,
        floor: p.floor || 1,
        likeCount: (p.likedBy ? p.likedBy.size : 0),
        likedByMe: currentUserId && p.likedBy ? p.likedBy.has(currentUserId) : false
    }));

    const threadSummary = serializeThread(thread, false);
    threadSummary.likedByMe = likedByMe;
    threadSummary.board = board || null;

    // 左侧栏：作者数据（发帖/评论/积分/连签/等级）
    let authorStats = null;
    const authorId = thread.author && thread.author.id;
    if (authorId) {
        let authorPosts = 0;
        let authorReplies = 0;
        let authorLikes = 0;
        for (const t of forumThreads) {
            if (t.author && String(t.author.id) === String(authorId)) {
                authorPosts++;
                if (t.likedBy) authorLikes += t.likedBy.size || 0;
            }
            if (Array.isArray(t.posts)) {
                for (const p of t.posts) {
                    if (p.author && String(p.author.id) === String(authorId)) {
                        authorReplies++;
                        if (p.likedBy) authorLikes += p.likedBy.size || 0;
                    }
                }
            }
        }
        const rec = getCheckinRecord(authorId);
        const activity = authorPosts + authorReplies + authorLikes;
        authorStats = {
            posts: authorPosts,
            replies: authorReplies,
            likes: authorLikes,
            points: Number(rec.points) || 0,
            streak: Number(rec.streak) || 0,
            level: Math.max(1, Math.min(99, 1 + Math.floor(activity / 20)))
        };
    }

    // 左侧栏：TA 的其他帖子（公开可见，按时间倒序）
    const authorThreads = authorId
        ? forumThreads
            .filter(t => t && t.id !== thread.id
                && t.author && String(t.author.id) === String(authorId)
                && (!t.publishSettings || !t.publishSettings.visibility || t.publishSettings.visibility === 'public'))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
            .slice(0, 6)
            .map(t => ({
                id: t.id,
                tz: encodeThreadTz(t.id),
                title: (t.publishSettings && t.publishSettings.name) || t.title || '',
                createdAt: t.createdAt || 0,
                postCount: (t.posts ? t.posts.length : 0)
            }))
        : [];

    // 右侧栏：同板块热议（按回复数、点赞数排序）
    const related = forumThreads
        .filter(t => t && t.id !== thread.id && t.boardId === thread.boardId)
        .map(t => ({
            id: t.id,
            title: t.title || '',
            titleColor: t.titleColor || '',
            postCount: (t.posts ? t.posts.length : 0),
            likeCount: (t.likedBy ? t.likedBy.size : 0)
        }))
        .sort((a, b) => b.postCount - a.postCount || b.likeCount - a.likeCount)
        .slice(0, 5);

    sendMessage(ws, {
        type: 'forum_thread',
        data: {
            thread: threadSummary,
            posts: pagePosts,
            page: page,
            pageSize: pageSize,
            totalPosts: totalPosts,
            authorStats: authorStats,
            authorThreads: authorThreads,
            related: related,
            timestamp: Date.now()
        }
    });
}

// 聊天室帖子小卡片：按帖子 ID 或 TZ 号取轻量摘要（不返回正文，不受访问限制影响）
function handleGetForumThreadCard(ws, data) {
    data = data || {};
    let threadId = data.threadId || data.id || 0;
    const tz = String(data.tz || '').trim();
    if (!threadId && tz) threadId = decodeThreadTz(tz);
    const thread = forumThreads.find(t => String(t.id) === String(threadId));
    const reply = (payload) => sendMessage(ws, {
        type: 'forum_thread_card',
        data: Object.assign({ reqTz: tz, timestamp: Date.now() }, payload)
    });

    if (!thread) {
        return reply({ success: false, message: '帖子不存在或已被删除' });
    }

    const ps = thread.publishSettings || {};
    const restricted = ps.visibility === 'password' || ps.visibility === 'link';
    const board = forumBoards.find(b => b.id === thread.boardId);
    const author = enrichAuthor(thread.author) || {};

    // 卡片摘要：正文去标签后的前 120 字；封面优先取关联作品的图，避免下发大体积 base64
    const excerpt = String(thread.content || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
    // 封面优先级：帖子正文里的第一张图 → 关联作品封面 → 发布时设置的封面 → 发帖人头像
    let cover = '';
    let coverFrom = '';
    const imgMatch = String(thread.content || '').match(/<img[^>]+src=["']([^"']+)["']/i);
    if (imgMatch && imgMatch[1] && !/^data:/i.test(imgMatch[1])) {
        cover = imgMatch[1];
        coverFrom = 'content';
    }
    const work = thread.workId ? buildFanWorkCard(thread.workId) : null;
    if (!cover && work && work.cover) { cover = work.cover; coverFrom = 'work'; }
    if (!cover && typeof ps.cover === 'string' && ps.cover && !/^data:/i.test(ps.cover)) { cover = ps.cover; coverFrom = 'settings'; }
    if (!cover && author.avatar) { cover = author.avatar; coverFrom = 'author'; }
    if (restricted) { cover = ''; coverFrom = ''; }

    reply({
        success: true,
        thread: {
            id: thread.id,
            tz: encodeThreadTz(thread.id),
            title: restricted ? '受限帖子' : (ps.name || thread.title || ''),
            excerpt: restricted ? '' : excerpt,
            cover,
            coverFrom,
            restricted,
            visibility: ps.visibility || 'public',
            author: {
                id: author.id || '',
                username: author.username || '',
                nickname: author.nickname || author.username || '匿名',
                avatar: author.avatar || ''
            },
            boardId: thread.boardId,
            boardName: board ? board.name : '',
            postCount: thread.posts ? thread.posts.length : 0,
            likeCount: thread.likedBy ? thread.likedBy.size : 0,
            createdAt: thread.createdAt || 0
        }
    });
}

function handleCreateForumThread(ws, data) {
    if (!requireForumAuth(ws)) return;

    const { boardId, title, content, contentType = 'text', tags = [], publishSettings = null } = data || {};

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

    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 256) {
        sendMessage(ws, {
            type: 'forum_error',
            data: { message: '标题长度需在 1-256 字符之间', timestamp: Date.now() }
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
    const sanitizedContent = sanitizeForumContent(content);
    const truncatedContent = truncateInput(sanitizedContent, 100000);

    // 发布工作台设置（封面/图标/主题/可见范围等）— 校验白名单字段，限制体积
    let safePublish = null;
    if (publishSettings && typeof publishSettings === 'object') {
        const ps = publishSettings;
        const isImg = (v, max) => typeof v === 'string' && new RegExp('^data:image/(jpeg|png);base64,').test(v) && v.length <= max;
        safePublish = {
            name: String(ps.name || '').slice(0, 60),
            cover: isImg(ps.cover, 900000) ? ps.cover : '',
            icon: isImg(ps.icon, 400000) ? ps.icon : '',
            activity: !!ps.activity,
            watermark: !!ps.watermark,
            accessScope: ps.accessScope === 'app' ? 'app' : 'all',
            theme: ps.theme === 'light' ? 'light' : 'dark',
            visibility: ['link', 'password'].includes(ps.visibility) ? ps.visibility : 'public',
            passwordHash: ['link', 'password'].includes(ps.visibility) && ps.password
                ? hashAccessCode(String(ps.password).slice(0, 20)) : ''
        };
    }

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
            title: ws.clientData.title || '',
            titleColor: ws.clientData.titleColor || '',
            signature: ws.clientData.signature || ''
        },
        createdAt: now,
        updatedAt: null,
        pinned: false,
        essence: false,
        locked: false,
        views: 0,
        tags: Array.isArray(tags) ? tags.slice(0, 5).map(String) : [],
        likedBy: new Set(),
        posts: [],
        publishSettings: safePublish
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

    const sanitizedContent = sanitizeForumContent(content);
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
            title: ws.clientData.title || '',
            titleColor: ws.clientData.titleColor || '',
            signature: ws.clientData.signature || ''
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

    // 站内消息通知：帖子作者 + @ 提及
    try {
        const senderBrief = {
            id: ws.clientData.id,
            username: ws.clientData.username,
            nickname: ws.clientData.nickname,
            avatar: ws.clientData.avatar
        };
        const authorId = thread.author && thread.author.id;
        if (authorId) {
            pushForumNotification(authorId, senderBrief, 'reply',
                (ws.clientData.nickname || '有人') + ' 回复了你的帖子',
                truncatedContent.slice(0, 120), threadId);
        }
        const mentionRegex = /@([A-Za-z0-9_\u4e00-\u9fa5]{2,20})/g;
        const mentionNames = new Set();
        let mm;
        while ((mm = mentionRegex.exec(truncatedContent)) !== null) mentionNames.add(mm[1]);
        mentionNames.forEach(name => {
            let target = null;
            for (const u of users.values()) {
                if (u.nickname === name || u.username === name) { target = u; break; }
            }
            if (target) {
                pushForumNotification(target.id, senderBrief, 'at',
                    (ws.clientData.nickname || '有人') + ' 在帖子中提到了你',
                    truncatedContent.slice(0, 120), threadId);
            }
        });
    } catch (e) {
        console.error('[Forum Notify] hook error:', e.message);
    }
}

// 罗小黑 AI 内部发帖通道
const AI_FORUM_AUTHOR = {
    id: 'ai_luoxiaohei',
    username: 'ai_luoxiaohei',
    nickname: '罗小黑',
    avatar: 'lxh',
    title: ''
};

function aiCreateForumThread(payload) {
    try {
        const { boardId, title, content } = payload || {};
        if (!boardId || !forumBoards.find(b => b.id === boardId)) {
            return { success: false, error: '板块不存在' };
        }
        // 公告板块仅管理员可发，AI 不越权
        if (boardId === 'announce') {
            return { success: false, error: '无权限：公告板块仅管理员可发帖' };
        }
        if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 256) {
            return { success: false, error: '标题长度需在 1-256 字符之间' };
        }
        if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
            return { success: false, error: '内容长度需在 1-100000 字符之间' };
        }
        const sanitizedTitle = sanitizeInput(title.trim());
        const sanitizedContent = sanitizeForumContent(content);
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
            contentType: 'text',
            author: Object.assign({}, AI_FORUM_AUTHOR, { signature: getAiSignature() }),
            createdAt: now,
            updatedAt: null,
            pinned: false,
            essence: false,
            locked: false,
            views: 0,
            tags: [],
            likedBy: new Set(),
            posts: []
        };

        forumThreads.push(thread);
        saveForumData();

        broadcastToRoom('forum', {
            type: 'forum_thread_created',
            data: {
                success: true,
                thread: summarizeThread(thread),
                timestamp: now
            }
        });

        console.log(`[${new Date().toLocaleString()}] AI 论坛新帖: 罗小黑 - ${title.substring(0, 30)}`);
        return { success: true, thread: serializeThread(thread, true), threadId: threadId };
    } catch (e) {
        console.error('[AI Forum] 发主题失败:', e.message);
        return { success: false, error: e.message };
    }
}

function aiCreateForumPost(payload) {
    try {
        const { threadId, content } = payload || {};
        if (!threadId) return { success: false, error: '缺少帖子ID' };
        const thread = forumThreads.find(t => t.id === threadId);
        if (!thread) return { success: false, error: '帖子不存在或已被删除' };
        if (thread.locked) return { success: false, error: '该帖子已被锁定，无法回复' };
        if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
            return { success: false, error: '回复内容长度需在 1-100000 字符之间' };
        }
        const sanitizedContent = sanitizeForumContent(content);
        const truncatedContent = truncateInput(sanitizedContent, 100000);
        if (thread.posts.length >= FORUM_MAX_POSTS_PER_THREAD) {
            return { success: false, error: '该帖子回复数已达上限' };
        }

        const postId = ++forumPostIdCounter;
        const now = Date.now();
        const post = {
            id: postId,
            content: truncatedContent,
            contentType: 'text',
            author: Object.assign({}, AI_FORUM_AUTHOR, { signature: getAiSignature() }),
            createdAt: now,
            updatedAt: null,
            likedBy: new Set(),
            floor: thread.posts.length + 1
        };

        thread.posts.push(post);
        thread.updatedAt = now;
        saveForumData();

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
        });

        console.log(`[${new Date().toLocaleString()}] AI 论坛回复: 罗小黑 -> 帖子#${threadId}`);
        return { success: true, post: post, postId: postId };
    } catch (e) {
        console.error('[AI Forum] 回帖失败:', e.message);
        return { success: false, error: e.message };
    }
}

// ===== 插件 Agent：宿主能力（房间 / 论坛 / 身份）实现 =====
// 插件发出的消息带 plugin 标记，前端可据此渲染成「插件 Agent」身份，不冒充真人
function pluginBotIdentity(pluginId, pluginName) {
    return {
        id: 'plugin:' + pluginId,
        nickname: (pluginName || pluginId) + ' · Agent',
        avatar: '',
        status: 'online',
        title: '插件 Agent',
        isAI: true,
        isBot: true,
        isPluginAgent: true
    };
}

// 插件在房间里说话：与普通消息同路径广播并落历史，但身份固定为插件 Agent
function sendPluginRoomMessage({ pluginId, pluginName, roomId, text, type }) {
    try {
        const room = rooms.get(roomId);
        if (!room) return { success: false, error: '房间不存在' };
        if (room.type === 'forum') return { success: false, error: '论坛房间不能作为聊天发送' };
        const sender = pluginBotIdentity(pluginId, pluginName);
        const message = {
            type: 'user_message',
            data: {
                id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                room: roomId,
                content: truncateInput(sanitizeInput(String(text || '')), 2000),
                type: type === 'image' ? 'image' : 'text',
                sender,
                plugin: { id: pluginId, name: pluginName || pluginId },
                timestamp: Date.now(),
                isOwn: false
            }
        };
        broadcastToRoom(roomId, message);
        pushRoomHistory(roomId, message);
        return { success: true, messageId: message.data.id, timestamp: message.data.timestamp };
    } catch (e) {
        console.error('[PluginAgent] 房间发言失败:', e.message);
        return { success: false, error: e.message };
    }
}

function listThreadsForPlugin({ boardId, keyword, page, pageSize }) {
    const kw = String(keyword || '').toLowerCase();
    let list = forumThreads.filter((t) => {
        if (boardId && t.boardId !== boardId) return false;
        if (kw) {
            const inTitle = (t.title || '').toLowerCase().includes(kw);
            const inContent = (t.content || '').toLowerCase().includes(kw);
            if (!inTitle && !inContent) return false;
        }
        return true;
    });
    // 置顶优先，其余按最后活跃时间倒序
    list = list.sort((a, b) => {
        if (!!b.pinned !== !!a.pinned) return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
        const at = a.posts && a.posts.length ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
        const bt = b.posts && b.posts.length ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
        return bt - at;
    });
    const total = list.length;
    const start = (page - 1) * pageSize;
    return {
        total,
        page,
        pageSize,
        threads: list.slice(start, start + pageSize).map((t) => summarizeThread(t))
    };
}

function createPluginForumThread({ pluginId, pluginName, boardId, title, content, tags }) {
    try {
        if (!boardId || !forumBoards.find((b) => b.id === boardId)) {
            return { success: false, error: '板块不存在' };
        }
        if (boardId === 'announce') return { success: false, error: '无权限：公告板块仅管理员可发帖' };
        const t = String(title || '').trim();
        const c = String(content || '');
        if (!t || t.length > 256) return { success: false, error: '标题长度需在 1-256 字符之间' };
        if (!c.trim() || c.length > 20000) return { success: false, error: '正文长度需在 1-20000 字符之间' };

        if (forumThreads.length >= FORUM_MAX_THREADS) {
            const idx = forumThreads.findIndex((x) => !x.pinned && !x.essence);
            if (idx >= 0) forumThreads.splice(idx, 1);
        }

        const author = pluginBotIdentity(pluginId, pluginName);
        const threadId = ++forumThreadIdCounter;
        const now = Date.now();
        const thread = {
            id: threadId,
            boardId,
            title: sanitizeInput(t),
            content: truncateInput(sanitizeInput(c), 20000),
            contentType: 'text',
            author: { id: author.id, nickname: author.nickname, avatar: author.avatar, title: author.title, signature: '' },
            createdAt: now,
            updatedAt: null,
            pinned: false,
            essence: false,
            locked: false,
            views: 0,
            tags: Array.isArray(tags) ? tags.filter(Boolean).slice(0, 5).map((x) => String(x).slice(0, 20)) : [],
            likedBy: new Set(),
            posts: []
        };
        forumThreads.push(thread);
        saveForumData();
        broadcastToRoom('forum', {
            type: 'forum_thread_created',
            data: { success: true, thread: summarizeThread(thread), timestamp: now }
        });
        console.log(`[${new Date().toLocaleString()}] 插件发帖: ${author.nickname} - ${thread.title.slice(0, 30)}`);
        return { success: true, thread: serializeThread(thread, true), threadId };
    } catch (e) {
        console.error('[PluginAgent] 发帖失败:', e.message);
        return { success: false, error: e.message };
    }
}

function createPluginForumPost({ pluginId, pluginName, threadId, content }) {
    try {
        const thread = forumThreads.find((t) => t.id === threadId);
        if (!thread) return { success: false, error: '帖子不存在或已被删除' };
        if (thread.locked) return { success: false, error: '该帖子已被锁定，无法回复' };
        const c = String(content || '');
        if (!c.trim() || c.length > 5000) return { success: false, error: '回复内容需在 1-5000 字符之间' };
        if (thread.posts.length >= FORUM_MAX_POSTS_PER_THREAD) return { success: false, error: '该帖子回复数已达上限' };

        const author = pluginBotIdentity(pluginId, pluginName);
        const postId = ++forumPostIdCounter;
        const now = Date.now();
        const post = {
            id: postId,
            content: truncateInput(sanitizeInput(c), 5000),
            contentType: 'text',
            author: { id: author.id, nickname: author.nickname, avatar: author.avatar, title: author.title, signature: '' },
            createdAt: now,
            updatedAt: null,
            likedBy: new Set(),
            floor: thread.posts.length + 1
        };
        thread.posts.push(post);
        thread.updatedAt = now;
        saveForumData();
        broadcastToRoom('forum', {
            type: 'forum_post_created',
            data: {
                success: true,
                threadId,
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
        });
        return { success: true, postId, floor: post.floor };
    } catch (e) {
        console.error('[PluginAgent] 回帖失败:', e.message);
        return { success: false, error: e.message };
    }
}

// 判断插件是否在服务端登记过（插件市场目录里能找到同名文件）
function isKnownPluginId(pluginId) {
    try {
        if (!pluginId) return false;
        const meta = readPluginMarketMeta() || {};
        if (Object.prototype.hasOwnProperty.call(meta, pluginId)) return true;
        if (!fs.existsSync(PLUGIN_DIR)) return false;
        // 只看插件文件，避免目录名（如 miniprograms、companions）被 includes 误匹配
        return fs.readdirSync(PLUGIN_DIR)
            .filter((f) => /\.(ctpark|mlpack)$/i.test(f))
            .some((f) => f.replace(/\.(ctpark|mlpack)$/i, '').includes(pluginId));
    } catch (e) {
        return false;
    }
}

// 插件 Agent 的 WS 入口：统一返回 { type:'plugin_agent_result', data:{ requestId, ok, data|error } }
// 流式能力会先推若干 { type:'plugin_agent_chunk' }，前端按 requestId 拼装
function handlePluginAgent(ws, data) {
    const requestId = (data && data.requestId) || '';
    const pluginId = String((data && data.pluginId) || '').slice(0, 100);
    const pluginName = String((data && data.pluginName) || pluginId).slice(0, 50);
    const action = String((data && data.action) || '');
    const payload = (data && data.payload && typeof data.payload === 'object') ? data.payload : {};

    if (!ws.clientData || !ws.clientData.isAuthenticated) {
        sendMessage(ws, { type: 'plugin_agent_result', data: { requestId, ok: false, code: 'auth', error: '请先登录后再使用插件 Agent' } });
        return;
    }

    const ctx = {
        pluginName,
        roomId: ws.clientData.currentRoom || '',
        userId: ws.clientData.id || '',
        onChunk: (delta) => {
            sendMessage(ws, { type: 'plugin_agent_chunk', data: { requestId, pluginId, delta: String(delta || '') } });
        }
    };

    aiAgent.invoke(pluginId, action, payload, ctx)
        .then((res) => {
            sendMessage(ws, Object.assign({ type: 'plugin_agent_result' }, {
                data: Object.assign({ requestId, pluginId, action }, res)
            }));
        })
        .catch((e) => {
            sendMessage(ws, {
                type: 'plugin_agent_result',
                data: { requestId, pluginId, action, ok: false, code: 'internal', error: e.message || '执行失败' }
            });
        });
}

// ===== 罗小黑 AI 签名 =====
// 读取 AI 当前签名（论坛 author 带出用）
function getAiSignature() {
    try {
        const aiUser = users.get('ai_luoxiaohei');
        return (aiUser && aiUser.signature) || '';
    } catch (e) {
        return '';
    }
}

// AI 自写个性签名：写入 users.json 的 ai_luoxiaohei 条目（若不存在则创建）
function aiUpdateSignature(signature) {
    try {
        const clean = String(signature || '').trim().slice(0, 100).replace(/[<>&]/g, '');
        if (!clean) return { success: false, error: '签名不能为空' };
        let aiUser = users.get('ai_luoxiaohei');
        if (!aiUser) {
            aiUser = {
                id: 'ai_luoxiaohei',
                username: 'ai_luoxiaohei',
                nickname: '罗小黑',
                avatar: 'lxh',
                signature: '',
                title: '',
                createdAt: Date.now()
            };
            users.set('ai_luoxiaohei', aiUser);
        }
        aiUser.signature = clean;
        saveUsersData();
        // 同步到 AI 在线连接（若有）
        onlineUsers.forEach((client) => {
            if (client.clientData && String(client.clientData.id) === 'ai_luoxiaohei') {
                client.clientData.signature = clean;
            }
        });
        return { success: true, signature: clean };
    } catch (e) {
        console.error('[AI Signature] 更新签名失败:', e.message);
        return { success: false, error: e.message };
    }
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

    if (liked) {
        try {
            pushForumNotification(thread.author && thread.author.id,
                { id: ws.clientData.id, username: ws.clientData.username, nickname: ws.clientData.nickname, avatar: ws.clientData.avatar },
                'like', (ws.clientData.nickname || '有人') + ' 赞了你的帖子',
                String(thread.title || '').slice(0, 120), threadId);
        } catch (e) { console.error('[Forum Notify] like error:', e.message); }
    }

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

    if (liked) {
        try {
            pushForumNotification(post.author && post.author.id,
                { id: ws.clientData.id, username: ws.clientData.username, nickname: ws.clientData.nickname, avatar: ws.clientData.avatar },
                'like', (ws.clientData.nickname || '有人') + ' 赞了你的回复',
                String(post.content || '').slice(0, 120), threadId);
        } catch (e) { console.error('[Forum Notify] post like error:', e.message); }
    }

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
    const isOwner = post.author && String(post.author.id) === String(ws.clientData.id);
    const isThreadOwner = thread.author && String(thread.author.id) === String(ws.clientData.id);
    const isAdminUser = ws.clientData.isAdmin === true;
    if (!isOwner && !isThreadOwner && !isAdminUser) {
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

// ===== 举报：帖子 / 回复 / 聊天消息 / 用户 =====
const REPORT_REASONS = ['垃圾广告', '人身攻击', '色情低俗', '侵权内容', '其他'];

function handleSubmitReport(ws, data) {
    if (!requireForumAuth(ws)) return;
    const payload = data || {};
    const type = String(payload.targetType || '');
    const reason = String(payload.reason || '').trim();
    const detail = String(payload.detail || '').trim().slice(0, 300);
    const targetId = String(payload.targetId || '').trim();
    const fail = (message) => sendMessage(ws, { type: 'report_result', data: { success: false, message } });
    if (!['thread', 'post', 'message', 'user'].includes(type)) { fail('举报类型不合法'); return; }
    if (!REPORT_REASONS.includes(reason)) { fail('请选择举报原因'); return; }
    if (!targetId) { fail('缺少举报对象'); return; }

    const reporter = {
        id: ws.clientData.id,
        username: ws.clientData.username,
        nickname: ws.clientData.nickname
    };
    let snippet = String(payload.snippet || '').trim().slice(0, 200);
    let targetAuthor = null;
    const threadId = payload.threadId || null;
    const room = payload.room || null;

    if (type === 'thread') {
        const thread = forumThreads.find(t => String(t.id) === targetId);
        if (!thread) { fail('帖子不存在或已删除'); return; }
        snippet = String(thread.title || '').slice(0, 200);
        targetAuthor = thread.author || null;
    } else if (type === 'post') {
        const thread = forumThreads.find(t => String(t.id) === String(payload.threadId || ''));
        const post = thread && (thread.posts || []).find(p => String(p.id) === targetId);
        if (!post) { fail('回复不存在或已删除'); return; }
        snippet = String(post.content || '').replace(/<[^>]*>/g, '').slice(0, 200);
        targetAuthor = post.author || null;
    } else if (type === 'user') {
        const found = findUserByIdentifier(targetId);
        const info = found && found.userInfo ? found.userInfo : found;
        if (!info) { fail('用户不存在'); return; }
        targetAuthor = { id: info.id, nickname: info.nickname, username: info.username, avatar: info.avatar };
        snippet = '举报用户：' + (info.nickname || info.username || targetId);
    }

    const report = {
        id: 'rpt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        type,
        targetId,
        threadId,
        room,
        reason,
        detail,
        snippet,
        targetAuthor: targetAuthor ? {
            id: targetAuthor.id,
            nickname: targetAuthor.nickname,
            username: targetAuthor.username,
            avatar: targetAuthor.avatar
        } : null,
        reporter,
        status: 'pending',
        createdAt: Date.now()
    };
    const reports = readJSONFile(reportsDataFile, []);
    reports.unshift(report);
    writeJSONFile(reportsDataFile, reports.slice(0, 500));
    sendMessage(ws, { type: 'report_result', data: { success: true, message: '举报已提交，我们会尽快处理' } });
    notifyAdmins({ type: 'admin_report_new', data: { report } });
    console.log(`[Report] ${reporter.nickname} 举报${type} ${targetId}: ${reason}`);
}

function handleAdminReportList(ws) {
    if (!isAdmin(ws)) return;
    const reports = readJSONFile(reportsDataFile, []);
    reports.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    sendMessage(ws, { type: 'admin_report_list_result', data: { reports } });
}

function handleAdminReportHandle(ws, data) {
    if (!isAdmin(ws)) return;
    const { id, action } = data || {};
    const reports = readJSONFile(reportsDataFile, []);
    const idx = reports.findIndex(r => String(r.id) === String(id));
    if (idx === -1) {
        sendMessage(ws, { type: 'admin_report_handle_result', data: { success: false, message: '举报记录不存在' } });
        return;
    }
    const report = reports[idx];
    if (action === 'delete') {
        if (report.type === 'thread') handleDeleteForumThread(ws, { threadId: report.threadId || report.targetId });
        else if (report.type === 'post') handleDeleteForumPost(ws, { threadId: report.threadId, postId: report.targetId });
        else if (report.type === 'message') handleAdminDeleteMessage(ws, { roomId: report.room, messageId: report.targetId });
    }
    report.status = 'handled';
    report.handledBy = ws.clientData.nickname || ws.clientData.username || '';
    report.handledAt = Date.now();
    writeJSONFile(reportsDataFile, reports);
    sendMessage(ws, { type: 'admin_report_handle_result', data: { success: true, message: action === 'delete' ? '已删除并处理' : '已标记处理' } });
    notifyAdmins({ type: 'admin_report_updated', data: {} });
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

    // 更新日志：只保留最近 50 条
    if (changelogs.length > 50) {
        changelogs.splice(0, changelogs.length - 50);
    }
}
const memorySweepTimer = setInterval(sweepMemoryMaps, 60 * 60 * 1000);
if (memorySweepTimer.unref) memorySweepTimer.unref();

