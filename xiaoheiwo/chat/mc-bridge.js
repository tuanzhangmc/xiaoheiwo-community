#!/usr/bin/env node

/* Minecraft ↔ 小黑窝 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 通行证数据目录（与 pass-server.js 同一份）
const PASS_DATA_DIR = process.env.XHW_PASS_DATA_DIR
    ? path.resolve(process.env.XHW_PASS_DATA_DIR)
    : path.resolve(__dirname, '../../../yaoling-data');
const MC_BINDINGS_FILE = path.join(PASS_DATA_DIR, 'yaoling-mc-bindings.json');
const MC_SERVER_KEY = process.env.MC_SERVER_KEY || '';

// 客户端 token 持久化（重启不掉线）
const TOKEN_FILE = process.env.XHW_MC_TOKEN_FILE
    ? path.resolve(process.env.XHW_MC_TOKEN_FILE)
    : path.join(__dirname, 'data', 'mc-client-tokens.json');

// 对外可访问的站点基地址，头像 / 皮肤 URL 拼接用
const PUBLIC_BASE = (process.env.XHW_PUBLIC_BASE || 'https://xiaoheiwo.cn').replace(/\/+$/, '');
const CHAT_PATH_PREFIX = '/xiaoheiwo/chat';

const CODE_TTL = 2 * 60 * 1000;          // 兑换码 2 分钟
const TOKEN_TTL = 30 * 24 * 3600 * 1000; // 客户端 token 30 天

const CHAT_MAX_LEN = 100;
const THREAD_TITLE_MAX = 40;
const THREAD_CONTENT_MAX = 500;
const REPLY_MAX_LEN = 500;
const SEND_COOLDOWN = 2000;              // 同一用户 2 秒内只能发一条
const THREAD_COOLDOWN = 30000;

let deps = null;

const tokens = new Map();   // token -> { userId, username, expiresAt }
const codes = new Map();    // code -> { userId, username, mcUuid, expiresAt }
const cooldowns = new Map(); // key -> nextAllowedTs
const streams = new Set();  // SSE 连接

// ===== 通用 Web ↔ 游戏底层指令通道 =====
// 指令与具体功能无关：新增玩法只需往 ACTION_HANDLERS（服务端 mod）与白名单加一项
const ACTION_WHITELIST = new Set(['teleport', 'get_state']);
const ACTION_COOLDOWN = 600;       // 同一 mcUuid 两次指令最小间隔(ms)
const COMMAND_QUEUE_TTL = 60 * 1000; // 指令在队列里最多存活 60s
let commandSeq = 0;
const commandQueue = []; // [{ id, mcUuid, username, action, payload, requestId, createdAt }]

// 通行证用户名 → 绑定的 mcUuid（与 resolveByMcUuid 互为反查）
function resolveMcUuidByUsername(username) {
    if (!username) return '';
    const lower = String(username).toLowerCase();
    const bindings = readBindings();
    for (const [uuid, entry] of Object.entries(bindings)) {
        if (entry && String(entry.username || '').toLowerCase() === lower) return uuid;
    }
    return '';
}

// 入队一条游戏指令；返回 { ok, id, mcUuid, error }
function enqueueCommand({ mcUuid, username, action, payload, requestId }) {
    action = String(action || '').trim();
    if (!ACTION_WHITELIST.has(action)) return { ok: false, error: '不支持的指令: ' + action };
    let uuid = normalizeUuid(mcUuid);
    if (!uuid && username) uuid = resolveMcUuidByUsername(username);
    if (!uuid) return { ok: false, error: '该通行证未绑定 Minecraft 账号' };
    const wait = tooFast('mc_action:' + uuid, ACTION_COOLDOWN);
    if (wait) return { ok: false, error: '操作太快，请稍后再试' };
    const id = 'mc_' + Date.now().toString(36) + '_' + (++commandSeq);
    commandQueue.push({
        id, mcUuid: uuid, username: username || '',
        action, payload: (payload && typeof payload === 'object') ? payload : {},
        requestId: requestId == null ? '' : String(requestId).slice(0, 64),
        createdAt: Date.now()
    });
    return { ok: true, id, mcUuid: uuid };
}

// 服务端 mod 轮询取出待执行指令（先进先出，过期丢弃）
function takeCommands(limit) {
    const now = Date.now();
    for (let i = commandQueue.length - 1; i >= 0; i--) {
        if (now - commandQueue[i].createdAt > COMMAND_QUEUE_TTL) commandQueue.splice(i, 1);
    }
    const n = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
    return commandQueue.splice(0, n);
}

// 服务端 mod 上报指令执行结果 → 转发给在线面板
function onCommandResult(result) {
    if (deps && typeof deps.notifyMcResult === 'function') deps.notifyMcResult(result);
}

// 服务端 mod 主动上报游戏事件（灵质变化 / 位置更新 / 维度切换等）→ 广播给在线面板
function onMcEvent(event) {
    if (deps && typeof deps.broadcastMcEvent === 'function') deps.broadcastMcEvent(event);
}

function init(d) {
    deps = d;
    loadTokens();
    pruneTimer = setInterval(prune, 60 * 1000);
    if (pruneTimer.unref) pruneTimer.unref();
}

let pruneTimer = null;

function prune() {
    const now = Date.now();
    for (const [k, v] of codes) if (v.expiresAt <= now) codes.delete(k);
    for (const [k, v] of tokens) if (v.expiresAt <= now) tokens.delete(k);
    for (const [k, v] of cooldowns) if (v <= now) cooldowns.delete(k);
    saveTokens();
}

function loadTokens() {
    try {
        if (!fs.existsSync(TOKEN_FILE)) return;
        const raw = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf-8'));
        for (const [k, v] of Object.entries(raw || {})) {
            if (v && v.expiresAt > Date.now()) tokens.set(k, v);
        }
    } catch (e) {
        console.error('[MC] 读取客户端 token 失败:', e.message);
    }
}

function saveTokens() {
    try {
        fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true });
        const obj = {};
        for (const [k, v] of tokens) obj[k] = v;
        fs.writeFileSync(TOKEN_FILE, JSON.stringify(obj), 'utf-8');
    } catch (e) {
        console.error('[MC] 保存客户端 token 失败:', e.message);
    }
}

function readBindings() {
    try {
        if (!fs.existsSync(MC_BINDINGS_FILE)) return {};
        const data = JSON.parse(fs.readFileSync(MC_BINDINGS_FILE, 'utf-8'));
        return (data && typeof data === 'object') ? data : {};
    } catch (e) {
        console.error('[MC] 读取绑定表失败:', e.message);
        return {};
    }
}

function normalizeUuid(v) {
    return String(v || '').trim().toLowerCase();
}

// MC UUID → 聊天室用户（通行证体系里账号的唯一主库）
function resolveByMcUuid(mcUuid, mcName) {
    const uuid = normalizeUuid(mcUuid);
    const bindings = readBindings();
    let entry = bindings[uuid];
    if (!entry && mcName) {
        const lower = String(mcName).toLowerCase();
        const key = Object.keys(bindings).find(k => bindings[k] && String(bindings[k].mcName || '').toLowerCase() === lower);
        if (key) entry = bindings[key];
    }
    if (!entry || !entry.username) return null;
    const user = deps.findUserByIdentifier(entry.username);
    if (!user) return null;
    return { user, mcUuid: uuid, mcName: entry.mcName || mcName || '' };
}

function resolveByToken(token) {
    const entry = tokens.get(token);
    if (!entry || entry.expiresAt <= Date.now()) return null;
    const user = deps.findUserByIdentifier(entry.username);
    if (!user) return null;
    return { user, mcUuid: entry.mcUuid || '', mcName: '' };
}

function sendJson(res, status, data) {
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-MC-Key'
    });
    res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes) {
    const limit = maxBytes || 64 * 1024;
    return new Promise((resolve, reject) => {
        let raw = '';
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size > limit) {
                req.destroy();
                reject(new Error('body too large'));
                return;
            }
            raw += chunk.toString('utf-8');
        });
        req.on('end', () => {
            if (!raw) return resolve({});
            try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('invalid json')); }
        });
        req.on('error', reject);
    });
}

// 图片 / 皮肤等静态资源：历史里存的是完整公网 URL，兼容相对路径
function absoluteAsset(u) {
    const s = String(u || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (s.startsWith('/')) return PUBLIC_BASE + s;
    return PUBLIC_BASE + CHAT_PATH_PREFIX + '/' + s;
}

function absoluteAvatar(avatar) {
    const a = String(avatar || '').trim();
    if (!a) return '';
    if (/^https?:\/\//i.test(a)) return a;
    if (a.startsWith(CHAT_PATH_PREFIX)) return PUBLIC_BASE + a;
    if (a.startsWith('/')) return PUBLIC_BASE + CHAT_PATH_PREFIX + a;
    return PUBLIC_BASE + CHAT_PATH_PREFIX + '/' + a;
}

function publicUser(user) {
    return {
        id: String(user.id || ''),
        username: user.username || '',
        nickname: user.nickname || user.username || '',
        avatar: absoluteAvatar(user.avatar),
        title: user.title || '',
        titleColor: user.titleColor || '',
        isAdmin: !!(user.isAdmin || user.isSuperAdmin)
    };
}

// 构造一个“假的 ws”，复用主服务里基于 ws.clientData 的发帖 / 消息函数
function fakeClient(user, capture) {
    return {
        readyState: 1,
        send(payload) {
            if (!capture) return;
            try { capture.push(JSON.parse(payload)); } catch (e) { /* ignore */ }
        },
        clientData: {
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            avatar: user.avatar,
            title: user.title || '',
            titleColor: user.titleColor || '',
            signature: user.signature || '',
            status: user.status || 'online',
            isAuthenticated: true,
            isAI: false,
            isBot: false,
            isAdmin: !!user.isAdmin,
            isSuperAdmin: !!user.isSuperAdmin,
            currentRoom: 'general'
        }
    };
}

