const Storage = {
    
    KEYS: {
        USER_INFO: 'lxh_chat_user_info',
        MESSAGES: 'lxh_chat_messages',
        SETTINGS: 'lxh_chat_settings',
        ONBOARDING: 'lxh_chat_onboarding',
        LAST_ACTIVE: 'lxh_chat_last_active',
        USERS: 'lxh_chat_users' 
    },

    // 防抖写入与定时清理的内部状态
    _saveTimer: null,
    _pendingRoom: null,
    _pendingMessages: null,
    _cleanupTimer: null,

    init() {
        
        console.log('存储模块已初始化');
        
        this.cleanupExpiredData();
        
        // 定时清理过期消息，防止 localStorage 越积越多
        if (this._cleanupTimer) clearInterval(this._cleanupTimer);
        this._cleanupTimer = setInterval(() => this.cleanupExpiredData(), 60 * 60 * 1000);
    },

    isSupported() {
        return Utils.isLocalStorageSupported();
    },

    saveUserInfo(userInfo) {
        if (!this.isSupported()) return;
        
        try {
            localStorage.setItem(this.KEYS.USER_INFO, JSON.stringify(userInfo));
        } catch (error) {
            console.error('保存用户信息失败:', error);
        }
    },

    getUserInfo() {
        if (!this.isSupported()) return null;
        
        try {
            const userInfo = localStorage.getItem(this.KEYS.USER_INFO);
            return userInfo ? JSON.parse(userInfo) : null;
        } catch (error) {
            console.error('获取用户信息失败:', error);
            return null;
        }
    },

    removeUserInfo() {
        if (!this.isSupported()) return;
        
        try {
            localStorage.removeItem(this.KEYS.USER_INFO);
        } catch (error) {
            console.error('删除用户信息失败:', error);
        }
    },
    
    getAllUsers() {
        if (!this.isSupported()) return {};
        
        try {
            const users = localStorage.getItem(this.KEYS.USERS);
            return users ? JSON.parse(users) : {};
        } catch (error) {
            console.error('获取所有用户失败:', error);
            return {};
        }
    },
    
    saveAllUsers(users) {
        if (!this.isSupported()) return;
        
        try {
            localStorage.setItem(this.KEYS.USERS, JSON.stringify(users));
        } catch (error) {
            console.error('保存所有用户失败:', error);
        }
    },
    
    // 超大 dataURL 消息（图片/视频/语音/文件）不写入 localStorage，
    // 防止撑爆 5MB 配额
    isHeavyMessage(message) {
        if (!message || typeof message.content !== 'string') return false;
        if (message.type !== 'image' && message.type !== 'video' &&
            message.type !== 'voice' && message.type !== 'file') return false;
        return message.content.length > 300 * 1024;
    },

    saveMessages(room, messages) {
        if (!this.isSupported()) return;
        
        // 剔除超大消息
        if (Array.isArray(messages) && messages.some(m => this.isHeavyMessage(m))) {
            messages = messages.filter(m => !this.isHeavyMessage(m));
        }
        
        // 防抖合并写入：高频消息流只落盘一次，避免每条消息全量 parse + stringify
        this._pendingRoom = room;
        this._pendingMessages = messages;
        if (this._saveTimer) clearTimeout(this._saveTimer);
        this._saveTimer = setTimeout(() => this.flushSave(), 800);
    },

    flushSave() {
        this._saveTimer = null;
        if (this._pendingRoom == null) return;
        if (!this.isSupported()) {
            this._pendingRoom = null;
            this._pendingMessages = null;
            return;
        }
        const room = this._pendingRoom;
        const messages = this._pendingMessages;
        this._pendingRoom = null;
        this._pendingMessages = null;
        
        try {
            const allMessages = this.getAllMessages();
            // isOwn 是登录态相关字段，不落盘；方向在渲染时按当前账号实时计算
            allMessages[room] = (messages || []).filter(m => m && m.type !== 'system').map(m => {
                if (m && m.isOwn !== undefined) {
                    const copy = Object.assign({}, m);
                    delete copy.isOwn;
                    return copy;
                }
                return m;
            });
            localStorage.setItem(this.KEYS.MESSAGES, JSON.stringify(allMessages));
        } catch (error) {
            console.error('保存聊天消息失败:', error);
        }
    },

    getMessages(room) {
        if (!this.isSupported()) return [];
        
        try {
            const allMessages = this.getAllMessages();
            const messages = allMessages[room] || [];
            // 清理旧缓存里残留的系统消息（进入/退出、欢迎回来等），重新进入后不再显示
            if (messages.some(m => m && m.type === 'system')) {
                const cleaned = messages.filter(m => m && m.type !== 'system');
                allMessages[room] = cleaned;
                localStorage.setItem(this.KEYS.MESSAGES, JSON.stringify(allMessages));
                return cleaned;
            }
            return messages;
        } catch (error) {
            console.error('获取聊天消息失败:', error);
            return [];
        }
    },

    getAllMessages() {
        if (!this.isSupported()) return {};
        
        try {
            const messages = localStorage.getItem(this.KEYS.MESSAGES);
            return messages ? JSON.parse(messages) : {};
        } catch (error) {
            console.error('获取所有聊天消息失败:', error);
            return {};
        }
    },

    addMessage(room, message) {
        if (!this.isSupported()) return;
        // 进入/退出、欢迎回来等系统消息不写入缓存，重新进入后不再回放（同时管聊天室与论坛）
        if (message && message.type === 'system') return;
        
        try {
            const messages = this.getMessages(room);
            
            // 基于 ID 去重
            const existIdx = messages.findIndex(msg => msg.id === message.id);
            if (existIdx >= 0) {
                messages[existIdx] = message;
                this.saveMessages(room, messages);
                return;
            }
            
            messages.push(message);
            
            const maxMessages = 1000;
            if (messages.length > maxMessages) {
                messages.splice(0, messages.length - maxMessages);
            }
            
            this.saveMessages(room, messages);
        } catch (error) {
            console.error('添加聊天消息失败:', error);
        }
    },

    clearMessages(room) {
        if (!this.isSupported()) return;
        
        try {
            const allMessages = this.getAllMessages();
            delete allMessages[room];
            localStorage.setItem(this.KEYS.MESSAGES, JSON.stringify(allMessages));
        } catch (error) {
            console.error('清空聊天消息失败:', error);
        }
    },

    clearAllMessages() {
        if (!this.isSupported()) return;
        
        try {
            localStorage.removeItem(this.KEYS.MESSAGES);
        } catch (error) {
            console.error('清空所有聊天消息失败:', error);
        }
    },

    saveSettings(settings) {
        if (!this.isSupported()) return;
        
        try {
            localStorage.setItem(this.KEYS.SETTINGS, JSON.stringify(settings));
        } catch (error) {
            console.error('保存设置失败:', error);
        }
    },

    getSettings() {
        if (!this.isSupported()) return this.getDefaultSettings();
        
        try {
            const settings = localStorage.getItem(this.KEYS.SETTINGS);
            return settings ? { ...this.getDefaultSettings(), ...JSON.parse(settings) } : this.getDefaultSettings();
        } catch (error) {
            console.error('获取设置失败:', error);
            return this.getDefaultSettings();
        }
    },

    getDefaultSettings() {
        return {
            theme: 'auto',
            notificationSound: true,
            desktopNotification: true,
            messagePreview: true,
            saveHistory: true,
            showTimestamps: true,
            autoScroll: true,
            developerMode: false,
            language: 'zh-CN',
            customColorLight: 'green',
            customColorDark: 'green',
            customColorLightHex: '',
            customColorDarkHex: ''
        };
    },

    updateSettings(partialSettings) {
        if (!this.isSupported()) return;
        
        try {
            const currentSettings = this.getSettings();
            const updatedSettings = { ...currentSettings, ...partialSettings };
            this.saveSettings(updatedSettings);
        } catch (error) {
            console.error('更新设置失败:', error);
        }
    },

    saveOnboardingStatus(completed) {
        if (!this.isSupported()) return;
        
        try {
            localStorage.setItem(this.KEYS.ONBOARDING, completed.toString());
        } catch (error) {
            console.error('保存引导状态失败:', error);
        }
    },

    getOnboardingStatus() {
        if (!this.isSupported()) return false;
        
        try {
            const status = localStorage.getItem(this.KEYS.ONBOARDING);
            return status === 'true';
        } catch (error) {
            console.error('获取引导状态失败:', error);
            return false;
        }
    },

    saveLastActiveTime(timestamp = Date.now()) {
        if (!this.isSupported()) return;
        
        try {
            localStorage.setItem(this.KEYS.LAST_ACTIVE, timestamp.toString());
        } catch (error) {
            console.error('保存最后活跃时间失败:', error);
        }
    },

    getLastActiveTime() {
        if (!this.isSupported()) return Date.now();
        
        try {
            const lastActive = localStorage.getItem(this.KEYS.LAST_ACTIVE);
            return lastActive ? parseInt(lastActive, 10) : Date.now();
        } catch (error) {
            console.error('获取最后活跃时间失败:', error);
            return Date.now();
        }
    },

    cleanupExpiredData(maxAge = 7 * 24 * 60 * 60 * 1000) {
        if (!this.isSupported()) return;
        
        try {
            const allMessages = this.getAllMessages();
            const now = Date.now();
            let hasChanges = false;
            
            for (const room in allMessages) {
                const messages = allMessages[room];
                // 无有效时间戳的消息保留，不参与过期清理
                const filteredMessages = messages.filter(msg => {
                    if (!msg.timestamp || typeof msg.timestamp !== 'number') return true;
                    return now - msg.timestamp < maxAge;
                });
                
                if (filteredMessages.length !== messages.length) {
                    allMessages[room] = filteredMessages;
                    hasChanges = true;
                }
            }
            
            if (hasChanges) {
                localStorage.setItem(this.KEYS.MESSAGES, JSON.stringify(allMessages));
            }
        } catch (error) {
            console.error('清理过期数据失败:', error);
        }
    },

    getStorageUsage() {
        if (!this.isSupported()) return { used: 0, total: 0, percentage: 0 };
        
        try {
            let totalSize = 0;
            
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                const value = localStorage.getItem(key);
                totalSize += key.length + value.length;
            }
            
            const totalCapacity = 5 * 1024 * 1024;
            const percentage = (totalSize / totalCapacity) * 100;
            
            return {
                used: totalSize,
                total: totalCapacity,
                percentage: percentage
            };
        } catch (error) {
            console.error('获取存储使用情况失败:', error);
            return { used: 0, total: 0, percentage: 0 };
        }
    },

    clearAll() {
        if (!this.isSupported()) return;
        
        try {
            localStorage.removeItem(this.KEYS.USER_INFO);
            localStorage.removeItem(this.KEYS.MESSAGES);
            localStorage.removeItem(this.KEYS.SETTINGS);
            localStorage.removeItem(this.KEYS.ONBOARDING);
            localStorage.removeItem(this.KEYS.LAST_ACTIVE);
            localStorage.removeItem(this.KEYS.USERS); 
        } catch (error) {
            console.error('清除所有存储数据失败:', error);
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Storage;
} else {
    window.Storage = Storage;
}

// 页面卸载时刷新待写入的本地缓存
if (typeof window !== 'undefined') {
    const _flushStorage = () => {
        if (window.Storage && typeof window.Storage.flushSave === 'function') {
            window.Storage.flushSave();
        }
    };
    window.addEventListener('beforeunload', _flushStorage);
    window.addEventListener('pagehide', _flushStorage);
}

