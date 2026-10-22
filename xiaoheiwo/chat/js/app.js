const App = {
    initialized: false,
    isLoggedIn: false,
    isInitialized: false,
    routerHistory: [],
    isNavigating: false,

    init() {
        if (this.initialized) return;
        
        console.log('初始化罗小黑聊天室应用...');
        
        try {
            UIManager.init();
            this.initModules();
            this.initRouter();
            this.checkLoginStatus();
            this.setupMainEventListeners();
            this.initialized = true;
            this.isInitialized = true;
            
            console.log('罗小黑聊天室应用初始化完成！');
        } catch (error) {
            console.error('应用初始化过程中发生错误:', error);
            UIManager.hideLoading();
        }
    },
    
    initRouter() {
        this.routerHistory = [];

        window.addEventListener('popstate', (event) => {
            const currentUser = UserManager.getCurrentUser();
            if (!currentUser) return;

            if (event.state && event.state.view) {
                this.handleRouteChange(event.state);
            } else {
                const parsed = this.parseHash(window.location.hash);
                if (parsed && parsed.view !== 'settings') {
                    this.handleRouteChange(parsed);
                } else {
                    this._closeAllPanels();
                    this.navigateTo('chat', { room: ChatManager.currentRoom || 'general' }, true);
                }
            }
        });
    },

    // location.hash 解析，支持的路由：
    //   #login                       登录页
    //   #login/register              注册页
    //   #login/forgot                找回密码页
    //   #chat/{room}
    //   #forum/home
    //   #forum/board/{id}            #forum/board/{id}/page/{n}
    //   #forum/thread/{id}           #forum/thread/{id}/page/{n}
    //   #forum/profile/{userId}
    //   #forum/search/{keyword}      #forum/search/{keyword}/page/{n}
    //   #forum/admin
    //   #forum/editor
    //   #profile/{id}                （兼容旧路由，等价于 #forum/profile/{id}）
    //   #private/{userId}
    parseHash(hash) {
        if (!hash || hash.charAt(0) === '#') hash = (hash || '').replace(/^#/, '');
        if (!hash) return null;

        const parts = hash.split('/').filter(p => p !== '');
        if (parts.length === 0) return null;

        const view = parts[0];
        const params = {};

        switch (view) {
            case 'login':
                params.tab = parts[1] || 'login';
                break;
            case 'chat':
                params.room = parts[1] || 'general';
                break;
            case 'forum': {
                const sub = parts[1] || 'home';
                params.view = sub;
                if (sub === 'board' || sub === 'thread') {
                    params.id = parts[2] ? decodeURIComponent(parts[2]) : null;
                    params.page = this._extractPage(parts, 3);
                } else if (sub === 'profile') {
                    params.id = parts[2] ? decodeURIComponent(parts[2]) : null;
                    // 支持 #forum/profile/{id}/tab/{tabName}
                    params.tab = this._extractTab(parts, 3);
                } else if (sub === 'search') {
                    params.id = parts[2] ? decodeURIComponent(parts[2]) : null;
                    params.page = this._extractPage(parts, 3);
                } else if (sub === 'home') {
                    // 支持 #forum/home/timeline/{local|global}
                    params.timeline = this._extractValue(parts, 2, 'timeline');
                }
                break;
            }
            case 'profile':
                // 兼容旧路由 #profile/{id}
                params.view = 'profile';
                params.id = parts[1] ? decodeURIComponent(parts[1]) : null;
                return { view: 'forum', params };
            case 'private':
                params.userId = parts[1] ? decodeURIComponent(parts[1]) : null;
                break;
            case 'settings':
            case 'plugins':
                // settings/plugins 无路由参数
                break;
            default:
                return null;
        }

        return { view, params };
    },

    // 从 parts[offset] 起寻找 page/{n} 并返回页码
    _extractPage(parts, offset) {
        for (let i = offset; i < parts.length - 1; i++) {
            if (parts[i] === 'page' && parts[i + 1]) {
                const n = parseInt(parts[i + 1], 10);
                if (!isNaN(n) && n > 0) return n;
            }
        }
        return 1;
    },

    // 从 parts 中提取 tab/{name} 标签
    _extractTab(parts, offset) {
        for (let i = offset; i < parts.length - 1; i++) {
            if (parts[i] === 'tab' && parts[i + 1]) {
                return decodeURIComponent(parts[i + 1]);
            }
        }
        return null;
    },

    // 从 parts[offset] 起寻找 {key}/{value} 并返回值
    _extractValue(parts, offset, key) {
        for (let i = offset; i < parts.length - 1; i++) {
            if (parts[i] === key && parts[i + 1]) {
                return decodeURIComponent(parts[i + 1]);
            }
        }
        return null;
    },

    navigateTo(view, params = {}, replace = false) {
        if (this.isNavigating) return;

        const state = { view, params: Object.assign({}, params) };

        let hash = `#${view}`;
        switch (view) {
            case 'login':
                if (params.tab && params.tab !== 'login') {
                    hash += `/${params.tab}`;
                }
                break;
            case 'chat':
                hash += `/${params.room || 'general'}`;
                break;
            case 'forum': {
                const sub = params.view || 'home';
                hash += `/${sub}`;
                if (sub === 'board' || sub === 'thread') {
                    if (params.id != null) hash += `/${encodeURIComponent(params.id)}`;
                    if (params.page && params.page > 1) hash += `/page/${params.page}`;
                } else if (sub === 'profile') {
                    if (params.id != null) hash += `/${encodeURIComponent(params.id)}`;
                    if (params.tab) hash += `/tab/${encodeURIComponent(params.tab)}`;
                } else if (sub === 'search') {
                    if (params.id != null) hash += `/${encodeURIComponent(params.id)}`;
                    if (params.page && params.page > 1) hash += `/page/${params.page}`;
                } else if (sub === 'home') {
                    if (params.timeline) hash += `/timeline/${encodeURIComponent(params.timeline)}`;
                }
                break;
            }
            case 'profile':
                if (params.id != null) hash += `/${encodeURIComponent(params.id)}`;
                break;
            case 'private':
                if (params.userId != null) hash += `/${encodeURIComponent(params.userId)}`;
                break;
            case 'settings':
            case 'plugins':
                // settings/plugins 无路由参数
                break;
        }

        if (replace) {
            window.history.replaceState(state, '', hash);
        } else {
            window.history.pushState(state, '', hash);
        }

        this.isNavigating = true;
        try {
            this.handleRouteChange(state);
        } finally {
            this.isNavigating = false;
        }
    },

    handleRouteChange(state) {
        if (!state || !state.view) return;

        if (state.view === 'login') {
            this.showLoginView(state.params || {});
            return;
        }

        const currentUser = UserManager.getCurrentUser();
        if (!currentUser && this.isInitialized) {
            // 未登录时不能 navigateTo，直接替换为登录路由
            window.history.replaceState({ view: 'login', params: {} }, '', '#login');
            this.showLoginView({});
            return;
        }

        // settings/plugins 是覆盖层，切换到其他视图时关闭它们
        if (state.view !== 'settings' && state.view !== 'plugins') {
            this._closeAllPanels();
        }

        switch (state.view) {
            case 'chat':
                this.showChatView(state.params.room || 'general');
                break;
            case 'forum':
                this.showForumView(state.params || {});
                break;
            case 'profile':
                // 兼容旧路由
                this.showForumView({ view: 'profile', id: state.params.id });
                break;
            case 'private':
                this.showPrivateView(state.params.userId);
                break;
            case 'settings':
                this.showSettingsView();
                break;
            case 'plugins':
                this.showPluginsView();
                break;
        }
    },

    _closeAllPanels() {
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) settingsPanel.classList.remove('open');
        const pluginCenter = document.getElementById('pluginCenterPanel');
        if (pluginCenter) pluginCenter.classList.remove('open');
        const emojiPanel = document.getElementById('emojiPanel');
        if (emojiPanel) emojiPanel.classList.remove('open');
        const privateChatPage = document.getElementById('privateChatPage');
        if (privateChatPage) privateChatPage.classList.add('hidden');
        const adminPanel = document.getElementById('adminPanel');
        if (adminPanel) adminPanel.classList.add('hidden');
    },

    showLoginView(params) {
        const currentUser = UserManager.getCurrentUser();
        if (currentUser) {
            this.navigateTo('chat', { room: ChatManager.currentRoom || 'general' }, true);
            return;
        }

        this._closeAllPanels();
        
        if (window.UIManager && typeof window.UIManager.showLoginModal === 'function') {
            UIManager.showLoginModal();
            
            const tab = params.tab || 'login';
            const loginModal = document.getElementById('loginModal');
            if (loginModal) {
                const tabs = loginModal.querySelectorAll('.auth-tab');
                const forms = loginModal.querySelectorAll('.auth-form');
                
                tabs.forEach(t => t.classList.remove('active'));
                forms.forEach(f => f.classList.remove('active'));
                
                const activeTab = loginModal.querySelector(`.auth-tab[data-tab="${tab}"]`);
                if (activeTab) {
                    activeTab.classList.add('active');
                }
                
                const activeForm = loginModal.querySelector(`#${tab}Form`);
                if (activeForm) {
                    activeForm.classList.add('active');
                }
                
                const loginMethods = loginModal.querySelector('.login-methods');
                if (loginMethods && tab !== 'login') {
                    loginMethods.style.display = 'none';
                } else if (loginMethods) {
                    loginMethods.style.display = 'flex';
                }
                
                const titleEl = loginModal.querySelector('.login-title');
                if (titleEl) {
                    const titleMap = { login: '登录', register: '注册', forgot: '找回密码' };
                    titleEl.textContent = titleMap[tab] || '登录';
                }
            }
        }
    },

    showSettingsView() {
        // 聊天视图保持不动，直接打开设置面板
        if (window.UIManager && typeof window.UIManager.openSettingsPanel === 'function') {
            window.UIManager.openSettingsPanel();
        }
    },

    showPluginsView() {
        if (window.PluginManager && typeof window.PluginManager.openPluginCenter === 'function') {
            window.PluginManager.openPluginCenter();
        }
    },
    
    showChatView(room) {
        if (room === 'forum') {
            this.showForumView({ view: 'home' });
            return;
        }
        const chatView = document.getElementById('app');
        const forumApp = document.getElementById('forumApp');

        if (chatView) chatView.style.display = 'flex';
        if (forumApp) forumApp.style.display = 'none';

        if (window.ForumManager) {
            ForumManager.exit();
        }

        if (window.ChatManager) {
            if (ChatManager.currentRoom !== room) {
                ChatManager.switchRoom(room);
            } else {
                ChatManager.renderCurrentRoomMessages();
            }
        }

        requestAnimationFrame(() => {
            if (window.UIManager && UIManager._updateAppHeight) {
                UIManager._updateAppHeight();
            }
            if (window.UIManager && typeof UIManager.handleWindowResize === 'function') {
                UIManager.handleWindowResize();
            }
            const messages = document.getElementById('messages');
            if (messages) {
                messages.scrollTop = messages.scrollHeight;
            }
        });
    },
    
    showForumView(params) {
        // 兼容旧签名 showForumView(viewName, id)
        if (typeof params === 'string') {
            params = { view: params, id: arguments[1] };
        }
        params = params || {};
        const view = params.view || 'home';
        const id = params.id;
        const page = params.page || 1;

        const chatView = document.getElementById('app');
        const forumApp = document.getElementById('forumApp');

        if (chatView) chatView.style.display = 'none';
        if (forumApp) forumApp.style.display = 'flex';

        if (!window.ForumManager) return;

        if (!ForumManager.active) {
            ForumManager.enter(true);
        }

        // 置位 _skipHistory，让 go* 只渲染视图不再推历史
        ForumManager._skipHistory = true;
        try {
            switch (view) {
                case 'profile':
                    ForumManager.goProfile(id);
                    if (params.tab && ForumManager.profileTab !== params.tab) {
                        ForumManager.switchProfileTab(params.tab);
                    }
                    break;
                case 'board':
                    ForumManager.goBoard(id, page);
                    break;
                case 'thread':
                    ForumManager.goThread(id, page);
                    break;
                case 'search':
                    ForumManager.goSearch(id, page);
                    break;
                case 'admin':
                    ForumManager.goAdmin();
                    break;
                case 'editor':
                    ForumManager.openEditor(id);
                    break;
                default:
                    ForumManager.goHome();
                    if (params.timeline && typeof ForumManager.switchToTimeline === 'function') {
                        ForumManager.switchToTimeline(params.timeline);
                    }
                    break;
            }
        } finally {
            ForumManager._skipHistory = false;
        }
    },

    showProfileView(id) {
        this.showForumView({ view: 'profile', id: id });
    },
    
    showPrivateView(userId) {
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) return;
        
        UserManager.setCurrentPrivateFriend(userId);
        
        const privateChatPage = document.getElementById('privateChatPage');
        const privateChatNickname = document.getElementById('privateChatNickname');
        const privateChatOnlineStatus = document.getElementById('privateChatOnlineStatus');
        
        let friend = UserManager.getFriendById(userId);
        if (!friend) {
            const onlineUsers = UserManager.getOnlineUsers();
            friend = onlineUsers.find(u => u.id === userId);
        }
        
        if (privateChatPage) privateChatPage.classList.remove('hidden');
        if (privateChatNickname && friend) {
            privateChatNickname.textContent = friend.nickname || friend.username;
        }
        if (privateChatOnlineStatus) {
            const isOnline = UserManager.isUserOnline(userId);
            privateChatOnlineStatus.textContent = isOnline ? '在线' : '离线';
        }

        if (window.ChatManager && typeof window.ChatManager.loadPrivateMessages === 'function') {
            window.ChatManager.loadPrivateMessages(userId);
            window.ChatManager.renderPrivateMessagesToPage(userId);
        }

        requestAnimationFrame(() => {
            if (window.UIManager && UIManager._updateAppHeight) {
                UIManager._updateAppHeight();
            }
            const privateMessages = document.getElementById('privateChatMessages');
            if (privateMessages) {
                privateMessages.scrollTop = privateMessages.scrollHeight;
            }
        });

        const input = document.getElementById('privateChatInput');
        if (input) input.focus();
    },

    initModules() {
        Storage.init();
        UserManager.init();
        
        // Capacitor native 环境下 host 是 localhost，需强制使用线上域名
        const isCapacitor = typeof window.Capacitor !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
        const wsHost = isCapacitor ? 'xiaoheiwo.cn' : location.host;
        const wsUrl = `wss://${wsHost}/xiaoheiwo/chat/ws`;
        WebSocketManager.init(wsUrl);
        
        WebSocketManager.connect();
        ChatManager.init();
        SettingsManager.init();
    },

    checkLoginStatus() {
        const currentUser = UserManager.getCurrentUser();
        const hash = window.location.hash;
        const parsed = hash ? this.parseHash(hash) : null;
        
        if (currentUser) {
            this.isLoggedIn = true;
            this.initAfterLogin();
        } else {
            this.isLoggedIn = false;
            if (parsed && parsed.view === 'login') {
                this.showLoginView(parsed.params || {});
            } else {
                this.showLoginView({ tab: 'login' });
            }
        }
        
        this.startLoginGuard();
    },
    
    startLoginGuard() {
        // 保存定时器句柄并先清理旧的，避免重复登录时累积多个轮询
        if (this._loginGuardTimer) clearInterval(this._loginGuardTimer);
        this._loginGuardTimer = setInterval(() => {
            const currentUser = UserManager.getCurrentUser();
            const loginModal = document.getElementById('loginModal');
            
            if (!currentUser && (!loginModal || loginModal.style.display !== 'flex')) {
                console.log('[登录守卫] 用户未登录，重新显示登录模态框');
                UIManager.showLoginModal();
            }
        }, 3000);
    },

    initAfterLogin() {
        const appElement = document.getElementById('app');
        if (appElement) {
            appElement.style.display = 'flex';
        }

        if (window.UIManager && UIManager._updateAppHeight) {
            UIManager._updateAppHeight();
        }

        UIManager.updateUserInfo();
        UIManager.fillProfileForm();
        UIManager.renderFriendsList();
        ChatManager.renderCurrentRoomMessages();
        UIManager.updateSystemInfo();
        
        this.setupMessageSendListeners();
        this.setupLogoutListeners();
        this.setupImageUploadListeners();
        this.setupVideoUploadListeners();
        this.setupFileUploadListeners();
        this.setupPrivateChatUploadListeners();
        
        WebSocketManager.connect();

        const autoReLogin = () => {
            const currentUser = UserManager.getCurrentUser();
            if (currentUser && currentUser.password) {
                WebSocketManager.sendLogin(currentUser.username, currentUser.password);
            }
        };

        if (WebSocketManager.isConnected()) {
            WebSocketManager.joinRoom(ChatManager.currentRoom);
            autoReLogin();
        } else {
            // 先移除上次登录绑定的 open 监听器，避免重连时重复 joinRoom 和自动登录
            if (this._onOpenHandler) {
                WebSocketManager.off('open', this._onOpenHandler);
            }
            this._onOpenHandler = () => {
                WebSocketManager.joinRoom(ChatManager.currentRoom);
                autoReLogin();
            };
            WebSocketManager.on('open', this._onOpenHandler);
        }

        // 登录URL路由
        const hash = window.location.hash;
        const parsed = hash ? this.parseHash(hash) : null;
        
        if (parsed && parsed.view !== 'settings' && parsed.view !== 'login') {
            // 用 replace 模式应用 hash，不新增历史记录
            this.navigateTo(parsed.view, parsed.params, true);
        } else {
            this.navigateTo('chat', { room: ChatManager.currentRoom }, true);
        }
    },

    setupMainEventListeners() {
        // 防止重复初始化时重复绑定卸载监听器
        if (this._mainEventsBound) return;
        this._mainEventsBound = true;

        window.addEventListener('beforeunload', () => {
            if (this._loginGuardTimer) clearInterval(this._loginGuardTimer);
            if (window.Storage && typeof Storage.flushSave === 'function') Storage.flushSave();
            if (UserManager.currentUser) {
                UserManager.currentUser.lastActive = Date.now();
                Storage.saveUserInfo(UserManager.currentUser);
            }
            WebSocketManager.disconnect();
        });

        window.addEventListener('pagehide', () => {
            if (window.Storage && typeof Storage.flushSave === 'function') Storage.flushSave();
        });

        // 头衔实时授予：上传插件获奖后立即更新个人头衔并提示
        WebSocketManager.on('title_granted', (data) => {
            if (!data || !data.success) return;
            if (window.UserManager) {
                UserManager.updateCurrentUser({ title: data.title || '' });
                if (UIManager && UIManager.renderOnlineUsers) UIManager.renderOnlineUsers();
                if (UIManager && UIManager.updateUserInfo) UIManager.updateUserInfo();
            }
            if (window.ForumManager && typeof ForumManager.toast === 'function') {
                ForumManager.toast(data.message || ('恭喜获得专属头衔：' + data.title), 'success');
            }
        });

        this.setupImageViewer();
    },

    setupImageViewer() {
        const viewer = document.getElementById('imageViewer');
        const viewerImg = document.getElementById('imageViewerImg');
        const messagesContainer = document.getElementById('messages');
        const privateChatMessages = document.getElementById('privateChatMessages');

        if (!viewer || !viewerImg) return;

        const handleImageClick = (e) => {
            if (e.target.classList.contains('message-image')) {
                viewerImg.src = e.target.src;
                viewer.classList.add('active');
            }
        };

        if (messagesContainer) {
            messagesContainer.addEventListener('click', handleImageClick);
        }

        if (privateChatMessages) {
            privateChatMessages.addEventListener('click', handleImageClick);
        }

        document.addEventListener('click', (e) => {
            if (viewer.classList.contains('active') && viewer.contains(e.target)) {
                viewer.classList.remove('active');
                viewerImg.removeAttribute('src'); // 关闭查看器时释放大图资源
            }
        }, true);

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && viewer.classList.contains('active')) {
                viewer.classList.remove('active');
                viewerImg.removeAttribute('src');
            }
        });
    },

    setupRoomSwitchListeners() {
        const roomItems = document.querySelectorAll('.room-item');
        roomItems.forEach(item => {
            item.addEventListener('click', () => {
                roomItems.forEach(room => room.classList.remove('active'));
                item.classList.add('active');
                const room = item.dataset.room;
                ChatManager.switchRoom(room);
                UIManager.updateSystemInfo();
            });
        });
    },

    setupMessageSendListeners() {
        const sendBtn = document.getElementById('sendBtn');
        // dataset.bound 标记防止登出/登录循环时重复绑定
        if (sendBtn && !sendBtn.dataset.bound) {
            sendBtn.dataset.bound = '1';
            sendBtn.addEventListener('click', () => {
                this.handleSendMessage();
            });
        }
        
        // 提及输入提示
        if (window.MentionManager && typeof MentionManager.setup === 'function') {
            MentionManager.setup();
        }
        
        const messageInput = document.getElementById('messageInput');
        if (messageInput && !messageInput.dataset.bound) {
            messageInput.dataset.bound = '1';
            messageInput.addEventListener('keypress', (event) => {
                if (event.key === 'Enter') {
                    // @ 浮层打开或刚完成 @ 选择时，不发送消息
                    if (window.MentionManager && MentionManager.shouldBlockSend()) {
                        event.preventDefault();
                        return;
                    }
                    this.handleSendMessage();
                }
            });
        }
    },

    setupLogoutListeners() {
        const logoutBtn = document.getElementById('logoutBtn');
        if (logoutBtn && !logoutBtn.dataset.bound) {
            logoutBtn.dataset.bound = '1';
            logoutBtn.addEventListener('click', () => {
                this.handleLogout();
            });
        }
    },

    setupImageUploadListeners() {
        const imageBtn = document.getElementById('imageBtn');
        const imageInput = document.getElementById('imageInput');
        
        if (imageBtn && imageInput) {
            imageBtn.addEventListener('click', () => {
                imageInput.click();
            });
            
            imageInput.addEventListener('change', (event) => {
                this.handleImageUpload(event);
            });
        }
    },

    handleSendMessage() {
        const messageInput = document.getElementById('messageInput');
        if (!messageInput) return;
        
        const content = messageInput.value.trim();
        if (content === '') return;
        
        ChatManager.sendMessage(content);
    },

    handleImageUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        if (!file.type.startsWith('image/')) {
            UIManager.showError('请选择图片文件！');
            return;
        }
        
        const maxSize = 5 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('图片大小不能超过5MB！');
            return;
        }
        
        const reader = new FileReader();

        if (window.ForumManager) window.ForumManager.showUploadProgress('上传图片中...');
        reader.onprogress = (e) => {
            if (e.lengthComputable && window.ForumManager) {
                window.ForumManager.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };

        reader.onload = (e) => {
            if (window.ForumManager) { window.ForumManager.updateUploadProgress(100); setTimeout(() => window.ForumManager.hideUploadProgress(), 300); }
            const imageDataUrl = e.target.result;
            ChatManager.sendMessage(imageDataUrl, 'image');
            event.target.value = '';
        };

        reader.onerror = () => {
            if (window.ForumManager) window.ForumManager.hideUploadProgress();
            UIManager.showError('图片读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    setupVideoUploadListeners() {
        const videoBtn = document.getElementById('videoBtn');
        const videoInput = document.getElementById('videoInput');

        if (videoBtn && videoInput) {
            videoBtn.addEventListener('click', () => {
                videoInput.click();
            });

            videoInput.addEventListener('change', (event) => {
                this.handleVideoUpload(event);
            });
        }
    },

    handleVideoUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (!file.type.startsWith('video/')) {
            UIManager.showError('请选择视频文件！');
            event.target.value = '';
            return;
        }

        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('视频大小不能超过100MB！');
            event.target.value = '';
            return;
        }

        const reader = new FileReader();

        if (window.ForumManager) window.ForumManager.showUploadProgress('上传视频中...');
        reader.onprogress = (e) => {
            if (e.lengthComputable && window.ForumManager) {
                window.ForumManager.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };

        reader.onload = (e) => {
            if (window.ForumManager) { window.ForumManager.updateUploadProgress(100); setTimeout(() => window.ForumManager.hideUploadProgress(), 300); }
            const videoDataUrl = e.target.result;
            ChatManager.sendMessage(videoDataUrl, 'video');
            event.target.value = '';
        };

        reader.onerror = () => {
            if (window.ForumManager) window.ForumManager.hideUploadProgress();
            UIManager.showError('视频读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    setupFileUploadListeners() {
        const fileBtn = document.getElementById('fileBtn');
        const fileInput = document.getElementById('fileInput');

        if (fileBtn && fileInput) {
            fileBtn.addEventListener('click', () => {
                fileInput.click();
            });

            fileInput.addEventListener('change', (event) => {
                this.handleFileUpload(event);
            });
        }
    },

    setupPrivateChatUploadListeners() {
        this.setupPrivateChatImageUpload();
        this.setupPrivateChatVideoUpload();
        this.setupPrivateChatFileUpload();
    },

    setupPrivateChatImageUpload() {
        const imageBtn = document.getElementById('privateChatImageBtn');
        const imageInput = document.getElementById('privateChatImageInput');
        
        if (imageBtn && imageInput) {
            imageBtn.addEventListener('click', () => {
                imageInput.click();
            });
            
            imageInput.addEventListener('change', (event) => {
                this.handlePrivateImageUpload(event);
            });
        }
    },

    handlePrivateImageUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        if (!file.type.startsWith('image/')) {
            UIManager.showError('请选择图片文件！');
            event.target.value = '';
            return;
        }
        
        const maxSize = 5 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('图片大小不能超过5MB！');
            event.target.value = '';
            return;
        }
        
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const imageDataUrl = e.target.result;
            if (window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                const friendId = window.UserManager ? window.UserManager.getCurrentPrivateFriendId() : null;
                if (friendId) {
                    window.ChatManager.sendPrivateMessage(friendId, imageDataUrl, 'image');
                } else {
                    UIManager.showError('未找到聊天对象');
                }
            }
            event.target.value = '';
        };

        reader.onerror = () => {
            UIManager.showError('图片读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    setupPrivateChatVideoUpload() {
        const videoBtn = document.getElementById('privateChatVideoBtn');
        const videoInput = document.getElementById('privateChatVideoInput');

        if (videoBtn && videoInput) {
            videoBtn.addEventListener('click', () => {
                videoInput.click();
            });

            videoInput.addEventListener('change', (event) => {
                this.handlePrivateVideoUpload(event);
            });
        }
    },

    handlePrivateVideoUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (!file.type.startsWith('video/')) {
            UIManager.showError('请选择视频文件！');
            event.target.value = '';
            return;
        }

        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('视频大小不能超过100MB！');
            event.target.value = '';
            return;
        }

        const reader = new FileReader();

        reader.onload = (e) => {
            const videoDataUrl = e.target.result;
            if (window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                const friendId = window.UserManager ? window.UserManager.getCurrentPrivateFriendId() : null;
                if (friendId) {
                    window.ChatManager.sendPrivateMessage(friendId, videoDataUrl, 'video');
                } else {
                    UIManager.showError('未找到聊天对象');
                }
            }
            event.target.value = '';
        };

        reader.onerror = () => {
            UIManager.showError('视频读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    setupPrivateChatFileUpload() {
        const fileBtn = document.getElementById('privateChatFileBtn');
        const fileInput = document.getElementById('privateChatFileInput');

        if (fileBtn && fileInput) {
            fileBtn.addEventListener('click', () => {
                fileInput.click();
            });

            fileInput.addEventListener('change', (event) => {
                this.handlePrivateFileUpload(event);
            });
        }
    },

    handlePrivateFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('文件大小不能超过100MB！');
            event.target.value = '';
            return;
        }

        const reader = new FileReader();

        reader.onload = (e) => {
            const fileDataUrl = e.target.result;
            const fileInfo = JSON.stringify({
                data: fileDataUrl,
                name: file.name,
                size: file.size
            });
            if (window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                const friendId = window.UserManager ? window.UserManager.getCurrentPrivateFriendId() : null;
                if (friendId) {
                    window.ChatManager.sendPrivateMessage(friendId, fileInfo, 'file');
                } else {
                    UIManager.showError('未找到聊天对象');
                }
            }
            event.target.value = '';
        };

        reader.onerror = () => {
            UIManager.showError('文件读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    handleFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError('文件大小不能超过100MB！');
            event.target.value = '';
            return;
        }

        const reader = new FileReader();

        if (window.ForumManager) window.ForumManager.showUploadProgress('上传文件中...');
        reader.onprogress = (e) => {
            if (e.lengthComputable && window.ForumManager) {
                window.ForumManager.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };

        reader.onload = (e) => {
            if (window.ForumManager) { window.ForumManager.updateUploadProgress(100); setTimeout(() => window.ForumManager.hideUploadProgress(), 300); }
            const fileDataUrl = e.target.result;
            const fileInfo = JSON.stringify({
                data: fileDataUrl,
                name: file.name,
                size: file.size
            });
            ChatManager.sendMessage(fileInfo, 'file');
            event.target.value = '';
        };

        reader.onerror = () => {
            if (window.ForumManager) window.ForumManager.hideUploadProgress();
            UIManager.showError('文件读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    handleLogout() {
        if (confirm('确定要退出聊天室吗？')) {
            this.logout();
        }
    },

    logout() {
        if (UserManager.currentUser) {
            UserManager.currentUser.status = UserManager.STATUS.OFFLINE;
            UserManager.currentUser.lastActive = Date.now();
            Storage.saveUserInfo(UserManager.currentUser);
        }
        
        WebSocketManager.disconnect();
        UserManager.logout();
        
        const appElement = document.getElementById('app');
        if (appElement) {
            appElement.style.display = 'none';
        }
        
        this.isLoggedIn = false;
        this.navigateTo('login', { tab: 'login' }, true);
    },

    simulateOnlineUsers() {
        const mockUsers = UserManager.getMockOnlineUsers();
        
        mockUsers.forEach(user => {
            UserManager.addOnlineUser(user);
        });
        
        UIManager.renderOnlineUsers();
    },

    getAppState() {
        return {
            initialized: this.initialized,
            isLoggedIn: this.isLoggedIn,
            currentUser: UserManager.getCurrentUser(),
            currentRoom: ChatManager.currentRoom,
            websocketStatus: WebSocketManager.getStatus(),
            onlineUserCount: UserManager.getOnlineUserCount()
        };
    },

    reset() {
        if (confirm('确定要重置应用吗？这将清除所有聊天记录和设置！')) {
            // 先清理定时器与事件监听，再重置各模块
            if (this._loginGuardTimer) clearInterval(this._loginGuardTimer);
            if (this._onOpenHandler) WebSocketManager.off('open', this._onOpenHandler);

            UserManager.reset();
            WebSocketManager.reset();
            ChatManager.reset();
            UIManager.reset();
            SettingsManager.reset();
            
            Storage.clearAll();
            
            this.initialized = false;
            this.isLoggedIn = false;
            
            this.init();
        }
    }
};

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = App;
} else {
    window.App = App;
}