function authenticate(req, body, url) {
    const mcKey = String(req.headers['x-mc-key'] || '');
    if (mcKey && mcKey === MC_SERVER_KEY) {
        const q = url ? url.searchParams : null;
        const mcUuid = (body && body.mcUuid) || (q && q.get('mcUuid')) || '';
        const mcName = (body && body.mcName) || (q && q.get('mcName')) || '';
        const hit = resolveByMcUuid(mcUuid, mcName);
        if (!hit) return { error: '该 Minecraft 账号尚未绑定通行证', status: 403 };
        return hit;
    }
    const auth = String(req.headers.authorization || '');
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (m) {
        const hit = resolveByToken(m[1].trim());
        if (!hit) return { error: '登录已失效，请重新 /bbs code', status: 401 };
        return hit;
    }
    return { error: '缺少身份凭证', status: 401 };
}

function tooFast(key, ms) {
    const now = Date.now();
    const next = cooldowns.get(key);
    if (next && next > now) return Math.ceil((next - now) / 1000);
    cooldowns.set(key, now + ms);
    return 0;
}

function listRooms() {
    const out = [];
    deps.rooms.forEach((info, id) => {
        if (!info || info.type === 'forum') return;
        if (info.password) return; // 带密码的房间不在 MC 里列出
        const online = deps.getOnlineUsersInRoom(id);
        out.push({
            id,
            name: info.name || id,
            description: info.description || '',
            online: online.length
        });
    });
    out.sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
    return out;
}

