const ChatManager = {
    
    currentRoom: 'general',

    
    messages: new Map(),
    
    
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

    
    privateMessages: new Map(),

    
    init() {
        
        this.loadAllMessages();
        
        
        this.setupWebSocketListeners();
        
        
        this.initMessageContextMenu();
        
        
        this.initRoomContextMenu();
        
        
        this.renderRoomList();
    },

    
    initMessageContextMenu() {
        const contextMenu = document.getElementById('messageContextMenu');
        const deleteMessageBtn = document.getElementById('deleteMessage');
        const recallMessageBtn = document.getElementById('recallMessage');
        
        if (!contextMenu || !deleteMessageBtn || !recallMessageBtn) {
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
                    if (message && message.sender.id === UserManager.getCurrentUser()?.id) {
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
                    if (message && message.sender.id === UserManager.getCurrentUser()?.id) {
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
    
    
    setupWebSocketListeners() {
        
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
        
        
        WebSocketManager.on('privateMessage', (messageData) => {
            this.handlePrivateMessage(messageData);
        });
        
        
        WebSocketManager.on('privateMessageSent', (messageData) => {
            const otherUserId = messageData.toUserId;
            const currentUser = UserManager.getCurrentUser();
            if (!currentUser) return;
            
            const sessionId = this.getPrivateSessionId(currentUser.id, otherUserId);
            const sessionMessages = this.privateMessages.get(sessionId);
            
            if (messageData.error) {
                if (window.UIManager) {
                    window.UIManager.showToast(messageData.error);
                }
                if (sessionMessages && sessionMessages.length > 0) {
                    const lastMessage = sessionMessages[sessionMessages.length - 1];
                    if (lastMessage.isOwn) {
                        lastMessage.sendStatus = 'failed';
                        this.privateMessages.set(sessionId, sessionMessages);
                    }
                }
            } else {
                if (sessionMessages && sessionMessages.length > 0) {
                    const lastMessage = sessionMessages[sessionMessages.length - 1];
                    if (lastMessage.isOwn) {
                        lastMessage.id = messageData.id;
                        lastMessage.sendStatus = 'sent';
                        this.privateMessages.set(sessionId, sessionMessages);
                    }
                }
            }
            
            const currentPrivateFriendId = UserManager?.getCurrentPrivateFriendId?.();
            if (currentPrivateFriendId === otherUserId) {
                this.renderPrivateMessagesToPage(otherUserId);
            }
        });
        
        
        WebSocketManager.on('friendsList', (data) => {
            if (UserManager) {
                UserManager.setFriends(data.friends || []);
                if (window.UIManager) {
                    UIManager.renderFriendsList();
                }
            }
        });
        
        
        WebSocketManager.on('friendRequest', (data) => {
            if (UserManager && data.friend) {
                UserManager.addFriendToList(data.friend);
                if (window.UIManager) {
                    UIManager.renderFriendsList();
                    UIManager.showToast(`${data.friend.nickname || data.friend.username} 添加你为好友`);
                }
            }
        });
        
        
        WebSocketManager.on('friendAdded', (data) => {
            if (UserManager && data.success && data.friend) {
                UserManager.addFriendToList(data.friend);
                if (window.UIManager) {
                    UIManager.renderFriendsList();
                    UIManager.showToast(`${data.friend.nickname || data.friend.username} 已添加你为好友`);
                }
            }
        });
        
        
        WebSocketManager.on('profileUpdated', (data) => {
            if (UserManager) {
                UserManager.handleProfileUpdate(data.user);
                if (window.UIManager) {
                    UIManager.renderOnlineUsers();
                    UIManager.renderFriendsList();
                    UIManager.updatePrivateChatStatus();
                    UIManager.updateUserInfo();
                }
            }
        });
    },

    
    loadAllMessages() {
        const allMessages = Storage.getAllMessages();
        
        
        for (const room in allMessages) {
            if (allMessages.hasOwnProperty(room)) {
                this.messages.set(room, allMessages[room]);
            }
        }
    },

    
    switchRoom(room) {
        
        WebSocketManager.leaveRoom(this.currentRoom);
        
        
        this.currentRoom = room;
        
        
        WebSocketManager.joinRoom(this.currentRoom);
        
        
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
        
        const currentPrivateFriendId = UserManager?.getCurrentPrivateFriendId?.();
        
        console.log('sendMessage:', { content, type, currentPrivateFriendId });
        
        if (currentPrivateFriendId) {
            this.sendPrivateMessage(currentPrivateFriendId, safeContent, type);
            return;
        }
        
        const message = {
            id: Utils.generateId(),
            room: this.currentRoom,
            content: safeContent,
            type: type,
            sender: UserManager.getCurrentUser(),
            timestamp: Date.now(),
            isOwn: true
        };
        
        this.addMessage(this.currentRoom, message);
        WebSocketManager.sendUserMessage(this.currentRoom, safeContent, type);
        this.clearInput();
    },

    
    sendPrivateMessage(toUserId, content, type = 'text') {
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) {
            console.error('sendPrivateMessage: 当前用户为空');
            if (window.UIManager) {
                UIManager.showToast('请先登录');
            }
            return;
        }
        
        const message = {
            id: Utils.generateId(),
            fromUserId: currentUser.id,
            toUserId: toUserId,
            content: content,
            type: type,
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
        
        this.addPrivateMessage(toUserId, message);
        WebSocketManager.sendPrivateMessage(toUserId, content, type);
        this.clearInput();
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

    
    handlePrivateMessage(messageData) {
        const message = {
            id: messageData.id,
            fromUserId: messageData.fromUserId,
            toUserId: messageData.toUserId,
            content: messageData.content,
            type: messageData.type,
            sender: messageData.sender,
            timestamp: messageData.timestamp,
            isOwn: messageData.fromUserId === UserManager.getCurrentUser()?.id
        };
        
        const otherUserId = message.isOwn ? messageData.toUserId : messageData.fromUserId;
        this.addPrivateMessage(otherUserId, message);
        
        if (!message.isOwn && UserManager) {
            UserManager.addPrivateMessage(otherUserId, message);
        }
    },

    
    renderPrivateMessages(friendId) {
        const messagesContainer = document.getElementById('messages');
        if (!messagesContainer) return;
        
        messagesContainer.innerHTML = '';
        
        const sessionId = this.getPrivateSessionId(UserManager.getCurrentUser()?.id, friendId);
        const messages = this.privateMessages.get(sessionId) || [];
        
        messages.forEach(message => {
            this.renderMessage(message, false);
        });
        
        this.scrollToBottom();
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
    
    
    addPrivateMessageToPage(otherUserId, message) {
        console.log('addPrivateMessageToPage:', { otherUserId, message: message?.content, currentPrivateFriendId: UserManager?.getCurrentPrivateFriendId?.() });
        
        const currentPrivateFriendId = UserManager?.getCurrentPrivateFriendId?.();
        if (currentPrivateFriendId !== otherUserId) {
            console.log('addPrivateMessageToPage: currentPrivateFriendId mismatch');
            return;
        }
        
        const messagesContainer = document.getElementById('privateChatMessages');
        console.log('addPrivateMessageToPage messagesContainer:', !!messagesContainer);
        
        if (!messagesContainer) return;
        
        console.log('addPrivateMessageToPage: calling renderMessage');
        this.renderMessage(message, true, messagesContainer);
        this.scrollPrivateChatToBottom();
        console.log('addPrivateMessageToPage: done');
    },

    
    addMessage(room, message) {
        
        const messageWithDefaults = {
            id: message.id || Utils.generateId(),
            room: room,
            content: message.content,
            type: message.type || 'text',
            sender: message.sender,
            timestamp: message.timestamp || Date.now(),
            isOwn: message.isOwn || false
        };
        
        
        let roomMessages = this.getMessages(room);
        
        
        // 基于 ID 去重
        const existIdx = roomMessages.findIndex(msg => msg.id === messageWithDefaults.id);
        if (existIdx >= 0) {
            roomMessages[existIdx] = messageWithDefaults;
            this.messages.set(room, roomMessages);
            if (room === this.currentRoom) {
                this.renderCurrentRoomMessages();
            }
            return;
        }
        
        // 基于内容组合去重
        const senderId = String(messageWithDefaults.sender?.id || '');
        const isDuplicate = roomMessages.some(msg => 
            String(msg.sender?.id || '') === senderId &&
            msg.content === messageWithDefaults.content &&
            Math.abs(msg.timestamp - messageWithDefaults.timestamp) < 5000
        );
        if (isDuplicate) {
            console.log('[聊天] 检测到重复消息，已跳过');
            return;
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
                this.showNotification(messageWithDefaults);
            }
        }
    },

    
    handleNewMessage(messageData) {
        
        const currentUserId = UserManager.getCurrentUser()?.id;
        const senderId = messageData.sender?.id;
        const message = {
            id: messageData.id,
            content: messageData.content,
            type: messageData.type,
            sender: messageData.sender,
            timestamp: messageData.timestamp,
            isOwn: String(senderId) === String(currentUserId)
        };

        // 如果是自己发送的消息，不重复处理（本地发送时已添加）
        if (message.isOwn) {
            return;
        }
        
        this.addMessage(messageData.room, message);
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
        try {
            const messagesContainer = container || document.getElementById('messages');
            if (!messagesContainer) return;
            
            
            const messageElement = document.createElement('div');
            messageElement.className = `message ${message.isOwn ? 'own' : ''} ${message.type}`;
            messageElement.dataset.messageId = message.id;
            
            
            let messageContent = '';
            
            switch (message.type) {
                case 'text':
                    messageContent = `<div class="message-text">${message.content}</div>`;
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
            const senderNickname = sender.nickname || sender.username || '未知用户';
            const senderAvatar = UserManager.getAvatarUrl(sender.avatar);
            const senderId = sender.id || sender.username || '';
            const isSystem = sender.avatar === 'system';

            const statusIndicator = message.isOwn && message.sendStatus ? `<span class="message-status ${message.sendStatus}">${message.sendStatus === 'sending' ? '发送中...' : message.sendStatus === 'sent' ? '已发送' : message.sendStatus === 'failed' ? '发送失败' : ''}</span>` : '';

            messageElement.innerHTML = `
                <img src="${senderAvatar}" alt="${senderNickname}" class="message-avatar" ${isSystem ? 'data-avatar="system"' : `data-author-id="${senderId}" title="查看个人主页" style="cursor:pointer"`} onerror="this.src='assets/images/lxh.png'">
                <div class="message-content">
                    <div class="message-header">
                        <span class="message-sender" ${isSystem ? '' : `data-author-id="${senderId}" style="cursor:pointer" title="查看个人主页"`}>${senderNickname}</span>
                        <span class="message-time">${Utils.formatTime(message.timestamp)}</span>
                        ${statusIndicator}
                    </div>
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
            }

            messagesContainer.appendChild(messageElement);
            
            if (animate) {
                messageElement.style.animation = 'none';
                setTimeout(() => {
                    messageElement.style.animation = 'messageSlideIn 0.3s ease-out';
                }, 10);
            }
        } catch (error) {
            console.error('renderMessage error:', error, message);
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
        
        const privateChatInput = document.getElementById('privateChatInput');
        if (privateChatInput) {
            privateChatInput.value = '';
        }
    },

    
    createRoom(name, description, password = null) {
        
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) {
            console.error('创建房间失败：用户未登录');
            alert('请先登录后再创建房间');
            return null;
        }
        
        
        WebSocketManager.sendCreateRoom(name, description, password);
        
        return 'pending';
    },

    
    renderRoomList() {
        const roomsList = document.getElementById('rooms');
        if (!roomsList) return;
        
        
        const generalRoom = roomsList.querySelector('[data-room="general"]');
        roomsList.innerHTML = '';
        if (generalRoom) {
            roomsList.appendChild(generalRoom);
        }
        
        
        this.rooms.forEach((room, roomId) => {
            if (roomId !== 'general') {
                const roomItem = document.createElement('li');
                roomItem.className = `room-item ${this.currentRoom === roomId ? 'active' : ''}`;
                roomItem.dataset.room = roomId;
                roomItem.innerHTML = `
                    <i class="fas fa-comments"></i>
                    <span>${room.name}</span>
                    <span class="room-count">${room.users.size}</span>
                `;
                roomsList.appendChild(roomItem);
            }
        });
        
        
        this.setupRoomSwitchListeners();
    },

    
    setupRoomSwitchListeners() {
        const roomItems = document.querySelectorAll('.room-item');
        roomItems.forEach(item => {
            item.addEventListener('click', () => {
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
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('chat', { room: roomId });
                } else {
                    this.switchRoom(roomId);
                }
            });
        });
    },

    
    updateCurrentRoomName() {
        const roomNameElement = document.getElementById('currentRoomName');
        if (roomNameElement) {
            const room = this.rooms.get(this.currentRoom);
            roomNameElement.textContent = room ? room.name : '默认房间';
        }
    },

    
    showNotification(message) {
        const settings = Storage.getSettings();
        
        
        if (settings.notificationSound) {
            Utils.playNotificationSound();
        }
        
        
        if (settings.desktopNotification) {
            Utils.showDesktopNotification(
                `${message.sender.nickname} 发来消息`,
                message.content
            );
        }
        
        
            if (settings.messagePreview) {
                document.title = `(${message.sender.nickname}) ${message.content.substring(0, 20)}... - 罗小黑聊天室`;
                
                // 3 秒后恢复原标题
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
                if (!this.rooms.has(room.name)) {
                    this.rooms.set(room.name, {
                        id: room.name,
                        name: room.displayName || room.name,
                        description: '',
                        password: null,
                        createdBy: 'system',
                        createdAt: Date.now(),
                        users: new Set(),
                        userCount: room.userCount || 0
                    });
                } else {
                    const existingRoom = this.rooms.get(room.name);
                    existingRoom.userCount = room.userCount || 0;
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
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ChatManager;
} else {
    window.ChatManager = ChatManager;
}
