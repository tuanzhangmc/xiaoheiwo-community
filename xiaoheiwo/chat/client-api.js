/* 妖灵社区SDKHTTPAPI */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 通行证数据（与 pass-server.js 的 SITE_ROOT/yaoling-data 保持指向同一位置：c:\Apache24\yaoling-data）
const PASS_DATA_DIR = path.resolve(__dirname, '../../../yaoling-data');
const PASS_TOKENS_FILE = path.join(PASS_DATA_DIR, 'yaoling-tokens.json');
// 统一用户库：通行证与聊天室共用聊天室用户表
const UNIFIED_USERS_FILE = path.join(__dirname, 'data', 'users.json');

// 会话有效期 7 天
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
// passToken缓存
const PASS_CACHE_TTL = 5000;

// 客户端会话：Map<sessionToken, { userId, username, expiresAt }>
const clientSessions = new Map();

// passToken 验证缓存：Map<passToken, { user, expiresAt }>
const passTokenCache = new Map();

// 依赖注入容器
let ctx = null;

//  初始化：接收 websocket-server.js 传入的依赖

function init(deps) {
    ctx = deps;
    // 定期清理已过期的客户端会话
    setInterval(() => {
        const now = Date.now();
        for (const [token, session] of clientSessions) {
            if (session.expiresAt < now) clientSessions.delete(token);
        }
        for (const [token, entry] of passTokenCache) {
            if (entry.expiresAt < now) passTokenCache.delete(token);
        }
    }, 60 * 60 * 1000);
}

//  工具函数

function sendJSON(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Session-Token'
    });
    res.end(body);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size > 10 * 1024 * 1024) { reject(new Error('too large')); return; }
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

function getTokenFromHeader(req) {
    // 优先 X-Session-Token，其次 Authorization: Bearer xxx
    const xToken = req.headers['x-session-token'];
    if (xToken) return xToken;
    const auth = req.headers['authorization'] || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    return m ? m[1] : null;
}

function getQueryParam(url, key, defVal) {
    const v = url.searchParams.get(key);
    return v === null ? defVal : v;
}

function parseIntParam(url, key, defVal) {
    const v = url.searchParams.get(key);
    const n = parseInt(v);
    return isNaN(n) ? defVal : n;
}

//  通行证 Token 验证（读取 pass-server 的数据文件）

function verifyPassToken(passToken) {
    if (!passToken) return null;

    const cached = passTokenCache.get(passToken);
    if (cached && cached.expiresAt > Date.now()) {
        return cached.user;
    }

    try {
        if (!fs.existsSync(PASS_TOKENS_FILE)) return null;
        const tokens = JSON.parse(fs.readFileSync(PASS_TOKENS_FILE, 'utf-8'));
        const entry = tokens[passToken];
        if (!entry || entry.expiresAt < Date.now()) {
            if (entry) { delete tokens[passToken]; }
            return null;
        }

        if (!fs.existsSync(UNIFIED_USERS_FILE)) return null;
        const parsed = JSON.parse(fs.readFileSync(UNIFIED_USERS_FILE, 'utf-8'));
        const list = Array.isArray(parsed) ? parsed : Object.values(parsed || {});
        const user = list.find(u => u && u.username === entry.username);
        if (!user) return null;

        const result = {
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            email: user.email,
            avatar: user.avatar || null
        };

        passTokenCache.set(passToken, { user: result, expiresAt: Date.now() + PASS_CACHE_TTL });
        return result;
    } catch (e) {
        console.error('[ClientAPI] 验证 passToken 失败:', e.message);
        return null;
    }
}

//  会话认证：从 HTTP 请求中验证 sessionToken，返回聊天室用户信息

function authenticate(req) {
    const sessionToken = getTokenFromHeader(req);
    if (!sessionToken) return null;

    let userInfo = null;
    if (sessionToken.indexOf('.') > 0 && typeof ctx.verifyAccessToken === 'function') {
        // 双 Token 模式：Bearer Access Token（2 小时）
        const claims = ctx.verifyAccessToken(sessionToken);
        if (!claims) return null;
        userInfo = typeof ctx.findUserById === 'function' ? ctx.findUserById(claims.userId) : null;
    } else {
        // 兼容旧版 X-Session-Token（7 天）
        const session = clientSessions.get(sessionToken);
        if (!session || session.expiresAt < Date.now()) {
            if (session) clientSessions.delete(sessionToken);
            return null;
        }
        userInfo = ctx.users.get(session.username);
    }
    if (!userInfo) return null;

    if (ctx.bannedUsers.has(userInfo.id) || userInfo.banned === true) {
        return { banned: true, banInfo: ctx.bannedUsers.get(userInfo.id) };
    }

    return {
        sessionToken,
        userInfo,
        clientData: {
            id: userInfo.id,
            username: userInfo.username,
            nickname: userInfo.nickname,
            avatar: userInfo.avatar,
            signature: userInfo.signature || '',
            email: userInfo.email || '',
            status: 'online',
            joinedAt: userInfo.joinedAt,
            isAdmin: userInfo.isAdmin || false,
            isSuperAdmin: userInfo.isSuperAdmin || false,
            isAuthenticated: true
        }
    };
}

function requireAuth(req, res) {
    const auth = authenticate(req);
    if (!auth) {
        sendJSON(res, 401, { success: false, error: '未登录或会话已过期，请重新登录' });
        return null;
    }
    if (auth.banned) {
        sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (auth.banInfo.reason || '违规操作') });
        return null;
    }
    return auth;
}

function requireAdmin(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return null;
    if (!auth.clientData.isAdmin) {
        sendJSON(res, 403, { success: false, error: '无权限：仅管理员可操作' });
        return null;
    }
    return auth;
}

//  序列化辅助

function serializeUserBrief(userInfo) {
    if (!userInfo) return null;
    return {
        id: userInfo.id,
        username: userInfo.username,
        nickname: userInfo.nickname,
        avatar: userInfo.avatar,
        signature: userInfo.signature || '',
        status: ctx.onlineUsers.has(userInfo.id) ? 'online' : 'offline',
        joinedAt: userInfo.joinedAt
    };
}

function serializeRoom(room) {
    if (!room) return null;
    return {
        id: room.id,
        name: room.name,
        description: room.description || '',
        createdBy: room.createdBy,
        createdAt: room.createdAt,
        type: room.type || 'chat',
        onlineCount: room.users ? room.users.size : 0,
        hasPassword: !!room.password
    };
}

function serializeMessage(msg) {
    if (!msg) return null;
    return {
        id: msg.data ? msg.data.id : msg.id,
        room: msg.data ? msg.data.room : msg.room,
        content: msg.data ? msg.data.content : msg.content,
        type: msg.data ? msg.data.type : msg.type,
        sender: msg.data ? msg.data.sender : msg.sender,
        timestamp: msg.data ? msg.data.timestamp : msg.timestamp
    };
}

function serializeNote(note) {
    if (!note) return null;
    return {
        id: note.id,
        authorId: note.authorId,
        author: note.author,
        content: note.content,
        createdAt: note.createdAt,
        renoteId: note.renoteId || null,
        quoteId: note.quoteId || null,
        replyId: note.replyId || null,
        reactions: note.reactions || {},
        tags: note.tags || [],
        visibility: note.visibility || 'public'
    };
}

// 路由函数