function readHistory(roomId, limit) {
    const arr = deps.getRoomHistory(roomId);
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (let i = arr.length - 1; i >= 0 && out.length < limit; i--) {
        const m = arr[i];
        const d = m && m.data;
        if (!d || !d.sender) continue;
        const isImage = d.type === 'image';
        if (!isImage && d.type !== 'text') continue;
        const raw = String(d.content || '');
        const content = isImage ? absoluteAsset(raw) : raw;
        if (d.sender.isAI === true) {
            out.push({
                id: d.id,
                content,
                type: isImage ? 'image' : 'text',
                senderId: d.sender.id || '',
                nickname: d.sender.nickname || '小黑',
                avatar: absoluteAvatar(d.sender.avatar),
                title: '',
                timestamp: d.timestamp || 0,
                isBot: true
            });
            continue;
        }
        out.push({
            id: d.id,
            content,
            type: isImage ? 'image' : 'text',
            senderId: d.sender.id || '',
            nickname: d.sender.nickname || '',
            avatar: absoluteAvatar(d.sender.avatar),
            title: d.sender.title || '',
            timestamp: d.timestamp || 0,
            isBot: false
        });
    }
    return out.reverse();
}

function listBoards() {
    return (deps.listBoards() || []).map(b => ({
        id: b.id,
        name: b.name,
        description: b.description || ''
    }));
}

