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
            this.setupRoomTitlePlacement();
            this.initialized = true;
            this.isInitialized = true;
            
            console.log('罗小黑聊天室应用初始化完成！');
        } catch (error) {
            console.error('应用初始化过程中发生错误:', error);
            UIManager.hideLoading();
        }
    },

    // 手机端把房间标题搬进顶部导航栏（桌面端放回聊天面板标题栏）
    setupRoomTitlePlacement() {
        const title = document.querySelector('.chat-panel-title');
        const head = document.querySelector('.chat-panel-head');
        const center = document.querySelector('.navbar-center');
        if (!title || !head || !center) return;

        const mq = window.matchMedia('(max-width: 767px)');
        const place = () => {
            if (mq.matches) {
                if (title.parentElement !== center) center.appendChild(title);
                document.body.classList.add('room-in-navbar');
            } else {
                if (title.parentElement !== head) head.appendChild(title);
                document.body.classList.remove('room-in-navbar');
            }
        };

        place();
        if (typeof mq.addEventListener === 'function') {
            mq.addEventListener('change', place);
        } else if (typeof mq.addListener === 'function') {
            mq.addListener(place);
        }
    },
    
    initRouter() {
        this.routerHistory = [];

        window.addEventListener('popstate', (event) => {
            const currentUser = UserManager.getCurrentUser();
            if (!currentUser) {
                // 游客浏览论坛时，前进/后退仍需留在论坛路由
                const parsed = this.parseHash(window.location.hash);
                if (this._isGuestForumState(parsed)) this.handleRouteChange(parsed);
                return;
            }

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

    // location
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
            case 'tz':
            case 't': {
                // 帖子 TZ 号短链：#tz/TZxxxxxx → 论坛帖子详情
                const tz = parts[1] ? decodeURIComponent(parts[1]) : '';
                return { view: 'forum', params: { view: 'thread', tz: tz, page: this._extractPage(parts, 2) } };
            }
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

        // 手机端不提供独立聊天室界面：已登录用户进入聊天室时自动转到论坛（电脑端保持原样）
        // 底部导航「聊天室」按钮带 mobileTab 标记，允许直接进入完整聊天室
        if (view === 'chat' && window.matchMedia && window.matchMedia('(max-width: 768px)').matches
            && UserManager.getCurrentUser() && !(params && params.mobileTab)) {
            view = 'forum';
            params = { view: 'home' };
        }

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
                    if (sub === 'thread' && params.tz && params.id == null) {
                        // 用 TZ 号打开帖子时保持短链形态
                        hash = `#tz/${encodeURIComponent(params.tz)}`;
                    } else {
                        if (params.id != null) hash += `/${encodeURIComponent(params.id)}`;
                        if (params.page && params.page > 1) hash += `/page/${params.page}`;
                    }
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

    // 允许游客只读浏览的论坛路由（管理/编辑器仍需登录）
    _isGuestForumState(state) {
        if (!state) return false;
        if (state.view === 'profile') return true;
        if (state.view !== 'forum') return false;
        const sub = (state.params && state.params.view) || 'home';
        return sub !== 'admin' && sub !== 'editor';
    },

    handleRouteChange(state) {
        if (!state || !state.view) return;

        if (state.view === 'login') {
            this.showLoginView(state.params || {});
            return;
        }

        const currentUser = UserManager.getCurrentUser();
        if (!currentUser && this.isInitialized && !this._isGuestForumState(state)) {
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
                    const titleMap = { login: '登录', register: '注册', forgot: '找回密码', site: '站点账号登录' };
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
            return;
        }
        // 插件系统按需加载：空闲时本应已预取，这里兜住「首屏刚出来就点插件入口」的情况
        if (window.__lxhLoad) {
            window.__lxhLoad('plugins', () => {
                if (window.PluginManager && typeof window.PluginManager.openPluginCenter === 'function') {
                    window.PluginManager.openPluginCenter();
                }
            });
        }
    },
    
    showChatView(room) {
        if (room === 'forum') {
            this.showForumView({ view: 'home' });
            return;
        }
        // 登录页 hash（#chat/login）不是真实房间：回落到默认房间，
        // 否则会 join_room('login')，导致历史消息、在线列表都加载失败
        if (!room || room === 'login') {
            room = 'general';
            try {
                window.history.replaceState({ view: 'chat', params: { room } }, '', '#chat/general');
            } catch (e) {}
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

        if (!window.ForumManager) {
            // 论坛脚本按需加载：首次进入论坛时才下载，到位后重新走一遍本方法
            if (window.__lxhLoad) {
                const self = this;
                window.__lxhLoad('forum', () => {
                    if (window.ForumManager) self.showForumView(params);
                });
            }
            return;
        }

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
                    if (params.tz && id == null) ForumManager.goThreadByTz(params.tz, page);
                    else ForumManager.goThread(id, page);
                    break;
                case 'search':
                    ForumManager.goSearch(id, page);
                    break;
                case 'admin':
                    ForumManager.goAdmin();
                    break;
                case 'feedback':
                    ForumManager.goFeedback(id || undefined);
                    break;
                case 'messages':
                    ForumManager.goMessages(id || undefined);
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
        
        // 本地开发时连接本地服务，线上仍走正式服务器
        // Toy 托管在 bilibili 域下：由 index.html 里的 __CHAT_WS_URL 指回聊天室服务器
        const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        const wsUrl = window.__CHAT_WS_URL
            || (isLocal ? 'ws://localhost:8080/ws' : `wss://${location.host}/xiaoheiwo/chat/ws`);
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
            if (this._isGuestForumState(parsed)) {
                // 论坛只读路由：未登录直接进入，点击登录后再走登录流程
                this.initGuestForum(parsed.params || {});
            } else if (parsed && parsed.view === 'login') {
                this.showLoginView(parsed.params || {});
            } else if (!parsed) {
                const isMobile = !!(window.matchMedia && window.matchMedia('(max-width: 768px)').matches);
                if (isMobile) {
                    // 手机端不提供完整聊天室界面：未登录直接落地论坛，可只读浏览
                    window.history.replaceState({ view: 'forum', params: { view: 'home' } }, '', '#forum/home');
                    this.initGuestForum({ view: 'home' });
                } else {
                    // 电脑端：留在聊天室，未登录就弹登录框；等通行证 SSO 自动登录完成后进入聊天室
                    const room = ChatManager.currentRoom || 'general';
                    window.history.replaceState({ view: 'chat', params: { room } }, '', '#chat/' + room);
                    if (window.UIManager && typeof UIManager.hideLoading === 'function') {
                        UIManager.hideLoading();
                    }
                    this.isGuest = true;
                    this.showLoginView({ tab: 'login' });
                    this.watchAutoLogin();
                }
            } else {
                this.showLoginView({ tab: 'login' });
            }
        }
        
        this.startLoginGuard();
    },

    // 通行证 SSO 自动登录是异步的（页面打开后才开始）：
    // 电脑端未登录先停在聊天室时，等自动登录完成再进入聊天室，避免停在登录框。
    watchAutoLogin() {
        if (this._autoLoginTimer) clearInterval(this._autoLoginTimer);
        const startedAt = Date.now();
        this._autoLoginTimer = setInterval(() => {
            if (UserManager.getCurrentUser()) {
                clearInterval(this._autoLoginTimer);
                this._autoLoginTimer = null;
                if (this.isLoggedIn) return;
                this.isGuest = false;
                if (window.UIManager && typeof UIManager.closeModal === 'function') {
                    UIManager.closeModal('loginModal');
                }
                this.initAfterLogin();
                const parsed = this.parseHash(window.location.hash);
                if (!parsed || parsed.view === 'login' || parsed.view === 'chat') {
                    this.navigateTo('chat', { room: ChatManager.currentRoom || 'general' }, true);
                }
                return;
            }
            if (Date.now() - startedAt > 15000) {
                clearInterval(this._autoLoginTimer);
                this._autoLoginTimer = null;
            }
        }, 400);
    },

    // 游客进入论坛：不初始化聊天室，只渲染论坛并保留登录入口
    initGuestForum(params) {
        this.isGuest = true;
        if (window.UIManager && typeof UIManager.hideLoading === 'function') {
            UIManager.hideLoading();
        }
        WebSocketManager.connect();
        // 等 ForumManager.init 先完成，避免论坛视图初始化顺序问题
        setTimeout(() => this.showForumView(params || {}), 0);
    },

    startLoginGuard() {
        // 保存定时器句柄并先清理旧的，避免重复登录时累积多个轮询
        if (this._loginGuardTimer) clearInterval(this._loginGuardTimer);
        this._loginGuardTimer = setInterval(() => {
            const currentUser = UserManager.getCurrentUser();
            const loginModal = document.getElementById('loginModal');
            
            // 游客浏览论坛时不要弹出登录框
            if (!currentUser && this._isGuestForumState(this.parseHash(window.location.hash))) {
                return;
            }
            
            if (!currentUser && (!loginModal || loginModal.style.display !== 'flex')) {
                console.log('[登录守卫] 用户未登录，重新显示登录模态框');
                UIManager.showLoginModal();
            }
        }, 3000);
    },

    initAfterLogin() {
        this.isLoggedIn = true;
        this.isGuest = false;
        const appElement = document.getElementById('app');
        if (appElement) {
            appElement.style.display = 'flex';
        }

        if (window.UIManager && UIManager._updateAppHeight) {
            UIManager._updateAppHeight();
        }

        UIManager.updateUserInfo();
        // 从论坛跳转登录后返回论坛时，刷新论坛顶栏的用户信息
        if (window.ForumManager && ForumManager.active && typeof ForumManager.updateUserInfo === 'function') {
            ForumManager.updateUserInfo();
        }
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
        this.setupDragDropUpload();
        
        WebSocketManager.connect();

        const autoReLogin = async () => {
            // 手动登录已在 loginResult 中完成服务端认证，不再重复发送 login
            if (WebSocketManager.isAuthenticated) return;
            const currentUser = UserManager.getCurrentUser();
            if (!currentUser) return;
            // 本标签页已被别处登录顶下线：不要自动重登，否则会和另一端来回互踢
            try { if (sessionStorage.getItem('xhw_kicked') === '1') return; } catch (e) {}
            // 优先用服务端下发的会话令牌恢复登录：邮箱验证码/第三方登录的账号没有密码，
            // 以前只认密码，导致这类用户一刷新就「被退出登录」。
            let token = '';
            try { token = localStorage.getItem('xhw_session_token') || ''; } catch (e) { token = ''; }
            if (token || currentUser.password) {
                this._sessionRestorePending = true;
                // 页面恢复会话时直接接管：同账号其他页面会被顶下线并收到提示
                // sessionRestore 登录由服务端放宽人机验证（自写验证码无需参与自动恢复）
                // Toy 内要声明 device='toy'，否则会占用网页端连接槽，把网页端顶下线
                const loginDevice = window.__CHAT_API_BASE ? 'toy' : 'web';
                WebSocketManager.sendLogin(currentUser.username, currentUser.password || '', true, '', '', true, token, loginDevice);
            } else if (!window.__CHAT_API_BASE) {
                // 有用户信息但没令牌也没密码，服务端恢复不了登录态
                if (currentUser.isSso) {
                    setTimeout(() => {
                        if (!WebSocketManager.isAuthenticated) this._dropStaleLogin('登录状态已失效，请重新登录');
                    }, 6000);
                } else {
                    this._dropStaleLogin('登录状态已失效，请重新登录');
                }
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

    setupSessionListeners() {
        // 同账号在其他页面登录，当前页面被顶下线
        if (this._sessionListenersBound) return;
        this._sessionListenersBound = true;

        WebSocketManager.on('sessionKicked', (data) => {
            const msg = (data && data.message) || '您的账号已在另一处登录，当前页面已自动退出。';
            try { alert(msg); } catch (e) {}
            this.logout();
            // 注意：不能清 localStorage —— 同浏览器其他标签页可能正是刚登录成功的那一端，
            // 清掉会把它的登录态一起毁掉。这里只在本标签页打标记，阻止本页刷新后自动重登互踢。
            try { sessionStorage.setItem('xhw_kicked', '1'); } catch (e) {}
        });

        // 服务器/frp 掉线：给出明确提示，长时间未恢复则提示服务器离线
        WebSocketManager.on('close', () => {
            if (!WebSocketManager.hasEverOpened) return;
            if (!this._disconnectedAt) this._disconnectedAt = Date.now();
            if (this._serverOfflineShown) return;
            UIManager.showConnectionBanner('网络连接已断开，正在重新连接…', 'reconnecting', false);
            this.scheduleServerOfflineNotice();
        });

        WebSocketManager.on('reconnecting', () => {
            if (this._serverOfflineShown) return;
            UIManager.showConnectionBanner('网络连接已断开，正在重新连接…', 'reconnecting', false);
        });

        WebSocketManager.on('open', () => {
            this._disconnectedAt = 0;
            this._serverOfflineShown = false;
            if (this._offlineNoticeTimer) {
                clearTimeout(this._offlineNoticeTimer);
                this._offlineNoticeTimer = null;
            }
            if (UIManager.isConnectionBannerVisible()) UIManager.showConnectionRestored();
        });

        WebSocketManager.on('reconnectFailed', () => {
            if (this._serverOfflineShown) return;
            UIManager.showConnectionBanner('连接已断开，正在等待服务器恢复…', 'reconnecting', false);
            this.scheduleServerOfflineNotice();
        });

        // 服务端拒绝访客进入房间/发消息：给自动重登和 SSO 留出缓冲，仍未认证则退回登录页
        WebSocketManager.on('authRequired', () => {
            // 游客浏览论坛/停在登录页/电脑端刚落地的聊天室视图时忽略聊天室的登录要求
            // （登录页需要保持连接以领取人机验证挑战）
            const parsed = this.parseHash(window.location.hash);
            if (!UserManager.getCurrentUser() && (parsed.view === 'login' || this.isGuest || this._isGuestForumState(parsed))) {
                return;
            }
            if (this._authRequiredTimer) clearTimeout(this._authRequiredTimer);
            // Toy 内补登由 toy-login.js 负责（Toy 账号没有密码，重连靠 toyOpenId 静默补登），
            // 这里再强制踢回登录页会导致「点底部导航就退回登录页」
            if (window.__CHAT_API_BASE) return;
            this._authRequiredTimer = setTimeout(() => {
                this._authRequiredTimer = null;
                if (WebSocketManager.isAuthenticated) return;
                UIManager.showError('请先登录后再进入聊天室');
                UserManager.currentUser = null;
                try { Storage.removeUserInfo(); } catch (e) {}
                this.logout();
            }, 5000);
        });

        WebSocketManager.on('loginResult', (data) => {
            if (!data || !data.success) {
                // 自动恢复会话失败（令牌过期/密码失效/账号被改）：不要留在「假登录」状态，
                // 否则房间列表、在线人数、插件都不会加载，用户还以为自己登录着。
                if (this._sessionRestorePending && !(data && data.needConfirm) && !window.__CHAT_API_BASE) {
                    this._sessionRestorePending = false;
                    this._dropStaleLogin((data && data.message) || '登录状态已失效，请重新登录');
                } else {
                    this._sessionRestorePending = false;
                }
                return;
            }
            this._sessionRestorePending = false;
            // 手动登录成功：解除本标签页的「被顶下线」标记，恢复自动重登能力
            try { sessionStorage.removeItem('xhw_kicked'); } catch (e) {}
            // 用户重新登录成功后，恢复通行证 SSO 自动登录
            try { localStorage.removeItem('xhw_manual_logout'); } catch (e) {}
            // 访客尝试进入被拒后完成自动重登：补上房间载入与历史消息
            if (this._authRequiredTimer) {
                clearTimeout(this._authRequiredTimer);
                this._authRequiredTimer = null;
                const known = typeof ChatManager.getKnownHistorySummary === 'function'
                    ? ChatManager.getKnownHistorySummary(ChatManager.currentRoom) : null;
                WebSocketManager.joinRoom(ChatManager.currentRoom, known);
                if (typeof WebSocketManager.sendGetHistory === 'function') {
                    WebSocketManager.sendGetHistory(ChatManager.currentRoom, 500, known);
                }
            }
            // 登录成功后再加载小程序：init() 时用户未认证，installMiniprogram 会被 _canLoadPlugin 拦截
            if (window.PluginManager && typeof window.PluginManager.autoLoadMiniprograms === 'function') {
                window.PluginManager.autoLoadMiniprograms().catch((e) => console.warn('[小程序] 登录后重新加载失败:', e));
            }
            // 自动登录完成前若已进入论坛，补拉一次数据，避免空白
            if (window.ForumManager && ForumManager.active && typeof ForumManager.loadHome === 'function') {
                try { ForumManager.loadHome(); } catch (e) { console.warn('[论坛] 登录后刷新失败:', e); }
            }
        });
    },

    // 本地还留着「已登录」痕迹但服务端没能认证：清掉并回登录页，避免假登录导致房间/插件不加载
    _dropStaleLogin(message) {
        if (WebSocketManager.isAuthenticated) return;
        UserManager.currentUser = null;
        try { Storage.removeUserInfo(); } catch (e) {}
        try { localStorage.removeItem('xhw_session_token'); } catch (e) {}
        if (window.UIManager && typeof UIManager.showError === 'function') {
            UIManager.showError(message || '登录状态已失效，请重新登录');
        }
        this.logout(true);
    },

    setupMainEventListeners() {
        // 防止重复初始化时重复绑定卸载监听器
        if (this._mainEventsBound) return;
        this._mainEventsBound = true;

        this.setupSessionListeners();

        // 在线小灯：WebSocket 连接状态变化时实时刷新服务器状态灯（open/close/reconnecting）
        const refreshStatusLights = () => {
            if (window.UIManager && typeof UIManager.updateSystemInfo === 'function') {
                UIManager.updateSystemInfo();
            }
            if (window.UIManager && typeof UIManager.updateUserInfo === 'function') {
                UIManager.updateUserInfo();
            }
        };
        WebSocketManager.on('open', refreshStatusLights);
        WebSocketManager.on('close', refreshStatusLights);
        WebSocketManager.on('reconnecting', refreshStatusLights);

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
                UserManager.updateCurrentUser({ title: data.title || '', titleColor: data.titleColor || '' });
                if (UIManager && UIManager.renderOnlineUsers) UIManager.renderOnlineUsers();
                if (UIManager && UIManager.updateUserInfo) UIManager.updateUserInfo();
            }
            if (window.ForumManager && typeof ForumManager.toast === 'function') {
                ForumManager.toast(data.message || ('恭喜获得专属头衔：' + data.title), 'success');
            }
        });

        // 管理员赋予/撤销头衔后，其他在线客户端即时替换已渲染标签，无需手动刷新
        WebSocketManager.on('userTitleUpdated', (data) => {
            if (!data || !data.userId) return;
            const id = String(data.userId);
            const title = data.title || '';
            const titleColor = data.titleColor || '';
            const patch = (u) => {
                if (u && String(u.id) === id) {
                    u.title = title;
                    u.titleColor = titleColor;
                }
            };
            if (window.UserManager) {
                if (UserManager.onlineUsers && UserManager.onlineUsers.has(id)) patch(UserManager.onlineUsers.get(id));
                if (UserManager.friends && UserManager.friends.has(id)) patch(UserManager.friends.get(id));
                const cur = UserManager.getCurrentUser();
                if (cur && String(cur.id) === id) UserManager.updateCurrentUser({ title: title, titleColor: titleColor });
            }
            if (window.ForumManager && ForumManager._lastProfileUser) patch(ForumManager._lastProfileUser);
            if (window.Utils && typeof Utils.applyUserBadgeUpdate === 'function') {
                Utils.applyUserBadgeUpdate(id, title, titleColor);
            }
            ['profileTitleBadge', 'privateChatTitleBadge'].forEach((badgeId) => {
                const el = document.getElementById(badgeId);
                if (!el || String(el.dataset.badgeUserId || '') !== id) return;
                if (!title) { el.remove(); return; }
                const lv = Number(el.dataset.level) || 0;
                el.textContent = (lv ? 'LV' + lv + ' ' : '') + title;
                Utils.applyTitleBadgeColor(el, titleColor);
            });
        });

        this.setupImageViewer();
    },

    setupImageViewer() {
        const viewer = document.getElementById('imageViewer');
        const viewerImg = document.getElementById('imageViewerImg');

        if (!viewer || !viewerImg) return;

        const handleImageClick = (e) => {
            if (e.target.classList.contains('message-image')) {
                viewerImg.src = e.target.src;
                viewer.classList.add('active');
            }
        };

        // 全文档委托：聊天室、私聊、论坛内嵌小窗等动态区域的图片统一在应用内查看
        document.addEventListener('click', handleImageClick);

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

        // 限时禁言：客户端先行拦截，避免无效发送
        if (UIManager.muteState && UIManager.muteState.until > Date.now()) {
            UIManager.showError(`您已被禁言，${UIManager.formatMuteRemaining(UIManager.muteState.until)}后自动解除`);
            return;
        }
        
        const content = messageInput.value.trim();
        if (content === '') return;

        // 编辑模式：发送即提交修改，不产生新消息
        if (ChatManager.editingMessage) {
            ChatManager.submitEditMessage(content);
            return;
        }
        
        ChatManager.sendMessage(content);
    },

    // 访客（服务端未认证）不能发送图片/视频/文件
    _canSendAttachment() {
        if (UIManager.muteState && UIManager.muteState.until > Date.now()) {
            UIManager.showError(`您已被禁言，${UIManager.formatMuteRemaining(UIManager.muteState.until)}后自动解除`);
            return false;
        }
        if (WebSocketManager.isAuthenticated) return true;
        UIManager.showError('请先登录后再发送图片、视频或文件');
        return false;
    },

    // 聊天图片压缩
    compressChatImage(file, callback) {
        const MAX_BYTES = 5 * 1024 * 1024;
        const rawRead = () => {
            const reader = new FileReader();
            reader.onload = (e) => callback(e.target.result);
            reader.onerror = () => callback(null);
            reader.readAsDataURL(file);
        };
        if (file.type === 'image/gif' || file.type === 'image/svg+xml') { rawRead(); return; }
        const reader = new FileReader();
        reader.onload = (e) => {
            const original = e.target.result;
            if (typeof file.size === 'number' && file.size <= MAX_BYTES) {
                callback(original);
                return;
            }
            const img = new Image();
            img.onload = () => {
                try {
                    const dataUrlBytes = (url) => {
                        const comma = url.indexOf(',');
                        return comma < 0 ? url.length : Math.floor((url.length - comma - 1) * 0.75);
                    };
                    const render = (maxSide, quality) => {
                        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
                        const w = Math.max(1, Math.round(img.width * scale));
                        const h = Math.max(1, Math.round(img.height * scale));
                        const canvas = document.createElement('canvas');
                        canvas.width = w;
                        canvas.height = h;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#fff'; // PNG 透明区转 JPEG 时补白底，避免变黑
                        ctx.fillRect(0, 0, w, h);
                        ctx.drawImage(img, 0, 0, w, h);
                        return canvas.toDataURL('image/jpeg', quality);
                    };
                    let best = null;
                    for (const maxSide of [2560, 1920, 1440, 1280]) {
                        let quality = 0.92;
                        for (let i = 0; i < 3; i++) {
                            const out = render(maxSide, quality);
                            best = out;
                            const bytes = dataUrlBytes(out);
                            if (bytes <= MAX_BYTES) { callback(out); return; }
                            // 体积大致与质量线性相关，按比例预估下一次质量
                            quality = Math.max(0.55, Math.min(0.92, quality * Math.sqrt(MAX_BYTES / bytes)));
                        }
                    }
                    callback(best && dataUrlBytes(best) <= MAX_BYTES ? best : null);
                } catch (err) {
                    callback(original);
                }
            };
            img.onerror = () => callback(original);
            img.src = original;
        };
        reader.onerror = () => callback(null);
        reader.readAsDataURL(file);
    },

    handleImageUpload(event) {
        const file = event.target.files[0];
        if (!file) return;

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }
        
        if (!file.type.startsWith('image/')) {
            UIManager.showError('请选择图片文件！');
            event.target.value = '';
            return;
        }

        // 超大原图保护：压缩前限制 50MB，避免浏览器解码卡死
        if (file.size > 50 * 1024 * 1024) {
            UIManager.showError('图片不能超过50MB！');
            event.target.value = '';
            return;
        }

        if (window.ForumManager) window.ForumManager.showUploadProgress('处理图片中...');
        this.compressChatImage(file, (imageDataUrl) => {
            if (window.ForumManager) { window.ForumManager.hideUploadProgress(); }
            if (!imageDataUrl) {
                UIManager.showError('图片压缩失败或压缩后仍超过5MB！');
                event.target.value = '';
                return;
            }
            ChatManager.sendMessage(imageDataUrl, 'image');
            event.target.value = '';
        });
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

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }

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

    // ===== 拖拽上传：把文件拖进聊天区即可发送，一次最多 9 个 =====
    setupDragDropUpload() {
        const chatArea = document.querySelector('.chat-area');
        if (!chatArea || chatArea.dataset.dropBound) return;
        chatArea.dataset.dropBound = '1';

        const overlay = document.createElement('div');
        overlay.className = 'chat-drop-overlay';
        overlay.innerHTML = '<div class="chat-drop-inner"><i class="fas fa-cloud-upload-alt"></i><span class="chat-drop-title">松开即可发送</span><span class="chat-drop-sub">最多 9 个文件</span></div>';
        chatArea.appendChild(overlay);

        let dragDepth = 0;
        const hasFiles = (e) => {
            const dt = e.dataTransfer;
            return !!dt && Array.from(dt.types || []).indexOf('Files') !== -1;
        };
        const hide = () => {
            chatArea.classList.remove('drop-active');
            dragDepth = 0;
        };

        chatArea.addEventListener('dragenter', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            dragDepth++;
            chatArea.classList.add('drop-active');
        });
        chatArea.addEventListener('dragover', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
        });
        chatArea.addEventListener('dragleave', (e) => {
            if (!hasFiles(e)) return;
            dragDepth = Math.max(0, dragDepth - 1);
            if (dragDepth === 0 || !chatArea.contains(e.relatedTarget)) hide();
        });
        chatArea.addEventListener('drop', (e) => {
            if (!hasFiles(e)) return;
            e.preventDefault();
            hide();
            const all = Array.from(e.dataTransfer.files || []);
            if (!all.length) return;
            if (all.length > 9) {
                UIManager.showError('一次最多上传 9 个文件，已取前 9 个');
            }
            this.handleDroppedFiles(all.slice(0, 9));
        });
    },

    async handleDroppedFiles(files) {
        if (!this._canSendAttachment()) return;

        const privateHeader = document.getElementById('privateChatHeader');
        const privateOpen = !!(privateHeader && !privateHeader.classList.contains('hidden'));
        const friendId = privateOpen
            ? (window.UserManager ? UserManager.getCurrentPrivateFriendId() : null)
            : null;
        if (privateOpen && !friendId) {
            UIManager.showError('未找到聊天对象');
            return;
        }

        for (const file of files) {
            try {
                if (file.type.startsWith('image/')) {
                    await this.sendDroppedImage(file, friendId);
                } else if (file.type.startsWith('video/')) {
                    await this.sendDroppedBlob(file, 'video', friendId);
                } else {
                    await this.sendDroppedBlob(file, 'file', friendId);
                }
            } catch (err) {
                console.error('[拖拽上传] 发送失败:', err);
                UIManager.showError(`「${file.name}」发送失败`);
            }
        }
    },

    sendDroppedImage(file, friendId) {
        return new Promise((resolve) => {
            const notify = (imageDataUrl) => {
                if (!imageDataUrl) {
                    UIManager.showError(`「${file.name}」压缩失败或压缩后仍超过5MB`);
                    resolve();
                    return;
                }
                if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                    window.ChatManager.sendPrivateMessage(friendId, imageDataUrl, 'image');
                } else {
                    ChatManager.sendMessage(imageDataUrl, 'image');
                }
                resolve();
            };
            if (!file.type.startsWith('image/')) { resolve(); return; }
            if (file.size > 50 * 1024 * 1024) {
                UIManager.showError(`「${file.name}」超过50MB，已跳过`);
                resolve();
                return;
            }
            this.compressChatImage(file, notify);
        });
    },

    sendDroppedBlob(file, type, friendId) {
        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            UIManager.showError(`「${file.name}」超过100MB，已跳过`);
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                const dataUrl = e.target.result;
                if (type === 'file') {
                    const fileInfo = JSON.stringify({
                        data: dataUrl,
                        name: file.name,
                        size: file.size
                    });
                    if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                        window.ChatManager.sendPrivateMessage(friendId, fileInfo, 'file');
                    } else {
                        ChatManager.sendMessage(fileInfo, 'file');
                    }
                } else if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                    window.ChatManager.sendPrivateMessage(friendId, dataUrl, 'video');
                } else {
                    ChatManager.sendMessage(dataUrl, 'video');
                }
                resolve();
            };
            reader.onerror = () => {
                UIManager.showError(`「${file.name}」读取失败`);
                resolve();
            };
            reader.readAsDataURL(file);
        });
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

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }
        
        if (!file.type.startsWith('image/')) {
            UIManager.showError('请选择图片文件！');
            event.target.value = '';
            return;
        }
        
        // 超过 5MB 由 compressChatImage 自动压缩；这里只挡超大原图
        if (file.size > 50 * 1024 * 1024) {
            UIManager.showError('图片不能超过50MB！');
            event.target.value = '';
            return;
        }
        
        this.compressChatImage(file, (imageDataUrl) => {
            if (!imageDataUrl) {
                UIManager.showError('图片压缩失败或压缩后仍超过5MB！');
                event.target.value = '';
                return;
            }
            if (window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                const friendId = window.UserManager ? window.UserManager.getCurrentPrivateFriendId() : null;
                if (friendId) {
                    window.ChatManager.sendPrivateMessage(friendId, imageDataUrl, 'image');
                } else {
                    UIManager.showError('未找到聊天对象');
                }
            }
            event.target.value = '';
        });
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

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }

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

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }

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

        if (!this._canSendAttachment()) {
            event.target.value = '';
            return;
        }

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

    // 掉线超过 60 秒仍没恢复：判定服务器离线，提示联系管理员
    scheduleServerOfflineNotice() {
        if (this._serverOfflineShown) return;
        const OFFLINE_NOTICE_MS = 60000;
        const since = this._disconnectedAt || Date.now();
        const wait = Math.max(0, OFFLINE_NOTICE_MS - (Date.now() - since));
        if (this._offlineNoticeTimer) {
            clearTimeout(this._offlineNoticeTimer);
            this._offlineNoticeTimer = null;
        }
        this._offlineNoticeTimer = setTimeout(() => {
            this._offlineNoticeTimer = null;
            this._serverOfflineShown = true;
            if (window.UIManager) {
                // 现在客户端会一直重试到恢复，所以这里不再说"请联系管理员"，
                // 并且区分「自己断网」和「服务器没响应」——后者才是真要人处理的情况
                const selfOffline = (typeof navigator !== 'undefined' && navigator.onLine === false);
                UIManager.showConnectionBanner(
                    selfOffline ? '网络已断开，恢复后会自动重连' : '服务器暂无响应，正在持续重试…',
                    'offline',
                    true
                );
            }
        }, wait);
    },

    // 站内确认弹层：B站 Toy / 手机 webview 内原生 confirm 会被静默拦截（直接返回 false），
    // 表现就是「点了退出登录没反应」，所以这里统一改用页面内确认框
    confirmAction(options) {
        const opt = typeof options === 'string' ? { message: options } : (options || {});
        if (window.ForumManager && typeof ForumManager.showConfirmDialog === 'function') {
            return ForumManager.showConfirmDialog(opt);
        }
        return Promise.resolve(window.confirm(opt.message || '确定执行该操作吗？'));
    },

    confirmLogout() {
        if (!UserManager.getCurrentUser()) return;
        this.confirmAction({
            message: '确定要退出登录吗？',
            confirmText: '退出登录',
            cancelText: '取消',
            danger: true
        }).then((ok) => {
            if (ok) this.logout(true);
        });
    },

    handleLogout() {
        this.confirmLogout();
    },

    logout(clearSession) {
        if (this._authRequiredTimer) {
            clearTimeout(this._authRequiredTimer);
            this._authRequiredTimer = null;
        }
        if (UserManager.currentUser && !clearSession) {
            UserManager.currentUser.status = UserManager.STATUS.OFFLINE;
            UserManager.currentUser.lastActive = Date.now();
            Storage.saveUserInfo(UserManager.currentUser);
        }
        
        if (window.AuthManager && typeof AuthManager.logout === 'function') AuthManager.logout();
        WebSocketManager.disconnect();
        UserManager.logout();

        // 主动退出：清掉本机保存的登录态与会话令牌，刷新后不再自动登录
        if (clearSession) {
            try { Storage.removeUserInfo(); } catch (e) {}
            try { localStorage.removeItem('xhw_session_token'); } catch (e) {}
            // 阻止刷新后通行证 SSO 再次自动登录
            try { localStorage.setItem('xhw_manual_logout', '1'); } catch (e) {}
        }
        
        const appElement = document.getElementById('app');
        if (appElement) {
            appElement.style.display = 'none';
        }
        
        this.isLoggedIn = false;
        this.navigateTo('login', { tab: 'login' }, true);

        // 退出后旧的人机验证已被登录消费，必须清空并重新领取挑战，
        // 否则重新登录会一直提示「人机验证未通过」，只能刷新页面。
        if (window.UIManager) {
            ['login', 'register', 'forgot'].forEach(key => {
                if (typeof UIManager.clearHumanVerifyState === 'function') UIManager.clearHumanVerifyState(key);
            });
        }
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
    // 低性能设备或省流模式：关闭毛玻璃等重特效
    const lowPerf =
        (navigator.deviceMemory && navigator.deviceMemory <= 4) ||
        (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 4) ||
        (navigator.connection && navigator.connection.saveData);
    if (lowPerf) document.documentElement.classList.add('low-perf');
    App.init();
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = App;
} else {
    window.App = App;
}

