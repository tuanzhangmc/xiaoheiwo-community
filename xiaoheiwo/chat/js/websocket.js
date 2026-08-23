const WebSocketManager = {
    
    STATUS: {
        CONNECTING: 'connecting',
        OPEN: 'open',
        CLOSING: 'closing',
        CLOSED: 'closed',
        RECONNECTING: 'reconnecting'
    },

    
    MESSAGE_TYPES: {
        
        SYSTEM: 'system',
        
        USER_MESSAGE: 'user_message',
        
        JOIN_ROOM: 'join_room',
        
        LEAVE_ROOM: 'leave_room',
        
        ONLINE_USERS: 'online_users',
        
        USER_JOIN: 'user_join',
        
        USER_LEAVE: 'user_leave',
        
        USER_STATUS_UPDATE: 'user_status_update',
        
        PING: 'ping',
        
        PONG: 'pong',
        
        REGISTER: 'register',
        
        REGISTER_RESULT: 'register_result',
        
        LOGIN: 'login',
        
        LOGIN_RESULT: 'login_result',
        
        CREATE_ROOM: 'create_room',
        
        CREATE_ROOM_RESULT: 'create_room_result',
        
        DELETE_ROOM: 'delete_room',
        
        DELETE_ROOM_RESULT: 'delete_room_result',
        
        ROOM_CREATED: 'room_created',
        
        ROOM_DELETED: 'room_deleted',
        
        GET_HISTORY: 'get_history',
        
        HISTORY_MESSAGES: 'history_messages',
        
        ROOM_LIST: 'room_list',
        
        ROOM_COUNTS: 'room_counts',
        
        UPDATE_PROFILE: 'update_profile',
        
        PROFILE_UPDATED: 'profile_updated',
        
        GET_USER_INFO: 'get_user_info',
        
        USER_INFO: 'user_info',
        
        GET_USER_ACTIVITY: 'get_user_activity',
        
        USER_ACTIVITY: 'user_activity',
        
        ADD_FRIEND: 'add_friend',
        
        FRIEND_ADDED: 'friend_added',
        
        REMOVE_FRIEND: 'remove_friend',
        
        FRIEND_REMOVED: 'friend_removed',
        
        GET_FRIENDS: 'get_friends',
        
        FRIENDS_LIST: 'friends_list',
        
        FRIEND_REQUEST: 'friend_request',
        
        PRIVATE_MESSAGE: 'private_message',
        
        PRIVATE_MESSAGE_SENT: 'private_message_sent',
        
        GET_PRIVATE_HISTORY: 'get_private_history',
        
        PRIVATE_HISTORY: 'private_history',
        
        ANNOUNCEMENT: 'announcement',
        
        MESSAGE_DELETED: 'message_deleted',
        
        ADMIN_GET_STATS: 'admin_get_stats',
        
        ADMIN_STATS: 'admin_stats',
        
        ADMIN_GET_USERS: 'admin_get_users',
        
        ADMIN_USERS: 'admin_users',
        
        ADMIN_BAN_USER: 'admin_ban_user',
        
        ADMIN_BAN_USER_RESULT: 'admin_ban_user_result',
        
        ADMIN_UNBAN_USER: 'admin_unban_user',
        
        ADMIN_UNBAN_USER_RESULT: 'admin_unban_user_result',
        
        ADMIN_DELETE_USER: 'admin_delete_user',
        
        ADMIN_DELETE_USER_RESULT: 'admin_delete_user_result',
        
        ADMIN_SET_ADMIN: 'admin_set_admin',
        
        ADMIN_SET_ADMIN_RESULT: 'admin_set_admin_result',
        
        ADMIN_GET_ROOMS: 'admin_get_rooms',
        
        ADMIN_ROOMS: 'admin_rooms',
        
        ADMIN_DELETE_ROOM: 'admin_delete_room',
        
        ADMIN_DELETE_ROOM_RESULT: 'admin_delete_room_result',
        
        ADMIN_CREATE_ROOM: 'admin_create_room',
        
        ADMIN_CREATE_ROOM_RESULT: 'admin_create_room_result',
        
        ADMIN_SEND_ANNOUNCEMENT: 'admin_send_announcement',
        
        ADMIN_ANNOUNCEMENT_RESULT: 'admin_announcement_result',
        
        ADMIN_GET_MESSAGES: 'admin_get_messages',
        
        ADMIN_MESSAGES: 'admin_messages',
        
        ADMIN_DELETE_MESSAGE: 'admin_delete_message',
        
        ADMIN_DELETE_MESSAGE_RESULT: 'admin_delete_message_result',
        
        SEND_VERIFICATION_CODE: 'send_verification_code',
        
        VERIFICATION_CODE_RESULT: 'verification_code_result',
        
        LOGIN_WITH_EMAIL: 'login_with_email',
        
        REGISTER_WITH_EMAIL: 'register_with_email',
        
        RESET_PASSWORD: 'reset_password',
        
        RESET_PASSWORD_RESULT: 'reset_password_result'
    },

    
    ws: null,

    
    status: null,

    
    url: null,

    
    reconnectAttempts: 0,

    
    maxReconnectAttempts: 5,

    
    reconnectInterval: 3000,

    
    heartbeatInterval: 30000,

    
    heartbeatTimer: null,

    
    reconnectTimer: null,

    
    eventListeners: new Map(),

    
    init(url) {
        this.url = url;
        this.status = this.STATUS.CLOSED;
    },

    
    connect() {
        
        if (!Utils.isWebSocketSupported()) {
            console.warn('浏览器不支持WebSocket，将使用模拟模式');
            this.status = this.STATUS.OPEN;
            this.emit('open');
            return;
        }

        
        if (this.status === this.STATUS.OPEN || this.status === this.STATUS.CONNECTING) {
            return;
        }

        // 手动发起连接：清除手动关闭标记（允许重连）
        this.manuallyClosed = false;
        this.tryConnect();
    },
    
    
    tryConnect() {
        try {
            
            this.status = this.STATUS.CONNECTING;
            this.ws = new WebSocket(this.url);

            
            this.ws.onopen = this.handleOpen.bind(this);
            this.ws.onmessage = this.handleMessage.bind(this);
            this.ws.onclose = this.handleClose.bind(this);
            this.ws.onerror = this.handleError.bind(this);
        } catch (error) {
            console.error('WebSocket连接失败，将使用浏览器模拟模式:', error);
            
            this.useMockWebSocket();
        }
    },

    
    disconnect() {
        // 手动关闭：置标志防止 close 事件触发自动重连
        this.manuallyClosed = true;
        this.clearTimers();
        this._pendingQueue = [];
        if (this.ws && this.status !== this.STATUS.CLOSED) {
            this.ws.onclose = null;
            try { this.ws.close(); } catch (e) {}
            this.status = this.STATUS.CLOSED;
        }
    },

    
    send(message) {
        
        if (this.status !== this.STATUS.OPEN) {
            if (this.status === this.STATUS.CONNECTING || this.status === this.STATUS.RECONNECTING) {
                // 连接中：暂存消息，连接建立后自动补发，避免静默丢失
                if (!this._pendingQueue) this._pendingQueue = [];
                this._pendingQueue.push(message);
            } else {
                console.warn('WebSocket连接未打开，无法发送消息');
            }
            return;
        }

        try {
            
            this.ws.send(JSON.stringify(message));
        } catch (error) {
            console.error('发送WebSocket消息失败:', error);
        }
    },

    
    sendUserMessage(room, content, type = 'text', messageId = null, replyTo = null) {
        const message = {
            type: this.MESSAGE_TYPES.USER_MESSAGE,
            data: {
                id: messageId,
                room: room,
                content: content,
                type: type,
                replyTo: replyTo || undefined,
                sender: UserManager.getCurrentUser(),
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    joinRoom(room) {
        const message = {
            type: this.MESSAGE_TYPES.JOIN_ROOM,
            data: {
                room: room,
                user: UserManager.getCurrentUser(),
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    leaveRoom(room) {
        const message = {
            type: this.MESSAGE_TYPES.LEAVE_ROOM,
            data: {
                room: room,
                user: UserManager.getCurrentUser(),
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    sendRegister(username, password, avatar) {
        const message = {
            type: this.MESSAGE_TYPES.REGISTER,
            data: {
                username: username,
                password: password,
                avatar: avatar,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendLogin(username, password) {
        const message = {
            type: this.MESSAGE_TYPES.LOGIN,
            data: {
                username: username,
                password: password,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendLoginWithEmail(email, code) {
        const message = {
            type: this.MESSAGE_TYPES.LOGIN_WITH_EMAIL,
            data: {
                email: email,
                code: code,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendVerificationCode(email, type) {
        const message = {
            type: this.MESSAGE_TYPES.SEND_VERIFICATION_CODE,
            data: {
                email: email,
                type: type,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendRegisterWithEmail(username, password, email, code, avatar) {
        const message = {
            type: this.MESSAGE_TYPES.REGISTER_WITH_EMAIL,
            data: {
                username: username,
                password: password,
                email: email,
                code: code,
                avatar: avatar,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendResetPassword(email, code, newPassword) {
        const message = {
            type: this.MESSAGE_TYPES.RESET_PASSWORD,
            data: {
                email: email,
                code: code,
                newPassword: newPassword,
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    
    sendCreateRoom(name, description, password = null, permanent = false) {
        const message = {
            type: this.MESSAGE_TYPES.CREATE_ROOM,
            data: {
                name: name,
                description: description,
                password: password,
                permanent: permanent,
                timestamp: Date.now()
            }
        };

        this.send(message);
    },

    
    sendGetRoomList() {
        const message = {
            type: 'get_room_list',
            data: { timestamp: Date.now() }
        };
        this.send(message);
    },

    
    sendDeleteRoom(roomId) {
        const message = {
            type: this.MESSAGE_TYPES.DELETE_ROOM,
            data: {
                roomId: roomId,
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    sendGetHistory(roomId, limit = 50) {
        const message = {
            type: this.MESSAGE_TYPES.GET_HISTORY,
            data: {
                roomId: roomId,
                limit: limit,
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    sendUpdateProfile(profile) {
        const message = {
            type: this.MESSAGE_TYPES.UPDATE_PROFILE,
            data: profile
        };
        this.send(message);
    },

    
    sendGetUserInfo(identifier) {
        const message = {
            type: this.MESSAGE_TYPES.GET_USER_INFO,
            data: { identifier }
        };
        this.send(message);
    },

    
    sendAddFriend(identifier) {
        const message = {
            type: this.MESSAGE_TYPES.ADD_FRIEND,
            data: { identifier }
        };
        this.ensureSend(message);
    },

    
    sendRemoveFriend(friendId) {
        const message = {
            type: this.MESSAGE_TYPES.REMOVE_FRIEND,
            data: { friendId }
        };
        this.ensureSend(message);
    },

    
    sendGetFriends() {
        const message = {
            type: this.MESSAGE_TYPES.GET_FRIENDS,
            data: {}
        };
        this.ensureSend(message);
    },

    
    sendPrivateMessage(toUserId, content, type = 'text', replyTo = null) {
        const message = {
            type: this.MESSAGE_TYPES.PRIVATE_MESSAGE,
            data: {
                id: Utils.generateId(),
                toUserId,
                content,
                type,
                replyTo: replyTo || undefined,
                sender: UserManager.getCurrentUser(),
                timestamp: Date.now()
            }
        };
        this.ensureSend(message);
    },

    
    sendGetPrivateHistory(friendId, limit = 50) {
        const message = {
            type: this.MESSAGE_TYPES.GET_PRIVATE_HISTORY,
            data: { friendId, limit }
        };
        this.send(message);
    },

    // 管理员方法

    
    ensureSend(message) {
        if (this.isConnected()) {
            this.send(message);
        } else if (this.getStatus() === this.STATUS.CONNECTING) {
            this.once('open', () => {
                this.send(message);
            });
        } else {
            this.connect();
            this.once('open', () => {
                this.send(message);
            });
        }
    },

    
    adminGetStats() {
        this.ensureSend({ type: this.MESSAGE_TYPES.ADMIN_GET_STATS });
    },

    
    adminGetUsers() {
        this.ensureSend({ type: this.MESSAGE_TYPES.ADMIN_GET_USERS });
    },

    
    adminBanUser(userId, reason = '违规操作') {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_BAN_USER,
            data: { userId, reason }
        });
    },

    
    adminUnbanUser(userId) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_UNBAN_USER,
            data: { userId }
        });
    },

    
    adminDeleteUser(userId) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_DELETE_USER,
            data: { userId }
        });
    },

    
    adminSetAdmin(userId, isAdmin) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_SET_ADMIN,
            data: { userId, isAdmin }
        });
    },

    
    adminSetSuperAdmin(userId, isSuperAdmin) {
        this.ensureSend({
            type: 'admin_set_super_admin',
            data: { userId, isSuperAdmin }
        });
    },

    
    adminGetRooms() {
        this.ensureSend({ type: this.MESSAGE_TYPES.ADMIN_GET_ROOMS });
    },

    
    adminDeleteRoom(roomId) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_DELETE_ROOM,
            data: { roomId }
        });
    },

    
    adminCreateRoom(data) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_CREATE_ROOM,
            data: data
        });
    },

    
    adminSendAnnouncement(content, target = 'all', roomId = null) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_SEND_ANNOUNCEMENT,
            data: { content, target, roomId }
        });
    },

    
    adminGetMessages(roomId = 'general', limit = 100) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_GET_MESSAGES,
            data: { roomId, limit }
        });
    },

    
    adminDeleteMessage(roomId, messageId) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_DELETE_MESSAGE,
            data: { roomId, messageId }
        });
    },

    
    sendPing() {
        const message = {
            type: this.MESSAGE_TYPES.PING,
            data: {
                timestamp: Date.now()
            }
        };
        
        this.send(message);
    },

    
    handleOpen(event) {
        console.log('WebSocket连接已打开');
        this.status = this.STATUS.OPEN;
        // 连接成功，清零重连次数
        this.reconnectAttempts = 0;
        
        this.startHeartbeat();
        
        this.emit('open', event);
        // 补发暂存消息
        if (this._pendingQueue && this._pendingQueue.length) {
            const queue = this._pendingQueue;
            this._pendingQueue = [];
            for (const m of queue) this.send(m);
        }
    },

    
    handleMessage(event) {
        try {
            
            const message = JSON.parse(event.data);
            
            
            switch (message.type) {
                case this.MESSAGE_TYPES.PONG:
                    
                    break;
                case this.MESSAGE_TYPES.ONLINE_USERS:
                    
                    this.emit('onlineUsers', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_JOIN:
                    
                    this.emit('userJoin', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_LEAVE:
                    
                    this.emit('userLeave', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_STATUS_UPDATE:
                    
                    this.emit('userStatusUpdate', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_MESSAGE:
                    
                    this.emit('message', message.data);
                    break;
                case this.MESSAGE_TYPES.SYSTEM:
                    
                    this.emit('systemMessage', message.data);
                    break;
                case this.MESSAGE_TYPES.REGISTER_RESULT:
                    
                    this.emit('registerResult', message.data);
                    break;
                case this.MESSAGE_TYPES.LOGIN_RESULT:
                    
                    this.emit('loginResult', message.data);
                    break;
                case this.MESSAGE_TYPES.VERIFICATION_CODE_RESULT:
                    
                    this.emit('verificationCodeResult', message.data);
                    break;
                case this.MESSAGE_TYPES.RESET_PASSWORD_RESULT:
                    
                    this.emit('resetPasswordResult', message.data);
                    break;
                case this.MESSAGE_TYPES.CREATE_ROOM_RESULT:
                    
                    this.emit('createRoomResult', message.data);
                    break;
                case this.MESSAGE_TYPES.DELETE_ROOM_RESULT:
                    
                    this.emit('deleteRoomResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ROOM_CREATED:
                    
                    this.emit('roomCreated', message.data);
                    break;
                case this.MESSAGE_TYPES.ROOM_DELETED:
                    
                    this.emit('roomDeleted', message.data);
                    break;
                case this.MESSAGE_TYPES.HISTORY_MESSAGES:
                    
                    this.emit('historyMessages', message.data);
                    break;
                case this.MESSAGE_TYPES.ROOM_LIST:
                    
                    this.emit('roomList', message.data);
                    break;
                case this.MESSAGE_TYPES.ROOM_COUNTS:
                    
                    this.emit('roomCounts', message.data);
                    break;
                case this.MESSAGE_TYPES.PROFILE_UPDATED:
                    
                    this.emit('profileUpdated', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_INFO:
                    
                    this.emit('userInfo', message.data);
                    break;
                case this.MESSAGE_TYPES.USER_ACTIVITY:
                    
                    this.emit('userActivity', message.data);
                    break;
                case this.MESSAGE_TYPES.FRIEND_ADDED:
                    
                    this.emit('friendAdded', message.data);
                    break;
                case this.MESSAGE_TYPES.FRIEND_REMOVED:
                    
                    this.emit('friendRemoved', message.data);
                    break;
                case this.MESSAGE_TYPES.FRIENDS_LIST:
                    
                    this.emit('friendsList', message.data);
                    break;
                case this.MESSAGE_TYPES.FRIEND_REQUEST:
                    
                    this.emit('friendRequest', message.data);
                    break;
                case this.MESSAGE_TYPES.PRIVATE_MESSAGE:
                    
                    this.emit('privateMessage', message.data);
                    break;
                case this.MESSAGE_TYPES.PRIVATE_MESSAGE_SENT:
                    
                    this.emit('privateMessageSent', message.data);
                    break;
                case this.MESSAGE_TYPES.PRIVATE_HISTORY:
                    
                    this.emit('privateHistory', message.data);
                    break;
                case this.MESSAGE_TYPES.ANNOUNCEMENT:
                    
                    this.emit('announcement', message.data);
                    break;
                case this.MESSAGE_TYPES.MESSAGE_DELETED:
                    
                    this.emit('messageDeleted', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_STATS:
                    
                    this.emit('adminStats', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_USERS:
                    
                    this.emit('adminUsers', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_BAN_USER_RESULT:
                    
                    this.emit('adminBanUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_UNBAN_USER_RESULT:
                    
                    this.emit('adminUnbanUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_DELETE_USER_RESULT:
                    
                    this.emit('adminDeleteUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_SET_ADMIN_RESULT:
                    
                    this.emit('adminSetAdminResult', message.data);
                    break;
                case 'admin_set_super_admin_result':
                    
                    this.emit('adminSetSuperAdminResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_ROOMS:
                    
                    this.emit('adminRooms', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_DELETE_ROOM_RESULT:
                    
                    this.emit('adminDeleteRoomResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_CREATE_ROOM_RESULT:
                    
                    this.emit('adminCreateRoomResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_ANNOUNCEMENT_RESULT:
                    
                    this.emit('adminAnnouncementResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_MESSAGES:
                    
                    this.emit('adminMessages', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_DELETE_MESSAGE_RESULT:
                    
                    this.emit('adminDeleteMessageResult', message.data);
                    break;
                case 'avatar_upload_result':
                    
                    this.emit('avatar_upload_result', message);
                    break;
                case 'title_granted':
                    
                    this.emit('title_granted', message.data);
                    break;
                case 'room_plugins':
                    
                    this.emit('room_plugins', message.data);
                    break;
                case 'set_room_plugins_result':
                    
                    this.emit('set_room_plugins_result', message.data);
                    break;
                case 'room_plugins_updated':
                    
                    this.emit('room_plugins_updated', message.data);
                    break;
                // 论坛（默认房间2）消息分发
                case 'forum_data':
                    
                    this.emit('forum_data', message.data);
                    break;
                case 'forum_board_threads':
                    
                    this.emit('forum_board_threads', message.data);
                    break;
                case 'forum_thread':
                    
                    this.emit('forum_thread', message.data);
                    break;
                case 'forum_thread_created':
                    
                    this.emit('forum_thread_created', message.data);
                    break;
                case 'forum_post_created':
                    
                    this.emit('forum_post_created', message.data);
                    break;
                case 'forum_thread_liked':
                    
                    this.emit('forum_thread_liked', message.data);
                    break;
                case 'forum_post_liked':
                    
                    this.emit('forum_post_liked', message.data);
                    break;
                case 'forum_thread_deleted':
                    
                    this.emit('forum_thread_deleted', message.data);
                    break;
                case 'forum_post_deleted':
                    
                    this.emit('forum_post_deleted', message.data);
                    break;
                case 'forum_thread_pinned':
                    
                    this.emit('forum_thread_pinned', message.data);
                    break;
                case 'forum_thread_essenced':
                    
                    this.emit('forum_thread_essenced', message.data);
                    break;
                case 'forum_search_result':
                    
                    this.emit('forum_search_result', message.data);
                    break;
                case 'forum_thread_views':
                    
                    this.emit('forum_thread_views', message.data);
                    break;
                case 'forum_error':
                    
                    this.emit('forum_error', message.data);
                    break;
                // 动态时间线
                case 'timeline':
                    this.emit('timeline', message.data);
                    break;
                case 'note_created':
                    this.emit('note_created', message.data);
                    break;
                case 'new_note':
                    this.emit('new_note', message.data);
                    break;
                case 'note_reacted':
                    this.emit('note_reacted', message.data);
                    break;
                case 'note_reaction_update':
                    this.emit('note_reaction_update', message.data);
                    break;
                case 'note_error':
                    this.emit('note_error', message.data);
                    break;
                case 'note_detail':
                    this.emit('note_detail', message.data);
                    break;
                case 'thread_reacted':
                    this.emit('thread_reacted', message.data);
                    break;
                case 'post_reacted':
                    this.emit('post_reacted', message.data);
                    break;
                case 'forum_thread_locked':
                    this.emit('forum_thread_locked', message.data);
                    break;
                // 关注系统
                case 'follow_result':
                    this.emit('follow_result', message.data);
                    break;
                case 'unfollow_result':
                    this.emit('unfollow_result', message.data);
                    break;
                case 'check_follow_result':
                    this.emit('check_follow_result', message.data);
                    break;
                case 'follow_stats':
                    this.emit('follow_stats', message.data);
                    break;
                case 'following_list':
                    this.emit('following_list', message.data);
                    break;
                case 'followers_list':
                    this.emit('followers_list', message.data);
                    break;
                case 'new_follower':
                    this.emit('new_follower', message.data);
                    break;
                case 'forum_user_threads':
                    this.emit('forum_user_threads', message.data);
                    break;
                case 'update_username_result':
                    this.emit('update_username_result', message.data);
                    break;
                default:
                    
                    this.emit('unknownMessage', message);
                    break;
            }
        } catch (error) {
            console.error('解析WebSocket消息失败:', error);
        }
    },

    
    handleClose(event) {
        // 关闭时不重连
        if (this.manuallyClosed) {
            this.status = this.STATUS.CLOSED;
            return;
        }
        console.log('WebSocket连接已关闭');
        this.status = this.STATUS.CLOSED;
        
        
        this.clearTimers();
        
        
        this.emit('close', event);
        
        
        this.attemptReconnect();
    },

    
    handleError(event) {
        console.error('WebSocket错误:', event, '连接地址:', this.url);
        
        
        this.emit('error', event);
    },

    
    attemptReconnect() {
        
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('WebSocket重连失败，已达最大尝试次数');
            return;
        }
        
        
        this.reconnectAttempts++;
        this.status = this.STATUS.RECONNECTING;
        
        console.log(`WebSocket尝试重连，第${this.reconnectAttempts}次`);
        
        
        this.emit('reconnecting', { attempt: this.reconnectAttempts });
        
        
        this.reconnectTimer = setTimeout(() => {
            this.connect();
        }, this.reconnectInterval);
    },

    
    startHeartbeat() {
        
        this.clearHeartbeatTimer();
        
        
        this.heartbeatTimer = setInterval(() => {
            if (this.status === this.STATUS.OPEN) {
                this.sendPing();
            }
        }, this.heartbeatInterval);
    },

    
    clearHeartbeatTimer() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    },

    
    clearReconnectTimer() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    },

    
    clearTimers() {
        this.clearHeartbeatTimer();
        this.clearReconnectTimer();
    },

    
    on(eventName, listener) {
        if (!this.eventListeners.has(eventName)) {
            this.eventListeners.set(eventName, []);
        }

        this.eventListeners.get(eventName).push(listener);
    },

    
    once(eventName, listener) {
        const onceWrapper = (data) => {
            this.off(eventName, onceWrapper);
            listener(data);
        };
        this.on(eventName, onceWrapper);
    },

    
    off(eventName, listener) {
        if (this.eventListeners.has(eventName)) {
            const listeners = this.eventListeners.get(eventName);
            const index = listeners.indexOf(listener);
            
            if (index > -1) {
                listeners.splice(index, 1);
            }
        }
    },

    
    emit(eventName, data) {
        if (this.eventListeners.has(eventName)) {
            const listeners = this.eventListeners.get(eventName);
            
            listeners.forEach(listener => {
                try {
                    listener(data);
                } catch (error) {
                    console.error(`事件监听器执行失败 (${eventName}):`, error);
                }
            });
        }
    },

    
    getStatus() {
        return this.status;
    },

    
    isConnected() {
        return this.status === this.STATUS.OPEN;
    },

    
    isReconnecting() {
        return this.status === this.STATUS.RECONNECTING;
    },

    
    useMockWebSocket() {
        console.log('使用浏览器模拟WebSocket模式');
        
        
        this.status = this.STATUS.OPEN;
        
        
        setTimeout(() => {
            this.emit('open');
            
            
            setTimeout(() => {
                this.emit('onlineUsers', {
                    room: 'general',
                    users: [
                        {
                            id: 'mock_user_1',
                            nickname: '罗小黑',
                            avatar: 'avatar1',
                            status: 'online',
                            joinedAt: Date.now() - 3600000
                        },
                        {
                            id: 'mock_user_2',
                            nickname: '无限',
                            avatar: 'avatar2',
                            status: 'online',
                            joinedAt: Date.now() - 1800000
                        },
                        {
                            id: UserManager.getCurrentUser().id,
                            nickname: UserManager.getCurrentUser().nickname,
                            avatar: UserManager.getCurrentUser().avatar,
                            status: 'online',
                            joinedAt: Date.now()
                        }
                    ]
                });
            }, 100);
        }, 100);
        
        
        this.ws = {
            send: (data) => {
                try {
                    const message = JSON.parse(data);
                    
                    
                    if (message.type === this.MESSAGE_TYPES.USER_MESSAGE) {
                        
                        setTimeout(() => {
                            this.simulateMessage({
                                type: this.MESSAGE_TYPES.USER_MESSAGE,
                                data: {
                                    id: `mock_msg_${Date.now()}`,
                                    room: message.data.room,
                                    content: `模拟回复: ${message.data.content}`,
                                    type: message.data.type,
                                    sender: {
                                        id: 'mock_user_1',
                                        nickname: '罗小黑',
                                        avatar: 'avatar1',
                                        status: 'online'
                                    },
                                    timestamp: Date.now()
                                }
                            });
                        }, 1000 + Math.random() * 2000);
                    } else if (message.type === this.MESSAGE_TYPES.JOIN_ROOM) {
                        
                        this.simulateMessage({
                            type: this.MESSAGE_TYPES.ONLINE_USERS,
                            data: {
                                room: message.data.room,
                                users: [
                                    {
                                        id: 'mock_user_1',
                                        nickname: '罗小黑',
                                        avatar: 'avatar1',
                                        status: 'online',
                                        joinedAt: Date.now() - 3600000
                                    },
                                    {
                                        id: UserManager.getCurrentUser().id,
                                        nickname: UserManager.getCurrentUser().nickname,
                                        avatar: UserManager.getCurrentUser().avatar,
                                        status: 'online',
                                        joinedAt: Date.now()
                                    }
                                ]
                            }
                        });
                    }
                } catch (error) {
                    console.error('模拟WebSocket发送失败:', error);
                }
            },
            close: () => {
                this.status = this.STATUS.CLOSED;
                this.emit('close');
            }
        };
    },

    
    simulateMessage(message) {
        this.handleMessage({ data: JSON.stringify(message) });
    },

    
    uploadAvatar(fileName, base64Data) {
        return new Promise((resolve) => {
            if (!this.isConnected()) {
                resolve(null);
                return;
            }

            const messageId = `avatar_upload_${Date.now()}`;
            const message = {
                type: 'upload_avatar',
                data: {
                    fileName: fileName,
                    fileData: base64Data
                },
                id: messageId
            };

            const timeout = setTimeout(() => {
                resolve(null);
            }, 10000);

            const handler = (response) => {
                if (response.id === messageId) {
                    clearTimeout(timeout);
                    this.off('avatar_upload_result', handler);
                    if (response.success === true) {
                        resolve(response.avatarUrl || null);
                    } else {
                        resolve(null);
                    }
                }
            };

            this.on('avatar_upload_result', handler);
            this.send(message);
        });
    },

    
    reset() {
        this.disconnect();
        this.url = null;
        this.eventListeners.clear();
        this.status = this.STATUS.CLOSED;
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = WebSocketManager;
} else {
    window.WebSocketManager = WebSocketManager;
}