function sendChat(user, roomId, content, opts) {
    const roomInfo = deps.rooms.get(roomId);
    if (!roomInfo) return { ok: false, error: '房间不存在' };
    if (roomInfo.type === 'forum') return { ok: false, error: '该房间不支持聊天' };

    const isImage = !!(opts && opts.type === 'image');
    let text;
    let imageUrl = '';
    let imageMime = '';
    if (isImage) {
        const stored = deps.storeChatImage(String(content || ''));
        if (!stored) return { ok: false, error: '图片处理失败，请重试' };
        text = stored.url;
        imageUrl = stored.url;
        imageMime = stored.mime;
    } else {
        text = deps.truncateInput(deps.sanitizeInput(String(content || '')), CHAT_MAX_LEN);
        if (!text.trim()) return { ok: false, error: '消息不能为空' };
    }

    const muted = deps.getActiveMute(user.id);
    if (muted) {
        const until = new Date(muted.until).toLocaleString('zh-CN', { hour12: false });
        return { ok: false, error: `你已被禁言，解除时间：${until}` };
    }

    const wait = tooFast('chat:' + user.id, SEND_COOLDOWN);
    if (wait) return { ok: false, error: `发送太快了，请 ${wait} 秒后再试` };

    const now = Date.now();
    const message = {
        type: 'user_message',
        data: {
            id: `msg_${now}_${crypto.randomBytes(3).toString('hex')}`,
            room: roomId,
            content: text,
            type: isImage ? 'image' : 'text',
            sender: deps.enrichAuthor({
                id: user.id,
                nickname: user.nickname,
                avatar: user.avatar,
                status: user.status,
                title: user.title || '',
                titleColor: user.titleColor || '',
                source: 'mc'
            }),
            timestamp: now,
            isOwn: false
        }
    };

    deps.broadcastToRoom(roomId, message, null);
    deps.notifyChatUnread(message, null);
    deps.pushRoomHistory(roomId, message);
    pushStream(message);
    triggerAI(user, roomId, isImage ? '' : text, imageUrl, imageMime);
    return { ok: true, message: { id: message.data.id, timestamp: now }, type: isImage ? 'image' : 'text' };
}

// 与网页版同一条 AI 入口：小黑按关键词 / 点名 / 图片规则决定是否回应
function triggerAI(user, roomId, content, imageUrl, imageMime) {
    try {
        const bot = deps.aiBot;
        if (!bot || typeof bot.onUserMessage !== 'function') return;
        let otherOnline = 0;
        try {
            otherOnline = deps.countOtherOnlineHumans(roomId, user.id) || 0;
        } catch (e) { /* ignore */ }
        bot.onUserMessage({
            roomId,
            content,
            image: imageUrl || null,
            imageMime: imageMime || null,
            quoted: null,
            lastSpeaker: null,
            sender: {
                id: user.id,
                nickname: user.nickname,
                username: user.username,
                isAdmin: !!user.isAdmin,
                isSuperAdmin: !!user.isSuperAdmin
            },
            otherOnlineCount: otherOnline,
            // MC 玩家不在网页在线列表里，至少算 1，避免「房间没人」被静音
            roomOnlineCount: Math.max(1, otherOnline)
        }).catch(() => {});
    } catch (e) {
        console.error('[MC] 触发小黑失败:', e.message);
    }
}

