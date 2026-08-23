const ChatManager = {
    
    currentRoom: 'general',

    
    messages: new Map(),
    
    
    privateMessages: new Map(),
    
    // 引用（回复）状态：public 公共聊天 / private 私聊
    quoteTargets: {
        public: null,
        private: null
    },
    
    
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
        
        // 引用条关闭按钮
        const quoteBarCloseBtn = document.getElementById('quoteBarClose');
        if (quoteBarCloseBtn) {
            quoteBarCloseBtn.addEventListener('click', () => { this.clearQuote('public'); });
        }
        const privateQuoteBarCloseBtn = document.getElementById('privateQuoteBarClose');
        if (privateQuoteBarCloseBtn) {
            privateQuoteBarCloseBtn.addEventListener('click', () => { this.clearQuote('private'); });
        }
    },

    
    initMessageContextMenu() {
        const contextMenu = document.getElementById('messageContextMenu');
        const quoteMessageBtn = document.getElementById('quoteMessage');
        const copyMessageBtn = document.getElementById('copyMessage');
        const deleteMessageBtn = document.getElementById('deleteMessage');
        const recallMessageBtn = document.getElementById('recallMessage');
        
        if (!contextMenu || !quoteMessageBtn || !copyMessageBtn || !deleteMessageBtn || !recallMessageBtn) {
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
                // 删除/撤回仅公共房间中自己的消息可用；复制消息所有消息均可用（私聊只显示复制）
                const isOwn = !!(message && message.sender && message.sender.id === (UserManager.getCurrentUser() || {}).id);
                const isPrivateMsg = !!(message && this.isPrivateMessage(message.id));
                const showManage = isOwn && !isPrivateMsg;
                deleteMessageBtn.style.display = showManage ? '' : 'none';
                recallMessageBtn.style.display = showManage ? '' : 'none';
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
        
        quoteMessageBtn.addEventListener('click', () => {
            if (selectedMessage) {
                const mode = this.isPrivateMessage(selectedMessage.id) ? 'private' : 'public';
                this.setQuote(mode, selectedMessage);
                closeContextMenu();
            }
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
    },
    
    // 设置引用（回复）目标并显示输入区引用条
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
    
    // 清除引用
    clearQuote(mode) {
        this.quoteTargets[mode] = null;
        this.updateQuoteBar(mode);
    },
    
    // 更新输入区上方的引用预览条
    updateQuoteBar(mode) {
        const target = this.quoteTargets[mode];
        const bar = document.getElementById(mode === 'public' ? 'quoteBar' : 'privateQuoteBar');
        const textEl = document.getElementById(mode === 'public' ? 'quoteBarText' : 'privateQuoteBarText');
        if (!bar || !textEl) return;
        if (!target) {
            bar.style.display = 'none';
            return;
        }
        let content = String(target.content || '').replace(/<[^>]*>/g, '');
        const tmp = document.createElement('div');
        tmp.innerHTML = content;
        content = tmp.textContent || tmp.innerText || '';
        content = content || '[非文本消息]';
        if (content.length > 40) content = content.substring(0, 40) + '…';
        textEl.textContent = target.senderName + '：' + content;
        bar.style.display = 'flex';
    },
    
    // 生成消息内的引用块 HTML（微信/QQ 风格）
    buildQuoteHtml(replyTo) {
        if (!replyTo) return '';
        const name = String(replyTo.senderName || '').replace(/<[^>]*>/g, '');
        let text = String(replyTo.content || '').replace(/<[^>]*>/g, '');
        if (!text) text = '[非文本消息]';
        if (text.length > 60) text = text.substring(0, 60) + '…';
        return `<div class="message-quote"><span class="message-quote-name">${name}</span><span class="message-quote-content">${text}</span></div>`;
    },
    
    
    // 提取消息的纯文本用于复制
    getMessageCopyText(message) {
        if (!message) return '';
        const content = message.content || '';
        switch (message.type) {
            case 'text':
            case 'system':
                return content;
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
        });
        
        // 连接建立后拉取最近历史，同步多端消息
        WebSocketManager.on('open', () => {
            if (this.currentRoom && typeof WebSocketManager.sendGetHistory === 'function') {
                WebSocketManager.sendGetHistory(this.currentRoom, 100);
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
        
        const oldRoom = this.currentRoom;
        WebSocketManager.leaveRoom(this.currentRoom);

        
        if (window.PluginManager && oldRoom && oldRoom !== room) {
            window.PluginManager.uninstallRoomPlugins(oldRoom);
        }

        
        this.currentRoom = room;

        
        WebSocketManager.joinRoom(this.currentRoom);

        
        // 请求服务器拉取最近 100 条历史
        if (typeof WebSocketManager.sendGetHistory === 'function') {
            WebSocketManager.sendGetHistory(this.currentRoom, 100);
        }

        
        this.loadRoomMessages(room);
        this.renderMessages(room);

        
        this.updateCurrentRoomName();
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
        
        // 发送后清除引用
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
            isOwn: message.isOwn || false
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
        
        this.handleSystemMessage({
            room: userData.room,
            content: `${userData.user.nickname} 加入了聊天室`,
            timestamp: Date.now()
        });
        
        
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

    
    renderMessage(message, animate = true, container = null) {
        const messagesContainer = container || document.getElementById('messages');
        if (!messagesContainer) return;
        
        const quoteHtml = this.buildQuoteHtml(message.replyTo);
        
        const messageElement = document.createElement('div');
        messageElement.className = `message ${message.isOwn ? 'own' : ''} ${message.type}`;
        messageElement.dataset.messageId = message.id; 
        
        
        let messageContent = '';
        
        switch (message.type) {
            case 'text':
                var _stickerMatch = message.content.trim().match(/^\[([^\[\]]+)\]$/);
                var _isStickerOnly = _stickerMatch && window.EmojiSystem && EmojiSystem.getStickerUrl(_stickerMatch[1]);
                if (_isStickerOnly) {
                    messageContent = `<div class="message-text sticker-only">${EmojiSystem.parseEscapedText(message.content)}</div>`;
                } else {
                    messageContent = `<div class="message-text">${window.EmojiSystem ? EmojiSystem.parseEscapedText(message.content) : message.content}</div>`;
                }
                break;
            case 'image':
                messageContent = `<img src="${message.content}" alt="图片消息" class="message-image" onclick="window.open(this.src, '_blank')">`;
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
        const isSystem = sender.avatar === 'system';
        const senderId = sender.id || sender.username || '';

        messageElement.innerHTML = `
            <img src="${UserManager.getAvatarUrl(sender.avatar)}" alt="${sender.nickname || ''}" class="message-avatar" ${isSystem ? 'data-avatar="system"' : `data-author-id="${senderId}" title="查看个人主页" style="cursor:pointer"`}>
            <div class="message-content">
                <div class="message-header">
                    <span class="message-sender" ${isSystem ? '' : `data-author-id="${senderId}" style="cursor:pointer" title="查看个人主页"`}>${sender.nickname || ''}</span>${sender.title ? Utils.renderTitleBadge(sender.title) : ''}
                    <span class="message-time">${Utils.formatTime(message.timestamp)}</span>
                </div>
                ${quoteHtml}
                ${messageContent}
            </div>
        `;

        // 点击消息头像/昵称跳转到作者个人主页
        if (!isSystem && senderId) {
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

        // 消息 DOM 与消息数组（1000 条）同步裁剪，避免常驻房间时 DOM 无限增长
        while (messagesContainer.children.length > 1000) {
            const oldest = messagesContainer.firstElementChild;
            if (oldest) oldest.remove(); else break;
        }
        
        if (animate) {
            messageElement.style.animation = 'none';
            setTimeout(() => {
                messageElement.style.animation = 'messageSlideIn 0.3s ease-out';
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
        if (message) {
            
            const now = Date.now();
            const messageAge = now - message.timestamp;
            const recallTimeLimit = 2 * 60 * 1000; // 2分钟
            
            if (messageAge <= recallTimeLimit) {
                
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
                    content: `${message.sender.nickname} 撤回了一条消息`,
                    timestamp: now
                });
                
                
                if (message.room === this.currentRoom) {
                    this.renderCurrentRoomMessages();
                }
            } else {
                UIManager.showError('消息已超过撤回时间限制（2分钟）');
            }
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
        
        // 发送后清除私聊引用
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
                isOwn: String(msg.sender?.id) === String(currentUserId)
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
        
        serverMessages.forEach(sm => {
            const smKey = `${String(sm.sender?.id || '')}|${sm.content}|${Math.floor((sm.timestamp || 0) / 5000)}`;
            if (!existingIds.has(sm.id) && !existingKeys.has(smKey)) {
                roomMessages.push(sm);
                existingIds.add(sm.id);
                existingKeys.add(smKey);
                addedCount++;
            }
        });
        
        if (addedCount === 0) return;
        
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

    // 收集在线用户与好友作为提及候选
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

    // 判断消息是否 @ 提及了当前用户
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

    // 高亮消息内容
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

    // 提取光标前的 @ 提及关键字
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

        // 桌面端右键
        el.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openMentionUserMenu(user, e.clientX, e.clientY);
        });

        // 移动端长按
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

    // 弹出头像 @TA 菜单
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

    // 向昵称输入框插入 @提及文本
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
        // 重新打开浮层，高亮刚选中的用户名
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
        // 点击浮层外部区域时关闭浮层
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
