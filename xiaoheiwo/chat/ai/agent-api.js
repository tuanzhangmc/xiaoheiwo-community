/* agent-api */
'use strict';

const fs = require('fs');
const path = require('path');
const aiBot = require('./luoxiaohei');

const DATA_DIR = path.join(__dirname, '..', 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'ai-agent-config.json');
const STATE_FILE = path.join(DATA_DIR, 'ai-agent-state.json');

const DEFAULT_CONFIG = {
    enabled: true,                  // 插件 Agent 总开关
    allowUntrustedPlugins: true,    // 是否允许不在插件市场登记的本地插件调用
    defaultDailyQuota: 200,         // 每个插件每天可消耗的 AI 调用次数（chat/search）
    maxConcurrent: 2,               // 单插件并发上限
    maxMessages: 24,                // 单次请求最多携带的消息条数
    maxChars: 6000,                 // 单次请求中单条消息字符上限
    maxTokens: 900,                 // 单次生成 token 上限（防止插件拉爆预算）
    defaultActions: [
        'chat', 'search',
        'room.read', 'room.send',
        'forum.read', 'forum.write',
        'profile', 'memory', 'meta'
    ],
    plugins: {}                      // 插件级覆盖：{ [pluginId]: { enabled, actions, dailyQuota, model, systemPrompt } }
};

// action -> 能力组（用于权限判定）
const ACTION_CAPS = {
    'chat': 'chat',
    'chat.stream': 'chat',
    'image.understand': 'chat',
    'search': 'search',
    'room.list': 'room.read',
    'room.info': 'room.read',
    'room.history': 'room.read',
    'room.online': 'room.read',
    'room.send': 'room.send',
    'forum.boards': 'forum.read',
    'forum.threads': 'forum.read',
    'forum.thread': 'forum.read',
    'forum.search': 'forum.read',
    'forum.createThread': 'forum.write',
    'forum.createPost': 'forum.write',
    'user.me': 'profile',
    'memory.get': 'memory',
    'memory.set': 'memory',
    'memory.delete': 'memory',
    'memory.list': 'memory',
    'quota.get': 'meta',
    'capabilities': 'meta'
};

// 会消耗 API 额度的 action（计入每日配额）
const COSTLY = new Set(['chat', 'chat.stream', 'image.understand', 'search']);

let config = Object.assign({}, DEFAULT_CONFIG);
let hooks = {
    // 房间
    listRooms: () => [],
    getRoomInfo: () => null,
    getRoomHistory: () => [],
    getOnlineUsers: () => [],
    sendPluginMessage: () => ({ success: false, error: '未启用' }),
    // 论坛
    listBoards: () => [],
    listThreads: () => ({ threads: [], total: 0 }),
    getThread: () => null,
    searchForum: () => [],
    createThread: () => ({ success: false, error: '未启用' }),
    createPost: () => ({ success: false, error: '未启用' }),
    // 杂项
    isKnownPlugin: () => true,
    getUserBrief: (id) => ({ id })
};

// 运行期状态：配额与插件私有记忆
let state = { quota: {}, memory: {} };
const inflight = new Map();   // pluginId -> count

function ensureDataDir() {
    try { if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) {}
}

function loadAll() {
    ensureDataDir();
    try {
        if (fs.existsSync(CONFIG_FILE)) {
            config = Object.assign({}, DEFAULT_CONFIG, JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')));
        }
    } catch (e) {
        console.error('[AgentAPI] 读取配置失败，使用默认值:', e.message);
        config = Object.assign({}, DEFAULT_CONFIG);
    }
    try {
        if (fs.existsSync(STATE_FILE)) {
            const d = JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8'));
            if (d && typeof d === 'object') {
                state.quota = d.quota && typeof d.quota === 'object' ? d.quota : {};
                state.memory = d.memory && typeof d.memory === 'object' ? d.memory : {};
            }
        }
    } catch (e) {
        console.error('[AgentAPI] 读取状态失败:', e.message);
    }
}

let saveTimer = null;
function saveStateSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try { fs.writeFileSync(STATE_FILE, JSON.stringify(state)); } catch (e) {
            console.error('[AgentAPI] 保存状态失败:', e.message);
        }
    }, 400);
    if (saveTimer.unref) saveTimer.unref();
}