function createThread(user, boardId, title, content) {
    if (!boardId) return { ok: false, error: '缺少板块' };
    if (!deps.listBoards().some(b => b.id === boardId)) return { ok: false, error: '板块不存在' };

    const t = String(title || '').trim();
    const c = String(content || '').trim();
    if (!t) return { ok: false, error: '标题不能为空' };
    if (t.length > THREAD_TITLE_MAX) return { ok: false, error: `标题最多 ${THREAD_TITLE_MAX} 字` };
    if (!c) return { ok: false, error: '正文不能为空' };
    if (c.length > THREAD_CONTENT_MAX) return { ok: false, error: `正文最多 ${THREAD_CONTENT_MAX} 字` };

    const wait = tooFast('thread:' + user.id, THREAD_COOLDOWN);
    if (wait) return { ok: false, error: `发帖太快了，请 ${wait} 秒后再试` };

    const before = deps.listThreads().length;
    const captured = [];
    deps.handleCreateForumThread(fakeClient(user, captured), {
        boardId,
        title: t,
        content: c,
        contentType: 'text',
        tags: [],
        publishSettings: null
    });

    const err = captured.find(x => x.type === 'forum_error');
    if (err) return { ok: false, error: (err.data && err.data.message) || '发帖失败' };

    const threads = deps.listThreads();
    if (threads.length <= before) return { ok: false, error: '发帖失败' };
    // 新帖是唯一一个内容完全匹配且作者为自己的帖子
    const created = captured.find(x => x.type === 'forum_thread_created');
    return {
        ok: true,
        threadId: created && created.data && created.data.thread ? created.data.thread.id : null
    };
}

function createReply(user, threadId, content) {
    if (!threadId) return { ok: false, error: '缺少帖子 ID' };
    const c = String(content || '').trim();
    if (!c) return { ok: false, error: '回复内容不能为空' };
    if (c.length > REPLY_MAX_LEN) return { ok: false, error: `回复最多 ${REPLY_MAX_LEN} 字` };

    const wait = tooFast('reply:' + user.id, SEND_COOLDOWN);
    if (wait) return { ok: false, error: `发言太快了，请 ${wait} 秒后再试` };

    const captured = [];
    deps.handleCreateForumPost(fakeClient(user, captured), {
        threadId,
        content: c,
        contentType: 'text'
    });

    const err = captured.find(x => x.type === 'forum_error');
    if (err) return { ok: false, error: (err.data && err.data.message) || '回复失败' };
    return { ok: true };
}

function listThreads(boardId, page, size) {
    const all = deps.listThreads().filter(t => !boardId || t.boardId === boardId);
    const sorted = all.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.lastReplyAt || b.createdAt) - (a.lastReplyAt || a.createdAt));
    const per = Math.max(1, Math.min(30, size || 10));
    const total = sorted.length;
    const start = Math.max(0, (page || 0) * per);
    const items = sorted.slice(start, start + per).map(t => deps.summarizeThread(t));
    return { total, page: page || 0, size: per, items: items.map(t => ({
        id: t.id,
        boardId: t.boardId,
        title: t.title,
        author: t.author ? (t.author.nickname || '') : '',
        avatar: t.author ? absoluteAvatar(t.author.avatar) : '',
        replyCount: t.postCount || 0,
        pinned: !!t.pinned,
        essence: !!t.essence,
        lastReplyAt: t.lastReplyAt || t.createdAt || 0
    })) };
}