async function handleRequest(req, res, url, pathname, parts) {
    try {
        if (parts[0] !== 'api' || parts[1] !== 'client') return false;

        // iOS6 原生客户端通信接口（只新增，不改任何现有页面/逻辑）
        if (pathname === '/api/client/announcements' && req.method === 'GET') {
            return handleGetAnnouncements(req, res, url);
        }
        if (pathname === '/api/client/friend-links' && req.method === 'GET') {
            return handleGetFriendLinks(req, res);
        }
        if (pathname === '/api/client/online' && req.method === 'GET') {
            return handleGetOnline(req, res, url);
        }
        if (pathname === '/api/client/emoji' && req.method === 'GET') {
            return handleGetEmoji(req, res);
        }
        if (pathname === '/api/client/upload' && req.method === 'POST') {
            return await handleUploadImage(req, res);
        }
        // 每日签到（iOS 客户端）
        if (pathname === '/api/client/checkin' && req.method === 'GET') {
            return handleGetCheckin(req, res);
        }
        if (pathname === '/api/client/checkin' && req.method === 'POST') {
            return handleDoCheckin(req, res);
        }
        // 图片缩略图（iOS 客户端）：按需 ffmpeg 缩放并落盘缓存，原图 1MB+ → 缩略图几十 KB
        if (pathname === '/api/client/thumb' && req.method === 'GET') {
            return handleThumb(req, res, url);
        }

        // 认证
        if (pathname === '/api/client/auth/sso-login' && req.method === 'POST') {
            return await handleSsoLogin(req, res);
        }
        if (pathname === '/api/client/auth/logout' && req.method === 'POST') {
            return handleLogout(req, res);
        }
        if (pathname === '/api/client/auth/me' && req.method === 'GET') {
            return handleAuthMe(req, res);
        }

        // API 文档
        if (pathname === '/api/client/docs' && req.method === 'GET') {
            return handleDocs(req, res);
        }

        // 嵌入配置（公开只读）：供插件站点查询可嵌入入口
        if (pathname === '/api/client/embed/config' && req.method === 'GET') {
            return handleEmbedConfig(req, res);
        }

        // 用户
        if (pathname === '/api/client/user/me' && req.method === 'GET') {
            return handleGetMe(req, res);
        }
        // 当前用户头像（SSO 账号 avatar 为空时回退到同通行证的老账号头像）
        if (pathname === '/api/client/user/avatar' && req.method === 'GET') {
            return handleGetMyAvatar(req, res);
        }
        if (parts.length === 4 && parts[2] === 'user' && parts[3] === 'profile' && req.method === 'PUT') {
            return handleUpdateProfile(req, res);
        }
        if (parts.length === 4 && parts[2] === 'user' && parts[3] === 'username' && req.method === 'PUT') {
            return handleUpdateUsername(req, res);
        }
        if (parts.length === 4 && parts[2] === 'user' && parts[3]) {
            // GET /api/client/user/:identifier
            if (req.method === 'GET') return handleGetUser(req, res, parts[3]);
        }

        // 好友
        if (pathname === '/api/client/friends' && req.method === 'GET') {
            return handleGetFriends(req, res);
        }
        if (pathname === '/api/client/friends' && req.method === 'POST') {
            return handleAddFriend(req, res);
        }
        if (parts.length === 4 && parts[2] === 'friends' && req.method === 'DELETE') {
            return handleRemoveFriend(req, res, parts[3]);
        }

        // 关注
        if (parts.length === 5 && parts[2] === 'follow' && parts[3] === 'stats' && req.method === 'GET') {
            return handleGetFollowStats(req, res, parts[4]);
        }
        if (parts.length === 5 && parts[2] === 'follow' && parts[3] === 'check' && req.method === 'GET') {
            return handleCheckFollow(req, res, parts[4]);
        }
        if (parts.length === 5 && parts[2] === 'follow' && parts[3] === 'followings' && req.method === 'GET') {
            return handleGetFollowings(req, res, parts[4]);
        }
        if (parts.length === 5 && parts[2] === 'follow' && parts[3] === 'followers' && req.method === 'GET') {
            return handleGetFollowers(req, res, parts[4]);
        }
        if (parts.length === 5 && parts[2] === 'follow' && parts[3] === 'activity' && req.method === 'GET') {
            return handleGetActivity(req, res, parts[4]);
        }
        if (parts.length === 4 && parts[2] === 'follow' && req.method === 'POST') {
            return handleFollowUser(req, res, parts[3]);
        }
        if (parts.length === 4 && parts[2] === 'follow' && req.method === 'DELETE') {
            return handleUnfollowUser(req, res, parts[3]);
        }

        // 房间 / 聊天
        if (pathname === '/api/client/rooms' && req.method === 'GET') {
            return handleGetRooms(req, res);
        }
        if (parts.length === 4 && parts[2] === 'rooms' && parts[3] && req.method === 'GET') {
            return handleGetRoom(req, res, parts[3]);
        }
        if (parts.length === 5 && parts[2] === 'rooms' && parts[4] === 'messages' && req.method === 'GET') {
            return handleGetRoomMessages(req, res, parts[3], url);
        }
        if (parts.length === 5 && parts[2] === 'rooms' && parts[4] === 'messages' && req.method === 'POST') {
            return handleSendRoomMessage(req, res, parts[3]);
        }
        if (parts.length === 5 && parts[2] === 'rooms' && parts[4] === 'plugins' && req.method === 'GET') {
            return handleGetRoomPlugins(req, res, parts[3]);
        }
        if (parts.length === 5 && parts[2] === 'rooms' && parts[4] === 'plugins' && req.method === 'PUT') {
            return handleSetRoomPlugins(req, res, parts[3]);
        }

        // 私聊
        if (pathname === '/api/client/messages/sessions' && req.method === 'GET') {
            return handleGetMessageSessions(req, res);
        }
        if (parts.length === 4 && parts[2] === 'messages' && req.method === 'GET') {
            return handleGetPrivateHistory(req, res, parts[3], url);
        }
        if (parts.length === 4 && parts[2] === 'messages' && req.method === 'POST') {
            return handleSendPrivateMessage(req, res, parts[3]);
        }

        // 论坛
        if (pathname === '/api/client/forum' && req.method === 'GET') {
            return handleGetForumData(req, res, url);
        }
        if (pathname === '/api/client/forum/search' && req.method === 'GET') {
            return handleSearchForum(req, res, url);
        }
        if (pathname === '/api/client/forum/threads' && req.method === 'POST') {
            return handleCreateThread(req, res);
        }
        if (parts.length === 5 && parts[2] === 'forum' && parts[3] === 'boards' && parts[4] && req.method === 'GET') {
            // GET /api/client/forum/boards/:boardId  → 板块下的主题列表
            return handleGetBoardThreads(req, res, parts[4], url);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'boards' && parts[5] === 'threads' && req.method === 'GET') {
            // 兼容 /api/client/forum/boards/:boardId/threads
            return handleGetBoardThreads(req, res, parts[4], url);
        }
        if (parts.length === 5 && parts[2] === 'forum' && parts[3] === 'threads' && parts[4] && req.method === 'GET') {
            return handleGetThread(req, res, parts[4], url);
        }
        if (parts.length === 5 && parts[2] === 'forum' && parts[3] === 'threads' && parts[4] && req.method === 'DELETE') {
            return handleDeleteThread(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'posts' && req.method === 'POST') {
            return handleCreatePost(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'like' && req.method === 'POST') {
            return handleLikeThread(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'react' && req.method === 'POST') {
            return handleReactThread(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'views' && req.method === 'POST') {
            return handleIncThreadViews(req, res, parts[4]);
        }
        if (parts.length === 7 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'pin' && req.method === 'PUT') {
            return handlePinThread(req, res, parts[4]);
        }
        if (parts.length === 7 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'essence' && req.method === 'PUT') {
            return handleEssenceThread(req, res, parts[4]);
        }
        if (parts.length === 7 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'lock' && req.method === 'PUT') {
            return handleLockThread(req, res, parts[4]);
        }
        if (parts.length === 7 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'posts' && parts[6] && req.method === 'DELETE') {
            return handleDeletePost(req, res, parts[4], parts[6]);
        }
        if (parts.length === 7 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'posts' && parts[6] && req.method === 'POST') {
            // POST /api/client/forum/threads/:threadId/posts/:postId/like  → 不匹配，下面单独处理
        }
        if (parts.length === 8 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'posts' && parts[7] === 'like' && req.method === 'POST') {
            return handleLikePost(req, res, parts[4], parts[6]);
        }
        if (parts.length === 8 && parts[2] === 'forum' && parts[3] === 'threads' && parts[5] === 'posts' && parts[7] === 'react' && req.method === 'POST') {
            return handleReactPost(req, res, parts[4], parts[6]);
        }
        if (parts.length === 6 && parts[2] === 'forum' && parts[3] === 'user' && parts[4] && parts[5] === 'threads' && req.method === 'GET') {
            return handleGetUserThreads(req, res, parts[4]);
        }

        // 笔记 / Timeline
        if (pathname === '/api/client/notes/timeline' && req.method === 'GET') {
            return handleGetTimeline(req, res, url);
        }
        if (pathname === '/api/client/notes' && req.method === 'POST') {
            return handleCreateNote(req, res);
        }
        if (parts.length === 4 && parts[2] === 'notes' && parts[3] && req.method === 'GET') {
            return handleGetNote(req, res, parts[3]);
        }
        if (parts.length === 5 && parts[2] === 'notes' && parts[4] === 'react' && req.method === 'POST') {
            return handleReactNote(req, res, parts[3]);
        }
        if (parts.length === 5 && parts[2] === 'notes' && parts[4] === 'renote' && req.method === 'POST') {
            return handleRenote(req, res, parts[3]);
        }

        // 管理后台
        if (pathname === '/api/client/admin/stats' && req.method === 'GET') {
            return handleAdminStats(req, res);
        }
        if (pathname === '/api/client/admin/users' && req.method === 'GET') {
            return handleAdminGetUsers(req, res);
        }
        if (parts.length === 6 && parts[2] === 'admin' && parts[3] === 'users' && parts[5] === 'ban' && req.method === 'POST') {
            return handleAdminBanUser(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'admin' && parts[3] === 'users' && parts[5] === 'unban' && req.method === 'POST') {
            return handleAdminUnbanUser(req, res, parts[4]);
        }
        if (parts.length === 5 && parts[2] === 'admin' && parts[3] === 'users' && req.method === 'DELETE') {
            return handleAdminDeleteUser(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'admin' && parts[3] === 'users' && parts[5] === 'set-admin' && req.method === 'POST') {
            return handleAdminSetAdmin(req, res, parts[4]);
        }
        if (parts.length === 6 && parts[2] === 'admin' && parts[3] === 'users' && parts[5] === 'set-super-admin' && req.method === 'POST') {
            return handleAdminSetSuperAdmin(req, res, parts[4]);
        }
        if (pathname === '/api/client/admin/rooms' && req.method === 'GET') {
            return handleAdminGetRooms(req, res);
        }
        if (pathname === '/api/client/admin/rooms' && req.method === 'POST') {
            return handleAdminCreateRoom(req, res);
        }
        if (parts.length === 5 && parts[2] === 'admin' && parts[3] === 'rooms' && req.method === 'DELETE') {
            return handleAdminDeleteRoom(req, res, parts[4]);
        }
        if (pathname === '/api/client/admin/announcement' && req.method === 'POST') {
            return handleAdminAnnouncement(req, res);
        }
        if (pathname === '/api/client/admin/messages' && req.method === 'GET') {
            return handleAdminGetMessages(req, res, url);
        }
        if (parts.length === 5 && parts[2] === 'admin' && parts[3] === 'messages' && req.method === 'DELETE') {
            return handleAdminDeleteMessage(req, res, parts[4], url);
        }

        return false;
    } catch (e) {
        console.error('[ClientAPI] Error:', e.message);
        sendJSON(res, 500, { success: false, error: '服务器错误: ' + e.message });
        return true;
    }
}

//  iOS6 原生客户端通信接口（只读 + 上传，纯新增）

// GET /api/client/announcements?roomId=
function handleGetAnnouncements(req, res, url) {
    const roomId = url.searchParams.get('roomId');
    let list = Array.isArray(ctx.announcements) ? ctx.announcements : [];
    if (roomId) {
        list = list.filter(a => !a.target || a.target === 'all' || (a.target === 'room' && a.roomId === roomId));
    }
    sendJSON(res, 200, { success: true, announcements: list.slice(-10), timestamp: Date.now() });
}

// GET /api/client/friend-links
function handleGetFriendLinks(req, res) {
    const links = typeof ctx.getApprovedFriendLinks === 'function' ? ctx.getApprovedFriendLinks() : [];
    sendJSON(res, 200, { success: true, links: links, timestamp: Date.now() });
}

// GET /api/client/online?roomId=
function handleGetOnline(req, res, url) {
    const roomId = url.searchParams.get('roomId');
    const online = [];
    const seen = new Set();
    const roomIds = roomId ? [roomId] : Array.from(ctx.rooms ? ctx.rooms.keys() : []);
    roomIds.forEach((id) => {
        const users = ctx.getOnlineUsersInRoom ? ctx.getOnlineUsersInRoom(id) : [];
        users.forEach((u) => {
            if (!u || seen.has(u.id)) return;
            seen.add(u.id);
            online.push({
                id: u.id,
                username: u.username || '',
                nickname: u.nickname || u.username || '',
                avatar: u.avatar || '',
                verified: !!u.verified
            });
        });
    });
    const rooms = [];
    ctx.rooms.forEach((r, id) => {
        rooms.push({ id, name: r.name, type: r.type, onlineCount: ctx.getOnlineUsersInRoom ? ctx.getOnlineUsersInRoom(id).length : 0 });
    });
    sendJSON(res, 200, { success: true, onlineCount: online.length, online, rooms, timestamp: Date.now() });
}

// GET /api/client/emoji
function handleGetEmoji(req, res) {
    const emojiDir = path.join(__dirname, 'assets', 'emoji');
    const packs = {};
    try {
        fs.readdirSync(emojiDir).forEach(name => {
            const p = path.join(emojiDir, name);
            if (fs.statSync(p).isDirectory()) {
                packs[name] = fs.readdirSync(p).filter(f => /\.(png|gif|jpg)$/i.test(f)).map(f => f.replace(/\.[^.]+$/, ''));
            }
        });
    } catch (e) { /* 忽略 */ }
    sendJSON(res, 200, { success: true, packs, timestamp: Date.now() });
}

// POST /api/client/upload  { dataUrl }  base64 图片落盘，返回可访问 URL
async function handleUploadImage(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const body = await readBody(req);
    const dataUrl = body.dataUrl || body.image || body.content;
    const stored = ctx.storeChatImage ? ctx.storeChatImage(dataUrl) : null;
    if (!stored || !stored.url) {
        return sendJSON(res, 400, { success: false, error: '图片格式无效或过大（需 base64 data:image/...，≤8MB）' });
    }
    sendJSON(res, 200, { success: true, url: stored.url, mime: stored.mime });
}

// ---------- 图片缩略图（iOS 客户端专用）----------
// GET /api/client/thumb?u=<站点图片URL或相对路径>&w=640
// 只允许本站 uploads/ assets/ 下的图片，防目录穿越；ffmpeg 限并发 2，结果落盘复用
const THUMB_DIR = path.join(__dirname, 'uploads', '.thumbs');
const THUMB_MAX_WIDTH = 1280;
const THUMB_CONCURRENCY = 2;
let thumbRunning = 0;
const thumbWaiting = [];
const thumbInflight = new Map();

function resolveLocalImagePath(raw) {
    if (!raw) return null;
    let p = String(raw).trim();
    if (!p) return null;
    p = p.replace(/^https?:\/\/[^/]+/i, '');
    p = p.split('?')[0].split('#')[0];
    try { p = decodeURIComponent(p); } catch (e) { /* 保留原串 */ }
    if (p.startsWith('/xiaoheiwo/chat/')) p = p.slice('/xiaoheiwo/chat/'.length);
    else if (p.startsWith('/chat/')) p = p.slice('/chat/'.length);
    else p = p.replace(/^\/+/, '');
    if (!/^(uploads|assets)\//.test(p)) return null;
    if (!/\.(jpe?g|png|gif|webp|bmp)$/i.test(p)) return null;
    const root = path.resolve(__dirname);
    const abs = path.resolve(root, p);
    if (abs !== root && !abs.startsWith(root + path.sep)) return null;
    return abs;
}

function thumbContentType(file) {
    if (/\.png$/i.test(file)) return 'image/png';
    if (/\.gif$/i.test(file)) return 'image/gif';
    if (/\.webp$/i.test(file)) return 'image/webp';
    return 'image/jpeg';
}

function serveImageFile(res, file) {
    try {
        const st = fs.statSync(file);
        if (res.headersSent) return;
        res.writeHead(200, {
            'Content-Type': thumbContentType(file),
            'Content-Length': st.size,
            'Cache-Control': 'public, max-age=604800',
            'Access-Control-Allow-Origin': '*'
        });
        fs.createReadStream(file).pipe(res);
    } catch (e) {
        if (!res.headersSent) sendJSON(res, 404, { success: false, error: '图片不存在' });
    }
}

function runThumbJob(job) {
    thumbRunning++;
    const { src, out, width, done } = job;
    const tmp = out + '.' + process.pid + '.tmp.jpg';
    let finished = false;
    const finish = (err) => {
        if (finished) return;
        finished = true;
        thumbRunning--;
        if (!err && fs.existsSync(tmp)) {
            try { fs.renameSync(tmp, out); } catch (e) { err = e; }
        }
        if (err) { try { fs.unlinkSync(tmp); } catch (e) {} }
        try { done(err); } catch (e) {}
        const next = thumbWaiting.shift();
        if (next) runThumbJob(next);
    };
    try {
        const { spawn } = require('child_process');
        const args = ['-y', '-loglevel', 'error', '-i', src,
            '-vf', 'scale=\'min(' + width + ',iw)\':-2',
            '-frames:v', '1', '-q:v', '5', tmp];
        const proc = spawn('ffmpeg', args, { stdio: 'ignore' });
        const timer = setTimeout(() => {
            try { proc.kill('SIGKILL'); } catch (e) {}
            finish(new Error('ffmpeg timeout'));
        }, 20000);
        proc.on('error', (e) => { clearTimeout(timer); finish(e); });
        proc.on('close', (code) => { clearTimeout(timer); finish(code === 0 ? null : new Error('ffmpeg exit ' + code)); });
    } catch (e) {
        finish(e);
    }
}

function enqueueThumb(src, out, width, done) {
    const job = { src, out, width, done };
    if (thumbRunning < THUMB_CONCURRENCY) runThumbJob(job);
    else thumbWaiting.push(job);
}

function handleThumb(req, res, url) {
    const rawU = url.searchParams.get('u') || '';
    let width = parseInt(url.searchParams.get('w') || '640', 10);
    if (!Number.isFinite(width) || width < 64) width = 640;
    if (width > THUMB_MAX_WIDTH) width = THUMB_MAX_WIDTH;

    const src = resolveLocalImagePath(rawU);
    if (!src) { sendJSON(res, 400, { success: false, error: '不支持的图片地址' }); return true; }
    let st = null;
    try { st = fs.statSync(src); } catch (e) { sendJSON(res, 404, { success: false, error: '图片不存在' }); return true; }
    if (st.size > 30 * 1024 * 1024) { serveImageFile(res, src); return true; }   // 超大图直接回原图

    const key = crypto.createHash('sha1').update(src + '|' + width).digest('hex');
    const out = path.join(THUMB_DIR, key + '.jpg');
    if (fs.existsSync(out)) { serveImageFile(res, out); return true; }
    try { fs.mkdirSync(THUMB_DIR, { recursive: true }); } catch (e) {}

    if (thumbInflight.has(key)) {
        thumbInflight.get(key).push({ res, src });
        return true;
    }
    thumbInflight.set(key, [{ res, src }]);
    enqueueThumb(src, out, width, (err) => {
        const waiters = thumbInflight.get(key) || [];
        thumbInflight.delete(key);
        const ok = !err && fs.existsSync(out);
        for (const w of waiters) {
            try {
                if (ok) serveImageFile(w.res, out);
                else serveImageFile(w.res, w.src);   // ffmpeg 失败回退原图
            } catch (e) {}
        }
    });
    return true;
}

// GET /api/client/checkin  签到状态（需登录）
function handleGetCheckin(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return true;
    const state = typeof ctx.getCheckinState === 'function'
        ? ctx.getCheckinState(auth.clientData.id)
        : { enabled: false, checkedToday: false, streak: 0, totalDays: 0, balance: 0, ledger: [] };
    sendJSON(res, 200, { success: true, checkin: state, timestamp: Date.now() });
    return true;
}

// POST /api/client/checkin  执行签到（需登录）
function handleDoCheckin(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return true;
    const result = typeof ctx.performCheckin === 'function'
        ? ctx.performCheckin(auth.clientData.id)
        : { success: false, message: '签到功能暂不可用' };
    const state = typeof ctx.getCheckinState === 'function'
        ? ctx.getCheckinState(auth.clientData.id)
        : null;
    sendJSON(res, 200, {
        success: !!result.success,
        gained: result.gained || 0,
        message: result.message || '',
        alreadyChecked: !!result.alreadyChecked,
        checkin: state,
        timestamp: Date.now()
    });
    return true;
}

//  认证 API

// POST /api/client
async function handleSsoLogin(req, res) {
    let passToken;
    try {
        const body = await readBody(req);
        passToken = body.passToken || getTokenFromHeader(req);
    } catch (e) {
        passToken = getTokenFromHeader(req);
    }

    if (!passToken) {
        return sendJSON(res, 400, { success: false, error: '请提供通行证 Token（passToken）' });
    }

    const passUser = verifyPassToken(passToken);
    if (!passUser) {
        return sendJSON(res, 401, { success: false, error: '通行证 Token 无效或已过期' });
    }

    const ssoUsername = 'yl_' + passUser.username;
    let userInfo = ctx.users.get(ssoUsername);

    if (userInfo && ctx.bannedUsers.has(userInfo.id)) {
        const banInfo = ctx.bannedUsers.get(userInfo.id);
        return sendJSON(res, 403, { success: false, error: '账号已被封禁：' + (banInfo.reason || '违规操作') });
    }

    if (userInfo) {
        userInfo.nickname = passUser.nickname || userInfo.nickname;
        userInfo.status = 'online';
    } else {
        // 首次 SSO 登录，自动创建聊天室账号
        const userId = ctx.generateClientId();
        userInfo = {
            id: userId,
            username: ssoUsername,
            nickname: passUser.nickname || passUser.username,
            password: 'sha256:' + ctx.hashPassword(passUser.id + '_sso_' + Date.now()),
            avatar: '',
            signature: '妖灵社区通行证用户',
            status: 'online',
            joinedAt: Date.now(),
            isAdmin: false,
            passwordHashed: true,
            ssoPassId: passUser.id
        };
        ctx.users.set(ssoUsername, userInfo);
        ctx.saveUsersData();
        if (!ctx.friendships.has(userId)) ctx.friendships.set(userId, new Set());
        if (!ctx.followings.has(userId)) ctx.followings.set(userId, new Set());
        if (!ctx.userActivities.has(userId)) ctx.userActivities.set(userId, []);
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    clientSessions.set(sessionToken, {
        userId: userInfo.id,
        username: userInfo.username,
        expiresAt: Date.now() + SESSION_TTL
    });

    console.log('[ClientAPI] SSO 登录成功:', ssoUsername, '(' + userInfo.id + ')');

    return sendJSON(res, 200, {
        success: true,
        sessionToken,
        expiresIn: SESSION_TTL,
        user: {
            id: userInfo.id,
            username: userInfo.username,
            nickname: userInfo.nickname,
            avatar: userInfo.avatar,
            signature: userInfo.signature || '',
            email: userInfo.email || '',
            isAdmin: userInfo.isAdmin || false,
            isSuperAdmin: userInfo.isSuperAdmin || false,
            joinedAt: userInfo.joinedAt,
            isSso: true
        }
    });
}

// POST /api/client/auth/logout
function handleLogout(req, res) {
    const token = getTokenFromHeader(req);
    if (token) clientSessions.delete(token);
    sendJSON(res, 200, { success: true, message: '已退出登录' });
}

// GET /api/client/auth/me
function handleAuthMe(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const u = auth.userInfo;
    sendJSON(res, 200, {
        success: true,
        user: {
            id: u.id,
            username: u.username,
            nickname: u.nickname,
            avatar: u.avatar,
            signature: u.signature || '',
            email: u.email || '',
            isAdmin: u.isAdmin || false,
            isSuperAdmin: u.isSuperAdmin || false,
            joinedAt: u.joinedAt,
            status: ctx.onlineUsers.has(u.id) ? 'online' : 'offline'
        }
    });
}

//  用户 API

// GET /api/client/user/me
function handleGetMe(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;
    const u = auth.userInfo;
    const stats = ctx.getFollowStats(u.id);
    const threadCount = ctx.forumThreads.filter(t => t.author && t.author.id === u.id).length;
    sendJSON(res, 200, {
        success: true,
        user: {
            id: u.id,
            username: u.username,
            nickname: u.nickname,
            avatar: u.avatar,
            signature: u.signature || '',
            email: u.email || '',
            status: ctx.onlineUsers.has(u.id) ? 'online' : 'offline',
            isAdmin: u.isAdmin || false,
            isSuperAdmin: u.isSuperAdmin || false,
            joinedAt: u.joinedAt,
            followingCount: stats.following,
            followerCount: stats.followers,
            threadCount: threadCount
        }
    });
}

// GET /api/client/user/:identifier（用户名或用户ID）
function handleGetUser(req, res, identifier) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const user = ctx.findUserByIdentifier(identifier);
    if (!user) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }

    const myFriends = ctx.friendships.get(auth.clientData.id);
    const isFriend = myFriends ? myFriends.has(user.id) : false;
    const stats = ctx.getFollowStats(user.id);
    const myFollow = ctx.followings.get(auth.clientData.id);
    const isFollowing = myFollow ? myFollow.has(user.id) : false;
    const threadCount = ctx.forumThreads.filter(t => t.author && t.author.id === user.id).length;

    sendJSON(res, 200, {
        success: true,
        user: {
            id: user.id,
            username: user.username,
            nickname: user.nickname,
            avatar: user.avatar,
            signature: user.signature || '',
            status: ctx.onlineUsers.has(user.id) ? 'online' : 'offline',
            isFriend: isFriend,
            isFollowing: isFollowing,
            followingCount: stats.following,
            followerCount: stats.followers,
            joinedAt: user.joinedAt,
            threadCount: threadCount
        }
    });
}

// PUT /api/client/user/profile
async function handleUpdateProfile(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { nickname, avatar, signature } = body;
    const userInfo = auth.userInfo;

    if (nickname !== undefined) {
        if (typeof nickname !== 'string' || nickname.length < 2 || nickname.length > 20) {
            return sendJSON(res, 400, { success: false, error: '昵称长度需在2-20个字符之间' });
        }
        userInfo.nickname = ctx.sanitizeInput(nickname);
    }

    if (avatar !== undefined) {
        const validAvatars = ['avatar1', 'avatar2', 'avatar3', 'avatar4'];
        if (!validAvatars.includes(avatar) && !avatar.startsWith('/uploads/avatars/')) {
            return sendJSON(res, 400, { success: false, error: '无效的头像' });
        }
        userInfo.avatar = avatar;
        // 论坛头像
        ctx.forumThreads.forEach(t => {
            if (t.author && t.author.id === userInfo.id) t.author.avatar = avatar;
            if (t.posts) t.posts.forEach(p => {
                if (p.author && p.author.id === userInfo.id) p.author.avatar = avatar;
            });
        });
        ctx.saveForumData();
    }

    if (signature !== undefined) {
        if (typeof signature === 'string' && signature.length > 100) {
            return sendJSON(res, 400, { success: false, error: '个性签名不能超过100个字符' });
        }
        userInfo.signature = ctx.sanitizeInput(signature) || '';
    }

    ctx.saveUsersData();
    sendJSON(res, 200, {
        success: true,
        message: '资料更新成功',
        user: {
            id: userInfo.id,
            username: userInfo.username,
            nickname: userInfo.nickname,
            avatar: userInfo.avatar,
            signature: userInfo.signature || ''
        }
    });
}

// PUT /api/client/user/username
async function handleUpdateUsername(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const newUsername = body.username;
    if (!newUsername || typeof newUsername !== 'string') {
        return sendJSON(res, 400, { success: false, error: '请输入新用户名' });
    }
    const trimmed = newUsername.trim();
    if (!ctx.isValidUsername(trimmed)) {
        return sendJSON(res, 400, { success: false, error: '用户名需为3-20位字母、数字或下划线' });
    }
    const reserved = ['admin', 'system', 'root'];
    if (reserved.includes(trimmed.toLowerCase())) {
        return sendJSON(res, 400, { success: false, error: '该用户名禁止使用' });
    }
    const oldUsername = auth.userInfo.username;
    if (trimmed === oldUsername) {
        return sendJSON(res, 200, { success: true, username: trimmed, message: '用户名未变化' });
    }
    if (ctx.users.has(trimmed)) {
        return sendJSON(res, 409, { success: false, error: '该用户名已被占用' });
    }

    ctx.users.delete(oldUsername);
    auth.userInfo.username = trimmed;
    ctx.users.set(trimmed, auth.userInfo);

    const session = clientSessions.get(auth.sessionToken);
    if (session) session.username = trimmed;

    ctx.saveUsersData();
    sendJSON(res, 200, { success: true, username: trimmed, message: '用户名修改成功' });
}

//  好友 API

// GET /api/client/friends
function handleGetFriends(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const myFriends = ctx.friendships.get(auth.clientData.id);
    const friendList = [];
    if (myFriends) {
        for (const friendId of myFriends) {
            const brief = ctx.buildUserBrief(friendId);
            if (brief) friendList.push(brief);
        }
    }
    friendList.sort((a, b) => (a.nickname || '').localeCompare(b.nickname || ''));
    sendJSON(res, 200, {
        success: true,
        friends: friendList,
        onlineCount: friendList.filter(f => f.status === 'online').length,
        totalCount: friendList.length
    });
}

// POST /api/client/friends  { identifier }
async function handleAddFriend(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { identifier } = body;
    if (!identifier) {
        return sendJSON(res, 400, { success: false, error: '请提供用户名或用户ID' });
    }

    const targetUser = ctx.findUserByIdentifier(identifier);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    if (targetUser.id === auth.clientData.id) {
        return sendJSON(res, 400, { success: false, error: '不能添加自己为好友' });
    }

    if (!ctx.friendships.has(auth.clientData.id)) ctx.friendships.set(auth.clientData.id, new Set());
    if (!ctx.friendships.has(targetUser.id)) ctx.friendships.set(targetUser.id, new Set());

    const myFriends = ctx.friendships.get(auth.clientData.id);
    if (myFriends.has(targetUser.id)) {
        return sendJSON(res, 400, { success: false, error: '该用户已经是你的好友' });
    }

    myFriends.add(targetUser.id);
    ctx.friendships.get(targetUser.id).add(auth.clientData.id);

    // 如果对方在线，通过 WebSocket 通知
    const targetWs = ctx.getClientById(targetUser.id);
    if (targetWs && targetWs.readyState === 1) {
        const WebSocket = ctx.WebSocket;
        targetWs.send(JSON.stringify({
            type: 'friend_request',
            data: {
                friend: {
                    id: auth.clientData.id,
                    username: auth.clientData.username,
                    nickname: auth.clientData.nickname,
                    avatar: auth.clientData.avatar,
                    status: 'online'
                },
                message: auth.clientData.nickname + ' 添加你为好友'
            }
        }));
    }

    sendJSON(res, 200, {
        success: true,
        message: '添加好友成功',
        friend: ctx.buildUserBrief(targetUser.id)
    });
}

// DELETE /api/client/friends/:userId
function handleRemoveFriend(req, res, friendId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const myFriends = ctx.friendships.get(auth.clientData.id);
    if (!myFriends || !myFriends.has(friendId)) {
        return sendJSON(res, 400, { success: false, error: '该用户不是你的好友' });
    }

    myFriends.delete(friendId);
    const targetFriends = ctx.friendships.get(friendId);
    if (targetFriends) targetFriends.delete(auth.clientData.id);

    sendJSON(res, 200, { success: true, message: '删除好友成功', friendId: friendId });
}

//  关注 API

// GET /api/client/follow/stats/:userId
function handleGetFollowStats(req, res, userId) {
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const stats = ctx.getFollowStats(targetUser.id);
    const auth = authenticate(req);
    let isFollowing = false, isFollowingBack = false;
    if (auth && !auth.banned) {
        const myFollow = ctx.followings.get(auth.clientData.id);
        isFollowing = myFollow ? myFollow.has(targetUser.id) : false;
        const targetFollow = ctx.followings.get(targetUser.id);
        isFollowingBack = targetFollow ? targetFollow.has(auth.clientData.id) : false;
    }
    sendJSON(res, 200, {
        success: true,
        userId: targetUser.id,
        followingCount: stats.following,
        followerCount: stats.followers,
        isFollowing: isFollowing,
        isFollowingBack: isFollowingBack
    });
}

// GET /api/client/follow/check/:userId
function handleCheckFollow(req, res, userId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const myFollow = ctx.followings.get(auth.clientData.id);
    const isFollowing = myFollow ? myFollow.has(targetUser.id) : false;
    const targetFollow = ctx.followings.get(targetUser.id);
    const isFollowingBack = targetFollow ? targetFollow.has(auth.clientData.id) : false;
    const stats = ctx.getFollowStats(targetUser.id);
    sendJSON(res, 200, {
        success: true,
        userId: targetUser.id,
        isFollowing: isFollowing,
        isFollowingBack: isFollowingBack,
        followingCount: stats.following,
        followerCount: stats.followers
    });
}

// GET /api/client/follow/followings/:userId
function handleGetFollowings(req, res, userId) {
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const set = ctx.followings.get(targetUser.id) || new Set();
    const list = [];
    for (const uid of set) {
        const brief = ctx.buildUserBrief(uid);
        if (brief) list.push(brief);
    }
    sendJSON(res, 200, { success: true, userId: targetUser.id, list: list });
}

// GET /api/client/follow/followers/:userId
function handleGetFollowers(req, res, userId) {
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const followers = [];
    for (const [followerId, set] of ctx.followings) {
        if (set.has(targetUser.id)) {
            const brief = ctx.buildUserBrief(followerId);
            if (brief) followers.push(brief);
        }
    }
    sendJSON(res, 200, { success: true, userId: targetUser.id, list: followers });
}

// GET /api/client/follow/activity/:userId
function handleGetActivity(req, res, userId) {
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const activities = ctx.userActivities.get(targetUser.id) || [];
    // 计算 7 天活动量
    const daily = {};
    const now = Date.now();
    const oneDay = 86400000;
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now - i * oneDay);
        const key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
        daily[key] = 0;
    }
    for (const act of activities) {
        const d = new Date(act.timestamp);
        const key = d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
        if (key in daily) daily[key]++;
    }
    const weekly = Object.values(daily);
    const detailed = activities.slice(0, 30).map(act => {
        const item = { type: act.type, timestamp: act.timestamp };
        if (act.type === 'follow' && act.target) {
            const u = ctx.findUserByIdentifier(act.target);
            if (u) item.targetUser = { id: u.id, username: u.username, nickname: u.nickname, avatar: u.avatar };
        } else if ((act.type === 'post' || act.type === 'reply') && act.target) {
            const t = ctx.forumThreads.find(x => x.id === act.target);
            item.thread = t ? { id: t.id, title: t.title } : { id: act.target, title: '' };
        }
        return item;
    });
    const stats = { post: 0, reply: 0, follow: 0 };
    for (const act of activities) { if (stats[act.type] !== undefined) stats[act.type]++; }
    sendJSON(res, 200, {
        success: true,
        userId: targetUser.id,
        activities: detailed,
        weekly: weekly,
        total: activities.length,
        stats: stats
    });
}

// POST /api/client/follow/:userId
function handleFollowUser(req, res, userId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    if (String(userId) === String(auth.clientData.id)) {
        return sendJSON(res, 400, { success: false, error: '不能关注自己' });
    }
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '目标用户不存在' });
    }
    if (!ctx.followings.has(auth.clientData.id)) ctx.followings.set(auth.clientData.id, new Set());
    const myFollow = ctx.followings.get(auth.clientData.id);
    if (myFollow.has(targetUser.id)) {
        return sendJSON(res, 400, { success: false, error: '已经关注了该用户', isFollowing: true });
    }
    myFollow.add(targetUser.id);
    ctx.recordActivity(auth.clientData.id, 'follow', targetUser.id);

    // 通知被关注用户有新粉丝
    const targetWs = ctx.getClientById(targetUser.id);
    if (targetWs && targetWs.readyState === 1) {
        targetWs.send(JSON.stringify({
            type: 'new_follower',
            data: {
                user: {
                    id: auth.clientData.id,
                    username: auth.clientData.username,
                    nickname: auth.clientData.nickname,
                    avatar: auth.clientData.avatar
                },
                message: auth.clientData.nickname + ' 关注了你'
            }
        }));
    }

    const stats = ctx.getFollowStats(targetUser.id);
    sendJSON(res, 200, {
        success: true,
        message: '关注成功',
        userId: targetUser.id,
        isFollowing: true,
        followerCount: stats.followers
    });
}

// DELETE /api/client/follow/:userId
function handleUnfollowUser(req, res, userId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '目标用户不存在' });
    }
    const myFollow = ctx.followings.get(auth.clientData.id);
    if (!myFollow || !myFollow.has(targetUser.id)) {
        return sendJSON(res, 200, { success: true, isFollowing: false, message: '未关注该用户' });
    }
    myFollow.delete(targetUser.id);
    const stats = ctx.getFollowStats(targetUser.id);
    sendJSON(res, 200, {
        success: true,
        message: '已取消关注',
        userId: targetUser.id,
        isFollowing: false,
        followerCount: stats.followers
    });
}