function saveConfig() {
    ensureDataDir();
    try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2)); } catch (e) {
        console.error('[AgentAPI] 保存配置失败:', e.message);
    }
}

function init(options = {}) {
    hooks = Object.assign(hooks, options);
    loadAll();
    console.log(`[AgentAPI] 插件 Agent 已初始化（${config.enabled ? '已启用' : '未启用'}，默认日配额 ${config.defaultDailyQuota}）`);
}


function pluginPolicy(pluginId) {
    const override = (config.plugins && config.plugins[pluginId]) || {};
    const actions = Array.isArray(override.actions) && override.actions.length
        ? override.actions
        : (Array.isArray(config.defaultActions) ? config.defaultActions : []);
    return {
        enabled: override.enabled !== false,
        registered: override.enabled === true ? true : null,
        actions,
        dailyQuota: Number.isFinite(override.dailyQuota) ? override.dailyQuota : config.defaultDailyQuota,
        model: typeof override.model === 'string' ? override.model : '',
        systemPrompt: typeof override.systemPrompt === 'string' ? override.systemPrompt : ''
    };
}

function todayKey() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function quotaOf(pluginId) {
    const day = todayKey();
    const q = state.quota[pluginId];
    if (!q || q.day !== day) return { day, used: 0 };
    return q;
}

function consumeQuota(pluginId, n = 1) {
    const q = quotaOf(pluginId);
    const next = { day: q.day, used: q.used + n };
    state.quota[pluginId] = next;
    saveStateSoon();
    return next.used;
}

function capOf(action) {
    return ACTION_CAPS[action] || '';
}

// 插件自带的模型配置：由插件在每次请求里传入（通常来自插件本地存储或伴侣服务）。
// 服务端只在本次请求中转发使用，不写盘、不记录、也不回传给插件。
function readProvider(payload) {
    const raw = payload && (payload.provider || payload.modelConfig || payload.llm);
    if (raw == null) return { provider: null };
    if (typeof raw !== 'object') return { error: 'provider 必须是对象' };
    const apiKey = String(raw.apiKey || '').trim();
    const baseUrl = String(raw.baseUrl || raw.baseURL || '').trim();
    if (!apiKey || !baseUrl) return { error: 'provider 需同时提供 apiKey 与 baseUrl' };
    if (!/^https?:\/\//i.test(baseUrl)) return { error: 'provider.baseUrl 必须是 http(s) 地址' };
    if (apiKey.length > 400 || baseUrl.length > 500) return { error: 'provider 配置过长' };
    return { provider: { apiKey, baseUrl, model: String(raw.model || '').trim().slice(0, 120) } };
}

function fail(code, error) {
    return { ok: false, code, error };
}


function normalizeMessages(payload, policy) {
    const maxMsgs = Math.min(config.maxMessages, 40);
    const maxChars = Math.min(config.maxChars, 20000);
    const out = [];
    const pushText = (role, text) => {
        const s = String(text == null ? '' : text);
        if (!s.trim()) return;
        out.push({ role, content: s.slice(0, maxChars) });
    };

    if (Array.isArray(payload.messages)) {
        payload.messages.slice(-maxMsgs).forEach((m) => {
            if (!m || typeof m !== 'object') return;
            const role = ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user';
            if (Array.isArray(m.content)) {
                // 兼容 OpenAI 多模态片段，但只接受文本与图片
                const parts = m.content
                    .filter((p) => p && (p.type === 'text' || p.type === 'image_url'))
                    .map((p) => p.type === 'text'
                        ? { type: 'text', text: String(p.text || '').slice(0, maxChars) }
                        : { type: 'image_url', image_url: { url: String(p.image_url && p.image_url.url || '') } });
                if (parts.length) out.push({ role, content: parts });
            } else {
                pushText(role, m.content);
            }
        });
    }
    if (payload.prompt != null) pushText('user', payload.prompt);

    // 图片：拼到最后一条 user 消息上，做成模型能看的多模态输入
    const images = (Array.isArray(payload.images) ? payload.images : [])
        .filter((u) => typeof u === 'string' && /^(https?:\/\/|data:image\/)/i.test(u))
        .slice(0, 4);
    if (images.length) {
        const idx = out.map((m) => m.role).lastIndexOf('user');
        const base = idx >= 0 ? out[idx] : { role: 'user', content: '' };
        const textPart = typeof base.content === 'string'
            ? (base.content ? [{ type: 'text', text: base.content }] : [])
            : base.content;
        const imgParts = images.map((url) => ({ type: 'image_url', image_url: { url } }));
        const merged = { role: 'user', content: textPart.concat(imgParts) };
        if (idx >= 0) out[idx] = merged; else out.push(merged);
    }

    const sys = [policy.systemPrompt, payload.system].filter((s) => s && String(s).trim()).join('\n\n');
    if (sys) out.unshift({ role: 'system', content: String(sys).slice(0, maxChars) });
    return out.slice(-(maxMsgs + 1));
}

function parseJsonSafe(text) {
    if (!text) return null;
    const raw = String(text).trim();
    try { return JSON.parse(raw); } catch (e) {}
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) { try { return JSON.parse(fenced[1].trim()); } catch (e) {} }
    const brace = raw.match(/[\{\[][\s\S]*[\}\]]/);
    if (brace) { try { return JSON.parse(brace[0]); } catch (e) {} }
    return null;
}


