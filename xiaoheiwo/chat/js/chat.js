// 聊天室帖子小卡片：识别消息里的帖子链接 / TZ 号 / TZ 短链，渲染成可点击卡片
const ChatPostCards = {

    _cache: new Map(),      // key -> 卡片数据（或 { failed: true }）
    _queue: new Map(),      // key -> 请求参数，合并同一轮渲染里的多次查询
    _flushTimer: null,
    _bound: false,

    TOKEN_RE: /(?:https?:\/\/[^\s<>"']*)?#\/?(?:tz|t)\/(TZ[0-9A-Za-z]{5,12})|(?:https?:\/\/[^\s<>"']*)?#\/?forum\/thread\/(\d+)|(^|[^0-9A-Za-z])TZ([0-9A-Za-z]{5,12})(?![0-9A-Za-z])/g,

    init() {
        if (this._bound || !window.WebSocketManager) return;
        this._bound = true;
        window.WebSocketManager.on('forum_thread_card', (data) => this.handleCardData(data));
    },

    esc(text) {
        if (window.Utils && typeof Utils.escapeHtml === 'function') return Utils.escapeHtml(String(text == null ? '' : text));
        return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    // 把已转义的消息文本转成带占位小卡片的 HTML
    linkify(html) {
        if (!html || typeof html !== 'string') return html;
        if (html.indexOf('TZ') === -1 && html.indexOf('forum/thread/') === -1) return html;
        return html.replace(this.TOKEN_RE, (match, tzFromLink, threadId, prefix, bareTz) => {
            const tz = tzFromLink || (bareTz ? 'TZ' + bareTz : '');
            const key = tz ? 'tz:' + tz : 'tid:' + threadId;
            const label = tz ? tz : '#' + threadId;
            const chip = `<span class="chat-post-chip" data-key="${this.esc(key)}" data-tz="${this.esc(tz)}" data-tid="${this.esc(threadId || '')}">`
                + `<i class="far fa-file-lines"></i><span class="chat-post-chip-text">${this.esc(label)}</span>`
                + '</span>';
            return (prefix || '') + chip;
        });
    },

    // 消息插入 DOM 后调用：填充缓存里的卡片，未缓存的批量查询
    enhance(container) {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        // 兜底：直接扫文本节点（此时实体已解码），避免正文被其它渲染分支绕过检测
        this.scanTextNodes(container);
        container.querySelectorAll('.chat-post-chip').forEach(el => {
            const key = el.dataset.key;
            if (!key) return;
            const cached = this._cache.get(key);
            if (cached) {
                this.renderCard(el, cached);
                return;
            }
            if (!this._queue.has(key)) {
                const tz = el.dataset.tz || '';
                const tid = el.dataset.tid || '';
                this._queue.set(key, tz ? { tz } : { threadId: Number(tid) || 0 });
            }
        });
        if (this._queue.size) {
            if (this._flushTimer) clearTimeout(this._flushTimer);
            this._flushTimer = setTimeout(() => this.flushQueue(), 60);
        }
    },

    // 把容器里还没转成小卡片的文本节点补一遍（DOM 文本已解码，最稳）
    scanTextNodes(root) {
        if (!root || !document.createTreeWalker) return;
        const nodes = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let node = walker.nextNode();
        while (node) {
            const text = node.nodeValue || '';
            if (text && /TZ[0-9A-Za-z]{5,12}|#\/?forum\/thread\/\d+/.test(text)) {
                const parent = node.parentElement;
                // 跳过已有卡片/chip、链接、输入框和脚本样式，避免嵌套替换
                if (parent && !parent.closest('.chat-post-chip, .chat-post-card, a, textarea, script, style')) {
                    nodes.push(node);
                }
            }
            node = walker.nextNode();
        }
        nodes.forEach((n) => {
            const escaped = this.esc(n.nodeValue);
            const html = this.linkify(escaped);
            if (!html || html === escaped) return;
            const wrap = document.createElement('span');
            wrap.className = 'chat-post-text-seg';
            wrap.innerHTML = html;
            if (n.parentNode) n.parentNode.replaceChild(wrap, n);
        });
    },

    flushQueue() {
        this._flushTimer = null;
        if (!window.WebSocketManager) {
            this._queue.clear();
            return;
        }
        this._queue.forEach((payload) => {
            window.WebSocketManager.send({ type: 'get_forum_thread_card', data: payload });
        });
        this._queue.clear();
    },

    handleCardData(data) {
        if (!data) return;
        const thread = data.thread || null;
        const keys = [];
        if (data.reqTz) keys.push('tz:' + data.reqTz);
        if (thread && thread.tz) keys.push('tz:' + thread.tz);
        if (thread && thread.id != null) keys.push('tid:' + thread.id);
        if (!keys.length) return;

        const value = (data.success && thread) ? thread : { failed: true, message: data.message || '帖子不存在或已被删除' };
        keys.forEach(key => this._cache.set(key, value));

        // 已渲染到页面上的占位统一替换
        keys.forEach(key => {
            document.querySelectorAll(`.chat-post-chip[data-key="${key}"]`).forEach(el => this.renderCard(el, value));
        });
    },

    renderCard(el, card) {
        if (!el || !el.parentNode) return;
        if (!card || card.failed) {
            el.classList.add('is-missing');
            el.innerHTML = `<i class="far fa-circle-xmark"></i><span class="chat-post-chip-text">${this.esc((card && card.message) || '帖子不存在或已被删除')}</span>`;
            return;
        }
        const cardEl = document.createElement('a');
        cardEl.className = 'chat-post-card';
        cardEl.href = 'javascript:void(0)';
        cardEl.dataset.tz = card.tz || '';
        // 有帖子图片用图片；没有则服务端已回退成发帖人头像，头像用圆形显示
        const isAvatar = card.coverFrom === 'author';
        const thumbClass = 'chat-post-card-thumb' + (isAvatar ? ' is-avatar' : '');
        // 头像库里存的是 avatar3 这种键名，需要转成真实图片地址
        const coverSrc = card.cover
            ? (isAvatar && window.UserManager && typeof UserManager.getAvatarUrl === 'function'
                ? UserManager.getAvatarUrl(card.cover)
                : card.cover)
            : '';
        const thumb = coverSrc
            ? `<img class="${thumbClass}" src="${this.esc(coverSrc)}" alt="" loading="lazy" onerror="this.style.display='none'">`
            : `<span class="chat-post-card-thumb is-fallback"><i class="far fa-file-lines"></i></span>`;
        const domain = (location && location.host) ? location.host : 'xiaoheiwo.cn';
        cardEl.innerHTML = `
            ${thumb}
            <span class="chat-post-card-body">
                <span class="chat-post-card-title">${this.esc(card.title || '未命名帖子')}</span>
                ${card.excerpt ? `<span class="chat-post-card-desc">${this.esc(card.excerpt)}</span>` : ''}
                <span class="chat-post-card-foot">
                    <img class="chat-post-card-favicon" src="assets/icons/favicon-32x32.png" alt="" onerror="this.style.display='none'">
                    <span class="chat-post-card-domain">${this.esc(domain)}</span>
                    <span class="chat-post-card-tz">${this.esc(card.tz || '')}</span>
                </span>
            </span>
        `;
        cardEl.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openThread(card);
        });
        el.parentNode.replaceChild(cardEl, el);
    },

    openThread(card) {
        if (!card) return;
        const id = card.id || (window.ForumManager && ForumManager.idFromTz ? ForumManager.idFromTz(card.tz) : 0);
        if (!id) return;
        if (window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'thread', id: id });
            return;
        }
        if (window.ForumManager) {
            window.ForumManager.enter();
            setTimeout(() => window.ForumManager.goThread(id, 1), 100);
        }
    }
};

window.ChatPostCards = ChatPostCards;

