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
        
        AI_STREAM: 'ai_stream',
        
        AI_STREAM_END: 'ai_stream_end',
        
        AI_TYPING: 'ai_typing',
        
        AI_TYPING_STOP: 'ai_typing_stop',
        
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

        // Toy / B站 身份
        TOY_BIND: 'toy_bind',
        TOY_BIND_RESULT: 'toy_bind_result',
        TOY_UNBIND: 'toy_unbind',
        TOY_UNBIND_RESULT: 'toy_unbind_result',
        CHANGE_PASSWORD: 'change_password',
        PASSWORD_CHANGED: 'password_changed',
        
        SESSION_KICKED: 'session_kicked',
        
        AUTH_REQUIRED: 'auth_required',
        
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
        
        ANNOUNCEMENTS_LIST: 'announcements_list',
        
        MESSAGE_DELETED: 'message_deleted',
        
        RECALL_MESSAGE: 'recall_message',

        EDIT_MESSAGE: 'edit_message',

        MESSAGE_EDITED: 'message_edited',

        MESSAGE_EDIT_RESULT: 'message_edit_result',
        
        ADMIN_GET_STATS: 'admin_get_stats',
        
        ADMIN_STATS: 'admin_stats',
        
        ADMIN_GET_AI_CONFIG: 'admin_get_ai_config',
        
        ADMIN_SET_AI_CONFIG: 'admin_set_ai_config',
        
        ADMIN_AI_CONFIG: 'admin_ai_config',
        
        ADMIN_GET_USERS: 'admin_get_users',
        
        ADMIN_USERS: 'admin_users',
        
        ADMIN_CREATE_USER: 'admin_create_user',
        
        ADMIN_CREATE_USER_RESULT: 'admin_create_user_result',
        
        ADMIN_BAN_USER: 'admin_ban_user',
        
        ADMIN_BAN_USER_RESULT: 'admin_ban_user_result',
        
        ADMIN_UNBAN_USER: 'admin_unban_user',
        
        ADMIN_UNBAN_USER_RESULT: 'admin_unban_user_result',
        
        ADMIN_MUTE_USER: 'admin_mute_user',
        
        ADMIN_MUTE_USER_RESULT: 'admin_mute_user_result',
        
        ADMIN_UNMUTE_USER: 'admin_unmute_user',
        
        ADMIN_UNMUTE_USER_RESULT: 'admin_unmute_user_result',
        
        GET_MUTE_STATUS: 'get_mute_status',
        
        MUTE_STATUS: 'mute_status',
        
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

    // 不设上限：只有「主动断开」才停止重连。
    // 以前是 5 次 × 3 秒，掉线 15 秒以上就永久放弃，手机锁屏、切 WiFi/4G、
    // 服务器重启都会让页面一直卡在「服务器已离线」，只能刷新页面才恢复。
    maxReconnectAttempts: Infinity,

    reconnectInterval: 3000,

    // 指数退避封顶，避免服务器长时间不可用时每 3 秒打一次
    reconnectMaxInterval: 30000,

    heartbeatInterval: 60000,

    heartbeatTimer: null,

    // 最近一次收到服务端 pong 的时间：用于发现 frp 切换等「假在线」掉线
    lastPongAt: 0,

    // 是否成功建立过连接，避免首次就连不上时误报「掉线」
    hasEverOpened: false,

    reconnectTimer: null,

    eventListeners: new Map(),

    init(url) {
        this.url = url;
        this.status = this.STATUS.CLOSED;
        // 服务端是否已确认登录身份（未登录的连接不能携带本地缓存的用户资料）
        this.isAuthenticated = false;
        this.bindNetworkHooks();
    },

    // 网络恢复 / 页面回到前台时立刻补一次重连。
    // 手机锁屏、切 WiFi→4G、系统休眠后，浏览器往往已经把 socket 掐了，
    // 只靠定时重试会让用户白等；这里看到「回到前台且没连着」就马上重来。
    bindNetworkHooks() {
        if (this._networkHooksBound || typeof window === 'undefined') return;
        this._networkHooksBound = true;

        const retryNow = (why) => {
            if (this.manuallyClosed) return;
            const rs = this.ws && typeof this.ws.readyState === 'number' ? this.ws.readyState : null;
            // 正在连的不要打断，否则会同时存在两条 socket
            if (rs === WebSocket.CONNECTING) return;
            if (this.status === this.STATUS.OPEN) {
                // 假在线：socket 还在，但很久没收到 pong（休眠/挂起后常见），主动断开走重连
                if (this.lastPongAt && Date.now() - this.lastPongAt > 120000) {
                    console.warn('[WebSocket] 连接疑似已失效，主动断开重连：' + why);
                    try { this.ws.close(); } catch (e) {}
                }
                return;
            }
            this.reconnectAttempts = 0;
            this.clearReconnectTimer();
            console.log('[WebSocket] 网络恢复，立即重连：' + why);
            this.connect();
        };

        window.addEventListener('online', () => retryNow('online'));
        if (typeof document !== 'undefined' && document.addEventListener) {
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) retryNow('visible');
            });
        }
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
            // 兜底：URL 未初始化时按当前站点推导，避免 new WebSocket(null) 连到 ".../null"
            if (!this.url) {
                if (window.__CHAT_WS_URL) {
                    // 页面显式声明了地址（Toy 静态托管在 bilibili 域下，必须连回聊天室服务器）
                    this.url = window.__CHAT_WS_URL;
                } else {
                    const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
                    this.url = isLocal ? 'ws://localhost:8080/ws' : `wss://${location.host}/xiaoheiwo/chat/ws`;
                }
            }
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
        // 登录类消息统一附带设备指纹，服务端按 user_id + device_id 签发独立 Refresh Token
        if (message && message.data && window.AuthManager &&
            /^(login|register|sso_login|toy_login|toy_register|login_with_email|register_with_email)$/.test(message.type)) {
            message.data.deviceId = AuthManager.getDeviceId();
            // 每个标签页一个稳定实例 ID（sessionStorage 刷新后保留、其他标签页不同）：
            // 服务端只在同一个标签页重连时才静默接管，避免多标签/多设备互相顶号
            try {
                let clientId = sessionStorage.getItem('xhw_client_id');
                if (!clientId) {
                    clientId = 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
                    sessionStorage.setItem('xhw_client_id', clientId);
                }
                message.data.clientId = clientId;
            } catch (e) {}
        }
        // 以原生 socket 的 readyState 为准：status 可能被旧连接的事件提前置为 OPEN，
        // 此时直接调用 send 会抛 "Still in CONNECTING state" 并丢失消息。
        const nativeReadyState = (this.ws && typeof this.ws.readyState === 'number') ? this.ws.readyState : null;
        const nativeBusy = nativeReadyState !== null && nativeReadyState !== WebSocket.OPEN;

        if (this.status !== this.STATUS.OPEN || nativeBusy) {
            if (this.status === this.STATUS.CONNECTING || this.status === this.STATUS.RECONNECTING ||
                nativeReadyState === WebSocket.CONNECTING) {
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

    joinRoom(room, known) {
        const data = {
            room: room,
            timestamp: Date.now()
        };
        if (Array.isArray(known) && known.length) data.known = known;
        // 只有服务端已认证的连接才上报用户资料，否则游客会冒用本地缓存的账号昵称
        if (this.isAuthenticated) {
            data.user = UserManager.getCurrentUser();
        }
        this.send({
            type: this.MESSAGE_TYPES.JOIN_ROOM,
            data
        });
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

    sendRegister(username, password, avatar, captchaId, captchaAnswer) {
        const message = {
            type: this.MESSAGE_TYPES.REGISTER,
            data: {
                username: username,
                password: password,
                avatar: avatar,
                captchaId: captchaId || '',
                captchaAnswer: captchaAnswer || '',
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    // 请求新的人机验证挑战（自写服务端拼图滑块）
    sendGetCaptcha() {
        this.ensureSend({
            type: 'get_captcha',
            data: { timestamp: Date.now() }
        });
    },

    // 提交滑块偏移，请求服务端校验（自写拼图滑块）
    sendVerifyCaptcha(challengeId, offset) {
        this.ensureSend({
            type: 'verify_captcha',
            data: {
                challengeId: challengeId || '',
                offset: offset || 0,
                timestamp: Date.now()
            }
        });
    },

    sendLogin(username, password, force, captchaId, captchaAnswer, sessionRestore, token, device) {
        const message = {
            type: this.MESSAGE_TYPES.LOGIN,
            data: {
                username: username,
                password: password,
                force: force === true,
                captchaId: captchaId || '',
                captchaAnswer: captchaAnswer || '',
                sessionRestore: sessionRestore === true,
                token: token || '',
                // Toy 内恢复会话必须声明设备，否则会占用网页端的连接槽（把网页端顶下线）
                device: device === 'toy' ? 'toy' : 'web',
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    // 解绑 B站身份（需密码）
    sendToyUnbind(password) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.TOY_UNBIND,
            data: { password: password, timestamp: Date.now() }
        });
    },

    // 修改密码
    sendChangePassword(oldPassword, newPassword) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.CHANGE_PASSWORD,
            data: { oldPassword: oldPassword, newPassword: newPassword, timestamp: Date.now() }
        });
    },

    sendLoginWithEmail(email, code, captchaId, captchaAnswer) {
        const message = {
            type: this.MESSAGE_TYPES.LOGIN_WITH_EMAIL,
            data: {
                email: email,
                code: code,
                captchaId: captchaId || '',
                captchaAnswer: captchaAnswer || '',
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

    sendRegisterWithEmail(username, password, email, code, avatar, captchaId, captchaAnswer) {
        const message = {
            type: this.MESSAGE_TYPES.REGISTER_WITH_EMAIL,
            data: {
                username: username,
                password: password,
                email: email,
                code: code,
                avatar: avatar,
                captchaId: captchaId || '',
                captchaAnswer: captchaAnswer || '',
                timestamp: Date.now()
            }
        };
        
        this.ensureSend(message);
    },

    sendResetPassword(email, code, newPassword, captchaId, captchaAnswer) {
        const message = {
            type: this.MESSAGE_TYPES.RESET_PASSWORD,
            data: {
                email: email,
                code: code,
                newPassword: newPassword,
                captchaId: captchaId || '',
                captchaAnswer: captchaAnswer || '',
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

    sendGetHistory(roomId, limit = 50, known) {
        const message = {
            type: this.MESSAGE_TYPES.GET_HISTORY,
            data: {
                roomId: roomId,
                limit: limit,
                timestamp: Date.now()
            }
        };
        if (Array.isArray(known) && known.length) message.data.known = known;
        
        // 连接未就绪时入队，避免进入页面瞬间的历史请求被静默丢弃
        this.ensureSend(message);
    },

    // 撤回消息：交给服务端校验并落库，成功后服务端广播 message_deleted 给房间内所有人
    sendRecallMessage(roomId, messageId) {
        const message = {
            type: this.MESSAGE_TYPES.RECALL_MESSAGE,
            data: {
                roomId: roomId,
                messageId: messageId,
                timestamp: Date.now()
            }
        };
        this.ensureSend(message);
    },

    // 编辑消息：交给服务端校验归属/类型并落库，成功后服务端广播 message_edited
    sendEditMessage(roomId, messageId, content) {
        const message = {
            type: this.MESSAGE_TYPES.EDIT_MESSAGE,
            data: {
                roomId: roomId,
                messageId: messageId,
                content: content,
                timestamp: Date.now()
            }
        };
        this.ensureSend(message);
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

    adminGetAIConfig() {
        this.ensureSend({ type: this.MESSAGE_TYPES.ADMIN_GET_AI_CONFIG });
    },

    adminSetAIConfig(data) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_SET_AI_CONFIG,
            data: data
        });
    },

    adminGetUsers() {
        this.ensureSend({ type: this.MESSAGE_TYPES.ADMIN_GET_USERS });
    },

    adminCreateUser(data) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_CREATE_USER,
            data: data
        });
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

    // 限时禁言：durationHours 可为小数（如 0.5 表示 30 分钟）
    adminMuteUser(userId, durationHours, reason = '违规操作') {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_MUTE_USER,
            data: { userId, durationHours, reason }
        });
    },

    adminUnmuteUser(userId) {
        this.ensureSend({
            type: this.MESSAGE_TYPES.ADMIN_UNMUTE_USER,
            data: { userId }
        });
    },

    getMuteStatus() {
        this.ensureSend({ type: this.MESSAGE_TYPES.GET_MUTE_STATUS });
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

    adminGetAnnouncements(scope) {
        this.ensureSend({
            type: 'admin_get_announcements',
            // scope：聊天室后台传 general，论坛后台传 forum，只取对应房间的公告
            data: { scope: scope || '', timestamp: Date.now() }
        });
    },

    adminDeleteAnnouncement(id) {
        this.ensureSend({
            type: 'admin_delete_announcement',
            data: { id, timestamp: Date.now() }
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
        // 重连时旧的 socket 事件可能迟到：若事件来自已被替换的连接，直接关闭忽略，
        // 否则会把 status 置 OPEN 而 this.ws 仍在 CONNECTING，导致消息发送失败。
        if (event && event.target && this.ws && event.target !== this.ws) {
            try { event.target.close(); } catch (e) {}
            return;
        }
        console.log('WebSocket连接已打开');
        this.status = this.STATUS.OPEN;
        this.isAuthenticated = false;
        this.hasEverOpened = true;
        this.lastPongAt = Date.now();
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
                    this.lastPongAt = Date.now();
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
                case this.MESSAGE_TYPES.AI_STREAM:
                    
                    this.emit('aiStream', message.data);
                    break;
                case this.MESSAGE_TYPES.AI_STREAM_END:
                    
                    this.emit('aiStreamEnd', message.data);
                    break;
                case this.MESSAGE_TYPES.AI_TYPING:
                    
                    this.emit('aiTyping', message.data);
                    break;
                case this.MESSAGE_TYPES.AI_TYPING_STOP:
                    
                    this.emit('aiTypingStop', message.data);
                    break;
                case this.MESSAGE_TYPES.SYSTEM:
                    
                    this.emit('systemMessage', message.data);
                    break;
                case this.MESSAGE_TYPES.REGISTER_RESULT:
                    
                    this.emit('registerResult', message.data);
                    break;
                case this.MESSAGE_TYPES.LOGIN_RESULT:
                    if (message.data && message.data.success) this.isAuthenticated = true;
                    if (window.AuthManager && typeof AuthManager.initFromLoginResult === 'function') {
                        AuthManager.initFromLoginResult(message.data);
                    }
                    // 持久化会话令牌：刷新/重连时用它免密码恢复登录，避免频繁被踢成未登录
                    try {
                        if (message.data && message.data.success && message.data.token) {
                            localStorage.setItem('xhw_session_token', message.data.token);
                        } else if (message.data && !message.data.success && !message.data.needConfirm) {
                            localStorage.removeItem('xhw_session_token');
                        }
                    } catch (e) { /* ignore */ }
                    this.emit('loginResult', message.data);
                    break;
                case this.MESSAGE_TYPES.TOY_BIND_RESULT:
                    this.emit('toyBindResult', message.data);
                    break;
                case this.MESSAGE_TYPES.TOY_UNBIND_RESULT:
                    this.emit('toyUnbindResult', message.data);
                    break;
                case this.MESSAGE_TYPES.PASSWORD_CHANGED:
                    this.emit('passwordChanged', message.data);
                    break;
                case this.MESSAGE_TYPES.SESSION_KICKED:
                    // 被其他页面顶下线：停止自动重连，避免两端反复互踢
                    this.manuallyClosed = true;
                    this.isAuthenticated = false;
                    this.emit('sessionKicked', message.data);
                    break;
                case this.MESSAGE_TYPES.AUTH_REQUIRED:
                    // 服务端拒绝未认证连接进入房间/发送消息
                    this.emit('authRequired', message.data);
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
                case this.MESSAGE_TYPES.ANNOUNCEMENTS_LIST:
                    
                    this.emit('announcementsList', message.data);
                    break;
                case this.MESSAGE_TYPES.MESSAGE_DELETED:
                    
                    this.emit('messageDeleted', message.data);
                    break;
                case this.MESSAGE_TYPES.MESSAGE_EDITED:
                    this.emit('messageEdited', message.data);
                    break;
                case this.MESSAGE_TYPES.MESSAGE_EDIT_RESULT:
                    this.emit('messageEditResult', message.data);
                    break;
                case 'history_cleared':
                    this.emit('historyCleared', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_STATS:
                    
                    this.emit('adminStats', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_USERS:
                    
                    this.emit('adminUsers', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_CREATE_USER_RESULT:
                    
                    this.emit('adminCreateUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_BAN_USER_RESULT:
                    
                    this.emit('adminBanUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_UNBAN_USER_RESULT:
                    
                    this.emit('adminUnbanUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_MUTE_USER_RESULT:
                    
                    this.emit('adminMuteUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_UNMUTE_USER_RESULT:
                    
                    this.emit('adminUnmuteUserResult', message.data);
                    break;
                case this.MESSAGE_TYPES.MUTE_STATUS:
                    
                    this.emit('muteStatus', message.data);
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
                    this.emit('admin_announcement_result', message.data);
                    break;
                case 'admin_changelog_result':
                    this.emit('admin_changelog_result', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_MESSAGES:
                    
                    this.emit('adminMessages', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_DELETE_MESSAGE_RESULT:
                    
                    this.emit('adminDeleteMessageResult', message.data);
                    break;
                case this.MESSAGE_TYPES.ADMIN_AI_CONFIG:
                    
                    this.emit('adminAIConfig', message.data);
                    break;
                case 'avatar_upload_result':
                    
                    this.emit('avatar_upload_result', message);
                    break;
                case 'title_granted':
                    
                    this.emit('title_granted', message.data);
                    break;
                case 'user_title_updated':
                    this.emit('userTitleUpdated', message.data);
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
                case 'admin_announcements_list':
                    
                    this.emit('admin_announcements_list', message.data);
                    break;
                case 'admin_delete_announcement_result':
                    
                    this.emit('admin_delete_announcement_result', message.data);
                    break;
                case 'announcement_deleted':
                    
                    this.emit('announcement_deleted', message.data);
                    break;
                case 'changelog_updated':
                    
                    this.emit('changelog_updated', message.data);
                    break;
                case 'forum_board_threads':
                    
                    this.emit('forum_board_threads', message.data);
                    break;
                case 'forum_thread':
                    
                    this.emit('forum_thread', message.data);
                    break;
                case 'forum_thread_card':
                    this.emit('forum_thread_card', message.data);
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
                case 'forum_thread_edited':
                    this.emit('forum_thread_edited', message.data);
                    break;
                case 'forum_post_edited':
                    this.emit('forum_post_edited', message.data);
                    break;
                case 'message_deleted':

                    this.emit('messageDeleted', message.data);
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
                // 站点侧栏：签到 / 友链 / 站点运营配置
                case 'forum_checkin_result':
                    this.emit('forum_checkin_result', message.data);
                    break;
                case 'checkin_log':
                    this.emit('checkin_log', message.data);
                    break;
                case 'forum_sidebar':
                    this.emit('forum_sidebar', message.data);
                    break;
                case 'forum_image_uploaded':
                    this.emit('forum_image_uploaded', message.data);
                    break;
                // 官方素材库（官方海报 / 官方立绘）
                case 'official_gallery':
                    this.emit('official_gallery', message.data);
                    break;
                case 'admin_official_gallery_result':
                    this.emit('admin_official_gallery_result', message.data);
                    break;
                // 插件身份票据（伴侣服务按用户隔离登录态）
                case 'plugin_ticket':
                    this.emit('plugin_ticket', message.data);
                    break;
                // 新版个人主页：概览 / B站绑定 / UP认证
                case 'profile_overview':
                    this.emit('profile_overview', message.data);
                    break;
                case 'bili_bind_started':
                    this.emit('bili_bind_started', message.data);
                    break;
                case 'bili_bind_result':
                    this.emit('bili_bind_result', message.data);
                    break;
                case 'bili_unbind_result':
                    this.emit('bili_unbind_result', message.data);
                    break;
                case 'bili_up_result':
                    this.emit('bili_up_result', message.data);
                    break;
                case 'official_verify_started':
                    this.emit('official_verify_started', message.data);
                    break;
                case 'official_verify_submitted':
                    this.emit('official_verify_submitted', message.data);
                    break;
                case 'official_verify_result':
                    this.emit('official_verify_result', message.data);
                    break;
                case 'official_verify_updated':
                    this.emit('official_verify_updated', message.data);
                    break;
                case 'official_verify_new':
                    this.emit('official_verify_new', message.data);
                    break;
                case 'admin_verify_requests':
                    this.emit('admin_verify_requests', message.data);
                    break;
                case 'admin_verify_result':
                    this.emit('admin_verify_result', message.data);
                    break;
                case 'admin_verify_user':
                    this.emit('admin_verify_user', message.data);
                    break;
                case 'admin_verify_granted':
                    this.emit('admin_verify_granted', message.data);
                    break;
                case 'admin_title_user':
                    this.emit('admin_title_user', message.data);
                    break;
                case 'admin_title_set_result':
                    this.emit('admin_title_set_result', message.data);
                    break;
                case 'report_result':
                    this.emit('report_result', message.data);
                    break;
                case 'admin_report_new':
                    this.emit('admin_report_new', message.data);
                    break;
                case 'admin_report_updated':
                    this.emit('admin_report_updated', message.data);
                    break;
                case 'admin_report_list_result':
                    this.emit('admin_report_list_result', message.data);
                    break;
                case 'admin_report_handle_result':
                    this.emit('admin_report_handle_result', message.data);
                    break;
                case 'friend_links':
                    this.emit('friend_links', message.data);
                    break;
                case 'friend_link_applied':
                    this.emit('friend_link_applied', message.data);
                    break;
                case 'admin_friend_links':
                    this.emit('admin_friend_links', message.data);
                    break;
                case 'admin_friend_link_result':
                    this.emit('admin_friend_link_result', message.data);
                    break;
                case 'admin_site_config':
                    this.emit('admin_site_config', message.data);
                    break;
                case 'admin_site_config_result':
                    this.emit('admin_site_config_result', message.data);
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
                // 自写人机验证：服务端推送的拼图滑块挑战
                case 'captcha_challenge':
                    this.emit('captcha_challenge', message.data);
                    break;
                // 自写人机验证：服务端推送的校验结果
                case 'captcha_verify_result':
                    this.emit('captcha_verify_result', message.data);
                    break;
                // 聊天未读提醒：服务端推送「你不在这个房间」的新消息轻量事件
                case 'chat_unread_ping':
                    this.emit('chat_unread_ping', message.data);
                    break;
                // Web ↔ 游戏底层通用通道：指令入队回执 / 执行结果 / 游戏事件
                case 'mc_action_queued':
                    this.emit('mc_action_queued', message.data);
                    break;
                case 'mc_action_result':
                    this.emit('mc_action_result', message.data);
                    break;
                case 'mc_event':
                    this.emit('mc_event', message.data);
                    break;
                case 'error':
                    
                    this.emit('serverError', message.data);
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
        // 忽略已被替换的旧连接触发的 close，避免误判当前连接状态并触发多余重连
        if (event && event.target && this.ws && event.target !== this.ws) return;
        // 关闭时不重连
        if (this.manuallyClosed) {
            this.status = this.STATUS.CLOSED;
            return;
        }
        console.log('WebSocket连接已关闭');
        this.status = this.STATUS.CLOSED;
        this.isAuthenticated = false;
        
        this.clearTimers();
        
        this.emit('close', event);
        
        this.attemptReconnect();
    },

    handleError(event) {
        // 忽略已被替换的旧连接的错误
        if (event && event.target && this.ws && event.target !== this.ws) return;
        console.error('WebSocket错误:', event, '连接地址:', this.url);
        
        this.emit('error', event);
    },

    attemptReconnect() {
        if (this.manuallyClosed) return;

        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            console.error('WebSocket重连失败，已达最大尝试次数');
            this.emit('reconnectFailed', { attempts: this.reconnectAttempts });
            return;
        }

        this.reconnectAttempts++;
        this.status = this.STATUS.RECONNECTING;

        // 指数退避：3s → 6s → 12s → 24s → 30s 封顶
        const delay = Math.min(this.reconnectInterval * Math.pow(2, this.reconnectAttempts - 1), this.reconnectMaxInterval);

        console.log(`WebSocket尝试重连，第${this.reconnectAttempts}次，${Math.round(delay / 1000)}秒后`);

        this.emit('reconnecting', { attempt: this.reconnectAttempts, delay });

        this.clearReconnectTimer();
        this.reconnectTimer = setTimeout(() => {
            this.connect();
        }, delay);
    },

    startHeartbeat() {
        
        this.clearHeartbeatTimer();
        
        this.heartbeatTimer = setInterval(() => {
            if (this.status !== this.STATUS.OPEN) return;
            // 页面在后台时定时器会被浏览器降频，不做超时判断，避免误杀正常连接
            const hidden = typeof document !== 'undefined' && document.hidden;
            if (!hidden && this.lastPongAt && Date.now() - this.lastPongAt > 180000) {
                console.warn('WebSocket心跳超时，主动断开以触发重连');
                try { if (this.ws) this.ws.close(); } catch (e) {}
                return;
            }
            this.sendPing();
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
        // 保留 this.url：重置后若再次 connect，不应因 url 为空而连到 ".../null"
        this.eventListeners.clear();
        this.status = this.STATUS.CLOSED;
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = WebSocketManager;
} else {
    window.WebSocketManager = WebSocketManager;
}