const ACTIONS = {
    capabilities(payload, policy) {
        const allowed = Object.keys(ACTION_CAPS).filter((a) => policy.actions.includes(capOf(a)));
        const q = quotaOf(payload.__pluginId);
        return {
            ok: true,
            data: {
                actions: allowed,
                quota: { day: q.day, used: q.used, limit: policy.dailyQuota },
                model: policy.model || '',
                // 模型调用需插件自带模型配置；联网搜索由服务端提供
                providerRequired: true,
                searchEnabled: aiBot.getConfig().searchProvider !== 'none'
            }
        };
    },

    async chat(payload, policy, ctx) {
        const prov = readProvider(payload);
        if (prov.error) return fail('bad_request', prov.error);
        const provider = prov.provider;
        if (!provider) {
            return fail('no_provider', '请先在插件里配置模型服务（provider.apiKey / provider.baseUrl / provider.model）');
        }
        const messages = normalizeMessages(payload, policy);
        if (!messages.some((m) => m.role === 'user')) return fail('bad_request', '缺少用户消息（prompt 或 messages）');
        if (payload.json) {
            messages.unshift({
                role: 'system',
                content: '只输出一个合法的 JSON，不要输出解释、Markdown 代码块以外的任何文字。'
            });
        }
        const opts = {
            temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.8,
            maxTokens: Math.max(64, Math.min(config.maxTokens, Number(payload.maxTokens) || config.maxTokens)),
            model: provider.model || policy.model || undefined,
            apiKey: provider.apiKey,
            baseUrl: provider.baseUrl
        };
        let text;
        try {
            text = await aiBot.callChat(messages, opts);
        } catch (e) {
            return fail('upstream', e.message || '模型请求失败');
        }
        if (!text) return fail('empty', '模型没有返回内容');
        const data = { text };
        if (payload.json) data.json = parseJsonSafe(text);
        return { ok: true, data };
    },

    async 'image.understand'(payload, policy, ctx) {
        return ACTIONS.chat(Object.assign({}, payload, { images: payload.images || (payload.url ? [payload.url] : []) }), policy, ctx);
    },

    async search(payload) {
        const q = String(payload.query || payload.prompt || '').trim();
        if (!q) return fail('bad_request', '缺少 query');
        if (aiBot.getConfig().searchProvider === 'none') return fail('search_disabled', '管理员未启用联网搜索');
        const text = await aiBot.webSearch(q.slice(0, 200));
        return { ok: true, data: { query: q, text: text || '' } };
    },

    'room.list'() {
        const rooms = (hooks.listRooms() || []).map((r) => ({
            id: r.id, name: r.name || r.id, type: r.type || 'chat', humanCount: r.humanCount || 0
        }));
        return { ok: true, data: { rooms } };
    },

    'room.info'(payload, policy, ctx) {
        const roomId = String(payload.roomId || ctx.roomId || '').trim();
        if (!roomId) return fail('bad_request', '缺少 roomId');
        return { ok: true, data: { room: hooks.getRoomInfo(roomId) } };
    },

    'room.history'(payload, policy, ctx) {
        const roomId = String(payload.roomId || ctx.roomId || '').trim();
        if (!roomId) return fail('bad_request', '缺少 roomId');
        const limit = Math.max(1, Math.min(50, Number(payload.limit) || 20));
        const history = hooks.getRoomHistory(roomId) || [];
        const msgs = history.slice(-limit).map((m) => {
            const d = (m && m.data) || {};
            return {
                id: d.id || '',
                nickname: (d.sender && d.sender.nickname) || '',
                content: String(d.content == null ? '' : d.content).slice(0, 1000),
                type: d.type || 'text',
                isAI: !!(d.sender && String(d.sender.id).startsWith('ai_')),
                timestamp: d.timestamp || 0
            };
        });
        return { ok: true, data: { roomId, messages: msgs } };
    },

    'room.online'(payload, policy, ctx) {
        const roomId = String(payload.roomId || ctx.roomId || '').trim();
        const users = (hooks.getOnlineUsers(roomId) || []).map((u) => ({
            id: u.id, nickname: u.nickname, avatar: u.avatar || ''
        }));
        return { ok: true, data: { roomId, users } };
    },

    'room.send'(payload, policy, ctx) {
        const text = String(payload.text || payload.content || '').trim();
        if (!text) return fail('bad_request', '缺少 text');
        const roomId = String(payload.roomId || ctx.roomId || '').trim();
        if (!roomId) return fail('bad_request', '缺少 roomId');
        const res = hooks.sendPluginMessage({
            pluginId: ctx.pluginId,
            pluginName: ctx.pluginName || ctx.pluginId,
            roomId,
            text: text.slice(0, 2000),
            type: payload.type === 'image' ? 'image' : 'text'
        });
        return res && res.success ? { ok: true, data: res } : fail('send_failed', (res && res.error) || '发送失败');
    },

    'forum.boards'() {
        const boards = (hooks.listBoards() || []).map((b) => ({
            id: b.id, name: b.name || b.id, description: b.description || ''
        }));
        return { ok: true, data: { boards } };
    },

    'forum.threads'(payload) {
        const page = Math.max(1, Number(payload.page) || 1);
        const pageSize = Math.max(1, Math.min(30, Number(payload.pageSize) || 10));
        const res = hooks.listThreads({
            boardId: payload.boardId ? String(payload.boardId) : '',
            keyword: payload.keyword ? String(payload.keyword).slice(0, 50) : '',
            page, pageSize
        }) || {};
        return { ok: true, data: res };
    },

    'forum.thread'(payload) {
        const threadId = Number(payload.threadId);
        if (!threadId) return fail('bad_request', '缺少 threadId');
        const thread = hooks.getThread(threadId);
        if (!thread) return fail('not_found', '帖子不存在');
        return { ok: true, data: { thread } };
    },

    'forum.search'(payload) {
        const keyword = String(payload.keyword || '').trim();
        if (!keyword) return fail('bad_request', '缺少 keyword');
        return { ok: true, data: { results: hooks.searchForum(keyword.slice(0, 50)) || [] } };
    },

    'forum.createThread'(payload, policy, ctx) {
        const title = String(payload.title || '').trim();
        const content = String(payload.content || '').trim();
        if (!title) return fail('bad_request', '标题不能为空');
        if (!content) return fail('bad_request', '正文不能为空');
        if (title.length > 100) return fail('bad_request', '标题超过 100 字');
        if (content.length > 20000) return fail('bad_request', '正文过长');
        const res = hooks.createThread({
            pluginId: ctx.pluginId,
            pluginName: ctx.pluginName || ctx.pluginId,
            boardId: String(payload.boardId || 'general_discuss'),
            title,
            content,
            tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 5).map((t) => String(t).slice(0, 20)) : []
        });
        return res && res.success ? { ok: true, data: res } : fail('create_failed', (res && res.error) || '发帖失败');
    },

    'forum.createPost'(payload, policy, ctx) {
        const threadId = Number(payload.threadId);
        const content = String(payload.content || '').trim();
        if (!threadId) return fail('bad_request', '缺少 threadId');
        if (!content) return fail('bad_request', '回复内容不能为空');
        const res = hooks.createPost({
            pluginId: ctx.pluginId,
            pluginName: ctx.pluginName || ctx.pluginId,
            threadId,
            content: content.slice(0, 5000)
        });
        return res && res.success ? { ok: true, data: res } : fail('create_failed', (res && res.error) || '回帖失败');
    },

    'user.me'(payload, policy, ctx) {
        return { ok: true, data: { user: hooks.getUserBrief(ctx.userId) || null } };
    },

    'memory.get'(payload, policy, ctx) {
        const store = state.memory[ctx.pluginId] || {};
        const key = String(payload.key || '');
        if (!key) return { ok: true, data: { entries: store } };
        return { ok: true, data: { key, value: store[key] === undefined ? null : store[key] } };
    },

    'memory.set'(payload, policy, ctx) {
        const key = String(payload.key || '').slice(0, 100);
        if (!key) return fail('bad_request', '缺少 key');
        const store = state.memory[ctx.pluginId] || (state.memory[ctx.pluginId] = {});
        // 单键 8KB、整插件 64KB 上限，避免插件把状态文件撑爆
        let value = payload.value;
        let ser = '';
        try { ser = JSON.stringify(value); } catch (e) { return fail('bad_request', 'value 不能序列化成 JSON'); }
        if (ser.length > 8192) return fail('bad_request', '单个记忆超过 8KB');
        const others = Object.keys(store).filter((k) => k !== key).reduce((n, k) => {
            try { return n + JSON.stringify(store[k]).length; } catch (e) { return n; }
        }, 0);
        if (others + ser.length > 65536) return fail('quota', '该插件记忆总量超过 64KB，请先清理');
        store[key] = value;
        saveStateSoon();
        return { ok: true, data: { key, saved: true } };
    },

    'memory.delete'(payload, policy, ctx) {
        const key = String(payload.key || '');
        const store = state.memory[ctx.pluginId];
        if (store && key && store[key] !== undefined) {
            delete store[key];
            saveStateSoon();
        }
        return { ok: true, data: { key, deleted: true } };
    },

    'memory.list'(payload, policy, ctx) {
        const store = state.memory[ctx.pluginId] || {};
        return { ok: true, data: { keys: Object.keys(store) } };
    },

    'quota.get'(payload, policy, ctx) {
        const q = quotaOf(ctx.pluginId);
        return { ok: true, data: { day: q.day, used: q.used, limit: policy.dailyQuota, remaining: Math.max(0, policy.dailyQuota - q.used) } };
    },

    'chat.stream'(payload, policy, ctx) {
        if (typeof ctx.onChunk !== 'function') return ACTIONS.chat(payload, policy, ctx);
        const prov = readProvider(payload);
        if (prov.error) return fail('bad_request', prov.error);
        const provider = prov.provider;
        if (!provider) {
            return fail('no_provider', '请先在插件里配置模型服务（provider.apiKey / provider.baseUrl / provider.model）');
        }
        const messages = normalizeMessages(payload, policy);
        if (!messages.some((m) => m.role === 'user')) return fail('bad_request', '缺少用户消息（prompt 或 messages）');
        return aiBot.callChatStream(messages, {
            temperature: Number.isFinite(payload.temperature) ? Math.max(0, Math.min(2, payload.temperature)) : 0.8,
            maxTokens: Math.max(64, Math.min(config.maxTokens, Number(payload.maxTokens) || config.maxTokens)),
            model: provider.model || policy.model || undefined,
            apiKey: provider.apiKey,
            baseUrl: provider.baseUrl,
            onDelta: (delta) => { try { ctx.onChunk(delta); } catch (e) {} }
        }).then((text) => {
            if (!text) return fail('empty', '模型没有返回内容');
            const data = { text, streamed: true };
            if (payload.json) data.json = parseJsonSafe(text);
            return { ok: true, data };
        }).catch((e) => fail('upstream', e.message || '模型请求失败'));
    }
};