//  房间 / 聊天 API

// GET /api/client/rooms
function handleGetRooms(req, res) {
    const roomList = [];
    for (const [id, room] of ctx.rooms) {
        roomList.push(serializeRoom(room));
    }
    roomList.sort((a, b) => a.createdAt - b.createdAt);
    sendJSON(res, 200, {
        success: true,
        rooms: roomList,
        total: roomList.length
    });
}

// GET /api/client/rooms/:roomId
function handleGetRoom(req, res, roomId) {
    const room = ctx.rooms.get(roomId);
    if (!room) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }
    sendJSON(res, 200, { success: true, room: serializeRoom(room) });
}

// GET /api/client/rooms/:roomId/messages?page=1&limit=50
function handleGetRoomMessages(req, res, roomId, url) {
    if (!ctx.rooms.has(roomId)) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }
    const limit = Math.min(ctx.MAX_HISTORY_MESSAGES || 500, Math.max(1, parseIntParam(url, 'limit', 50)));
    const history = ctx.getRoomHistory(roomId);
    const messages = history.slice(-limit).map(serializeMessage);
    sendJSON(res, 200, {
        success: true,
        roomId: roomId,
        messages: messages,
        total: history.length
    });
}

// POST /api/client/rooms/:roomId/messages  { content, type }
async function handleSendRoomMessage(req, res, roomId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const content = body.content;
    if (!content || !String(content).trim()) {
        return sendJSON(res, 400, { success: false, error: '消息内容不能为空' });
    }

    const room = ctx.rooms.get(roomId);
    if (!room) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }
    if (room.type === 'forum') {
        return sendJSON(res, 400, { success: false, error: '论坛房间不支持直接发消息，请使用论坛 API' });
    }

    let sanitized = ctx.sanitizeInput(String(content));
    sanitized = ctx.truncateInput(sanitized, 2000);

    ctx.incMessageCount();

    const message = {
        type: 'user_message',
        data: {
            id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
            room: roomId,
            content: sanitized,
            type: body.type || 'text',
            sender: {
                id: auth.clientData.id,
                nickname: auth.clientData.nickname,
                avatar: auth.clientData.avatar,
                status: 'online'
            },
            timestamp: Date.now(),
            isOwn: false
        }
    };

    ctx.broadcastToRoom(roomId, message, null);

    // 存入磁盘历史（不驻留内存）
    ctx.pushRoomHistory(roomId, message);

    sendJSON(res, 200, {
        success: true,
        message: serializeMessage(message)
    });
}