const ChatManager = {
    
    currentRoom: 'general',

    messages: new Map(),
    
    privateMessages: new Map(),
    
    // 引用（回复）状态：public 公共聊天 / private 私聊
    quoteTargets: {
        public: null,
        private: null
    },

    // 消息编辑状态（微信式：右键自己的文本消息 -> 编辑）
    editingMessage: null,
    // 待服务端确认的编辑，失败时用于回滚
    _pendingEdit: null,
    
    rooms: new Map([
        ['general', {
            id: 'general',
            name: '默认房间',
            description: '所有人都可以加入的公共房间',
            password: null,
            createdBy: 'system',
            createdAt: Date.now(),
            users: new Set()
        }]
    ]),

    init() {
        
        this.loadAllMessages();
        
        this.setupWebSocketListeners();

        this.initMessageContextMenu();

        this.initRoomContextMenu();

        this.initRoomSearch();

        this.renderRoomList();
        
        const quoteBarCloseBtn = document.getElementById('quoteBarClose');
        if (quoteBarCloseBtn) {
            quoteBarCloseBtn.addEventListener('click', () => { this.clearQuote('public'); });
        }
        const privateQuoteBarCloseBtn = document.getElementById('privateQuoteBarClose');
        if (privateQuoteBarCloseBtn) {
            privateQuoteBarCloseBtn.addEventListener('click', () => { this.clearQuote('private'); });
        }
        const editBarCloseBtn = document.getElementById('editBarClose');
        if (editBarCloseBtn) {
            editBarCloseBtn.addEventListener('click', () => { this.cancelEditMessage(); });
        }

        // 帖子小卡片：监听帖子摘要回包
        ChatPostCards.init();

        // QQ 群名片：预加载后台登记的群信息
        if (window.ChatGroupCards) ChatGroupCards.init();

        // B站视频卡片：点击时询问打开方式（哔哩终端 / B站）
        if (window.BiliVideoOpen) BiliVideoOpen.init();
    },

    initMessageContextMenu() {
        const contextMenu = document.getElementById('messageContextMenu');
        const quoteMessageBtn = document.getElementById('quoteMessage');
        const copyMessageBtn = document.getElementById('copyMessage');
        const reportMessageBtn = document.getElementById('reportMessage');
        const editMessageBtn = document.getElementById('editMessage');
        const deleteMessageBtn = document.getElementById('deleteMessage');
        const recallMessageBtn = document.getElementById('recallMessage');
        
        if (!contextMenu || !quoteMessageBtn || !copyMessageBtn || !reportMessageBtn || !editMessageBtn || !deleteMessageBtn || !recallMessageBtn) {
            return;
        }
        
        let selectedMessage = null;
        let isLongPressing = false;
        let longPressTimer = null;
        
        const closeContextMenu = () => {
            if (contextMenu) {
                contextMenu.style.display = 'none';
            }
            selectedMessage = null;
        };
        
        const showContextMenu = (e, message) => {
            e.preventDefault();
            selectedMessage = message;
            if (contextMenu) {
                // 删除仅自己的消息可用；撤回自己或（管理员）任何人；
                // 复制消息所有消息均可用（私聊只显示复制/删除）
                const currentUser = UserManager.getCurrentUser() || {};
                const isOwn = !!(message && message.sender && message.sender.id === currentUser.id);
                const isPrivateMsg = !!(message && this.isPrivateMessage(message.id));
                const canModerate = !!(currentUser.isAdmin || currentUser.isSuperAdmin);
                // 编辑：仅自己的、公共房间的文本消息
                editMessageBtn.style.display = (isOwn && !isPrivateMsg && message.type === 'text') ? '' : 'none';
                deleteMessageBtn.style.display = (isOwn && !isPrivateMsg) ? '' : 'none';
                recallMessageBtn.style.display = ((isOwn || canModerate) && !isPrivateMsg) ? '' : 'none';
                // 举报：不举报自己的消息，且必须有可追溯的发送者
                reportMessageBtn.style.display = (!isOwn && message && message.sender && message.sender.id) ? '' : 'none';
                contextMenu.style.left = `${e.clientX}px`;
                contextMenu.style.top = `${e.clientY}px`;
                contextMenu.style.display = 'block';
            }
        };
        
        document.addEventListener('click', closeContextMenu);
        
        document.addEventListener('contextmenu', (e) => {
            const messageElement = e.target.closest('.message');
            if (messageElement) {
                const messageId = messageElement.dataset.messageId;
                if (messageId) {
                    const message = this.getMessageById(messageId);
                    if (message) {
                        showContextMenu(e, message);
                    }
                }
            }
        });
        
        document.addEventListener('mousedown', (e) => {
            const messageElement = e.target.closest('.message');
            if (messageElement) {
                const messageId = messageElement.dataset.messageId;
                if (messageId) {
                    const message = this.getMessageById(messageId);
                    if (message) {
                        isLongPressing = true;
                        longPressTimer = setTimeout(() => {
                            if (isLongPressing) {
                                const mockEvent = {
                                    clientX: e.clientX,
                                    clientY: e.clientY,
                                    preventDefault: () => {}
                                };
                                showContextMenu(mockEvent, message);
                            }
                        }, 500);
                    }
                }
            }
        });
        
        document.addEventListener('mouseup', () => {
            isLongPressing = false;
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        });
        
        document.addEventListener('mousemove', () => {
            isLongPressing = false;
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        });
        
        deleteMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                this.deleteMessage(selectedMessage.id);
                closeContextMenu();
            }
        });
        
        recallMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                this.recallMessage(selectedMessage.id);
                closeContextMenu();
            }
        });

        editMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                this.startEditMessage(selectedMessage);
                closeContextMenu();
            }
        });
        
        quoteMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                const mode = this.isPrivateMessage(selectedMessage.id) ? 'private' : 'public';
                this.setQuote(mode, selectedMessage);
                closeContextMenu();
            }
        });
        
        reportMessageBtn.addEventListener('click', () => {
            if (selectedMessage && window.ForumManager && typeof window.ForumManager.openReportDialog === 'function') {
                window.ForumManager.openReportDialog({
                    targetType: 'message',
                    targetId: selectedMessage.id,
                    room: this.currentRoom,
                    snippet: String(this._plainText(selectedMessage.content) || '').slice(0, 160)
                });
            }
            closeContextMenu();
        });

        copyMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                const text = this.getMessageCopyText(selectedMessage);
                if (window.UIManager) {
                    window.UIManager.copyToClipboard(text);
                    window.UIManager.showToast('消息已复制', 'success');
                }
                closeContextMenu();
            }
        });

        // 多选：进入微信/QQ 式的勾选模式
        const multiBtn = document.getElementById('multiSelectMessage');
        if (multiBtn) {
            multiBtn.addEventListener('click', () => {
                const seed = selectedMessage;
                closeContextMenu();
                this.enterMultiSelect(seed);
            });
        }
    },

    // ===== 消息多选（微信 / QQ 风格）=====
    enterMultiSelect(seedMessage) {
        this.multiSelect = { selected: new Set() };
        this.bindMultiSelectEvents();
        document.body.classList.add('msg-multi-select');
        const bar = document.getElementById('msgMultiBar');
        if (bar) bar.style.display = 'flex';
        if (seedMessage && seedMessage.id) this.multiSelect.selected.add(String(seedMessage.id));
        this.syncMultiSelectUI();
        this.updateMultiBar();
    },

    exitMultiSelect() {
        this.multiSelect = null;
        document.body.classList.remove('msg-multi-select');
        const bar = document.getElementById('msgMultiBar');
        if (bar) bar.style.display = 'none';
        document.querySelectorAll('#messages .message.is-multi-selected').forEach(el => {
            el.classList.remove('is-multi-selected');
        });
    },

    bindMultiSelectEvents() {
        if (this._multiSelectBound) return;
        this._multiSelectBound = true;

        // 多选模式下点消息 = 勾选/取消；阻止跳主页、打开链接等默认行为
        const container = document.getElementById('messages');
        if (container) {
            container.addEventListener('click', (e) => {
                if (!this.multiSelect) return;
                const el = e.target.closest('.message');
                if (!el || !el.dataset.messageId) return;
                e.preventDefault();
                e.stopPropagation();
                this.toggleMultiSelect(el.dataset.messageId);
            }, true);
        }

        document.addEventListener('keydown', (e) => {
            if (this.multiSelect && e.key === 'Escape') this.exitMultiSelect();
        });

        const cancelBtn = document.getElementById('msgMultiCancel');
        if (cancelBtn) cancelBtn.addEventListener('click', () => this.exitMultiSelect());

        const allBtn = document.getElementById('msgMultiAll');
        if (allBtn) allBtn.addEventListener('click', () => this.selectAllMulti());

        const copyBtn = document.getElementById('msgMultiCopy');
        if (copyBtn) copyBtn.addEventListener('click', () => this.copySelectedMessages());
    },

    toggleMultiSelect(messageId) {
        if (!this.multiSelect) return;
        const id = String(messageId);
        const set = this.multiSelect.selected;
        if (set.has(id)) set.delete(id); else set.add(id);
        this.syncMultiSelectUI();
        this.updateMultiBar();
    },

    syncMultiSelectUI() {
        const set = this.multiSelect ? this.multiSelect.selected : new Set();
        document.querySelectorAll('#messages .message').forEach(el => {
            el.classList.toggle('is-multi-selected', set.has(String(el.dataset.messageId || '')));
        });
    },

    selectAllMulti() {
        if (!this.multiSelect) return;
        const ids = Array.from(document.querySelectorAll('#messages .message[data-message-id]'))
            .map(el => String(el.dataset.messageId));
        const set = this.multiSelect.selected;
        const allSelected = ids.length > 0 && ids.every(id => set.has(id));
        if (allSelected) set.clear();
        else ids.forEach(id => set.add(id));
        this.syncMultiSelectUI();
        this.updateMultiBar();
    },

    updateMultiBar() {
        const count = this.multiSelect ? this.multiSelect.selected.size : 0;
        const countEl = document.getElementById('msgMultiCount');
        if (countEl) countEl.textContent = `已选 ${count} 条`;
        const copyBtn = document.getElementById('msgMultiCopy');
        if (copyBtn) {
            copyBtn.disabled = count === 0;
            copyBtn.classList.toggle('is-disabled', count === 0);
        }
        const allBtn = document.getElementById('msgMultiAll');
        if (allBtn) {
            const els = document.querySelectorAll('#messages .message[data-message-id]');
            const set = this.multiSelect ? this.multiSelect.selected : new Set();
            const allSelected = els.length > 0 && Array.from(els).every(el => set.has(String(el.dataset.messageId)));
            allBtn.textContent = allSelected ? '取消全选' : '全选';
        }
    },

    copySelectedMessages() {
        if (!this.multiSelect || this.multiSelect.selected.size === 0) {
            if (window.UIManager) window.UIManager.showToast('请先选择消息');
            return;
        }
        const set = this.multiSelect.selected;
        const picked = [];
        const collect = (list) => (list || []).forEach(m => {
            if (m && m.id && set.has(String(m.id))) picked.push(m);
        });
        this.messages.forEach(collect);
        this.privateMessages.forEach(collect);
        picked.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

        const parts = picked.map(m => {
            const text = (this.getMessageCopyText(m) || '').trim();
            if (!text) return '';
            // 多条时带上发送者，和微信一致；单条只复制正文
            if (picked.length === 1) return text;
            const name = (m.sender && (m.sender.nickname || m.sender.username)) || '';
            return name ? `${name}：${text}` : text;
        }).filter(Boolean);

        if (!parts.length) {
            if (window.UIManager) window.UIManager.showToast('所选消息没有可复制的文本');
            return;
        }
        if (window.UIManager) {
            window.UIManager.copyToClipboard(parts.join('\n'));
            window.UIManager.showToast(`已复制 ${parts.length} 条消息`, 'success');
        }
        this.exitMultiSelect();
    },

    // ===== 消息编辑（微信式交互） =====
    _plainText(content) {
        const tmp = document.createElement('div');
        tmp.innerHTML = String(content || '');
        return tmp.textContent || tmp.innerText || '';
    },

    startEditMessage(message) {
        if (!message || message.type !== 'text') return;
        const currentUser = UserManager.getCurrentUser() || {};
        if (!message.sender || String(message.sender.id) !== String(currentUser.id)) return;
        if (this.isPrivateMessage(message.id)) return;

        const plain = this._plainText(message.content);
        // 表情贴纸消息不参与编辑
        const stickerMatch = plain.trim().match(/^\[([^\[\]]+)\]$/);
        if (stickerMatch && window.EmojiSystem && EmojiSystem.getStickerUrl(stickerMatch[1])) return;

        this.editingMessage = {
            id: message.id,
            room: message.room || this.currentRoom,
            oldContent: message.content,
            oldEdited: !!message.edited
        };

        const input = document.getElementById('messageInput');
        if (input) {
            input.value = plain;
            input.focus();
            try { input.setSelectionRange(plain.length, plain.length); } catch (e) { /* ignore */ }
        }

        const bar = document.getElementById('editBar');
        const textEl = document.getElementById('editBarText');
        if (bar) bar.style.display = 'flex';
        if (textEl) {
            let preview = plain.replace(/\s+/g, ' ').trim();
            if (preview.length > 40) preview = preview.slice(0, 40) + '…';
            textEl.textContent = preview || '(空消息)';
        }
    },

    cancelEditMessage() {
        this.editingMessage = null;
        const bar = document.getElementById('editBar');
        if (bar) bar.style.display = 'none';
        const input = document.getElementById('messageInput');
        if (input) input.value = '';
    },

    submitEditMessage(content) {
        const editing = this.editingMessage;
        if (!editing) return;
        const plain = String(content || '').trim();
        if (!plain) {
            UIManager.showError('消息内容不能为空');
            return;
        }
        if (plain === this._plainText(editing.oldContent).trim()) {
            this.cancelEditMessage();
            return;
        }
        if (!WebSocketManager || typeof WebSocketManager.isConnected !== 'function' || !WebSocketManager.isConnected()) {
            UIManager.showError('连接已断开，暂时无法编辑');
            return;
        }

        // 乐观更新：先改本地，服务端拒绝时回滚
        const escaped = Utils.escapeHtml(plain);
        const roomMessages = this.messages.get(editing.room) || [];
        const message = roomMessages.find(m => m.id === editing.id);
        if (message) {
            message.content = escaped;
            message.edited = true;
            if (typeof Storage !== 'undefined' && Storage.saveMessages) {
                Storage.saveMessages(editing.room, roomMessages);
            }
            if (editing.room === this.currentRoom) this.updateMessageElement(message);
        }

        this._pendingEdit = {
            id: editing.id,
            room: editing.room,
            oldContent: editing.oldContent,
            oldEdited: editing.oldEdited
        };
        WebSocketManager.sendEditMessage(editing.room, editing.id, escaped);
        this.cancelEditMessage();
    },

    // 编辑后只更新目标消息节点，避免整表重绘导致滚动位置跳动
    updateMessageElement(message) {
        if (!message) return;
        const el = document.querySelector(`.message[data-message-id="${message.id}"]`);
        if (!el) {
            this.renderCurrentRoomMessages();
            return;
        }
        const textEl = el.querySelector('.message-text');
        if (!textEl) return;
        textEl.innerHTML = window.EmojiSystem ? EmojiSystem.parseEscapedText(message.content) : message.content;

        let marker = el.querySelector('.message-edited');
        if (message.edited) {
            if (!marker) {
                marker = document.createElement('span');
                marker.className = 'message-edited';
                marker.textContent = '已编辑';
                textEl.parentNode.insertBefore(marker, textEl.nextSibling);
            }
        } else if (marker) {
            marker.remove();
        }
        if (window.MentionManager) MentionManager.highlightMentions(el);
    },

    handleMessageEdited(data) {
        if (!data || !data.messageId) return;
        const roomId = data.roomId || data.room || this.currentRoom;
        const roomMessages = this.messages.get(roomId) || [];
        const message = roomMessages.find(m => m.id === data.messageId);
        if (message) {
            message.content = data.content;
            message.edited = true;
            message.editedAt = data.editedAt || Date.now();
            if (typeof Storage !== 'undefined' && Storage.saveMessages) {
                Storage.saveMessages(roomId, roomMessages);
            }
        }
        if (roomId !== this.currentRoom) return;
        if (message) this.updateMessageElement(message);
        else this.renderCurrentRoomMessages();

        if (this._pendingEdit && this._pendingEdit.id === data.messageId) {
            this._pendingEdit = null;
        }
    },

    handleMessageEditResult(data) {
        if (!data || data.success) return;
        const pending = this._pendingEdit;
        if (!pending) {
            if (data.message) UIManager.showError(data.message);
            return;
        }
        const roomMessages = this.messages.get(pending.room) || [];
        const message = roomMessages.find(m => m.id === pending.id);
        if (message) {
            message.content = pending.oldContent;
            if (pending.oldEdited) message.edited = true;
            else delete message.edited;
            if (typeof Storage !== 'undefined' && Storage.saveMessages) {
                Storage.saveMessages(pending.room, roomMessages);
            }
            if (pending.room === this.currentRoom) this.updateMessageElement(message);
        }
        this._pendingEdit = null;
        UIManager.showError(data.message || '编辑失败，已恢复原内容');
    },

    setQuote(mode, message) {
        if (!message) return;
        const senderName = (message.sender && (message.sender.nickname || message.sender.username)) || '';
        this.quoteTargets[mode] = {
            id: message.id,
            senderName: senderName,
            content: message.content || '',
            type: message.type || 'text'
        };
        this.updateQuoteBar(mode);
        const input = document.getElementById(mode === 'public' ? 'messageInput' : 'privateChatInput');
        if (input) input.focus();
    },
    
    clearQuote(mode) {
        this.quoteTargets[mode] = null;
        this.updateQuoteBar(mode);
    },
    
    // 判断引用内容是否为图片（data URL / 站点图片地址 / 类型为 image）
    isImageQuote(replyTo) {
        if (!replyTo) return false;
        if (replyTo.type === 'image') return true;
        const raw = String(replyTo.content || '');
        return /^data:image\//i.test(raw) || /^https?:\/\/[^\s"'<>]+\.(png|jpe?g|gif|webp|bmp|avif)(\?[^\s"'<>]*)?$/i.test(raw);
    },

    updateQuoteBar(mode) {
        const target = this.quoteTargets[mode];
        const bar = document.getElementById(mode === 'public' ? 'quoteBar' : 'privateQuoteBar');
        const textEl = document.getElementById(mode === 'public' ? 'quoteBarText' : 'privateQuoteBarText');
        if (!bar || !textEl) return;
        if (!target) {
            bar.style.display = 'none';
            return;
        }
        let content;
        if (this.isImageQuote(target)) {
            content = '[图片]';
        } else {
            content = String(target.content || '').replace(/<[^>]*>/g, '');
            const tmp = document.createElement('div');
            tmp.innerHTML = content;
            content = tmp.textContent || tmp.innerText || '';
            content = content || '[非文本消息]';
            if (content.length > 40) content = content.substring(0, 40) + '…';
        }
        textEl.textContent = target.senderName + '：' + content;
        bar.style.display = 'flex';
    },
    
    buildQuoteHtml(replyTo) {
        if (!replyTo) return '';
        const name = String(replyTo.senderName || '').replace(/<[^>]*>/g, '');
        const replyId = replyTo.messageId || replyTo.id || '';
        // 有原始消息 ID 时：点击引用可跳回原消息（溯源）
        const clickable = replyId
            ? ` data-reply-to="${replyId}" data-reply-clickable="true"`
            : '';
        // 图片引用：微信风格缩略图 + [图片] 文案
        if (this.isImageQuote(replyTo)) {
            const raw = String(replyTo.content || '');
            const thumb = /^(data:image\/|https?:\/\/)/i.test(raw) ? raw.replace(/"/g, '&quot;') : '';
            const thumbHtml = thumb
                ? `<img class="message-quote-thumb" src="${thumb}" alt="图片" loading="lazy">`
                : '';
            return `<div class="message-quote message-quote-image"${clickable}><span class="message-quote-name">${name}</span><span class="message-quote-content">${thumbHtml}<span class="message-quote-text">[图片]</span></span></div>`;
        }
        let text = String(replyTo.content || '').replace(/<[^>]*>/g, '');
        if (!text) text = '[非文本消息]';
        if (text.length > 60) text = text.substring(0, 60) + '…';
        return `<div class="message-quote"${clickable}><span class="message-quote-name">${name}</span><span class="message-quote-content">${text}</span></div>`;
    },
    
    getMessageCopyText(message) {
        if (!message) return '';
        const content = message.content || '';
        switch (message.type) {
            case 'text':
            case 'system': {
                // 转纯文本（<br>/段落转换行），复制的就是看到的字
                const html = String(content || '')
                    .replace(/<br\s*\/?>/gi, '\n')
                    .replace(/<\/(p|div)>/gi, '\n');
                const tmp = document.createElement('div');
                tmp.innerHTML = html;
                return (tmp.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
            }
            case 'image':
                return '[图片] ' + content;
            case 'video':
                return '[视频] ' + content;
            case 'file':
                try {
                    const info = JSON.parse(content);
                    return '[文件] ' + (info.name || '') + (info.data ? ' ' + info.data : '');
                } catch (e) {
                    return '[文件] ' + content;
                }
            case 'voice':
                return '[语音消息]';
            default:
                return content;
        }
    },
    
    getMessageById(messageId) {
        for (const [room, messages] of this.messages) {
            const message = messages.find(msg => msg.id === messageId);
            if (message) {
                return message;
            }
        }
        return null;
    },
    
    // 判断消息是否属于私聊会话（私聊消息仅可复制）
    isPrivateMessage(messageId) {
        for (const messages of this.privateMessages.values()) {
            if (messages && messages.some(msg => msg && msg.id === messageId)) {
                return true;
            }
        }
        return false;
    },
    
    setupWebSocketListeners() {
        
        if (this._listenersSetup) {
            return;
        }
        this._listenersSetup = true;
        
        WebSocketManager.on('message', (messageData) => {
            this.handleNewMessage(messageData);
        });

        // AI 流式输出：逐片打字机追加
        WebSocketManager.on('aiStream', (data) => {
            this.handleAiStream(data);
        });
        WebSocketManager.on('aiStreamEnd', (data) => {
            this.handleAiStreamEnd(data);
        });
        // AI「正在打字」占位：准备阶段先给反馈，收到首片后切换为正文
        WebSocketManager.on('aiTyping', (data) => {
            this.handleAiTyping(data);
        });
        WebSocketManager.on('aiTypingStop', (data) => {
            this.handleAiTypingStop(data);
        });
        
        WebSocketManager.on('systemMessage', (messageData) => {
            this.handleSystemMessage(messageData);
        });
        
        WebSocketManager.on('onlineUsers', (data) => {
            this.handleOnlineUsersUpdate(data);
        });
        
        WebSocketManager.on('userJoin', (userData) => {
            this.handleUserJoin(userData);
        });
        
        WebSocketManager.on('userLeave', (userData) => {
            this.handleUserLeave(userData);
        });
        
        WebSocketManager.on('userStatusUpdate', (data) => {
            this.handleUserStatusUpdate(data);
        });
        
        WebSocketManager.on('createRoomResult', (data) => {
            this.handleCreateRoomResult(data);
        });
        
        WebSocketManager.on('roomCreated', (data) => {
            this.handleRoomCreated(data);
        });
        
        WebSocketManager.on('roomDeleted', (data) => {
            this.handleRoomDeleted(data);
        });
        
        WebSocketManager.on('roomList', (data) => {
            this.handleRoomListUpdate(data);
        });
        
        WebSocketManager.on('roomCounts', (data) => {
            this.handleRoomCountsUpdate(data);
        });
        
        WebSocketManager.on('privateMessage', (data) => {
            this.handlePrivateMessage(data);
        });
        
        WebSocketManager.on('historyMessages', (data) => {
            this.handleHistoryMessages(data);
            this._finishHistorySync();
        });

        // 撤回/删除消息：服务端广播后，所有端同步移除
        WebSocketManager.on('messageDeleted', (data) => {
            this.handleMessageDeleted(data);
        });

        // 消息编辑：服务端校验并落库后广播给房间所有人
        WebSocketManager.on('messageEdited', (data) => {
            this.handleMessageEdited(data);
        });
        WebSocketManager.on('messageEditResult', (data) => {
            this.handleMessageEditResult(data);
        });

        // 管理员清空全部聊天历史：同步清空本地缓存与界面
        WebSocketManager.on('historyCleared', (data) => {
            this.handleHistoryCleared(data);
        });
        
        // 连接建立后拉取最近历史，同步多端消息
        WebSocketManager.on('open', () => {
            this._startHistorySync();
            if (this.currentRoom && typeof WebSocketManager.sendGetHistory === 'function') {
                WebSocketManager.sendGetHistory(this.currentRoom, 500, this.getKnownHistorySummary(this.currentRoom));
            }
        });

        // 连接可能在本监听器注册之前就已建立（Toy 端加载较快时常见），
        // 此时不会再触发 open 事件，需要立即补拉一次历史。
        if (WebSocketManager.isConnected && WebSocketManager.isConnected()) {
            this._startHistorySync();
            const room = this.currentRoom || 'general';
            if (typeof WebSocketManager.sendGetHistory === 'function') {
                WebSocketManager.sendGetHistory(room, 500, this.getKnownHistorySummary(room));
            }
        }

        // 登录/会话恢复完成后再补拉一次：open 时可能尚未认证或请求过早
        WebSocketManager.on('loginResult', (data) => {
            if (!data || !data.success) return;
            this._startHistorySync();
            const room = this.currentRoom || 'general';
            if (typeof WebSocketManager.sendGetHistory === 'function') {
                WebSocketManager.sendGetHistory(room, 500, this.getKnownHistorySummary(room));
            }
        });
    },

    loadAllMessages() {
        const allMessages = Storage.getAllMessages();
        
        for (const room in allMessages) {
            if (allMessages.hasOwnProperty(room)) {
                const roomMessages = allMessages[room];
                
                // 基于 ID 去重，保留最后一条
                const uniqueMessages = [];
                const seenIds = new Set();
                
                for (let i = roomMessages.length - 1; i >= 0; i--) {
                    const msg = roomMessages[i];
                    if (!seenIds.has(msg.id)) {
                        seenIds.add(msg.id);
                        uniqueMessages.unshift(msg);
                    }
                }
                
                this.messages.set(room, uniqueMessages);
            }
        }
    },

    switchRoom(room) {
        // 兜底：登录页 hash 等非法房间名不允许切换
        if (!room || room === 'login') room = 'general';
        if (this.editingMessage) this.cancelEditMessage();
        if (this.multiSelect) this.exitMultiSelect();
        const oldRoom = this.currentRoom;
        WebSocketManager.leaveRoom(this.currentRoom);

        if (window.PluginManager && oldRoom && oldRoom !== room) {
            window.PluginManager.uninstallRoomPlugins(oldRoom);
        }

        this.currentRoom = room;

        const known = this.getKnownHistorySummary(room);
        WebSocketManager.joinRoom(this.currentRoom, known);

        this._startHistorySync();
        // 无本地缓存时进房推送已包含全量历史，不再重复请求；有缓存时只补缺失部分
        if (known.length && typeof WebSocketManager.sendGetHistory === 'function') {
            WebSocketManager.sendGetHistory(this.currentRoom, 500, known);
        }

        this.loadRoomMessages(room);
        this.renderMessages(room);

        this.updateCurrentRoomName();
    },

    // 进入聊天室后同步历史消息可能较慢，先提示「正在同步历史记录」，收到首包历史后收尾
    _startHistorySync() {
        if (this._historySyncDone || this._historySyncHintShown) return;
        this._historySyncHintShown = true;
        this._historySyncStartAt = Date.now();
        if (window.UIManager && typeof UIManager.showSyncHint === 'function') {
            UIManager.showSyncHint('正在同步历史记录');
        }
        // 兜底：网络异常或服务端无响应时，8 秒后收起提示，避免一直挂着
        clearTimeout(this._historySyncTimer);
        this._historySyncTimer = setTimeout(() => this._finishHistorySync(true), 8000);
    },

    _finishHistorySync(timeout) {
        if (this._historySyncDone || !this._historySyncHintShown) return;
        this._historySyncDone = true;
        clearTimeout(this._historySyncTimer);
        const wait = Math.max(0, 500 - (Date.now() - (this._historySyncStartAt || 0)));
        setTimeout(() => {
            if (window.UIManager) {
                if (typeof UIManager.hideSyncHint === 'function') UIManager.hideSyncHint();
                if (!timeout && typeof UIManager.showToast === 'function') {
                    UIManager.showToast('已同步完成', 'success', 2000);
                }
            }
        }, wait);
    },

    loadRoomMessages(room) {
        if (!this.messages.has(room)) {
            const messages = Storage.getMessages(room);
            this.messages.set(room, messages);
        }
    },

    getMessages(room) {
        return this.messages.get(room) || [];
    },

    // 本地已缓存消息的摘要，供服务端只回传缺失或编辑过的部分
    getKnownHistorySummary(room) {
        return this.getMessages(room).slice(-500).filter(m => m && m.id).map(m => [m.id, Number(m.editedAt) || 0]);
    },

    getCurrentRoomMessages() {
        return this.getMessages(this.currentRoom);
    },

    sendMessage(content, type = 'text') {
        
        if (!content || (type === 'text' && content.trim() === '')) {
            return;
        }
        
        let safeContent;
        if (type === 'text') {
            safeContent = Utils.escapeHtml(content);
        } else {
            safeContent = content;
        }
        
        const message = {
            id: Utils.generateId(),
            room: this.currentRoom,
            content: safeContent,
            type: type,
            replyTo: (this.quoteTargets && this.quoteTargets.public) || null,
            sender: UserManager.getCurrentUser(),
            timestamp: Date.now(),
            isOwn: true
        };
        
        this.addMessage(this.currentRoom, message);
        
        WebSocketManager.sendUserMessage(this.currentRoom, safeContent, type, message.id, message.replyTo);
        
        this.clearInput();
        
        this.clearQuote('public');
    },

    addMessage(room, message) {
        
        const messageWithDefaults = {
            id: message.id || Utils.generateId(),
            room: room,
            content: message.content,
            type: message.type || 'text',
            replyTo: message.replyTo || null,
            sender: message.sender,
            timestamp: message.timestamp || Date.now(),
            isOwn: message.isOwn || false,
            edited: !!message.edited,
            editedAt: message.editedAt || null
        };
        
        let roomMessages = this.getMessages(room);
        
        // 基于 id 去重
        const existIdx = roomMessages.findIndex(msg => msg.id === messageWithDefaults.id);
        if (existIdx >= 0) {
            roomMessages[existIdx] = messageWithDefaults;
            this.messages.set(room, roomMessages);
            if (room === this.currentRoom) {
                this.renderCurrentRoomMessages();
            }
            return false; // 消息已存在，未添加
        }
        
        // 基于内容组合去重：同发送者 + 同内容 + 5 秒内视为同一条
        const senderId = String(messageWithDefaults.sender?.id || '');
        const isDuplicate = roomMessages.some(msg => 
            String(msg.sender?.id || '') === senderId &&
            msg.content === messageWithDefaults.content &&
            Math.abs(msg.timestamp - messageWithDefaults.timestamp) < 5000
        );
        if (isDuplicate) {
            console.log('[聊天] 检测到重复消息，已跳过');
            return false; // 重复消息，未添加
        }
        
        roomMessages.push(messageWithDefaults);
        
        const maxMessages = 1000;
        if (roomMessages.length > maxMessages) {
            roomMessages.splice(0, roomMessages.length - maxMessages);
        }
        
        this.messages.set(room, roomMessages);
        Storage.addMessage(room, messageWithDefaults);
        
        if (room === this.currentRoom) {
            this.renderMessage(messageWithDefaults);
            this.scrollToBottom();
            
            if (!messageWithDefaults.isOwn) {
                const isMention = window.MentionManager && MentionManager.isMentioningMe(messageWithDefaults);
                this.showNotification(messageWithDefaults, { mention: isMention });
            }
        } else if (!messageWithDefaults.isOwn && window.MentionManager && MentionManager.isMentioningMe(messageWithDefaults)) {
            // 非当前房间内被 @，也触发强提醒（声音 + 桌面通知 + 标题）
            this.showNotification(messageWithDefaults, { mention: true, force: true });
        }
        return true; // 消息添加成功
    },

    handleNewMessage(messageData) {
        
        const currentUserId = UserManager.getCurrentUser()?.id;
        const senderId = messageData.sender?.id;
        const room = messageData.room;
        const message = {
            id: messageData.id,
            content: messageData.content,
            type: messageData.type,
            replyTo: messageData.replyTo || null,
            sender: messageData.sender,
            timestamp: messageData.timestamp,
            isOwn: String(senderId) === String(currentUserId)
        };
        
        // 自己账号消息
        // 若本地没有同 id，说明是另一台设备用同一账号发送的，仍需显示（多端同步）
        if (message.isOwn) {
            const roomMessages = this.getMessages(room);
            const existsLocally = roomMessages.some(m => m.id === message.id);
            if (existsLocally) {
                return;
            }
        }
        
        // 交由 addMessage 统一处理（内部含去重逻辑）
        const added = this.addMessage(messageData.room, message);
        if (!added) {
            return; // 消息重复，不再渲染
        }
    },

    // ===== AI 流式输出 =====
    // 临时保存进行中的流式元素：streamId -> { element, textEl, accumulated }
    _aiStreams: {},

    // 「正在打字」占位：AI 确认要回复后立即创建，首片正文到达时原地切换
    handleAiTyping(data) {
        if (!data || !data.id) return;
        if (data.room !== this.currentRoom) return;
        const key = data.id;
        if (this._aiStreams[key]) return;
        const messagesContainer = document.getElementById('messages');
        if (!messagesContainer) return;
        const sender = data.sender || { id: 'ai_luoxiaohei', nickname: '罗小黑', avatar: 'lxh', isAI: true };
        const name = sender.nickname || '罗小黑';
        const el = document.createElement('div');
        el.className = 'message ai-message ai-typing-message';
        el.dataset.messageId = '__stream__' + key;
        el.dataset.streamId = key;
        el.innerHTML = `
            <img src="${UserManager.getAvatarUrl(sender.avatar)}" alt="${name}" class="message-avatar" title="${name}">
            <div class="message-content">
                <div class="message-header">
                    <span class="message-sender">${name}</span><span class="ai-badge" title="AI 助手 · 罗小黑">AI</span>
                    <span class="message-time"></span>
                </div>
                <div class="message-text ai-typing">
                    <span class="ai-typing-dots"><i></i><i></i><i></i></span>
                    <span class="ai-typing-label">正在打字</span>
                </div>
            </div>
        `;
        this._aiStreams[key] = {
            element: el,
            textEl: el.querySelector('.message-text'),
            accumulated: '',
            finished: false,
            typing: true
        };
        messagesContainer.appendChild(el);
        this.scrollToBottom();
    },

    // 占位兜底移除（生成失败 / 回复为空）
    handleAiTypingStop(data) {
        if (!data || !data.id) return;
        const key = data.id;
        const entry = this._aiStreams[key];
        if (entry) {
            if (entry.element && entry.element.parentNode) {
                entry.element.parentNode.removeChild(entry.element);
            }
            delete this._aiStreams[key];
        }
    },

    // 逐片追加：同一 streamId 复用气泡，逐 delta 打字机追加
    handleAiStream(data) {
        if (!data || !data.id) return;
        const room = data.room;
        if (room !== this.currentRoom) return; // 仅当前房间渲染，其他房间结束时统一入库

        const key = data.id;
        let entry = this._aiStreams[key];
        if (!entry) {
            const messagesContainer = document.getElementById('messages');
            if (!messagesContainer) return;
            // 创建 AI 流式消息元素（isAI=true，走 AI 样式分支）
            const fakeMessage = {
                id: '__stream__' + key,
                content: '',
                type: 'text',
                sender: data.sender || { id: 'ai_luoxiaohei', nickname: '罗小黑', avatar: 'lxh', isAI: true },
                timestamp: Date.now(),
                isOwn: false
            };
            const el = document.createElement('div');
            el.className = 'message ai-message';
            el.dataset.messageId = '__stream__' + key;
            el.dataset.streamId = key;
            el.innerHTML = `
                <img src="${UserManager.getAvatarUrl(fakeMessage.sender.avatar)}" alt="罗小黑" class="message-avatar" title="罗小黑">
                <div class="message-content">
                    <div class="message-header">
                        <span class="message-sender">罗小黑</span><span class="ai-badge" title="AI 助手 · 罗小黑">AI</span>
                        <span class="message-time"></span>
                    </div>
                    <div class="message-text ai-stream-text"></div>
                </div>
            `;
            const textEl = el.querySelector('.message-text');
            entry = { element: el, textEl, accumulated: '', finished: false, typing: false };
            this._aiStreams[key] = entry;
            messagesContainer.appendChild(el);
            this.scrollToBottom();
        }

        // 首片正文到达：把「正在打字」占位原地切换为流式文本
        if (entry.typing) {
            entry.typing = false;
            entry.element.classList.remove('ai-typing-message');
            entry.textEl.classList.remove('ai-typing');
            entry.textEl.innerHTML = '';
        }

        const delta = data.delta || '';
        entry.accumulated += delta;
        entry.textEl.textContent = entry.accumulated;
        entry.textEl.classList.add('ai-stream-cursor');
        this.scrollToBottom();
    },

    // 流式结束：移除临时气泡，用完整消息走正常 addMessage（去重 + 入库 + 渲染）
    handleAiStreamEnd(data) {
        if (!data || !data.id) return;
        const key = data.id;
        const entry = this._aiStreams[key];
        if (entry) {
            // 若当前房间仍显示流式元素，移除它（避免与正式渲染重复）
            if (entry.element && entry.element.parentNode) {
                entry.element.parentNode.removeChild(entry.element);
            }
            delete this._aiStreams[key];
        }
        // 用最终完整消息入库（含 streamId 标记，便于溯源）
        if (data.message && data.message.room) {
            const msg = Object.assign({}, data.message, {
                streamId: key,
                isOwn: false
            });
            this.addMessage(data.message.room, msg);
            this.scrollToBottom();
        }
    },

    handleSystemMessage(messageData) {
        
        const systemMessage = {
            id: Utils.generateId(),
            room: messageData.room || this.currentRoom,
            content: messageData.content,
            type: 'system',
            sender: { id: 'system', nickname: '系统', avatar: 'system' },
            timestamp: messageData.timestamp || Date.now(),
            isOwn: false
        };
        
        this.addMessage(systemMessage.room, systemMessage);
    },

    handleUserJoin(userData) {
        // 服务端标记 silent 表示罗小黑会用自己的人设开口欢迎，此时不再插入「XXX 加入了聊天室」系统提示
        if (!userData.silent) {
            this.handleSystemMessage({
                room: userData.room,
                content: `${userData.user.nickname} 加入了聊天室`,
                timestamp: Date.now()
            });
        }
        
        UserManager.addOnlineUser(userData.user);
        
        UIManager.renderOnlineUsers();
    },

    handleUserLeave(userData) {
        
        this.handleSystemMessage({
            room: userData.room,
            content: `${userData.user.nickname} 离开了聊天室`,
            timestamp: Date.now()
        });
        
        UserManager.removeOnlineUser(userData.user.id);
        
        UIManager.renderOnlineUsers();
    },
    
    handleOnlineUsersUpdate(data) {
        
        UserManager.onlineUsers.clear();
        
        data.users.forEach(user => {
            UserManager.addOnlineUser(user);
        });
        
        UIManager.renderOnlineUsers();
    },
    
    handleUserStatusUpdate(data) {
        
        UserManager.updateOnlineUser(data.user);
        
        UIManager.renderOnlineUsers();
    },

    renderMessages(room) {
        const messagesContainer = document.getElementById('messages');
        if (!messagesContainer) return;
        
        messagesContainer.innerHTML = '';
        
        const messages = this.getMessages(room);
        
        messages.forEach(message => {
            this.renderMessage(message, false);
        });
        
        this.scrollToBottom();
    },

    // B站视频卡片：文本里出现 BV 号或 b23.tv 短链时生成可点击卡片
    buildBiliCardHtml(content) {
        const text = String(content || '').replace(/<[^>]*>/g, '');
        const bvMatch = text.match(/BV[0-9A-Za-z]{10}/);
        const shortMatch = text.match(/https?:\/\/b23\.tv\/[A-Za-z0-9]+/i);
        if (!bvMatch && !shortMatch) return '';
        const bvid = bvMatch ? bvMatch[0] : '';
        const href = bvid ? ('https://www.bilibili.com/video/' + bvid) : shortMatch[0].replace(/^http:/, 'https:');
        const cached = bvid ? (this._biliMetaCache || {})[bvid] : null;
        const pic = cached && /^https?:\/\//i.test(String(cached.pic || '')) ? cached.pic : '';
        const title = cached && cached.title ? Utils.escapeHtml(cached.title) : '哔哩哔哩视频';
        const meta = cached && cached.author
            ? Utils.escapeHtml(cached.author + (cached.duration ? ' · ' + this.formatBiliDuration(cached.duration) : ''))
            : (bvid || 'b23.tv 短链接') + ' · 点击跳转 B站';
        return `<a class="bili-video-card" href="${href}" target="_blank" rel="noopener noreferrer" data-bvid="${bvid}" data-short-url="${bvid ? '' : shortMatch[0]}" title="在哔哩哔哩打开视频">
            <span class="bili-card-cover"><img ${pic ? 'src="' + pic + '"' : 'hidden'} alt="" referrerpolicy="no-referrer"><span class="bili-card-play"><i class="fas fa-play"></i></span></span>
            <span class="bili-card-body">
                <span class="bili-card-title">${title}</span>
                <span class="bili-card-meta">${meta}</span>
            </span>
            <i class="fas fa-external-link-alt bili-card-open"></i>
        </a>`;
    },

    // 已生成卡片时，从正文里移除对应的 BV/链接，避免重复显示
    stripBiliLinks(content) {
        return String(content || '')
            .replace(/https?:\/\/b23\.tv\/[A-Za-z0-9]+/gi, '')
            .replace(/https?:\/\/(?:www\.)?bilibili\.com\/video\/(?:BV[0-9A-Za-z]{10}|av\d+)[^\s<]*/gi, '')
            .replace(/\bBV[0-9A-Za-z]{10}\b/g, '')
            .replace(/[ \t]{2,}/g, ' ')
            .trim();
    },

    async hydrateBiliCards(root, cachedOnly = false) {
        const apiBase = window.__CHAT_API_BASE || '';
        root.querySelectorAll('.bili-video-card').forEach((card) => {
            const bvid = card.dataset.bvid || '';
            const shortUrl = card.dataset.shortUrl || '';
            if (!bvid && !shortUrl) return;
            const key = bvid || shortUrl;
            const apply = (info) => {
                if (!card.isConnected || !info) return;
                if (info.bvid && !card.dataset.bvid) {
                    card.dataset.bvid = info.bvid;
                    card.href = 'https://www.bilibili.com/video/' + info.bvid;
                    const meta0 = card.querySelector('.bili-card-meta');
                    if (meta0) meta0.textContent = info.bvid + ' · 点击跳转 B站';
                }
                if (info.title) {
                    const titleEl = card.querySelector('.bili-card-title');
                    if (titleEl) titleEl.textContent = info.title;
                }
                const img = card.querySelector('.bili-card-cover img');
                if (img && info.pic && /^https?:\/\//i.test(info.pic) && img.getAttribute('src') !== info.pic) {
                    img.src = info.pic;
                    img.hidden = false;
                }
                if (info.author) {
                    const meta = card.querySelector('.bili-card-meta');
                    if (meta) meta.textContent = info.author + (info.duration ? ' · ' + this.formatBiliDuration(info.duration) : '');
                }
            };
            if (this._biliMetaCache && this._biliMetaCache[key]) { apply(this._biliMetaCache[key]); return; }
            if (cachedOnly) return;
            if (!this._biliPending) this._biliPending = {};
            if (this._biliPending[key]) return;
            this._biliPending[key] = true;
            const qs = bvid ? ('bvid=' + encodeURIComponent(bvid)) : ('url=' + encodeURIComponent(shortUrl));
            fetch(apiBase + '/api/fan/bilibili/video?' + qs, { credentials: 'same-origin' })
                .then(r => r.ok ? r.json() : null)
                .then(info => {
                    if (!info || !info.success) return;
                    if (!this._biliMetaCache) this._biliMetaCache = {};
                    this._biliMetaCache[key] = info;
                    apply(info);
                    // 同步历史会重建消息节点，把已拿到的信息回填给当前所有卡片
                    this.hydrateBiliCards(document, true);
                })
                .catch(() => {})
                .finally(() => { delete this._biliPending[key]; });
        });
    },

    formatBiliDuration(sec) {
        const s = Math.max(0, parseInt(sec, 10) || 0);
        const m = Math.floor(s / 60);
        return m + ':' + String(s % 60).padStart(2, '0');
    },

    renderMessage(message, animate = true, container = null) {
        const messagesContainer = container || document.getElementById('messages');
        if (!messagesContainer) return;

        // 左右方向以当前登录态实时计算，不信任缓存里的旧 isOwn（换号/掉线后缓存方向会错）
        const _currentUserId = UserManager.getCurrentUser()?.id;
        message.isOwn = !!(_currentUserId && String(message.sender?.id) === String(_currentUserId));

        const quoteHtml = this.buildQuoteHtml(message.replyTo);
        const biliCardHtml = message.type === 'text' ? this.buildBiliCardHtml(message.content) : '';
        
        const messageElement = document.createElement('div');
        messageElement.className = `message ${message.isOwn ? 'own' : ''} ${message.type}`;
        messageElement.dataset.messageId = message.id; 
        
        let messageContent = '';
        
        switch (message.type) {
            case 'text':
                {
                    const displayContent = biliCardHtml ? this.stripBiliLinks(message.content) : String(message.content || '');
                    const _stickerMatch = displayContent.trim().match(/^\[([^\[\]]+)\]$/);
                    const _isStickerOnly = _stickerMatch && window.EmojiSystem && EmojiSystem.getStickerUrl(_stickerMatch[1]);
                    if (_isStickerOnly) {
                        messageContent = `<div class="message-text sticker-only">${EmojiSystem.parseEscapedText(displayContent)}</div>`;
                    } else if (displayContent.trim()) {
                        const textHtml = window.EmojiSystem ? EmojiSystem.parseEscapedText(displayContent) : displayContent;
                        messageContent = `<div class="message-text">${ChatPostCards.linkify(textHtml)}</div>`;
                    }
                }
                break;
            case 'image':
                messageContent = `<img src="${message.content}" alt="图片消息" class="message-image">`;
                break;
            case 'video':
                messageContent = `<video src="${message.content}" controls preload="metadata" class="message-video"></video>`;
                break;
            case 'file':
                try {
                    const fileInfo = JSON.parse(message.content);
                    const fileSize = Utils.formatFileSize(fileInfo.size);
                    const fileIcon = Utils.getFileIcon(fileInfo.name);
                    const safeName = Utils.escapeHtml(fileInfo.name);
                    messageContent = `
                        <a href="${fileInfo.data}" download="${safeName}" class="message-file">
                            <i class="${fileIcon} file-icon"></i>
                            <div class="file-info">
                                <span class="file-name">${safeName}</span>
                                <span class="file-size">${fileSize}</span>
                            </div>
                            <i class="fas fa-download file-download-icon"></i>
                        </a>`;
                } catch (e) {
                    messageContent = `<div class="message-text">[文件消息]</div>`;
                }
                break;
            case 'voice':
                
                if (window.VoiceManager && typeof VoiceManager.createVoiceMessageHTML === 'function') {
                    messageContent = VoiceManager.createVoiceMessageHTML(message);
                } else {
                    messageContent = `<div class="message-text">[语音消息]</div>`;
                }
                break;
            case 'system':
                messageContent = `<div class="message-text system">${message.content}</div>`;
                break;
            default:
                messageContent = `<div class="message-text">${message.content}</div>`;
                break;
        }
        
        const sender = message.sender || {};
        const isAI = sender.isAI === true || message.isAI === true;
        const isSystem = sender.avatar === 'system';
        // AI 消息与系统消息一样不跳个人主页（AI 不是注册用户）
        const noProfile = isSystem || isAI;
        const senderId = sender.id || sender.username || '';

        const avatarAttrs = isSystem
            ? 'data-avatar="system"'
            : (isAI ? 'title="罗小黑"' : `data-author-id="${senderId}" title="查看个人主页" style="cursor:pointer"`);

        // AI 消息加 .ai-message 类，并插入 AI 徽标（区别于普通用户，便于溯源与样式）
        if (isAI) messageElement.classList.add('ai-message');
        const aiBadgeHtml = isAI ? '<span class="ai-badge" title="AI 助手 · 罗小黑">AI</span>' : '';

        messageElement.innerHTML = `
            <span class="message-avatar-wrap">
                <img src="${UserManager.getAvatarUrl(sender.avatar)}" alt="${sender.nickname || ''}" class="message-avatar" ${avatarAttrs}>
                ${sender.verified ? `<span class="message-avatar-verified ${sender.verifyType === 'official' ? 'is-official' : ''}" title="${sender.verifyLabel || (sender.verifyType === 'official' ? '官方认证' : 'B站UP认证')}"><i class="fas fa-check"></i></span>` : ''}
            </span>
            <div class="message-content">
                <div class="message-header">
                    <span class="message-sender" ${noProfile ? '' : `data-author-id="${senderId}" style="cursor:pointer" title="查看个人主页"`}>${sender.nickname || ''}</span>${aiBadgeHtml}${isAI ? '' : Utils.renderUserBadges(sender)}
                    <span class="message-time">${Utils.formatTime(message.timestamp)}</span>
                </div>
                ${quoteHtml}
                ${messageContent}
                ${biliCardHtml}
                ${(message.type === 'text' && message.edited) ? '<span class="message-edited">已编辑</span>' : ''}
            </div>
        `;

        if (biliCardHtml) this.hydrateBiliCards(messageElement);

        // 多选模式下新渲染的消息保持勾选态
        if (this.multiSelect && message.id) {
            messageElement.classList.toggle('is-multi-selected', this.multiSelect.selected.has(String(message.id)));
        }

        // 消息里的帖子链接 / TZ 号 → 小卡片
        ChatPostCards.enhance(messageElement);

        // 消息里登记过的 QQ 群号 / 群链接 → QQ 群名片
        if (window.ChatGroupCards) ChatGroupCards.decorate(messageElement);

        // 消息里的普通网址 → 链接小卡片（logo / 网站名 / 说明）
        if (window.ChatLinkCards) ChatLinkCards.decorate(messageElement);

        // 点击消息头像/昵称跳转到作者个人主页
        if (!noProfile && senderId) {
            const avatarEl = messageElement.querySelector('.message-avatar[data-author-id]');
            const senderEl = messageElement.querySelector('.message-sender[data-author-id]');
            const jump = () => {
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('forum', { view: 'profile', id: senderId });
                } else if (window.ForumManager && typeof window.ForumManager.goProfile === 'function') {
                    window.ForumManager.enter();
                    setTimeout(() => {
                        window.ForumManager.goProfile(senderId);
                    }, 100);
                }
            };
            if (avatarEl) avatarEl.addEventListener('click', jump);
            if (senderEl) senderEl.addEventListener('click', jump);
            // 右键 / 长按头像 -> @TA 菜单
            if (avatarEl && window.MentionManager) {
                MentionManager.bindMentionMenu(avatarEl, sender);
            }
        }

        // @提及高亮（仅文本消息；基于 DOM 文本节点处理，安全）
        if (message.type === 'text' && window.MentionManager) {
            MentionManager.highlightMentions(messageElement);
        }

        messagesContainer.appendChild(messageElement);

        // 引用溯源：点击 AI/普通消息的引用条，跳回被引用的原消息（高亮 + 滚动）
        const quoteEl = messageElement.querySelector('.message-quote[data-reply-clickable="true"]');
        if (quoteEl) {
            quoteEl.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const replyId = quoteEl.getAttribute('data-reply-to');
                if (!replyId) return;
                this.scrollToMessageById(replyId);
            });
        }

        // 消息 DOM 与消息数组（1000 条）同步裁剪，避免常驻房间时 DOM 无限增长
        while (messagesContainer.children.length > 1000) {
            const oldest = messagesContainer.firstElementChild;
            if (oldest) oldest.remove(); else break;
        }
        
        if (animate) {
            messageElement.style.animation = 'none';
            setTimeout(() => {
                messageElement.style.animation = 'messageSlideIn 0.26s cubic-bezier(0.34, 1.32, 0.64, 1)';
            }, 10);
        }
    },

    renderCurrentRoomMessages() {
        this.renderMessages(this.currentRoom);
    },

    scrollToBottom() {
        const messagesContainer = document.getElementById('messages');
        if (messagesContainer) {
            messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
    },

    // 按消息 ID 滚动定位并高亮（引用溯源 / 跳回原消息）
    scrollToMessageById(messageId) {
        if (!messageId) return;
        const messagesContainer = document.getElementById('messages');
        if (!messagesContainer) return;
        const target = messagesContainer.querySelector(`[data-message-id="${CSS.escape(messageId)}"]`);
        if (!target) {
            console.warn('[Chat] 未找到被引用的消息:', messageId);
            return;
        }
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('message-highlight');
        setTimeout(() => target.classList.remove('message-highlight'), 2000);
    },

    clearInput() {
        const messageInput = document.getElementById('messageInput');
        if (messageInput) {
            messageInput.value = '';
        }
        if (window.MentionManager) {
            MentionManager.closePopup();
        }
    },

    createRoom(name, description, password = null, permanent = false) {
        
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) {
            console.error('创建房间失败：用户未登录');
            alert('请先登录后再创建房间');
            return null;
        }

        WebSocketManager.sendCreateRoom(name, description, password, permanent);

        return 'pending';
    },

    renderRoomList() {
        const roomsList = document.getElementById('rooms');
        if (!roomsList) return;

        const searchTerm = (this._roomSearchTerm || '').toLowerCase().trim();

        const generalRoom = roomsList.querySelector('[data-room="general"]');
        roomsList.innerHTML = '';
        if (generalRoom) {
            
            if (!searchTerm || '默认房间'.includes(searchTerm) || 'general'.includes(searchTerm)) {
                roomsList.appendChild(generalRoom);
            }
        }

        this.rooms.forEach((room, roomId) => {
            if (roomId === 'general') return;

            if (searchTerm) {
                const matchId = roomId.toLowerCase().includes(searchTerm);
                const matchName = (room.name || '').toLowerCase().includes(searchTerm);
                const matchDesc = (room.description || '').toLowerCase().includes(searchTerm);
                if (!matchId && !matchName && !matchDesc) return;
            }

            const roomItem = document.createElement('li');
            roomItem.className = `room-item ${this.currentRoom === roomId ? 'active' : ''}`;
            roomItem.dataset.room = roomId;
            const userCount = room.users ? room.users.size : (room.userCount || 0);
            const permanentIcon = room.permanent ? '<i class="fas fa-thumbtack" style="font-size:10px;color:var(--primary-color);margin-left:4px;" title="永久房间"></i>' : '';
            roomItem.innerHTML = `
                <i class="fas fa-comments"></i>
                <span>${room.name}<span style="font-size:11px;color:var(--text-muted);margin-left:4px;">#${roomId}</span>${permanentIcon}</span>
                <span class="room-count">${userCount}</span>
            `;
            roomsList.appendChild(roomItem);
        });

        // 房间列表用事件委托，只绑定一次
        if (!roomsList.dataset.roomDelegateBound) {
            roomsList.dataset.roomDelegateBound = '1';
            roomsList.addEventListener('click', (e) => {
                const item = e.target.closest('.room-item');
                if (!item) return;
                const roomId = item.dataset.room;
                if (!roomId || roomId === this.currentRoom) return;
                // 'forum' 是特殊房间，进入论坛视图而非聊天室
                if (roomId === 'forum') {
                    if (window.App && typeof window.App.navigateTo === 'function') {
                        window.App.navigateTo('forum', { view: 'home' });
                    } else if (window.ForumManager && typeof window.ForumManager.enter === 'function') {
                        window.ForumManager.enter();
                        if (window.ForumManager && typeof window.ForumManager.goHome === 'function') {
                            window.ForumManager.goHome();
                        }
                    }
                    return;
                }
                // 通过路由切换房间，推入历史记录，支持返回手势
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('chat', { room: roomId });
                } else {
                    this.switchRoom(roomId);
                }
            });
        }
    },

    // 房间切换事件委托在 renderRoomList 里
    setupRoomSwitchListeners() {
    },

    initRoomSearch() {
        const searchInput = document.getElementById('roomSearchInput');
        if (!searchInput) return;
        let debounceTimer = null;
        searchInput.addEventListener('input', (e) => {
            clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                this._roomSearchTerm = e.target.value;
                this.renderRoomList();
            }, 150);
        });
    },

    updateCurrentRoomName() {
        const roomNameElement = document.getElementById('currentRoomName');
        if (roomNameElement) {
            const room = this.rooms.get(this.currentRoom);
            roomNameElement.textContent = room ? room.name : '默认房间';
        }
        // 聊天面板标题旁的房间号（论坛式标题副行）
        const roomIdElement = document.getElementById('currentRoomId');
        if (roomIdElement) {
            roomIdElement.textContent = '#' + (this.currentRoom || 'general');
        }
    },

    showNotification(message, opts = {}) {
        if (!message || !message.sender) return;
        
        const settings = Storage.getSettings();
        const mention = opts.mention === true;
        const force = opts.force === true;
        
        if (settings.notificationSound || force) {
            Utils.playNotificationSound();
        }
        
        if (settings.desktopNotification || force) {
            const body = mention
                ? '【有人@你】' + message.content.substring(0, 60)
                : message.content;
            Utils.showDesktopNotification(
                `${message.sender.nickname || '消息'} ${mention ? '@了你' : '发来消息'}`,
                body
            );
        }
        
        if (settings.messagePreview) {
            const prefix = mention ? '【@我】' : '';
            document.title = `${prefix}(${message.sender.nickname || '消息'}) ${message.content.substring(0, 20)}... - 罗小黑聊天室`;
            
            setTimeout(() => {
                document.title = '罗小黑聊天室';
            }, 3000);
        }
    },

    searchMessages(keyword, room = this.currentRoom) {
        const messages = this.getMessages(room);
        const lowerKeyword = keyword.toLowerCase();
        
        return messages.filter(message => {
            return message.content.toLowerCase().includes(lowerKeyword) ||
                   message.sender.nickname.toLowerCase().includes(lowerKeyword);
        });
    },

    clearMessages(room) {
        
        this.messages.set(room, []);
        
        Storage.clearMessages(room);
        
        if (room === this.currentRoom) {
            this.renderMessages(room);
        }
    },

    clearCurrentRoomMessages() {
        this.clearMessages(this.currentRoom);
    },

    exportMessages(room = this.currentRoom) {
        const messages = this.getMessages(room);
        const roomNames = {
            'general': '默认房间'
        };
        
        let exportContent = `罗小黑聊天室 - ${roomNames[room] || room} 聊天记录\n`;
        exportContent += `导出时间: ${Utils.formatDateTime(Date.now())}\n`;
        exportContent += `总消息数: ${messages.length}\n\n`;
        
        messages.forEach(message => {
            const time = Utils.formatDateTime(message.timestamp);
            exportContent += `${time} ${message.sender.nickname}: ${message.content}\n`;
        });
        
        const blob = new Blob([exportContent], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `lxh-chat-${room}-${Date.now()}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    },

    getUserMessages(userId, room = this.currentRoom) {
        const messages = this.getMessages(room);
        return messages.filter(message => message.sender.id === userId);
    },

    getCurrentRoomMessageCount() {
        return this.getCurrentRoomMessages().length;
    },

    reset() {
        this.currentRoom = 'general';
        this.messages.clear();
        Storage.clearAllMessages();
    },
    
    deleteMessage(messageId) {
        const message = this.getMessageById(messageId);
        if (message) {
            
            const roomMessages = this.messages.get(message.room);
            if (roomMessages) {
                const index = roomMessages.findIndex(msg => msg.id === messageId);
                if (index > -1) {
                    roomMessages.splice(index, 1);
                    this.messages.set(message.room, roomMessages);
                    Storage.saveMessages(message.room, roomMessages);
                }
            }
            
            if (message.room === this.currentRoom) {
                this.renderCurrentRoomMessages();
            }
        }
    },
    
    recallMessage(messageId) {
        const message = this.getMessageById(messageId);
        if (!message) return;

        // 管理员撤回他人消息前先确认，避免误触
        const currentUser = UserManager.getCurrentUser() || {};
        const isOwn = !!(message.sender && message.sender.id === currentUser.id);
        if (!isOwn && (currentUser.isAdmin || currentUser.isSuperAdmin)) {
            const nickname = (message.sender && message.sender.nickname) || '该用户';
            if (!window.confirm(`确定撤回 ${nickname} 的这条消息吗？撤回后所有人在刷新后也无法再看到。`)) return;
        }

        // 交给服务端校验并落库，成功后广播给房间内所有人（含自己），
        // 这样刷新后不会重新出现；超过 2 分钟由服务端拒绝并提示。
        if (WebSocketManager && typeof WebSocketManager.sendRecallMessage === 'function' &&
            WebSocketManager.status === WebSocketManager.STATUS.OPEN) {
            WebSocketManager.sendRecallMessage(message.room, messageId);
            return;
        }

        // 断线兜底：仅本地移除（下次连上会被服务端历史覆盖）
        const roomMessages = this.messages.get(message.room);
        if (roomMessages) {
            const index = roomMessages.findIndex(msg => msg.id === messageId);
            if (index > -1) {
                roomMessages.splice(index, 1);
                this.messages.set(message.room, roomMessages);
                Storage.saveMessages(message.room, roomMessages);
            }
        }
        this.handleSystemMessage({
            room: message.room,
            content: isOwn
                ? `${message.sender.nickname} 撤回了一条消息`
                : `${message.sender.nickname} 的消息被管理员撤回`,
            timestamp: Date.now()
        });
        if (message.room === this.currentRoom) {
            this.renderCurrentRoomMessages();
        }
    },

    // 服务端广播的撤回/删除：同步内存、本地缓存与界面
    handleMessageDeleted(data) {
        if (!data || !data.messageId) return;
        const roomId = data.roomId || data.room || this.currentRoom;

        // 正在编辑的消息被撤回/删除：直接退出编辑态
        if (this.editingMessage && this.editingMessage.id === data.messageId) {
            this.cancelEditMessage();
        }

        const roomMessages = this.messages.get(roomId);
        let nickname = data.nickname;
        if (roomMessages) {
            const index = roomMessages.findIndex(msg => msg.id === data.messageId);
            if (index > -1) {
                if (!nickname) nickname = roomMessages[index]?.sender?.nickname;
                roomMessages.splice(index, 1);
                this.messages.set(roomId, roomMessages);
                Storage.saveMessages(roomId, roomMessages);
            }
        }

        if (roomId !== this.currentRoom) return;

        const el = document.querySelector(`.message[data-message-id="${data.messageId}"]`);
        if (el) {
            el.remove();
        } else {
            this.renderCurrentRoomMessages();
        }

        if (data.by === 'recall') {
            this.handleSystemMessage({
                room: roomId,
                content: data.byAdmin
                    ? `${nickname || '有人'} 的消息被管理员撤回`
                    : `${nickname || '有人'} 撤回了一条消息`,
                timestamp: Date.now()
            });
        }
    },
    
    initRoomContextMenu() {
        const contextMenu = document.getElementById('roomContextMenu');
        const deleteRoomBtn = document.getElementById('deleteRoom');
        
        if (!contextMenu || !deleteRoomBtn) {
            return;
        }
        
        let selectedRoomId = null;
        let isLongPressing = false;
        let longPressTimer = null;
        
        const closeContextMenu = () => {
            if (contextMenu) {
                contextMenu.style.display = 'none';
            }
            selectedRoomId = null;
        };
        
        const showContextMenu = (e, roomId) => {
            e.preventDefault();
            
            const room = this.rooms.get(roomId);
            const currentUser = UserManager.getCurrentUser();
            
            if (room && room.createdBy === currentUser.id && roomId !== 'general') {
                selectedRoomId = roomId;
                contextMenu.style.left = `${e.clientX}px`;
                contextMenu.style.top = `${e.clientY}px`;
                contextMenu.style.display = 'block';
            }
        };
        
        document.addEventListener('click', closeContextMenu);
        
        document.addEventListener('contextmenu', (e) => {
            const roomItem = e.target.closest('.room-item');
            if (roomItem) {
                const roomId = roomItem.dataset.room;
                if (roomId) {
                    showContextMenu(e, roomId);
                }
            }
        });
        
        document.addEventListener('touchstart', (e) => {
            const roomItem = e.target.closest('.room-item');
            if (roomItem) {
                const roomId = roomItem.dataset.room;
                if (roomId) {
                    isLongPressing = true;
                    longPressTimer = setTimeout(() => {
                        if (isLongPressing) {
                            
                            const mockEvent = {
                                clientX: e.touches[0].clientX,
                                clientY: e.touches[0].clientY,
                                preventDefault: () => {}
                            };
                            showContextMenu(mockEvent, roomId);
                        }
                    }, 500); 
                }
            }
        });
        
        document.addEventListener('touchend', () => {
            isLongPressing = false;
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        });
        
        document.addEventListener('touchmove', () => {
            isLongPressing = false;
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        });
        
        deleteRoomBtn.addEventListener('click', () => {
            if (selectedRoomId) {
                this.deleteRoom(selectedRoomId);
                closeContextMenu();
            }
        });
    },
    
    deleteRoom(roomId) {
        
        if (roomId === 'general') {
            console.error('无法删除默认房间');
            return false;
        }
        
        const room = this.rooms.get(roomId);
        const currentUser = UserManager.getCurrentUser();
        
        if (!room || room.createdBy !== currentUser.id) {
            console.error('删除房间失败：只有房间创建者才能删除房间');
            alert('只有房间创建者才能删除房间');
            return false;
        }
        
        if (!confirm(`确定要删除房间 "${room.name}" 吗？`)) {
            return false;
        }
        
        if (this.currentRoom === roomId) {
            this.switchRoom('general');
        }
        
        this.rooms.delete(roomId);
        
        this.renderRoomList();
        
        WebSocketManager.sendDeleteRoom(roomId);
        
        return true;
    },
    
    handleCreateRoomResult(data) {
        if (data.success && data.room) {
            
            this.rooms.set(data.room.id, {
                ...data.room,
                users: new Set()
            });

            this.renderRoomList();

            this.switchRoom(data.room.id);
        } else {
            alert(data.message || '创建房间失败');
        }
    },

    handleRoomCreated(data) {
        if (data.room && !this.rooms.has(data.room.id)) {
            this.rooms.set(data.room.id, {
                ...data.room,
                users: new Set()
            });
            this.renderRoomList();
        }
    },
    
    handleRoomDeleted(data) {
        if (data.roomId && this.rooms.has(data.roomId)) {
            
            if (this.currentRoom === data.roomId) {
                this.switchRoom('general');
            }
            
            this.rooms.delete(data.roomId);
            this.renderRoomList();
        }
    },
    
    handleRoomListUpdate(data) {
        if (data.rooms) {
            
            data.rooms.forEach(room => {
                const roomId = room.id || room.name;
                if (!this.rooms.has(roomId)) {
                    this.rooms.set(roomId, {
                        id: roomId,
                        name: room.name || room.displayName || roomId,
                        description: room.description || '',
                        password: null,
                        createdBy: room.createdBy || 'system',
                        createdAt: room.createdAt || Date.now(),
                        permanent: room.permanent || false,
                        hasPassword: room.hasPassword || false,
                        users: new Set(),
                        userCount: room.userCount || 0
                    });
                } else {
                    const existingRoom = this.rooms.get(roomId);
                    existingRoom.userCount = room.userCount || 0;
                    existingRoom.permanent = room.permanent || false;
                    existingRoom.name = room.name || room.displayName || existingRoom.name;
                    existingRoom.createdBy = room.createdBy || existingRoom.createdBy;
                    existingRoom.hasPassword = room.hasPassword || false;
                }
            });
            this.renderRoomList();
        }
    },
    
    handleRoomCountsUpdate(data) {
        if (data.counts) {
            for (const roomId in data.counts) {
                if (this.rooms.has(roomId)) {
                    const room = this.rooms.get(roomId);
                    room.userCount = data.counts[roomId];
                }
            }
            this.renderRoomList();
        }
    },
    
    getPrivateSessionId(userId1, userId2) {
        return [userId1, userId2].sort().join('_');
    },
    
    loadPrivateMessages(friendId) {
        const sessionId = this.getPrivateSessionId(UserManager.getCurrentUser()?.id, friendId);
        if (!this.privateMessages.has(sessionId)) {
            const messages = UserManager?.getPrivateHistory?.(friendId) || [];
            this.privateMessages.set(sessionId, messages);
        }
        this.renderPrivateMessages(friendId);
    },
    
    addPrivateMessage(otherUserId, message) {
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser || !otherUserId) {
            console.error('addPrivateMessage: 用户信息或目标用户ID为空', { currentUser, otherUserId });
            return;
        }
        
        const sessionId = this.getPrivateSessionId(currentUser.id, otherUserId);
        
        let sessionMessages = this.privateMessages.get(sessionId) || [];
        sessionMessages.push(message);
        
        const maxMessages = 1000;
        if (sessionMessages.length > maxMessages) {
            sessionMessages.splice(0, sessionMessages.length - maxMessages);
        }
        
        this.privateMessages.set(sessionId, sessionMessages);
        
        const currentPrivateFriendId = UserManager?.getCurrentPrivateFriendId?.();
        if (currentPrivateFriendId === otherUserId) {
            this.addPrivateMessageToPage(otherUserId, message);
        }
        
        if (!message.isOwn) {
            this.showNotification(message);
        }
    },
    
    sendPrivateMessage(toUserId, content, type = 'text') {
        console.log('[私聊调试] sendPrivateMessage called:', { toUserId, content, type });
        
        if (!content || (type === 'text' && content.trim() === '')) {
            console.log('[私聊调试] 内容为空，返回');
            return;
        }
        
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) {
            console.error('[私聊调试] 当前用户未登录');
            return;
        }
        
        console.log('[私聊调试] 当前用户:', currentUser.id, currentUser.nickname);
        
        let safeContent;
        if (type === 'text') {
            safeContent = Utils.escapeHtml(content);
        } else {
            safeContent = content;
        }
        
        const message = {
            id: Utils.generateId(),
            fromUserId: currentUser.id,
            toUserId: toUserId,
            content: safeContent,
            type: type,
            replyTo: (this.quoteTargets && this.quoteTargets.private) || null,
            sender: {
                id: currentUser.id,
                nickname: currentUser.nickname || currentUser.username,
                avatar: currentUser.avatar,
                status: currentUser.status
            },
            timestamp: Date.now(),
            isOwn: true,
            sendStatus: 'sending'
        };
        
        console.log('[私聊调试] 添加本地消息');
        this.addPrivateMessage(toUserId, message);
        
        console.log('[私聊调试] 发送到服务器');
        WebSocketManager.sendPrivateMessage(toUserId, content, type, message.replyTo);
        
        const privateInput = document.getElementById('privateChatInput');
        if (privateInput) {
            privateInput.value = '';
            console.log('[私聊调试] 清除输入框');
        }
        
        this.clearQuote('private');
        
        console.log('[私聊调试] sendPrivateMessage 完成');
    },
    
    handlePrivateMessage(messageData) {
        const message = {
            id: messageData.id,
            fromUserId: messageData.fromUserId,
            toUserId: messageData.toUserId,
            content: messageData.content,
            type: messageData.type,
            replyTo: messageData.replyTo || null,
            sender: messageData.sender,
            timestamp: messageData.timestamp,
            isOwn: String(messageData.fromUserId) === String(UserManager.getCurrentUser()?.id)
        };
        
        if (message.isOwn) {
            return;
        }
        
        const otherUserId = messageData.fromUserId;
        this.addPrivateMessage(otherUserId, message);
        
        if (UserManager) {
            UserManager.addPrivateMessage(otherUserId, message);
        }
    },
    
    // 管理员清空全部聊天历史
    handleHistoryCleared(data) {
        const rooms = new Set(this.messages ? Array.from(this.messages.keys()) : []);
        if (this.currentRoom) rooms.add(this.currentRoom);
        rooms.forEach(room => this.clearMessages(room));

        if (this.privateMessages) this.privateMessages.clear();
        const privBox = document.getElementById('privateChatMessages');
        if (privBox) privBox.innerHTML = '';

        if (window.UIManager && typeof UIManager.showToast === 'function') {
            UIManager.showToast('管理员已清空全部聊天室历史', 'info');
        }
        console.log('[聊天] 管理员已清空全部聊天历史', data);
    },

    handleHistoryMessages(data) {
        if (!data || !data.roomId || !Array.isArray(data.messages)) return;
        const room = data.roomId;
        const currentUserId = UserManager.getCurrentUser()?.id;
        
        // 服务器历史消息解包：兼容 {type,data} 包裹与裸消息
        const serverMessages = data.messages
            .map(item => (item && item.data) ? item.data : item)
            .filter(msg => msg && msg.id && msg.content !== undefined)
            .map(msg => ({
                id: msg.id,
                room: msg.room || room,
                content: msg.content,
                type: msg.type || 'text',
                replyTo: msg.replyTo || null,
                sender: msg.sender,
                timestamp: msg.timestamp || Date.now(),
                isOwn: String(msg.sender?.id) === String(currentUserId),
                edited: !!msg.edited,
                editedAt: msg.editedAt || null
            }));
        
        if (serverMessages.length === 0) return;
        
        // 以本地消息为基础，与服务器历史合并去重
        let roomMessages = this.getMessages(room);
        const existingIds = new Set(roomMessages.map(m => m.id));
        // 同发送者 + 同内容 + 5 秒内视为同一条（历史 id 不一致时去重）
        const existingKeys = new Set(roomMessages.map(m =>
            `${String(m.sender?.id || '')}|${m.content}|${Math.floor((m.timestamp || 0) / 5000)}`
        ));
        let addedCount = 0;
        let updatedCount = 0;
        
        serverMessages.forEach(sm => {
            // 同 id 已存在：以服务端为准同步编辑后的内容与「已编辑」标记
            const existed = roomMessages.find(m => m.id === sm.id);
            if (existed) {
                if (typeof sm.content === 'string' && (existed.content !== sm.content || !!existed.edited !== !!sm.edited)) {
                    existed.content = sm.content;
                    existed.edited = !!sm.edited;
                    existed.editedAt = sm.editedAt || null;
                    updatedCount++;
                }
                return;
            }
            const smKey = `${String(sm.sender?.id || '')}|${sm.content}|${Math.floor((sm.timestamp || 0) / 5000)}`;
            if (!existingIds.has(sm.id) && !existingKeys.has(smKey)) {
                roomMessages.push(sm);
                existingIds.add(sm.id);
                existingKeys.add(smKey);
                addedCount++;
            }
        });
        
        if (addedCount === 0 && updatedCount === 0) return;
        
        roomMessages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        
        const maxMessages = 1000;
        if (roomMessages.length > maxMessages) {
            roomMessages = roomMessages.slice(-maxMessages);
        }
        
        this.messages.set(room, roomMessages);
        
        if (Storage && typeof Storage.saveMessages === 'function') {
            Storage.saveMessages(room, roomMessages);
        }
        
        if (room === this.currentRoom) {
            this.renderMessages(room);
            this.scrollToBottom();
        }
        
        console.log(`[聊天] 已从服务器同步 ${addedCount} 条历史消息到房间 ${room}`);
    },
    
    renderPrivateMessages(friendId) {
        const messagesContainer = document.getElementById('privateChatMessages');
        if (!messagesContainer) return;
        
        messagesContainer.innerHTML = '';
        
        const sessionId = this.getPrivateSessionId(UserManager.getCurrentUser()?.id, friendId);
        const messages = this.privateMessages.get(sessionId) || [];
        
        messages.forEach(message => {
            this.renderMessage(message, false, messagesContainer);
        });
        
        this.scrollPrivateChatToBottom();
    },
    
    renderPrivateMessagesToPage(friendId) {
        const messagesContainer = document.getElementById('privateChatMessages');
        if (!messagesContainer) return;
        
        messagesContainer.innerHTML = '';
        
        const sessionId = this.getPrivateSessionId(UserManager.getCurrentUser()?.id, friendId);
        const messages = this.privateMessages.get(sessionId) || [];
        
        messages.forEach(message => {
            this.renderMessage(message, false, messagesContainer);
        });
        
        this.scrollPrivateChatToBottom();
    },
    
    addPrivateMessageToPage(otherUserId, message) {
        const messagesContainer = document.getElementById('privateChatMessages');
        if (!messagesContainer) return;
        
        this.renderMessage(message, false, messagesContainer);
        this.scrollPrivateChatToBottom();
    },
    
    scrollPrivateChatToBottom() {
        const container = document.getElementById('privateChatMessages');
        if (container) {
            container.scrollTop = container.scrollHeight;
        }
    },
    
    clearPrivateMessages(friendId) {
        const sessionId = this.getPrivateSessionId(UserManager.getCurrentUser()?.id, friendId);
        this.privateMessages.delete(sessionId);
        
        const messagesContainer = document.getElementById('privateChatMessages');
        if (messagesContainer) {
            messagesContainer.innerHTML = '';
        }
    },
    
    };

// @提及（Mention）功能
const MentionManager = {
    popup: null,
    popupInput: null,
    activeIndex: 0,
    candidates: [],
    keyword: '',
    suppressSendUntil: 0,
    userMenu: null,
    _userMenuDocHandler: null,
    suppressClickUntil: 0,

    getKnownUsers() {
        const map = new Map();
        const add = (u) => {
            if (u && u.id) map.set(String(u.id), u);
        };
        try { (UserManager.getOnlineUsers() || []).forEach(add); } catch (e) {}
        try { (UserManager.getFriendsList() || []).forEach(add); } catch (e) {}
        try {
            const me = UserManager.getCurrentUser();
            if (me) add(me);
        } catch (e) {}
        return Array.from(map.values());
    },

    // 候选过滤：排除自己，按昵称/用户名匹配
    getMentionCandidates(keyword) {
        let me = null;
        try { me = UserManager.getCurrentUser(); } catch (e) {}
        const kw = (keyword || '').toLowerCase();
        return this.getKnownUsers().filter(u => {
            if (me && String(u.id) === String(me.id)) return false;
            const name = u.nickname || u.username || '';
            return name.toLowerCase().indexOf(kw) !== -1;
        });
    },

    escapeRegExp(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    },

    isMentioningMe(message) {
        if (!message || !message.content || (message.type && message.type !== 'text')) return false;
        let me = null;
        try { me = UserManager.getCurrentUser(); } catch (e) {}
        if (!me) return false;
        const names = [me.nickname, me.username].filter(Boolean);
        if (!names.length) return false;
        const content = message.content;
        // @ 前不能是字母/数字/下划线（避免邮箱等误判）；@昵称 后不能紧跟汉字/字母/数字/下划线
        const wordTail = 'A-Za-z0-9_\\u4e00-\\u9fa5';
        return names.some(name => {
            if (!name) return false;
            const re = new RegExp('(^|[^A-Za-z0-9_])@' + this.escapeRegExp(name) + '(?![' + wordTail + '])');
            return re.test(content);
        });
    },

    highlightMentions(messageElement) {
        if (!messageElement || typeof document === 'undefined') return;
        const knownNames = [];
        this.getKnownUsers().forEach(u => {
            [u.nickname, u.username].forEach(n => {
                if (n && knownNames.indexOf(n) === -1) knownNames.push(n);
            });
        });
        if (!knownNames.length) return;
        // 最长优先，避免短昵称覆盖长昵称
        knownNames.sort((a, b) => b.length - a.length);

        const textEls = messageElement.querySelectorAll('.message-text');
        textEls.forEach(el => {
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
            const nodes = [];
            while (walker.nextNode()) nodes.push(walker.currentNode);
            nodes.forEach(node => {
                const text = node.nodeValue;
                if (!text || text.indexOf('@') === -1) return;
                const wordTail = 'A-Za-z0-9_\\u4e00-\\u9fa5';
                const re = new RegExp('(^|[^A-Za-z0-9_])@(' + knownNames.map(n => this.escapeRegExp(n)).join('|') + ')(?![' + wordTail + '])', 'g');
                const parts = [];
                let lastIndex = 0, m;
                while ((m = re.exec(text)) !== null) {
                    if (m.index > lastIndex) parts.push(text.slice(lastIndex, m.index));
                    parts.push(m[1] || '');
                    parts.push('<span class="mention">@' + m[2] + '</span>');
                    lastIndex = m.index + m[0].length;
                    if (m[0].length === 0) re.lastIndex++;
                }
                if (parts.length) {
                    parts.push(text.slice(lastIndex));
                    const span = document.createElement('span');
                    span.innerHTML = parts.join('');
                    node.parentNode.replaceChild(span, node);
                }
            });
        });
    },

    createPopup() {
        if (this.popup) return this.popup;
        const popup = document.createElement('div');
        popup.className = 'mention-popup';
        popup.style.display = 'none';
        document.body.appendChild(popup);
        this.popup = popup;
        return popup;
    },

    isPopupOpen() {
        return !!(this.popup && this.popup.style.display !== 'none');
    },

    getMentionKeyword(input) {
        const value = input.value;
        const pos = input.selectionStart;
        const before = value.substring(0, pos);
        // 匹配光标前未闭合的 @xxx（前面非单词字符或行首）
        const m = /(?:^|[^A-Za-z0-9_])@([^\s@]*)$/.exec(before);
        if (!m) return null;
        return m[1] || '';
    },

    openPopup(input, keyword) {
        this.popupInput = input;
        this.keyword = keyword || '';
        this.candidates = this.getMentionCandidates(this.keyword);
        const popup = this.createPopup();
        if (!this.candidates.length) {
            this.closePopup();
            return;
        }
        this.activeIndex = 0;
        this.renderPopup();
        const rect = input.getBoundingClientRect();
        const popupHeight = Math.min(this.candidates.length, 6) * 42 + 12;
        let top = rect.top - popupHeight - 8;
        if (top < 4) top = rect.bottom + 8;
        popup.style.left = Math.max(4, rect.left) + 'px';
        popup.style.top = top + 'px';
        popup.style.width = Math.max(220, Math.min(320, rect.width)) + 'px';
        popup.style.display = 'block';
    },

    renderPopup() {
        const popup = this.createPopup();
        const html = this.candidates.map((u, i) => {
            const nick = u.nickname || u.username || '';
            const uname = u.username || '';
            return '<div class="mention-item' + (i === this.activeIndex ? ' active' : '') + '" data-index="' + i + '">' +
                '<img src="' + UserManager.getAvatarUrl(u.avatar) + '" alt="" class="mention-avatar" onerror="this.style.display=\'none\'">' +
                '<span class="mention-name">' + Utils.escapeHtml(nick) + '</span>' +
                (uname && uname !== nick ? '<span class="mention-uname">@' + Utils.escapeHtml(uname) + '</span>' : '') +
                '<span class="mention-status ' + (u.status || '') + '"></span>' +
                '</div>';
        }).join('');
        popup.innerHTML = html;
        Array.prototype.forEach.call(popup.querySelectorAll('.mention-item'), (item) => {
            item.addEventListener('mousedown', (e) => {
                e.preventDefault();
                this.selectCandidate(parseInt(item.dataset.index, 10), this.popupInput);
            });
        });
    },

    selectCandidate(index, input) {
        const user = this.candidates[index];
        if (!user || !input) return;
        const name = user.nickname || user.username || '';
        const value = input.value;
        const pos = input.selectionStart;
        const before = value.substring(0, pos);
        const m = /(?:^|[^A-Za-z0-9_])@([^\s@]*)$/.exec(before);
        const start = m ? m.index + m[0].length - m[1].length - 1 : pos;
        const insert = '@' + name + ' ';
        input.value = value.substring(0, start) + insert + value.substring(pos);
        const newPos = start + insert.length;
        input.selectionStart = input.selectionEnd = newPos;
        input.focus();
        this.closePopup();
        this.suppressSendUntil = Date.now() + 150;
    },

    closePopup() {
        if (this.popup) {
            this.popup.style.display = 'none';
            this.popup.innerHTML = '';
        }
        this.popupInput = null;
    },

    onInputChange(input) {
        const keyword = this.getMentionKeyword(input);
        if (keyword !== null) {
            this.openPopup(input, keyword);
        } else {
            this.closePopup();
        }
    },

    onInputKeydown(e, input) {
        if (!this.isPopupOpen() || !this.candidates.length) return;
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            this.activeIndex = (this.activeIndex + 1) % this.candidates.length;
            this.renderPopup();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            this.activeIndex = (this.activeIndex - 1 + this.candidates.length) % this.candidates.length;
            this.renderPopup();
        } else if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault();
            this.selectCandidate(this.activeIndex, input);
        } else if (e.key === 'Escape') {
            e.preventDefault();
            this.closePopup();
        }
    },

    // 拦截发送：提及浮层打开或键盘收起拦截期内禁止发送
    shouldBlockSend() {
        return this.isPopupOpen() || Date.now() < this.suppressSendUntil;
    },

    // 头像 @TA 菜单（桌面右键 / 移动长按）

    // 绑定：桌面 contextmenu 右键弹出菜单；移动端长按 500ms 弹出菜单
    bindMentionMenu(el, user) {
        if (!el || !user || el.dataset.mentionMenuBound) return;
        el.dataset.mentionMenuBound = '1';
        if (!user.id && !user.username) return;

        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openMentionUserMenu(user, e.clientX, e.clientY);
        });

        let longPressTimer = null;
        const touchStart = (e) => {
            const touch = e.touches && e.touches[0];
            if (!touch) return;
            longPressTimer = setTimeout(() => {
                this.suppressClickUntil = Date.now() + 600; // 抑制长按后的 click，避免误触跳转
                this.openMentionUserMenu(user, touch.clientX, touch.clientY);
            }, 500);
        };
        const touchEnd = () => {
            if (longPressTimer) {
                clearTimeout(longPressTimer);
                longPressTimer = null;
            }
        };
        el.addEventListener('touchstart', touchStart, { passive: true });
        el.addEventListener('touchend', touchEnd);
        el.addEventListener('touchmove', touchEnd);
        el.addEventListener('touchcancel', touchEnd);
    },

    createUserMenu() {
        if (this.userMenu) return this.userMenu;
        const menu = document.createElement('div');
        menu.className = 'mention-user-menu';
        menu.style.display = 'none';
        document.body.appendChild(menu);
        this.userMenu = menu;
        return menu;
    },

    openMentionUserMenu(user, x, y) {
        if (!user) return;
        this.closeUserMenu();
        const menu = this.createUserMenu();
        const nick = user.nickname || user.username || '用户';
        menu.innerHTML =
            '<div class="mention-user-header">' +
                '<img src="' + UserManager.getAvatarUrl(user.avatar) + '" alt="" class="mention-user-avatar" onerror="this.style.display=\'none\'">' +
                '<span class="mention-user-nick">' + Utils.escapeHtml(nick) + '</span>' +
            '</div>' +
            '<div class="mention-user-item" data-action="at">' +
                '<i class="fas fa-at"></i><span>@TA</span>' +
            '</div>';
        const menuWidth = 190;
        const menuHeight = 112;
        menu.style.left = Math.max(4, Math.min(x, window.innerWidth - menuWidth - 4)) + 'px';
        menu.style.top = Math.max(4, Math.min(y, window.innerHeight - menuHeight - 4)) + 'px';
        menu.style.display = 'block';

        const atItem = menu.querySelector('[data-action="at"]');
        const doAt = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.insertMention(user);
            this.closeUserMenu();
        };
        atItem.addEventListener('mousedown', doAt);
        atItem.addEventListener('touchstart', doAt, { passive: false });
        atItem.addEventListener('touchend', (e) => e.preventDefault());

        // 菜单首次弹出时再注册全局关闭监听，避免常驻
        const registerClose = () => {
            if (this._userMenuDocHandler) return;
            this._userMenuDocHandler = (e) => {
                if (this.userMenu && this.userMenu.style.display !== 'none' && !this.userMenu.contains(e.target)) {
                    this.closeUserMenu();
                }
            };
            document.addEventListener('mousedown', this._userMenuDocHandler);
            document.addEventListener('touchstart', this._userMenuDocHandler, { passive: true });
        };
        setTimeout(registerClose, 0);
    },

    closeUserMenu() {
        if (this.userMenu) {
            this.userMenu.style.display = 'none';
            this.userMenu.innerHTML = '';
        }
        if (this._userMenuDocHandler) {
            document.removeEventListener('mousedown', this._userMenuDocHandler);
            document.removeEventListener('touchstart', this._userMenuDocHandler);
            this._userMenuDocHandler = null;
        }
    },

    insertMention(user) {
        if (!user) return;
        let input = document.getElementById('messageInput');
        try {
            if (UserManager.isPrivateMode()) {
                const pInput = document.getElementById('privateChatInput');
                if (pInput) input = pInput;
            }
        } catch (e) {}
        if (!input) return;
        const name = user.nickname || user.username || '';
        if (!name) return;
        const value = input.value;
        const pos = (input.selectionStart !== null && input.selectionStart !== undefined) ? input.selectionStart : value.length;
        let insert = '@' + name + ' ';
        if (pos > 0 && value.charAt(pos - 1) !== ' ' && value.charAt(pos - 1) !== '\n') {
            insert = ' ' + insert;
        }
        input.value = value.substring(0, pos) + insert + value.substring(pos);
        const newPos = pos + insert.length;
        input.selectionStart = input.selectionEnd = newPos;
        setTimeout(() => input.focus(), 50);
        this.openPopup(input, name);
    },

    // 初始化：绑定聊天室与私聊输入框
    setup() {
        const bind = (input) => {
            if (!input || input.dataset.mentionBound) return;
            input.dataset.mentionBound = '1';
            input.addEventListener('input', () => this.onInputChange(input));
            input.addEventListener('keydown', (e) => this.onInputKeydown(e, input));
            input.addEventListener('blur', () => {
                setTimeout(() => this.closePopup(), 150);
            });
        };
        bind(document.getElementById('messageInput'));
        bind(document.getElementById('privateChatInput'));
        document.addEventListener('click', (e) => {
            if (this.popup && !this.popup.contains(e.target)) {
                this.closePopup();
            }
        });
        // 长按头像后抑制随后的 click，避免误触跳转个人主页/私聊
        document.addEventListener('click', (e) => {
            if (Date.now() < this.suppressClickUntil) {
                e.stopPropagation();
                e.preventDefault();
            }
        }, true);
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ChatManager;
} else {
    window.ChatManager = ChatManager;
    window.MentionManager = MentionManager;
}