/**
 * @param {string} pluginId 插件 ID（由前端声明，服务端按策略校验）
 * @param {string} action   能力名，见 ACTION_CAPS
 * @param {object} payload  参数
 * @param {object} ctx      { pluginName, roomId, userId, onChunk }
 * @returns {Promise<{ok:boolean, data?:object, code?:string, error?:string}>}
 */
async function invoke(pluginId, action, payload, ctx = {}) {
    const pid = String(pluginId || '').trim();
    if (!pid || pid.length > 100) return fail('bad_request', '插件 ID 无效');
    if (!config.enabled) return fail('disabled', '插件 Agent 能力未开启');

    const act = String(action || '').trim();
    if (!ACTION_CAPS[act]) return fail('unknown_action', `不支持的能力：${act}`);
    if (typeof ACTIONS[act] !== 'function') return fail('not_implemented', `能力暂未实现：${act}`);

    const policy = pluginPolicy(pid);
    if (!policy.enabled) return fail('plugin_disabled', '该插件的 Agent 能力已被管理员关闭');
    if (!config.allowUntrustedPlugins && !policy.registered && policy.registered !== true) {
        if (!hooks.isKnownPlugin(pid)) return fail('untrusted', '未知插件，管理员未允许本地插件调用 Agent');
    }

    const cap = capOf(act);
    if (cap !== 'meta' && !policy.actions.includes(cap)) {
        return fail('forbidden', `插件未获授权使用「${cap}」能力`);
    }

    if (COSTLY.has(act)) {
        const q = quotaOf(pid);
        if (q.used >= policy.dailyQuota) {
            return fail('quota_exceeded', `今日 AI 配额已用完（${policy.dailyQuota} 次）`);
        }
    }

    const maxConcurrent = Math.max(1, Number(config.maxConcurrent) || 2);
    const running = inflight.get(pid) || 0;
    if (running >= maxConcurrent) return fail('busy', '请求太频繁，请稍后再试');

    inflight.set(pid, running + 1);
    try {
        const runCtx = Object.assign({
            pluginId: pid,
            pluginName: ctx.pluginName || pid,
            roomId: ctx.roomId || '',
            userId: ctx.userId || '',
            onChunk: ctx.onChunk,
            __pluginId: pid
        }, ctx);
        const res = await ACTIONS[act](Object.assign({}, payload || {}, { __pluginId: pid }), policy, runCtx);
        if (res && res.ok && COSTLY.has(act)) {
            const used = consumeQuota(pid, 1);
            if (res.data && typeof res.data === 'object') {
                res.data.quota = { day: todayKey(), used, limit: policy.dailyQuota };
            }
        }
        return res || fail('internal', '能力执行失败');
    } catch (e) {
        console.error(`[AgentAPI] ${pid} 执行 ${act} 失败:`, e.message);
        return fail('internal', e.message || '能力执行失败');
    } finally {
        const n = (inflight.get(pid) || 1) - 1;
        if (n <= 0) inflight.delete(pid); else inflight.set(pid, n);
    }
}