// GET /api/client/rooms/:roomId/plugins
function handleGetRoomPlugins(req, res, roomId) {
    const room = ctx.rooms.get(roomId);
    if (!room) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }
    sendJSON(res, 200, {
        success: true,
        roomId: roomId,
        plugins: room.defaultPlugins || [],
        isDefaultRoom: roomId === 'general'
    });
}

// PUT /api/client/rooms/:roomId/plugins  { plugins: [] }
async function handleSetRoomPlugins(req, res, roomId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const room = ctx.rooms.get(roomId);
    if (!room) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }
    const isOwner = room.createdBy === auth.clientData.id;
    if (!isOwner && !auth.clientData.isAdmin) {
        return sendJSON(res, 403, { success: false, error: '无权限：只有房间创建者或管理员可以设置房间插件' });
    }

    const body = await readBody(req);
    const plugins = body.plugins || [];
    if (!Array.isArray(plugins)) {
        return sendJSON(res, 400, { success: false, error: '插件数据格式错误' });
    }
    const validPlugins = plugins.slice(0, 20).map(p => ({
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

    // 通知房间内在线客户端插件列表已更新
    ctx.broadcastToRoom(roomId, {
        type: 'room_plugins_updated',
        data: { roomId, plugins: validPlugins, isDefaultRoom: roomId === 'general', updatedBy: { id: auth.clientData.id, nickname: auth.clientData.nickname }, timestamp: Date.now() }
    }, null);

    sendJSON(res, 200, { success: true, message: '房间插件设置成功', plugins: validPlugins });
}

//  私聊 API

// GET /api/client/messages/sessions
// GET /api/client/user/avatar  当前登录用户头像
// SSO 自动创建的聊天室账号 avatar 常为空；同一通行证下若有老账号（如 admin_002）带头像则回退使用
function handleGetMyAvatar(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return true;
    const u = auth.userInfo;
    let avatar = u.avatar || '';
    if (!avatar && u.ssoPassId && ctx.users) {
        for (const other of ctx.users.values()) {
            if (other && other !== u && other.ssoPassId === u.ssoPassId && other.avatar) {
                avatar = other.avatar;
                break;
            }
        }
    }
    sendJSON(res, 200, { success: true, avatar: avatar, timestamp: Date.now() });
    return true;
}

function handleGetMessageSessions(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const myId = auth.clientData.id;
    const sessions = [];
    for (const [sessionId, messages] of ctx.privateMessageHistory) {
        if (!sessionId.includes(myId)) continue;

        const parts = sessionId.split('_');
        const otherId = parts.find(p => p !== myId);
        if (!otherId) continue;
        const lastMsg = messages[messages.length - 1];
        if (!lastMsg) continue;
        const brief = ctx.buildUserBrief(otherId);
        sessions.push({
            sessionId: sessionId,
            userId: otherId,
            user: brief,
            lastMessage: {
                content: lastMsg.content,
                type: lastMsg.type,
                timestamp: lastMsg.timestamp,
                fromUserId: lastMsg.fromUserId
            },
            messageCount: messages.length
        });
    }
    sessions.sort((a, b) => (b.lastMessage.timestamp || 0) - (a.lastMessage.timestamp || 0));
    sendJSON(res, 200, { success: true, sessions: sessions });
}

// GET /api/client/messages/:userId?limit=50
function handleGetPrivateHistory(req, res, friendId, url) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const limit = Math.min(ctx.MAX_HISTORY_MESSAGES || 500, Math.max(1, parseIntParam(url, 'limit', 50)));
    const sessionId = ctx.getPrivateSessionId(auth.clientData.id, friendId);
    const history = ctx.privateMessageHistory.get(sessionId) || [];
    const messages = history.slice(-limit);
    sendJSON(res, 200, {
        success: true,
        friendId: friendId,
        messages: messages,
        total: history.length
    });
}

// POST /api/client/messages/:userId  { content, type }
async function handleSendPrivateMessage(req, res, toUserId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const content = body.content;
    if (!content || !String(content).trim()) {
        return sendJSON(res, 400, { success: false, error: '消息内容不能为空' });
    }
    if (toUserId === auth.clientData.id) {
        return sendJSON(res, 400, { success: false, error: '不能给自己发私信' });
    }

    const targetUser = ctx.findUserByIdentifier(toUserId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '目标用户不存在' });
    }

    let sanitized = ctx.sanitizeInput(String(content));
    sanitized = ctx.truncateInput(sanitized, 2000);

    const message = {
        id: 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9),
        fromUserId: auth.clientData.id,
        toUserId: targetUser.id,
        content: sanitized,
        type: body.type || 'text',
        sender: {
            id: auth.clientData.id,
            nickname: auth.clientData.nickname,
            avatar: auth.clientData.avatar,
            status: 'online'
        },
        timestamp: Date.now()
    };

    const sessionId = ctx.getPrivateSessionId(auth.clientData.id, targetUser.id);
    if (!ctx.privateMessageHistory.has(sessionId)) ctx.privateMessageHistory.set(sessionId, []);
    const history = ctx.privateMessageHistory.get(sessionId);
    history.push(message);
    if (history.length > ctx.MAX_HISTORY_MESSAGES) history.shift();

    const targetWs = ctx.getClientById(targetUser.id);
    if (targetWs && targetWs.readyState === 1) {
        targetWs.send(JSON.stringify({ type: 'private_message', data: message }));
    }

    sendJSON(res, 200, { success: true, message: message });
}

