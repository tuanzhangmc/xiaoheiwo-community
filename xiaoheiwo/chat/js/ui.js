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

        this.bindMuteEvents();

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
                        const titleMap = { login: '登录', register: '注册', forgot: '找回密码', site: '站点账号登录' };
                        titleEl.textContent = titleMap[tabName] || '登录';
                    }

                    if (tabName === 'site') this.loadIdentitySites();
                    
                    if (window.App && App.navigateTo) {
                        App.navigateTo('login', { tab: tabName }, true);
                    }

                    // 切换 tab 时若该表单尚无验证码挑战（如页面加载时隐藏表单的请求丢失），补拉一题
                    const keyMap = { login: 'login', register: 'register', forgot: 'forgot' };
                    const captchaKey = keyMap[tabName];
                    const hMap = { login: 'verifyHint', register: 'registerVerifyHint', forgot: 'forgotVerifyHint' };
                    if (captchaKey && window.__captchaStates && !window.__captchaStates[captchaKey]?.challengeId) {
                        this.requestCaptcha(captchaKey, hMap[captchaKey]);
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
                        
                        this.resetHumanVerify('login', 'verifyHint');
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

            const siteForm = document.getElementById('siteForm');
            if (siteForm) {
                siteForm.addEventListener('submit', (event) => {
                    event.preventDefault();
                    this.handleSiteLoginSubmit(event);
                });
                this.loadIdentitySites();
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
            
            this.initHumanVerify('login', 'verifyBox', 'verifyCheckbox', 'verifyPuzzle', 'verifyCanvas', 'verifySlider', 'verifyPiece', 'verifyHandle', 'verifyHint');
            this.initHumanVerify('register', 'registerVerifyBox', 'registerVerifyCheckbox', 'registerVerifyPuzzle', 'registerVerifyCanvas', 'registerVerifySlider', 'registerVerifyPiece', 'registerVerifyHandle', 'registerVerifyHint');
            this.initHumanVerify('forgot', 'forgotVerifyBox', 'forgotVerifyCheckbox', 'forgotVerifyPuzzle', 'forgotVerifyCanvas', 'forgotVerifySlider', 'forgotVerifyPiece', 'forgotVerifyHandle', 'forgotVerifyHint');
            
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
        
        // 主题单选按当前设置同步（无存值时用 HTML 默认 auto）
        const savedTheme = settings.theme || 'auto';
        themeOptions.forEach(option => {
            option.checked = (option.value === savedTheme);
        });
        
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

        const developerMode = document.getElementById('developerMode');
        if (developerMode) {
            developerMode.checked = settings.developerMode;
            developerMode.addEventListener('change', (event) => {
                Storage.updateSettings({ developerMode: event.target.checked });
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
            modal.classList.remove('hidden');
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

    // 反向 SSO：拉取已开通「站点账号登录」的站点
    loadIdentitySites() {
        const tabBtn = document.getElementById('siteLoginTabBtn');
        const select = document.getElementById('siteLoginSite');
        if (!select) return;
        fetch('/api/yaoLing/identity-sites', { credentials: 'include' })
            .then(r => r.json())
            .then(data => {
                const sites = (data && data.success && Array.isArray(data.sites)) ? data.sites : [];
                if (tabBtn) tabBtn.style.display = sites.length ? '' : 'none';
                if (!sites.length) return;
                const current = select.value;
                select.innerHTML = sites.map(s => {
                    const safeName = String(s.name || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
                    return '<option value="' + String(s.id).replace(/"/g, '&quot;') + '">' + safeName + '</option>';
                }).join('');
                if (current && sites.some(s => s.id === current)) select.value = current;
            })
            .catch(() => {});
    },

    handleSiteLoginSubmit(event) {
        event.preventDefault();
        const select = document.getElementById('siteLoginSite');
        const siteId = select ? select.value : '';
        const username = document.getElementById('siteLoginUsername').value.trim();
        const password = document.getElementById('siteLoginPassword').value;
        if (!siteId) { this.showError('暂无可用的站点账号登录'); return; }
        if (!username || !password) { this.showError('请输入站点账号和密码'); return; }

        const btn = event.target.querySelector('button[type="submit"]');
        const resetBtn = () => { if (btn) { btn.disabled = false; btn.textContent = '用站点账号登录'; } };
        if (btn) { btn.disabled = true; btn.textContent = '正在校验...'; }

        fetch('/api/yaoLing/siteLogin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ siteId, username, password })
        }).then(r => r.json()).then(data => {
            resetBtn();
            if (data && data.success) {
                document.getElementById('siteLoginPassword').value = '';
                this.closeModal('loginModal');
                // 通行证 Cookie 已下发，刷新后由 sso-auto-login 自动完成聊天室登录
                location.reload();
            } else {
                this.showError((data && data.error) || '站点账号登录失败');
            }
        }).catch(() => {
            resetBtn();
            this.showError('网络错误，请稍后再试');
        });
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
            
            if (!this.isHumanVerified('login')) {
                this.showError('请先完成人机验证');
                return;
            }
            
            console.log('[登录调试] 开始账号密码登录...');
            const captchaData = this.getCaptchaData('login');
            UserManager.login(username, password, (success, message) => {
                console.log('[登录调试] 账号密码登录结果:', success, message);
                if (success) {
                    this.closeModal('loginModal');
                    App.initAfterLogin();
                } else {
                    this.showError(message);
                    this.resetHumanVerify('login', 'verifyHint');
                }
            }, false, captchaData.captchaId, captchaData.captchaAnswer);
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
            
            if (!this.isHumanVerified('login')) {
                this.showError('请先完成人机验证');
                return;
            }
            
            console.log('[登录调试] 开始邮箱验证码登录...');
            const captchaData = this.getCaptchaData('login');
            UserManager.loginWithEmail(email, code, (success, message) => {
                console.log('[登录调试] 邮箱验证码登录结果:', success, message);
                if (success) {
                    this.closeModal('loginModal');
                    App.initAfterLogin();
                } else {
                    this.showError(message);
                    this.resetHumanVerify('login', 'verifyHint');
                }
            }, captchaData.captchaId, captchaData.captchaAnswer);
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
        
        if (!this.isHumanVerified('register')) {
            this.showError('请先完成人机验证');
            return;
        }
        
        const captchaData = this.getCaptchaData('register');
        UserManager.registerWithEmail(username, password, email, code, avatar, (success, message) => {
            if (success) {
                const authTabs = document.querySelectorAll('.auth-tab');
                authTabs.forEach(tab => tab.classList.remove('active'));
                document.querySelector('[data-tab="login"]').classList.add('active');
                
                const authForms = document.querySelectorAll('.auth-form');
                authForms.forEach(f => f.classList.remove('active'));
                document.getElementById('loginForm').classList.add('active');
                
                form.reset();
                this.resetHumanVerify('register', 'registerVerifyHint');
                this.showSuccess(message);
            } else {
                this.showError(message);
                this.resetHumanVerify('register', 'registerVerifyHint');
            }
        }, captchaData.captchaId, captchaData.captchaAnswer);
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
        
        if (!this.isHumanVerified('forgot')) {
            this.showError('请先完成人机验证');
            return;
        }
        
        const captchaData = this.getCaptchaData('forgot');
        UserManager.resetPassword(email, code, newPassword, (success, message) => {
            if (success) {
                const authTabs = document.querySelectorAll('.auth-tab');
                authTabs.forEach(tab => tab.classList.remove('active'));
                document.querySelector('[data-tab="login"]').classList.add('active');
                
                const authForms = document.querySelectorAll('.auth-form');
                authForms.forEach(f => f.classList.remove('active'));
                document.getElementById('loginForm').classList.add('active');
                
                form.reset();
                this.resetHumanVerify('forgot', 'forgotVerifyHint');
                this.showSuccess(message);
            } else {
                this.showError(message);
                this.resetHumanVerify('forgot', 'forgotVerifyHint');
            }
        }, captchaData.captchaId, captchaData.captchaAnswer);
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
    
    // 自写人机验证（服务端拼图滑块

    initHumanVerify(key, boxId, checkboxId, puzzleId, canvasId, sliderId, pieceId, handleId, hintId) {
        window.__captchaStates = window.__captchaStates || {};
        if (!window.__captchaStates[key]) {
            window.__captchaStates[key] = { challengeId: '', targetX: 0, seed: 0, offset: 0, verified: false };
        }
        const state = window.__captchaStates[key];

        const checkboxEl = document.getElementById(checkboxId);
        if (checkboxEl) {
            // 复选框点击/键盘激活：仿 Cloudflare Turnstile，点击即向服务端提交挑战完成认证
            const activate = () => {
                if (state.verified) return;
                // 挑战尚未就绪（请求中或失败），提示稍候
                if (!state.challengeId) {
                    // 退出登录后本地挑战已被清空：点击后才重新领取，领到后自动完成校验
                    state.pendingClick = true;
                    const hintEl = document.getElementById(hintId);
                    if (hintEl) hintEl.textContent = '验证加载中，请稍候...';
                    this.requestCaptcha(key, hintId);
                    return;
                }
                // 点击模式：直接提交（offset 无意义，服务端点击模式仅校验挑战有效性）
                const slider = document.getElementById(sliderId);
                const piece = document.getElementById(pieceId);
                const handle = document.getElementById(handleId);
                this._submitOffset(key, slider, piece, handle, hintId);
            };
            checkboxEl.addEventListener('click', (e) => {
                e.preventDefault();
                activate();
            });
            checkboxEl.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    activate();
                }
            });
        }

        // 立即请求一题（每个表单各拿一个独立挑战）
        this.requestCaptcha(key, hintId);
    },

    // 打开拼图面板：绘制背景、显示滑块轨道
    _openPuzzle(key, boxId, puzzleId, canvasId, sliderId, pieceId, handleId, hintId) {
        const state = window.__captchaStates[key];
        const puzzleEl = document.getElementById(puzzleId);
        if (puzzleEl) puzzleEl.style.display = 'block';
        const hintEl = document.getElementById(hintId);
        if (hintEl) hintEl.textContent = '请拖动滑块完成拼图';

        const canvas = document.getElementById(canvasId);
        if (canvas) this._drawPuzzle(canvas, state.seed);
        this._bindSliderDrag(key, canvasId, sliderId, pieceId, handleId, hintId);
    },

    // 关闭某表单的拼图面板（切换 tab 或另一表单打开时）
    _closePuzzle(key) {
        if (window.__captchaPuzzleOpen === key) window.__captchaPuzzleOpen = null;
        const keyToPuzzle = {
            login: 'verifyPuzzle', register: 'registerVerifyPuzzle', forgot: 'forgotVerifyPuzzle'
        };
        const puzzleEl = document.getElementById(keyToPuzzle[key]);
        if (puzzleEl) puzzleEl.style.display = 'none';
    },

    // 绘制拼图背景：用服务端种子生成确定性图案 + 缺口
    _drawPuzzle(canvas, seed) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        // 种子伪随机
        let s = (seed >>> 0) || 12345;
        const rnd = () => {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 4294967296;
        };
        // 背景
        const grad = ctx.createLinearGradient(0, 0, W, H);
        grad.addColorStop(0, `hsl(${Math.floor(rnd() * 360)}, 45%, 82%)`);
        grad.addColorStop(1, `hsl(${Math.floor(rnd() * 360)}, 50%, 70%)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        // 装饰圆形/波浪
        for (let i = 0; i < 12; i++) {
            ctx.beginPath();
            ctx.arc(rnd() * W, rnd() * H, 6 + rnd() * 26, 0, Math.PI * 2);
            ctx.fillStyle = `hsla(${Math.floor(rnd() * 360)}, 55%, 55%, ${0.15 + rnd() * 0.2})`;
            ctx.fill();
        }
        // 缺口：挖出一个 50x50 的方块（用 targetX 定位）
        // targetX 通过 canvas 的 data-* 传递（_bindSliderDrag 里读取）
        const targetX = parseInt(canvas.dataset.targetX || '60', 10);
        const gapY = Math.max(20, Math.floor(H / 2) - 25);
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        ctx.fillRect(targetX, gapY, 50, 50);
        ctx.restore();
        // 缺口边框提示
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 2;
        ctx.strokeRect(targetX, gapY, 50, 50);
        // 记录缺口纵向位置供滑块使用
        canvas.dataset.gapY = String(gapY);
    },

    // 绑定滑块拖拽：拖到与缺口对齐时校验
    _bindSliderDrag(key, canvasId, sliderId, pieceId, handleId, hintId) {
        const slider = document.getElementById(sliderId);
        const piece = document.getElementById(pieceId);
        const handle = document.getElementById(handleId);
        const canvas = document.getElementById(canvasId);
        if (!slider || !piece || !handle || !canvas) return;
        const state = window.__captchaStates[key];
        const gapY = parseInt(canvas.dataset.gapY || '0', 10);
        const maxDrag = slider.clientWidth - handle.offsetWidth;

        let dragging = false;
        let startX = 0;
        let startPiece = 0;

        // 记录当前 CSS 像素偏移；提交时映射到画布内部坐标系（canvas.width 像素宽）
        let currentCssOffset = 0;
        // CSS 像素 -> 画布内部像素的缩放比例
        const scaleToCanvas = () => {
            const sliderW = slider.clientWidth || 1;
            return canvas.width / sliderW;
        };

        const onMove = (clientX) => {
            let dx = clientX - startX;
            let left = Math.max(0, Math.min(maxDrag, startPiece + dx));
            piece.style.left = left + 'px';
            handle.style.left = left + 'px';
            currentCssOffset = left;
        };

        const finish = () => {
            dragging = false;
            slider.classList.remove('dragging');
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
            document.removeEventListener('touchmove', onTouchMove);
            document.removeEventListener('touchend', onTouchEnd);
            // 映射到画布内部坐标后存储，供服务端校验（服务端 targetX 为画布内部像素）
            state.offset = Math.round(currentCssOffset * scaleToCanvas());
            // 提交偏移给服务端校验
            this._submitOffset(key, slider, piece, handle, hintId);
        };

        const onMouseMove = (e) => { if (dragging) onMove(e.clientX); };
        const onMouseUp = () => { if (dragging) finish(); };
        const onTouchMove = (e) => {
            if (dragging && e.touches.length) onMove(e.touches[0].clientX);
        };
        const onTouchEnd = () => { if (dragging) finish(); };

        handle.addEventListener('mousedown', (e) => {
            e.preventDefault();
            dragging = true;
            startX = e.clientX;
            startPiece = parseInt(piece.style.left || '0', 10) || 0;
            slider.classList.add('dragging');
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        });
        handle.addEventListener('touchstart', (e) => {
            if (e.touches.length) {
                dragging = true;
                startX = e.touches[0].clientX;
                startPiece = parseInt(piece.style.left || '0', 10) || 0;
                slider.classList.add('dragging');
                document.addEventListener('touchmove', onTouchMove);
                document.addEventListener('touchend', onTouchEnd);
            }
        }, { passive: true });
    },

    // 提交滑块偏移到服务端校验，通过则标记 verified
    _submitOffset(key, slider, piece, handle, hintId) {
        const state = window.__captchaStates[key];
        if (!state || !state.challengeId) return;
        const offset = state.offset || 0;
        if (WebSocketManager.sendVerifyCaptcha) {
            // 记录待校验上下文，服务端 captcha_verify_result 到达时据此渲染结果
            window.__captchaPendingVerify = {
                key,
                slider,
                piece,
                handle,
                hintId
            };
            WebSocketManager.sendVerifyCaptcha(state.challengeId, offset);
            const hintEl = document.getElementById(hintId);
            if (hintEl) hintEl.textContent = '验证中...';
        } else {
            // 兼容：本地按服务端容差近似判定（不推荐，正式走服务端）
            const tol = 4;
            if (Math.abs(offset - state.targetX) <= tol) {
                this._markVerified(key, slider, piece, handle, hintId);
            } else {
                this._markFailed(slider, piece, handle, hintId);
            }
        }
    },

    // 服务端校验通过后的 UI 状态：绿色对勾 + 收起拼图
    _markVerified(key, slider, piece, handle, hintId) {
        const state = window.__captchaStates[key];
        if (state) state.verified = true;
        if (slider) slider.classList.add('success');
        const hintEl = document.getElementById(hintId);
        if (hintEl) hintEl.textContent = '验证通过 ✓';
        // 延迟收起拼图，展示成功状态
        setTimeout(() => {
            if (window.__captchaPuzzleOpen === key) window.__captchaPuzzleOpen = null;
            const keyToPuzzle = { login: 'verifyPuzzle', register: 'registerVerifyPuzzle', forgot: 'forgotVerifyPuzzle' };
            const puzzleEl = document.getElementById(keyToPuzzle[key]);
            if (puzzleEl) puzzleEl.style.display = 'none';
            // 复选框变绿
            const keyToCheckbox = { login: 'verifyCheckbox', register: 'registerVerifyCheckbox', forgot: 'forgotVerifyCheckbox' };
            const cb = document.getElementById(keyToCheckbox[key]);
            if (cb) cb.classList.add('checked');
            const box = cb ? cb.closest('.turnstile-box') : null;
            if (box) box.classList.add('verified');
            const label = box ? box.querySelector('.turnstile-label') : null;
            if (label) label.textContent = '验证通过';
        }, 400);
    },

    // 校验失败：提示重试，重置拼图
    _markFailed(slider, piece, handle, hintId) {
        if (slider) slider.classList.add('error');
        const hintEl = document.getElementById(hintId);
        if (hintEl) hintEl.textContent = '未对齐，请重试';
        setTimeout(() => {
            if (slider) { slider.classList.remove('error', 'success'); }
            if (piece) piece.style.left = '0px';
            if (handle) handle.style.left = '0px';
        }, 700);
    },

    // 向服务端请求新的验证码挑战，收到 captcha_challenge 后渲染
    // 使用单一全局监听器 + FIFO 队列：每个请求把回调入队，服务器每个挑战弹出队首回调。
    // 这样登录/注册/忘记密码三个表单各自拿到独立挑战，不会互相覆盖。
    requestCaptcha(key, hintId) {
        window.__captchaStates = window.__captchaStates || {};
        window.__captchaQueue = window.__captchaQueue || [];

        // 若全局监听器尚未注册，注册一个（只注册一次，避免多个监听器共享同一挑战）
        if (!window.__captchaListenerRegistered) {
            window.__captchaListenerRegistered = true;
            WebSocketManager.on('captcha_challenge', (data) => {
                const cb = window.__captchaQueue.shift();
                if (cb) cb(data);
            });
            // 服务端校验结果回调：captcha_verify_result
            WebSocketManager.on('captcha_verify_result', (data) => {
                const pending = window.__captchaPendingVerify;
                if (!pending) return;
                window.__captchaPendingVerify = null;
                if (data && data.success) {
                    this._markVerified(pending.key, pending.slider, pending.piece, pending.handle, pending.hintId);
                } else {
                    this._markFailed(pending.slider, pending.piece, pending.handle, pending.hintId);
                }
            });
        }

        const state = window.__captchaStates[key] || { challengeId: '', targetX: 0, seed: 0, offset: 0, verified: false };
        window.__captchaStates[key] = state;

        // 重置状态
        state.verified = false;
        state.challengeId = '';
        state.offset = 0;
        const hintEl = document.getElementById(hintId);
        if (hintEl) hintEl.textContent = '加载中...';

        // 将渲染回调入队，待服务端挑战到达时分配
        window.__captchaQueue.push((data) => {
            if (!data || !data.challengeId) return;
            state.challengeId = data.challengeId;
            state.targetX = data.targetX || 0;
            state.seed = data.seed || 0;
            state.offset = 0;
            // 把 targetX 写入各表单 canvas 的 data-*，绘制时读取
            const keyToCanvas = { login: 'verifyCanvas', register: 'registerVerifyCanvas', forgot: 'forgotVerifyCanvas' };
            const canvasEl = document.getElementById(keyToCanvas[key]);
            if (canvasEl) {
                canvasEl.dataset.targetX = String(state.targetX);
                // 挑战到达后立即重绘拼图背景（用新 seed）
                this._drawPuzzle(canvasEl, state.seed);
            }
            if (hintEl) hintEl.textContent = '点击复选框完成人机验证';
            // 用户在挑战加载完成前就点了复选框：领到挑战后自动提交
            if (state.pendingClick) {
                state.pendingClick = false;
                const keyToSlider = { login: 'verifySlider', register: 'registerVerifySlider', forgot: 'forgotVerifySlider' };
                const keyToPiece = { login: 'verifyPiece', register: 'registerVerifyPiece', forgot: 'forgotVerifyPiece' };
                const keyToHandle = { login: 'verifyHandle', register: 'registerVerifyHandle', forgot: 'forgotVerifyHandle' };
                this._submitOffset(
                    key,
                    document.getElementById(keyToSlider[key]),
                    document.getElementById(keyToPiece[key]),
                    document.getElementById(keyToHandle[key]),
                    hintId
                );
            }
        });
        WebSocketManager.sendGetCaptcha();
    },

    // 是否已通过验证（复选框已变绿）
    isHumanVerified(key) {
        const states = window.__captchaStates || {};
        const state = states[key];
        return !!(state && state.challengeId && state.verified);
    },

    // 获取验证码数据 { captchaId, captchaAnswer }
    getCaptchaData(key) {
        const states = window.__captchaStates || {};
        const state = states[key];
        if (!state || !state.challengeId) return { captchaId: '', captchaAnswer: '' };
        return { captchaId: state.challengeId, captchaAnswer: String(state.offset) };
    },

    // 只清空本地验证状态与界面，不请求新挑战（退出登录时用）
    clearHumanVerifyState(key) {
        window.__captchaStates = window.__captchaStates || {};
        const state = window.__captchaStates[key];
        if (state) {
            state.challengeId = '';
            state.offset = 0;
            state.verified = false;
            state.pendingClick = false;
        }
        const keyToHint = { login: 'verifyHint', register: 'registerVerifyHint', forgot: 'forgotVerifyHint' };
        const hintEl = document.getElementById(keyToHint[key]);
        if (hintEl) hintEl.textContent = '点击复选框完成人机验证';
        if (window.__captchaPuzzleOpen === key) window.__captchaPuzzleOpen = null;
        const keyToPuzzle = { login: 'verifyPuzzle', register: 'registerVerifyPuzzle', forgot: 'forgotVerifyPuzzle' };
        const puzzleEl = document.getElementById(keyToPuzzle[key]);
        if (puzzleEl) puzzleEl.style.display = 'none';
        const keyToCheckbox = { login: 'verifyCheckbox', register: 'registerVerifyCheckbox', forgot: 'forgotVerifyCheckbox' };
        const cb = document.getElementById(keyToCheckbox[key]);
        if (cb) {
            cb.classList.remove('checked');
            const box = cb.closest('.turnstile-box');
            if (box) box.classList.remove('verified');
            const label = box ? box.querySelector('.turnstile-label') : null;
            if (label) label.textContent = '我不是机器人';
        }
    },

    resetHumanVerify(key, hintId) {
        // 重置并重新请求一题
        window.__captchaStates = window.__captchaStates || {};
        if (!window.__captchaStates[key]) {
            window.__captchaStates[key] = { challengeId: '', targetX: 0, seed: 0, offset: 0, verified: false };
        }
        const state = window.__captchaStates[key];
        state.challengeId = '';
        state.offset = 0;
        state.verified = false;
        // 复位 UI：收起拼图、复选框恢复未选
        const keyToPuzzle = { login: 'verifyPuzzle', register: 'registerVerifyPuzzle', forgot: 'forgotVerifyPuzzle' };
        const puzzleEl = document.getElementById(keyToPuzzle[key]);
        if (puzzleEl) puzzleEl.style.display = 'none';
        const keyToCheckbox = { login: 'verifyCheckbox', register: 'registerVerifyCheckbox', forgot: 'forgotVerifyCheckbox' };
        const cb = document.getElementById(keyToCheckbox[key]);
        if (cb) {
            cb.classList.remove('checked');
            const box = cb.closest('.turnstile-box');
            if (box) box.classList.remove('verified');
            const label = box ? box.querySelector('.turnstile-label') : null;
            if (label) label.textContent = '我不是机器人';
        }
        if (hintId) {
            this.requestCaptcha(key, hintId);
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
                <span class="online-avatar-wrap">
                    <img src="${UserManager.getAvatarUrl(user.avatar)}" alt="${nick}" class="avatar" onerror="this.src='assets/images/avatar1.jpg'">
                    ${user.verified ? `<span class="online-avatar-verified ${user.verifyType === 'official' ? 'is-official' : ''}" title="${user.verifyLabel || (user.verifyType === 'official' ? '官方认证' : 'B站UP认证')}"><i class="fas fa-check"></i></span>` : ''}
                </span>
                <div class="user-info">
                    <div class="user-name">${nick}${Utils.renderUserBadges(user)}</div>
                    <div class="user-status">${user.status === 'online' ? '在线' : user.status === 'away' ? '离开' : '离线'}</div>
                    ${user.signature ? `<div class="user-signature">${Utils.escapeHtml(user.signature)}</div>` : ''}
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
            const isOnline = WebSocketManager.isConnected();
            serverStatus.className = `status ${isOnline ? 'online' : 'offline'}`;
            serverStatus.textContent = isOnline ? '在线' : '离线';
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

    // 顶部连接状态横幅：服务器/frp 掉线时明确提示，而不是静默重连
    showConnectionBanner(message, state, showReload) {
        let el = document.getElementById('connectionBanner');
        if (!el) {
            el = document.createElement('div');
            el.id = 'connectionBanner';
            el.className = 'connection-banner';
            el.innerHTML = '<span class="conn-dot"></span><span class="conn-text"></span><button type="button" class="conn-reload">刷新页面</button>';
            document.body.appendChild(el);
            const btn = el.querySelector('.conn-reload');
            if (btn) btn.addEventListener('click', () => location.reload());
        }
        if (this._connBannerTimer) {
            clearTimeout(this._connBannerTimer);
            this._connBannerTimer = null;
        }
        el.className = 'connection-banner ' + (state || 'reconnecting');
        const textEl = el.querySelector('.conn-text');
        if (textEl) textEl.textContent = message;
        const btn = el.querySelector('.conn-reload');
        if (btn) btn.style.display = showReload ? 'inline-flex' : 'none';
        el.style.display = 'flex';
    },

    isConnectionBannerVisible() {
        const el = document.getElementById('connectionBanner');
        return !!(el && el.style.display !== 'none' && el.style.display !== '');
    },

    showConnectionRestored() {
        this.showConnectionBanner('连接已恢复', 'online', false);
        this._connBannerTimer = setTimeout(() => {
            this.hideConnectionBanner();
        }, 2200);
    },

    hideConnectionBanner() {
        if (this._connBannerTimer) {
            clearTimeout(this._connBannerTimer);
            this._connBannerTimer = null;
        }
        const el = document.getElementById('connectionBanner');
        if (el) el.style.display = 'none';
    },

    showToast(message, type = 'info', duration = 3000) {
        // 右下角卡片式提示：图标 + 标题 + 内容 + 关闭，堆叠在 #toastStack
        let stack = document.getElementById('toastStack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'toastStack';
            document.body.appendChild(stack);
        }

        const meta = {
            success: { icon: 'fa-check', title: '成功' },
            error: { icon: 'fa-times', title: '错误' },
            warning: { icon: 'fa-exclamation', title: '警告' },
            info: { icon: 'fa-info', title: '提示' }
        }[type] || { icon: 'fa-info', title: '提示' };

        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;

        const icon = document.createElement('div');
        icon.className = 'toast-icon';
        icon.innerHTML = `<i class="fas ${meta.icon}"></i>`;

        const body = document.createElement('div');
        body.className = 'toast-body';
        const title = document.createElement('div');
        title.className = 'toast-title';
        title.textContent = meta.title;
        const msg = document.createElement('div');
        msg.className = 'toast-msg';
        if (typeof message === 'string' || typeof message === 'number') {
            msg.textContent = message;
        } else if (message && message.nodeType === 1) {
            msg.appendChild(message);
        }
        body.appendChild(title);
        body.appendChild(msg);

        const closeBtn = document.createElement('button');
        closeBtn.className = 'toast-close';
        closeBtn.type = 'button';
        closeBtn.setAttribute('aria-label', '关闭');
        closeBtn.textContent = '×';

        toast.appendChild(icon);
        toast.appendChild(body);
        toast.appendChild(closeBtn);
        stack.appendChild(toast);

        let removed = false;
        const dismiss = () => {
            if (removed) return;
            removed = true;
            toast.classList.remove('show');
            setTimeout(() => {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
            }, 280);
        };
        closeBtn.addEventListener('click', dismiss);

        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(dismiss, duration);
    },

    // 顶部同步提示条：历史消息同步期间常驻，避免用户以为卡死
    showSyncHint(message = '正在同步历史记录') {
        let el = document.getElementById('historySyncHint');
        if (!el) {
            el = document.createElement('div');
            el.id = 'historySyncHint';
            el.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:99999;display:flex;align-items:center;gap:8px;padding:8px 16px;border-radius:999px;background:rgba(0,0,0,.72);color:#fff;font-size:13px;line-height:1;box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:none;transition:opacity .25s ease;backdrop-filter:blur(6px);';
            el.innerHTML = '<i class="fas fa-circle-notch fa-spin"></i><span></span>';
            document.body.appendChild(el);
            el.style.opacity = '0';
            requestAnimationFrame(() => { el.style.opacity = '1'; });
        }
        const text = el.querySelector('span');
        if (text) text.textContent = message;
        requestAnimationFrame(() => { el.style.opacity = '1'; });
    },

    hideSyncHint() {
        const el = document.getElementById('historySyncHint');
        if (!el) return;
        el.style.opacity = '0';
        setTimeout(() => {
            if (el.parentNode) el.parentNode.removeChild(el);
        }, 260);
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

        // 账号安全：B站身份绑定状态（网页端只展示状态与解绑，不提供绑定入口）
        const toyBindStatus = document.getElementById('toyBindStatus');
        const toyUnbindBtn = document.getElementById('toyUnbindBtn');
        const toyBindHint = document.getElementById('toyBindHint');
        const toyUnbindPassword = document.getElementById('toyUnbindPassword');
        if (toyBindStatus) {
            if (user.toyBound) {
                toyBindStatus.innerHTML = '<span style="color:#16a34a;"><i class="fas fa-check-circle"></i> 已绑定B站身份</span>';
                if (toyUnbindBtn) toyUnbindBtn.style.display = '';
                if (toyBindHint) toyBindHint.textContent = '绑定后可在 Toy 内一键登录；解绑后需用账号密码登录';
            } else {
                toyBindStatus.textContent = '未绑定';
                if (toyUnbindBtn) toyUnbindBtn.style.display = 'none';
                if (toyUnbindPassword) { toyUnbindPassword.style.display = 'none'; toyUnbindPassword.value = ''; }
                if (toyBindHint) toyBindHint.textContent = '如需绑定，请在 Toy 客户端登录后按提示绑定，账号仍是同一个';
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

        // 账号安全：解绑 B站身份（需密码）
        const toyUnbindBtn = document.getElementById('toyUnbindBtn');
        const toyUnbindPassword = document.getElementById('toyUnbindPassword');
        if (toyUnbindBtn) {
            toyUnbindBtn.addEventListener('click', () => {
                const self = this;
                if (toyUnbindPassword && toyUnbindPassword.style.display === 'none') {
                    toyUnbindPassword.style.display = '';
                    toyUnbindPassword.focus();
                    toyUnbindBtn.querySelector('span').textContent = '确认解绑';
                    return;
                }
                const pwd = toyUnbindPassword ? toyUnbindPassword.value : '';
                if (!pwd) { self.showToast('请输入登录密码'); return; }
                toyUnbindBtn.disabled = true;
                WebSocketManager.once('toyUnbindResult', (data) => {
                    toyUnbindBtn.disabled = false;
                    if (data && data.success) {
                        self.showToast(data.message || '已解绑');
                        if (UserManager.currentUser) {
                            UserManager.currentUser.toyBound = false;
                            Storage.saveUserInfo(UserManager.currentUser);
                        }
                        self.fillProfileForm();
                    } else {
                        self.showToast((data && data.message) || '解绑失败');
                    }
                });
                WebSocketManager.sendToyUnbind(pwd);
            });
        }

        // 账号安全：修改密码
        const changePasswordBtn = document.getElementById('changePasswordBtn');
        if (changePasswordBtn) {
            changePasswordBtn.addEventListener('click', () => {
                const self = this;
                const oldPwd = (document.getElementById('oldPasswordInput')?.value || '');
                const newPwd = (document.getElementById('newPasswordInput')?.value || '');
                if (newPwd.length < 6) { self.showToast('新密码至少需要 6 位'); return; }
                changePasswordBtn.disabled = true;
                WebSocketManager.once('passwordChanged', (data) => {
                    changePasswordBtn.disabled = false;
                    if (data && data.success) {
                        self.showToast(data.message || '密码已更新');
                        const o = document.getElementById('oldPasswordInput');
                        const n = document.getElementById('newPasswordInput');
                        if (o) o.value = '';
                        if (n) n.value = '';
                        if (UserManager.currentUser) {
                            UserManager.currentUser.password = newPwd;
                            Storage.saveUserInfo(UserManager.currentUser);
                        }
                    } else {
                        self.showToast((data && data.message) || '修改失败');
                    }
                });
                WebSocketManager.sendChangePassword(oldPwd, newPwd);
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
                        <img src="${avatarUrl}" alt="${Utils.escapeHtml(nick)}" onerror="this.src='assets/images/avatar1.jpg'">
                        <span class="online-status"></span>
                    </div>
                    <div class="user-info">
                        <span class="user-name">${Utils.escapeHtml(nick)}${Utils.renderUserBadges(friend)}</span>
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

        const titleSearchBtn = document.getElementById('adminTitleSearchBtn');
        if (titleSearchBtn) titleSearchBtn.addEventListener('click', () => this.findTitleUser());
        const titleSearchInput = document.getElementById('adminTitleSearchInput');
        if (titleSearchInput) {
            titleSearchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); this.findTitleUser(); }
            });
        }
        const titleResult = document.getElementById('adminTitleUserResult');
        if (titleResult) {
            titleResult.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-title-action]');
                if (!btn) return;
                this.setUserTitle(btn.dataset.userId, btn.dataset.titleAction === 'clear');
            });
            titleResult.addEventListener('input', (e) => {
                if (e.target && (e.target.id === 'adminTitleInput' || e.target.id === 'adminTitleColorInput')) {
                    this.updateTitleBadgePreview();
                }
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

        const addUserBtn = document.getElementById('adminAddUserBtn');
        if (addUserBtn) {
            addUserBtn.addEventListener('click', () => this.showModal('adminAddUserModal'));
        }
        const confirmAddUser = document.getElementById('adminConfirmAddUser');
        if (confirmAddUser) {
            confirmAddUser.addEventListener('click', () => this.adminAddUser());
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

        const annRefreshBtn = document.getElementById('chatAdminAnnounceRefresh');
        if (annRefreshBtn) {
            annRefreshBtn.addEventListener('click', () => this.loadAdminAnnouncements());
        }

        // AI 罗小黑配置
        const aiSaveBtn = document.getElementById('aiSaveBtn');
        if (aiSaveBtn) {
            aiSaveBtn.addEventListener('click', () => this.saveAdminAIConfig());
        }
        const aiReloadBtn = document.getElementById('aiReloadBtn');
        if (aiReloadBtn) {
            aiReloadBtn.addEventListener('click', () => this.loadAdminAIConfig());
        }
        WebSocketManager.on('adminAIConfig', (data) => this.renderAdminAIConfig(data));

        const annTargetRadios = document.querySelectorAll('input[name="annTarget"]');
        annTargetRadios.forEach(radio => {
            radio.addEventListener('change', (e) => {
                const annRoomGroup = document.getElementById('annRoomGroup');
                if (annRoomGroup) {
                    annRoomGroup.style.display = e.target.value === 'room' ? 'block' : 'none';
                }
            });
        });

        WebSocketManager.on('admin_title_user', (data) => this.renderTitleUserResult(data));
        WebSocketManager.on('admin_title_set_result', (data) => {
            if (!data) return;
            this.showToast(data.message || (data.success ? '已更新头衔' : '操作失败'), data.success ? 'success' : 'error');
            if (data.success && data.title !== undefined) this.syncTitleResultAfterSet(data);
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
        WebSocketManager.on('adminMuteUserResult', (data) => {
            this.showToast(data.message);
            this.loadAdminUsers();
            this.loadAdminStats();
        });
        WebSocketManager.on('adminUnmuteUserResult', (data) => {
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
        WebSocketManager.on('adminCreateUserResult', (data) => {
            this.showToast(data.message);
            const btn = document.getElementById('adminConfirmAddUser');
            if (btn) { btn.disabled = false; btn.textContent = '添加'; }
            if (data.success) {
                this.closeModal('adminAddUserModal');
                const u = document.getElementById('adminNewUsername');
                const n = document.getElementById('adminNewNickname');
                const p = document.getElementById('adminNewUserPassword');
                if (u) u.value = '';
                if (n) n.value = '';
                if (p) p.value = '';
                this.loadAdminUsers();
                this.loadAdminStats();
            }
        });
        WebSocketManager.on('adminAnnouncementResult', (data) => {
            this.showToast(data.message);
            this.loadAdminStats();
            if (data && data.success) this.loadAdminAnnouncements();
        });
        // 公告列表 / 删除结果（聊天室后台内置的公告管理）
        WebSocketManager.on('admin_announcements_list', (data) => {
            // 聊天室后台只管默认房间（general）的公告，论坛的公告不在这个面板出现
            if (data && data.scope && data.scope !== 'general') return;
            this.renderChatAdminAnnouncements(data);
        });
        WebSocketManager.on('admin_delete_announcement_result', (data) => {
            if (!data) return;
            this.showToast(data.message || (data.success ? '公告已删除' : '删除失败'));
            if (data.success) {
                this.loadAdminAnnouncements();
                this.loadAdminStats();
            }
        });
        WebSocketManager.on('announcement_deleted', (data) => {
            if (!data || !data.id) return;
            const box = document.getElementById('chatAdminAnnounceList');
            if (!box) return;
            const item = box.querySelector(`[data-announce-id="${data.id}"]`);
            if (item) item.remove();
            if (!box.querySelector('.forum-admin-announce-item')) {
                box.innerHTML = '<div class="forum-admin-announce-meta">暂无公告</div>';
            }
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
            announcements: '系统公告',
            titles: '头衔管理',
            ai: 'AI 罗小黑'
        };
        const titleEl = document.getElementById('adminPageTitle');
        if (titleEl) {
            titleEl.textContent = titles[tab] || '后台管理';
        }

        if (tab === 'users') this.loadAdminUsers();
        if (tab === 'rooms') this.loadAdminRooms();
        if (tab === 'messages') this.loadAdminMessages();
        if (tab === 'announcements') this.loadAdminAnnouncements();
        if (tab === 'ai') this.loadAdminAIConfig();
    },

    loadAdminAIConfig() {
        WebSocketManager.adminGetAIConfig();
    },

    renderAdminAIConfig(data) {
        const cfg = data && data.config;
        if (!cfg) return;
        const setVal = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.value = val === undefined || val === null ? '' : val;
        };
        const setChecked = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.checked = !!val;
        };

        setChecked('aiEnabled', cfg.enabled);
        setVal('aiBaseUrl', cfg.baseUrl || '');
        setVal('aiModel', cfg.model || '');
        setVal('aiTriggerKeywords', (cfg.triggerKeywords || []).join('，'));
        setVal('aiContextLimit', cfg.contextLimit);
        setVal('aiTemperature', cfg.temperature);
        setVal('aiMaxTokens', cfg.maxTokens);
        setVal('aiCooldown', cfg.cooldownMs);
        setVal('aiMaxReplies', cfg.maxRepliesPerMinute);
        setChecked('aiSilenceWhenAlone', cfg.silenceWhenAlone);
        setVal('aiSearchProvider', cfg.searchProvider || 'none');
        setChecked('aiAutoChatEnabled', cfg.autoChatEnabled);
        setChecked('aiJoinGreetEnabled', cfg.joinGreetEnabled);
        setVal('aiAutoChatIntervalMin', cfg.autoChatIntervalMin);

        // 密钥不回显，只提示是否已配置
        const keyInput = document.getElementById('aiApiKey');
        if (keyInput) keyInput.value = '';
        const searchKeyInput = document.getElementById('aiSearchApiKey');
        if (searchKeyInput) searchKeyInput.value = '';
        const keyHint = document.getElementById('aiKeyHint');
        if (keyHint) keyHint.textContent = cfg.hasApiKey ? '已配置 API Key（留空保持不变）' : '尚未配置 API Key';
        const configHint = document.getElementById('aiConfigHint');
        if (configHint && data.message) configHint.textContent = data.message;
    },

    saveAdminAIConfig() {
        const val = (id) => {
            const el = document.getElementById(id);
            return el ? String(el.value || '').trim() : '';
        };
        const checked = (id) => {
            const el = document.getElementById(id);
            return !!(el && el.checked);
        };
        const payload = {
            enabled: checked('aiEnabled'),
            baseUrl: val('aiBaseUrl'),
            model: val('aiModel'),
            triggerKeywords: val('aiTriggerKeywords'),
            contextLimit: Number(val('aiContextLimit')),
            temperature: Number(val('aiTemperature')),
            maxTokens: Number(val('aiMaxTokens')),
            cooldownMs: Number(val('aiCooldown')),
            maxRepliesPerMinute: Number(val('aiMaxReplies')),
            silenceWhenAlone: checked('aiSilenceWhenAlone'),
            searchProvider: val('aiSearchProvider') || 'none',
            autoChatEnabled: checked('aiAutoChatEnabled'),
            autoChatIntervalMin: Number(val('aiAutoChatIntervalMin')),
            joinGreetEnabled: checked('aiJoinGreetEnabled')
        };
        // 只有填了才提交，避免覆盖已保存的密钥
        const apiKey = val('aiApiKey');
        if (apiKey) payload.apiKey = apiKey;
        const searchKey = val('aiSearchApiKey');
        if (searchKey) payload.searchApiKey = searchKey;

        const hint = document.getElementById('aiConfigHint');
        if (hint) hint.textContent = '保存中...';
        WebSocketManager.adminSetAIConfig(payload);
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

    findTitleUser() {
        const input = document.getElementById('adminTitleSearchInput');
        const identifier = input ? input.value.trim() : '';
        if (!identifier) { this.showToast('请输入用户名或昵称', 'error'); return; }
        const btn = document.getElementById('adminTitleSearchBtn');
        if (btn) btn.disabled = true;
        WebSocketManager.send({ type: 'admin_find_title_user', data: { identifier, timestamp: Date.now() } });
    },

    renderTitleUserResult(data) {
        const btn = document.getElementById('adminTitleSearchBtn');
        if (btn) btn.disabled = false;
        const box = document.getElementById('adminTitleUserResult');
        if (!box) return;
        if (!data || !data.success || !data.user) {
            box.innerHTML = `<div class="table-empty">${Utils.escapeHtml((data && data.message) || '未找到该用户')}</div>`;
            return;
        }
        const u = data.user;
        const avatar = Utils.escapeHtml(u.avatar || 'assets/images/avatar1.jpg');
        box.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:12px;">
                <img src="${avatar}" alt="头像" style="width:40px;height:40px;border-radius:50%;object-fit:cover;">
                <div>
                    <div style="font-weight:600;">${Utils.escapeHtml(u.nickname || u.username)}</div>
                    <div style="font-size:12px;color:var(--text-secondary);">@${Utils.escapeHtml(u.username || '')} · ${Utils.escapeHtml(u.userId || '')}</div>
                </div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
                <input type="text" id="adminTitleInput" class="admin-search-input" maxlength="12" placeholder="小标签文字（最多12字，留空为清除）" value="${Utils.escapeHtml(u.title || '')}" style="flex:1;min-width:180px;">
                <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;">
                    颜色
                    <input type="color" id="adminTitleColorInput" value="${Utils.normalizeTitleColor(u.titleColor) || '#4a9c9c'}" style="width:38px;height:30px;padding:0;border:0;background:none;cursor:pointer;">
                </label>
                <span id="adminTitlePreview" class="user-title-badge">${u.title ? Utils.escapeHtml(u.title) : '预览'}</span>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <button class="btn btn-primary" type="button" data-title-action="set" data-user-id="${Utils.escapeHtml(u.userId || '')}">授予/更新</button>
                <button class="btn btn-secondary" type="button" data-title-action="clear" data-user-id="${Utils.escapeHtml(u.userId || '')}" style="color:#ec4137;border-color:rgba(236,65,55,.4)" ${u.title ? '' : 'disabled'}>撤销标签</button>
            </div>`;
        Utils.applyTitleBadgeColor(document.getElementById('adminTitlePreview'), u.titleColor);
    },

    updateTitleBadgePreview() {
        const input = document.getElementById('adminTitleInput');
        const color = document.getElementById('adminTitleColorInput');
        const preview = document.getElementById('adminTitlePreview');
        if (!preview) return;
        preview.textContent = (input && input.value.trim()) || '预览';
        Utils.applyTitleBadgeColor(preview, color ? color.value : '');
    },

    syncTitleResultAfterSet(data) {
        const input = document.getElementById('adminTitleInput');
        const color = document.getElementById('adminTitleColorInput');
        const clearBtn = document.querySelector('#adminTitleUserResult [data-title-action="clear"]');
        if (input) input.value = data.title || '';
        if (color) color.value = Utils.normalizeTitleColor(data.titleColor) || '#4a9c9c';
        if (clearBtn) clearBtn.disabled = !(data.title || '');
        this.updateTitleBadgePreview();
    },

    setUserTitle(userId, clear) {
        const input = document.getElementById('adminTitleInput');
        const colorInput = document.getElementById('adminTitleColorInput');
        const title = clear ? '' : (input ? input.value.trim() : '');
        const titleColor = clear ? '' : (colorInput ? colorInput.value : '');
        WebSocketManager.send({
            type: 'admin_set_user_title',
            data: { userId, title, titleColor, timestamp: Date.now() }
        });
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
            let statusClass = user.isBanned ? 'banned' : user.status;
            let statusText = user.isBanned ? '已封禁' : (user.status === 'online' ? '在线' : '离线');
            if (!user.isBanned && user.isMuted) {
                statusClass = 'muted';
                statusText = `禁言中 · 剩 ${this.formatMuteRemaining(user.muteInfo && user.muteInfo.until)}`;
            }
            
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

            const muteBtn = user.isMuted
                ? `<button class="action-btn action-btn-unmute" data-action="unmute" data-user-id="${user.id}">解除禁言</button>`
                : `<button class="action-btn action-btn-mute" data-action="mute" data-user-id="${user.id}">禁言</button>`;

            const adminBtn = user.isAdmin
                ? `<button class="action-btn action-btn-admin" data-action="unadmin" data-user-id="${user.id}">取消管理</button>`
                : `<button class="action-btn action-btn-admin" data-action="admin" data-user-id="${user.id}">设为管理</button>`;

            const deleteBtn = user.isAdmin || user.isRegistered === false
                ? ''
                : `<button class="action-btn action-btn-delete" data-action="delete" data-user-id="${user.id}">删除</button>`;

            return `
                <tr>
                    <td><img src="${avatarUrl}" alt="${user.nickname}" onerror="this.src='assets/images/avatar1.jpg'"></td>
                    <td>${Utils.escapeHtml(user.username)}</td>
                    <td>${Utils.escapeHtml(user.nickname)}</td>
                    <td><span class="user-status ${statusClass}">${statusText}</span></td>
                    <td>${joinDate}</td>
                    <td><span class="user-role ${roleClass}">${roleText}</span></td>
                    <td>
                        <div class="action-btns">
                            ${adminBtn}
                            ${banBtn}
                            ${muteBtn}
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
            case 'mute':
                this.openMuteDialog(userId);
                break;
            case 'unmute':
                if (confirm('确定要解除该用户的禁言吗？')) {
                    WebSocketManager.adminUnmuteUser(userId);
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

    muteState: null,

    formatMuteRemaining(until) {
        if (!until) return '';
        const ms = until - Date.now();
        if (ms <= 0) return '即将解除';
        const totalMinutes = Math.ceil(ms / 60000);
        const days = Math.floor(totalMinutes / 1440);
        const hours = Math.floor((totalMinutes % 1440) / 60);
        const minutes = totalMinutes % 60;
        if (days > 0) return `${days} 天${hours ? ` ${hours} 小时` : ''}`;
        if (hours > 0) return `${hours} 小时${minutes ? ` ${minutes} 分` : ''}`;
        return `${minutes} 分钟`;
    },

    // 管理端：选择禁言时长
    openMuteDialog(userId) {
        const existed = document.getElementById('muteDialogOverlay');
        if (existed) existed.remove();

        const presets = [
            { hours: 1, label: '1 小时' },
            { hours: 6, label: '6 小时' },
            { hours: 12, label: '12 小时' },
            { hours: 24, label: '1 天' },
            { hours: 72, label: '3 天' },
            { hours: 168, label: '7 天' }
        ];
        let selectedHours = 1;

        const overlay = document.createElement('div');
        overlay.id = 'muteDialogOverlay';
        overlay.className = 'mute-dialog-overlay';
        overlay.innerHTML = `
            <div class="mute-dialog" role="dialog" aria-modal="true">
                <div class="mute-dialog-header">
                    <h3><i class="fas fa-microphone-slash"></i> 禁言用户</h3>
                    <button class="mute-dialog-close" title="关闭"><i class="fas fa-times"></i></button>
                </div>
                <div class="mute-dialog-body">
                    <div class="mute-dialog-label">禁言时长</div>
                    <div class="mute-preset-grid">
                        ${presets.map((p, i) => `<button type="button" class="mute-preset${i === 0 ? ' active' : ''}" data-hours="${p.hours}">${p.label}</button>`).join('')}
                    </div>
                    <div class="mute-custom-row">
                        <input type="number" id="muteCustomValue" min="1" step="1" placeholder="自定义时长">
                        <select id="muteCustomUnit">
                            <option value="hour">小时</option>
                            <option value="day">天</option>
                        </select>
                    </div>
                    <div class="mute-dialog-label">原因</div>
                    <input type="text" id="muteReasonInput" maxlength="50" value="违规操作" placeholder="禁言原因">
                    <p class="mute-dialog-hint">禁言期间用户仍可在线查看消息，但不能发言，到期自动解除。</p>
                </div>
                <div class="mute-dialog-footer">
                    <button type="button" class="btn btn-secondary" data-mute-cancel>取消</button>
                    <button type="button" class="btn btn-primary" data-mute-confirm>确定禁言</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const close = () => overlay.remove();
        const customValue = overlay.querySelector('#muteCustomValue');
        const customUnit = overlay.querySelector('#muteCustomUnit');

        overlay.querySelectorAll('.mute-preset').forEach(btn => {
            btn.addEventListener('click', () => {
                overlay.querySelectorAll('.mute-preset').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                selectedHours = Number(btn.dataset.hours);
                customValue.value = '';
            });
        });

        customValue.addEventListener('input', () => {
            if (customValue.value) {
                overlay.querySelectorAll('.mute-preset').forEach(b => b.classList.remove('active'));
                selectedHours = null;
            }
        });

        overlay.querySelector('.mute-dialog-close').addEventListener('click', close);
        overlay.querySelector('[data-mute-cancel]').addEventListener('click', close);
        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) close();
        });

        overlay.querySelector('[data-mute-confirm]').addEventListener('click', () => {
            let hours = selectedHours;
            const v = Number(customValue.value);
            if (v > 0) {
                hours = customUnit.value === 'day' ? v * 24 : v;
            }
            if (!hours || hours < 5 / 60 || hours > 365 * 24) {
                this.showToast('禁言时长需在 5 分钟到 365 天之间');
                return;
            }
            const reason = (overlay.querySelector('#muteReasonInput').value || '').trim() || '违规操作';
            WebSocketManager.adminMuteUser(userId, hours, reason);
            close();
        });
    },

    // 被禁言用户：横幅 + 禁用输入
    applyMuteState(muteInfo) {
        const inputArea = document.querySelector('.chat-area .input-area') || document.querySelector('.input-area');
        if (!inputArea) return;

        const muted = !!(muteInfo && muteInfo.muted && muteInfo.until && muteInfo.until > Date.now());
        const controls = [
            document.getElementById('messageInput'),
            document.getElementById('sendBtn'),
            document.getElementById('imageBtn'),
            document.getElementById('videoBtn'),
            document.getElementById('fileBtn')
        ];

        let banner = document.getElementById('muteBanner');

        if (muted) {
            this.muteState = { until: muteInfo.until, reason: muteInfo.reason || '' };
            if (!banner) {
                banner = document.createElement('div');
                banner.id = 'muteBanner';
                banner.className = 'mute-banner';
                inputArea.insertBefore(banner, inputArea.firstChild);
            }
            banner.innerHTML = `<i class="fas fa-microphone-slash"></i><span>您已被禁言，剩余 <b data-mute-remain></b> · 解除时间 ${new Date(muteInfo.until).toLocaleString('zh-CN', { hour12: false })}</span>`;
            inputArea.classList.add('is-muted');
            controls.forEach(el => { if (el) el.disabled = true; });
            this.updateMuteCountdown();
            if (!this._muteTimer) {
                this._muteTimer = setInterval(() => this.updateMuteCountdown(), 30000);
            }
        } else {
            this.muteState = null;
            if (banner) banner.remove();
            inputArea.classList.remove('is-muted');
            controls.forEach(el => { if (el) el.disabled = false; });
            if (this._muteTimer) {
                clearInterval(this._muteTimer);
                this._muteTimer = null;
            }
        }
    },

    updateMuteCountdown() {
        if (!this.muteState) return;
        if (this.muteState.until <= Date.now()) {
            this.applyMuteState({ muted: false });
            WebSocketManager.getMuteStatus();
            return;
        }
        const el = document.querySelector('#muteBanner [data-mute-remain]');
        if (el) el.textContent = this.formatMuteRemaining(this.muteState.until);
    },

    bindMuteEvents() {
        WebSocketManager.on('muteStatus', (data) => {
            this.applyMuteState(data || { muted: false });
            if (data && data.muted) {
                this.showToast(`您已被禁言，${this.formatMuteRemaining(data.until)}后自动解除`);
            }
        });

        // 登录成功后主动同步一次禁言状态
        WebSocketManager.on('loginResult', (data) => {
            if (data && data.success) {
                setTimeout(() => WebSocketManager.getMuteStatus(), 300);
            }
        });

        // 发送被服务端拦截时，同步状态并提示
        WebSocketManager.on('serverError', (data) => {
            if (data && data.code === 'muted') {
                this.applyMuteState({ muted: true, until: data.muteUntil });
                this.showError(data.message);
            }
        });
    },

    adminAddUser() {
        const username = (document.getElementById('adminNewUsername')?.value || '').trim();
        const nickname = (document.getElementById('adminNewNickname')?.value || '').trim();
        const password = (document.getElementById('adminNewUserPassword')?.value || '');

        if (!username || username.length < 2) {
            this.showToast('用户名至少 2 个字符');
            return;
        }
        if (!/^[\u4e00-\u9fa5a-zA-Z0-9_]{2,20}$/.test(username)) {
            this.showToast('用户名只能包含中文、字母、数字或下划线（2-20位）');
            return;
        }
        if (!password || password.length < 6) {
            this.showToast('密码至少 6 位');
            return;
        }

        const btn = document.getElementById('adminConfirmAddUser');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '添加中...';
        }
        WebSocketManager.adminCreateUser({ username, nickname, password });
        // 结果回调里统一恢复按钮状态
        setTimeout(() => {
            if (btn) { btn.disabled = false; btn.textContent = '添加'; }
        }, 3000);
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
                    <img src="${avatarUrl}" alt="" class="admin-message-avatar" onerror="this.src='assets/images/avatar1.jpg'">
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

    // ===== 公告管理（聊天室后台内直接查看/删除，无需进论坛后台）=====
    loadAdminAnnouncements() {
        const user = UserManager.getCurrentUser();
        if (!user || !user.isAdmin) return;
        const box = document.getElementById('chatAdminAnnounceList');
        if (box && !box.querySelector('.forum-admin-announce-item')) {
            box.innerHTML = '<div class="forum-admin-announce-meta">加载中…</div>';
        }
        WebSocketManager.adminGetAnnouncements('general');
    },

    renderChatAdminAnnouncements(data) {
        const box = document.getElementById('chatAdminAnnounceList');
        if (!box) return;
        const list = (data && data.announcements) || [];
        if (!list.length) {
            box.innerHTML = '<div class="forum-admin-announce-meta">暂无公告</div>';
            return;
        }

        box.innerHTML = '';
        // 服务端已按「新的在前」返回，这里不再反转
        list.forEach(a => {
            const row = document.createElement('div');
            row.className = 'forum-admin-announce-item';
            row.dataset.announceId = a.id;

            const main = document.createElement('div');
            main.className = 'forum-admin-announce-main';

            const content = document.createElement('div');
            content.className = 'forum-admin-announce-content';
            content.textContent = a.content || '';
            content.title = a.content || '';

            const meta = document.createElement('div');
            meta.className = 'forum-admin-announce-meta';
            const scope = a.target === 'room' ? `指定房间：${a.roomId || '未知'}` : '全体用户';
            const time = a.timestamp ? new Date(a.timestamp).toLocaleString('zh-CN') : '';
            meta.textContent = `${scope}${time ? ' · ' + time : ''}${a.sender ? ' · ' + a.sender : ''}`;

            main.appendChild(content);
            main.appendChild(meta);

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'forum-btn forum-btn-danger forum-btn-sm forum-admin-announce-del';
            del.innerHTML = '<i class="fas fa-trash"></i> 删除';
            del.addEventListener('click', () => this.deleteAdminAnnouncement(a, del));

            row.appendChild(main);
            row.appendChild(del);
            box.appendChild(row);
        });
    },

    deleteAdminAnnouncement(announce, btn) {
        if (!announce || !announce.id) return;
        const raw = String(announce.content || '');
        const preview = raw.length > 30 ? raw.slice(0, 30) + '…' : raw;
        if (!confirm(`确定删除这条公告吗？\n\n${preview}`)) return;

        // 标记来源，避免论坛后台的监听器重复弹提示
        window.__announceDeletedFromChatAdmin = true;
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 删除中';
        }
        WebSocketManager.adminDeleteAnnouncement(announce.id);

        // 兜底：无结果反馈时恢复按钮，避免看起来“点了没反应”
        setTimeout(() => {
            if (btn && btn.isConnected) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-trash"></i> 删除';
            }
        }, 8000);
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

// 自写人机验证（服务端拼图滑块）全
window.__captchaStates = window.__captchaStates || {};

// 兼容存根：自动恢复登录不再需要外部人机验证，返回空 token
// （sessionRestore 登录已由服务端放宽校验，无需验证码）
window.__executeTurnstile = function () {
    return Promise.resolve('');
};