function getConfig() { return Object.assign({}, config); }

function updateConfig(patch) {
    if (!patch || typeof patch !== 'object') return getConfig();
    if (patch.enabled !== undefined) config.enabled = patch.enabled === true || patch.enabled === 'true';
    if (patch.allowUntrustedPlugins !== undefined) config.allowUntrustedPlugins = patch.allowUntrustedPlugins === true || patch.allowUntrustedPlugins === 'true';
    ['defaultDailyQuota', 'maxConcurrent', 'maxMessages', 'maxChars', 'maxTokens'].forEach((k) => {
        const n = Number(patch[k]);
        if (Number.isFinite(n) && n > 0) config[k] = n;
    });
    if (Array.isArray(patch.defaultActions)) {
        config.defaultActions = patch.defaultActions.map((s) => String(s)).filter((s) => Object.values(ACTION_CAPS).includes(s) || ACTION_CAPS[s]);
    }
    if (patch.plugins && typeof patch.plugins === 'object') {
        Object.keys(patch.plugins).forEach((pid) => {
            const p = patch.plugins[pid];
            if (!p || typeof p !== 'object') return;
            if (p === null) { delete config.plugins[pid]; return; }
            const cur = config.plugins[pid] || {};
            config.plugins[pid] = Object.assign({}, cur, {
                enabled: p.enabled !== undefined ? (p.enabled === true || p.enabled === 'true') : cur.enabled,
                actions: Array.isArray(p.actions) ? p.actions.map(String) : cur.actions,
                dailyQuota: Number.isFinite(Number(p.dailyQuota)) ? Number(p.dailyQuota) : cur.dailyQuota,
                model: typeof p.model === 'string' ? p.model : cur.model,
                systemPrompt: typeof p.systemPrompt === 'string' ? p.systemPrompt : cur.systemPrompt
            });
        });
    }
    saveConfig();
    return getConfig();
}

module.exports = { init, invoke, getConfig, updateConfig, ACTION_CAPS };