//  论坛 API

// GET /api/client/forum?page=1&pageSize=20
function handleGetForumData(req, res, url) {
    const page = Math.max(1, parseInt(url.searchParams.get('page'), 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(url.searchParams.get('pageSize'), 10) || 20));

    const boardStats = ctx.forumBoards.map(board => {
        const boardThreads = ctx.forumThreads.filter(t => t.boardId === board.id);
        const totalPosts = boardThreads.reduce((sum, t) => sum + (t.posts ? t.posts.length : 0), 0);
        const lastThread = boardThreads.slice().sort((a, b) => {
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        })[0];
        return {
            id: board.id, name: board.name, description: board.description,
            sortOrder: board.sortOrder,
            threadCount: boardThreads.length,
            postCount: totalPosts,
            lastThread: lastThread ? ctx.summarizeThread(lastThread) : null
        };
    });

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const hot = ctx.forumThreads
        .filter(t => t.createdAt >= sevenDaysAgo)
        .map(t => ({ thread: ctx.summarizeThread(t), score: (t.posts ? t.posts.length * 2 : 0) + (t.views || 0) + (t.essence ? 50 : 0) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map(item => item.thread);

    const sortedRecent = ctx.forumThreads.slice()
        .sort((a, b) => {
            const aTime = (a.posts && a.posts.length > 0) ? a.posts[a.posts.length - 1].createdAt : a.createdAt;
            const bTime = (b.posts && b.posts.length > 0) ? b.posts[b.posts.length - 1].createdAt : b.createdAt;
            return bTime - aTime;
        });
    const recentTotal = sortedRecent.length;
    const recent = sortedRecent
        .slice((page - 1) * pageSize, page * pageSize)
        .map(t => ctx.summarizeThread(t));

    const pinned = ctx.forumThreads.filter(t => t.pinned).map(t => ctx.summarizeThread(t));

    sendJSON(res, 200, {
        success: true,
        boards: boardStats,
        hotThreads: hot,
        recentThreads: recent,
        page: page,
        pageSize: pageSize,
        recentTotal: recentTotal,
        pinnedThreads: pinned,
        totalThreads: ctx.forumThreads.length
    });
}

// GET /api/client/forum/boards/:boardId?page=1&pageSize=20
function handleGetBoardThreads(req, res, boardId, url) {
    const board = ctx.forumBoards.find(b => b.id === boardId);
    if (!board) {
        return sendJSON(res, 404, { success: false, error: '板块不存在' });
    }
    const page = Math.max(1, parseIntParam(url, 'page', 1));
    const pageSize = Math.min(50, Math.max(1, parseIntParam(url, 'pageSize', 20)));

    const lastActive = (t) => (t.posts && t.posts.length > 0) ? t.posts[t.posts.length - 1].createdAt : t.createdAt;
    const pinned = ctx.forumThreads.filter(t => t.boardId === boardId && t.pinned).sort((a, b) => lastActive(b) - lastActive(a));
    const rest = ctx.forumThreads.filter(t => t.boardId === boardId && !t.pinned).sort((a, b) => lastActive(b) - lastActive(a));

    const total = pinned.length + rest.length;
    const firstPageRestCount = Math.max(0, pageSize - pinned.length);
    const start = page === 1 ? 0 : firstPageRestCount + (page - 2) * pageSize;
    const ordered = page === 1
        ? pinned.concat(rest.slice(0, firstPageRestCount))
        : rest.slice(start, start + pageSize);
    const list = ordered.map(t => ctx.summarizeThread(t));

    sendJSON(res, 200, {
        success: true,
        boardId: boardId,
        board: board,
        page: page,
        pageSize: pageSize,
        total: total,
        threads: list
    });
}

// GET /api/client/forum/threads/:threadId?page=1&pageSize=30
function handleGetThread(req, res, threadId, url) {
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在或已被删除' });
    }
    const page = Math.max(1, parseIntParam(url, 'page', 1));
    const pageSize = Math.min(100, Math.max(1, parseIntParam(url, 'pageSize', 30)));
    const board = ctx.forumBoards.find(b => b.id === thread.boardId);

    const auth = authenticate(req);
    const currentUserId = auth ? auth.clientData.id : null;
    const likedByMe = currentUserId && thread.likedBy ? thread.likedBy.has(currentUserId) : false;

    const mapPost = (p) => ({
        id: p.id,
        content: p.content,
        contentType: p.contentType || 'text',
        author: p.author,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt || null,
        floor: p.floor || 1,
        parentId: p.parentId || 0,
        likeCount: (p.likedBy ? p.likedBy.size : 0),
        likedByMe: currentUserId && p.likedBy ? p.likedBy.has(currentUserId) : false
    });
    const allPosts = (thread.posts || []).filter(p => !p.parentId);
    const totalPosts = allPosts.length;
    const childMap = new Map();
    (thread.posts || []).forEach(p => {
        if (!p.parentId) return;
        const key = String(p.parentId);
        if (!childMap.has(key)) childMap.set(key, []);
        childMap.get(key).push(mapPost(p));
    });
    const start = (page - 1) * pageSize;
    const pagePosts = allPosts.slice(start, start + pageSize).map(p => ({
        ...mapPost(p),
        children: childMap.get(String(p.id)) || []
    }));

    const threadSummary = ctx.serializeThread(thread, false);
    threadSummary.likedByMe = likedByMe;
    threadSummary.board = board || null;

    sendJSON(res, 200, {
        success: true,
        thread: threadSummary,
        posts: pagePosts,
        page: page,
        pageSize: pageSize,
        totalPosts: totalPosts
    });
}

// POST /api/client/forum/threads  { boardId, title, content, contentType, tags }
async function handleCreateThread(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { boardId, title, content, contentType = 'text', tags = [] } = body;

    if (!boardId || !ctx.forumBoards.find(b => b.id === boardId)) {
        return sendJSON(res, 400, { success: false, error: '板块不存在' });
    }
    if (boardId === 'announce' && !auth.clientData.isAdmin) {
        return sendJSON(res, 403, { success: false, error: '无权限：仅管理员可在公告板块发帖' });
    }
    if (!title || typeof title !== 'string' || title.trim().length === 0 || title.length > 256) {
        return sendJSON(res, 400, { success: false, error: '标题长度需在 1-256 字符之间' });
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
        return sendJSON(res, 400, { success: false, error: '内容长度需在 1-100000 字符之间' });
    }

    const sanitizedTitle = ctx.sanitizeInput(title.trim());
    const sanitizedContent = ctx.truncateInput(ctx.sanitizeInput(content), 100000);

    // 超过上限时淘汰最旧的普通主题
    if (ctx.forumThreads.length >= ctx.FORUM_MAX_THREADS) {
        const idx = ctx.forumThreads.findIndex(t => !t.pinned && !t.essence);
        if (idx >= 0) ctx.forumThreads.splice(idx, 1);
    }

    const threadId = ctx.nextThreadId();
    const now = Date.now();
    const thread = {
        id: threadId,
        boardId: boardId,
        title: sanitizedTitle,
        content: sanitizedContent,
        contentType: contentType,
        author: {
            id: auth.clientData.id,
            username: auth.clientData.username,
            nickname: auth.clientData.nickname,
            avatar: auth.clientData.avatar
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

    ctx.forumThreads.push(thread);
    ctx.saveForumData();
    ctx.recordActivity(auth.clientData.id, 'post', threadId);

    ctx.broadcastToRoom('forum', {
        type: 'forum_thread_created',
        data: { success: true, thread: ctx.summarizeThread(thread), timestamp: now }
    }, null);

    sendJSON(res, 201, { success: true, thread: ctx.serializeThread(thread, true) });
}

// POST /api/client/forum/threads/:threadId/posts  { content, contentType }
async function handleCreatePost(req, res, threadId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { content, contentType = 'text', parentId = 0 } = body;
    const replyToId = Number(parentId) || 0;

    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在或已被删除' });
    }
    if (thread.locked) {
        return sendJSON(res, 400, { success: false, error: '该帖子已被锁定，无法回复' });
    }
    if (replyToId) {
        const parentPost = (thread.posts || []).find(p => String(p.id) === String(replyToId));
        if (!parentPost || parentPost.parentId) {
            return sendJSON(res, 400, { success: false, error: '要回复的评论不存在或不支持多级回复' });
        }
    }
    if (!content || typeof content !== 'string' || content.trim().length === 0 || content.length > 100000) {
        return sendJSON(res, 400, { success: false, error: '回复内容长度需在 1-100000 字符之间' });
    }
    if (thread.posts.length >= ctx.FORUM_MAX_POSTS_PER_THREAD) {
        return sendJSON(res, 400, { success: false, error: '该帖子回复数已达上限' });
    }

    const sanitizedContent = ctx.truncateInput(ctx.sanitizeInput(content), 100000);
    const postId = ctx.nextPostId();
    const now = Date.now();
    const post = {
        id: postId,
        content: sanitizedContent,
        contentType: contentType,
        author: {
            id: auth.clientData.id,
            username: auth.clientData.username,
            nickname: auth.clientData.nickname,
            avatar: auth.clientData.avatar
        },
        createdAt: now,
        updatedAt: null,
        likedBy: new Set(),
        floor: thread.posts.length + 1,
        parentId: replyToId
    };

    thread.posts.push(post);
    thread.updatedAt = now;
    ctx.saveForumData();
    ctx.recordActivity(auth.clientData.id, 'reply', thread.id);

    ctx.broadcastToRoom('forum', {
        type: 'forum_post_created',
        data: {
            success: true,
            threadId: thread.id,
            post: {
                id: post.id, content: post.content, contentType: post.contentType,
                author: post.author, createdAt: post.createdAt, updatedAt: null,
                floor: post.floor, parentId: post.parentId, likeCount: 0
            },
            timestamp: now
        }
    }, null);

    sendJSON(res, 201, {
        success: true,
        threadId: thread.id,
        post: {
            id: post.id, content: post.content, contentType: post.contentType,
            author: post.author, createdAt: post.createdAt, updatedAt: null,
            floor: post.floor, parentId: post.parentId, likeCount: 0, likedByMe: false
        }
    });
}

// POST /api/client/forum/threads/:threadId/like
function handleLikeThread(req, res, threadId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    if (!thread.likedBy) thread.likedBy = new Set();
    const userId = auth.clientData.id;
    let liked;
    if (thread.likedBy.has(userId)) {
        thread.likedBy.delete(userId);
        liked = false;
    } else {
        thread.likedBy.add(userId);
        liked = true;
    }
    ctx.saveForumData();
    sendJSON(res, 200, {
        success: true,
        threadId: thread.id,
        liked: liked,
        likeCount: thread.likedBy.size
    });
}

// POST /api/client/forum/threads/:threadId/posts/:postId/like
function handleLikePost(req, res, threadId, postId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    const post = (thread.posts || []).find(p => String(p.id) === String(postId));
    if (!post) {
        return sendJSON(res, 404, { success: false, error: '回复不存在' });
    }
    if (!post.likedBy) post.likedBy = new Set();
    const userId = auth.clientData.id;
    let liked;
    if (post.likedBy.has(userId)) {
        post.likedBy.delete(userId);
        liked = false;
    } else {
        post.likedBy.add(userId);
        liked = true;
    }
    ctx.saveForumData();
    sendJSON(res, 200, {
        success: true,
        threadId: thread.id,
        postId: post.id,
        liked: liked,
        likeCount: post.likedBy.size
    });
}

// POST /api/client/forum/threads/:threadId/react  { emoji, reacted }
async function handleReactThread(req, res, threadId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    const emoji = body.emoji || '👍';
    if (!thread.reactions) thread.reactions = {};
    if (!thread.reactions[emoji]) thread.reactions[emoji] = 0;
    if (body.reacted === false) {
        thread.reactions[emoji] = Math.max(0, thread.reactions[emoji] - 1);
        if (thread.reactions[emoji] === 0) delete thread.reactions[emoji];
    } else {
        thread.reactions[emoji] = (thread.reactions[emoji] || 0) + 1;
    }
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, reactions: thread.reactions });
}

// POST /api/client/forum/threads/:threadId/posts/:postId/react  { emoji, reacted }
async function handleReactPost(req, res, threadId, postId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    const post = (thread.posts || []).find(p => String(p.id) === String(postId));
    if (!post) {
        return sendJSON(res, 404, { success: false, error: '回复不存在' });
    }
    const emoji = body.emoji || '👍';
    if (!post.reactions) post.reactions = {};
    if (!post.reactions[emoji]) post.reactions[emoji] = 0;
    if (body.reacted === false) {
        post.reactions[emoji] = Math.max(0, post.reactions[emoji] - 1);
        if (post.reactions[emoji] === 0) delete post.reactions[emoji];
    } else {
        post.reactions[emoji] = (post.reactions[emoji] || 0) + 1;
    }
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, postId: post.id, reactions: post.reactions });
}