function getThread(threadId) {
    const list = deps.listThreads();
    const t = list.find(x => String(x.id) === String(threadId));
    if (!t) return null;
    const full = deps.serializeThread(t, true);
    return {
        id: full.id,
        boardId: full.boardId,
        title: full.title,
        content: full.content,
        author: {
            nickname: full.author ? full.author.nickname : '',
            avatar: full.author ? absoluteAvatar(full.author.avatar) : ''
        },
        createdAt: full.createdAt || 0,
        pinned: !!full.pinned,
        posts: (full.posts || []).map(p => ({
            id: p.id,
            content: String(p.content || ''),
            nickname: p.author ? p.author.nickname : '',
            avatar: p.author ? absoluteAvatar(p.author.avatar) : '',
            timestamp: p.createdAt || p.timestamp || 0
        }))
    };
}

function pushStream(message) {
    if (!streams.size) return;
    const d = message && message.data;
    if (!d || !d.sender) return;
    const isImage = d.type === 'image';
    if (!isImage && d.type !== 'text') return;
    const isBot = d.sender.isAI === true;
    const payload = JSON.stringify({
        type: 'chat',
        room: d.room,
        id: d.id,
        content: isImage ? absoluteAsset(d.content) : String(d.content || ''),
        msgType: isImage ? 'image' : 'text',
        senderId: d.sender.id || '',
        nickname: d.sender.nickname || (isBot ? '小黑' : ''),
        avatar: absoluteAvatar(d.sender.avatar),
        timestamp: d.timestamp || 0,
        isBot
    });
    for (const res of streams) {
        try { res.write(`data: ${payload}\n\n`); } catch (e) { streams.delete(res); }
    }
}

// 主服务每写入一条聊天消息后调用，保证网页发的消息也能实时到 MC
function onChatMessage(message) {
    pushStream(message);
}

function openStream(req, res, url) {
    const token = url.searchParams.get('token') || '';
    const hit = resolveByToken(token);
    if (!hit) {
        sendJson(res, 401, { ok: false, error: '登录已失效' });
        return;
    }
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*'
    });
    res.write('retry: 3000\n\n');
    streams.add(res);
    const ping = setInterval(() => {
        try { res.write(': ping\n\n'); } catch (e) { /* ignore */ }
    }, 25000);
    if (ping.unref) ping.unref();
    req.on('close', () => {
        clearInterval(ping);
        streams.delete(res);
    });
}

