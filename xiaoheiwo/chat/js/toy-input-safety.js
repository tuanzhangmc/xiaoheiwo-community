/* Toy 玩家输入内容检测，不过就别放行 */
(function () {
    'use strict';

    if (!(window.toy && typeof window.toy.checkInputSafety === 'function')) return;

    var MAX_BYTES_TEXT = 16000;   // SDK 上限 16384 字节，留出换行余量
    var TEXT_KEYS = ['content', 'text', 'message', 'title', 'description', 'signature',
        'nickname', 'name', 'reason', 'body', 'summary', 'intro', 'label', 'announcement'];
    var CHECKED_TYPES = {
        private_message: 1,
        edit_message: 1,
        update_profile: 1,
        create_room: 1,
        admin_send_announcement: 1,
        admin_create_room: 1
    };
    // 不再往下钻的字段：发送者资料是展示用的，不是本次提交的内容
    var SKIP_KEYS = { sender: 1, user: 1, currentUser: 1, replyTo: 1 };

    function toast(msg) {
        if (window.UIManager && typeof UIManager.showError === 'function') UIManager.showError(msg);
        else console.warn('[Toy内容检测]', msg);
    }

    function collect(obj, out, depth) {
        if (!obj || typeof obj !== 'object' || depth > 2) return out;
        for (var k in obj) {
            if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
            var v = obj[k];
            if (typeof v === 'string') {
                if (TEXT_KEYS.indexOf(k) >= 0 && v.trim()) out.push(v);
            } else if (v && typeof v === 'object' && !Array.isArray(v) && !SKIP_KEYS[k]) {
                collect(v, out, depth + 1);
            }
        }
        return out;
    }

    // 返回 Promise<boolean>：true 才允许放行
    function checkTexts(texts, scene) {
        var text = texts.join('\n');
        if (text.length > MAX_BYTES_TEXT) text = text.slice(0, MAX_BYTES_TEXT);
        if (!text) return Promise.resolve(true);
        return window.toy.checkInputSafety({ text: text, scene: scene })
            .then(function (r) {
                if (r && r.passed) return true;
                if (r && r.status === 'rejected') {
                    toast('内容未通过审核，请修改后再发送');
                } else {
                    // unavailable：检测没跑成，不等于通过
                    toast('内容检测暂时不可用，请稍后再试');
                }
                return false;
            })
            .catch(function (err) {
                if (err && err.code === 307044) toast('操作过于频繁，请稍后再试');
                else toast('内容检测失败，请稍后再试');
                return false;
            });
    }

    // 1) 聊天室发言：在「本地先渲染、再发送」之前拦一道，检测不过就不发、也不占屏
    function installChatGuard() {
        if (!window.ChatManager || typeof ChatManager.sendMessage !== 'function' || ChatManager.__toyGuarded) return;
        var origSendMessage = ChatManager.sendMessage;
        ChatManager.sendMessage = function (content, type) {
            if (type && type !== 'text') return origSendMessage.apply(this, arguments); // 图片/文件/语音不检测
            var text = String(content == null ? '' : content);
            if (!text.trim()) return origSendMessage.apply(this, arguments);
            var self = this;
            var args = arguments;
            checkTexts([text], 'chat').then(function (ok) {
                if (ok) origSendMessage.apply(self, args);
            });
        };
        ChatManager.__toyGuarded = true;
    }

    // 2) WebSocket 出口：私聊、资料修改、房间名等（user_message 已在上面拦过）
    if (window.WebSocketManager && typeof WebSocketManager.send === 'function') {
        var origSend = WebSocketManager.send;
        WebSocketManager.send = function (msg) {
            if (!msg || !CHECKED_TYPES[msg.type]) return origSend.call(this, msg);
            var texts = collect(msg.data, [], 0);
            if (!texts.length) return origSend.call(this, msg);
            var self = this;
            checkTexts(texts, msg.type).then(function (ok) {
                if (ok) origSend.call(self, msg);
            });
        };
    }

    // 3) 论坛出口：发帖 / 回帖等写操作
    var nativeFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
        try {
            var url = typeof input === 'string' ? input : ((input && input.url) || '');
            var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
            var isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH';
            if (isWrite && /\/api\/fan\/forum/.test(url) && init && typeof init.body === 'string' && init.body) {
                var payload = null;
                try { payload = JSON.parse(init.body); } catch (e) { payload = null; }
                if (payload) {
                    var texts = collect(payload, [], 0);
                    if (texts.length) {
                        return checkTexts(texts, 'forum').then(function (ok) {
                            if (!ok) throw new Error('内容未通过审核');
                            return nativeFetch(input, init);
                        });
                    }
                }
            }
        } catch (e) { /* 任何异常都不阻断正常请求 */ }
        return nativeFetch(input, init);
    };

    // chat.js 在本脚本之后加载，等 DOM 就绪再接管发言出口
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', installChatGuard);
    } else {
        installChatGuard();
    }
})();