// POST /api/client/forum/threads/:threadId/views
function handleIncThreadViews(req, res, threadId) {
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    thread.views = (thread.views || 0) + 1;
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, views: thread.views });
}

// GET /api/client/forum/search?keyword=&boardId=&page=1&pageSize=20&listAll=
function handleSearchForum(req, res, url) {
    const keyword = (getQueryParam(url, 'keyword', '') || '').trim().toLowerCase();
    const boardId = getQueryParam(url, 'boardId', null);
    const page = Math.max(1, parseIntParam(url, 'page', 1));
    const pageSize = Math.min(50, Math.max(1, parseIntParam(url, 'pageSize', 20)));
    const listAll = getQueryParam(url, 'listAll', '') === '1' || getQueryParam(url, 'listAll', '') === 'true';

    if (!keyword && !boardId && !listAll) {
        return sendJSON(res, 200, { success: true, keyword: keyword, results: [], page: page, pageSize: pageSize, total: 0 });
    }

    const matched = ctx.forumThreads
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
        const s = ctx.summarizeThread(t);
        const plainContent = (t.content || '').replace(/<[^>]+>/g, '').substring(0, 120);
        s.excerpt = plainContent + ((t.content || '').length > 120 ? '...' : '');
        return s;
    });

    sendJSON(res, 200, {
        success: true,
        keyword: keyword,
        results: results,
        page: page,
        pageSize: pageSize,
        total: total
    });
}

// GET /api/client/forum/user/:userId/threads
function handleGetUserThreads(req, res, userId) {
    const targetUser = ctx.findUserByIdentifier(userId);
    if (!targetUser) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    const threads = ctx.forumThreads
        .filter(t => t.author && t.author.id === targetUser.id)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(t => ctx.summarizeThread(t));
    sendJSON(res, 200, { success: true, userId: targetUser.id, threads: threads, total: threads.length });
}

// DELETE /api/client/forum/threads/:threadId
function handleDeleteThread(req, res, threadId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const idx = ctx.forumThreads.findIndex(t => String(t.id) === String(threadId));
    if (idx === -1) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    const thread = ctx.forumThreads[idx];
    const isOwner = thread.author && thread.author.id === auth.clientData.id;
    if (!isOwner && !auth.clientData.isAdmin) {
        return sendJSON(res, 403, { success: false, error: '无权限删除该帖子' });
    }
    if (ctx.deleteLinkedFanWork) ctx.deleteLinkedFanWork(thread);
    ctx.forumThreads.splice(idx, 1);
    ctx.saveForumData();

    ctx.broadcastToRoom('forum', {
        type: 'forum_thread_deleted',
        data: { success: true, threadId: threadId, timestamp: Date.now() }
    }, null);

    sendJSON(res, 200, { success: true, threadId: threadId, message: '帖子已删除' });
}

// DELETE /api/client/forum/threads/:threadId/posts/:postId
function handleDeletePost(req, res, threadId, postId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    const idx = (thread.posts || []).findIndex(p => String(p.id) === String(postId));
    if (idx === -1) {
        return sendJSON(res, 404, { success: false, error: '回复不存在' });
    }
    const post = thread.posts[idx];
    const isOwner = post.author && String(post.author.id) === String(auth.clientData.id);
    const isThreadOwner = thread.author && String(thread.author.id) === String(auth.clientData.id);
    if (!isOwner && !isThreadOwner && !auth.clientData.isAdmin) {
        return sendJSON(res, 403, { success: false, error: '无权限删除该回复' });
    }
    const removedIds = new Set([post.id]);
    if (!post.parentId) {
        (thread.posts || []).forEach(p => {
            if (p && p.parentId && String(p.parentId) === String(post.id)) removedIds.add(p.id);
        });
    }
    thread.posts = thread.posts.filter(p => !removedIds.has(p.id));
    thread.posts.forEach((p, i) => { p.floor = i + 1; });
    ctx.saveForumData();

    ctx.broadcastToRoom('forum', {
        type: 'forum_post_deleted',
        data: { success: true, threadId: threadId, postId: postId, timestamp: Date.now() }
    }, null);

    sendJSON(res, 200, { success: true, threadId: threadId, postId: postId, message: '回复已删除' });
}

// PUT /api/client/forum/threads/:threadId/pin  { pinned }
async function handlePinThread(req, res, threadId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    thread.pinned = !!body.pinned;
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, pinned: thread.pinned });
}

