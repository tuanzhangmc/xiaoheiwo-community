const UserManager = {
    STATUS: {
        ONLINE: 'online',
        AWAY: 'away',
        OFFLINE: 'offline'
    },

    AVATARS: [
        'avatar1',
        'avatar2',
        'avatar3',
        'avatar4'
    ],

    currentUser: null,
    onlineUsers: new Map(),
    friends: new Map(),
    privateMessages: new Map(),
    currentPrivateFriendId: null,

    init() {
        this.currentUser = Storage.getUserInfo();
        
        if (this.currentUser) {
            this.currentUser.status = this.STATUS.ONLINE;
        }

        this.setupFriendListeners();
    },

    setupFriendListeners() {
        WebSocketManager.on('profileUpdated', (data) => {
            if (data.success && data.user) {
                this.updateCurrentUser(data.user);
                this.emit('profileUpdated', data);
                if (window.UIManager && typeof UIManager.updateUserInfo === 'function') {
                    UIManager.updateUserInfo();
                }
            } else {
                this.emit('profileUpdateFailed', data);
            }
        });

        // 全局登录结果：以服务器返回的最新用户信息为准
        WebSocketManager.on('loginResult', (data) => {
            if (data.success && data.user) {
                if (this.currentUser) {
                    this.updateCurrentUser(data.user);
                } else {
                    // Toy 一键登录 / 会话令牌恢
                    this.currentUser = {
                        id: data.user.id,
                        username: data.user.username,
                        password: '',
                        nickname: data.user.nickname,
                        avatar: data.user.avatar,
                        signature: data.user.signature || '',
                        title: data.user.title || '',
                        titleColor: data.user.titleColor || '',
                        email: data.user.email || '',
                        status: this.STATUS.ONLINE,
                        joinedAt: data.user.joinedAt,
                        lastActive: Date.now(),
                        isAdmin: data.user.isAdmin || false,
                        isSuperAdmin: data.user.isSuperAdmin || false,
                        isToy: !!data.user.isToy,
                        toyBound: !!data.user.toyBound
                    };
                    Storage.saveUserInfo(this.currentUser);
                }
                this.emit('userLoggedIn', data.user);
                if (window.UIManager && typeof UIManager.updateUserInfo === 'function') {
                    UIManager.updateUserInfo();
                }
            }
        });

        WebSocketManager.on('userInfo', (data) => {
            this.emit('userInfo', data);
        });

        WebSocketManager.on('friendAdded', (data) => {
            if (data.success && data.friend) {
                this.friends.set(data.friend.id, data.friend);
                this.saveFriendsToStorage();
            }
            this.emit('friendAdded', data);
        });

        WebSocketManager.on('friendRemoved', (data) => {
            if (data.success && data.friendId) {
                this.friends.delete(data.friendId);
                this.privateMessages.delete(data.friendId);
                this.saveFriendsToStorage();
            }
            this.emit('friendRemoved', data);
        });

        WebSocketManager.on('friendsList', (data) => {
            if (data.friends && data.friends.length > 0) {
                this.friends.clear();
                data.friends.forEach(friend => {
                    this.friends.set(friend.id, friend);
                });
                this.saveFriendsToStorage();
            }
            this.emit('friendsList', data);
        });

        WebSocketManager.on('friendRequest', (data) => {
            if (data.friend) {
                this.friends.set(data.friend.id, data.friend);
                this.saveFriendsToStorage();
            }
            this.emit('friendRequest', data);
        });

        WebSocketManager.on('privateMessage', (message) => {
            // 复用 addPrivateMessage（含去重与条数上限），避免与 chat.js 重复入列
            this.addPrivateMessage(message.fromUserId, message);
            this.emit('privateMessage', message);
        });

        WebSocketManager.on('privateMessageSent', (message) => {
            this.addPrivateMessage(message.toUserId, message);
            this.emit('privateMessageSent', message);
        });

        WebSocketManager.on('privateHistory', (data) => {
            if (data.friendId && data.messages) {
                this.privateMessages.set(data.friendId, data.messages);
                this.savePrivateMessagesToStorage();
            }
            this.emit('privateHistory', data);
        });
    },

    generatePasswordHash(password) {
        
        const salt = 'lxh_chat_salt';
        let hash = 0;
        for (let i = 0; i < password.length; i++) {
            const char = password.charCodeAt(i);
            hash = ((hash << 5) - hash) + char;
            hash = hash & hash; 
        }
        return `${salt}_${Math.abs(hash)}`;
    },
    
    verifyPassword(password, hash) {
        return this.generatePasswordHash(password) === hash;
    },
    
    getAllUsers() {
        return Storage.getAllUsers() || {};
    },
    
    register(username, password, avatar, callback, captchaId, captchaAnswer) {
        
        WebSocketManager.sendRegister(username, password, avatar, captchaId, captchaAnswer);

        WebSocketManager.once('registerResult', (data) => {
            if (data.success) {
                
                const currentUser = {
                    id: data.user.id,
                    username: data.user.username,
                    password: password,
                    nickname: data.user.nickname,
                    avatar: data.user.avatar,
                    signature: data.user.signature || '',
                    title: data.user.title || '',
                    titleColor: data.user.titleColor || '',
                    email: data.user.email || '',
                    status: this.STATUS.ONLINE,
                    joinedAt: data.user.joinedAt,
                    lastActive: Date.now(),
                    isAdmin: data.user.isAdmin || false
                };
                
                this.currentUser = currentUser;
                Storage.saveUserInfo(currentUser);
                callback(true, data.message);
            } else {
                callback(false, data.message);
            }
        });
    },
    
    login(username, password, callback, force, captchaId, captchaAnswer) {
        const doLogin = () => {
            WebSocketManager.sendLogin(username, password, force === true, captchaId, captchaAnswer);

            WebSocketManager.once('loginResult', (data) => {
                if (data.success) {
                    const currentUser = {
                        id: data.user.id,
                        username: data.user.username,
                        password: password,
                        nickname: data.user.nickname,
                        avatar: data.user.avatar,
                        signature: data.user.signature || '',
                        title: data.user.title || '',
                    titleColor: data.user.titleColor || '',
                        email: data.user.email || '',
                        status: this.STATUS.ONLINE,
                        joinedAt: data.user.joinedAt,
                        lastActive: Date.now(),
                        isAdmin: data.user.isAdmin || false,
                        isSuperAdmin: data.user.isSuperAdmin || false
                    };
                    
                    this.currentUser = currentUser;
                    Storage.saveUserInfo(currentUser);
                    WebSocketManager.sendGetFriends();
                    callback(true, data.message);
                } else if (data.needConfirm) {
                    // 同账号已在别处登录：提示用户，确认后强制下线旧登录
                    const ok = window.confirm(data.message || '该账号已在另一处登录，是否强制退出之前的登录？');
                    if (ok) {
                        this.login(username, password, callback, true, captchaId, captchaAnswer);
                    } else {
                        callback(false, '已取消登录：该账号正在另一处使用中');
                    }
                } else {
                    callback(false, data.message);
                }
            });
        };

        if (WebSocketManager.isConnected()) {
            doLogin();
        } else if (WebSocketManager.getStatus() === WebSocketManager.STATUS.CONNECTING) {
            WebSocketManager.once('open', () => {
                doLogin();
            });
        } else {
            WebSocketManager.connect();
            WebSocketManager.once('open', () => {
                doLogin();
            });
        }
    },

    loginWithEmail(email, code, callback, captchaId, captchaAnswer) {
        const doLogin = () => {
            WebSocketManager.sendLoginWithEmail(email, code, captchaId, captchaAnswer);

            WebSocketManager.once('loginResult', (data) => {
                if (data.success) {
                    const currentUser = {
                        id: data.user.id,
                        username: data.user.username,
                        password: '',
                        nickname: data.user.nickname,
                        avatar: data.user.avatar,
                        signature: data.user.signature || '',
                        title: data.user.title || '',
                    titleColor: data.user.titleColor || '',
                        email: data.user.email || '',
                        status: this.STATUS.ONLINE,
                        joinedAt: data.user.joinedAt,
                        lastActive: Date.now(),
                        isAdmin: data.user.isAdmin || false,
                        isSuperAdmin: data.user.isSuperAdmin || false
                    };
                    
                    this.currentUser = currentUser;
                    Storage.saveUserInfo(currentUser);
                    WebSocketManager.sendGetFriends();
                    callback(true, data.message);
                } else {
                    callback(false, data.message);
                }
            });
        };

        if (WebSocketManager.isConnected()) {
            doLogin();
        } else if (WebSocketManager.getStatus() === WebSocketManager.STATUS.CONNECTING) {
            WebSocketManager.once('open', () => {
                doLogin();
            });
        } else {
            WebSocketManager.connect();
            WebSocketManager.once('open', () => {
                doLogin();
            });
        }
    },

    sendVerificationCode(email, type, callback) {
        const doSend = () => {
            WebSocketManager.sendVerificationCode(email, type);

            WebSocketManager.once('verificationCodeResult', (data) => {
                callback(data.success, data.message);
            });
        };

        if (WebSocketManager.isConnected()) {
            doSend();
        } else {
            WebSocketManager.connect();
            WebSocketManager.once('open', () => {
                doSend();
            });
        }
    },

    registerWithEmail(username, password, email, code, avatar, callback, captchaId, captchaAnswer) {
        const doRegister = () => {
            WebSocketManager.sendRegisterWithEmail(username, password, email, code, avatar, captchaId, captchaAnswer);

            WebSocketManager.once('registerResult', (data) => {
                if (data.success) {
                    const currentUser = {
                        id: data.user.id,
                        username: data.user.username,
                        password: password,
                        nickname: data.user.nickname,
                        avatar: data.user.avatar,
                        signature: data.user.signature || '',
                        email: data.user.email || '',
                        status: this.STATUS.ONLINE,
                        joinedAt: data.user.joinedAt,
                        lastActive: Date.now(),
                        isAdmin: data.user.isAdmin || false
                    };
                    
                    this.currentUser = currentUser;
                    Storage.saveUserInfo(currentUser);
                    callback(true, data.message);
                } else {
                    callback(false, data.message);
                }
            });
        };

        if (WebSocketManager.isConnected()) {
            doRegister();
        } else {
            WebSocketManager.connect();
            WebSocketManager.once('open', () => {
                doRegister();
            });
        }
    },

    resetPassword(email, code, newPassword, callback, captchaId, captchaAnswer) {
        const doReset = () => {
            WebSocketManager.sendResetPassword(email, code, newPassword, captchaId, captchaAnswer);

            WebSocketManager.once('resetPasswordResult', (data) => {
                callback(data.success, data.message);
            });
        };

        if (WebSocketManager.isConnected()) {
            doReset();
        } else {
            WebSocketManager.connect();
            WebSocketManager.once('open', () => {
                doReset();
            });
        }
    },

    logout() {
        
        if (this.currentUser) {
            this.currentUser.status = this.STATUS.OFFLINE;
            this.currentUser.lastActive = Date.now();
            Storage.saveUserInfo(this.currentUser);
        }
        
        this.currentUser = null;
        
        this.onlineUsers.clear();
    },

    getCurrentUser() {
        return this.currentUser;
    },

    isAdmin() {
        return this.currentUser && this.currentUser.isAdmin === true;
    },

    updateCurrentUser(updates) {
        if (!this.currentUser) return;
        
        this.currentUser = { ...this.currentUser, ...updates };
        
        Storage.saveUserInfo(this.currentUser);
    },

    updateStatus(status) {
        if (!this.currentUser) return;
        
        this.updateCurrentUser({ status });
    },

    updateAvatar(avatar) {
        if (!this.currentUser) return;
        
        this.updateCurrentUser({ avatar });
    },

    updateNickname(nickname) {
        if (!this.currentUser) return;
        
        this.updateCurrentUser({ nickname });
    },

    getAvatarUrl(avatarId) {
        if (!avatarId) {
            return 'assets/images/avatar1.jpg';
        }
        // Toy 托管在 bilibili 域下：上传的头像要指回聊天室服务器
        const assetBase = window.__CHAT_API_BASE || '';
        if (avatarId.startsWith('/uploads/')) {
            return assetBase + '/xiaoheiwo/chat' + avatarId;
        }
        if (avatarId.startsWith('/chat/uploads/')) {
            return assetBase + '/xiaoheiwo' + avatarId;
        }
        if (avatarId.startsWith('/api/')) {
            return avatarId;
        }
        if (avatarId.startsWith('http://') || avatarId.startsWith('https://')) {
            return avatarId;
        }
        if (avatarId.startsWith('data:')) {
            return avatarId;
        }
        // 兼容历史脏数据：avatar 存成了完整路径时直接归一化，避免二次拼接出 404
        if (avatarId.startsWith('/assets/images/')) {
            return 'assets/images/' + avatarId.slice('/assets/images/'.length);
        }
        if (avatarId.startsWith('assets/images/')) {
            return avatarId;
        }
        if (avatarId === 'system') {
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
            return `assets/images/${isDark ? 'system2' : 'system'}.png`;
        }
        // 头像库中 avatar1/avatar2 为 jpg 格式
        if (avatarId === 'avatar1' || avatarId === 'avatar2') {
            return `assets/images/${avatarId}.jpg`;
        }
        return `assets/images/${avatarId}.png`;
    },

    addOnlineUser(user) {
        this.onlineUsers.set(user.id, user);
    },

    removeOnlineUser(userId) {
        this.onlineUsers.delete(userId);
    },

    updateOnlineUser(user) {
        if (this.onlineUsers.has(user.id)) {
            this.onlineUsers.set(user.id, user);
        }
    },

    getOnlineUsers() {
        return Array.from(this.onlineUsers.values());
    },

    getOnlineUserCount() {
        return this.onlineUsers.size;
    },

    getOnlineUserById(userId) {
        return this.onlineUsers.get(userId) || null;
    },

    isUserOnline(userId) {
        return this.onlineUsers.has(userId);
    },

    generateDefaultNickname() {
        const names = ['小明', '小红', '小李', '小王', '小张', '小杨', '小陈', '小周', '小刘', '小吴'];
        const suffixes = ['', '同学', '先生', '女士', '用户'];
        
        const name = names[Math.floor(Math.random() * names.length)];
        const suffix = suffixes[Math.floor(Math.random() * suffixes.length)];
        const number = Math.floor(Math.random() * 1000);
        
        return `${name}${suffix}${number}`;
    },

    isValidNickname(nickname) {
        
        return nickname && nickname.length >= 2 && nickname.length <= 20;
    },

    isValidAvatar(avatar) {
        return this.AVATARS.includes(avatar);
    },

    getMockOnlineUsers() {
        return [];
    },

    // 用户资料相关

    updateProfile(profile) {
        return new Promise((resolve, reject) => {
            const onSuccess = (data) => {
                this.off('profileUpdated', onSuccess);
                this.off('profileUpdateFailed', onFail);
                if (data.success) {
                    resolve(data);
                } else {
                    reject(new Error(data.message || '更新失败'));
                }
            };
            const onFail = (data) => {
                this.off('profileUpdated', onSuccess);
                this.off('profileUpdateFailed', onFail);
                reject(new Error(data.message || '更新失败'));
            };
            this.on('profileUpdated', onSuccess);
            this.on('profileUpdateFailed', onFail);
            WebSocketManager.sendUpdateProfile(profile);
        });
    },

    getUserInfo(identifier) {
        WebSocketManager.sendGetUserInfo(identifier);
    },

    // 好友相关

    addFriend(identifier) {
        return new Promise((resolve, reject) => {
            const onResult = (data) => {
                this.off('friendAdded', onResult);
                if (data.success) {
                    resolve(data);
                } else {
                    reject(new Error(data.message || '添加失败'));
                }
            };
            this.on('friendAdded', onResult);
            WebSocketManager.sendAddFriend(identifier);
        });
    },

    removeFriend(friendId) {
        return new Promise((resolve, reject) => {
            const onResult = (data) => {
                this.off('friendRemoved', onResult);
                if (data.success) {
                    resolve(data);
                } else {
                    reject(new Error(data.message || '删除失败'));
                }
            };
            this.on('friendRemoved', onResult);
            WebSocketManager.sendRemoveFriend(friendId);
        });
    },

    getFriends() {
        WebSocketManager.sendGetFriends();
    },

    getFriendsList() {
        return Array.from(this.friends.values());
    },

    setFriends(friends) {
        this.friends.clear();
        if (friends) {
            friends.forEach(friend => {
                if (friend && friend.id) {
                    this.friends.set(friend.id, friend);
                }
            });
        }
        this.saveFriendsToStorage();
    },

    addFriendToList(friend) {
        if (friend && friend.id) {
            this.friends.set(friend.id, friend);
            this.saveFriendsToStorage();
        }
    },

    handleProfileUpdate(user) {
        if (!user) return;
        
        if (user.id === this.currentUser?.id) {
            this.updateCurrentUser(user);
        }
        
        if (this.friends.has(user.id)) {
            const friend = this.friends.get(user.id);
            this.friends.set(user.id, { ...friend, ...user });
            this.saveFriendsToStorage();
        }
    },

    addPrivateMessage(otherUserId, message) {
        if (!this.privateMessages.has(otherUserId)) {
            this.privateMessages.set(otherUserId, []);
        }
        const list = this.privateMessages.get(otherUserId);
        // 基于 id 去重，避免同一条消息重复入列（chat.js 与 WebSocket 监听器都会调用）
        if (message && message.id && list.some(m => m && m.id === message.id)) {
            return;
        }
        list.push(message);
        // 单会话最多保留 1000 条，防止私聊内存无限增长
        if (list.length > 1000) list.splice(0, list.length - 1000);
        this.savePrivateMessagesToStorage();
    },

    getFriendById(friendId) {
        return this.friends.get(friendId) || null;
    },

    isFriend(userId) {
        return this.friends.has(userId);
    },

    getOnlineFriendCount() {
        let count = 0;
        for (const friend of this.friends.values()) {
            if (friend.status === 'online') {
                count++;
            }
        }
        return count;
    },

    saveFriendsToStorage() {
        if (!this.currentUser) return;
        try {
            const key = `lxh_friends_${this.currentUser.id}`;
            localStorage.setItem(key, JSON.stringify(Array.from(this.friends.values())));
        } catch (e) {
            console.error('保存好友列表失败:', e);
        }
    },

    loadFriendsFromStorage() {
        if (!this.currentUser) return;
        try {
            const key = `lxh_friends_${this.currentUser.id}`;
            const data = localStorage.getItem(key);
            if (data) {
                const friends = JSON.parse(data);
                this.friends.clear();
                friends.forEach(f => this.friends.set(f.id, f));
            }
        } catch (e) {
            console.error('加载好友列表失败:', e);
        }
    },

    // 私聊相关

    sendPrivateMessage(toUserId, content, type = 'text') {
        WebSocketManager.sendPrivateMessage(toUserId, content, type);
    },

    getPrivateMessages(friendId) {
        return this.privateMessages.get(friendId) || [];
    },

    getPrivateHistory(friendId, limit = 50) {
        WebSocketManager.sendGetPrivateHistory(friendId, limit);
    },

    setCurrentPrivateFriend(friendId) {
        this.currentPrivateFriendId = friendId;
        this.emit('currentPrivateFriendChanged', friendId);
    },

    getCurrentPrivateFriendId() {
        return this.currentPrivateFriendId;
    },

    isPrivateMode() {
        return this.currentPrivateFriendId !== null;
    },

    clearCurrentPrivateFriend() {
        this.currentPrivateFriendId = null;
        this.emit('currentPrivateFriendChanged', null);
    },

    savePrivateMessagesToStorage() {
        if (!this.currentUser) return;
        try {
            const key = `lxh_private_msgs_${this.currentUser.id}`;
            const data = {};
            for (const [friendId, messages] of this.privateMessages.entries()) {
                data[friendId] = messages;
            }
            localStorage.setItem(key, JSON.stringify(data));
        } catch (e) {
            console.error('保存私聊消息失败:', e);
        }
    },

    loadPrivateMessagesFromStorage() {
        if (!this.currentUser) return;
        try {
            const key = `lxh_private_msgs_${this.currentUser.id}`;
            const data = localStorage.getItem(key);
            if (data) {
                const allMsgs = JSON.parse(data);
                this.privateMessages.clear();
                for (const [friendId, messages] of Object.entries(allMsgs)) {
                    this.privateMessages.set(friendId, messages);
                }
            }
        } catch (e) {
            console.error('加载私聊消息失败:', e);
        }
    },

    // 事件系统

    eventListeners: new Map(),

    on(eventName, listener) {
        if (!this.eventListeners.has(eventName)) {
            this.eventListeners.set(eventName, []);
        }
        this.eventListeners.get(eventName).push(listener);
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
                    console.error(`UserManager事件监听器执行失败 (${eventName}):`, error);
                }
            });
        }
    },

    reset() {
        this.currentUser = null;
        this.onlineUsers.clear();
        this.friends.clear();
        this.privateMessages.clear();
        this.currentPrivateFriendId = null;
        Storage.removeUserInfo();
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = UserManager;
} else {
    window.UserManager = UserManager;
}