async function handleRequest(req, res, url, pathname) {
    if (req.method === 'OPTIONS') {
        sendJson(res, 200, { ok: true });
        return true;
    }

    // 一次性兑换码：服务端模组带 X-MC-Key 申请，聊天栏展示给玩家
    if (pathname === '/api/mc/auth/code' && req.method === 'POST') {
        if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
            sendJson(res, 403, { ok: false, error: '服务端鉴权失败' });
            return true;
        }
        const body = await readJsonBody(req);
        const hit = resolveByMcUuid(body.mcUuid, body.mcName);
        if (!hit) {
            sendJson(res, 200, { ok: false, error: '该 MC 账号未绑定通行证' });
            return true;
        }
        const code = crypto.randomBytes(4).toString('hex').toUpperCase().match(/.{1,4}/g).join('-');
        codes.set(code, {
            userId: hit.user.id,
            username: hit.user.username,
            mcUuid: hit.mcUuid,
            expiresAt: Date.now() + CODE_TTL
        });
        sendJson(res, 200, {
            ok: true,
            code,
            expiresIn: Math.round(CODE_TTL / 1000),
            user: publicUser(hit.user)
        });
        return true;
    }

    // 兑换码换 token
    if (pathname === '/api/mc/auth/exchange' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const code = String(body.code || '').trim().toUpperCase();
        const entry = codes.get(code);
        if (!entry || entry.expiresAt <= Date.now()) {
            codes.delete(code);
            sendJson(res, 200, { ok: false, error: '兑换码无效或已过期，请在游戏里重新 /bbs code' });
            return true;
        }
        const hit = resolveByMcUuid(entry.mcUuid);
        if (!hit) {
            sendJson(res, 200, { ok: false, error: '绑定关系已失效' });
            return true;
        }
        codes.delete(code);
        const token = crypto.randomBytes(24).toString('hex');
        tokens.set(token, {
            userId: hit.user.id,
            username: hit.user.username,
            mcUuid: entry.mcUuid,
            expiresAt: Date.now() + TOKEN_TTL
        });
        saveTokens();
        sendJson(res, 200, { ok: true, token, user: publicUser(hit.user) });
        return true;
    }

    if (pathname === '/api/mc/stream' && req.method === 'GET') {
        openStream(req, res, url);
        return true;
    }

    // 服务端 mod 轮询取指令（仅 X-MC-Key；服务端代表整台服务器，不带单个 mcUuid）
    if (pathname === '/api/mc/commands' && req.method === 'GET') {
        if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
            sendJson(res, 403, { ok: false, error: '服务端鉴权失败' });
            return true;
        }
        sendJson(res, 200, { ok: true, commands: takeCommands(url.searchParams.get('limit')) });
        return true;
    }

    // 指令执行结果回报（仅 X-MC-Key）
    if (pathname === '/api/mc/command-result' && req.method === 'POST') {
        if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
            sendJson(res, 403, { ok: false, error: '服务端鉴权失败' });
            return true;
        }
        const body = await readJsonBody(req);
        onCommandResult({
            id: body.id || '',
            requestId: body.requestId || '',
            mcUuid: normalizeUuid(body.mcUuid),
            ok: !!body.ok,
            data: body.data === undefined ? null : body.data,
            error: body.error || '',
            action: body.action || '',
            timestamp: Date.now()
        });
        sendJson(res, 200, { ok: true });
        return true;
    }

    // 服务端 mod 主动上报游戏事件（仅 X-MC-Key）
    if (pathname === '/api/mc/event' && req.method === 'POST') {
        if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
            sendJson(res, 403, { ok: false, error: '服务端鉴权失败' });
            return true;
        }
        const body = await readJsonBody(req);
        onMcEvent({
            type: String(body.type || '').slice(0, 64),
            mcUuid: normalizeUuid(body.mcUuid),
            data: (body.data && typeof body.data === 'object') ? body.data : {},
            timestamp: Date.now()
        });
        sendJson(res, 200, { ok: true });
        return true;
    }

    // 通用指令入队（Bearer token 或 X-MC-Key + mcUuid；面板 WebSocket 走 mc_action）
    if (pathname === '/api/mc/action' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const auth = authenticate(req, body, url);
        if (auth.error) {
            sendJson(res, auth.status, { ok: false, error: auth.error });
            return true;
        }
        const r = enqueueCommand({
            mcUuid: auth.mcUuid,
            username: auth.user.username,
            action: body.action,
            payload: body.payload,
            requestId: body.requestId
        });
        sendJson(res, 200, r);
        return true;
    }

    // 读接口：身份可来自 Bearer token，也可来自 X-MC-Key + ?mcUuid=
    if (req.method === 'GET') {
        const auth = authenticate(req, {}, url);
        if (auth.error) {
            sendJson(res, auth.status, { ok: false, error: auth.error });
            return true;
        }
        const user = auth.user;

        if (pathname === '/api/mc/me') {
            sendJson(res, 200, { ok: true, user: publicUser(user) });
            return true;
        }

        if (pathname === '/api/mc/rooms') {
            sendJson(res, 200, { ok: true, rooms: listRooms() });
            return true;
        }

        if (pathname === '/api/mc/history') {
            const room = url.searchParams.get('room') || 'general';
            const limit = Math.max(1, Math.min(50, parseInt(url.searchParams.get('limit') || '20', 10) || 20));
            if (!deps.rooms.get(room)) {
                sendJson(res, 404, { ok: false, error: '房间不存在' });
                return true;
            }
            sendJson(res, 200, { ok: true, room, messages: readHistory(room, limit) });
            return true;
        }

        if (pathname === '/api/mc/forum/boards') {
            sendJson(res, 200, { ok: true, boards: listBoards() });
            return true;
        }

        if (pathname === '/api/mc/forum/threads') {
            const board = url.searchParams.get('board') || '';
            const page = parseInt(url.searchParams.get('page') || '0', 10) || 0;
            const size = parseInt(url.searchParams.get('size') || '10', 10) || 10;
            sendJson(res, 200, Object.assign({ ok: true }, listThreads(board, page, size)));
            return true;
        }

        if (pathname === '/api/mc/forum/thread') {
            const id = url.searchParams.get('id') || '';
            const thread = getThread(id);
            if (!thread) {
                sendJson(res, 404, { ok: false, error: '帖子不存在' });
                return true;
            }
            sendJson(res, 200, { ok: true, thread });
            return true;
        }
    }

    // 服务端模组上传生成的 64×64 皮肤，返回公网 URL 供头颅 textures 引用
    // （原版客户端只认 http(s) 的皮肤地址，data: 会被判为非法并回退默认皮肤）
    if (pathname === '/api/mc/skin' && req.method === 'POST') {
        if (String(req.headers['x-mc-key'] || '') !== MC_SERVER_KEY) {
            sendJson(res, 403, { ok: false, error: '服务端鉴权失败' });
            return true;
        }
        const body = await readJsonBody(req);
        const b64 = String(body.png || '').replace(/^data:image\/png;base64,/, '');
        const buf = Buffer.from(b64, 'base64');
        if (buf.length < 100 || buf.length > 200 * 1024) {
            sendJson(res, 200, { ok: false, error: '皮肤数据不合法' });
            return true;
        }
        if (buf.slice(1, 4).toString('latin1') !== 'PNG') {
            sendJson(res, 200, { ok: false, error: '皮肤必须是 PNG' });
            return true;
        }
        const hash = crypto.createHash('sha1').update(buf).digest('hex');
        const dir = path.join(__dirname, 'uploads', 'mcskins');
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, hash + '.png');
        if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
        sendJson(res, 200, {
            ok: true,
            url: PUBLIC_BASE + CHAT_PATH_PREFIX + '/uploads/mcskins/' + hash + '.png'
        });
        return true;
    }

    // 图片上传：客户端把用户选的截图 / 剪贴板图片转成 data URL 发上来，落盘后返回公网 URL
    if (pathname === '/api/mc/upload' && req.method === 'POST') {
        let body;
        try {
            body = await readJsonBody(req, 12 * 1024 * 1024);
        } catch (e) {
            sendJson(res, 413, { ok: false, error: '图片太大（最大 8MB）' });
            return true;
        }
        const auth = authenticate(req, body, url);
        if (auth.error) {
            sendJson(res, auth.status, { ok: false, error: auth.error });
            return true;
        }
        const raw = String(body.image || body.content || '');
        const stored = deps.storeChatImage(raw);
        if (!stored) {
            sendJson(res, 200, { ok: false, error: '图片格式不支持（PNG/JPG/GIF/WEBP）' });
            return true;
        }
        sendJson(res, 200, { ok: true, url: stored.url, mime: stored.mime });
        return true;
    }

    if (req.method === 'POST') {
        const body = await readJsonBody(req);
        // POST 允许在 body 里带 uuid（服务端模组的写法）
        const postAuth = authenticate(req, body, url);
        if (postAuth.error) {
            sendJson(res, postAuth.status, { ok: false, error: postAuth.error });
            return true;
        }
        const actor = postAuth.user;

        if (pathname === '/api/mc/send') {
            const isImage = body.type === 'image';
            const r = sendChat(actor, String(body.room || 'general'), isImage ? body.image || body.content : body.content,
                { type: isImage ? 'image' : 'text' });
            sendJson(res, r.ok ? 200 : 200, r);
            return true;
        }

        if (pathname === '/api/mc/forum/thread') {
            const r = createThread(actor, String(body.boardId || ''), body.title, body.content);
            sendJson(res, 200, r);
            return true;
        }

        if (pathname === '/api/mc/forum/reply') {
            const r = createReply(actor, body.threadId, body.content);
            sendJson(res, 200, r);
            return true;
        }
    }

    return false;
}

module.exports = { init, handleRequest, onChatMessage, publicUser, resolveMcUuidByUsername, enqueueCommand };