// PUT /api/client/forum/threads/:threadId/essence  { essence }
async function handleEssenceThread(req, res, threadId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    thread.essence = !!body.essence;
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, essence: thread.essence });
}

// PUT /api/client/forum/threads/:threadId/lock  { locked }
async function handleLockThread(req, res, threadId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const thread = ctx.forumThreads.find(t => String(t.id) === String(threadId));
    if (!thread) {
        return sendJSON(res, 404, { success: false, error: '帖子不存在' });
    }
    thread.locked = !!body.locked;
    ctx.saveForumData();
    sendJSON(res, 200, { success: true, threadId: thread.id, locked: thread.locked });
}

//  笔记 / Timeline API

// GET /api/client/notes/timeline?page=1&userId=&timeline=all|following
function handleGetTimeline(req, res, url) {
    const page = Math.max(1, parseIntParam(url, 'page', 1));
    const limit = 20;
    const offset = (page - 1) * limit;

    const auth = authenticate(req);
    const userId = auth ? auth.clientData.id : null;
    const filterUserId = getQueryParam(url, 'userId', null);
    const timelineType = getQueryParam(url, 'timeline', 'all');

    let notes = ctx.forumNotes;
    if (filterUserId) {
        notes = notes.filter(n => n.authorId === filterUserId);
    } else if (timelineType === 'following' && userId) {
        const followingSet = ctx.followings.get(userId) || new Set();
        notes = notes.filter(n => followingSet.has(n.authorId) || n.authorId === userId);
    }

    const total = notes.length;
    const pageNotes = notes.slice(offset, offset + limit).map(serializeNote);

    sendJSON(res, 200, {
        success: true,
        notes: pageNotes,
        page: page,
        totalPages: Math.ceil(total / limit) || 1,
        total: total,
        hasMore: offset + limit < total
    });
}

// POST /api/client/notes  { content, renoteId, quoteId, replyId }
async function handleCreateNote(req, res) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const content = (body.content || '').trim();
    if (!content && !body.renoteId && !body.quoteId) {
        return sendJSON(res, 400, { success: false, error: '内容不能为空' });
    }
    if (content.length > 10000) {
        return sendJSON(res, 400, { success: false, error: '内容过长（最多10000字符）' });
    }

    const note = {
        id: ctx.nextNoteId(),
        authorId: auth.clientData.id,
        author: { id: auth.clientData.id, username: auth.clientData.username, nickname: auth.clientData.nickname, avatar: auth.clientData.avatar },
        content: ctx.sanitizeInput(content),
        createdAt: Date.now(),
        renoteId: body.renoteId || null,
        quoteId: body.quoteId || null,
        replyId: body.replyId || null,
        reactions: {},
        tags: ctx.extractHashtags(content),
        visibility: 'public'
    };
    ctx.forumNotes.unshift(note);
    if (ctx.forumNotes.length > 2000) ctx.forumNotes.splice(2000);
    ctx.saveForumData();

    ctx.broadcastToForumRoom({ type: 'new_note', data: { note } }, null);

    sendJSON(res, 201, { success: true, note: serializeNote(note), message: '发布成功' });
}

// GET /api/client/notes/:noteId
function handleGetNote(req, res, noteId) {
    const note = ctx.forumNotes.find(n => String(n.id) === String(noteId));
    if (!note) {
        return sendJSON(res, 404, { success: false, error: '动态不存在' });
    }
    let renoteNote = null;
    if (note.renoteId) renoteNote = ctx.forumNotes.find(n => n.id === note.renoteId);
    if (note.quoteId) renoteNote = ctx.forumNotes.find(n => n.id === note.quoteId);
    const replies = ctx.forumNotes.filter(n => n.replyId === note.id);
    sendJSON(res, 200, { success: true, note: serializeNote(note), renoteNote: serializeNote(renoteNote), replies: replies.map(serializeNote) });
}

// POST /api/client/notes/:noteId/react  { emoji, reacted }
async function handleReactNote(req, res, noteId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const note = ctx.forumNotes.find(n => String(n.id) === String(noteId));
    if (!note) {
        return sendJSON(res, 404, { success: false, error: '动态不存在' });
    }
    const emoji = body.emoji || '👍';
    if (!note.reactions) note.reactions = {};
    if (!note.reactions[emoji]) note.reactions[emoji] = 0;
    if (note.reactions[emoji] > 0 && body.reacted === false) {
        note.reactions[emoji] = Math.max(0, note.reactions[emoji] - 1);
        if (note.reactions[emoji] === 0) delete note.reactions[emoji];
    } else if (body.reacted === true || body.reacted === undefined) {
        note.reactions[emoji] = (note.reactions[emoji] || 0) + 1;
    }
    ctx.saveForumData();

    ctx.broadcastToForumRoom({ type: 'note_reaction_update', data: { noteId: note.id, reactions: note.reactions } }, null);

    sendJSON(res, 200, { success: true, noteId: note.id, reactions: note.reactions });
}

// POST /api/client/notes/:noteId/renote  { content }
async function handleRenote(req, res, noteId) {
    const auth = requireAuth(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const originalNote = ctx.forumNotes.find(n => String(n.id) === String(noteId));
    if (!originalNote) {
        return sendJSON(res, 404, { success: false, error: '原动态不存在' });
    }

    const content = (body.content || '').trim();
    const note = {
        id: ctx.nextNoteId(),
        authorId: auth.clientData.id,
        author: { id: auth.clientData.id, username: auth.clientData.username, nickname: auth.clientData.nickname, avatar: auth.clientData.avatar },
        content: ctx.sanitizeInput(content),
        createdAt: Date.now(),
        renoteId: content ? null : originalNote.id,
        quoteId: content ? originalNote.id : null,
        replyId: null,
        reactions: {},
        tags: [],
        visibility: 'public'
    };
    ctx.forumNotes.unshift(note);
    if (ctx.forumNotes.length > 2000) ctx.forumNotes.splice(2000);
    ctx.saveForumData();

    ctx.broadcastToForumRoom({ type: 'new_note', data: { note } }, null);

    sendJSON(res, 201, { success: true, note: serializeNote(note), message: content ? '引用成功' : '转帖成功' });
}

//  管理后台 API

// GET /api/client/admin/stats
function handleAdminStats(req, res) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    sendJSON(res, 200, {
        success: true,
        registeredUsers: ctx.users.size,
        onlineUsers: ctx.onlineUsers.size,
        roomCount: ctx.rooms.size,
        totalMessages: ctx.getMessageCount(),
        bannedUsers: ctx.bannedUsers.size,
        announcements: ctx.announcements.length,
        forumThreads: ctx.forumThreads.length,
        forumNotes: ctx.forumNotes.length
    });
}

// GET /api/client/admin/users
function handleAdminGetUsers(req, res) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const userList = [];
    for (const [username, userInfo] of ctx.users) {
        userList.push({
            id: userInfo.id,
            username: userInfo.username,
            nickname: userInfo.nickname,
            avatar: userInfo.avatar,
            signature: userInfo.signature || '',
            status: ctx.onlineUsers.has(userInfo.id) ? 'online' : 'offline',
            joinedAt: userInfo.joinedAt,
            isAdmin: userInfo.isAdmin || false,
            isSuperAdmin: userInfo.isSuperAdmin || false,
            isBanned: ctx.bannedUsers.has(userInfo.id),
            banInfo: ctx.bannedUsers.get(userInfo.id) || null,
            isRegistered: true
        });
    }
    sendJSON(res, 200, { success: true, users: userList, total: userList.length });
}

// POST /api/client/admin/users/:userId/ban  { reason }
async function handleAdminBanUser(req, res, userId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const reason = (body.reason || '违规操作').trim();

    const found = ctx.findUserById(userId);
    if (!found) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    if (found.userInfo.isSuperAdmin) {
        return sendJSON(res, 400, { success: false, error: '不能封禁超级管理员账号' });
    }
    if (found.userInfo.isAdmin) {
        return sendJSON(res, 400, { success: false, error: '不能封禁管理员账号' });
    }

    ctx.bannedUsers.set(userId, {
        reason: reason,
        bannedAt: Date.now(),
        bannedBy: auth.clientData.username
    });

    // 用户WebSocket
    const targetWs = ctx.getClientById(userId);
    if (targetWs && targetWs.readyState === 1) {
        targetWs.send(JSON.stringify({ type: 'system', data: { content: '您的账号已被封禁，原因：' + reason, timestamp: Date.now() } }));
        setTimeout(() => { try { targetWs.close(); } catch (e) {} }, 1000);
    }

    // 注销用户会话
    for (const [token, session] of clientSessions) {
        if (session.userId === userId) clientSessions.delete(token);
    }

    sendJSON(res, 200, { success: true, userId: userId, message: '已封禁用户 ' + found.userInfo.nickname });
}

// POST /api/client/admin/users/:userId/unban
function handleAdminUnbanUser(req, res, userId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    if (!ctx.bannedUsers.has(userId)) {
        return sendJSON(res, 400, { success: false, error: '该用户未被封禁' });
    }
    ctx.bannedUsers.delete(userId);
    const found = ctx.findUserById(userId);
    const nickname = found ? found.userInfo.nickname : userId;
    sendJSON(res, 200, { success: true, userId: userId, message: '已解封用户 ' + nickname });
}

// DELETE /api/client/admin/users/:userId
function handleAdminDeleteUser(req, res, userId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const found = ctx.findUserById(userId);
    if (!found) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    if (found.userInfo.isSuperAdmin) {
        return sendJSON(res, 400, { success: false, error: '不能删除超级管理员账号' });
    }
    if (found.userInfo.isAdmin && !auth.clientData.isSuperAdmin) {
        return sendJSON(res, 400, { success: false, error: '不能删除管理员账号' });
    }

    ctx.users.delete(found.username);
    ctx.friendships.delete(userId);
    ctx.followings.delete(userId);
    ctx.userActivities.delete(userId);
    ctx.bannedUsers.delete(userId);
    ctx.saveUsersData();

    // 注销会话
    for (const [token, session] of clientSessions) {
        if (session.userId === userId) clientSessions.delete(token);
    }

    // 断开 WebSocket
    const targetWs = ctx.getClientById(userId);
    if (targetWs && targetWs.readyState === 1) {
        try { targetWs.close(); } catch (e) {}
    }

    sendJSON(res, 200, { success: true, userId: userId, message: '已删除用户 ' + found.userInfo.nickname });
}

// POST /api/client/admin/users/:userId/set-admin  { isAdmin }
async function handleAdminSetAdmin(req, res, userId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const newIsAdmin = !!body.isAdmin;

    const found = ctx.findUserById(userId);
    if (!found) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    if (!newIsAdmin && found.userInfo.isSuperAdmin) {
        return sendJSON(res, 400, { success: false, error: '不能取消超级管理员的权限' });
    }
    found.userInfo.isAdmin = newIsAdmin;
    ctx.saveUsersData();

    // 同步 WebSocket 连接
    const targetWs = ctx.getClientById(userId);
    if (targetWs) {
        targetWs.clientData.isAdmin = newIsAdmin;
        targetWs.send(JSON.stringify({ type: 'profile_updated', data: { userId, isAdmin: newIsAdmin } }));
    }

    sendJSON(res, 200, {
        success: true,
        userId: userId,
        isAdmin: newIsAdmin,
        message: newIsAdmin ? '已设为管理员' : '已取消管理员权限'
    });
}

