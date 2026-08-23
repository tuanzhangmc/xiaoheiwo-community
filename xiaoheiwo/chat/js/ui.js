const UIManager = {
    
    init() {

        this.initTheme();


        this.setupEventListeners();


        this.setupViewportHandling();


        this.initModals();


        this.initSettingsPanel();


        this.initEmojiPanel();


        this.initRooms();


        this.bindSidebarTabs();


        this.bindSettingsTabs();


        this.bindProfileEvents();


        this.bindFriendEvents();


        this.bindPrivateChatEvents();


        this.bindAdminPanelEvents();


        this.hideLoading();
    },

    
    setupEventListeners() {

        document.addEventListener('click', (event) => {

            const settingsPanel = document.getElementById('settingsPanel');
            if (event.target === settingsPanel) {
                if (window.location.hash === '#settings') {
                    window.history.replaceState(null, '', window.location.pathname);
                }
                this.closeSettingsPanel();
            }


            const closeModalBtn = event.target.closest('.modal-close[data-modal]');
            if (closeModalBtn) {
                this.closeModal(closeModalBtn.dataset.modal);
                return;
            }


            const emojiPanel = document.getElementById('emojiPanel');
            if (emojiPanel && emojiPanel.classList.contains('open')) {
                // 点发送按钮不关面板（QQ 行为：发送后面板保持展开，可连续发表情）
                if (event.target.closest('#sendBtn') || event.target.closest('#privateChatSendBtn')) return;
                if (!emojiPanel.contains(event.target) &&
                    event.target.id !== 'emojiBtn' &&
                    event.target.id !== 'privateChatEmojiBtn' &&
                    !event.target.closest('#emojiBtn') &&
                    !event.target.closest('#privateChatEmojiBtn')) {
                    this.closeEmojiPanel();
                }
            }
        });

        // 键盘互斥：输入框聚焦时收起表情面板（手机端点输入框弹键盘）
        document.addEventListener('focusin', (event) => {
            const t = event.target;
            if (t && (t.id === 'messageInput' || t.id === 'privateChatInput' ||
                      t.id === 'forumEditorContent' || t.id === 'forumReplyContent' ||
                      t.id === 'timelineComposerInput')) {
                const emojiPanel = document.getElementById('emojiPanel');
                if (emojiPanel && emojiPanel.classList.contains('open')) {
                    this.closeEmojiPanel();
                }
                const forumEmojiPanel = document.getElementById('forumEmojiPanel');
                if (forumEmojiPanel && forumEmojiPanel.style.display !== 'none') {
                    forumEmojiPanel.style.display = 'none';
                }
            }
        });
        
        
        window.addEventListener('resize', Utils.debounce(() => {
            this.handleWindowResize();
        }, 250));
        
        
        window.addEventListener('scroll', Utils.throttle(() => {
            this.handleScroll();
        }, 100));
    },

    setupViewportHandling() {
        const updateAppHeight = () => {
            const vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
            document.documentElement.style.setProperty('--app-height', vh + 'px');
            const app = document.getElementById('app');
            if (app && app.style.display !== 'none') {
                app.style.height = vh + 'px';
            }
            const privateChat = document.getElementById('privateChatPage');
            if (privateChat && !privateChat.classList.contains('hidden')) {
                privateChat.style.height = vh + 'px';
            }
        };

        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', Utils.debounce(() => {
                updateAppHeight();
                this.handleWindowResize();
            }, 100));
            window.visualViewport.addEventListener('scroll', Utils.debounce(() => {
                updateAppHeight();
            }, 100));
        }

        updateAppHeight();
        this._updateAppHeight = updateAppHeight;
    },

    
    initTheme() {
        const settings = Storage.getSettings();
        this.applyTheme(settings.theme);
    },

    
    applyTheme(theme) {
        const root = document.documentElement;
        
        
        Storage.updateSettings({ theme });
        
        if (theme === 'auto') {
            const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
            root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
        } else {
            root.setAttribute('data-theme', theme);
        }
        
        
        const themeChangeEvent = new CustomEvent('themeChange', {
            detail: { theme: theme }
        });
        document.dispatchEvent(themeChangeEvent);
        
        
        this.updateSystemAvatars();
    },

    updateSystemAvatars() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const systemAvatarUrl = `assets/images/${isDark ? 'system2' : 'system'}.png`;
        const avatars = document.querySelectorAll('img[src*="system"], img[data-avatar="system"]');
        avatars.forEach(img => {
            img.src = systemAvatarUrl;
            img.dataset.avatar = 'system';
        });
    },

    
    initModals() {
        const loginModal = document.getElementById('loginModal');
        if (loginModal) {
            const closeBtn = loginModal.querySelector('.close');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => {
                    this.closeModal('loginModal');
                });
            }
            
            const authTabs = loginModal.querySelectorAll('.auth-tab');
            authTabs.forEach(tab => {
                tab.addEventListener('click', () => {
                    authTabs.forEach(t => t.classList.remove('active'));
                    tab.classList.add('active');
                    
                    const authForms = loginModal.querySelectorAll('.auth-form');
                    authForms.forEach(form => form.classList.remove('active'));
                    
                    const tabName = tab.dataset.tab;
                    const targetForm = document.getElementById(tabName + 'Form');
                    if (targetForm) {
                        targetForm.classList.add('active');
                    }
                    
                    const loginMethods = document.getElementById('loginMethods');
                    if (loginMethods) {
                        loginMethods.style.display = tabName === 'login' ? 'flex' : 'none';
                    }
                    
                    const titleEl = loginModal.querySelector('.login-title');
                    if (titleEl) {
                        const titleMap = { login: '登录', register: '注册', forgot: '找回密码' };
                        titleEl.textContent = titleMap[tabName] || '登录';
                    }
                    
                    if (window.App && App.navigateTo) {
                        App.navigateTo('login', { tab: tabName }, true);
                    }
                });
            });
            
            const loginMethods = document.getElementById('loginMethods');
            if (loginMethods) {
                loginMethods.style.display = 'flex';
                const methodBtns = loginMethods.querySelectorAll('.login-method-btn');
                methodBtns.forEach(btn => {
                    btn.addEventListener('click', () => {
                        methodBtns.forEach(b => b.classList.remove('active'));
                        btn.classList.add('active');
                        const method = btn.dataset.method;
                        
                        const usernameGroup = document.querySelector('.login-username-group');
                        const passwordGroup = document.querySelector('.login-password-group');
                        const emailGroup = document.querySelector('.login-email-group');
                        const codeGroup = document.querySelector('.login-code-group');
                        
                        if (method === 'password') {
                            usernameGroup.style.display = 'block';
                            passwordGroup.style.display = 'block';
                            emailGroup.style.display = 'none';
                            codeGroup.style.display = 'none';
                            document.getElementById('loginUsername')?.focus();
                        } else {
                            usernameGroup.style.display = 'none';
                            passwordGroup.style.display = 'none';
                            emailGroup.style.display = 'block';
                            codeGroup.style.display = 'block';
                            document.getElementById('loginEmail')?.focus();
                        }
                        
                        this.resetHumanVerify('verifyCanvas');
                    });
                });
            }
            
            const loginForm = document.getElementById('loginForm');
            if (loginForm) {
                loginForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleLoginSubmit(event);
                });
            }
            
            const registerForm = document.getElementById('registerForm');
            if (registerForm) {
                registerForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleRegisterSubmit(event);
                });
            }
            
            const forgotForm = document.getElementById('forgotForm');
            if (forgotForm) {
                forgotForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleForgotSubmit(event);
                });
            }
            
            const sendLoginCodeBtn = document.getElementById('sendLoginCodeBtn');
            if (sendLoginCodeBtn) {
                sendLoginCodeBtn.addEventListener('click', () => {
                    this.sendVerificationCode('login');
                });
            }
            
            const sendRegisterCodeBtn = document.getElementById('sendRegisterCodeBtn');
            if (sendRegisterCodeBtn) {
                sendRegisterCodeBtn.addEventListener('click', () => {
                    this.sendVerificationCode('register');
                });
            }
            
            const sendForgotCodeBtn = document.getElementById('sendForgotCodeBtn');
            if (sendForgotCodeBtn) {
                sendForgotCodeBtn.addEventListener('click', () => {
                    this.sendVerificationCode('forgot');
                });
            }
            
            this.initHumanVerify('verifyCanvas', 'humanVerify');
            this.initHumanVerify('registerVerifyCanvas', 'registerHumanVerify');
            this.initHumanVerify('forgotVerifyCanvas', 'forgotHumanVerify');
            
            const avatarOptions = loginModal.querySelectorAll('.avatar-option');
            avatarOptions.forEach(option => {
                option.addEventListener('click', () => {
                    this.handleAvatarSelect(option);
                });
            });
        }
        
        
        const createRoomModal = document.getElementById('createRoomModal');
        if (createRoomModal) {
            
            const closeBtn = createRoomModal.querySelector('.close');
            if (closeBtn) {
                closeBtn.addEventListener('click', () => {
                    this.closeModal('createRoomModal');
                });
            }
            
            
            const createRoomForm = document.getElementById('createRoomForm');
            if (createRoomForm) {
                createRoomForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleCreateRoomSubmit(event);
                });
            }
        }
    },

    
    initSettingsPanel() {

        const forumBtn = document.getElementById('forumBtn');
        if (forumBtn) {
            forumBtn.addEventListener('click', () => {
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('forum', { view: 'home' });
                } else if (window.ForumManager && typeof window.ForumManager.enter === 'function') {
                    window.ForumManager.enter();
                    setTimeout(() => {
                        if (window.ForumManager && typeof window.ForumManager.goHome === 'function') {
                            window.ForumManager.goHome();
                        }
                    }, 100);
                }
            });
        }

        const settingsBtn = document.getElementById('settingsBtn');
        if (settingsBtn) {
            settingsBtn.addEventListener('click', () => {
                // 走路由打开设置面板，路由未就绪时回退直接打开
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('settings');
                } else {
                    this.toggleSettingsPanel();
                }
            });
        }

        // 导航栏头像/昵称 -> 论坛个人主页
        const navAvatar = document.getElementById('userAvatar');
        const navNickname = document.getElementById('userNickname');
        const goProfile = () => {
            if (window.App && typeof window.App.navigateTo === 'function') {
                window.App.navigateTo('forum', { view: 'profile' });
            } else if (window.ForumManager && typeof window.ForumManager.goProfile === 'function') {
                window.ForumManager.enter();
                setTimeout(() => {
                    window.ForumManager.goProfile();
                }, 100);
            }
        };
        if (navAvatar) {
            navAvatar.style.cursor = 'pointer';
            navAvatar.title = '查看个人主页';
            navAvatar.addEventListener('click', goProfile);
        }
        if (navNickname) {
            navNickname.style.cursor = 'pointer';
            navNickname.title = '查看个人主页';
            navNickname.addEventListener('click', goProfile);
        }


        const closeSettingsBtn = document.getElementById('closeSettings');
        if (closeSettingsBtn) {
            closeSettingsBtn.addEventListener('click', () => {
                if (window.location.hash === '#settings') {
                    window.history.replaceState(null, '', window.location.pathname);
                }
                this.closeSettingsPanel();
            });
        }

        this.initSidebarToggle();
        
        
        const themeOptions = document.querySelectorAll('input[name="theme"]');
        themeOptions.forEach(option => {
            option.addEventListener('change', (event) => {
                this.applyTheme(event.target.value);
            });
        });
        
        
        const settings = Storage.getSettings();
        
        
        const notificationSound = document.getElementById('notificationSound');
        if (notificationSound) {
            notificationSound.checked = settings.notificationSound;
            notificationSound.addEventListener('change', (event) => {
                Storage.updateSettings({ notificationSound: event.target.checked });
            });
        }
        
        
        const desktopNotification = document.getElementById('desktopNotification');
        if (desktopNotification) {
            desktopNotification.checked = settings.desktopNotification;
            desktopNotification.addEventListener('change', (event) => {
                Storage.updateSettings({ desktopNotification: event.target.checked });
            });
        }
        
        
        const messagePreview = document.getElementById('messagePreview');
        if (messagePreview) {
            messagePreview.checked = settings.messagePreview;
            messagePreview.addEventListener('change', (event) => {
                Storage.updateSettings({ messagePreview: event.target.checked });
            });
        }
        
        
        const saveHistory = document.getElementById('saveHistory');
        if (saveHistory) {
            saveHistory.checked = settings.saveHistory;
            saveHistory.addEventListener('change', (event) => {
                Storage.updateSettings({ saveHistory: event.target.checked });
            });
        }
        
        
        const showTimestamps = document.getElementById('showTimestamps');
        if (showTimestamps) {
            showTimestamps.checked = settings.showTimestamps;
            showTimestamps.addEventListener('change', (event) => {
                Storage.updateSettings({ showTimestamps: event.target.checked });
            });
        }
    },

    
    initEmojiPanel() {

        const emojiBtn = document.getElementById('emojiBtn');
        if (emojiBtn) {
            // 手机端：按下瞬间先收起键盘（焦点未转移时 blur 最可靠）
            emojiBtn.addEventListener('pointerdown', () => {
                this._blurActiveInput();
            });
            emojiBtn.addEventListener('click', () => {
                this.toggleEmojiPanel();
            });
        }

        // 表情标签页：hl 黄脸表情（替换原 unicode emoji 列表）
        const hlGrid = document.getElementById('emojiHlGrid');
        if (hlGrid && hlGrid.dataset.loaded !== '1' && window.EmojiSystem) {
            EmojiSystem.renderStickerGrid(hlGrid, (key) => {
                this.handleStickerSelect(key);
            }, 'hl');
            hlGrid.dataset.loaded = '1';
        }

        // 表情分类标签页切换
        const tabs = document.querySelectorAll('.yl-emoji-tab');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                const target = tab.dataset.emojiTab;
                const unicodeContent = document.getElementById('emojiUnicodeContent');
                const stickerContent = document.getElementById('emojiStickerContent');
                if (unicodeContent) unicodeContent.style.display = target === 'unicode' ? '' : 'none';
                if (stickerContent) stickerContent.style.display = target === 'sticker' ? '' : 'none';
                if (target === 'sticker') {
                    this.initStickerGrid();
                }
            });
        });
    },

    initStickerGrid() {
        const grid = document.getElementById('stickerGridFd');
        if (!grid || grid.dataset.loaded === '1') return;
        if (window.EmojiSystem) {
            EmojiSystem.renderStickerGrid(grid, (num) => {
                // 手机端：点击番剧表情直接发送；桌面端：插入输入框
                if (window.innerWidth < 768) {
                    this.quickSendSticker(num);
                } else {
                    this.handleStickerSelect(num);
                }
            }, 'fd');
            grid.dataset.loaded = '1';
        }
    },

    // 手机端番剧表情一键直发
    quickSendSticker(num) {
        const content = '[' + num + ']';
        if (!window.ChatManager) return;
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivateChat = privateChatPage && !privateChatPage.classList.contains('hidden');
        // 发送后 ChatManager 会清空输入框，直发场景需保留用户正在输入的内容
        const input = document.getElementById(isPrivateChat ? 'privateChatInput' : 'messageInput');
        const saved = input ? { v: input.value, s: input.selectionStart, e: input.selectionEnd } : null;
        if (isPrivateChat) {
            const friendId = (window.UserManager && typeof window.UserManager.getCurrentPrivateFriendId === 'function')
                ? window.UserManager.getCurrentPrivateFriendId() : null;
            if (friendId && typeof window.ChatManager.sendPrivateMessage === 'function') {
                window.ChatManager.sendPrivateMessage(friendId, content, 'text');
            } else {
                return;
            }
        } else if (typeof window.ChatManager.sendMessage === 'function') {
            window.ChatManager.sendMessage(content);
        } else {
            return;
        }
        if (saved && input) {
            input.value = saved.v;
            input.selectionStart = saved.s;
            input.selectionEnd = saved.e;
        }
    },

    handleStickerSelect(num) {
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivateChat = privateChatPage && !privateChatPage.classList.contains('hidden');
        let messageInput = isPrivateChat
            ? document.getElementById('privateChatInput')
            : document.getElementById('messageInput');
        if (!messageInput) {
            messageInput = document.getElementById('messageInput') || document.getElementById('privateChatInput');
        }
        if (messageInput) {
            const stickerText = '[' + num + ']';
            const start = messageInput.selectionStart;
            const end = messageInput.selectionEnd;
            const value = messageInput.value;
            messageInput.value = value.substring(0, start) + stickerText + value.substring(end);
            messageInput.selectionStart = messageInput.selectionEnd = start + stickerText.length;
            // 手机端保持面板展开不弹键盘，桌面端聚焦输入框
            if (window.innerWidth >= 768) {
                messageInput.focus();
            }
        }
    },

    
    showLoginModal() {
        this.showModal('loginModal');
    },

    
    showCreateRoomModal() {
        this.showModal('createRoomModal');
    },

    
    showModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'flex';
            document.body.style.overflow = 'hidden';
        }
    },

    
    closeModal(modalId) {
        const modal = document.getElementById(modalId);
        if (modal) {
            modal.style.display = 'none';
            document.body.style.overflow = 'auto';
        }
    },

    
    toggleSettingsPanel() {
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) {
            settingsPanel.classList.toggle('open');
        }
    },

    
    openSettingsPanel() {
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) {
            settingsPanel.classList.add('open');
        }
        this.updateUserInfo();
    },

    
    closeSettingsPanel() {
        const settingsPanel = document.getElementById('settingsPanel');
        if (settingsPanel) {
            settingsPanel.classList.remove('open');
        }
    },


    positionEmojiPanel() {
        const emojiPanel = document.getElementById('emojiPanel');
        if (!emojiPanel || !emojiPanel.classList.contains('open')) return;
        if (window.innerWidth < 768) {
            const privateChatPage = document.getElementById('privateChatPage');
            const isPrivate = privateChatPage && !privateChatPage.classList.contains('hidden');
            const inputArea = isPrivate
                ? document.querySelector('.private-chat-input-area')
                : document.querySelector('.chat-area .input-area');
            if (inputArea) {
                // 手机端：表情面板作为输入框下方的文档流元素（聊天框下面）
                const host = inputArea.parentElement;
                if (host && emojiPanel.parentElement !== host) {
                    host.insertBefore(emojiPanel, inputArea.nextElementSibling);
                }
                emojiPanel.style.left = '';
                emojiPanel.style.right = '';
                emojiPanel.style.transform = '';
                emojiPanel.style.bottom = '';
            }
            return;
        }
        // 桌面端：面板回到 body，用 fixed 定位弹出
        if (emojiPanel.parentElement !== document.body) {
            document.body.appendChild(emojiPanel);
        }
        var privateChatPage = document.getElementById('privateChatPage');
        var isPrivate = privateChatPage && !privateChatPage.classList.contains('hidden');
        var chatArea, inputArea;
        if (isPrivate) {
            chatArea = document.querySelector('.private-chat-page') || document.querySelector('.chat-area');
            inputArea = document.querySelector('.private-chat-input-area');
        } else {
            chatArea = document.querySelector('.chat-area');
            inputArea = document.querySelector('.chat-area .input-area');
            if (!inputArea || inputArea.offsetParent === null) {
                var privateInput = document.querySelector('.private-chat-input-area');
                if (privateInput && privateInput.offsetParent !== null) {
                    inputArea = privateInput;
                    chatArea = document.querySelector('.private-chat-page') || privateInput.parentElement;
                }
            }
        }
        if (!chatArea || !inputArea) return;
        var chatRect = chatArea.getBoundingClientRect();
        var inputRect = inputArea.getBoundingClientRect();
        var panelWidth = emojiPanel.offsetWidth;
        var left = chatRect.left + (chatRect.width - panelWidth) / 2;
        left = Math.max(16, Math.min(left, window.innerWidth - panelWidth - 16));
        emojiPanel.style.left = left + 'px';
        emojiPanel.style.right = 'auto';
        emojiPanel.style.transform = 'none';
        var bottom = window.innerHeight - inputRect.top + 8;
        if (inputRect.height <= 0 || inputRect.top <= 0) bottom = 8;
        emojiPanel.style.bottom = bottom + 'px';
    },

    _syncEmojiOpenClass(open) {
        // 手机端：面板打开时让当前输入区底部贴紧面板（padding-bottom 归零），关闭或桌面端移除
        const inputs = document.querySelectorAll('.chat-area .input-area, .private-chat-input-area');
        inputs.forEach(el => el.classList.remove('emoji-open'));
        if (!open || window.innerWidth >= 768) return;
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivate = privateChatPage && !privateChatPage.classList.contains('hidden');
        const inputArea = isPrivate
            ? document.querySelector('.private-chat-input-area')
            : document.querySelector('.chat-area .input-area');
        if (inputArea) {
            inputArea.classList.add('emoji-open');
        }
    },

    toggleEmojiPanel() {
        const emojiPanel = document.getElementById('emojiPanel');
        if (emojiPanel) {
            const willOpen = !emojiPanel.classList.contains('open');
            emojiPanel.classList.toggle('open');
            if (willOpen) {
                this._blurActiveInput();
                this.positionEmojiPanel();
                this._syncEmojiOpenClass(true);
                // 等键盘收起动画结束后重新定位，面板才贴准输入框
                setTimeout(() => this.positionEmojiPanel(), 350);
            } else {
                this._syncEmojiOpenClass(false);
                this._focusBackInput();
            }
        }
    },

    _blurActiveInput() {
        if (window.innerWidth >= 768) return;
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivateChat = privateChatPage && !privateChatPage.classList.contains('hidden');
        const input = document.getElementById(isPrivateChat ? 'privateChatInput' : 'messageInput');
        if (input && document.activeElement === input) {
            input.blur();
        }
    },

    _focusBackInput() {
        if (window.innerWidth >= 768) return;
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivateChat = privateChatPage && !privateChatPage.classList.contains('hidden');
        const input = document.getElementById(isPrivateChat ? 'privateChatInput' : 'messageInput');
        if (input) {
            setTimeout(() => input.focus(), 50);
        }
    },

    
    openEmojiPanel() {
        const emojiPanel = document.getElementById('emojiPanel');
        if (emojiPanel) {
            emojiPanel.classList.add('open');
            this._blurActiveInput();
            this.positionEmojiPanel();
            this._syncEmojiOpenClass(true);
        }
    },

    
    closeEmojiPanel() {
        const emojiPanel = document.getElementById('emojiPanel');
        if (emojiPanel) {
            emojiPanel.classList.remove('open');
            emojiPanel.style.left = '';
            emojiPanel.style.right = '';
            emojiPanel.style.transform = '';
            emojiPanel.style.bottom = '';
        }
        this._syncEmojiOpenClass(false);
    },

    
    hideLoading() {
        const loading = document.getElementById('loading');
        if (loading) {
            setTimeout(() => {
                loading.classList.add('hidden');
            }, 500);
        }
    },

    
    showLoading() {
        const loading = document.getElementById('loading');
        if (loading) {
            loading.classList.remove('hidden');
        }
    },

    
    handleLoginSubmit(event) {
        event.preventDefault();
        
        const activeMethod = document.querySelector('.login-method-btn.active');
        const method = activeMethod ? activeMethod.dataset.method : 'password';
        
        console.log('[登录调试] 登录方式:', method);
        
        if (method === 'password') {
            const username = document.getElementById('loginUsername').value.trim();
            const password = document.getElementById('loginPassword').value.trim();
            
            console.log('[登录调试] 用户名:', username, '密码长度:', password.length);
            
            if (!username || username.length < 2) {
                this.showError('请输入有效的用户名（至少2个字符）');
                return;
            }
            
            if (!password || password.length < 6) {
                this.showError('请输入有效的密码（至少6个字符）');
                return;
            }
            
            if (!this.isHumanVerified('verifyCanvas')) {
                this.showError('请先完成人机验证');
                return;
            }
            
            console.log('[登录调试] 开始账号密码登录...');
            UserManager.login(username, password, (success, message) => {
                console.log('[登录调试] 账号密码登录结果:', success, message);
                if (success) {
                    this.closeModal('loginModal');
                    App.initAfterLogin();
                    ChatManager.handleSystemMessage({
                        content: `欢迎 ${UserManager.getCurrentUser().nickname} 加入罗小黑聊天室！`,
                        timestamp: Date.now()
                    });
                } else {
                    this.showError(message);
                    this.resetHumanVerify('verifyCanvas');
                }
            });
        } else {
            const email = document.getElementById('loginEmail').value.trim();
            const code = document.getElementById('loginCode').value.trim();
            
            console.log('[登录调试] 邮箱:', email, '验证码:', code);
            
            if (!email) {
                this.showError('请输入邮箱地址');
                return;
            }
            
            if (!code || code.length !== 6) {
                this.showError('请输入6位验证码');
                return;
            }
            
            if (!this.isHumanVerified('verifyCanvas')) {
                this.showError('请先完成人机验证');
                return;
            }
            
            console.log('[登录调试] 开始邮箱验证码登录...');
            UserManager.loginWithEmail(email, code, (success, message) => {
                console.log('[登录调试] 邮箱验证码登录结果:', success, message);
                if (success) {
                    this.closeModal('loginModal');
                    App.initAfterLogin();
                    ChatManager.handleSystemMessage({
                        content: `欢迎 ${UserManager.getCurrentUser().nickname} 加入罗小黑聊天室！`,
                        timestamp: Date.now()
                    });
                } else {
                    this.showError(message);
                    this.resetHumanVerify('verifyCanvas');
                }
            });
        }
    },
    
    
    handleRegisterSubmit(event) {
        event.preventDefault();
        
        const form = event.target;
        const formData = new FormData(form);
        const username = formData.get('username').trim();
        const password = formData.get('password').trim();
        const confirmPassword = formData.get('confirmPassword').trim();
        const email = formData.get('email').trim();
        const code = formData.get('code').trim();
        
        const activeAvatar = document.querySelector('.avatar-option.active');
        const avatar = activeAvatar ? activeAvatar.dataset.avatar : 'avatar1';
        
        if (!username || username.length < 2) {
            this.showError('请输入有效的用户名（至少2个字符）');
            return;
        }
        
        if (!password || password.length < 6) {
            this.showError('请输入有效的密码（至少6个字符）');
            return;
        }
        
        if (password !== confirmPassword) {
            this.showError('两次输入的密码不一致');
            return;
        }
        
        if (!email) {
            this.showError('请输入邮箱地址');
            return;
        }
        
        if (!code || code.length !== 6) {
            this.showError('请输入6位验证码');
            return;
        }
        
        if (!this.isHumanVerified('registerVerifyCanvas')) {
            this.showError('请先完成人机验证');
            return;
        }
        
        UserManager.registerWithEmail(username, password, email, code, avatar, (success, message) => {
            if (success) {
                const authTabs = document.querySelectorAll('.auth-tab');
                authTabs.forEach(tab => tab.classList.remove('active'));
                document.querySelector('[data-tab="login"]').classList.add('active');
                
                const authForms = document.querySelectorAll('.auth-form');
                authForms.forEach(f => f.classList.remove('active'));
                document.getElementById('loginForm').classList.add('active');
                
                form.reset();
                this.resetHumanVerify('registerVerifyCanvas');
                this.showSuccess(message);
            } else {
                this.showError(message);
                this.resetHumanVerify('registerVerifyCanvas');
            }
        });
    },
    
    
    handleForgotSubmit(event) {
        event.preventDefault();
        
        const form = event.target;
        const formData = new FormData(form);
        const email = formData.get('email').trim();
        const code = formData.get('code').trim();
        const newPassword = formData.get('newPassword').trim();
        const confirmPassword = formData.get('confirmPassword').trim();
        
        if (!email) {
            this.showError('请输入邮箱地址');
            return;
        }
        
        if (!code || code.length !== 6) {
            this.showError('请输入6位验证码');
            return;
        }
        
        if (!newPassword || newPassword.length < 6) {
            this.showError('请输入有效的新密码（至少6个字符）');
            return;
        }
        
        if (newPassword !== confirmPassword) {
            this.showError('两次输入的密码不一致');
            return;
        }
        
        if (!this.isHumanVerified('forgotVerifyCanvas')) {
            this.showError('请先完成人机验证');
            return;
        }
        
        UserManager.resetPassword(email, code, newPassword, (success, message) => {
            if (success) {
                const authTabs = document.querySelectorAll('.auth-tab');
                authTabs.forEach(tab => tab.classList.remove('active'));
                document.querySelector('[data-tab="login"]').classList.add('active');
                
                const authForms = document.querySelectorAll('.auth-form');
                authForms.forEach(f => f.classList.remove('active'));
                document.getElementById('loginForm').classList.add('active');
                
                form.reset();
                this.resetHumanVerify('forgotVerifyCanvas');
                this.showSuccess(message);
            } else {
                this.showError(message);
                this.resetHumanVerify('forgotVerifyCanvas');
            }
        });
    },
    
    
    sendVerificationCode(type) {
        let email;
        let btn;
        
        switch (type) {
            case 'login':
                email = document.getElementById('loginEmail').value.trim();
                btn = document.getElementById('sendLoginCodeBtn');
                break;
            case 'register':
                email = document.getElementById('registerEmail').value.trim();
                btn = document.getElementById('sendRegisterCodeBtn');
                break;
            case 'forgot':
                email = document.getElementById('forgotEmail').value.trim();
                btn = document.getElementById('sendForgotCodeBtn');
                break;
        }
        
        if (!email) {
            this.showError('请先输入邮箱地址');
            return;
        }
        
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            this.showError('请输入有效的邮箱地址');
            return;
        }
        
        btn.disabled = true;
        btn.textContent = '发送中...';
        
        UserManager.sendVerificationCode(email, type, (success, message) => {
            if (success) {
                this.showSuccess(message);
                let countdown = 60;
                btn.textContent = `${countdown}秒后重发`;
                
                const timer = setInterval(() => {
                    countdown--;
                    if (countdown <= 0) {
                        clearInterval(timer);
                        btn.disabled = false;
                        btn.textContent = '发送验证码';
                    } else {
                        btn.textContent = `${countdown}秒后重发`;
                    }
                }, 1000);
            } else {
                this.showError(message);
                btn.disabled = false;
                btn.textContent = '发送验证码';
            }
        });
    },
    
    
    initHumanVerify(canvasId, containerId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return;
        
        // 移除旧的事件监听器，防止重复绑定
        if (canvas._verifyClickHandler) {
            canvas.removeEventListener('click', canvas._verifyClickHandler);
        }
        
        const ctx = canvas.getContext('2d');
        const container = document.getElementById(containerId);
        
        let targetX = 0;
        let targetY = 0;
        
        const drawVerify = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            
            ctx.fillStyle = '#f0f0f0';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            ctx.strokeStyle = '#ddd';
            ctx.lineWidth = 1;
            for (let i = 0; i < canvas.width; i += 40) {
                ctx.beginPath();
                ctx.moveTo(i, 0);
                ctx.lineTo(i, canvas.height);
                ctx.stroke();
            }
            for (let i = 0; i < canvas.height; i += 20) {
                ctx.beginPath();
                ctx.moveTo(0, i);
                ctx.lineTo(canvas.width, i);
                ctx.stroke();
            }
            
            const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
            let text = '';
            for (let i = 0; i < 4; i++) {
                text += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            
            targetX = Math.random() * (canvas.width - 60) + 10;
            targetY = Math.random() * (canvas.height - 20) + 5;
            
            ctx.font = 'bold 24px Arial';
            ctx.fillStyle = '#333';
            ctx.fillText(text, targetX, targetY + 15);
            
            ctx.strokeStyle = '#FF6B6B';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(targetX + 40, targetY, 8, 0, Math.PI * 2);
            ctx.stroke();
            
            canvas.dataset.targetX = targetX + 40;
            canvas.dataset.targetY = targetY;
            canvas.dataset.verified = 'false';
            canvas.classList.remove('verified');
        };
        
        drawVerify();
        
        const clickHandler = (e) => {
            // 已通过验证则忽略点击
            if (canvas.dataset.verified === 'true') return;
            
            const rect = canvas.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            const clickY = e.clientY - rect.top;
            const tX = parseFloat(canvas.dataset.targetX);
            const tY = parseFloat(canvas.dataset.targetY);
            
            const distance = Math.sqrt(Math.pow(clickX - tX, 2) + Math.pow(clickY - tY, 2));
            
            if (distance < 15) {
                ctx.fillStyle = 'rgba(76, 175, 80, 0.3)';
                ctx.beginPath();
                ctx.arc(tX, tY, 15, 0, Math.PI * 2);
                ctx.fill();
                
                ctx.font = '12px Arial';
                ctx.fillStyle = '#4CAF50';
                ctx.fillText('验证成功', canvas.width / 2 - 25, canvas.height - 10);
                
                canvas.dataset.verified = 'true';
                canvas.classList.add('verified');
                
                if (container) {
                    const hint = container.querySelector('.verify-hint');
                    if (hint) hint.textContent = '验证成功';
                }
            } else {
                drawVerify();
                if (container) {
                    const hint = container.querySelector('.verify-hint');
                    if (hint) hint.textContent = '点击红色圆圈位置完成验证';
                }
            }
        };
        
        canvas.addEventListener('click', clickHandler);
        canvas._verifyClickHandler = clickHandler;
        canvas.drawVerify = drawVerify;
    },
    
    
    isHumanVerified(canvasId) {
        const canvas = document.getElementById(canvasId);
        return canvas && canvas.dataset.verified === 'true';
    },
    
    
    resetHumanVerify(canvasId) {
        const canvas = document.getElementById(canvasId);
        if (canvas && canvas.drawVerify) {
            canvas.drawVerify();
            canvas.classList.remove('verified');
            const container = canvas.parentElement;
            if (container) {
                const hint = container.querySelector('.verify-hint');
                if (hint) hint.textContent = '请点击验证区域完成人机验证';
            }
        }
    },
    
    
    handleCreateRoomSubmit(event) {
        const form = event.target;
        const formData = new FormData(form);
        const roomName = formData.get('roomName').trim();
        const roomDescription = formData.get('roomDescription').trim();
        const roomPassword = formData.get('roomPassword').trim();
        const roomPermanent = formData.get('roomPermanent') === 'on';

        
        if (!roomName || roomName.length < 2) {
            alert('请输入有效的房间名称（至少2个字符）');
            return;
        }

        
        const result = ChatManager.createRoom(roomName, roomDescription, roomPassword, roomPermanent);
        if (result === 'pending') {
            
            form.reset();
            
            this.closeModal('createRoomModal');
        } else if (!result) {
            alert('创建房间失败，请稍后重试');
        }
    },

    
    handleAvatarSelect(option) {
        
        const avatarOptions = document.querySelectorAll('.avatar-option');
        avatarOptions.forEach(opt => opt.classList.remove('active'));
        
        
        option.classList.add('active');
    },

    
    handleEmojiSelect(emoji) {
        const emojiValue = emoji.dataset.emoji;
        const privateChatPage = document.getElementById('privateChatPage');
        const isPrivateChat = privateChatPage && !privateChatPage.classList.contains('hidden');
        let messageInput = isPrivateChat
            ? document.getElementById('privateChatInput')
            : document.getElementById('messageInput');
        if (!messageInput) {
            messageInput = document.getElementById('messageInput') || document.getElementById('privateChatInput');
        }

        if (messageInput) {
            const start = messageInput.selectionStart;
            const end = messageInput.selectionEnd;
            const value = messageInput.value;
            
            messageInput.value = value.substring(0, start) + emojiValue + value.substring(end);
            
            messageInput.selectionStart = messageInput.selectionEnd = start + emojiValue.length;
            messageInput.focus();
        }
    },

    
    handleWindowResize() {

        this.positionEmojiPanel();
        const emojiPanel = document.getElementById('emojiPanel');
        this._syncEmojiOpenClass(!!(emojiPanel && emojiPanel.classList.contains('open')));


        const messages = document.getElementById('messages');
        if (messages) {
            requestAnimationFrame(() => {
                messages.scrollTop = messages.scrollHeight;
            });
        }
        const privateMessages = document.getElementById('privateChatMessages');
        if (privateMessages) {
            requestAnimationFrame(() => {
                privateMessages.scrollTop = privateMessages.scrollHeight;
            });
        }
    },

    
    handleScroll() {
        
    },

    
    renderOnlineUsers() {
        const onlineUsersList = document.getElementById('onlineUsers');
        if (!onlineUsersList) return;
        
        const onlineUsers = UserManager.getOnlineUsers();
        const onlineCount = document.getElementById('onlineCount');
        
        
        if (onlineCount) {
            onlineCount.textContent = onlineUsers.length;
        }
        
        
        onlineUsersList.innerHTML = '';
        
        
        onlineUsers.forEach(user => {
            if (user.id === UserManager.getCurrentUser()?.id) return;
            
            const userItem = document.createElement('li');
            userItem.className = 'online-user-item';
            userItem.dataset.userId = user.id;
            userItem.dataset.username = user.username;
            const nick = user.nickname || user.username;
            userItem.innerHTML = `
                <img src="${UserManager.getAvatarUrl(user.avatar)}" alt="${nick}" class="avatar" onerror="this.src='assets/images/lxh.png'">
                <div class="user-info">
                    <div class="user-name">${nick}${user.title ? Utils.renderTitleBadge(user.title) : ''}</div>
                    <div class="user-status">${user.status === 'online' ? '在线' : user.status === 'away' ? '离开' : '离线'}</div>
                </div>
                <span class="status ${user.status}"></span>
            `;
            onlineUsersList.appendChild(userItem);
        });
        
        
        onlineUsersList.querySelectorAll('.online-user-item').forEach(item => {
            // 点击头像 -> 查看个人主页
            const avatar = item.querySelector('.avatar');
            if (avatar) {
                avatar.style.cursor = 'pointer';
                avatar.title = '查看个人主页';
                avatar.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const userId = item.dataset.userId;
                    if (window.App && typeof window.App.navigateTo === 'function') {
                        window.App.navigateTo('forum', { view: 'profile', id: userId });
                    } else if (window.ForumManager && typeof window.ForumManager.goProfile === 'function') {
                        window.ForumManager.enter();
                        setTimeout(() => {
                            window.ForumManager.goProfile(userId);
                        }, 100);
                    }
                });
                // 右键 / 长按头像 -> @TA 菜单
                if (window.MentionManager) {
                    const u = onlineUsers.find(u => String(u.id) === String(item.dataset.userId));
                    if (u) MentionManager.bindMentionMenu(avatar, u);
                }
            }
            // 点击整行 -> 私聊
            item.addEventListener('click', () => {
                const userId = item.dataset.userId;
                this.startPrivateChat(userId);
            });
        });
    },

    
    updateUserInfo() {
        const currentUser = UserManager.getCurrentUser();
        if (!currentUser) return;
        
        
        const userAvatar = document.getElementById('userAvatar');
        if (userAvatar) {
            userAvatar.src = UserManager.getAvatarUrl(currentUser.avatar);
        }
        
        
        const userNickname = document.getElementById('userNickname');
        if (userNickname) {
            userNickname.textContent = currentUser.nickname || currentUser.username;
        }
        
        
        const userStatus = document.getElementById('userStatus');
        if (userStatus) {
            userStatus.className = `status ${currentUser.status}`;
        }

        
        const adminGroup = document.getElementById('adminSettingsGroup');
        if (adminGroup) {
            const isAdminOrSuperAdmin = currentUser.isAdmin || currentUser.isSuperAdmin;
            adminGroup.style.display = isAdminOrSuperAdmin ? 'block' : 'none';
        }
    },

    
    updateSystemInfo() {
        
        const serverStatus = document.getElementById('serverStatus');
        if (serverStatus) {
            serverStatus.className = `status ${WebSocketManager.isConnected() ? 'online' : 'offline'}`;
        }
        
        
        const connectionTime = document.getElementById('connectionTime');
        if (connectionTime) {
            
            connectionTime.textContent = Utils.formatTime(Date.now());
        }
        
        
        const totalMessages = document.getElementById('totalMessages');
        if (totalMessages) {
            totalMessages.textContent = ChatManager.getCurrentRoomMessageCount();
        }
    },

    
    showToast(message, type = 'info', duration = 3000) {
        
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        
        
        document.body.appendChild(toast);
        
        
        setTimeout(() => {
            toast.classList.add('show');
        }, 100);
        
        
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => {
                document.body.removeChild(toast);
            }, 300);
        }, duration);
    },

    
    fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = error => reject(error);
            reader.readAsDataURL(file);
        });
    },

    
    showSuccess(message, duration = 3000) {
        this.showToast(message, 'success', duration);
    },

    
    showError(message, duration = 3000) {
        this.showToast(message, 'error', duration);
    },

    
    showWarning(message, duration = 3000) {
        this.showToast(message, 'warning', duration);
    },

    
    showInfo(message, duration = 3000) {
        this.showToast(message, 'info', duration);
    },

    
    initRooms() {
        
        const createRoomBtn = document.getElementById('createRoomBtn');
        if (createRoomBtn) {
            createRoomBtn.addEventListener('click', () => {
                this.showCreateRoomModal();
            });
        }
    },
    
    // 侧边栏标签
    
    
    bindSidebarTabs() {
        const tabs = document.querySelectorAll('.sidebar-tab');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const tabName = tab.dataset.tab;
                this.switchSidebarTab(tabName);
            });
        });
    },
    
    
    switchSidebarTab(tabName) {
        const tabs = document.querySelectorAll('.sidebar-tab');
        const contents = document.querySelectorAll('.tab-content');
        
        tabs.forEach(tab => {
            tab.classList.toggle('active', tab.dataset.tab === tabName);
        });
        
        contents.forEach(content => {
            if (content.dataset.tab === tabName) {
                content.classList.remove('hidden');
            } else {
                content.classList.add('hidden');
            }
        });
    },
    
    // 手机侧边栏
    
    
    initSidebarToggle() {
        const toggleLeft = document.getElementById('sidebarToggleLeft');
        const toggleRight = document.getElementById('sidebarToggleRight');
        const sidebarLeft = document.querySelector('.sidebar.left-sidebar');
        const sidebarRight = document.querySelector('.sidebar.right-sidebar');
        
        const createOverlay = () => {
            let overlay = document.getElementById('sidebarOverlay');
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'sidebarOverlay';
                overlay.className = 'sidebar-overlay';
                document.body.appendChild(overlay);
                
                overlay.addEventListener('click', () => {
                    this.closeSidebar();
                });
            }
            return overlay;
        };
        
        const openSidebar = (sidebar) => {
            if (!sidebar) return;
            sidebar.classList.add('open');
            const overlay = createOverlay();
            overlay.classList.add('active');
        };
        
        this.closeSidebar = () => {
            if (sidebarLeft) sidebarLeft.classList.remove('open');
            if (sidebarRight) sidebarRight.classList.remove('open');
            const overlay = document.getElementById('sidebarOverlay');
            if (overlay) overlay.classList.remove('active');
        };
        
        if (toggleLeft && sidebarLeft) {
            toggleLeft.addEventListener('click', (e) => {
                e.stopPropagation();
                if (sidebarLeft.classList.contains('open')) {
                    this.closeSidebar();
                } else {
                    openSidebar(sidebarLeft);
                }
            });
        }
        
        if (toggleRight && sidebarRight) {
            toggleRight.addEventListener('click', (e) => {
                e.stopPropagation();
                if (sidebarRight.classList.contains('open')) {
                    this.closeSidebar();
                } else {
                    openSidebar(sidebarRight);
                }
            });
        }
        
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                this.closeSidebar();
            }
        });
    },
    
    // 面板标签
    
    
    bindSettingsTabs() {
        const tabs = document.querySelectorAll('.settings-tab');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const tabName = tab.dataset.tab;
                this.switchSettingsTab(tabName);
            });
        });
    },
    
    
    switchSettingsTab(tabName) {
        const tabs = document.querySelectorAll('.settings-tab');
        const contents = document.querySelectorAll('.settings-tab-content');
        
        tabs.forEach(tab => {
            tab.classList.toggle('active', tab.dataset.tab === tabName);
        });
        
        contents.forEach(content => {
            if (content.dataset.tab === tabName) {
                content.classList.remove('hidden');
            } else {
                content.classList.add('hidden');
            }
        });
        
        const title = document.getElementById('settingsPanelTitle');
        if (title) {
            title.textContent = tabName === 'profile' ? '个人资料' : '设置';
        }
    },
    
    // 个人资料
    
    
    fillProfileForm() {
        const user = UserManager.getCurrentUser();
        if (!user) return;
        
        const profileAvatar = document.getElementById('profileAvatar');
        const profileUserId = document.getElementById('profileUserId');
        const profileUsername = document.getElementById('profileUsername');
        const profileNickname = document.getElementById('profileNickname');
        const profileSignature = document.getElementById('profileSignature');
        const currentEmail = document.getElementById('currentEmail');
        const changeEmailBtn = document.getElementById('changeEmailBtn');
        const changeEmailBtnSpan = changeEmailBtn?.querySelector('span');
        
        if (profileAvatar) profileAvatar.src = UserManager.getAvatarUrl(user.avatar);
        if (profileUserId) profileUserId.textContent = user.id || '-';
        if (profileUsername) profileUsername.textContent = user.username || '-';
        if (profileNickname) profileNickname.value = user.nickname || '';
        if (profileSignature) profileSignature.value = user.signature || '';
        
        if (currentEmail && changeEmailBtn && changeEmailBtnSpan) {
            if (user.email) {
                currentEmail.textContent = user.email;
                currentEmail.style.color = 'var(--text-color)';
                changeEmailBtnSpan.textContent = '更改邮箱';
            } else {
                currentEmail.textContent = '未绑定邮箱';
                currentEmail.style.color = 'var(--text-light)';
                changeEmailBtnSpan.textContent = '绑定邮箱';
            }
        }
    },
    
    
    bindProfileEvents() {
        const changeAvatarBtn = document.getElementById('changeAvatarBtn');
        const avatarSelectorModal = document.getElementById('avatarSelectorModal');
        const closeAvatarSelector = document.getElementById('closeAvatarSelector');
        const avatarOptions = document.querySelectorAll('.avatar-option[data-avatar]');
        const customAvatarUpload = document.getElementById('customAvatarUpload');
        const avatarFileInput = document.getElementById('avatarFileInput');
        const saveProfileBtn = document.getElementById('saveProfileBtn');
        const copyIdBtn = document.getElementById('copyIdBtn');
        
        if (changeAvatarBtn) {
            changeAvatarBtn.addEventListener('click', () => {
                if (avatarSelectorModal) avatarSelectorModal.classList.remove('hidden');
            });
        }
        
        if (closeAvatarSelector) {
            closeAvatarSelector.addEventListener('click', () => {
                if (avatarSelectorModal) avatarSelectorModal.classList.add('hidden');
            });
        }
        
        avatarOptions.forEach(option => {
            option.addEventListener('click', () => {
                const avatarName = option.dataset.avatar;
                const avatarExt = (avatarName === 'avatar1' || avatarName === 'avatar2') ? 'jpg' : 'png';
                const avatarSrc = `assets/images/${avatarName}.${avatarExt}`;
                const profileAvatar = document.getElementById('profileAvatar');
                if (profileAvatar) profileAvatar.src = avatarSrc;
                UserManager.updateAvatar(avatarName);
                if (avatarSelectorModal) avatarSelectorModal.classList.add('hidden');
            });
        });

        if (customAvatarUpload && avatarFileInput) {
            customAvatarUpload.addEventListener('click', () => {
                avatarFileInput.click();
            });

            avatarFileInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;

                if (file.size > 2 * 1024 * 1024) {
                    this.showToast('图片大小不能超过2MB');
                    return;
                }

                const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
                if (!allowedTypes.includes(file.type)) {
                    this.showToast('不支持的图片格式');
                    return;
                }

                this.showToast('上传中...');

                try {
                    const base64 = await this.fileToBase64(file);
                    
                    const avatarUrl = await WebSocketManager.uploadAvatar(file.name, base64);
                    
                    if (avatarUrl) {
                        const profileAvatar = document.getElementById('profileAvatar');
                        if (profileAvatar) profileAvatar.src = avatarUrl;
                        UserManager.updateAvatar(avatarUrl);
                        if (avatarSelectorModal) avatarSelectorModal.classList.add('hidden');
                        this.showToast('头像上传成功');
                    } else {
                        this.showToast('上传失败');
                    }
                } catch (error) {
                    console.error('上传失败:', error);
                    this.showToast('上传失败，请重试');
                }

                avatarFileInput.value = '';
            });
        }
        
        const changeEmailBtn = document.getElementById('changeEmailBtn');
        const emailContent = document.getElementById('emailContent');
        const emailChangeForm = document.getElementById('emailChangeForm');
        const emailCodeForm = document.getElementById('emailCodeForm');
        const profileEmail = document.getElementById('profileEmail');
        const profileEmailCode = document.getElementById('profileEmailCode');
        const sendProfileEmailCodeBtn = document.getElementById('sendProfileEmailCodeBtn');
        
        if (changeEmailBtn) {
            changeEmailBtn.addEventListener('click', () => {
                emailContent.style.display = 'none';
                emailChangeForm.style.display = 'block';
                emailCodeForm.style.display = 'block';
                profileEmail.value = '';
                profileEmailCode.value = '';
            });
        }
        
        if (sendProfileEmailCodeBtn) {
            sendProfileEmailCodeBtn.addEventListener('click', () => {
                const email = profileEmail?.value?.trim();
                if (!email) {
                    this.showToast('请输入邮箱地址');
                    return;
                }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    this.showToast('请输入有效的邮箱地址');
                    return;
                }
                const self = this;
                UserManager.sendVerificationCode(email, 'profile', (success, message) => {
                    if (success) {
                        self.showToast('验证码已发送');
                        let count = 60;
                        sendProfileEmailCodeBtn.disabled = true;
                        sendProfileEmailCodeBtn.textContent = `${count}秒`;
                        const timer = setInterval(() => {
                            count--;
                            if (count <= 0) {
                                clearInterval(timer);
                                sendProfileEmailCodeBtn.disabled = false;
                                sendProfileEmailCodeBtn.textContent = '发送验证码';
                            } else {
                                sendProfileEmailCodeBtn.textContent = `${count}秒`;
                            }
                        }, 1000);
                    } else {
                        self.showToast('发送失败: ' + message);
                    }
                });
            });
        }
        
        const confirmEmailBtn = document.getElementById('confirmEmailBtn');
        if (confirmEmailBtn) {
            confirmEmailBtn.addEventListener('click', () => {
                const email = profileEmail?.value?.trim();
                const code = profileEmailCode?.value?.trim();
                
                if (!email) {
                    this.showToast('请输入邮箱地址');
                    return;
                }
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                    this.showToast('请输入有效的邮箱地址');
                    return;
                }
                if (!code) {
                    this.showToast('请输入验证码');
                    return;
                }
                
                const self = this;
                UserManager.updateProfile({ email, emailCode: code }).then(() => {
                    self.showToast('邮箱绑定成功');
                    emailChangeForm.style.display = 'none';
                    emailCodeForm.style.display = 'none';
                    emailContent.style.display = 'block';
                    self.fillProfileForm();
                }).catch(err => {
                    self.showToast('绑定失败: ' + (err.message || err));
                });
            });
        }
        
        if (saveProfileBtn) {
            saveProfileBtn.addEventListener('click', () => {
                this.saveProfile();
            });
        }
        
        if (copyIdBtn) {
            copyIdBtn.addEventListener('click', () => {
                const userId = document.getElementById('profileUserId')?.textContent;
                if (userId && userId !== '-') {
                    this.copyToClipboard(userId);
                    this.showToast('用户ID已复制');
                }
            });
        }

        const openAdminBtn = document.getElementById('openAdminPanel');
        if (openAdminBtn) {
            openAdminBtn.addEventListener('click', () => {
                this.closeSettingsPanel();
                this.openAdminPanel();
            });
        }
    },
    
    
    saveProfile() {
        const profileAvatar = document.getElementById('profileAvatar');
        const profileNickname = document.getElementById('profileNickname');
        const profileSignature = document.getElementById('profileSignature');
        const profileEmail = document.getElementById('profileEmail');
        const profileEmailCode = document.getElementById('profileEmailCode');
        const emailChangeForm = document.getElementById('emailChangeForm');
        
        const avatarSrc = profileAvatar?.src || '';
        
        let avatar = avatarSrc;
        const avatarMatch = avatarSrc.match(/\/(avatar\d+)\.png/);
        if (avatarMatch) {
            avatar = avatarMatch[1];
        } else if (avatarSrc.includes('/uploads/')) {
            const uploadMatch = avatarSrc.match(/\/uploads\/avatars\/.+/);
            if (uploadMatch) {
                avatar = uploadMatch[0];
            } else {
                avatar = 'avatar1';
            }
        } else if (avatarSrc.includes('lxh.png') || !avatarSrc.match(/avatar\d+/)) {
            avatar = 'avatar1';
        }
        const nickname = profileNickname?.value?.trim() || '';
        const signature = profileSignature?.value?.trim() || '';
        
        if (!nickname) {
            this.showToast('昵称不能为空');
            return;
        }
        
        const updateData = {
            avatar: avatar,
            nickname: nickname,
            signature: signature
        };
        
        if (emailChangeForm && emailChangeForm.style.display !== 'none') {
            const email = profileEmail?.value?.trim();
            const code = profileEmailCode?.value?.trim();
            if (email) {
                if (!code) {
                    this.showToast('请输入验证码');
                    return;
                }
                updateData.email = email;
                updateData.emailCode = code;
            }
        }
        
        UserManager.updateProfile(updateData).then(() => {
            this.showToast('资料保存成功');
            this.updateUserInfo();
            if (window.location.hash === '#settings') {
                window.history.replaceState(null, '', window.location.pathname);
            }
            this.closeSettingsPanel();
        }).catch(err => {
            console.error('保存资料失败:', err);
            this.showToast('保存失败: ' + (err.message || err));
        });
    },
    
    // 好友系统
    
    
    bindFriendEvents() {
        const addFriendBtn = document.getElementById('addFriendBtn');
        const addFriendForm = document.getElementById('addFriendForm');
        const addFriendModal = document.getElementById('addFriendModal');
        
        if (addFriendBtn) {
            addFriendBtn.addEventListener('click', () => {
                this.showModal('addFriendModal');
            });
        }
        
        if (addFriendForm) {
            addFriendForm.addEventListener('submit', (e) => {
                e.preventDefault();
                this.handleAddFriend();
            });
        }
        
        const closeBtns = document.querySelectorAll('#addFriendModal .close');
        closeBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                this.closeModal('addFriendModal');
            });
        });
    },
    
    
    handleAddFriend() {
        const identifierInput = document.getElementById('friendIdentifier');
        const identifier = identifierInput?.value?.trim();
        
        if (!identifier) {
            this.showToast('请输入用户名或用户ID');
            return;
        }
        
        UserManager.addFriend(identifier).then(result => {
            this.showToast(result.message || '好友添加成功');
            this.closeModal('addFriendModal');
            if (identifierInput) identifierInput.value = '';
            this.renderFriendsList();
        }).catch(err => {
            console.error('添加好友失败:', err);
            this.showToast('添加失败: ' + (err.message || err));
        });
    },
    
    
    renderFriendsList() {
        const friendsListEl = document.getElementById('friendsList');
        const friendCountEl = document.getElementById('friendCount');
        if (!friendsListEl) return;
        
        const friends = UserManager.getFriendsList();
        
        if (friendCountEl) {
            friendCountEl.textContent = friends.length;
        }
        
        if (friends.length === 0) {
            friendsListEl.innerHTML = '<li class="empty-tip">暂无好友，点击右上角添加</li>';
            return;
        }
        
        friendsListEl.innerHTML = friends.map(friend => {
            const isOnline = UserManager.isUserOnline(friend.id);
            const onlineClass = isOnline ? 'online' : 'offline';
            const avatarUrl = UserManager.getAvatarUrl(friend.avatar);
            const nick = friend.nickname || friend.username || '未知用户';
            const signature = friend.signature ? Utils.escapeHtml(friend.signature) : '这个人很懒，什么都没写';
            return `
                <li class="user-item friend-item ${onlineClass}" data-user-id="${friend.id}" data-username="${friend.username}">
                    <div class="user-avatar">
                        <img src="${avatarUrl}" alt="${Utils.escapeHtml(nick)}" onerror="this.src='assets/images/lxh.png'">
                        <span class="online-status"></span>
                    </div>
                    <div class="user-info">
                        <span class="user-name">${Utils.escapeHtml(nick)}${friend.title ? Utils.renderTitleBadge(friend.title) : ''}</span>
                        <span class="user-signature">${signature}</span>
                    </div>
                    <div class="friend-arrow">
                        <i class="fas fa-chevron-right"></i>
                    </div>
                    <button class="btn btn-icon btn-remove-friend" title="删除好友" data-user-id="${friend.id}">
                        <i class="fas fa-user-minus"></i>
                    </button>
                </li>
            `;
        }).join('');
        
        friendsListEl.querySelectorAll('.friend-item').forEach(item => {
            // 右键 / 长按头像 -> @TA 菜单
            const ua = item.querySelector('.user-avatar');
            if (ua && window.MentionManager) {
                const f = friends.find(f => String(f.id) === String(item.dataset.userId));
                if (f) MentionManager.bindMentionMenu(ua, f);
            }
            item.addEventListener('click', (e) => {
                if (e.target.closest('.btn-remove-friend')) return;
                const userId = item.dataset.userId;
                this.startPrivateChat(userId);
            });
        });
        
        friendsListEl.querySelectorAll('.btn-remove-friend').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const userId = btn.dataset.userId;
                this.confirmRemoveFriend(userId);
            });
        });
    },
    
    
    confirmRemoveFriend(userId) {
        if (confirm('确定要删除该好友吗？')) {
            UserManager.removeFriend(userId).then(() => {
                this.showToast('已删除好友');
                this.renderFriendsList();
            }).catch(err => {
                console.error('删除好友失败:', err);
                this.showToast('删除失败');
            });
        }
    },
    
    // 私聊功能
    
    
    startPrivateChat(friendId) {
        let friend = UserManager.getFriendById(friendId);
        
        if (!friend) {
            const onlineUsers = UserManager.getOnlineUsers();
            friend = onlineUsers.find(u => u.id === friendId);
        }
        
        if (!friend) {
            this.showToast('用户不存在');
            return;
        }
        
        UserManager.setCurrentPrivateFriend(friendId);
        
        const privateChatPage = document.getElementById('privateChatPage');
        const privateChatNickname = document.getElementById('privateChatNickname');
        const privateChatOnlineStatus = document.getElementById('privateChatOnlineStatus');
        
        if (privateChatPage) privateChatPage.classList.remove('hidden');
        if (privateChatNickname) {
            privateChatNickname.textContent = friend.nickname || friend.username;
        }
        if (privateChatOnlineStatus) {
            const isOnline = UserManager.isUserOnline(friendId);
            privateChatOnlineStatus.textContent = isOnline ? '在线' : '离线';
        }
        
        if (window.ChatManager) {
            window.ChatManager.loadPrivateMessages(friendId);
            window.ChatManager.renderPrivateMessagesToPage(friendId);
        }
        
        if (window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('private', { userId: friendId });
        }
        
        const input = document.getElementById('privateChatInput');
        if (input) input.focus();
    },
    
    
    backToRoom() {
        UserManager.clearCurrentPrivateFriend();
        
        const privateChatPage = document.getElementById('privateChatPage');
        if (privateChatPage) privateChatPage.classList.add('hidden');
        
        const privateChatMessages = document.getElementById('privateChatMessages');
        if (privateChatMessages) privateChatMessages.innerHTML = '';
        
        if (window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('chat', { room: ChatManager.currentRoom });
        } else if (window.ChatManager) {
            window.ChatManager.loadRoomMessages();
        }
        
        if (window.PluginManager) {
            window.PluginManager.closeAllModals();
        }
    },
    
    
    bindPrivateChatEvents() {
        const backToRoomBtn = document.getElementById('backToRoomBtn');
        if (backToRoomBtn) {
            backToRoomBtn.addEventListener('click', () => {
                this.backToRoom();
            });
        }
        
        const privateChatBackBtn = document.getElementById('privateChatBackBtn');
        if (privateChatBackBtn) {
            privateChatBackBtn.addEventListener('click', () => {
                this.backToRoom();
            });
        }
        
        const privateChatSendBtn = document.getElementById('privateChatSendBtn');
        if (privateChatSendBtn) {
            privateChatSendBtn.addEventListener('click', () => {
                this.sendPrivateChatMessage();
            });
        }
        
        const privateChatInput = document.getElementById('privateChatInput');
        if (privateChatInput) {
            privateChatInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    // @ 浮层打开或刚完成 @ 选择时，不发送消息
                    if (window.MentionManager && MentionManager.shouldBlockSend()) {
                        e.preventDefault();
                        return;
                    }
                    this.sendPrivateChatMessage();
                }
            });
        }
        
        const privateChatEmojiBtn = document.getElementById('privateChatEmojiBtn');
        console.log('privateChatEmojiBtn found:', !!privateChatEmojiBtn);
        if (privateChatEmojiBtn) {
            privateChatEmojiBtn.addEventListener('pointerdown', () => {
                this._blurActiveInput();
            });
            privateChatEmojiBtn.addEventListener('click', () => {
                console.log('privateChatEmojiBtn clicked');
                this.toggleEmojiPanel();
            });
        }
        
        const privateChatImageBtn = document.getElementById('privateChatImageBtn');
        const privateChatImageInput = document.getElementById('privateChatImageInput');
        if (privateChatImageBtn && privateChatImageInput) {
            privateChatImageBtn.addEventListener('click', () => {
                privateChatImageInput.click();
            });
            privateChatImageInput.addEventListener('change', (event) => {
                this.handlePrivateChatImageUpload(event);
            });
        }
        
        const privateChatVideoBtn = document.getElementById('privateChatVideoBtn');
        const privateChatVideoInput = document.getElementById('privateChatVideoInput');
        if (privateChatVideoBtn && privateChatVideoInput) {
            privateChatVideoBtn.addEventListener('click', () => {
                privateChatVideoInput.click();
            });
            privateChatVideoInput.addEventListener('change', (event) => {
                this.handlePrivateChatVideoUpload(event);
            });
        }
        
        const privateChatFileBtn = document.getElementById('privateChatFileBtn');
        const privateChatFileInput = document.getElementById('privateChatFileInput');
        if (privateChatFileBtn && privateChatFileInput) {
            privateChatFileBtn.addEventListener('click', () => {
                privateChatFileInput.click();
            });
            privateChatFileInput.addEventListener('change', (event) => {
                this.handlePrivateChatFileUpload(event);
            });
        }
        
        const privateChatMoreBtn = document.getElementById('privateChatMoreBtn');
        console.log('privateChatMoreBtn found:', !!privateChatMoreBtn);
        if (privateChatMoreBtn) {
            privateChatMoreBtn.addEventListener('click', () => {
                console.log('privateChatMoreBtn clicked');
                this.handlePrivateChatMore();
            });
        }
    },
    
    
    sendPrivateChatMessage() {
        console.log('[私聊调试] sendPrivateChatMessage called');
        const input = document.getElementById('privateChatInput');
        const content = input?.value?.trim();
        
        console.log('[私聊调试] sendPrivateChatMessage:', { input: !!input, content });
        
        if (!content) {
            console.log('[私聊调试] 内容为空');
            return;
        }
        
        const friendId = UserManager.getCurrentPrivateFriendId();
        console.log('[私聊调试] sendPrivateChatMessage friendId:', friendId, 'UserManager:', !!UserManager);
        
        if (!friendId) {
            console.log('[私聊调试] friendId为空');
            return;
        }
        
        if (window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
            console.log('[私聊调试] calling ChatManager.sendPrivateMessage');
            window.ChatManager.sendPrivateMessage(friendId, content, 'text');
        } else {
            console.log('[私聊调试] ChatManager:', !!window.ChatManager, 'sendPrivateMessage:', typeof window.ChatManager?.sendPrivateMessage);
        }
    },
    
    handlePrivateChatImageUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        if (!file.type.startsWith('image/')) {
            this.showError('请选择图片文件！');
            return;
        }
        
        const maxSize = 5 * 1024 * 1024;
        if (file.size > maxSize) {
            this.showError('图片大小不能超过5MB！');
            return;
        }
        
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const imageDataUrl = e.target.result;
            const friendId = UserManager.getCurrentPrivateFriendId();
            if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                window.ChatManager.sendPrivateMessage(friendId, imageDataUrl, 'image');
            }
            event.target.value = '';
        };

        reader.onerror = () => {
            this.showError('图片读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    handlePrivateChatVideoUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        if (!file.type.startsWith('video/')) {
            this.showError('请选择视频文件！');
            event.target.value = '';
            return;
        }
        
        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            this.showError('视频大小不能超过100MB！');
            event.target.value = '';
            return;
        }
        
        const reader = new FileReader();
        
        reader.onload = (e) => {
            const videoDataUrl = e.target.result;
            const friendId = UserManager.getCurrentPrivateFriendId();
            if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                window.ChatManager.sendPrivateMessage(friendId, videoDataUrl, 'video');
            }
            event.target.value = '';
        };

        reader.onerror = () => {
            this.showError('视频读取失败！');
            event.target.value = '';
        };

        reader.readAsDataURL(file);
    },

    handlePrivateChatFileUpload(event) {
        const file = event.target.files[0];
        if (!file) return;
        
        const maxSize = 100 * 1024 * 1024;
        if (file.size > maxSize) {
            this.showError('文件大小不能超过100MB！');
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
            const friendId = UserManager.getCurrentPrivateFriendId();
            if (friendId && window.ChatManager && typeof window.ChatManager.sendPrivateMessage === 'function') {
                window.ChatManager.sendPrivateMessage(friendId, fileInfo, 'file');
            }
            event.target.value = '';
        };
        
        reader.onerror = () => {
            this.showError('文件读取失败！');
            event.target.value = '';
        };
        
        reader.readAsDataURL(file);
    },
    
    handlePrivateChatMore() {
        const friendId = UserManager.getCurrentPrivateFriendId();
        if (!friendId) return;
        
        let friend = UserManager.getFriendById(friendId);
        if (!friend) {
            const onlineUsers = UserManager.getOnlineUsers();
            friend = onlineUsers.find(u => u.id === friendId);
        }
        
        if (!friend) return;
        
        const menuHtml = `
            <div class="private-chat-more-menu">
                <div class="more-menu-item" onclick="UIManager.viewPrivateChatUserProfile('${friendId}')">
                    <i class="fas fa-user"></i>
                    <span>查看资料</span>
                </div>
                <div class="more-menu-item" onclick="UIManager.clearPrivateChatHistory('${friendId}')">
                    <i class="fas fa-trash"></i>
                    <span>清空聊天记录</span>
                </div>
            </div>
        `;
        
        const existingMenu = document.querySelector('.private-chat-more-menu');
        if (existingMenu) {
            existingMenu.remove();
            return;
        }
        
        const menu = document.createElement('div');
        menu.innerHTML = menuHtml;
        const moreBtn = document.getElementById('privateChatMoreBtn');
        if (moreBtn) {
            moreBtn.parentElement.appendChild(menu.firstElementChild);
        }
        
        document.addEventListener('click', function closeMenu(e) {
            if (!e.target.closest('.private-chat-more-menu') && !e.target.closest('#privateChatMoreBtn')) {
                const m = document.querySelector('.private-chat-more-menu');
                if (m) m.remove();
                document.removeEventListener('click', closeMenu);
            }
        });
    },
    
    viewPrivateChatUserProfile(friendId) {
        let friend = UserManager.getFriendById(friendId);
        if (!friend) {
            const onlineUsers = UserManager.getOnlineUsers();
            friend = onlineUsers.find(u => u.id === friendId);
        }
        
        if (!friend) {
            this.showToast('用户不存在');
            return;
        }
        
        const profileHtml = `
            <div class="user-profile-modal">
                <div class="user-profile-header">
                    <img src="${UserManager.getAvatarUrl(friend.avatar)}" alt="${friend.nickname}" class="profile-avatar-lg">
                    <div class="profile-info">
                        <h3>${friend.nickname || friend.username}</h3>
                        <p>用户ID: ${friend.id}</p>
                        <p>${friend.signature || '这个人很懒，什么都没写'}</p>
                    </div>
                </div>
                <div class="user-profile-status">
                    <span class="status ${UserManager.isUserOnline(friendId) ? 'online' : 'offline'}"></span>
                    ${UserManager.isUserOnline(friendId) ? '在线' : '离线'}
                </div>
                <button class="btn btn-primary close-profile-btn">关闭</button>
            </div>
        `;
        
        const modal = document.createElement('div');
        modal.className = 'modal-overlay';
        modal.innerHTML = profileHtml;
        document.body.appendChild(modal);
        
        modal.querySelector('.close-profile-btn').addEventListener('click', () => {
            modal.remove();
        });
        
        modal.addEventListener('click', (e) => {
            if (e.target === modal) {
                modal.remove();
            }
        });
    },
    
    clearPrivateChatHistory(friendId) {
        if (confirm('确定要清空与该用户的聊天记录吗？')) {
            if (window.ChatManager) {
                window.ChatManager.clearPrivateMessages(friendId);
            }
            this.showToast('聊天记录已清空');
        }
    },
    
    
    updatePrivateChatStatus() {
        const friendId = UserManager.getCurrentPrivateFriendId();
        if (!friendId) return;
        
        const isOnline = UserManager.isUserOnline(friendId);
        const privateChatOnlineStatus = document.getElementById('privateChatOnlineStatus');
        if (privateChatOnlineStatus) {
            privateChatOnlineStatus.textContent = isOnline ? '在线' : '离线';
        }
    },
    
    // 后台管理面板

    
    bindAdminPanelEvents() {
        const closeBtn = document.getElementById('closeAdminPanel');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.closeAdminPanel());
        }

        const menuItems = document.querySelectorAll('.admin-menu-item');
        menuItems.forEach(item => {
            item.addEventListener('click', () => {
                const tab = item.dataset.adminTab;
                this.switchAdminTab(tab);
            });
        });

        const quickRefresh = document.getElementById('quickRefreshStats');
        if (quickRefresh) {
            quickRefresh.addEventListener('click', () => this.loadAdminStats());
        }

        const quickAnnouncement = document.getElementById('quickSendAnnouncement');
        if (quickAnnouncement) {
            quickAnnouncement.addEventListener('click', () => this.switchAdminTab('announcements'));
        }

        const quickUsers = document.getElementById('quickManageUsers');
        if (quickUsers) {
            quickUsers.addEventListener('click', () => this.switchAdminTab('users'));
        }

        const refreshUserBtn = document.getElementById('refreshUserList');
        if (refreshUserBtn) {
            refreshUserBtn.addEventListener('click', () => this.loadAdminUsers());
        }

        const userSearchInput = document.getElementById('adminUserSearch');
        if (userSearchInput) {
            userSearchInput.addEventListener('input', (e) => {
                this.filterAdminUsers(e.target.value);
            });
        }

        const refreshRoomBtn = document.getElementById('refreshRoomList');
        if (refreshRoomBtn) {
            refreshRoomBtn.addEventListener('click', () => this.loadAdminRooms());
        }

        const createRoomBtn = document.getElementById('adminCreateRoomBtn');
        if (createRoomBtn) {
            createRoomBtn.addEventListener('click', () => this.showModal('adminCreateRoomModal'));
        }

        const confirmCreateRoom = document.getElementById('adminConfirmCreateRoom');
        if (confirmCreateRoom) {
            confirmCreateRoom.addEventListener('click', () => this.adminCreateRoom());
        }

        const refreshMsgBtn = document.getElementById('refreshMessageList');
        if (refreshMsgBtn) {
            refreshMsgBtn.addEventListener('click', () => this.loadAdminMessages());
        }

        const msgRoomSelect = document.getElementById('adminMessageRoomSelect');
        if (msgRoomSelect) {
            msgRoomSelect.addEventListener('change', () => this.loadAdminMessages());
        }

        const sendAnnBtn = document.getElementById('sendAnnouncementBtn');
        if (sendAnnBtn) {
            sendAnnBtn.addEventListener('click', () => this.adminSendAnnouncement());
        }

        const annTargetRadios = document.querySelectorAll('input[name="annTarget"]');
        annTargetRadios.forEach(radio => {
            radio.addEventListener('change', (e) => {
                const annRoomGroup = document.getElementById('annRoomGroup');
                if (annRoomGroup) {
                    annRoomGroup.style.display = e.target.value === 'room' ? 'block' : 'none';
                }
            });
        });

        WebSocketManager.on('adminStats', (data) => this.renderAdminStats(data));
        WebSocketManager.on('adminUsers', (data) => this.renderAdminUsers(data.users));
        WebSocketManager.on('adminRooms', (data) => this.renderAdminRooms(data.rooms));
        WebSocketManager.on('adminMessages', (data) => this.renderAdminMessages(data.messages));
        WebSocketManager.on('adminBanUserResult', (data) => {
            this.showToast(data.message);
            this.loadAdminUsers();
            this.loadAdminStats();
        });
        WebSocketManager.on('adminUnbanUserResult', (data) => {
            this.showToast(data.message);
            this.loadAdminUsers();
            this.loadAdminStats();
        });
        WebSocketManager.on('adminDeleteUserResult', (data) => {
            this.showToast(data.message);
            this.loadAdminUsers();
            this.loadAdminStats();
        });
        WebSocketManager.on('adminSetAdminResult', (data) => {
            this.showToast(data.message);
            this.loadAdminUsers();
        });
        WebSocketManager.on('adminDeleteRoomResult', (data) => {
            this.showToast(data.message);
            this.loadAdminRooms();
            this.loadAdminStats();
            this.populateAdminRoomSelects();
        });
        WebSocketManager.on('adminCreateRoomResult', (data) => {
            this.showToast(data.message);
            this.closeModal('adminCreateRoomModal');
            this.loadAdminRooms();
            this.loadAdminStats();
            this.populateAdminRoomSelects();
        });
        WebSocketManager.on('adminAnnouncementResult', (data) => {
            this.showToast(data.message);
            this.loadAdminStats();
        });
        WebSocketManager.on('adminDeleteMessageResult', (data) => {
            this.showToast(data.message);
            this.loadAdminMessages();
        });
        WebSocketManager.on('announcement', (data) => {
            this.showToast(`【系统公告】${data.content}`);
        });
    },

    
    openAdminPanel() {
        const panel = document.getElementById('adminPanel');
        if (!panel) return;
        
        panel.classList.remove('hidden');
        this.switchAdminTab('dashboard');
        this.loadAdminStats();
        this.populateAdminRoomSelects();
    },

    
    closeAdminPanel() {
        const panel = document.getElementById('adminPanel');
        if (panel) {
            panel.classList.add('hidden');
        }
    },

    
    switchAdminTab(tab) {
        const menuItems = document.querySelectorAll('.admin-menu-item');
        menuItems.forEach(item => {
            item.classList.toggle('active', item.dataset.adminTab === tab);
        });

        const tabContents = document.querySelectorAll('.admin-tab-content');
        tabContents.forEach(content => {
            content.classList.toggle('hidden', content.dataset.adminTab !== tab);
        });

        const titles = {
            dashboard: '仪表盘',
            users: '用户管理',
            rooms: '房间管理',
            messages: '消息监控',
            announcements: '系统公告'
        };
        const titleEl = document.getElementById('adminPageTitle');
        if (titleEl) {
            titleEl.textContent = titles[tab] || '后台管理';
        }

        if (tab === 'users') this.loadAdminUsers();
        if (tab === 'rooms') this.loadAdminRooms();
        if (tab === 'messages') this.loadAdminMessages();
    },

    
    loadAdminStats() {
        WebSocketManager.adminGetStats();
    },

    
    renderAdminStats(data) {
        const statMap = {
            statRegisteredUsers: data.registeredUsers,
            statOnlineUsers: data.onlineUsers,
            statRooms: data.roomCount,
            statMessages: data.totalMessages,
            statBanned: data.bannedUsers,
            statAnnouncements: data.announcements
        };

        for (const [id, value] of Object.entries(statMap)) {
            const el = document.getElementById(id);
            if (el) {
                el.textContent = value;
            }
        }
    },

    
    loadAdminUsers() {
        WebSocketManager.adminGetUsers();
    },

    
    _adminUsersCache: [],

    
    renderAdminUsers(users) {
        this._adminUsersCache = users;
        const tbody = document.getElementById('adminUserTableBody');
        if (!tbody) return;

        const searchVal = document.getElementById('adminUserSearch')?.value?.toLowerCase() || '';
        const filtered = users.filter(u => 
            !searchVal || 
            u.username?.toLowerCase().includes(searchVal) ||
            u.nickname?.toLowerCase().includes(searchVal)
        );

        if (filtered.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">暂无用户</td></tr>';
            return;
        }

        tbody.innerHTML = filtered.map(user => {
            const avatarUrl = UserManager.getAvatarUrl(user.avatar);
            const statusClass = user.isBanned ? 'banned' : user.status;
            const statusText = user.isBanned ? '已封禁' : (user.status === 'online' ? '在线' : '离线');
            
            let roleClass, roleText;
            if (user.isAdmin) {
                roleClass = 'admin';
                roleText = '管理员';
            } else if (user.isRegistered === false) {
                roleClass = 'guest';
                roleText = '访客';
            } else {
                roleClass = 'user';
                roleText = '普通用户';
            }
            
            const joinDate = new Date(user.joinedAt).toLocaleString('zh-CN');

            const banBtn = user.isBanned
                ? `<button class="action-btn action-btn-unban" data-action="unban" data-user-id="${user.id}">解封</button>`
                : `<button class="action-btn action-btn-ban" data-action="ban" data-user-id="${user.id}">封禁</button>`;

            const adminBtn = user.isAdmin
                ? `<button class="action-btn action-btn-admin" data-action="unadmin" data-user-id="${user.id}">取消管理</button>`
                : `<button class="action-btn action-btn-admin" data-action="admin" data-user-id="${user.id}">设为管理</button>`;

            const deleteBtn = user.isAdmin || user.isRegistered === false
                ? ''
                : `<button class="action-btn action-btn-delete" data-action="delete" data-user-id="${user.id}">删除</button>`;

            return `
                <tr>
                    <td><img src="${avatarUrl}" alt="${user.nickname}" onerror="this.src='assets/images/lxh.png'"></td>
                    <td>${Utils.escapeHtml(user.username)}</td>
                    <td>${Utils.escapeHtml(user.nickname)}</td>
                    <td><span class="user-status ${statusClass}">${statusText}</span></td>
                    <td>${joinDate}</td>
                    <td><span class="user-role ${roleClass}">${roleText}</span></td>
                    <td>
                        <div class="action-btns">
                            ${adminBtn}
                            ${banBtn}
                            ${deleteBtn}
                        </div>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const action = e.currentTarget.dataset.action;
                const userId = e.currentTarget.dataset.userId;
                this.handleAdminUserAction(action, userId);
            });
        });
    },

    
    filterAdminUsers(keyword) {
        if (this._adminUsersCache.length > 0) {
            this.renderAdminUsers(this._adminUsersCache);
        }
    },

    
    handleAdminUserAction(action, userId) {
        switch (action) {
            case 'ban':
                if (confirm('确定要封禁该用户吗？')) {
                    WebSocketManager.adminBanUser(userId, '违规操作');
                }
                break;
            case 'unban':
                if (confirm('确定要解封该用户吗？')) {
                    WebSocketManager.adminUnbanUser(userId);
                }
                break;
            case 'delete':
                if (confirm('确定要删除该用户吗？此操作不可恢复！')) {
                    WebSocketManager.adminDeleteUser(userId);
                }
                break;
            case 'admin':
                if (confirm('确定要将该用户设为管理员吗？')) {
                    WebSocketManager.adminSetAdmin(userId, true);
                }
                break;
            case 'unadmin':
                if (confirm('确定要取消该用户的管理员权限吗？')) {
                    WebSocketManager.adminSetAdmin(userId, false);
                }
                break;
        }
    },

    
    loadAdminRooms() {
        WebSocketManager.adminGetRooms();
    },

    
    renderAdminRooms(rooms) {
        const tbody = document.getElementById('adminRoomTableBody');
        if (!tbody) return;

        if (rooms.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="table-empty">暂无房间</td></tr>';
            return;
        }

        tbody.innerHTML = rooms.map(room => {
            const createDate = new Date(room.createdAt).toLocaleString('zh-CN');
            const passwordText = room.hasPassword ? '是' : '否';
            const deleteBtn = room.id === 'general'
                ? '<span style="color: var(--text-secondary);">默认房间</span>'
                : `<button class="action-btn action-btn-delete" data-room-id="${room.id}">删除</button>`;

            return `
                <tr>
                    <td>${Utils.escapeHtml(room.name)}</td>
                    <td>${Utils.escapeHtml(room.description || '-')}</td>
                    <td>${passwordText}</td>
                    <td>${room.userCount}</td>
                    <td>${Utils.escapeHtml(room.createdBy)}</td>
                    <td>${createDate}</td>
                    <td>${deleteBtn}</td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('[data-room-id]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const roomId = e.currentTarget.dataset.roomId;
                if (confirm('确定要删除该房间吗？房间内用户将被转移到默认房间。')) {
                    WebSocketManager.adminDeleteRoom(roomId);
                }
            });
        });
    },

    
    adminCreateRoom() {
        const name = document.getElementById('adminNewRoomName')?.value?.trim();
        const description = document.getElementById('adminNewRoomDesc')?.value?.trim() || '';
        const password = document.getElementById('adminNewRoomPassword')?.value?.trim() || null;

        if (!name) {
            this.showToast('请输入房间名称');
            return;
        }

        WebSocketManager.adminCreateRoom({ name, description, password });

        document.getElementById('adminNewRoomName').value = '';
        document.getElementById('adminNewRoomDesc').value = '';
        document.getElementById('adminNewRoomPassword').value = '';
    },

    
    populateAdminRoomSelects() {
        this.loadAdminRooms();
        const msgSelect = document.getElementById('adminMessageRoomSelect');
        const annSelect = document.getElementById('annRoomSelect');
        
        if (msgSelect || annSelect) {
            WebSocketManager.once('adminRooms', (data) => {
                const options = data.rooms.map(r => 
                    `<option value="${r.id}">${Utils.escapeHtml(r.name)}</option>`
                ).join('');
                if (msgSelect) msgSelect.innerHTML = options;
                if (annSelect) annSelect.innerHTML = options;
            });
            WebSocketManager.adminGetRooms();
        }
    },

    
    loadAdminMessages() {
        const roomSelect = document.getElementById('adminMessageRoomSelect');
        const roomId = roomSelect?.value || 'general';
        WebSocketManager.adminGetMessages(roomId, 100);
    },

    
    renderAdminMessages(messages) {
        const list = document.getElementById('adminMessagesList');
        if (!list) return;

        if (messages.length === 0) {
            list.innerHTML = '<div class="table-empty">暂无消息</div>';
            return;
        }

        list.innerHTML = messages.map(msg => {
            const data = msg.data || msg;
            const sender = data.sender || {};
            const avatarUrl = UserManager.getAvatarUrl(sender.avatar);
            const time = new Date(data.timestamp).toLocaleString('zh-CN');
            const content = data.type === 'text' ? Utils.escapeHtml(data.content) : `[${data.type}] ${Utils.escapeHtml(data.content || '')}`;

            return `
                <div class="admin-message-item">
                    <img src="${avatarUrl}" alt="" class="admin-message-avatar" onerror="this.src='assets/images/lxh.png'">
                    <div class="admin-message-content">
                        <div class="admin-message-header">
                            <span class="admin-message-sender">${Utils.escapeHtml(sender.nickname || '未知')}</span>
                            <span class="admin-message-time">${time}</span>
                        </div>
                        <div class="admin-message-text">${content}</div>
                    </div>
                    <div class="admin-message-actions">
                        <button class="action-btn action-btn-delete" data-msg-id="${data.id}">删除</button>
                    </div>
                </div>
            `;
        }).join('');

        const roomSelect = document.getElementById('adminMessageRoomSelect');
        const roomId = roomSelect?.value || 'general';

        list.querySelectorAll('[data-msg-id]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const msgId = e.currentTarget.dataset.msgId;
                if (confirm('确定要删除这条消息吗？')) {
                    WebSocketManager.adminDeleteMessage(roomId, msgId);
                }
            });
        });
    },

    
    adminSendAnnouncement() {
        const content = document.getElementById('annContent')?.value?.trim();
        const target = document.querySelector('input[name="annTarget"]:checked')?.value || 'all';
        const roomSelect = document.getElementById('annRoomSelect');
        const roomId = target === 'room' ? roomSelect?.value : null;

        if (!content) {
            this.showToast('请输入公告内容');
            return;
        }

        if (target === 'room' && !roomId) {
            this.showToast('请选择房间');
            return;
        }

        WebSocketManager.adminSendAnnouncement(content, target, roomId);
        document.getElementById('annContent').value = '';
    },

    // 工具方法
    
    
    copyToClipboard(text) {
        if (navigator.clipboard) {
            navigator.clipboard.writeText(text);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = text;
            document.body.appendChild(textarea);
            textarea.select();
            try {
                document.execCommand('copy');
            } catch (e) {
                console.error('复制失败:', e);
            }
            document.body.removeChild(textarea);
        }
    },
    
    
    reset() {
        
        this.initTheme();
        
        
        this.closeModal('loginModal');
        this.closeModal('createRoomModal');
        this.closeModal('addFriendModal');
        this.closeModal('adminCreateRoomModal');
        this.closeSettingsPanel();
        this.closeEmojiPanel();
        this.closeAdminPanel();
        
        
        this.renderOnlineUsers();
        
        
        this.updateUserInfo();
        
        
        this.renderFriendsList();
        
        
        this.backToRoom();
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = UIManager;
} else {
    window.UIManager = UIManager;
}
