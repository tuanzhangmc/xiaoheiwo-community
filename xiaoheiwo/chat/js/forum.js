const ForumManager = {
    
    active: false,
    
    FORUM_ROOM_ID: 'forum',
    
    currentView: 'home',
    
    currentBoardId: null,
    
    currentThreadId: null,
    
    currentKeyword: '',
    
    homePage: 1,
    boardPage: 1,
    threadPage: 1,
    searchPage: 1,
    adminThreadPage: 1,
    adminPostPage: 1,
    adminCurrentThreadId: null,
    pageSize: 20,
    
    boards: [],
    
    _replySubmitting: false,
    _threadSubmitting: false,

    // 路由标志：为 true 时 go* 方法只渲染视图，不再向 history 推入记录
    // 由 App.showForumView 在路由分发时置位，避免循环推入
    _skipHistory: false,

    _initialized: false,

    timelinePage: 1,
    currentTimeline: 'local',

    
    init() {
        if (this._initialized) return;
        this._initialized = true;

        this.bindWebSocketEvents();
        this.bindUIEvents();
        this.initTimeline();
        this.initProfileImageFeatures();
        this._installKeyboardGuard();

        
        if (window.ChatManager && typeof window.ChatManager.switchRoom === 'function') {
            const origSwitchRoom = window.ChatManager.switchRoom.bind(window.ChatManager);
            const self = this;
            window.ChatManager.switchRoom = function (room) {
                if (room === self.FORUM_ROOM_ID) {
                    
                    if (self.active) return;
                    self.enter();
                    
                    if (window.WebSocketManager) {
                        window.WebSocketManager.leaveRoom(window.ChatManager.currentRoom);
                        window.ChatManager.currentRoom = room;
                        window.WebSocketManager.joinRoom(room);
                        try { window.ChatManager.updateCurrentRoomName(); } catch (e) {}
                    }
                    return;
                }
                
                if (self.active) self.exit();
                origSwitchRoom(room);
            };
        }

        
        if (window.WebSocketManager) {
            window.WebSocketManager.on('roomList', (data) => {
                this.patchForumRoomItem(data);
            });
        }
    },

    // 移动端键盘收起防护：键盘收起后短暂拦截提交，防止收起瞬间误触
    _installKeyboardGuard() {
        if (this._kbGuardInstalled) return;
        this._kbGuardInstalled = true;
        this._kbGuardUntil = 0;

        const armGuard = () => {
            this._kbGuardUntil = Date.now() + 450;
            setTimeout(() => {
                if (this._kbGuardUntil && Date.now() >= this._kbGuardUntil) this._kbGuardUntil = 0;
            }, 600);
        };

        // 方式1：visualViewport 高度变大 = 键盘收起（现代移动端浏览器可靠）
        if (window.visualViewport) {
            let lastVh = window.visualViewport.height;
            window.visualViewport.addEventListener('resize', () => {
                const vh = window.visualViewport.height;
                if (vh > lastVh + 60) armGuard();
                lastVh = vh;
            });
        }

        // 方式2：输入框失焦时收起键盘
        document.addEventListener('focusout', (e) => {
            const t = e.target;
            if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) armGuard();
        });

        // 重新聚焦输入时解除拦截
        document.addEventListener('focusin', (e) => {
            const t = e.target;
            if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) this._kbGuardUntil = 0;
        });
    },

    // 是否处于键盘收起拦截期
    _isKbGuarded() {
        return !!(this._kbGuardUntil && Date.now() < this._kbGuardUntil);
    },

    
    patchForumRoomItem(data) {
        if (!data || !data.rooms) return;
        const forumRoom = data.rooms.find(r => r.id === this.FORUM_ROOM_ID || r.type === 'forum');
        if (!forumRoom) return;
        
        setTimeout(() => {
            const items = document.querySelectorAll('.room-item[data-room="forum"]');
            items.forEach(item => {
                const icon = item.querySelector('i');
                if (icon) {
                    icon.className = 'fas fa-comments';
                }
            });
        }, 50);
    },

    /* WebSocket 事件 */
    bindWebSocketEvents() {
        if (!window.WebSocketManager) return;
        const ws = window.WebSocketManager;
        
        // 连接建立后按当前视图刷新数据
        ws.on('open', () => {
            if (this.currentView === 'home' || this.currentView === 'board' || this.currentView === 'thread' || this.currentView === 'profile' || this.currentView === 'search') {
                this.loadHome();
            }
        });
        
        ws.on('forum_data', (data) => this.handleForumData(data));
        ws.on('forum_board_threads', (data) => this.handleBoardThreads(data));
        ws.on('forum_thread', (data) => this.handleThreadDetail(data));
        ws.on('forum_thread_created', (data) => this.handleThreadCreated(data));
        ws.on('forum_post_created', (data) => this.handlePostCreated(data));
        ws.on('forum_thread_liked', (data) => this.handleThreadLiked(data));
        ws.on('forum_post_liked', (data) => this.handlePostLiked(data));
        ws.on('forum_thread_deleted', (data) => this.handleThreadDeleted(data));
        ws.on('forum_post_deleted', (data) => this.handlePostDeleted(data));
        ws.on('forum_thread_pinned', (data) => this.handleThreadPinned(data));
        ws.on('forum_thread_essenced', (data) => this.handleThreadEssenced(data));
        ws.on('forum_thread_locked', (data) => this.handleThreadLocked(data));
        ws.on('forum_search_result', (data) => this.handleSearchResult(data));
        ws.on('forum_thread_views', (data) => this.handleThreadViews(data));
        ws.on('forum_error', (data) => this.handleError(data));
        // 个人主页：用户信息
        if (window.UserManager) {
            window.UserManager.on('userInfo', (data) => {
                if (this.currentView === 'profile') this.handleProfileUserInfo(data);
            });
        }
        ws.on('forum_user_threads', (data) => {
            if (this.currentView === 'profile') this.renderProfileThreads(data && data.threads || []);
        });
        // 关注相关事件
        ws.on('follow_result', (data) => this.handleFollowResult(data));
        ws.on('unfollow_result', (data) => this.handleFollowResult(data));
        ws.on('check_follow_result', (data) => {
            if (this.currentView === 'profile') this.updateFollowButtonState(!!data.isFollowing, !!data.isFollowingBack);
        });
        ws.on('follow_stats', (data) => this.handleFollowStats(data));
        ws.on('update_username_result', (data) => this.handleUpdateUsernameResult(data));
        // 用户活动
        ws.on('userActivity', (data) => this.handleUserActivity(data));
        // 关注 / 粉丝列表
        ws.on('following_list', (data) => this.handleFollowingList(data));
        ws.on('followers_list', (data) => this.handleFollowersList(data));
        // 新粉丝通知
        ws.on('new_follower', (data) => {
            if (data && data.user) {
                this.toast(`${data.user.nickname || '有人'} 关注了你`, 'success');
            }
        });
        // 动态时间相关
        ws.on('timeline', (data) => this.renderTimeline(data && data.notes, data && data.hasMore));
        ws.on('note_created', (data) => {
            if (data && data.note) {
                this.prependNote(data.note);
                this.toast(data.message || '发布成功', 'success');
            }
        });
        ws.on('new_note', (data) => {
            if (data && data.note) {
                this.prependNote(data.note);
            }
        });
        ws.on('note_reacted', (data) => this.updateNoteReactions(data && data.noteId, data && data.reactions));
        ws.on('note_reaction_update', (data) => this.updateNoteReactions(data && data.noteId, data && data.reactions));
        ws.on('note_error', (data) => this.toast((data && data.message) || '操作失败', 'error'));
        ws.on('note_detail', (data) => {
            if (data && data.note) {
                const note = data.note;
                let info = `作者：${note.author?.nickname || '未知'}\n内容：${note.content || '(无文字内容)'}`;
                if (data.renoteNote) {
                    info += `\n\n引用的原帖：\n${data.renoteNote.author?.nickname}：${data.renoteNote.content || '(无文字内容)'}`;
                }
                alert(info);
            }
        });
    },

    /* UI 事件绑定 */
    bindUIEvents() {
        const $ = (id) => document.getElementById(id);

        // 个人主页事件
        this.bindProfileEvents();

        // 论坛头像点击
        const forumAvatar = $('forumUserAvatar');
        if (forumAvatar) {
            forumAvatar.style.cursor = 'pointer';
            forumAvatar.addEventListener('click', () => this.goProfile());
        }
        const forumNickname = $('forumUserNickname');
        if (forumNickname) {
            forumNickname.style.cursor = 'pointer';
            forumNickname.addEventListener('click', () => this.goProfile());
        }


        // HTML中存在多个 forumBackToChatBtn（header 内 + 浮动按钮），需全部绑定
        document.querySelectorAll('#forumBackToChatBtn').forEach(backBtn => {
            backBtn.addEventListener('click', () => {
                // 回到用户当前所在聊天室
                const targetRoom = (window.ChatManager && window.ChatManager.currentRoom) || 'general';
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('chat', { room: targetRoom });
                } else if (window.ChatManager) {
                    window.ChatManager.switchRoom(targetRoom);
                }
            });
        });

        
        const homeBtn = $('forumHomeBtn');
        if (homeBtn) {
            homeBtn.addEventListener('click', () => this.goHome());
        }

        
        const menuBtn = $('forumMenuBtn');
        if (menuBtn) {
            menuBtn.addEventListener('click', () => {
                const mobileMenu = document.querySelector('.forum-mobile-menu');
                if (mobileMenu) {
                    mobileMenu.classList.toggle('open');
                    const overlay = document.getElementById('forumOverlay');
                    if (overlay) {
                        overlay.classList.toggle('active');
                    }
                }
            });
        }

        const closeMenuBtn = $('forumCloseMenuBtn');
        if (closeMenuBtn) {
            closeMenuBtn.addEventListener('click', () => {
                const mobileMenu = document.querySelector('.forum-mobile-menu');
                if (mobileMenu) {
                    mobileMenu.classList.remove('open');
                    const overlay = document.getElementById('forumOverlay');
                    if (overlay) {
                        overlay.classList.remove('active');
                    }
                }
            });
        }

        const forumOverlay = $('forumOverlay');
        if (forumOverlay) {
            forumOverlay.addEventListener('click', () => {
                const mobileMenu = document.querySelector('.forum-mobile-menu');
                if (mobileMenu) {
                    mobileMenu.classList.remove('open');
                    forumOverlay.classList.remove('active');
                }
            });
        }

        const mobileMenuItems = document.querySelectorAll('.forum-mobile-menu-item');
        mobileMenuItems.forEach(item => {
            item.addEventListener('click', () => {
                const action = item.dataset.action;
                const mobileMenu = document.querySelector('.forum-mobile-menu');
                const overlay = document.getElementById('forumOverlay');
                
                if (mobileMenu) mobileMenu.classList.remove('open');
                if (overlay) overlay.classList.remove('active');

                switch (action) {
                    case 'home':
                        this.goHome();
                        break;
                    case 'newThread':
                        this.openEditor(null);
                        break;
                    case 'profile':
                        this.goProfile();
                        break;
                    case 'admin':
                        this.goAdmin();
                        break;
                    case 'backToChat':
                        if (window.App && typeof window.App.navigateTo === 'function') {
                            const r = (window.ChatManager && window.ChatManager.currentRoom) || 'general';
                            window.App.navigateTo('chat', { room: r });
                        }
                        break;
                }
            });
        });

        
        const newThreadBtn = $('forumNewThreadBtn');
        if (newThreadBtn) {
            newThreadBtn.addEventListener('click', () => this.openEditor(null));
        }

        
        const boardNewBtn = $('forumBoardNewThreadBtn');
        if (boardNewBtn) {
            boardNewBtn.addEventListener('click', () => this.openEditor(this.currentBoardId));
        }

        
        const searchBtn = $('forumSearchBtn');
        const searchInput = $('forumSearchInput');
        if (searchBtn) {
            searchBtn.addEventListener('click', () => {
                const kw = (searchInput && searchInput.value || '').trim();
                if (kw) this.goSearch(kw, 1);
                else this.toast('请输入搜索关键词', 'info');
            });
        }
        if (searchInput) {
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    const kw = searchInput.value.trim();
                    if (kw) this.goSearch(kw, 1);
                    else this.toast('请输入搜索关键词', 'info');
                } else if (e.key === 'Escape') {
                    searchInput.value = '';
                    if (this.currentView === 'search') this.goHome();
                }
            });
        }

        
        const breadcrumb = $('forumBreadcrumb');
        if (breadcrumb) {
            breadcrumb.addEventListener('click', (e) => {
                const crumb = e.target.closest('.forum-crumb');
                if (!crumb) return;
                const nav = crumb.dataset.nav;
                if (nav === 'home') this.goHome();
                else if (nav === 'board' && crumb.dataset.boardId) this.goBoard(crumb.dataset.boardId, 1);
            });
        }

        
        const editorSubmit = $('forumEditorSubmitBtn');
        const editorCancel = $('forumEditorCancelBtn');
        const editorContent = $('forumEditorContent');
        const editorTitle = $('forumEditorTitle');
        const editorTags = $('forumEditorTags');
        const editorBoard = $('forumEditorBoard');
        const editorCount = $('forumEditorCount');
        const editorTitleCount = $('forumEditorTitleCount');
        const editorTagsCount = $('forumEditorTagsCount');

        if (editorSubmit) {
            editorSubmit.addEventListener('click', () => this.submitThread());
        }
        if (editorCancel) {
            editorCancel.addEventListener('click', () => {
                // 取消编辑：用替换模式导航，覆盖 #forum/editor 条目，避免返回时重进编辑器
                this._cancelEditor();
            });
        }
        if (editorContent) {
            if (editorCount) {
                editorContent.addEventListener('input', () => {
                    editorCount.textContent = editorContent.value.length;
                });
            }
            editorContent.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    this.submitThread();
                }
            });
        }
        if (editorTitle) {
            editorTitle.addEventListener('input', () => {
                if (editorTitleCount) {
                    editorTitleCount.textContent = editorTitle.value.length + ' / 100';
                }
            });
            editorTitle.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    this.submitThread();
                }
            });
        }
        if (editorTags) {
            editorTags.addEventListener('input', () => {
                const tags = editorTags.value.split(/[,，]/).map(s => s.trim()).filter(Boolean);
                if (editorTagsCount) {
                    editorTagsCount.textContent = tags.length + ' / 5';
                }
                if (tags.length > 5) {
                    editorTagsCount.style.color = '#e74c3c';
                } else {
                    editorTagsCount.style.color = '';
                }
            });
        }
        if (editorBoard) {
            editorBoard.addEventListener('change', () => {
                if (editorBoard.value) this.currentBoardId = editorBoard.value;
            });
        }

        
        const editorTools = document.querySelector('.forum-editor-tools');
        if (editorTools) {
            editorTools.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-insert]');
                if (!btn) return;
                this.insertEditorTag(btn.dataset.insert);
            });
        }

        this.initForumEmojiPanel();

        
        const replySubmit = $('forumReplySubmitBtn');
        const replyContent = $('forumReplyContent');
        const replyCount = $('forumReplyCount');
        if (replySubmit) {
            replySubmit.addEventListener('click', () => this.submitReply());
        }
        if (replyContent) {
            if (replyCount) {
                replyContent.addEventListener('input', () => {
                    replyCount.textContent = replyContent.value.length;
                });
            }
            replyContent.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    this.submitReply();
                }
            });
        }


        const categoryTabs = $('forumCategoryTabs');
        if (categoryTabs) {
            categoryTabs.addEventListener('click', (e) => {
                const tab = e.target.closest('.forum-category-tab');
                if (!tab) return;
                
                const boardId = tab.dataset.boardId;
                const timeline = tab.dataset.timeline;
                
                if (timeline) {
                    e.preventDefault();
                    this.switchToTimeline(timeline);
                    return;
                }
                
                if (!boardId) return;
                
                categoryTabs.querySelectorAll('.forum-category-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                if (boardId === 'all') {
                    this.currentBoardId = null;
                    this.goHome();
                } else {
                    this.goBoard(boardId, 1);
                }
            });
        }

        const adminBtn = $('forumAdminBtn');
        if (adminBtn) {
            adminBtn.addEventListener('click', () => this.goAdmin());
        }

        const adminTabs = document.querySelector('.forum-admin-tabs');
        if (adminTabs) {
            adminTabs.addEventListener('click', (e) => {
                const tab = e.target.closest('.forum-admin-tab');
                if (!tab) return;
                const tabName = tab.dataset.adminTab;
                adminTabs.querySelectorAll('.forum-admin-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                document.querySelectorAll('.forum-admin-panel').forEach(p => p.style.display = 'none');
                const panel = document.getElementById('forumAdmin' + tabName.charAt(0).toUpperCase() + tabName.slice(1));
                if (panel) panel.style.display = '';
                if (tabName === 'threads') this.loadAdminThreads();
                else if (tabName === 'boards') this.renderAdminBoards();
            });
        }

        const adminRefresh = $('forumAdminRefreshBtn');
        const adminBoardFilter = $('forumAdminBoardFilter');
        const adminThreadSearch = $('forumAdminThreadSearch');
        if (adminRefresh) {
            adminRefresh.addEventListener('click', () => this.loadAdminThreads());
        }
        if (adminBoardFilter) {
            adminBoardFilter.addEventListener('change', () => { this.adminThreadPage = 1; this.loadAdminThreads(); });
        }
        if (adminThreadSearch) {
            adminThreadSearch.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { this.adminThreadPage = 1; this.loadAdminThreads(); }
            });
        }

        const adminPostRefresh = $('forumAdminPostRefreshBtn');
        const adminPostSearch = $('forumAdminPostSearch');
        if (adminPostRefresh) {
            adminPostRefresh.addEventListener('click', () => this.loadAdminPosts());
        }
        if (adminPostSearch) {
            adminPostSearch.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { this.adminPostPage = 1; this.loadAdminPosts(); }
            });
        }

        const adminThreadList = $('forumAdminThreadList');
        if (adminThreadList) {
            adminThreadList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-admin-action]');
                if (!btn) return;
                e.stopPropagation();
                const action = btn.dataset.adminAction;
                const tid = parseInt(btn.dataset.threadId);
                if (!tid) return;
                if (action === 'view') this.goThread(tid, 1);
                else if (action === 'pin') this.pinThread(tid, btn.dataset.pinned !== 'true');
                else if (action === 'essence') this.essenceThread(tid, btn.dataset.essenced !== 'true');
                else if (action === 'lock') this.lockThread(tid, btn.dataset.locked !== 'true');
                else if (action === 'delete') this.deleteThread(tid);
            });
        }

        const adminPostList = $('forumAdminPostList');
        if (adminPostList) {
            adminPostList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-admin-action]');
                if (!btn) return;
                e.stopPropagation();
                const action = btn.dataset.adminAction;
                const tid = parseInt(btn.dataset.threadId);
                const pid = parseInt(btn.dataset.postId);
                if (!tid || !pid) return;
                if (action === 'view-post') this.goThread(tid, 1);
                else if (action === 'delete-post') this.deletePost(tid, pid);
            });
        }
    },

    /* 分类标签高亮 */
    syncCategoryTabs() {
        const tabs = document.querySelectorAll('.forum-category-tab');
        tabs.forEach(t => {
            const bid = t.dataset.boardId;
            if ((bid === 'all' && !this.currentBoardId) || bid === this.currentBoardId) {
                t.classList.add('active');
            } else {
                t.classList.remove('active');
            }
        });
    },

    /* 进入 / 退出论坛模式 */
    enter(skipInitialNav) {
        this.active = true;
        const app = document.getElementById('app');
        const forumApp = document.getElementById('forumApp');
        if (app) app.style.display = 'none';
        if (forumApp) forumApp.style.display = 'flex';


        this.updateUserInfo();


        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('roomChange', { room: this.FORUM_ROOM_ID, type: 'forum' });
            window.PluginManager.API.emit('forumPageChange', { view: 'home' });
        }

        // skipInitialNav=true 时由调用方（App.showForumView）负责后续视图切换
        if (!skipInitialNav) {
            this.goHome();
        }
    },

    exit() {
        this.active = false;
        const app = document.getElementById('app');
        const forumApp = document.getElementById('forumApp');
        if (forumApp) forumApp.style.display = 'none';
        if (app) app.style.display = '';

        
        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('roomChange', { room: 'general', type: 'chat' });
        }
    },

    
    updateUserInfo() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        const avatarEl = document.getElementById('forumUserAvatar');
        const nickEl = document.getElementById('forumUserNickname');
        const mobileAvatarEl = document.getElementById('forumMobileAvatar');
        const mobileNickEl = document.getElementById('forumMobileNickname');
        const adminBtn = document.getElementById('forumAdminBtn');
        const mobileAdminBtn = document.getElementById('forumMobileAdminBtn');
        const avatarUrl = window.UserManager.getAvatarUrl ? window.UserManager.getAvatarUrl(user?.avatar) : (user?.avatar || 'assets/images/lxh.png');
        const nickname = user ? (user.nickname || user.username || '访客') : '访客';
        if (user) {
            if (avatarEl) avatarEl.src = avatarUrl;
            if (nickEl) nickEl.textContent = nickname;
            if (mobileAvatarEl) mobileAvatarEl.src = avatarUrl;
            if (mobileNickEl) mobileNickEl.textContent = nickname;
            if (adminBtn) adminBtn.style.display = user.isAdmin ? '' : 'none';
            if (mobileAdminBtn) mobileAdminBtn.style.display = user.isAdmin ? '' : 'none';
        } else {
            if (avatarEl) avatarEl.src = 'assets/images/lxh.png';
            if (nickEl) nickEl.textContent = '访客';
            if (mobileAvatarEl) mobileAvatarEl.src = 'assets/images/lxh.png';
            if (mobileNickEl) mobileNickEl.textContent = '访客';
            if (adminBtn) adminBtn.style.display = 'none';
            if (mobileAdminBtn) mobileAdminBtn.style.display = 'none';
        }
    },

    /* 视图切换 */
    showView(viewName) {
        this.currentView = viewName;
        document.querySelectorAll('.forum-view').forEach(v => v.classList.remove('active'));
        const view = document.getElementById('forumView' + viewName.charAt(0).toUpperCase() + viewName.slice(1));
        if (view) view.classList.add('active');

        
        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('forumPageChange', { view: viewName, boardId: this.currentBoardId, threadId: this.currentThreadId });
        }

        
        const main = document.querySelector('.forum-main');
        if (main) main.scrollTop = 0;
    },

    goHome() {
        // 路由模式：推入历史记录后由 App.showForumView 回调本方法渲染
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'home' });
            return;
        }
        this.currentBoardId = null;
        this.currentThreadId = null;
        this.showView('home');
        this.updateBreadcrumb();
        this.syncCategoryTabs();
        this.loadHome();
    },

    goBoard(boardId, page = 1) {
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'board', id: boardId, page: page });
            return;
        }
        this.currentBoardId = boardId;
        this.currentThreadId = null;
        this.boardPage = page;
        this.showView('board');
        this.updateBreadcrumb();
        this.syncCategoryTabs();
        this.loadBoard(boardId, page);
    },

    goThread(threadId, page = 1) {
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'thread', id: threadId, page: page });
            return;
        }
        this.currentThreadId = threadId;
        this.threadPage = page;
        this.showView('thread');
        this.updateBreadcrumb();
        this.loadThread(threadId, page);

        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('forumThreadOpen', { threadId: threadId, page: page });
        }
    },

    goSearch(keyword, page = 1) {
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'search', id: keyword, page: page });
            return;
        }
        this.currentKeyword = keyword;
        this.searchPage = page;
        this.showView('search');
        this.updateBreadcrumb();
        this.loadSearch(keyword, page);
    },

    // 取消编辑：用 replace 模式覆盖 #forum/editor 历史条目，避免返回时重进编辑器
    _cancelEditor() {
        const target = this.currentThreadId
            ? { view: 'thread', id: this.currentThreadId, page: 1 }
            : (this.currentBoardId
                ? { view: 'board', id: this.currentBoardId, page: this.boardPage }
                : { view: 'home' });

        if (window.App && typeof window.App.navigateTo === 'function') {
            // replace=true：替换当前历史条目，不新增
            window.App.navigateTo('forum', target, true);
        } else {
            if (this.currentThreadId) this.goThread(this.currentThreadId, 1);
            else if (this.currentBoardId) this.goBoard(this.currentBoardId, this.boardPage);
            else this.goHome();
        }
    },

    // 切换个人主页标签
    switchProfileTab(tabName) {
        if (!tabName) return;
        this.profileTab = tabName;

        const view = document.getElementById('forumViewProfile');
        if (view) {
            view.querySelectorAll('.forum-profile-tab').forEach(t => t.classList.remove('active'));
            const activeTab = view.querySelector(`.forum-profile-tab[data-profile-tab="${tabName}"]`);
            if (activeTab) activeTab.classList.add('active');
        }

        const postsList = document.getElementById('profilePagePostsList');
        const settingsPanel = document.getElementById('profilePageSettings');
        if (tabName === 'settings') {
            if (postsList) postsList.classList.add('hidden');
            if (settingsPanel) settingsPanel.classList.remove('hidden');
            this.loadProfileSettings();
        } else {
            if (postsList) postsList.classList.remove('hidden');
            if (settingsPanel) settingsPanel.classList.add('hidden');
        }

        // 用 replace 模式更新 URL，不新增历史条目
        if (!this._skipHistory && window.App && this.profileUserId) {
            window.App.navigateTo('forum', {
                view: 'profile',
                id: this.profileUserId,
                tab: tabName
            }, true);
        }
    },

    /* ------------------------------------------------------------
     * 个人主页
     * ------------------------------------------------------------ */
    goProfile(identifier) {
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        if (!identifier) {
            if (!cur) {
                this.toast('请先登录', 'error');
                return;
            }
            identifier = cur.username || cur.id;
        }
        // 推入历史记录（用解析后的 identifier，确保 URL 可恢复）
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'profile', id: identifier });
            return;
        }
        this.profileUserId = identifier;
        this.profileTab = 'all';
        this.profileSort = 'new';
        this.showView('profile');
        this.updateBreadcrumb();
        
        this._lastProfileUser = null;
        this._lastActivityData = null;
        
        const sideCard = document.querySelector('.forum-profile-side-card:nth-child(2) .forum-profile-side-card-body');
        if (sideCard) {
            const summary = sideCard.querySelector('.forum-activity-summary');
            if (summary) summary.remove();
        }
        
        let userToRender = null;
        
        if (cur && (String(cur.id) === String(identifier) || String(cur.username) === String(identifier))) {
            userToRender = cur;
        } else {
            userToRender = this.lookupCachedUser(identifier);
        }
        
        if (userToRender) {
            this._lastProfileUser = userToRender;
            this.renderProfile(userToRender, cur && (String(cur.id) === String(identifier)));
            this.renderProfileInfoCard(userToRender, cur && (String(cur.id) === String(identifier)));
            this._lastActivityData = null;
        } else {
            const nameEl = document.getElementById('profilePageName');
            if (nameEl) nameEl.textContent = '加载中...';
            const infoCard = document.getElementById('profileFileInfoCard');
            if (infoCard) {
                const body = infoCard.querySelector('.forum-profile-side-card-body');
                if (body) body.innerHTML = '<div class="forum-empty-side">加载中...</div>';
            }
        }
        
        this.loadProfile(identifier);
        
        if (this._profileLoadTimer) clearTimeout(this._profileLoadTimer);
        this._profileLoadTimer = setTimeout(() => {
            if (!this._lastProfileUser) {
                const cur2 = window.UserManager && window.UserManager.getCurrentUser();
                if (cur2) {
                    this._lastProfileUser = cur2;
                    const isOwn = String(cur2.id) === String(identifier) || String(cur2.username) === String(identifier);
                    this.renderProfile(cur2, isOwn);
                    this.renderProfileInfoCard(cur2, isOwn);
                }
                const chart = document.querySelector('.forum-activity-chart');
                if (chart && !this._lastActivityData) {
                    chart.innerHTML = '<div class="forum-empty-side">暂无活动数据</div>';
                }
            }
        }, 1800);
        
        this.bindProfileEvents();
    },

    // 从 localStorage / 在线用户列表 / 好友列表中查找用户缓存
    lookupCachedUser(identifier) {
        if (!identifier) return null;
        const idStr = String(identifier);
        // 1. 当前用户
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        if (cur && (String(cur.id) === idStr || String(cur.username) === idStr)) {
            return cur;
        }
        // 2. 在线用户列表
        if (window.ChatManager && Array.isArray(window.ChatManager.onlineUsers)) {
            const u = window.ChatManager.onlineUsers.find(x =>
                String(x.id) === idStr || String(x.username) === idStr
            );
            if (u) return u;
        }
        // 3. 好友列表
        try {
            const friendsJson = window.localStorage.getItem('friendsList');
            if (friendsJson) {
                const friends = JSON.parse(friendsJson);
                if (Array.isArray(friends)) {
                    const u = friends.find(x =>
                        String(x.id) === idStr || String(x.username) === idStr
                    );
                    if (u) return u;
                }
            }
        } catch (e) {}
        return null;
    },

    loadProfile(identifier) {
        if (!window.UserManager) return;
        // WebSocket拉取用户
        if (window.WebSocketManager) {
            // 优先使用 ensureSend
            if (typeof window.WebSocketManager.ensureSend === 'function') {
                window.WebSocketManager.ensureSend({
                    type: 'get_user_info',
                    data: { identifier }
                });
            } else {
                window.WebSocketManager.sendGetUserInfo(identifier);
            }
            // 拉取关注统计
            if (typeof window.WebSocketManager.ensureSend === 'function') {
                window.WebSocketManager.ensureSend({
                    type: 'get_follow_stats',
                    data: { userId: identifier }
                });
            } else {
                window.WebSocketManager.send({ type: 'get_follow_stats', data: { userId: identifier } });
            }
            // 拉取用户活动
            if (typeof window.WebSocketManager.ensureSend === 'function') {
                window.WebSocketManager.ensureSend({
                    type: 'get_user_activity',
                    data: { userId: identifier }
                });
            } else {
                window.WebSocketManager.send({ type: 'get_user_activity', data: { userId: identifier } });
            }
        }
        // 拉取用户的帖子
        this.loadProfileThreads(identifier);
    },

    // 处理关注/粉丝统计
    handleFollowStats(data) {
        if (!data || !data.userId) return;
        // 服务器返回的是解析后的真实 userId，可能与 URL 标识符（用户名）不同，需兼容匹配
        const lastUser = this._lastProfileUser;
        const lastId = lastUser && lastUser.id;
        const lastUsername = lastUser && lastUser.username;
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        if (data.userId !== this.profileUserId &&
            data.userId !== lastId &&
            data.userId !== lastUsername &&
            data.userId !== (cur && cur.id)) return;
        const followingEl = document.getElementById('profilePageFollowing');
        const followersEl = document.getElementById('profilePageFollowers');
        if (followingEl && typeof data.followingCount === 'number') followingEl.textContent = data.followingCount;
        if (followersEl && typeof data.followerCount === 'number') followersEl.textContent = data.followerCount;
        // 关注按钮状态
        this.updateFollowButtonState(!!data.isFollowing, !!data.isFollowingBack);
    },

    // 处理用户活动数据
    handleUserActivity(data) {
        if (!data || this.currentView !== 'profile') return;
        // 缓存活动数据
        this._lastActivityData = data;
        // 近7天活动柱状图
        if (data.weekly && data.weekly.length) {
            const chart = document.querySelector('.forum-activity-chart');
            if (chart) {
                const max = Math.max(...data.weekly, 1);
                const dayLabels = ['日', '一', '二', '三', '四', '五', '六'];
                const now = new Date();
                chart.innerHTML = data.weekly.map((v, i) => {
                    const h = Math.max(6, Math.round((v / max) * 100));
                    const d = new Date(now.getTime() - (6 - i) * 86400000);
                    const label = '周' + dayLabels[d.getDay()];
                    return `<div class="forum-activity-bar" style="height:${h}%" title="${label}：${v} 次活动"></div>`;
                }).join('');
            }
        }
        // 活动总数与分类统计
        const total = typeof data.total === 'number' ? data.total : 0;
        const sideCard = document.querySelector('.forum-profile-side-card:nth-child(2) .forum-profile-side-card-body');
        if (sideCard) {
            const stats = data.stats || {};
            const postCount = stats.post || 0;
            const replyCount = stats.reply || 0;
            const followCount = stats.follow || 0;
            // 在柱状图下方
            let statsEl = sideCard.querySelector('.forum-activity-summary');
            if (!statsEl) {
                statsEl = document.createElement('div');
                statsEl.className = 'forum-activity-summary';
                sideCard.appendChild(statsEl);
            }
            statsEl.innerHTML = `
                <div class="forum-activity-summary-row">
                    <span class="forum-activity-summary-label">总活动</span>
                    <span class="forum-activity-summary-value">${total}</span>
                </div>
                <div class="forum-activity-summary-row">
                    <span class="forum-activity-summary-label">发帖</span>
                    <span class="forum-activity-summary-value">${postCount}</span>
                </div>
                <div class="forum-activity-summary-row">
                    <span class="forum-activity-summary-label">回复</span>
                    <span class="forum-activity-summary-value">${replyCount}</span>
                </div>
                <div class="forum-activity-summary-row">
                    <span class="forum-activity-summary-label">关注</span>
                    <span class="forum-activity-summary-value">${followCount}</span>
                </div>
            `;
        }
    },

    // 用户信息弹窗
    showProfileInfoModal() {
        const user = this._lastProfileUser;
        const activityData = this._lastActivityData;
        const displayName = (user && (user.nickname || user.username)) || '用户';
        const modal = this.showListModal({
            title: displayName + ' 的信息',
        });

        const username = user ? (user.username || user.id || '未知') : '加载中...';
        const userId = user ? (user.id || '未知') : '加载中...';
        const joined = user ? (this.formatTime(user.joinedAt) || '未知') : '未知';
        const status = user && user.status === 'online' ? '在线' : '离线';
        const statusClass = user && user.status === 'online' ? 'forum-info-card-status online' : 'forum-info-card-status offline';
        const signature = user ? (user.signature || '此用户尚无自我介绍') : '加载中...';

        const stats = activityData?.stats || {};
        const total = activityData?.total ?? 0;

        const html = `
            <div class="forum-profile-info-modal">
                <div class="forum-info-card">
                    <div class="forum-info-card-row">
                        <span class="forum-info-card-label">用户名</span>
                        <span class="forum-info-card-value">${this.esc(username)}</span>
                    </div>
                    <div class="forum-info-card-row">
                        <span class="forum-info-card-label">用户ID</span>
                        <span class="forum-info-card-value forum-info-card-id" title="点击复制" style="cursor:pointer;">${this.esc(userId)}</span>
                    </div>
                    <div class="forum-info-card-row">
                        <span class="forum-info-card-label">状态</span>
                        <span class="${statusClass}">${status}</span>
                    </div>
                    <div class="forum-info-card-row">
                        <span class="forum-info-card-label">注册于</span>
                        <span class="forum-info-card-value">${this.esc(joined)}</span>
                    </div>
                    <div class="forum-info-card-row forum-info-card-row-block">
                        <span class="forum-info-card-label">签名</span>
                        <span class="forum-info-card-value forum-info-card-signature">${this.esc(signature)}</span>
                    </div>
                </div>

                <div class="forum-profile-side-card-header" style="margin-top:16px;margin-bottom:8px;">
                    <i class="fas fa-chart-line"></i>
                    <span>近7天活动</span>
                    <button class="forum-profile-side-card-more" title="查看详情" style="margin-left:auto;">
                        <i class="fas fa-ellipsis-h"></i>
                    </button>
                </div>
                <div class="forum-activity-chart">
                    ${activityData && activityData.weekly && activityData.weekly.length > 0
                        ? activityData.weekly.map(d => `
                            <div class="forum-activity-bar" style="height:${Math.max(d.count, 0) * 3}px;" title="${d.date}: ${d.count}条">
                                <span class="forum-activity-bar-label">${d.date.slice(5)}</span>
                            </div>
                        `).join('')
                        : Array(7).fill(0).map(() => '<div class="forum-activity-bar"></div>').join('')
                    }
                </div>
                <div class="forum-activity-detail-stats" style="margin-top:12px;">
                    <div class="forum-activity-detail-stat">
                        <div class="forum-activity-detail-stat-num">${total}</div>
                        <div class="forum-activity-detail-stat-label">总活动</div>
                    </div>
                    <div class="forum-activity-detail-stat">
                        <div class="forum-activity-detail-stat-num">${stats.post || 0}</div>
                        <div class="forum-activity-detail-stat-label">发帖</div>
                    </div>
                    <div class="forum-activity-detail-stat">
                        <div class="forum-activity-detail-stat-num">${stats.reply || 0}</div>
                        <div class="forum-activity-detail-stat-label">回复</div>
                    </div>
                    <div class="forum-activity-detail-stat">
                        <div class="forum-activity-detail-stat-num">${stats.follow || 0}</div>
                        <div class="forum-activity-detail-stat-label">关注</div>
                    </div>
                </div>
            </div>
        `;
        modal.render(html);

        const idEl = modal.body.querySelector('.forum-info-card-id');
        if (idEl) {
            idEl.addEventListener('click', () => {
                this.copyToClipboard(String(userId));
                this.toast('用户ID已复制', 'success');
            });
        }

        const moreBtn = modal.body.querySelector('.forum-profile-side-card-more');
        if (moreBtn) {
            moreBtn.addEventListener('click', () => {
                modal.close();
                setTimeout(() => this.showActivityDetailModal(), 150);
            });
        }
    },

    // 活动详情弹窗
    showActivityDetailModal() {
        const data = this._lastActivityData;
        const displayName = (this._lastProfileUser && (this._lastProfileUser.nickname || this._lastProfileUser.username)) || '用户';
        const modal = this.showListModal({
            title: displayName + ' 的活动',
            subtitle: '最近 30 条活动记录'
        });
        if (!data || !data.activities || data.activities.length === 0) {
            modal.render('<div class="forum-empty">暂无活动记录</div>');
            return;
        }
        const stats = data.stats || {};
        const total = typeof data.total === 'number' ? data.total : data.activities.length;
        // 顶部统计卡片
        const statsHtml = `
            <div class="forum-activity-detail-stats">
                <div class="forum-activity-detail-stat">
                    <div class="forum-activity-detail-stat-num">${total}</div>
                    <div class="forum-activity-detail-stat-label">总活动</div>
                </div>
                <div class="forum-activity-detail-stat">
                    <div class="forum-activity-detail-stat-num">${stats.post || 0}</div>
                    <div class="forum-activity-detail-stat-label">发帖</div>
                </div>
                <div class="forum-activity-detail-stat">
                    <div class="forum-activity-detail-stat-num">${stats.reply || 0}</div>
                    <div class="forum-activity-detail-stat-label">回复</div>
                </div>
                <div class="forum-activity-detail-stat">
                    <div class="forum-activity-detail-stat-num">${stats.follow || 0}</div>
                    <div class="forum-activity-detail-stat-label">关注</div>
                </div>
            </div>
        `;
        // 活动列表
        const listHtml = data.activities.map(act => this.renderActivityItem(act)).join('');
        modal.render(statsHtml + '<div class="forum-activity-detail-list">' + listHtml + '</div>');
        // 绑定跳转事件
        const body = modal.body;
        body.querySelectorAll('[data-activity-action]').forEach(el => {
            el.addEventListener('click', () => {
                const action = el.dataset.activityAction;
                const targetId = el.dataset.activityTarget;
                modal.close();
                if (action === 'go-user' && targetId) {
                    this.goProfile(targetId);
                } else if (action === 'go-thread' && targetId) {
                    this.goThread(targetId, 1);
                }
            });
        });
    },

    renderActivityItem(act) {
        const time = this.formatTime(act.timestamp);
        let icon = 'fas fa-circle';
        let text = '未知活动';
        let actionHtml = '';
        if (act.type === 'post') {
            icon = 'fas fa-file-alt';
            const title = (act.thread && act.thread.title) ? this.esc(act.thread.title) : '一个帖子';
            const tid = act.thread && act.thread.id ? act.thread.id : '';
            actionHtml = tid ? ` <span class="forum-activity-action" data-activity-action="go-thread" data-activity-target="${this.escAttr(tid)}">查看帖子</span>` : '';
            text = '发表了 ' + title;
        } else if (act.type === 'reply') {
            icon = 'fas fa-comment';
            const title = (act.thread && act.thread.title) ? this.esc(act.thread.title) : '一个帖子';
            const tid = act.thread && act.thread.id ? act.thread.id : '';
            actionHtml = tid ? ` <span class="forum-activity-action" data-activity-action="go-thread" data-activity-target="${this.escAttr(tid)}">查看帖子</span>` : '';
            text = '回复了 ' + title;
        } else if (act.type === 'follow') {
            icon = 'fas fa-user-plus';
            if (act.targetUser) {
                const tid = act.targetUser.username || act.targetUser.id;
                text = '关注了 ' + this.esc(act.targetUser.nickname || act.targetUser.username || '用户');
                actionHtml = tid ? ` <span class="forum-activity-action" data-activity-action="go-user" data-activity-target="${this.escAttr(tid)}">查看主页</span>` : '';
            } else {
                text = '关注了一位用户';
            }
        }
        return `
            <div class="forum-activity-detail-item">
                <div class="forum-activity-detail-icon"><i class="${icon}"></i></div>
                <div class="forum-activity-detail-content">
                    <div class="forum-activity-detail-text">${text}${actionHtml}</div>
                    <div class="forum-activity-detail-time">${time}</div>
                </div>
            </div>
        `;
    },

    updateFollowButtonState(isFollowing, isFollowingBack) {
        const btn = document.querySelector('.forum-profile-follow-btn');
        if (!btn) return;
        if (btn.dataset.action === 'edit-profile') return; // 编辑资料按钮无需关注状态
        // 记录关注状态
        const lastUser = this._lastProfileUser;
        const key = (lastUser && (lastUser.id || lastUser.username)) || this.profileUserId;
        if (key) {
            if (!this._lastFollowStateByUser) this._lastFollowStateByUser = {};
            this._lastFollowStateByUser[key] = { isFollowing: !!isFollowing, isFollowingBack: !!isFollowingBack };
        }
        if (isFollowing && isFollowingBack) {
            btn.innerHTML = '<i class="fas fa-exchange-alt"></i> 互相关注';
            btn.dataset.action = 'unfollow';
            btn.classList.add('following');
        } else if (isFollowing) {
            btn.innerHTML = '<i class="fas fa-check"></i> 已关注';
            btn.dataset.action = 'unfollow';
            btn.classList.add('following');
        } else {
            btn.innerHTML = '<i class="fas fa-plus"></i> 关注';
            btn.dataset.action = 'follow';
            btn.classList.remove('following');
        }
    },

    // 关注/取消关注操作
    toggleFollow() {
        const btn = document.querySelector('.forum-profile-follow-btn');
        if (!btn) return;
        const action = btn.dataset.action;
        if (action === 'edit-profile') return;
        if (!this.profileUserId) return;
        if (!window.WebSocketManager) return;
        if (action === 'follow' || action === 'unfollow') {
            const type = action === 'follow' ? 'follow_user' : 'unfollow_user';
            window.WebSocketManager.send({
                type: type,
                data: { userId: this.profileUserId }
            });
        }
    },

    // 从个人主页发起私聊
    startProfilePrivateChat() {
        if (!this.profileUserId) {
            this.toast('用户不存在', 'error');
            return;
        }
        const user = this._lastProfileUser || {};
        const friend = {
            id: this.profileUserId,
            username: user.username || this.profileUserId,
            nickname: user.nickname || user.username || this.profileUserId,
            avatar: user.avatar,
            status: user.status || 'offline'
        };
        // 把对方加入在线用户列表，私信组件才能直接使用
        if (window.UserManager && window.UserManager.getOnlineUsers) {
            const online = window.UserManager.getOnlineUsers();
            if (!online.some(u => String(u.id) === String(friend.id))) {
                if (window.UserManager.addOnlineUser) window.UserManager.addOnlineUser(friend);
            }
            if (window.UserManager.setCurrentPrivateFriend) {
                window.UserManager.setCurrentPrivateFriend(friend.id);
            }
        }
        const privateChatPage = document.getElementById('privateChatPage');
        if (privateChatPage) privateChatPage.classList.remove('hidden');
        const privateChatNickname = document.getElementById('privateChatNickname');
        if (privateChatNickname) {
            privateChatNickname.textContent = friend.nickname;
            const oldP = document.getElementById('privateChatTitleBadge');
            if (oldP) oldP.remove();
            if (user.title) {
                const badge = document.createElement('span');
                badge.id = 'privateChatTitleBadge';
                badge.className = 'user-title-badge';
                badge.textContent = user.title;
                privateChatNickname.insertAdjacentElement('afterend', badge);
            }
        }
        const privateChatOnlineStatus = document.getElementById('privateChatOnlineStatus');
        if (privateChatOnlineStatus) {
            const isOnline = window.UserManager && window.UserManager.isUserOnline
                ? window.UserManager.isUserOnline(friend.id)
                : friend.status === 'online';
            privateChatOnlineStatus.textContent = isOnline ? '在线' : '离线';
        }
        if (window.ChatManager) {
            if (window.ChatManager.loadPrivateMessages) window.ChatManager.loadPrivateMessages(friend.id);
            if (window.ChatManager.renderPrivateMessagesToPage) window.ChatManager.renderPrivateMessagesToPage(friend.id);
        }
        if (window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('private', { userId: friend.id });
        }
        const input = document.getElementById('privateChatInput');
        if (input) input.focus();
    },

    handleFollowResult(data) {
        if (!data) return;
        if (data.success) {
            this.toast(data.message || '操作成功', 'success');
            this.updateFollowButtonState(!!data.isFollowing);
            if (typeof data.followerCount === 'number') {
                const el = document.getElementById('profilePageFollowers');
                if (el) el.textContent = data.followerCount;
            }
        } else {
            if (data.isFollowing) {
                this.updateFollowButtonState(true);
            }
            this.toast(data.message || '操作失败', 'error');
        }
    },

    // 关注列表弹窗
    showFollowingListModal() {
        const displayName = (this._lastProfileUser && (this._lastProfileUser.nickname || this._lastProfileUser.username)) || '用户';
        this._followingModal = this.showListModal({
            title: displayName + ' 关注的人',
            subtitle: '共 0 人',
            onClose: () => { this._followingModal = null; }
        });
        this._followingModalUserId = this.profileUserId;
        if (window.WebSocketManager && this.profileUserId) {
            window.WebSocketManager.ensureSend({
                type: 'get_following_list',
                data: { userId: this.profileUserId }
            });
        }
    },

    showFollowersListModal() {
        const displayName = (this._lastProfileUser && (this._lastProfileUser.nickname || this._lastProfileUser.username)) || '用户';
        this._followersModal = this.showListModal({
            title: '关注 ' + displayName + ' 的人',
            subtitle: '共 0 人',
            onClose: () => { this._followersModal = null; }
        });
        this._followersModalUserId = this.profileUserId;
        if (window.WebSocketManager && this.profileUserId) {
            window.WebSocketManager.ensureSend({
                type: 'get_followers_list',
                data: { userId: this.profileUserId }
            });
        }
    },

    handleFollowingList(data) {
        if (!this._followingModal || this._followingModal.closed()) return;
        const list = (data && data.list) || [];
        this._followingModal.setSubtitle('共 ' + list.length + ' 人');
        if (list.length === 0) {
            this._followingModal.render('<div class="forum-empty">暂未关注任何人</div>');
            return;
        }
        this._followingModal.render(this.renderUserListHtml(list));
        this.bindUserListClick(this._followingModal);
    },

    handleFollowersList(data) {
        if (!this._followersModal || this._followersModal.closed()) return;
        const list = (data && data.list) || [];
        this._followersModal.setSubtitle('共 ' + list.length + ' 人');
        if (list.length === 0) {
            this._followersModal.render('<div class="forum-empty">暂无关注者</div>');
            return;
        }
        this._followersModal.render(this.renderUserListHtml(list));
        this.bindUserListClick(this._followersModal);
    },

    renderUserListHtml(list) {
        if (!list || list.length === 0) return '<div class="forum-empty">暂无数据</div>';
        return '<div class="forum-user-list">' + list.map(u => {
            const avatarUrl = this.getAvatarUrl(u.avatar);
            const isOnline = u.status === 'online';
            return `
                <div class="forum-user-list-item" data-user-id="${this.escAttr(u.id)}" data-username="${this.escAttr(u.username)}">
                    <img src="${this.escAttr(avatarUrl)}" alt="头像" class="forum-user-list-avatar" onerror="this.src='assets/images/lxh.png'">
                    <div class="forum-user-list-info">
                        <div class="forum-user-list-name">
                            ${this.esc(u.nickname || u.username || '匿名')}${u.title ? Utils.renderTitleBadge(u.title) : ''}
                            ${isOnline ? '<span class="forum-user-list-status online" title="在线"></span>' : ''}
                        </div>
                        <div class="forum-user-list-bio">${this.esc(u.signature || '此用户尚无自我介绍')}</div>
                    </div>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm forum-user-list-action" data-user-id="${this.escAttr(u.id)}">查看</button>
                </div>
            `;
        }).join('') + '</div>';
    },

    bindUserListClick(modal) {
        if (!modal || !modal.body) return;
        modal.body.querySelectorAll('.forum-user-list-item').forEach(el => {
            el.addEventListener('click', () => {
                const uid = el.dataset.username || el.dataset.userId;
                if (uid) {
                    modal.close();
                    this.goProfile(uid);
                }
            });
        });
    },

    loadProfileThreads(identifier) {
        if (!window.WebSocketManager) return;
        // 退回 get_forum_user_threads 接口拉取
        window.WebSocketManager.send({
            type: 'get_forum_user_threads',
            data: { identifier: identifier, timestamp: Date.now() }
        });
    },

    // 处理用户信息响应
    handleProfileUserInfo(data) {
        // 有数据后取消备用定时器
        if (this._profileLoadTimer) { clearTimeout(this._profileLoadTimer); this._profileLoadTimer = null; }
        if (!data || !data.success || !data.user) {
            // 服务器失败
            if (!this._lastProfileUser) {
                const nameEl = document.getElementById('profilePageName');
                if (nameEl) nameEl.textContent = '用户不存在';
                const bioEl = document.getElementById('profilePageBio');
                if (bioEl) bioEl.textContent = data && data.message ? data.message : '无法加载此用户的信息';
                this.toast((data && data.message) || '用户信息获取失败', 'error');
            }
            return;
        }
        // 判断浏览的是否为本人
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        const isSelf = cur && (
            String(cur.id) === String(data.user.id) ||
            String(cur.username) === String(data.user.username) ||
            String(cur.id) === String(this.profileUserId) ||
            String(cur.username) === String(this.profileUserId)
        );
        this.renderProfile(data.user, !!isSelf);
        // 更新帖子数
        if (typeof data.user.threadCount === 'number') {
            const postsEl = document.getElementById('profilePagePosts');
            if (postsEl) postsEl.textContent = data.user.threadCount;
        }
    },

    renderProfile(user, isSelf) {
        if (!user) return;
        const $ = (id) => document.getElementById(id);
        const nameEl = $('profilePageName');
        const unameEl = $('profilePageUsername');
        const bioEl = $('profilePageBio');
        const joinedEl = $('profilePageJoined');
        const avatarEl = $('profilePageAvatar');

        // 缓存个人主页
        this._lastProfileUser = user;

        if (nameEl) nameEl.textContent = user.nickname || user.username || '匿名用户';
        // 昵称旁显示专属头衔徽章（不污染可编辑昵称的 textContent）
        const oldBadge = document.getElementById('profileTitleBadge');
        if (oldBadge) oldBadge.remove();
        if (nameEl && user.title) {
            const badge = document.createElement('span');
            badge.id = 'profileTitleBadge';
            badge.className = 'user-title-badge';
            badge.textContent = user.title;
            nameEl.insertAdjacentElement('afterend', badge);
        }
        if (unameEl) unameEl.textContent = '@' + (user.username || user.id || 'user');
        if (bioEl) bioEl.textContent = user.signature || (isSelf ? '你还没有填写自我介绍' : '此用户尚无自我介绍');
        if (joinedEl) joinedEl.textContent = this.formatTime(user.joinedAt) || '未知';
        if (avatarEl) avatarEl.src = this.getAvatarUrl(user.avatar);

        // 加载横幅
        const bannerOverlay = document.querySelector('.forum-profile-banner-overlay');
        if (bannerOverlay) {
            const savedBanner = localStorage.getItem('profileBanner_' + (user.id || 'default'));
            if (savedBanner) {
                bannerOverlay.style.backgroundImage = `url(${savedBanner})`;
                bannerOverlay.style.backgroundSize = 'cover';
                bannerOverlay.style.backgroundPosition = 'center';
            } else {
                bannerOverlay.style.backgroundImage = '';
            }
        }

        // 在线状态
        const statusEl = document.querySelector('.forum-profile-avatar-status');
        if (statusEl) {
            statusEl.classList.toggle('online', user.status === 'online');
            statusEl.title = user.status === 'online' ? '在线' : '离线';
        }

        // 关注/私信/备注按钮显隐：自己不显示关注、私信和备注
        const followBtn = document.querySelector('.forum-profile-follow-btn');
        const remarkBtn = document.querySelector('.forum-profile-remark-btn');
        const msgBtn = document.querySelector('.forum-profile-msg-btn');
        if (isSelf) {
            if (followBtn) followBtn.style.display = 'none';
            if (remarkBtn) remarkBtn.style.display = 'none';
            if (msgBtn) msgBtn.style.display = 'none';
            this.setupInlineEdit();
        } else {
            if (followBtn) {
                followBtn.style.display = '';
                // 若已有该用户的关注状态缓存则恢复，否则默认"关注"
                const stKey = user.id || user.username;
                const st = this._lastFollowStateByUser && this._lastFollowStateByUser[stKey];
                if (st && st.isFollowing) {
                    followBtn.innerHTML = st.isFollowingBack
                        ? '<i class="fas fa-exchange-alt"></i> 互相关注'
                        : '<i class="fas fa-check"></i> 已关注';
                    followBtn.dataset.action = 'unfollow';
                    followBtn.classList.add('following');
                } else {
                    followBtn.innerHTML = '<i class="fas fa-plus"></i> 关注';
                    followBtn.dataset.action = 'follow';
                    followBtn.classList.remove('following');
                }
            }
            if (remarkBtn) remarkBtn.style.display = '';
            if (msgBtn) msgBtn.style.display = '';
        }

        // 显示/隐藏头像与横幅的更换按钮
        this.updateProfileChangeButtons(isSelf);

        // 底部用户信息
        this.renderProfileInfoCard(user, isSelf);
    },

    setupInlineEdit() {
        const editableEls = document.querySelectorAll('[data-editable]');
        editableEls.forEach(el => {
            el.addEventListener('click', () => this.startInlineEdit(el));
        });
    },
    
    startInlineEdit(el) {
        if (el.classList.contains('editing')) return;
        
        const field = el.dataset.editable;
        let originalText = el.textContent.trim();
        const placeholder = field === 'username' ? '请输入新用户名(3-20位字母数字下划线)' : (field === 'nickname' ? '请输入昵称' : '请输入个性签名');
        if (field === 'username') {
            originalText = originalText.replace(/^@/, '');
        }
        
        el.classList.add('editing');
        
        const editContainer = document.createElement('div');
        editContainer.className = 'forum-profile-edit-container';
        
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'forum-profile-edit-input';
        input.value = originalText;
        input.placeholder = placeholder;
        input.maxLength = field === 'nickname' ? 20 : 100;
        
        const btnGroup = document.createElement('div');
        btnGroup.className = 'forum-profile-edit-btns';
        
        const confirmBtn = document.createElement('button');
        confirmBtn.className = 'forum-profile-edit-btn forum-profile-edit-confirm';
        confirmBtn.innerHTML = '<i class="fas fa-check"></i>';
        confirmBtn.title = '确认';
        
        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'forum-profile-edit-btn forum-profile-edit-cancel';
        cancelBtn.innerHTML = '<i class="fas fa-times"></i>';
        cancelBtn.title = '取消';
        
        btnGroup.appendChild(confirmBtn);
        btnGroup.appendChild(cancelBtn);
        editContainer.appendChild(input);
        editContainer.appendChild(btnGroup);
        
        el.innerHTML = '';
        el.appendChild(editContainer);
        
        input.focus();
        
        const handleConfirm = () => {
            const newText = input.value.trim();
            if (newText && newText !== originalText) {
                this.updateProfileField(field, newText).then(() => {
                    if (field === 'username') {
                        el.textContent = '@' + newText;
                    } else {
                        el.textContent = newText;
                    }
                    el.classList.remove('editing');
                    this.refreshProfile();
                    this.toast('修改成功', 'success');
                }).catch((err) => {
                    el.textContent = originalText;
                    el.classList.remove('editing');
                    this.toast((err && err.message) || '修改失败', 'error');
                });
            } else {
                el.textContent = originalText;
                el.classList.remove('editing');
            }
        };
        
        const handleCancel = () => {
            el.textContent = originalText;
            el.classList.remove('editing');
        };
        
        confirmBtn.addEventListener('click', handleConfirm);
        cancelBtn.addEventListener('click', handleCancel);
        
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleConfirm();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                handleCancel();
            }
        });
    },
    
    async updateProfileField(field, value) {
        if (field === 'username') {
            return new Promise((resolve, reject) => {
                if (!window.WebSocketManager || !window.WebSocketManager.isConnected()) {
                    reject(new Error('连接不可用，请稍后重试'));
                    return;
                }
                const handler = (data) => {
                    if (window.WebSocketManager.off) window.WebSocketManager.off('update_username_result', handler);
                    if (data && data.success) {
                        // 同步本地缓存的用户名
                        const cur = window.UserManager && window.UserManager.getCurrentUser();
                        if (cur && cur.username !== data.username) {
                            if (window.UserManager.updateCurrentUser) {
                                window.UserManager.updateCurrentUser({ username: data.username });
                            } else {
                                cur.username = data.username;
                            }
                        }
                        resolve(data);
                    } else {
                        reject(new Error((data && data.message) || '修改失败'));
                    }
                };
                window.WebSocketManager.on('update_username_result', handler);
                window.WebSocketManager.send({ type: 'update_username', data: { username: value } });
                setTimeout(() => {
                    if (window.WebSocketManager.off) window.WebSocketManager.off('update_username_result', handler);
                    reject(new Error('请求超时，请重试'));
                }, 10000);
            });
        }
        const updateData = {};
        if (field === 'nickname') {
            updateData.nickname = value;
        } else if (field === 'signature') {
            updateData.signature = value;
        }
        await UserManager.updateProfile(updateData);
    },

    // 用户名修改结果
    handleUpdateUsernameResult(data) {
        if (!data) return;
        if (!data.success) {
            this.toast(data.message || '用户名修改失败', 'error');
            return;
        }
        if (this.currentView === 'profile') {
            this.refreshProfile();
        }
    },
    
    refreshProfile() {
        const currentUser = UserManager.getCurrentUser();
        const currentUserIdentifier = currentUser?.username || currentUser?.id;
        if (currentUserIdentifier) {
            this.goProfile(currentUserIdentifier);
        }
    },
    
    // 个人主页右下角信息卡
    renderProfileInfoCard(user, isSelf) {
        const card = document.getElementById('profileFileInfoCard');
        if (!card) return;
        const body = card.querySelector('.forum-profile-side-card-body');
        if (!body) return;
        const username = user.username || user.id || '未知';
        const userId = user.id || '未知';
        const joined = this.formatTime(user.joinedAt) || '未知';
        const status = user.status === 'online' ? '在线' : '离线';
        const statusClass = user.status === 'online' ? 'forum-info-card-status online' : 'forum-info-card-status offline';
        const signature = user.signature || (isSelf ? '你还没有填写自我介绍' : '此用户尚无自我介绍');
        body.innerHTML = `
            <div class="forum-info-card">
                <div class="forum-info-card-row">
                    <span class="forum-info-card-label">用户名</span>
                    <span class="forum-info-card-value">${this.esc(username)}</span>
                </div>
                <div class="forum-info-card-row">
                    <span class="forum-info-card-label">头衔</span>
                    <span class="forum-info-card-value">${user.title ? '<span class="user-title-badge" style="margin-left:0">' + this.esc(user.title) + '</span>' : '无'}</span>
                </div>
                <div class="forum-info-card-row">
                    <span class="forum-info-card-label">用户ID</span>
                    <span class="forum-info-card-value forum-info-card-id" title="点击复制">${this.esc(userId)}</span>
                </div>
                <div class="forum-info-card-row">
                    <span class="forum-info-card-label">状态</span>
                    <span class="${statusClass}">${status}</span>
                </div>
                <div class="forum-info-card-row">
                    <span class="forum-info-card-label">注册于</span>
                    <span class="forum-info-card-value">${this.esc(joined)}</span>
                </div>
                <div class="forum-info-card-row forum-info-card-row-block">
                    <span class="forum-info-card-label">签名</span>
                    <span class="forum-info-card-value forum-info-card-signature">${this.esc(signature)}</span>
                </div>
            </div>
        `;
        // 点击 ID 复制
        const idEl = body.querySelector('.forum-info-card-id');
        if (idEl) {
            idEl.style.cursor = 'pointer';
            idEl.addEventListener('click', () => {
                this.copyToClipboard(String(userId));
                this.toast('用户ID已复制', 'success');
            });
        }
    },

    bindProfileEvents() {
        const $ = (id) => document.getElementById(id);
        const view = $('forumViewProfile');
        if (!view) return;
        
        view.removeEventListener('click', this._profileClickHandler);
        this._profileClickHandler = (e) => {
            // 私信按钮
            const msgBtn = e.target.closest('.forum-profile-msg-btn');
            if (msgBtn) {
                this.startProfilePrivateChat();
                return;
            }
            // 关注 / 编辑资料
            const followBtn = e.target.closest('.forum-profile-follow-btn');
            if (followBtn) {
                const action = followBtn.dataset.action;
                if (action === 'edit-profile') {
                    const settingsTab = view.querySelector('.forum-profile-tab[data-profile-tab="settings"]');
                    if (settingsTab) {
                        settingsTab.click();
                    } else {
                        this.toast('设置功能开发中', 'info');
                    }
                } else {
                    this.toggleFollow();
                }
                this.closeProfileMoreMenu();
                return;
            }

            // 备注按钮
            const remarkBtn = e.target.closest('.forum-profile-remark-btn');
            if (remarkBtn) {
                this.showInputDialog({
                    title: '设置备注名',
                    message: '为该用户设置一个好记的备注名',
                    placeholder: '请输入备注名',
                    confirmText: '保存'
                }).then((name) => {
                    if (name && name.trim()) {
                        remarkBtn.innerHTML = '<i class="fas fa-check"></i> ' + this.esc(name.trim());
                        this.toast('备注已保存', 'success');
                    }
                });
                return;
            }

            // 横幅右上角更多按钮
            const menuBtn = e.target.closest('.forum-profile-menu-btn');
            if (menuBtn) {
                this.toggleProfileMoreMenu();
                return;
            }

            // 更多菜单项
            const menuItem = e.target.closest('.forum-profile-menu-item');
            if (menuItem) {
                const action = menuItem.dataset.menuAction;
                this.handleProfileMenuAction(action);
                this.closeProfileMoreMenu();
                return;
            }

            // 活动卡片更多按钮
            const sideMore = e.target.closest('.forum-profile-side-card-more');
            if (sideMore) {
                this.showActivityDetailModal();
                return;
            }

            // 标签页切换
            const tab = e.target.closest('.forum-profile-tab');
            if (tab) {
                this.switchProfileTab(tab.dataset.profileTab);
                this.closeProfileMoreMenu();
                return;
            }

            // 工具按钮
            const toolBtn = e.target.closest('.forum-profile-tool-btn');
            if (toolBtn) {
                const title = toolBtn.getAttribute('title') || '';
                if (title === '用户信息') {
                    this.showProfileInfoModal();
                } else if (title === '刷新') {
                    if (this.profileUserId) this.loadProfile(this.profileUserId);
                    this.toast('已刷新', 'success');
                } else if (title === '设置') {
                    const settingsTab = view.querySelector('.forum-profile-tab[data-profile-tab="settings"]');
                    if (settingsTab) {
                        settingsTab.click();
                    } else {
                        this.toast('设置功能开发中', 'info');
                    }
                } else {
                    this.toast(title + ' 功能开发中', 'info');
                }
                return;
            }

            // 统计项点击
            const stat = e.target.closest('.forum-profile-stat');
            if (stat) {
                const label = stat.querySelector('.forum-profile-stat-label')?.textContent || '';
                if (label === '帖子') {
                    // 切到帖子标签并滚动到列表
                    const postsTab = view.querySelector('.forum-profile-tab[data-profile-tab="posts"]');
                    if (postsTab) postsTab.click();
                    const listEl = document.getElementById('profilePagePostsList');
                    if (listEl) listEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                } else if (label === '关注中') {
                    this.showFollowingListModal();
                } else if (label === '关注者') {
                    this.showFollowersListModal();
                }
                return;
            }

            // 点击空白关闭
            this.closeProfileMoreMenu();
        };
        
        view.addEventListener('click', this._profileClickHandler);

        // 排序下拉：先移除旧监听，防止重复打开用户主页时累积 change 监听器
        const sortSelect = view.querySelector('.forum-profile-sort-select');
        if (sortSelect) {
            sortSelect.removeEventListener('change', this._profileSortHandler);
            this._profileSortHandler = (e) => {
                this.profileSort = e.target.value;
                this.toast('排序：' + e.target.options[e.target.selectedIndex].text, 'info');
            };
            sortSelect.addEventListener('change', this._profileSortHandler);
        }

        // ESC 关闭菜单：先移除旧监听，防止每次打开用户主页累积匿名 keydown 监听器
        if (this._profileKeydownHandler) {
            document.removeEventListener('keydown', this._profileKeydownHandler);
        }
        this._profileKeydownHandler = (e) => {
            if (e.key === 'Escape') this.closeProfileMoreMenu();
        };
        document.addEventListener('keydown', this._profileKeydownHandler);
    },

    toggleProfileMoreMenu() {
        const menu = document.getElementById('profileMoreMenu');
        if (!menu) return;
        menu.classList.toggle('show');
    },

    closeProfileMoreMenu() {
        const menu = document.getElementById('profileMoreMenu');
        if (menu) menu.classList.remove('show');
    },

    loadProfileSettings() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) return;
        
        const avatarEl = document.getElementById('forumProfileAvatar');
        const userIdEl = document.getElementById('forumProfileUserId');
        const nicknameEl = document.getElementById('forumProfileNickname');
        const signatureEl = document.getElementById('forumProfileSignature');
        const emailEl = document.getElementById('forumCurrentEmail');
        
        if (avatarEl) avatarEl.src = this.getAvatarUrl(user.avatar);
        if (userIdEl) userIdEl.textContent = user.id || '-';
        if (nicknameEl) nicknameEl.value = user.nickname || '';
        if (signatureEl) signatureEl.value = user.signature || '';
        if (emailEl) emailEl.textContent = user.email || '未绑定邮箱';
        
        this.bindProfileSettingsEvents();
    },

    bindProfileSettingsEvents() {
        const saveBtn = document.getElementById('forumSaveProfileBtn');
        if (saveBtn) {
            saveBtn.removeEventListener('click', this._saveProfileSettingsHandler);
            this._saveProfileSettingsHandler = () => this.saveProfileSettings();
            saveBtn.addEventListener('click', this._saveProfileSettingsHandler);
        }
        
        const copyIdBtn = document.getElementById('forumCopyIdBtn');
        if (copyIdBtn) {
            copyIdBtn.removeEventListener('click', this._copyProfileIdHandler);
            this._copyProfileIdHandler = () => {
                const userIdEl = document.getElementById('forumProfileUserId');
                if (userIdEl) {
                    this.copyToClipboard(userIdEl.textContent);
                    this.toast('用户ID已复制', 'success');
                }
            };
            copyIdBtn.addEventListener('click', this._copyProfileIdHandler);
        }
        
        const changeAvatarBtn = document.getElementById('forumChangeAvatarBtn');
        if (changeAvatarBtn) {
            changeAvatarBtn.removeEventListener('click', this._changeAvatarHandler);
            this._changeAvatarHandler = () => {
                const modal = document.getElementById('forumAvatarSelectorModal');
                if (modal) modal.classList.remove('hidden');
            };
            changeAvatarBtn.addEventListener('click', this._changeAvatarHandler);
        }
        
        const closeAvatarBtn = document.getElementById('forumCloseAvatarSelector');
        if (closeAvatarBtn) {
            closeAvatarBtn.removeEventListener('click', this._closeAvatarHandler);
            this._closeAvatarHandler = () => {
                const modal = document.getElementById('forumAvatarSelectorModal');
                if (modal) modal.classList.add('hidden');
            };
            closeAvatarBtn.addEventListener('click', this._closeAvatarHandler);
        }
        
        const avatarOptions = document.getElementById('forumProfileAvatarOptions');
        if (avatarOptions) {
            avatarOptions.removeEventListener('click', this._selectAvatarHandler);
            this._selectAvatarHandler = (e) => {
                const option = e.target.closest('.avatar-option');
                if (!option) return;
                const avatar = option.dataset.avatar;
                if (avatar) {
                    this.updateAvatar(avatar);
                    const modal = document.getElementById('forumAvatarSelectorModal');
                    if (modal) modal.classList.add('hidden');
                }
            };
            avatarOptions.addEventListener('click', this._selectAvatarHandler);
        }
        
        const customUpload = document.getElementById('forumCustomAvatarUpload');
        const fileInput = document.getElementById('forumAvatarFileInput');
        if (customUpload && fileInput) {
            customUpload.removeEventListener('click', this._uploadAvatarHandler);
            this._uploadAvatarHandler = () => fileInput.click();
            customUpload.addEventListener('click', this._uploadAvatarHandler);
            
            fileInput.removeEventListener('change', this._fileChangeHandler);
            this._fileChangeHandler = (e) => {
                const file = e.target.files?.[0];
                if (file) this.handleAvatarUpload(file);
            };
            fileInput.addEventListener('change', this._fileChangeHandler);
        }
        
        const changeEmailBtn = document.getElementById('forumChangeEmailBtn');
        if (changeEmailBtn) {
            changeEmailBtn.removeEventListener('click', this._changeEmailHandler);
            this._changeEmailHandler = () => {
                document.getElementById('forumEmailContent').style.display = 'none';
                document.getElementById('forumEmailChangeForm').style.display = 'block';
            };
            changeEmailBtn.addEventListener('click', this._changeEmailHandler);
        }
        
        const sendCodeBtn = document.getElementById('forumSendProfileEmailCodeBtn');
        if (sendCodeBtn) {
            sendCodeBtn.removeEventListener('click', this._sendEmailCodeHandler);
            this._sendEmailCodeHandler = () => {
                const email = document.getElementById('forumProfileEmail')?.value;
                if (email && email.trim()) {
                    if (window.WebSocketManager) {
                        window.WebSocketManager.send({
                            type: 'send_email_code',
                            data: { email: email.trim() }
                        });
                    }
                    document.getElementById('forumEmailChangeForm').style.display = 'none';
                    document.getElementById('forumEmailCodeForm').style.display = 'block';
                    this.toast('验证码已发送', 'success');
                } else {
                    this.toast('请输入邮箱地址', 'error');
                }
            };
            sendCodeBtn.addEventListener('click', this._sendEmailCodeHandler);
        }
        
        const confirmEmailBtn = document.getElementById('forumConfirmEmailBtn');
        if (confirmEmailBtn) {
            confirmEmailBtn.removeEventListener('click', this._confirmEmailHandler);
            this._confirmEmailHandler = () => {
                const email = document.getElementById('forumProfileEmail')?.value;
                const code = document.getElementById('forumProfileEmailCode')?.value;
                if (email && code && code.length === 6) {
                    if (window.WebSocketManager) {
                        window.WebSocketManager.send({
                            type: 'bind_email',
                            data: { email: email.trim(), code: code.trim() }
                        });
                    }
                    document.getElementById('forumEmailCodeForm').style.display = 'none';
                    document.getElementById('forumEmailContent').style.display = 'block';
                    document.getElementById('forumCurrentEmail').textContent = email.trim();
                    this.toast('邮箱绑定成功', 'success');
                } else {
                    this.toast('请输入完整的邮箱和验证码', 'error');
                }
            };
            confirmEmailBtn.addEventListener('click', this._confirmEmailHandler);
        }
    },

    saveProfileSettings() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) return;
        
        const nickname = document.getElementById('forumProfileNickname')?.value?.trim();
        const signature = document.getElementById('forumProfileSignature')?.value?.trim();
        
        if (window.WebSocketManager) {
            window.WebSocketManager.send({
                type: 'update_profile',
                data: {
                    nickname: nickname || undefined,
                    signature: signature || undefined
                }
            });
        }
        
        this.toast('设置已保存', 'success');
        
        if (this._lastProfileUser) {
            if (nickname) this._lastProfileUser.nickname = nickname;
            if (signature) this._lastProfileUser.signature = signature;
            this.renderProfile(this._lastProfileUser, true);
        }
    },

    updateAvatar(avatar) {
        const avatarEl = document.getElementById('forumProfileAvatar');
        let avatarUrl;
        if (window.UserManager && window.UserManager.getAvatarUrl) {
            avatarUrl = window.UserManager.getAvatarUrl(avatar);
        } else if (avatar.startsWith('/uploads/')) {
            avatarUrl = '/xiaoheiwo/chat' + avatar;
        } else {
            avatarUrl = 'assets/images/' + avatar + '.png';
        }
        if (avatarEl) avatarEl.src = avatarUrl;
        
        if (window.WebSocketManager) {
            window.WebSocketManager.send({
                type: 'update_profile',
                data: { avatar: avatar }
            });
        }
        
        if (window.UserManager) {
            window.UserManager.updateAvatar(avatar);
        }
        
        this.toast('头像已更新', 'success');
        
        if (this._lastProfileUser) {
            this._lastProfileUser.avatar = avatar;
            this.renderProfile(this._lastProfileUser, true);
        }
        this.updateUserInfo();
    },

    async handleAvatarUpload(file) {
        if (!file) return;
        this.showUploadProgress('上传头像中...');
        const reader = new FileReader();
        reader.onprogress = (e) => {
            if (e.lengthComputable) {
                this.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };
        reader.onload = async (e) => {
            this.updateUploadProgress(100);
            try {
                const avatarUrl = await window.WebSocketManager.uploadAvatar(file.name, e.target?.result);
                if (avatarUrl) {
                    const avatarEl = document.getElementById('profilePageAvatar');
                    if (avatarEl) avatarEl.src = this.getAvatarUrl(avatarUrl);
                    if (window.UserManager) {
                        window.UserManager.updateAvatar(avatarUrl);
                    }
                    if (this._lastProfileUser) {
                        this._lastProfileUser.avatar = avatarUrl;
                    }
                    if (window.WebSocketManager) {
                        window.WebSocketManager.send({
                            type: 'update_profile',
                            data: { avatar: avatarUrl }
                        });
                    }
                    this.toast('头像上传成功', 'success');
                    this.updateUserInfo();
                } else {
                    this.toast('头像上传失败', 'error');
                }
            } catch (error) {
                console.error('头像上传失败:', error);
                this.toast('头像上传失败', 'error');
            }
            setTimeout(() => this.hideUploadProgress(), 300);
        };
        reader.onerror = () => {
            this.hideUploadProgress();
            this.toast('头像上传失败', 'error');
        };
        reader.readAsDataURL(file);
    },

    async handleProfileMenuAction(action) {
        if (!action) return;
        const user = window.UserManager && window.UserManager.getCurrentUser();
        const targetId = this.profileUserId;
        const profileUser = this._lastProfileUser || {};
        const displayName = profileUser.nickname || profileUser.username || targetId;
        switch (action) {
            case 'share':
                this.shareUser(displayName, targetId);
                break;
            case 'copy-link':
                const url = location.origin + location.pathname + '#user/' + targetId;
                this.copyToClipboard(url);
                this.toast('链接已复制', 'success');
                break;
            case 'copy-id':
                this.copyToClipboard(String(targetId));
                this.toast('用户ID已复制', 'success');
                break;
            case 'add-friend':
                if (window.WebSocketManager && window.WebSocketManager.send) {
                    window.WebSocketManager.send({ type: 'add_friend', data: { userId: targetId } });
                    this.toast('好友请求已发送', 'success');
                } else {
                    this.toast('添加好友失败', 'error');
                }
                break;
            case 'block':
                const ok = await this.showConfirmDialog({
                    title: '屏蔽用户',
                    message: '确定要屏蔽 ' + displayName + ' 吗？屏蔽后将看不到对方的消息。',
                    confirmText: '屏蔽',
                    danger: true
                });
                if (ok) {
                    this._blocked = this._blocked || new Set();
                    this._blocked.add(String(targetId));
                    this.toast('已屏蔽 ' + displayName, 'success');
                }
                break;
            case 'report':
                const reason = await this.showInputDialog({
                    title: '举报用户',
                    message: '请输入举报 ' + displayName + ' 的原因',
                    placeholder: '例如：发布违规内容、恶意刷屏、骚扰他人等',
                    multiline: true,
                    confirmText: '提交举报'
                });
                if (reason && reason.trim()) {
                    this.toast('举报已提交，我们会尽快处理', 'success');
                }
                break;
        }
    },

    shareUser(displayName, targetId) {
        const url = location.origin + location.pathname + '#user/' + targetId;
        const shareData = {
            title: '小黑窝聊天室 - 用户主页',
            text: '来看看 ' + displayName + ' 的个人主页',
            url: url
        };
        if (navigator.share) {
            navigator.share(shareData).then(() => {
                this.toast('已分享', 'success');
            }).catch(() => {});
        } else {
            this.copyToClipboard(url);
            this.toast('链接已复制，可粘贴到其他应用分享', 'success');
        }
    },

    copyToClipboard(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
        } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) {}
            document.body.removeChild(ta);
        }
    },

    renderProfileThreads(threads) {
        const listEl = document.getElementById('profilePagePostsList');
        if (!listEl) return;
        if (!threads || threads.length === 0) {
            listEl.innerHTML = '<div class="forum-empty">暂无帖子</div>';
            return;
        }
        listEl.innerHTML = threads.map(t => this.renderThreadCard(t)).join('');
        this.bindThreadCardClick(listEl);
    },

    goAdmin() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user || !user.isAdmin) {
            this.toast('无权限：仅管理员可访问', 'error');
            return;
        }
        // 权限校验通过后推入历史记录
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'admin' });
            return;
        }
        this.showView('admin');
        this.updateBreadcrumb();
        this.initAdminBoardFilter();
        this.loadAdminThreads();
    },

    initAdminBoardFilter() {
        const select = document.getElementById('forumAdminBoardFilter');
        if (!select) return;
        if (select.options.length > 1) return;
        this.boards.forEach(b => {
            const opt = document.createElement('option');
            opt.value = b.id;
            opt.textContent = b.name;
            select.appendChild(opt);
        });
    },

    openEditor(defaultBoardId) {

        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录后再发帖', 'error');
            return;
        }
        const targetBoardId = defaultBoardId || this.currentBoardId;
        if (targetBoardId === 'announce' && !user.isAdmin) {
            this.toast('无权限：仅管理员可在公告板块发帖', 'error');
            return;
        }
        // 权限校验通过后推入历史记录
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'editor' });
            return;
        }
        this.showView('editor');
        this.updateBreadcrumb();
        
        const select = document.getElementById('forumEditorBoard');
        if (select) {
            select.innerHTML = this.boards.map(b => `<option value="${this.escAttr(b.id)}">${this.esc(b.name)}</option>`).join('');
            if (defaultBoardId) select.value = defaultBoardId;
            else if (this.currentBoardId) select.value = this.currentBoardId;
        }
        
        const title = document.getElementById('forumEditorTitle');
        const content = document.getElementById('forumEditorContent');
        const tags = document.getElementById('forumEditorTags');
        const count = document.getElementById('forumEditorCount');
        const titleCount = document.getElementById('forumEditorTitleCount');
        const tagsCount = document.getElementById('forumEditorTagsCount');
        if (title) title.value = '';
        if (content) content.value = '';
        if (tags) tags.value = '';
        if (count) count.textContent = '0';
        if (titleCount) titleCount.textContent = '0 / 100';
        if (tagsCount) { tagsCount.textContent = '0 / 5'; tagsCount.style.color = ''; }
        setTimeout(() => { if (title) title.focus(); }, 50);
    },

    updateBreadcrumb() {
        const bc = document.getElementById('forumBreadcrumb');
        if (!bc) return;
        let html = `<span class="forum-crumb" data-nav="home">论坛首页</span>`;
        if (this.currentView === 'board' || this.currentView === 'thread' || this.currentView === 'editor') {
            if (this.currentBoardId) {
                const board = this.boards.find(b => b.id === this.currentBoardId);
                const name = board ? board.name : this.currentBoardId;
                html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb" data-nav="board" data-board-id="${this.escAttr(this.currentBoardId)}">${this.esc(name)}</span>`;
            }
        }
        if (this.currentView === 'thread' && this.currentThreadId) {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">帖子 #${this.escAttr(this.currentThreadId)}</span>`;
        } else if (this.currentView === 'editor') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">发新帖</span>`;
        } else if (this.currentView === 'search') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">搜索</span>`;
        } else if (this.currentView === 'admin') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">管理面板</span>`;
        } else if (this.currentView === 'board') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">${this.esc(this.boards.find(b => b.id === this.currentBoardId)?.name || '')}</span>`;
        }
        bc.innerHTML = html;
    },

    /* 数据加载（发送请求） */
    loadHome() {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({ type: 'get_forum_data', data: { timestamp: Date.now() } });
    },

    loadBoard(boardId, page) {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'get_forum_board_threads',
            data: { boardId: boardId, page: page, pageSize: this.pageSize, timestamp: Date.now() }
        });
    },

    loadThread(threadId, page) {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'get_forum_thread',
            data: { threadId: threadId, page: page, pageSize: 30, timestamp: Date.now() }
        });
        
        if (page === 1) {
            window.WebSocketManager.send({
                type: 'update_forum_thread_views',
                data: { threadId: threadId, timestamp: Date.now() }
            });
        }
    },

    loadSearch(keyword, page) {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'search_forum',
            data: { keyword: keyword, page: page, pageSize: this.pageSize, timestamp: Date.now() }
        });
    },

    /* WebSocket 响应处理 */
    handleForumData(data) {
        if (!data) return;
        this.boards = data.boards || [];
        this.threads = data.recentThreads || data.hotThreads || data.threads || [];
        
        const homeList = document.getElementById('forumHomeThreads');
        if (homeList) {
            const threads = data.recentThreads || data.hotThreads || data.threads || [];
            if (threads.length === 0) {
                homeList.innerHTML = '<div class="forum-empty">暂无帖子</div>';
            } else {
                homeList.innerHTML = threads.map(t => this.renderThreadCard(t)).join('');
                this.bindThreadCardClick(homeList);
            }
        }
        
        const statTotal = document.getElementById('forumStatTotal');
        if (statTotal) statTotal.textContent = data.totalThreads || 0;
    },

    handleBoardThreads(data) {
        if (!data) return;
        const board = data.board || {};
        const titleEl = document.getElementById('forumBoardTitle');
        const descEl = document.getElementById('forumBoardDesc');
        const newBtn = document.getElementById('forumBoardNewThreadBtn');
        if (titleEl) titleEl.textContent = board.name || '板块';
        if (descEl) descEl.textContent = board.description || '';

        const user = window.UserManager && window.UserManager.getCurrentUser();
        const isAdmin = user && user.isAdmin;
        if (newBtn) {
            if (board.id === 'announce' && !isAdmin) {
                newBtn.style.display = 'none';
            } else {
                newBtn.style.display = '';
            }
        }

        const list = document.getElementById('forumBoardThreads');
        if (list) {
            const threads = data.threads || [];
            if (threads.length === 0) {
                list.innerHTML = '<div class="forum-empty">该板块暂无帖子，快来抢沙发</div>';
            } else {
                list.innerHTML = threads.map(t => this.renderThreadItem(t)).join('');
                this.bindThreadItemClick(list);
            }
        }
        this.renderPager('forumBoardPager', data.page, data.pageSize, data.total, (p) => this.goBoard(data.boardId, p));
    },

    handleThreadDetail(data) {
        if (!data || !data.thread) {
            const article = document.getElementById('forumThreadArticle');
            if (article) article.innerHTML = '<div class="forum-empty">帖子不存在或已被删除</div>';
            return;
        }
        const thread = data.thread;
        const article = document.getElementById('forumThreadArticle');
        if (article) {
            const user = window.UserManager && window.UserManager.getCurrentUser();
            const isOwner = user && thread.author && thread.author.id === user.id;
            const isAdmin = user && user.isAdmin;
            const avatarUrl = this.getAvatarUrl(thread.author && thread.author.avatar);

            let badges = '';
            if (thread.pinned) badges += '<span class="forum-badge forum-badge-pin">置顶</span>';
            if (thread.essence) badges += '<span class="forum-badge forum-badge-essence">精华</span>';
            if (thread.locked) badges += '<span class="forum-badge forum-badge-lock">锁定</span>';

            let actions = '';
            if (isAdmin) {
                actions += `<button class="forum-btn forum-btn-ghost forum-btn-sm" data-action="pin" data-thread-id="${thread.id}"><i class="fas fa-thumbtack"></i>${thread.pinned ? '取消置顶' : '置顶'}</button>`;
                actions += `<button class="forum-btn forum-btn-ghost forum-btn-sm" data-action="essence" data-thread-id="${thread.id}"><i class="fas fa-star"></i>${thread.essence ? '取消精华' : '加精'}</button>`;
                actions += `<button class="forum-btn forum-btn-ghost forum-btn-sm" data-action="lock" data-thread-id="${thread.id}"><i class="fas fa-lock"></i>${thread.locked ? '解锁' : '锁定'}</button>`;
            }
            if (isOwner || isAdmin) {
                actions += `<button class="forum-btn forum-btn-danger forum-btn-sm" data-action="delete-thread" data-thread-id="${thread.id}"><i class="fas fa-trash"></i>删除</button>`;
            }

            article.innerHTML = `
                <h2 class="forum-thread-article-title">${this.sanitize(thread.title)}${badges}</h2>
                <div class="forum-thread-article-meta">
                    <img src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(thread.author && (thread.author.username || thread.author.id) || '')}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/lxh.png'">
                    <strong data-author-id="${this.escAttr(thread.author && (thread.author.username || thread.author.id) || '')}" style="cursor:pointer" title="查看作者主页">${this.esc(thread.author && thread.author.nickname || '匿名')}</strong>${thread.author && thread.author.title ? Utils.renderTitleBadge(thread.author.title) : ''}
                    <span><i class="far fa-clock"></i>${this.formatTime(thread.createdAt)}</span>
                    <span><i class="far fa-eye"></i>${thread.views || 0} 浏览</span>
                    <span><i class="far fa-comment"></i>${thread.postCount || 0} 回复</span>
                    <div class="forum-thread-article-actions">${actions}</div>
                </div>
                <div class="forum-thread-content">${this.sanitizeWithEmoji(thread.content)}</div>
                <div class="forum-thread-footer">
                    <button class="forum-like-btn ${thread.likedByMe ? 'liked' : ''}" data-action="like-thread" data-thread-id="${thread.id}">
                        <i class="far fa-heart"></i>
                        <span>${thread.likedByMe ? '已赞' : '点赞'}</span>
                        <strong>${thread.likeCount || 0}</strong>
                    </button>
                    ${thread.board ? `<span class="forum-reply-hint">板块：<span class="forum-crumb" data-nav="board" data-board-id="${this.escAttr(thread.board.id)}">${this.esc(thread.board.name)}</span></span>` : ''}
                </div>
            `;

            // 点击作者昵称/头像进入其主页
            article.querySelectorAll('[data-author-id]').forEach(el => {
                el.addEventListener('click', (e) => {
                    if (e.target.closest('[data-action]')) return;
                    e.stopPropagation();
                    const aid = el.dataset.authorId;
                    if (aid) this.goProfile(aid);
                });
            });

            article.querySelectorAll('[data-action]').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const action = btn.dataset.action;
                    const tid = parseInt(btn.dataset.threadId);
                    if (action === 'like-thread') this.toggleThreadLike(tid);
                    else if (action === 'pin') this.pinThread(tid, !thread.pinned);
                    else if (action === 'essence') this.essenceThread(tid, !thread.essence);
                    else if (action === 'lock') this.lockThread(tid, !thread.locked);
                    else if (action === 'delete-thread') this.deleteThread(tid);
                });
            });
            
            const boardCrumb = article.querySelector('[data-nav="board"]');
            if (boardCrumb) {
                boardCrumb.addEventListener('click', () => this.goBoard(boardCrumb.dataset.boardId, 1));
            }
        }

        
        const postsList = document.getElementById('forumPostsList');
        if (postsList) {
            const posts = data.posts || [];
            if (posts.length === 0) {
                postsList.innerHTML = '<div class="forum-empty">暂无回复，快来抢沙发</div>';
            } else {
                postsList.innerHTML = posts.map(p => this.renderPostItem(p, thread)).join('');
                this.bindPostActions(postsList, thread);
            }
        }
        this.renderPager('forumPostsPager', data.page, data.pageSize, data.totalPosts, (p) => this.goThread(thread.id, p));

        
        const replyBox = document.querySelector('.forum-reply-box');
        if (replyBox) {
            if (thread.locked) {
                replyBox.style.opacity = '.5';
                replyBox.style.pointerEvents = 'none';
                const h4 = replyBox.querySelector('h4');
                if (h4) h4.textContent = '该帖子已被锁定，无法回复';
            } else {
                replyBox.style.opacity = '';
                replyBox.style.pointerEvents = '';
            }
        }
    },

    handleThreadCreated(data) {
        if (!data || !data.success || !data.thread) return;
        const thread = data.thread;
        
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (user && thread.author && thread.author.id === user.id) {
            this.toast('发帖成功', 'success');
            this.goThread(thread.id, 1);
        } else if (this.active && this.currentView === 'home') {
            
            this.toast('有新帖子发布', 'info');
            this.loadHome();
        } else if (this.active && this.currentView === 'board' && this.currentBoardId === thread.boardId) {
            this.toast('有新帖子发布', 'info');
            this.loadBoard(this.currentBoardId, this.boardPage);
        }
    },

    handlePostCreated(data) {
        if (!data || !data.success || !data.post) return;
        const post = data.post;
        const user = window.UserManager && window.UserManager.getCurrentUser();
        
        if (user && post.author && post.author.id === user.id) {
            this.toast('回复成功', 'success');
            const replyContent = document.getElementById('forumReplyContent');
            const replyCount = document.getElementById('forumReplyCount');
            if (replyContent) replyContent.value = '';
            if (replyCount) replyCount.textContent = '0';
            
            if (this.currentThreadId === data.threadId) {
                this.loadThread(this.currentThreadId, this.threadPage);
            }
        } else if (this.active && this.currentThreadId === data.threadId) {
            
            const postsList = document.getElementById('forumPostsList');
            if (postsList) {
                const empty = postsList.querySelector('.forum-empty');
                if (empty) empty.remove();
                const thread = { locked: false };
                const tmp = document.createElement('div');
                tmp.innerHTML = this.renderPostItem(post, thread);
                if (tmp.firstChild) {
                    postsList.appendChild(tmp.firstChild);
                    this.bindPostActions(postsList, thread);
                }
            }
            this.toast('有新回复', 'info');
        }
    },

    handleThreadLiked(data) {
        if (!data || data.threadId === undefined) return;
        if (this.currentThreadId !== data.threadId) return;
        const btn = document.querySelector('[data-action="like-thread"][data-thread-id="' + data.threadId + '"]');
        if (btn) {
            btn.classList.toggle('liked', data.liked);
            const strong = btn.querySelector('strong');
            if (strong) strong.textContent = data.likeCount || 0;
            const span = btn.querySelector('span');
            if (span) span.textContent = data.liked ? '已赞' : '点赞';
            const icon = btn.querySelector('i');
            if (icon) icon.className = data.liked ? 'fas fa-heart' : 'far fa-heart';
        }
    },

    handlePostLiked(data) {
        if (!data) return;
        const btn = document.querySelector(`[data-action="like-post"][data-thread-id="${data.threadId}"][data-post-id="${data.postId}"]`);
        if (btn) {
            btn.classList.toggle('liked', data.liked);
            const strong = btn.querySelector('strong');
            if (strong) strong.textContent = data.likeCount || 0;
        }
    },

    handleThreadDeleted(data) {
        if (!data || !data.success) return;
        this.toast('帖子已删除', 'info');
        if (this.currentThreadId === data.threadId) {
            
            if (this.currentBoardId) this.goBoard(this.currentBoardId, 1);
            else this.goHome();
        } else {
            
            if (this.currentView === 'home') this.loadHome();
            else if (this.currentView === 'board') this.loadBoard(this.currentBoardId, this.boardPage);
            else if (this.currentView === 'search') this.loadSearch(this.currentKeyword, this.searchPage);
            else if (this.currentView === 'admin') this.loadAdminThreads();
        }
    },

    handlePostDeleted(data) {
        if (!data || !data.success) return;
        if (this.currentThreadId === data.threadId) {
            this.loadThread(this.currentThreadId, this.threadPage);
        }
        if (this.currentView === 'admin') this.loadAdminPosts();
        this.toast('回复已删除', 'info');
    },

    handleThreadPinned(data) {
        if (!data || !data.success) return;
        this.toast(data.pinned ? '已置顶' : '已取消置顶', 'success');
        if (this.currentThreadId === data.threadId) this.loadThread(this.currentThreadId, this.threadPage);
        if (this.currentView === 'admin') this.loadAdminThreads();
    },

    handleThreadEssenced(data) {
        if (!data || !data.success) return;
        this.toast(data.essence ? '已加精' : '已取消加精', 'success');
        if (this.currentThreadId === data.threadId) this.loadThread(this.currentThreadId, this.threadPage);
        if (this.currentView === 'admin') this.loadAdminThreads();
    },

    handleThreadLocked(data) {
        if (!data || !data.success) return;
        this.toast(data.locked ? '已锁定' : '已解锁', 'success');
        if (this.currentThreadId === data.threadId) this.loadThread(this.currentThreadId, this.threadPage);
        if (this.currentView === 'admin') this.loadAdminThreads();
    },

    handleSearchResult(data) {
        if (!data) return;
        const kwEl = document.getElementById('forumSearchKeyword');
        if (kwEl) kwEl.textContent = '"' + (data.keyword || '') + '"';
        const list = document.getElementById('forumSearchResults');
        if (list) {
            const results = data.results || [];
            if (results.length === 0) {
                list.innerHTML = '<div class="forum-empty">未找到相关帖子</div>';
            } else {
                list.innerHTML = results.map(t => {
                    const item = this.renderThreadItem(t);
                    
                    return item.replace('</div></div><div class="forum-thread-stats"',
                        (t.excerpt ? `<div class="forum-thread-excerpt">${this.esc(t.excerpt)}</div>` : '') + '</div></div><div class="forum-thread-stats"');
                }).join('');
                this.bindThreadItemClick(list);
            }
        }
        this.renderPager('forumSearchPager', data.page, data.pageSize, data.total, (p) => this.goSearch(data.keyword, p));
    },

    handleThreadViews(data) {
        
        if (!data || this.currentThreadId !== data.threadId) return;
        const meta = document.querySelector('.forum-thread-article-meta');
        if (!meta) return;
        const eyeSpan = meta.querySelector('span i.fa-eye');
        if (eyeSpan) {
            eyeSpan.parentElement.innerHTML = `<i class="far fa-eye"></i>${data.views || 0} 浏览`;
        }
    },

    handleError(data) {
        if (!data) return;
        this.toast(data.message || '操作失败', 'error');
    },

    /* 操作：发帖 / 回复 / 点赞 / 删除 / 置顶 / 加精 */
    submitThread() {
        if (this._threadSubmitting) return;
        if (this._isKbGuarded()) { return; }
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        const boardSelect = document.getElementById('forumEditorBoard');
        const titleInput = document.getElementById('forumEditorTitle');
        const contentInput = document.getElementById('forumEditorContent');
        const tagsInput = document.getElementById('forumEditorTags');
        if (!boardSelect || !titleInput || !contentInput) return;

        const boardId = boardSelect.value;
        const title = titleInput.value.trim();
        const content = contentInput.value;
        const tagsRaw = (tagsInput && tagsInput.value || '').trim();

        if (!boardId) { this.toast('请选择板块', 'error'); return; }
        if (!title) { this.toast('请输入标题', 'error'); return; }
        if (!content.trim()) { this.toast('请输入内容', 'error'); return; }
        if (title.length > 100) { this.toast('标题过长（最多100字符）', 'error'); return; }

        const tags = tagsRaw ? tagsRaw.split(/[,，]/).map(s => s.trim()).filter(Boolean).slice(0, 5) : [];

        this._threadSubmitting = true;
        const btn = document.getElementById('forumEditorSubmitBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发布中...'; }

        window.WebSocketManager.send({
            type: 'create_forum_thread',
            data: {
                boardId: boardId,
                title: title,
                content: content,
                contentType: 'html',
                tags: tags,
                timestamp: Date.now()
            }
        });

        setTimeout(() => {
            this._threadSubmitting = false;
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发布帖子'; }
        }, 1500);
    },

    submitReply() {
        if (this._replySubmitting) return;
        if (this._isKbGuarded()) { return; }
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        if (!this.currentThreadId) return;
        const contentInput = document.getElementById('forumReplyContent');
        if (!contentInput) return;
        const content = contentInput.value;
        if (!content.trim()) { this.toast('请输入回复内容', 'error'); return; }

        this._replySubmitting = true;
        const btn = document.getElementById('forumReplySubmitBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发表中...'; }

        window.WebSocketManager.send({
            type: 'create_forum_post',
            data: {
                threadId: this.currentThreadId,
                content: content,
                contentType: 'html',
                timestamp: Date.now()
            }
        });

        setTimeout(() => {
            this._replySubmitting = false;
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发表回复'; }
        }, 1500);
    },

    toggleThreadLike(threadId) {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'like_forum_thread',
            data: { threadId: threadId, timestamp: Date.now() }
        });
    },

    togglePostLike(threadId, postId) {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'like_forum_post',
            data: { threadId: threadId, postId: postId, timestamp: Date.now() }
        });
    },

    deleteThread(threadId) {
        this.showConfirmDialog({
            title: '删除帖子',
            message: '确定要删除这个帖子吗？删除后无法恢复。',
            confirmText: '删除',
            danger: true
        }).then((ok) => {
            if (!ok) return;
            window.WebSocketManager.send({
                type: 'delete_forum_thread',
                data: { threadId: threadId, timestamp: Date.now() }
            });
        });
    },

    deletePost(threadId, postId) {
        this.showConfirmDialog({
            title: '删除回复',
            message: '确定要删除这条回复吗？',
            confirmText: '删除',
            danger: true
        }).then((ok) => {
            if (!ok) return;
            window.WebSocketManager.send({
                type: 'delete_forum_post',
                data: { threadId: threadId, postId: postId, timestamp: Date.now() }
            });
        });
    },

    pinThread(threadId, pinned) {
        window.WebSocketManager.send({
            type: 'pin_forum_thread',
            data: { threadId: threadId, pinned: pinned, timestamp: Date.now() }
        });
    },

    essenceThread(threadId, essence) {
        window.WebSocketManager.send({
            type: 'essence_forum_thread',
            data: { threadId: threadId, essence: essence, timestamp: Date.now() }
        });
    },

    lockThread(threadId, locked) {
        this.showConfirmDialog({
            title: locked ? '锁定帖子' : '解锁帖子',
            message: locked ? '确定要锁定这个帖子吗？锁定后用户将无法回复。' : '确定要解锁这个帖子吗？',
            confirmText: locked ? '锁定' : '解锁',
            danger: !!locked
        }).then((ok) => {
            if (!ok) return;
            window.WebSocketManager.send({
                type: 'lock_forum_thread',
                data: { threadId: threadId, locked: locked, timestamp: Date.now() }
            });
        });
    },

    /* 管理面板数据 */
    loadAdminThreads() {
        if (!window.WebSocketManager) return;
        const listEl = document.getElementById('forumAdminThreadList');
        if (listEl) listEl.innerHTML = '<div class="forum-empty">加载中...</div>';
        const boardFilter = document.getElementById('forumAdminBoardFilter');
        const searchInput = document.getElementById('forumAdminThreadSearch');
        const boardId = boardFilter && boardFilter.value !== 'all' ? boardFilter.value : null;
        const keyword = (searchInput && searchInput.value || '').trim();
        const page = this.adminThreadPage;
        const pageSize = this.pageSize;

        const self = this;
        const reqId = Date.now();
        window.WebSocketManager.once('forum_search_result', function handler(data) {
            if (data && data._adminReqId && data._adminReqId === reqId) {
                self.renderAdminThreadList(data);
            }
        });

        window.WebSocketManager.send({
            type: 'search_forum',
            data: {
                keyword: keyword,
                boardId: boardId,
                page: page,
                pageSize: pageSize,
                listAll: true,
                _adminReqId: reqId,
                timestamp: Date.now()
            }
        });
    },

    renderAdminThreadList(data) {
        const listEl = document.getElementById('forumAdminThreadList');
        if (!listEl) return;
        const results = data.results || [];
        if (results.length === 0) {
            listEl.innerHTML = '<div class="forum-empty">暂无帖子</div>';
        } else {
            listEl.innerHTML = results.map(t => this.renderAdminThreadItem(t)).join('');
        }
        this.renderPager('forumAdminThreadPager', data.page, data.pageSize, data.total, (p) => {
            this.adminThreadPage = p;
            this.loadAdminThreads();
        });
    },

    renderAdminThreadItem(t) {
        const board = this.boards.find(b => b.id === t.boardId);
        const boardName = board ? board.name : '未知';
        let badges = '';
        if (t.pinned) badges += '<span class="forum-badge forum-badge-pin">置顶</span>';
        if (t.essence) badges += '<span class="forum-badge forum-badge-essence">精华</span>';
        if (t.locked) badges += '<span class="forum-badge forum-badge-lock">锁定</span>';
        return `
            <div class="forum-admin-item">
                <div class="forum-admin-item-header">
                    <div class="forum-admin-item-title" data-admin-action="view" data-thread-id="${t.id}">${this.esc(t.title)}</div>
                    <div class="forum-admin-item-badges">${badges}</div>
                </div>
                <div class="forum-admin-item-meta">
                    <span><i class="fas fa-columns"></i> ${this.esc(boardName)}</span>
                    <span><i class="far fa-user"></i> ${this.esc(t.author && t.author.nickname || '匿名')}${t.author && t.author.title ? Utils.renderTitleBadge(t.author.title) : ''}</span>
                    <span><i class="far fa-clock"></i> ${this.formatTime(t.createdAt)}</span>
                    <span><i class="far fa-eye"></i> ${t.views || 0}</span>
                    <span><i class="far fa-comment"></i> ${t.postCount || 0}</span>
                    <span><i class="far fa-heart"></i> ${t.likeCount || 0}</span>
                </div>
                <div class="forum-admin-item-actions">
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="view" data-thread-id="${t.id}"><i class="fas fa-eye"></i> 查看</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="pin" data-thread-id="${t.id}" data-pinned="${!!t.pinned}"><i class="fas fa-thumbtack"></i> ${t.pinned ? '取消置顶' : '置顶'}</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="essence" data-thread-id="${t.id}" data-essenced="${!!t.essence}"><i class="fas fa-star"></i> ${t.essence ? '取消精华' : '加精'}</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="lock" data-thread-id="${t.id}" data-locked="${!!t.locked}"><i class="fas fa-lock"></i> ${t.locked ? '解锁' : '锁定'}</button>
                    <button class="forum-btn forum-btn-danger forum-btn-sm" data-admin-action="delete" data-thread-id="${t.id}"><i class="fas fa-trash"></i> 删除</button>
                </div>
            </div>
        `;
    },

    loadAdminPosts() {
        if (!this.adminCurrentThreadId) {
            const listEl = document.getElementById('forumAdminPostList');
            if (listEl) listEl.innerHTML = '<div class="forum-empty">请先在帖子管理中选择一个帖子查看回复</div>';
            return;
        }
        const listEl = document.getElementById('forumAdminPostList');
        if (listEl) listEl.innerHTML = '<div class="forum-empty">加载中...</div>';
        this.goThread(this.adminCurrentThreadId, this.adminPostPage);
    },

    renderAdminBoards() {
        const listEl = document.getElementById('forumAdminBoardList');
        const countEl = document.getElementById('forumAdminBoardCount');
        if (!listEl) return;
        if (countEl) countEl.textContent = this.boards.length;
        if (this.boards.length === 0) {
            listEl.innerHTML = '<div class="forum-empty">暂无板块</div>';
            return;
        }
        listEl.innerHTML = this.boards.map(b => `
            <div class="forum-admin-board-card">
                <h4>${this.esc(b.name)}</h4>
                <p>${this.esc(b.description || '')}</p>
                <div class="forum-admin-board-card-stats">
                    <span><i class="far fa-file-alt"></i> ${b.threadCount || 0} 个帖子</span>
                    <span><i class="far fa-comment"></i> ${b.postCount || 0} 条回复</span>
                </div>
            </div>
        `).join('');
    },

    /* 渲染辅助 */
    renderThreadItem(t) {
        const avatarUrl = this.getAvatarUrl(t.author && t.author.avatar);
        const authorId = (t.author && (t.author.username || t.author.id)) || '';
        const cls = (t.pinned ? 'pinned ' : '') + (t.essence ? 'essence ' : '');
        let badges = '';
        if (t.pinned) badges += '<span class="forum-badge forum-badge-pin">顶</span>';
        if (t.essence) badges += '<span class="forum-badge forum-badge-essence">精</span>';
        if (t.locked) badges += '<span class="forum-badge forum-badge-lock">锁</span>';
        const tags = (t.tags && t.tags.length > 0)
            ? '<span class="forum-thread-tags">' + t.tags.map(tg => `<span class="forum-badge" style="background:rgba(0,0,0,.06);color:var(--text-muted,#666);">${this.esc(tg)}</span>`).join('') + '</span>'
            : '';
        return `
            <div class="forum-thread-item ${cls}" data-thread-id="${t.id}">
                <img class="forum-thread-avatar" src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(authorId)}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/lxh.png'">
                <div class="forum-thread-body">
                    <div class="forum-thread-title">
                        ${badges}<span class="forum-thread-title-text">${this.esc(t.title)}</span>
                    </div>
                    <div class="forum-thread-meta">
                        <span><i class="far fa-user"></i>${this.esc(t.author && t.author.nickname || '匿名')}${t.author && t.author.title ? Utils.renderTitleBadge(t.author.title) : ''}</span>
                        <span><i class="far fa-clock"></i>${this.formatTime(t.lastReplyAt || t.createdAt)}</span>
                        ${tags}
                    </div>
                </div>
                <div class="forum-thread-stats">
                    <span><strong>${t.postCount || 0}</strong> 回复</span>
                    <span><strong>${t.views || 0}</strong> 浏览</span>
                </div>
            </div>
        `;
    },

    bindThreadItemClick(container) {
        container.querySelectorAll('.forum-thread-item').forEach(item => {
            item.addEventListener('click', (e) => {
                // 点击头像进入作者主页
                if (e.target.classList.contains('forum-thread-avatar')) {
                    e.stopPropagation();
                    const aid = e.target.dataset.authorId;
                    if (aid) this.goProfile(aid);
                    return;
                }
                const tid = parseInt(item.dataset.threadId);
                if (tid) this.goThread(tid, 1);
            });
        });
    },

    renderThreadCard(t) {
        const board = this.boards.find(b => b.id === t.boardId);
        const boardName = board ? board.name : '未知';
        const boardClass = t.boardId || 'all';
        const authorId = (t.author && (t.author.username || t.author.id)) || '';
        return `
            <div class="forum-thread-card" data-thread-id="${t.id}">
                <div class="forum-thread-card-header">
                    <span class="forum-thread-category ${this.escAttr(boardClass)}">${this.esc(boardName)}</span>
                    <span class="forum-thread-author" data-author-id="${this.escAttr(authorId)}" style="cursor:pointer" title="查看作者主页">${this.esc(t.author && t.author.nickname || '匿名')}</span>${t.author && t.author.title ? Utils.renderTitleBadge(t.author.title) : ''}
                    <span class="forum-thread-time">${this.formatTime(t.lastReplyAt || t.createdAt)}</span>
                </div>
                <h3 class="forum-thread-card-title">${this.esc(t.title)}</h3>
                <div class="forum-thread-card-excerpt">${this.esc(t.excerpt || t.content || '')}</div>
                <div class="forum-thread-card-stats">
                    <span><i class="far fa-eye"></i><strong>${t.views || 0}</strong></span>
                    <span><i class="far fa-comment"></i><strong>${t.postCount || 0}</strong> 评论</span>
                </div>
            </div>
        `;
    },

    bindThreadCardClick(container) {
        container.querySelectorAll('.forum-thread-card').forEach(card => {
            card.addEventListener('click', (e) => {
                // 点击作者名进入其主页
                const author = e.target.closest('.forum-thread-author');
                if (author) {
                    e.stopPropagation();
                    const aid = author.dataset.authorId;
                    if (aid) this.goProfile(aid);
                    return;
                }
                const tid = parseInt(card.dataset.threadId);
                if (tid) this.goThread(tid, 1);
            });
        });
    },

    renderPostItem(p, thread) {
        const avatarUrl = this.getAvatarUrl(p.author && p.author.avatar);
        const authorId = (p.author && (p.author.username || p.author.id)) || '';
        const user = window.UserManager && window.UserManager.getCurrentUser();
        const isOwner = user && p.author && p.author.id === user.id;
        const isAdmin = user && user.isAdmin;
        const isOp = thread && thread.author && p.author && thread.author.id === p.author.id;
        const floorClass = (p.floor === 1) ? 'floor-op' : '';
        return `
            <div class="forum-post-item ${floorClass}" data-post-id="${p.id}">
                <img class="forum-post-avatar" src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(authorId)}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/lxh.png'">
                <div>
                    <div class="forum-post-header">
                        <strong data-author-id="${this.escAttr(authorId)}" style="cursor:pointer" title="查看作者主页">${this.esc(p.author && p.author.nickname || '匿名')}</strong>${p.author && p.author.title ? Utils.renderTitleBadge(p.author.title) : ''}
                        ${isOp ? '<span class="forum-badge forum-badge-essence">楼主</span>' : ''}
                        <span class="forum-post-floor">${p.floor || 1}楼</span>
                        <span><i class="far fa-clock"></i>${this.formatTime(p.createdAt)}</span>
                    </div>
                    <div class="forum-post-content">${this.sanitizeWithEmoji(p.content)}</div>
                    <div class="forum-post-actions">
                        <button class="forum-like-btn ${p.likedByMe ? 'liked' : ''}" data-action="like-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}">
                            <i class="far fa-heart"></i>
                            <span>${p.likedByMe ? '已赞' : '赞'}</span>
                            <strong>${p.likeCount || 0}</strong>
                        </button>
                        ${((isOwner || isAdmin) && (p.floor !== 1)) ? `<button class="forum-btn forum-btn-ghost forum-btn-sm forum-post-delete" data-action="delete-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}"><i class="fas fa-trash"></i>删除</button>` : ''}
                    </div>
                </div>
            </div>
        `;
    },

    bindPostActions(container, thread) {
        // 点击楼层头像/作者名跳转到作者主页
        container.querySelectorAll('[data-author-id]').forEach(el => {
            el.addEventListener('click', (e) => {
                if (e.target.closest('[data-action]')) return;
                e.stopPropagation();
                const aid = el.dataset.authorId;
                if (aid) this.goProfile(aid);
            });
        });
        container.querySelectorAll('[data-action]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const action = btn.dataset.action;
                const tid = parseInt(btn.dataset.threadId);
                const pid = parseInt(btn.dataset.postId);
                if (action === 'like-post') this.togglePostLike(tid, pid);
                else if (action === 'delete-post') this.deletePost(tid, pid);
            });
        });
    },

    renderPager(containerId, page, pageSize, total, goFn) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const totalPages = Math.max(1, Math.ceil(total / pageSize));
        if (totalPages <= 1) { container.innerHTML = ''; return; }
        let html = '';
        html += `<button class="forum-pager-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>上一页</button>`;
        
        const pages = new Set();
        pages.add(1);
        pages.add(totalPages);
        for (let i = page - 2; i <= page + 2; i++) {
            if (i > 1 && i < totalPages) pages.add(i);
        }
        const sorted = Array.from(pages).sort((a, b) => a - b);
        let prev = 0;
        sorted.forEach(p => {
            if (p - prev > 1) html += '<span class="forum-pager-btn" style="border:none;background:transparent;cursor:default;">...</span>';
            html += `<button class="forum-pager-btn ${p === page ? 'active' : ''}" data-page="${p}">${p}</button>`;
            prev = p;
        });
        html += `<button class="forum-pager-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>下一页</button>`;
        html += `<span class="forum-reply-hint" style="margin-left:8px;">共 ${total} 条 / ${totalPages} 页</span>`;
        container.innerHTML = html;
        container.querySelectorAll('.forum-pager-btn[data-page]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (btn.disabled) return;
                const p = parseInt(btn.dataset.page);
                if (!isNaN(p) && p >= 1 && p <= totalPages) goFn(p);
            });
        });
    },

    /* 编辑器工具栏 */
    insertEditorTag(tag) {
        const textarea = document.getElementById('forumEditorContent');
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const sel = textarea.value.substring(start, end);
        let inserted = '';
        if (tag === 'b') inserted = `<b>${sel || '粗体文本'}</b>`;
        else if (tag === 'i') inserted = `<i>${sel || '斜体文本'}</i>`;
        else if (tag === 'code') inserted = `<pre><code>${sel || '代码片段'}</code></pre>`;
        else if (tag === 'quote') inserted = `<blockquote>${sel || '引用内容'}</blockquote>`;
        else if (tag === 'img') {
            this.showImageUrlDialog((url) => {
                if (!url) return;
                const inserted = `<img src="${this.escAttr(url)}" alt="图片">`;
                const newVal = textarea.value.substring(0, start) + inserted + textarea.value.substring(end);
                textarea.value = newVal;
                const countEl = document.getElementById('forumEditorCount');
                if (countEl) countEl.textContent = newVal.length;
                const pos = start + inserted.length;
                textarea.focus();
                textarea.setSelectionRange(pos, pos);
            });
        }
    },

    initForumEmojiPanel() {
        const btn = document.getElementById('forumEmojiBtn');
        const panel = document.getElementById('forumEmojiPanel');
        if (!btn || !panel) return;
        // 手机端：按下瞬间先收起键盘，避免面板被顶起（标题/内容输入框都收）
        btn.addEventListener('pointerdown', () => {
            if (window.innerWidth < 768) {
                const active = document.activeElement;
                if (active && (active.id === 'forumEditorContent' || active.id === 'forumEditorTitle')) {
                    active.blur();
                }
            }
        });
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            if (panel.style.display === 'none') {
                panel.style.display = 'block';
                const grid = document.getElementById('forumStickerGrid');
                if (grid && grid.dataset.loaded !== '1' && window.EmojiSystem) {
                    EmojiSystem.renderStickerGrid(grid, (num) => {
                        const textarea = document.getElementById('forumEditorContent');
                        if (textarea) {
                            const text = '[' + num + ']';
                            const start = textarea.selectionStart;
                            const end = textarea.selectionEnd;
                            textarea.value = textarea.value.substring(0, start) + text + textarea.value.substring(end);
                            const countEl = document.getElementById('forumEditorCount');
                            if (countEl) countEl.textContent = textarea.value.length;
                            // 手机端保持面板展开不弹键盘
                            if (window.innerWidth >= 768) {
                                textarea.focus();
                                textarea.setSelectionRange(start + text.length, start + text.length);
                            }
                        }
                    });
                    grid.dataset.loaded = '1';
                }
            } else {
                panel.style.display = 'none';
                // 手机端收起面板后恢复键盘
                if (window.innerWidth < 768) {
                    const textarea = document.getElementById('forumEditorContent');
                    if (textarea) {
                        setTimeout(() => textarea.focus(), 50);
                    }
                }
            }
        });
    },

    /* 工具方法 */

    /* ---------- 通用弹窗：替代浏览器原生 prompt/confirm ---------- */
    showConfirmDialog(options) {
        return new Promise((resolve) => {
            const opt = typeof options === 'string' ? { message: options } : (options || {});
            const dialog = document.createElement('div');
            dialog.className = 'forum-modal-dialog';
            const titleHtml = opt.title ? `<h4 class="forum-modal-dialog-title">${this.esc(opt.title)}</h4>` : '';
            const msgHtml = opt.message ? `<p class="forum-modal-dialog-message">${this.esc(opt.message)}</p>` : '';
            const confirmText = this.esc(opt.confirmText || '确定');
            const cancelText = this.esc(opt.cancelText || '取消');
            const dangerCls = opt.danger ? ' forum-btn-danger' : '';
            dialog.innerHTML = `
                <div class="forum-modal-dialog-overlay"></div>
                <div class="forum-modal-dialog-content">
                    ${titleHtml}
                    ${msgHtml}
                    <div class="forum-modal-dialog-actions">
                        <button class="forum-btn forum-btn-ghost forum-modal-cancel">${cancelText}</button>
                        <button class="forum-btn${dangerCls} forum-btn-primary forum-modal-confirm">${confirmText}</button>
                    </div>
                </div>
            `;
            document.body.appendChild(dialog);
            const close = (val) => {
                dialog.classList.remove('show');
                setTimeout(() => dialog.remove(), 180);
                resolve(val);
            };
            const confirmBtn = dialog.querySelector('.forum-modal-confirm');
            const cancelBtn = dialog.querySelector('.forum-modal-cancel');
            const overlay = dialog.querySelector('.forum-modal-dialog-overlay');
            confirmBtn.addEventListener('click', () => close(true));
            cancelBtn.addEventListener('click', () => close(false));
            overlay.addEventListener('click', () => close(false));
            const onKey = (e) => {
                if (e.key === 'Escape') { close(false); document.removeEventListener('keydown', onKey); }
                else if (e.key === 'Enter') { close(true); document.removeEventListener('keydown', onKey); }
            };
            document.addEventListener('keydown', onKey);
            requestAnimationFrame(() => dialog.classList.add('show'));
            setTimeout(() => confirmBtn.focus(), 50);
        });
    },

    showInputDialog(options) {
        return new Promise((resolve) => {
            const opt = typeof options === 'string' ? { message: options } : (options || {});
            const dialog = document.createElement('div');
            dialog.className = 'forum-modal-dialog';
            const titleHtml = opt.title ? `<h4 class="forum-modal-dialog-title">${this.esc(opt.title)}</h4>` : '';
            const msgHtml = opt.message ? `<p class="forum-modal-dialog-message">${this.esc(opt.message)}</p>` : '';
            const placeholder = this.esc(opt.placeholder || '');
            const defaultValue = this.esc(opt.value || '');
            const confirmText = this.esc(opt.confirmText || '确定');
            const cancelText = this.esc(opt.cancelText || '取消');
            const inputHtml = opt.multiline
                ? `<textarea class="forum-modal-dialog-input" rows="4" placeholder="${placeholder}">${defaultValue}</textarea>`
                : `<input type="text" class="forum-modal-dialog-input" placeholder="${placeholder}" value="${defaultValue}">`;
            dialog.innerHTML = `
                <div class="forum-modal-dialog-overlay"></div>
                <div class="forum-modal-dialog-content">
                    ${titleHtml}
                    ${msgHtml}
                    ${inputHtml}
                    <div class="forum-modal-dialog-actions">
                        <button class="forum-btn forum-btn-ghost forum-modal-cancel">${cancelText}</button>
                        <button class="forum-btn forum-btn-primary forum-modal-confirm">${confirmText}</button>
                    </div>
                </div>
            `;
            document.body.appendChild(dialog);
            const input = dialog.querySelector('.forum-modal-dialog-input');
            const close = (val) => {
                dialog.classList.remove('show');
                setTimeout(() => dialog.remove(), 180);
                resolve(val);
            };
            const confirmBtn = dialog.querySelector('.forum-modal-confirm');
            const cancelBtn = dialog.querySelector('.forum-modal-cancel');
            const overlay = dialog.querySelector('.forum-modal-dialog-overlay');
            const doConfirm = () => close(input ? input.value : '');
            const doCancel = () => close(null);
            confirmBtn.addEventListener('click', doConfirm);
            cancelBtn.addEventListener('click', doCancel);
            overlay.addEventListener('click', doCancel);
            if (input) {
                input.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' && !opt.multiline) { e.preventDefault(); doConfirm(); }
                    else if (e.key === 'Escape') { e.preventDefault(); doCancel(); }
                });
            }
            requestAnimationFrame(() => dialog.classList.add('show'));
            setTimeout(() => { if (input) { input.focus(); if (input.select) input.select(); } }, 50);
        });
    },

    showListModal(options) {
        const opt = options || {};
        const dialog = document.createElement('div');
        dialog.className = 'forum-modal-dialog forum-modal-dialog-list';
        const title = this.esc(opt.title || '列表');
        const subtitle = opt.subtitle ? `<div class="forum-modal-dialog-subtitle">${this.esc(opt.subtitle)}</div>` : '';
        dialog.innerHTML = `
            <div class="forum-modal-dialog-overlay"></div>
            <div class="forum-modal-dialog-content forum-modal-dialog-content-wide">
                <div class="forum-modal-dialog-header">
                    <div>
                        <h4 class="forum-modal-dialog-title">${title}</h4>
                        ${subtitle}
                    </div>
                    <button class="forum-modal-dialog-close" title="关闭"><i class="fas fa-times"></i></button>
                </div>
                <div class="forum-modal-dialog-body">
                    <div class="forum-modal-dialog-loading">加载中...</div>
                </div>
            </div>
        `;
        document.body.appendChild(dialog);
        const body = dialog.querySelector('.forum-modal-dialog-body');
        const closeBtn = dialog.querySelector('.forum-modal-dialog-close');
        const overlay = dialog.querySelector('.forum-modal-dialog-overlay');
        let closed = false;
        const close = () => {
            if (closed) return;
            closed = true;
            dialog.classList.remove('show');
            setTimeout(() => dialog.remove(), 180);
            if (typeof opt.onClose === 'function') opt.onClose();
        };
        closeBtn.addEventListener('click', close);
        overlay.addEventListener('click', close);
        const onKey = (e) => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
        document.addEventListener('keydown', onKey);
        requestAnimationFrame(() => dialog.classList.add('show'));
        return {
            body,
            close,
            closed: () => closed,
            render: (html) => { if (!closed) body.innerHTML = html || '<div class="forum-empty">暂无数据</div>'; },
            setSubtitle: (text) => {
                if (closed) return;
                let el = dialog.querySelector('.forum-modal-dialog-subtitle');
                if (!el) {
                    const headerDiv = dialog.querySelector('.forum-modal-dialog-header > div');
                    if (headerDiv) {
                        el = document.createElement('div');
                        el.className = 'forum-modal-dialog-subtitle';
                        headerDiv.appendChild(el);
                    }
                }
                if (el) el.textContent = text;
            }
        };
    },

    showImageUrlDialog(callback) {
        const dialog = document.createElement('div');
        dialog.className = 'forum-image-url-dialog';
        dialog.innerHTML = `
            <div class="forum-image-url-dialog-overlay"></div>
            <div class="forum-image-url-dialog-content">
                <h4>插入图片</h4>
                <input type="text" class="forum-image-url-input" placeholder="请输入图片URL">
                <div class="forum-image-url-dialog-actions">
                    <button class="forum-btn forum-btn-ghost forum-btn-cancel">取消</button>
                    <button class="forum-btn forum-btn-primary forum-btn-confirm">确定</button>
                </div>
            </div>
        `;
        document.body.appendChild(dialog);
        
        const input = dialog.querySelector('.forum-image-url-input');
        const confirmBtn = dialog.querySelector('.forum-btn-confirm');
        const cancelBtn = dialog.querySelector('.forum-btn-cancel');
        const overlay = dialog.querySelector('.forum-image-url-dialog-overlay');
        
        const close = () => {
            document.body.removeChild(dialog);
        };
        
        const confirm = () => {
            const url = input.value.trim();
            callback(url);
            close();
        };
        
        confirmBtn.addEventListener('click', confirm);
        cancelBtn.addEventListener('click', () => { callback(''); close(); });
        overlay.addEventListener('click', () => { callback(''); close(); });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') confirm();
            else if (e.key === 'Escape') { callback(''); close(); }
        });
        
        setTimeout(() => input.focus(), 100);
    },

    esc(s) {
        if (s === null || s === undefined) return '';
        return String(s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    },
    escAttr(s) {
        return this.esc(s);
    },
    
    sanitize(html) {
        if (!html) return '';
        let s = String(html);

        s = s.replace(/<\s*(script|iframe|object|embed|form|input|button|textarea|select|option|link|meta|base|svg|math)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
        s = s.replace(/<\s*(script|iframe|object|embed|form|input|button|textarea|select|option|link|meta|base|svg|math)\b[^>]*\/?\s*>/gi, '');

        s = s.replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');

        s = s.replace(/(href|src)\s*=\s*["']?\s*javascript:/gi, '$1="');

        s = s.replace(/style\s*=\s*("[^"]*"|'[^']*')/gi, (m) => {
            return m.replace(/expression\s*\(/gi, 'expression-disabled(');
        });
        return s;
    },
    sanitizeWithEmoji(html) {
        var safe = this.sanitize(html);
        if (window.EmojiSystem) return EmojiSystem.parseEscapedText(safe);
        return safe;
    },
    formatTime(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const now = Date.now();
        const diff = now - ts;
        const min = 60 * 1000, hour = 60 * min, day = 24 * hour;
        if (diff < min) return '刚刚';
        if (diff < hour) return Math.floor(diff / min) + '分钟前';
        if (diff < day) return Math.floor(diff / hour) + '小时前';
        if (diff < 7 * day) return Math.floor(diff / day) + '天前';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    getAvatarUrl(avatar) {
        if (window.UserManager && typeof window.UserManager.getAvatarUrl === 'function') {
            return window.UserManager.getAvatarUrl(avatar);
        }
        if (!avatar) return 'assets/images/lxh.png';
        if (avatar.startsWith('/uploads/') || avatar.startsWith('http')) return avatar;
        return 'assets/images/' + avatar + '.png';
    },
    toast(msg, type = 'info') {
        if (window.UIManager && typeof window.UIManager.showToast === 'function') {
            window.UIManager.showToast(msg, type);
            return;
        }
        if (window.PluginManager && window.PluginManager.API && window.PluginManager.API.showToast) {
            window.PluginManager.API.showToast(msg, type);
            return;
        }
        const t = document.createElement('div');
        t.className = 'toast toast-' + type;
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => t.remove(), 2800);
    },


    // 动态时间线


    initTimeline() {
        // 发布按钮
        const publishBtn = document.getElementById('timelinePublishBtn');
        const input = document.getElementById('timelineComposerInput');
        const countEl = document.getElementById('timelineComposerCount');

        if (publishBtn) {
            publishBtn.addEventListener('click', () => this.publishNote());
        }
        if (input) {
            input.addEventListener('input', () => {
                if (countEl) countEl.textContent = input.value.length;
            });
            // Ctrl+Enter 发布
            input.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    this.publishNote();
                }
            });
        }
    },

    switchToTimeline(timeline) {
        document.querySelectorAll('.forum-category-tab').forEach(t => t.classList.remove('active'));
        const activeTab = document.querySelector(`.forum-category-tab[data-timeline="${timeline}"]`);
        if (activeTab) activeTab.classList.add('active');

        document.querySelectorAll('.forum-view').forEach(v => v.classList.remove('active'));
        const timelineView = document.getElementById('forumViewTimeline');
        if (timelineView) timelineView.classList.add('active');

        const breadcrumb = document.getElementById('forumBreadcrumb');
        if (breadcrumb) {
            breadcrumb.innerHTML =
                `<span class="forum-crumb" data-nav="home">论坛首页</span> <span class="forum-crumb-sep">/</span> <span class="forum-crumb">${timeline === 'following' ? '关注动态' : '动态广场'}</span>`;
        }

        this.currentTimeline = timeline;
        this.timelinePage = 1;
        this.loadTimeline();

        // 用 replace 模式更新 URL 中的 timeline 参数（不新增历史条目）
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'home', timeline: timeline }, true);
        }
    },

    loadTimeline() {
        if (!window.WebSocketManager || !window.WebSocketManager.send) return;

        const data = { type: 'get_timeline', data: { page: this.timelinePage || 1 } };
        if (this.currentTimeline === 'following') {
            data.data.timeline = 'following';
        }

        window.WebSocketManager.send(data);
        const listEl = document.getElementById('timelineList');
        if (listEl) listEl.innerHTML = '<div class="forum-empty">正在加载动态...</div>';
    },

    publishNote() {
        if (this._isKbGuarded()) { return; }
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        const input = document.getElementById('timelineComposerInput');
        if (!input) return;
        const content = input.value.trim();
        if (!content) {
            this.toast('内容不能为空', 'error');
            return;
        }

        window.WebSocketManager.send({
            type: 'create_note',
            data: { content: content }
        });
        input.value = '';
        const countEl = document.getElementById('timelineComposerCount');
        if (countEl) countEl.textContent = '0';
    },

    renderTimeline(notes, hasMore) {
        const listEl = document.getElementById('timelineList');
        if (!listEl) return;

        if (!notes || notes.length === 0) {
            listEl.innerHTML = '<div class="forum-empty">还没有动态，快来发布第一条吧！</div>';
            return;
        }

        listEl.innerHTML = notes.map(note => this.renderNoteCard(note)).join('');

        // 加载更多按钮
        const pagerEl = document.getElementById('timelinePager');
        if (pagerEl) {
            if (hasMore) {
                pagerEl.innerHTML = `<button class="forum-btn forum-btn-text" id="timelineLoadMore">加载更多</button>`;
                const loadMoreBtn = document.getElementById('timelineLoadMore');
                if (loadMoreBtn) {
                    loadMoreBtn.addEventListener('click', () => {
                        this.timelinePage++;
                        this.loadTimeline(true);
                    });
                }
            } else {
                pagerEl.innerHTML = '';
            }
        }

        this.bindNoteEvents();
    },

    renderNoteCard(note) {
        const avatarUrl = this.getAvatarUrl(note.author?.avatar);
        const timeStr = this.formatTime(note.createdAt);
        const contentHtml = this.processNoteContent(note.content);

        // 转帖/引用
        let renoteHtml = '';
        if (note.renoteId || note.quoteId) {
            const renoteLabel = note.quoteId ? '引用' : '转帖';
            renoteHtml = `
                <div class="note-renote-label"><i class="fas fa-retweet"></i> ${renoteLabel}</div>
                <div class="note-renote" data-note-id="${note.renoteId || note.quoteId}">
                    <div class="note-renote-header">
                        <span style="font-size:13px;color:var(--forum-text-muted);">原帖已被删除或加载中...</span>
                    </div>
                </div>
            `;
        }

        // 反应
        const reactionsHtml = this.renderReactions(note);

        // 操作栏
        const actionsHtml = `
            <div class="note-actions">
                <button class="note-action-btn note-react-trigger" data-note-id="${note.id}">
                    <i class="far fa-smile"></i> 反应
                </button>
                <button class="note-action-btn note-renote-btn" data-note-id="${note.id}">
                    <i class="fas fa-retweet"></i> 转帖
                </button>
                <button class="note-action-btn note-quote-btn" data-note-id="${note.id}">
                    <i class="fas fa-quote-right"></i> 引用
                </button>
            </div>
        `;

        return `
            <div class="note-card" data-note-id="${note.id}">
                <div class="note-header">
                    <img src="${avatarUrl}" alt="头像" class="note-avatar" data-user-id="${note.authorId}" onerror="this.src='assets/images/lxh.png'">
                    <div class="note-info">
                        <div class="note-author" data-user-id="${note.authorId}">${this.escapeHtml(note.author?.nickname || note.author?.username || '未知用户')}</div>
                        <div class="note-meta">${timeStr}</div>
                    </div>
                </div>
                <div class="note-content">${contentHtml}</div>
                ${renoteHtml}
                ${reactionsHtml}
                ${actionsHtml}
            </div>
        `;
    },

    renderReactions(note) {
        const reactions = note.reactions || {};
        const emojis = Object.keys(reactions);
        let html = '<div class="note-reactions">';

        emojis.forEach(emoji => {
            const count = reactions[emoji];
            if (count > 0) {
                html += `<button class="note-reaction" data-note-id="${note.id}" data-emoji="${this.escapeHtml(emoji)}">
                    <span class="note-reaction-emoji">${emoji}</span>
                    <span class="note-reaction-count">${count}</span>
                </button>`;
            }
        });

        html += `<button class="note-reaction-add note-react-trigger" data-note-id="${note.id}" title="添加反应"><i class="fas fa-plus"></i></button>`;
        html += '</div>';
        return html;
    },

    processNoteContent(content) {
        if (!content) return '';
        let html = this.escapeHtml(content);
        // 链接
        html = html.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
        // 标签
        html = html.replace(/#([^\s#<>]{1,30})/g, '<span class="hashtag">#$1</span>');
        // 换行
        html = html.replace(/\n/g, '<br>');
        return html;
    },

    bindNoteEvents() {
        // 防重复绑定：prependNote 每次插入新卡片都会调用本函数，已绑定过的旧卡片
        // 仍在 DOM 中，直接 querySelectorAll 会重复挂监听导致点击一次触发多次。
        // 用 data-note-bound 标记跳过已绑定的元素。
        const mark = (el) => {
            if (el.dataset.noteBound) return false;
            el.dataset.noteBound = '1';
            return true;
        };

        // 反应按钮
        document.querySelectorAll('.note-react-trigger').forEach(btn => {
            if (!mark(btn)) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.showReactionPicker(btn, btn.dataset.noteId);
            });
        });

        // 已有反应点击（取消反应）
        document.querySelectorAll('.note-reaction[data-emoji]').forEach(btn => {
            if (!mark(btn)) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleReaction(btn.dataset.noteId, btn.dataset.emoji);
            });
        });

        // 转帖
        document.querySelectorAll('.note-renote-btn').forEach(btn => {
            if (!mark(btn)) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.confirmRenote(btn.dataset.noteId, false);
            });
        });

        // 引用
        document.querySelectorAll('.note-quote-btn').forEach(btn => {
            if (!mark(btn)) return;
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.confirmRenote(btn.dataset.noteId, true);
            });
        });

        // 点击用户名/头像
        document.querySelectorAll('.note-author, .note-avatar').forEach(el => {
            if (!mark(el)) return;
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                const userId = el.dataset.userId;
                if (userId) this.goProfile(userId);
            });
        });

        // 点击转帖的原帖
        document.querySelectorAll('.note-renote[data-note-id]').forEach(el => {
            if (!mark(el)) return;
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                this.viewNoteDetail(el.dataset.noteId);
            });
        });
    },

    showReactionPicker(triggerEl, noteId) {
        // 先关闭已打开的选择面板
        document.querySelectorAll('.reaction-picker').forEach(p => p.remove());

        const emojis = ['👍', '❤️', '😂', '🎉', '🔥', '😮', '😢', '😡', '👀', '✨', '🙏', '💯'];
        const picker = document.createElement('div');
        picker.className = 'reaction-picker show';
        picker.innerHTML = emojis.map(em =>
            `<button class="reaction-picker-item" data-emoji="${em}">${em}</button>`
        ).join('');

        triggerEl.parentElement.style.position = 'relative';
        triggerEl.parentElement.appendChild(picker);

        picker.querySelectorAll('.reaction-picker-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleReaction(noteId, item.dataset.emoji);
                picker.remove();
            });
        });

        // 点击外部关闭
        const closeHandler = (e) => {
            if (!picker.contains(e.target)) {
                picker.remove();
                document.removeEventListener('click', closeHandler);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHandler), 0);
    },

    toggleReaction(noteId, emoji) {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        window.WebSocketManager.send({
            type: 'react_note',
            data: { noteId: parseInt(noteId), emoji: emoji }
        });
    },

    confirmRenote(noteId, isQuote) {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        if (isQuote) {
            // 引用：弹出输入框
            const content = prompt('添加你的评论（留空则纯转帖）：');
            if (content === null) return; // 取消
            window.WebSocketManager.send({
                type: 'renote',
                data: { noteId: parseInt(noteId), content: content.trim() }
            });
        } else {
            // 纯转帖
            if (confirm('确认转帖这条动态？')) {
                window.WebSocketManager.send({
                    type: 'renote',
                    data: { noteId: parseInt(noteId), content: '' }
                });
            }
        }
    },

    viewNoteDetail(noteId) {
        window.WebSocketManager.send({
            type: 'get_note',
            data: { noteId: parseInt(noteId) }
        });
    },

    updateNoteReactions(noteId, reactions) {
        const card = document.querySelector(`.note-card[data-note-id="${noteId}"]`);
        if (!card) return;
        const reactionsEl = card.querySelector('.note-reactions');
        if (reactionsEl) {
            const addBtn = reactionsEl.querySelector('.note-reaction-add');
            reactionsEl.innerHTML = '';
            Object.keys(reactions).forEach(emoji => {
                const count = reactions[emoji];
                if (count > 0) {
                    const btn = document.createElement('button');
                    btn.className = 'note-reaction';
                    btn.dataset.noteId = noteId;
                    btn.dataset.emoji = emoji;
                    btn.innerHTML = `<span class="note-reaction-emoji">${emoji}</span><span class="note-reaction-count">${count}</span>`;
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        this.toggleReaction(noteId, emoji);
                    });
                    reactionsEl.appendChild(btn);
                }
            });
            if (addBtn) reactionsEl.appendChild(addBtn);
        }
    },

    prependNote(note) {
        const listEl = document.getElementById('timelineList');
        if (!listEl) return;
        const empty = listEl.querySelector('.forum-empty');
        if (empty) empty.remove();
        const cardHtml = this.renderNoteCard(note);
        listEl.insertAdjacentHTML('afterbegin', cardHtml);
        this.bindNoteEvents();
    },

    escapeHtml(text) {
        if (text === null || text === undefined) return '';
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    },


    // 图片预览 & 上传进度


    initProfileImageFeatures() {
        // 头像点击预览
        const avatar = document.getElementById('profilePageAvatar');
        if (avatar) {
            avatar.addEventListener('click', () => {
                if (avatar.src) this.showImagePreview(avatar.src);
            });
        }

        // 头像下拉菜单
        const avatarChangeBtn = document.getElementById('profileAvatarChangeBtn');
        const avatarDropdown = document.getElementById('profileAvatarDropdown');
        const avatarFileInput = document.getElementById('profileAvatarFileInput');
        if (avatarChangeBtn && avatarDropdown && avatarFileInput) {
            avatarChangeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                avatarDropdown.classList.toggle('active');
                document.getElementById('profileBannerDropdown')?.classList.remove('active');
            });
            avatarDropdown.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = e.target.closest('[data-action]');
                if (!item) return;
                const action = item.dataset.action;
                avatarDropdown.classList.remove('active');
                if (action === 'upload') {
                    avatarFileInput.click();
                } else if (action === 'reset') {
                    this.resetProfileAvatar();
                }
            });
            avatarFileInput.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (file) this.handleProfileAvatarChange(file);
                e.target.value = '';
            });
        }

        // 横幅下拉菜单
        const bannerChangeBtn = document.getElementById('profileBannerChangeBtn');
        const bannerDropdown = document.getElementById('profileBannerDropdown');
        const bannerFileInput = document.getElementById('profileBannerFileInput');
        if (bannerChangeBtn && bannerDropdown && bannerFileInput) {
            bannerChangeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                bannerDropdown.classList.toggle('active');
                document.getElementById('profileAvatarDropdown')?.classList.remove('active');
            });
            bannerDropdown.addEventListener('click', (e) => {
                e.stopPropagation();
                const item = e.target.closest('[data-action]');
                if (!item) return;
                const action = item.dataset.action;
                bannerDropdown.classList.remove('active');
                if (action === 'upload') {
                    bannerFileInput.click();
                } else if (action === 'reset') {
                    this.resetProfileBanner();
                }
            });
            bannerFileInput.addEventListener('change', (e) => {
                const file = e.target.files?.[0];
                if (file) this.handleProfileBannerChange(file);
                e.target.value = '';
            });
        }

        // 点击页面其他地方关闭下拉菜单
        document.addEventListener('click', () => {
            document.getElementById('profileAvatarDropdown')?.classList.remove('active');
            document.getElementById('profileBannerDropdown')?.classList.remove('active');
        });

        // 横幅点击预览
        const bannerBg = document.querySelector('.forum-profile-banner-overlay');
        if (bannerBg) {
            bannerBg.addEventListener('click', () => {
                const bg = bannerBg.style.backgroundImage;
                if (bg && bg !== 'none') {
                    const url = bg.replace(/url\(['"]?/, '').replace(/['"]?\)$/, '');
                    if (url) this.showImagePreview(url);
                }
            });
        }

        // 图片预览关闭
        const previewClose = document.getElementById('imagePreviewClose');
        if (previewClose) {
            previewClose.addEventListener('click', () => this.hideImagePreview());
        }
        const previewModal = document.getElementById('imagePreviewModal');
        if (previewModal) {
            previewModal.addEventListener('click', (e) => {
                if (e.target === previewModal) this.hideImagePreview();
            });
        }
    },

    handleProfileAvatarChange(file) {
        if (!file) return;
        this.showUploadProgress('上传头像中...');
        const reader = new FileReader();
        reader.onprogress = (e) => {
            if (e.lengthComputable) {
                this.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };
        reader.onload = async (e) => {
            this.updateUploadProgress(100);
            try {
                const avatarUrl = await window.WebSocketManager.uploadAvatar(file.name, e.target?.result);
                if (avatarUrl) {
                    const avatarEl = document.getElementById('profilePageAvatar');
                    if (avatarEl) avatarEl.src = this.getAvatarUrl(avatarUrl);
                    if (window.UserManager) {
                        window.UserManager.updateAvatar(avatarUrl);
                    }
                    if (this._lastProfileUser) {
                        this._lastProfileUser.avatar = avatarUrl;
                    }
                    if (window.WebSocketManager) {
                        window.WebSocketManager.send({
                            type: 'update_profile',
                            data: { avatar: avatarUrl }
                        });
                    }
                    this.toast('头像更换成功', 'success');
                    this.updateUserInfo();
                } else {
                    this.toast('头像上传失败', 'error');
                }
            } catch (error) {
                console.error('头像上传失败:', error);
                this.toast('头像上传失败', 'error');
            }
            setTimeout(() => this.hideUploadProgress(), 300);
        };
        reader.onerror = () => {
            this.hideUploadProgress();
            this.toast('头像上传失败', 'error');
        };
        reader.readAsDataURL(file);
    },

    handleProfileBannerChange(file) {
        if (!file) return;
        this.showUploadProgress('上传横幅中...');
        const reader = new FileReader();
        reader.onprogress = (e) => {
            if (e.lengthComputable) {
                this.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
            }
        };
        reader.onload = (e) => {
            this.updateUploadProgress(100);
            setTimeout(() => this.hideUploadProgress(), 300);
            const dataUrl = e.target?.result;
            const bannerBg = document.querySelector('.forum-profile-banner-overlay');
            if (bannerBg) {
                bannerBg.style.backgroundImage = `url(${dataUrl})`;
            }
            // 保存到 localStorage
            try {
                localStorage.setItem('profileBanner_' + (window.UserManager?.getCurrentUser()?.id || 'default'), dataUrl);
            } catch(err) { console.warn('保存横幅失败:', err); }
            this.toast('横幅更换成功', 'success');
        };
        reader.onerror = () => {
            this.hideUploadProgress();
            this.toast('横幅上传失败', 'error');
        };
        reader.readAsDataURL(file);
    },

    resetProfileAvatar() {
        const avatarEl = document.getElementById('profilePageAvatar');
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (avatarEl) {
            avatarEl.src = this.getAvatarUrl(null);
        }
        if (user && window.WebSocketManager) {
            window.WebSocketManager.send({
                type: 'update_profile',
                data: { avatar: '' }
            });
        }
        this.toast('已恢复默认头像', 'success');
    },

    resetProfileBanner() {
        const bannerOverlay = document.querySelector('.forum-profile-banner-overlay');
        if (bannerOverlay) {
            bannerOverlay.style.backgroundImage = '';
        }
        try {
            const userId = window.UserManager?.getCurrentUser()?.id || 'default';
            localStorage.removeItem('profileBanner_' + userId);
        } catch(err) { console.warn('清除横幅失败:', err); }
        this.toast('已恢复默认横幅', 'success');
    },

    showImagePreview(src) {
        const modal = document.getElementById('imagePreviewModal');
        const img = document.getElementById('imagePreviewImg');
        if (modal && img) {
            img.src = src;
            modal.style.display = 'flex';
        }
    },

    hideImagePreview() {
        const modal = document.getElementById('imagePreviewModal');
        const img = document.getElementById('imagePreviewImg');
        if (modal) modal.style.display = 'none';
        // 关闭时释放大图资源
        if (img) img.removeAttribute('src');
    },

    showUploadProgress(title) {
        const overlay = document.getElementById('globalUploadProgress');
        const titleEl = overlay?.querySelector('.upload-progress-title');
        if (overlay) {
            if (titleEl) titleEl.textContent = title || '上传中...';
            overlay.style.display = 'flex';
            this.updateUploadProgress(0);
        }
    },

    updateUploadProgress(percent) {
        const bar = document.getElementById('uploadProgressBar');
        const text = document.getElementById('uploadProgressText');
        const p = Math.min(100, Math.max(0, percent));
        if (bar) bar.style.width = p + '%';
        if (text) text.textContent = p + '%';
    },

    hideUploadProgress() {
        const overlay = document.getElementById('globalUploadProgress');
        if (overlay) overlay.style.display = 'none';
    },

    // 判断是否是自己的资料页，显示/隐藏更换按钮
    updateProfileChangeButtons(isOwnProfile) {
        const avatarMenu = document.querySelector('.forum-profile-avatar-menu');
        const bannerMenu = document.querySelector('.forum-profile-banner-menu');
        if (avatarMenu) avatarMenu.style.display = isOwnProfile ? 'block' : 'none';
        if (bannerMenu) bannerMenu.style.display = isOwnProfile ? 'block' : 'none';
    }
};

window.ForumManager = ForumManager;

(function () {
    function boot() {
        try {
            ForumManager.init();
        } catch (e) {
            console.error('ForumManager 初始化失败:', e);
        }
    }
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(boot, 0);
    } else {
        document.addEventListener('DOMContentLoaded', boot);
    }
})();