// POST /api/client/admin/users/:userId/set-super-admin  { isSuperAdmin }
async function handleAdminSetSuperAdmin(req, res, userId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const newIsSuperAdmin = !!body.isSuperAdmin;

    const found = ctx.findUserById(userId);
    if (!found) {
        return sendJSON(res, 404, { success: false, error: '用户不存在' });
    }
    found.userInfo.isSuperAdmin = newIsSuperAdmin;
    if (newIsSuperAdmin) found.userInfo.isAdmin = true;
    ctx.saveUsersData();

    const targetWs = ctx.getClientById(userId);
    if (targetWs) {
        targetWs.clientData.isSuperAdmin = newIsSuperAdmin;
        if (newIsSuperAdmin) targetWs.clientData.isAdmin = true;
        targetWs.send(JSON.stringify({ type: 'profile_updated', data: { userId, isSuperAdmin: newIsSuperAdmin, isAdmin: newIsSuperAdmin ? true : targetWs.clientData.isAdmin } }));
    }

    sendJSON(res, 200, {
        success: true,
        userId: userId,
        isSuperAdmin: newIsSuperAdmin,
        message: newIsSuperAdmin ? '已设为超级管理员' : '已取消超级管理员权限'
    });
}

// GET /api/client/admin/rooms
function handleAdminGetRooms(req, res) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const roomList = [];
    for (const [id, room] of ctx.rooms) {
        roomList.push(serializeRoom(room));
    }
    sendJSON(res, 200, { success: true, rooms: roomList, total: roomList.length });
}

// POST /api/client/admin/rooms  { name, description, password }
async function handleAdminCreateRoom(req, res) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { name, description = '', password = null } = body;
    if (!name) {
        return sendJSON(res, 400, { success: false, error: '请提供房间名称' });
    }

    const roomId = 'room_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    const newRoom = {
        id: roomId,
        name: name,
        description: description,
        password: password,
        createdBy: 'admin',
        createdAt: Date.now(),
        users: new Set(),
        defaultPlugins: [],
        type: 'chat'
    };
    ctx.rooms.set(roomId, newRoom);
    ctx.saveRoomHistory(roomId, []);
    ctx.saveRoomsData();

    sendJSON(res, 201, { success: true, roomId: roomId, room: serializeRoom(newRoom), message: '已创建房间 ' + name });
}

// DELETE /api/client/admin/rooms/:roomId
function handleAdminDeleteRoom(req, res, roomId) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    if (roomId === 'general' || roomId === 'forum') {
        return sendJSON(res, 400, { success: false, error: '不能删除默认房间' });
    }
    if (!ctx.rooms.has(roomId)) {
        return sendJSON(res, 404, { success: false, error: '房间不存在' });
    }

    // 踢出房间用户
    const room = ctx.rooms.get(roomId);
    if (room.users) {
        room.users.forEach(clientId => {
            const ws = ctx.getClientById(clientId);
            if (ws && ws.readyState === 1) {
                ws.send(JSON.stringify({ type: 'system', data: { content: '房间已被删除', timestamp: Date.now() } }));
            }
        });
    }

    ctx.rooms.delete(roomId);
    ctx.deleteRoomHistory(roomId);
    ctx.saveRoomsData();

    sendJSON(res, 200, { success: true, roomId: roomId, message: '已删除房间' });
}

// POST /api/client/admin/announcement  { content, target, roomId }
async function handleAdminAnnouncement(req, res) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const body = await readBody(req);
    const { content, target = 'all', roomId = null } = body;
    if (!content || !String(content).trim()) {
        return sendJSON(res, 400, { success: false, error: '公告内容不能为空' });
    }

    const announcement = {
        id: 'ann_' + Date.now(),
        content: ctx.sanitizeInput(String(content)),
        sender: auth.clientData.nickname,
        senderId: auth.clientData.id,
        target: target,
        roomId: roomId,
        timestamp: Date.now()
    };
    ctx.announcements.push(announcement);

    const message = { type: 'announcement', data: announcement };
    if (target === 'all') {
        ctx.broadcast(message);
    } else if (target === 'room' && roomId) {
        ctx.broadcastToRoom(roomId, message, null);
    }

    sendJSON(res, 200, { success: true, message: '公告已发送', announcement: announcement });
}

// GET /api/client/admin/messages?roomId=general&limit=100
function handleAdminGetMessages(req, res, url) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const roomId = getQueryParam(url, 'roomId', 'general');
    const limit = Math.min(500, Math.max(1, parseIntParam(url, 'limit', 100)));
    const history = ctx.getRoomHistory(roomId);
    const messages = history.slice(-limit).map(serializeMessage);
    sendJSON(res, 200, {
        success: true,
        roomId: roomId,
        messages: messages,
        total: history.length
    });
}

// DELETE /api/client/admin/messages/:messageId?roomId=xxx
function handleAdminDeleteMessage(req, res, messageId, url) {
    const auth = requireAdmin(req, res);
    if (!auth) return;

    const roomId = getQueryParam(url, 'roomId', 'general');
    if (!ctx.removeRoomHistoryMessage(roomId, messageId)) {
        return sendJSON(res, 404, { success: false, error: '消息不存在' });
    }

    ctx.broadcastToRoom(roomId, {
        type: 'message_deleted',
        data: { roomId: roomId, messageId: messageId }
    }, null);

    sendJSON(res, 200, { success: true, message: '消息已删除', messageId: messageId });
}

//  嵌入配置（公开只读，无敏感信息）
//  插件站点内嵌聊天室时使用专用入口 /xiaoheiwo/chat/embed/，
//  仅该路径解除 X-Frame-Options 并声明 frame-ancestors *。

function handleEmbedConfig(req, res) {
    sendJSON(res, 200, {
        success: true,
        embedUrl: '/xiaoheiwo/chat/embed/',
        frameAncestors: '*',
        usage: '在插件页面用 <iframe src="https://<host>/xiaoheiwo/chat/embed/" allow="clipboard-write"> 内嵌；仅 /embed/ 路径允许被嵌入。',
        notes: [
            '主站其他路径仍受 X-Frame-Options SAMEORIGIN 保护，请勿直接内嵌。',
            '登录态依赖浏览器 Cookie；第三方 Cookie 被禁用时用户需在内嵌页内重新登录。',
            '该接口为公开只读配置，不返回任何用户数据或令牌。'
        ]
    });
}

//  API 文档

function handleDocs(req, res) {
    sendJSON(res, 200, {
        success: true,
        docs: {
            title: '妖灵社区 · 客户端 SDK HTTP API 文档',
            version: '1.0',
            baseUrl: 'https://<host>/api/client',
            websocketUrl: 'wss://<host>/xiaoheiwo/chat/ws',
            auth: {
                description: '客户端先用通行证账号密码调用通行证服务的 /api/yaoLing/login 获取 passToken，再调用 /api/client/auth/sso-login 换取 sessionToken。后续所有需认证的请求在 Header 中携带 X-Session-Token 或 Authorization: Bearer <sessionToken>。',
                login: 'POST https://<host>/api/yaoLing/login  { username, password } → { token }',
                ssoLogin: 'POST /api/client/auth/sso-login  { passToken } → { sessionToken, user }'
            },
            apis: {
                '认证': {
                    'POST /auth/sso-login': '通行证Token换sessionToken',
                    'POST /auth/logout': '退出登录',
                    'GET  /auth/me': '获取当前会话用户'
                },
                '嵌入': {
                    'GET  /embed/config': '查询专用嵌入入口配置（公开只读）'
                },
                '用户': {
                    'GET  /user/me': '获取我的详细信息',
                    'GET  /user/:identifier': '获取指定用户（用户名或ID）',
                    'PUT  /user/profile': '更新资料（nickname, avatar, signature）',
                    'PUT  /user/username': '修改用户名'
                },
                '好友': {
                    'GET    /friends': '好友列表',
                    'POST   /friends': '添加好友 { identifier }',
                    'DELETE /friends/:userId': '删除好友'
                },
                '关注': {
                    'GET    /follow/stats/:userId': '关注统计',
                    'GET    /follow/check/:userId': '检查是否关注',
                    'GET    /follow/followings/:userId': '关注列表',
                    'GET    /follow/followers/:userId': '粉丝列表',
                    'GET    /follow/activity/:userId': '用户活动记录',
                    'POST   /follow/:userId': '关注用户',
                    'DELETE /follow/:userId': '取消关注'
                },
                '聊天室': {
                    'GET  /rooms': '房间列表',
                    'GET  /rooms/:roomId': '房间详情',
                    'GET  /rooms/:roomId/messages': '历史消息（?limit=50）',
                    'POST /rooms/:roomId/messages': '发送消息 { content, type }',
                    'GET  /rooms/:roomId/plugins': '房间插件',
                    'PUT  /rooms/:roomId/plugins': '设置插件 { plugins: [] }'
                },
                '私聊': {
                    'GET  /messages/sessions': '私信会话列表',
                    'GET  /messages/:userId': '私聊历史（?limit=50）',
                    'POST /messages/:userId': '发送私信 { content, type }'
                },
                '论坛': {
                    'GET    /forum': '论坛首页数据（板块/热门/最新/置顶）',
                    'GET    /forum/boards/:boardId': '板块主题列表（?page=1&pageSize=20）',
                    'GET    /forum/threads/:threadId': '主题详情（?page=1&pageSize=30）',
                    'POST   /forum/threads': '发主题 { boardId, title, content, contentType, tags }',
                    'POST   /forum/threads/:threadId/posts': '回复 { content, contentType }',
                    'POST   /forum/threads/:threadId/like': '点赞/取消',
                    'POST   /forum/threads/:threadId/posts/:postId/like': '点赞回复/取消',
                    'POST   /forum/threads/:threadId/react': '表情反应 { emoji, reacted }',
                    'POST   /forum/threads/:threadId/posts/:postId/react': '回复表情反应',
                    'POST   /forum/threads/:threadId/views': '增加浏览量',
                    'GET    /forum/search': '搜索（?keyword=&boardId=&page=1）',
                    'GET    /forum/user/:userId/threads': '用户主题列表',
                    'DELETE /forum/threads/:threadId': '删主题（作者或管理员）',
                    'DELETE /forum/threads/:threadId/posts/:postId': '删回复（作者或管理员）',
                    'PUT    /forum/threads/:threadId/pin': '置顶/取消 { pinned }（管理员）',
                    'PUT    /forum/threads/:threadId/essence': '加精/取消 { essence }（管理员）',
                    'PUT    /forum/threads/:threadId/lock': '锁定/解锁 { locked }（管理员）'
                },
                '笔记Timeline': {
                    'GET  /notes/timeline': 'Timeline（?page=1&userId=&timeline=all|following）',
                    'POST /notes': '发笔记 { content, renoteId, quoteId, replyId }',
                    'GET  /notes/:noteId': '笔记详情',
                    'POST /notes/:noteId/react': '笔记反应 { emoji, reacted }',
                    'POST /notes/:noteId/renote': '转帖/引用 { content }'
                },
                '管理后台': {
                    'GET    /admin/stats': '统计信息',
                    'GET    /admin/users': '用户列表',
                    'POST   /admin/users/:userId/ban': '封禁 { reason }',
                    'POST   /admin/users/:userId/unban': '解封',
                    'DELETE /admin/users/:userId': '删除用户',
                    'POST   /admin/users/:userId/set-admin': '设管理员 { isAdmin }',
                    'POST   /admin/users/:userId/set-super-admin': '设超管 { isSuperAdmin }',
                    'GET    /admin/rooms': '房间列表',
                    'POST   /admin/rooms': '创建房间 { name, description, password }',
                    'DELETE /admin/rooms/:roomId': '删除房间',
                    'POST   /admin/announcement': '发公告 { content, target, roomId }',
                    'GET    /admin/messages': '消息列表（?roomId=&limit=）',
                    'DELETE /admin/messages/:messageId': '删消息（?roomId=）'
                }
            },
            realtimeNote: '实时消息（新聊天消息、私聊、新帖、新笔记等推送）请通过 WebSocket 连接 wss://<host>/xiaoheiwo/chat/ws 接收。HTTP API 仅用于非实时操作和主动拉取数据。',
            sessionTTL: 'sessionToken 有效期 7 天，过期后需重新 sso-login。'
        }
    });
}

//  导出

module.exports = { init, handleRequest, authenticate };

