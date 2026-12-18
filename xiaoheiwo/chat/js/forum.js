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

    // ===== 帖子 TZ 号（类似 B 站 BV 号）=====
    // 与 websocket-server.js 中的 encodeThreadTz / decodeThreadTz 保持同一套算法
    TZ_ALPHABET: '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz',
    TZ_BASE: 58,
    TZ_OFFSET: 656356768,

    tzFromId(id) {
        let n = Number(id);
        if (!Number.isFinite(n) || n <= 0) return '';
        n = Math.floor(n) * 131 + this.TZ_OFFSET + 7;
        let s = '';
        while (n > 0) {
            s = this.TZ_ALPHABET[n % this.TZ_BASE] + s;
            n = Math.floor(n / this.TZ_BASE);
        }
        return 'TZ' + s;
    },

    idFromTz(tz) {
        if (!tz || typeof tz !== 'string') return 0;
        const s = tz.trim().replace(/^TZ/i, '');
        if (!s) return 0;
        let n = 0;
        for (const ch of s) {
            const i = this.TZ_ALPHABET.indexOf(ch);
            if (i < 0) return 0;
            n = n * this.TZ_BASE + i;
            if (!Number.isSafeInteger(n)) return 0;
        }
        n = (n - this.TZ_OFFSET - 7) / 131;
        return Number.isSafeInteger(n) && n > 0 ? n : 0;
    },

    // TZ 号短链：任何页面打开都会跳到对应帖子
    tzShortUrl(tz) {
        if (!tz) return location.origin + location.pathname;
        return location.origin + location.pathname + '#tz/' + encodeURIComponent(tz);
    },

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
        this._bindPluginCardClicks();
        this._loadDismissedAnnouncements();
        this._loadNotifications();
        this.initTimeline();
        this.initProfileImageFeatures();

        // 未登录点「提交反馈」时先登录，登录成功后自动回到反馈中心并打开弹层
        if (window.UserManager && typeof window.UserManager.on === 'function') {
            window.UserManager.on('userLoggedIn', () => {
                let pending = false;
                try { pending = sessionStorage.getItem('forum_pending_feedback') === '1'; } catch (e) {}
                if (!pending) return;
                try { sessionStorage.removeItem('forum_pending_feedback'); } catch (e) {}
                setTimeout(() => {
                    if (window.App && typeof window.App.navigateTo === 'function') {
                        window.App.navigateTo('forum', { view: 'feedback' });
                    }
                    this.openFeedbackSubmit();
                }, 0);
            });
        }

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
            // 连接建立后先预载官方素材，进创作板块即可直接看到
            this.requestOfficialGallery(true);
            if (this.currentView === 'home' || this.currentView === 'board' || this.currentView === 'thread' || this.currentView === 'profile' || this.currentView === 'search') {
                this.loadHome();
            }
            // 深链首屏可能早于连接就绪，连上后补一次个人主页概览
            if (this.currentView === 'profile' && this.profileUserId) {
                this.loadProfileOverview(this.profileUserId);
            }
        });
        
        ws.on('forum_data', (data) => this.handleForumData(data));
        ws.on('profile_overview', (data) => this.handleProfileOverview(data));
        ws.on('bili_bind_started', (data) => this.handleBiliBindStarted(data));
        ws.on('bili_bind_result', (data) => this.handleBiliBindResult(data));
        ws.on('bili_unbind_result', (data) => this.handleBiliUnbindResult(data));
        ws.on('bili_up_result', (data) => this.handleBiliUpResult(data));
        ws.on('official_verify_started', (data) => this.handleOfficialVerifyStarted(data));
        ws.on('official_verify_submitted', (data) => this.handleOfficialVerifySubmitted(data));
        ws.on('official_verify_result', (data) => this.handleOfficialVerifyResult(data));
        ws.on('official_verify_updated', () => {
            if (this.currentView === 'profile') this.loadProfileOverview();
            if (this.currentView === 'thread' && this.currentThreadId) this.loadThread(this.currentThreadId, this.threadPage || 1);
        });
        ws.on('official_verify_new', () => {
            if (this.currentView === 'admin') this.loadAdminVerifyRequests();
        });
        ws.on('admin_verify_requests', (data) => this.renderAdminVerifyRequests(data));
        ws.on('admin_verify_user', (data) => this.renderVerifyUserResult(data));
        ws.on('admin_verify_granted', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '操作成功' : '操作失败'), data.success ? 'success' : 'error');
            if (data.success) {
                this.loadAdminVerifyRequests();
                const input = document.getElementById('forumVerifySearchInput');
                if (input) {
                    this.findVerifyUser();
                }
            }
        });
        ws.on('admin_verify_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '操作成功' : '操作失败'), data.success ? 'success' : 'error');
            if (data.success) this.loadAdminVerifyRequests();
        });
        ws.on('password_changed', (data) => this.handleProfilePasswordChanged(data));
        ws.on('forum_checkin_result', (data) => this.handleCheckinResult(data));
        ws.on('checkin_log', (data) => this.renderCheckinLog(data));
        ws.on('friend_links', (data) => this.renderFriendLinks(data));
        ws.on('friend_link_applied', (data) => this.handleFriendLinkApplied(data));
        ws.on('admin_friend_links', (data) => this.renderAdminFriendLinks(data));
        ws.on('admin_friend_link_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '操作成功' : '操作失败'), data.success ? 'success' : 'error');
        });
        ws.on('admin_site_config', (data) => this.renderAdminSiteOps(data));
        ws.on('admin_site_config_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '已保存' : '保存失败'), data.success ? 'success' : 'error');
            if (data.success) {
                window.WebSocketManager.send({ type: 'get_forum_sidebar', data: { timestamp: Date.now() } });
            }
        });
        ws.on('forum_sidebar', (data) => { if (data && data.sidebar) this.renderRail(data.sidebar); });
        ws.on('official_gallery', (data) => this.handleOfficialGallery(data));
        ws.on('admin_official_gallery_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '操作成功' : '操作失败'), data.success ? 'success' : 'error');
            const btn = document.getElementById('forumAdminOfficialUploadBtn');
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> 上传';
            }
        });
        ws.on('loginResult', (data) => {
            if (data && data.success && window.WebSocketManager) {
                window.WebSocketManager.send({ type: 'get_forum_sidebar', data: { timestamp: Date.now() } });
            }
        });
        // 聊天室公告：进入/切换房间时服务端下发当前房间可见公告
        ws.on('announcementsList', (data) => {
            this.setChatAnnouncements((data && data.announcements) || [], { autoPopup: true });
        });
        ws.on('announcement', (data) => {
            if (!data || !data.content) return;
            // 论坛公告只进论坛公告条
            if (data.target === 'room' && data.roomId === 'forum') {
                const forumList = (this._announcements || []).filter(a => a.id !== data.id);
                forumList.push(data);
                this.setAnnouncements(forumList);
                return;
            }
            const room = (window.ChatManager && window.ChatManager.currentRoom) || 'general';
            // 指定房间的聊天室公告只在该房间显示
            if (data.target === 'room' && data.roomId && data.roomId !== room) return;
            const list = (this._chatAnnouncements || []).filter(a => a.id !== data.id);
            list.push(data);
            this.setChatAnnouncements(list);
        });
        ws.on('changelog_updated', (data) => {
            if (data && Array.isArray(data.changelogs)) {
                this._changelogs = data.changelogs;
            }
        });
        ws.on('admin_announcement_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '公告已发送' : '发送失败'), data.success ? 'success' : 'error');
            if (data.success) {
                const ta = document.getElementById('forumAdminAnnounceContent');
                if (ta) ta.value = '';
                // 发送成功后刷新历史列表（若面板可见）
                const list = document.getElementById('forumAdminAnnounceList');
                if (list && list.offsetParent !== null) this.loadAdminAnnouncements();
            }
        });
        ws.on('admin_announcements_list', (data) => {
            // 论坛后台只管论坛房间（forum）的公告，聊天室的公告不在这个面板出现
            if (data && data.scope && data.scope !== 'forum') return;
            this.renderAdminAnnouncements((data && data.announcements) || []);
        });
        ws.on('admin_delete_announcement_result', (data) => {
            if (!data) return;
            // 从聊天室后台发起的删除已由 UIManager 提示，这里不重复弹
            const fromChatAdmin = !!window.__announceDeletedFromChatAdmin;
            window.__announceDeletedFromChatAdmin = false;
            if (!fromChatAdmin) {
                this.toast(data.message || (data.success ? '公告已删除' : '删除失败'), data.success ? 'success' : 'error');
            }
            // 无论成功失败都刷新一次，避免列表残留已删除的条目导致反复点击无反馈
            this.loadAdminAnnouncements();
        });
        ws.on('announcement_deleted', (data) => {
            if (!data || !data.id) return;
            const list = (this._announcements || []).filter(a => a.id !== data.id);
            this.setAnnouncements(list);
            // 聊天室顶部的公告条也要同步移除，否则删掉了还挂在聊天室上方
            const chatList = (this._chatAnnouncements || []).filter(a => a.id !== data.id);
            if (chatList.length !== (this._chatAnnouncements || []).length) {
                this.setChatAnnouncements(chatList);
            }
        });
        ws.on('admin_changelog_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '更新日志已发布' : '发布失败'), data.success ? 'success' : 'error');
            if (data.success) {
                const v = document.getElementById('forumAdminChangelogVersion');
                const t = document.getElementById('forumAdminChangelogItems');
                if (v) v.value = '';
                if (t) t.value = '';
            }
        });
        ws.on('forum_board_threads', (data) => this.handleBoardThreads(data));
        ws.on('forum_thread', (data) => this.handleThreadDetail(data));
        ws.on('forum_thread_created', (data) => this.handleThreadCreated(data));
        ws.on('forum_post_created', (data) => this.handlePostCreated(data));
        ws.on('forum_thread_liked', (data) => this.handleThreadLiked(data));
        ws.on('forum_post_liked', (data) => this.handlePostLiked(data));
        ws.on('forum_thread_deleted', (data) => this.handleThreadDeleted(data));
        ws.on('forum_post_deleted', (data) => this.handlePostDeleted(data));
        ws.on('forum_thread_edited', (data) => this.handleThreadEdited(data));
        ws.on('forum_post_edited', (data) => this.handlePostEdited(data));
        ws.on('report_result', (data) => {
            if (data) this.toast(data.message || (data.success ? '举报已提交' : '举报失败'), data.success ? 'success' : 'error');
        });
        ws.on('admin_report_new', (data) => {
            if (!data || !data.report) return;
            this.toast('收到新举报：' + (data.report.reason || '待处理'), 'info');
            if (this.currentView === 'admin' && this._adminTab === 'reports') this.loadAdminReports();
        });
        ws.on('admin_report_updated', () => {
            if (this.currentView === 'admin' && this._adminTab === 'reports') this.loadAdminReports();
        });
        ws.on('admin_report_list_result', (data) => this.renderAdminReports((data && data.reports) || []));
        ws.on('admin_report_handle_result', (data) => {
            if (!data) return;
            this.toast(data.message || (data.success ? '已处理' : '处理失败'), data.success ? 'success' : 'error');
            if (data.success) this.loadAdminReports();
        });
        ws.on('forum_thread_pinned', (data) => this.handleThreadPinned(data));
        ws.on('forum_thread_essenced', (data) => this.handleThreadEssenced(data));
        ws.on('forum_thread_locked', (data) => this.handleThreadLocked(data));
        ws.on('forum_thread_password_required', (data) => this.handleThreadPasswordRequired(data));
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
                const text = `${data.user.nickname || '有人'} 关注了你`;
                this.toast(text, 'success');
                this.addNotification(text);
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

        // 未登录：顶栏显示「登录」按钮，点击进入登录页
        const guestLoginBtn = $('forumGuestLoginBtn');
        if (guestLoginBtn) {
            guestLoginBtn.addEventListener('click', () => {
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('login', {}, false);
                } else if (window.UIManager && typeof window.UIManager.showLoginModal === 'function') {
                    window.UIManager.showLoginModal();
                }
            });
        }

        this.initChatWidget();

        const homeBtn = $('forumHomeBtn');
        if (homeBtn) {
            homeBtn.addEventListener('click', () => this.goHome());
        }

        // 统一侧栏：唯一入口是顶部 ☰，桌面悬停展开、移动端抽屉
        this.initSidebar();

        const newThreadBtn = $('forumNewThreadBtn');
        if (newThreadBtn) {
            newThreadBtn.addEventListener('click', () => this.openEditor(null));
        }

        const boardNewBtn = $('forumBoardNewThreadBtn');
        if (boardNewBtn) {
            boardNewBtn.addEventListener('click', () => this.openEditor(this.currentBoardId));
        }

        const profileBackBtn = $('forumProfileBackBtn');
        if (profileBackBtn) {
            profileBackBtn.addEventListener('click', () => this.goProfileBack());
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

        if (editorSubmit) {
            editorSubmit.addEventListener('click', () => this.submitThread());
        }
        if (editorCancel) {
            editorCancel.addEventListener('click', () => {
                this.resetForumEditState();
                // 取消编辑：用替换模式导航，覆盖 #forum/editor 条目，避免返回时重进编辑器
                this._cancelEditor();
            });
        }

        // 新帖编辑器（所见即所得）
        this.initThreadEditor();
        // 创作分区：画作 / 小说 / 漫画 / 官方素材
        this.initCreateHub();
        // 官方素材（海报 / 立绘）展示与后台维护
        this.initOfficialGalleryUI();
        // 创作阅读器
        this.initWorkReaders();

        // 回复框工具条（textarea）
        const editorToolsList = document.querySelectorAll('.forum-editor-tools');
        editorToolsList.forEach((editorTools) => {
            editorTools.addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-insert]');
                if (!btn) return;
                e.preventDefault();
                this.insertEditorTag(btn.dataset.insert, btn.dataset.target || 'forumReplyContent');
            });
        });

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
                e.preventDefault();
                this.applyCategoryTab(tab);
            });
        }

        // 手机端：顶部分类横条 / 菜单 / 搜索
        const mobileCats = $('forumMobileCats');
        if (mobileCats) {
            mobileCats.addEventListener('click', (e) => {
                const tab = e.target.closest('.forum-category-tab');
                if (!tab) return;
                this.applyCategoryTab(tab);
            });
        }
        const mobileMenuBtn = $('forumMobileMenuBtn');
        if (mobileMenuBtn) {
            mobileMenuBtn.addEventListener('click', () => this.openSidebarDrawer());
        }
        const mobileCatsMore = $('forumMobileCatsMore');
        if (mobileCatsMore) {
            mobileCatsMore.addEventListener('click', () => this.openRailPanel());
        }
        const mobileSearchBtn = $('forumMobileSearchBtn');
        if (mobileSearchBtn) {
            mobileSearchBtn.addEventListener('click', () => {
                const center = document.querySelector('.forum-navbar-center');
                if (!center) return;
                const open = center.classList.toggle('is-open');
                mobileSearchBtn.classList.toggle('active', open);
                if (open) {
                    const input = document.getElementById('forumSearchInput');
                    if (input) setTimeout(() => input.focus(), 60);
                }
            });
        }

        // 手机端：首页排序筛选条
        const mobileFilter = $('forumMobileFilter');
        if (mobileFilter) {
            mobileFilter.addEventListener('click', (e) => {
                const btn = e.target.closest('.forum-mobile-filter-tab');
                if (!btn) return;
                if (btn.dataset.sort === 'following') {
                    this.switchToTimeline('following');
                    return;
                }
                mobileFilter.querySelectorAll('.forum-mobile-filter-tab').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.setHomeSort(btn.dataset.sort);
            });
        }

        // 手机端：底部导航
        const mobileTabbar = $('forumMobileTabbar');
        if (mobileTabbar) {
            mobileTabbar.addEventListener('click', (e) => {
                const btn = e.target.closest('.forum-mtab');
                if (!btn) return;
                const tab = btn.dataset.tab;
                if (tab === 'home') {
                    this.goHome();
                } else if (tab === 'chat') {
                    this.clearChatUnread();
                    if (window.App && typeof window.App.navigateTo === 'function') {
                        window.App.navigateTo('chat', { room: 'general', mobileTab: true });
                    }
                } else if (tab === 'new') {
                    const newBtn = document.getElementById('forumNewThreadBtn');
                    if (newBtn) newBtn.click();
                } else if (tab === 'fan') {
                    this.goBoard('tech_share', 1);
                } else if (tab === 'me') {
                    this.goProfile();
                }
            });
        }

        const adminBtn = $('forumAdminBtn');
        if (adminBtn) {
            adminBtn.addEventListener('click', () => this.goAdmin());
        }

        // 三点更多菜单：点击展开/收起，点击其他位置或菜单项后关闭
        document.addEventListener('click', (e) => {
            const toggle = e.target.closest('[data-more-toggle]');
            document.querySelectorAll('.forum-more-wrap.open').forEach(w => {
                if (!toggle || !w.contains(toggle)) w.classList.remove('open');
            });
            if (toggle) {
                e.preventDefault();
                e.stopPropagation();
                const wrap = toggle.closest('.forum-more-wrap');
                if (wrap) {
                    const willOpen = !wrap.classList.contains('open');
                    const menu = wrap.querySelector('.forum-more-menu');
                    if (willOpen && menu) {
                        menu.style.left = '';
                        menu.style.right = '';
                        menu.style.top = '';
                        menu.style.bottom = '';

                        // 菜单 display:none 时宽度为 0，用默认最小宽度估算
                        const menuWidth = menu.offsetWidth || 110;
                        const menuHeight = menu.offsetHeight || 140;
                        const r = wrap.getBoundingClientRect();
                        const vw = window.innerWidth;
                        const vh = window.innerHeight;

                        if (r.left + menuWidth + 8 <= vw) {
                            menu.style.left = '0';
                            menu.style.right = 'auto';
                        } else if (r.right - menuWidth - 8 >= 0) {
                            menu.style.left = 'auto';
                            menu.style.right = '0';
                        } else {
                            menu.style.left = Math.max(8 - r.left, vw - menuWidth - 8 - r.left) + 'px';
                            menu.style.right = 'auto';
                        }

                        const below = r.bottom + 6 + menuHeight <= vh - 8;
                        const above = r.top - 6 - menuHeight >= 8;
                        const isPostMenu = wrap.classList.contains('forum-post-more');
                        if (isPostMenu && below) {
                            menu.style.top = 'calc(100% + 6px)';
                            menu.style.bottom = 'auto';
                        } else if ((isPostMenu && !above) || (!isPostMenu && !below && above)) {
                            menu.style.top = 'auto';
                            menu.style.bottom = 'calc(100% + 6px)';
                        }
                    }
                    wrap.classList.toggle('open');
                }
            }
        });

        const railBtn = $('forumRailBtn');
        if (railBtn) {
            railBtn.addEventListener('click', () => this.openRailPanel());
        }

        const adminTabs = document.querySelector('.forum-admin-tabs');
        if (adminTabs) {
            adminTabs.addEventListener('click', (e) => {
                const tab = e.target.closest('.forum-admin-tab');
                if (!tab) return;
                const tabName = tab.dataset.adminTab;
                this._adminTab = tabName;
                adminTabs.querySelectorAll('.forum-admin-tab').forEach(t => t.classList.remove('active'));
                tab.classList.add('active');
                document.querySelectorAll('.forum-admin-panel').forEach(p => p.style.display = 'none');
                const panel = document.getElementById('forumAdmin' + tabName.charAt(0).toUpperCase() + tabName.slice(1));
                if (panel) panel.style.display = '';
                if (tabName === 'threads') this.loadAdminThreads();
                else if (tabName === 'posts') this.loadAdminPosts();
                else if (tabName === 'boards') this.renderAdminBoards();
                else if (tabName === 'announce') this.loadAdminAnnouncements();
                else if (tabName === 'links') this.loadAdminFriendLinks();
                else if (tabName === 'siteops') this.loadAdminSiteOps();
                else if (tabName === 'verify') this.loadAdminVerifyRequests();
                else if (tabName === 'reports') this.loadAdminReports();
                else if (tabName === 'official') this.loadAdminOfficial();
            });
        }

        const reportRefresh = $('forumAdminReportRefreshBtn');
        if (reportRefresh) reportRefresh.addEventListener('click', () => this.loadAdminReports());

        const siteOpsRefresh = $('forumAdminSiteOpsRefreshBtn');
        if (siteOpsRefresh) {
            siteOpsRefresh.addEventListener('click', () => this.loadAdminSiteOps());
        }
        const siteOpsSave = $('forumAdminSiteOpsSaveBtn');
        if (siteOpsSave) {
            siteOpsSave.addEventListener('click', () => this.saveAdminSiteOps());
        }

        const adminLinkRefresh = $('forumAdminLinkRefreshBtn');
        if (adminLinkRefresh) {
            adminLinkRefresh.addEventListener('click', () => this.loadAdminFriendLinks());
        }

        const verifyRefresh = $('forumAdminVerifyRefreshBtn');
        if (verifyRefresh) {
            verifyRefresh.addEventListener('click', () => this.loadAdminVerifyRequests());
        }
        const verifyList = $('forumAdminVerifyList');
        if (verifyList) {
            verifyList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-verify-action]');
                if (!btn) return;
                this.reviewOfficialVerify(btn.dataset.userId, btn.dataset.verifyAction);
            });
        }
        const verifySearchBtn = $('forumVerifySearchBtn');
        if (verifySearchBtn) verifySearchBtn.addEventListener('click', () => this.findVerifyUser());
        const verifySearchInput = $('forumVerifySearchInput');
        if (verifySearchInput) {
            verifySearchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') { e.preventDefault(); this.findVerifyUser(); }
            });
        }
        const verifySearchResult = $('forumVerifySearchResult');
        if (verifySearchResult) {
            verifySearchResult.addEventListener('click', (e) => {
                const btn = e.target.closest('#forumGrantBtn');
                if (!btn) return;
                this.grantVerify(btn.dataset.userId);
            });
        }
        const adminLinkList = $('forumAdminLinkList');
        if (adminLinkList) {
            adminLinkList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-link-action]');
                if (!btn) return;
                const id = btn.dataset.linkId;
                const action = btn.dataset.linkAction;
                if (!id || !action) return;
                if (action === 'delete' && !window.confirm('确定删除该友链？')) return;
                if (window.WebSocketManager) {
                    window.WebSocketManager.send({ type: 'admin_review_friend_link', data: { id: id, action: action, timestamp: Date.now() } });
                }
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

        const adminAnnounceSend = $('forumAdminAnnounceSendBtn');
        if (adminAnnounceSend) {
            adminAnnounceSend.addEventListener('click', () => this.sendAdminAnnouncement());
        }
        const adminAnnounceRefresh = $('forumAdminAnnounceRefreshBtn');
        if (adminAnnounceRefresh) {
            adminAnnounceRefresh.addEventListener('click', () => this.loadAdminAnnouncements());
        }
        const adminChangelogSend = $('forumAdminChangelogSendBtn');
        if (adminChangelogSend) {
            adminChangelogSend.addEventListener('click', () => this.sendAdminChangelog());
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
                if (action === 'view') {
                    // 记住当前帖子，回复管理页签据此加载
                    this.adminCurrentThreadId = tid;
                    this.goThread(tid, 1);
                } else if (action === 'posts') this.openAdminPostsFor(tid);
                else if (action === 'pin') this.pinThread(tid, btn.dataset.pinned !== 'true');
                else if (action === 'essence') this.essenceThread(tid, btn.dataset.essenced !== 'true');
                else if (action === 'lock') this.lockThread(tid, btn.dataset.locked !== 'true');
                else if (action === 'delete') this.deleteThread(tid);
            });
        }

        const adminReportList = $('forumAdminReportList');
        if (adminReportList) {
            adminReportList.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-report-action]');
                if (!btn) return;
                const item = btn.closest('[data-report-id]');
                if (!item) return;
                const action = btn.dataset.reportAction;
                if (action === 'delete' && !window.confirm('确定删除被举报的内容吗？此操作不可恢复。')) return;
                if (window.WebSocketManager && window.WebSocketManager.ensureSend) {
                    window.WebSocketManager.ensureSend({
                        type: 'admin_report_handle',
                        data: { id: item.dataset.reportId, action, timestamp: Date.now() }
                    });
                }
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

    /* ===== 统一侧栏：桌面收起 / 悬停展开，移动端抽屉 ===== */
    initSidebar() {
        const sidebar = document.getElementById('forumSidebar');
        const overlay = document.getElementById('forumOverlay');
        const menuBtn = document.getElementById('forumMenuBtn');
        if (!sidebar) return;

        // 顶栏实际高度 → --forum-header-h（移动端顶栏换行时侧栏仍精确对齐）
        const navbar = document.querySelector('.forum-navbar');
        const rootEl = document.documentElement;
        const syncHeaderH = () => {
            if (!navbar) return;
            const h = navbar.offsetHeight;
            if (h > 0) rootEl.style.setProperty('--forum-header-h', h + 'px');
        };
        this._syncHeaderH = syncHeaderH;
        syncHeaderH();
        window.addEventListener('resize', () => {
            syncHeaderH();
            this.syncRailSticky();
        });
        if (window.ResizeObserver && navbar) {
            new ResizeObserver(() => {
                syncHeaderH();
                this.syncRailSticky();
            }).observe(navbar);
        }

        // 条目阶梯淡入间隔
        sidebar.querySelectorAll('.forum-sidebar-item').forEach((item, i) => {
            const label = item.querySelector('span:not(.forum-sidebar-badge)');
            if (label) label.style.setProperty('--side-delay', (i * 18) + 'ms');
        });

        // 桌面：悬停 80ms 后展开，移出 240ms 后收起
        sidebar.addEventListener('mouseenter', () => {
            if (window.innerWidth < 1024) return;
            clearTimeout(this._sidebarLeaveTimer);
            clearTimeout(this._sidebarHoverTimer);
            this._sidebarHoverTimer = setTimeout(() => sidebar.classList.add('expanded'), 80);
        });
        sidebar.addEventListener('mouseleave', () => {
            if (window.innerWidth < 1024) return;
            clearTimeout(this._sidebarHoverTimer);
            clearTimeout(this._sidebarLeaveTimer);
            this._sidebarLeaveTimer = setTimeout(() => sidebar.classList.remove('expanded'), 240);
        });

        // 条目点击：移动端点击后收起抽屉；桌面收起态短暂展开反馈
        sidebar.addEventListener('click', (e) => {
            if (!e.target.closest('.forum-sidebar-item')) return;
            if (window.innerWidth >= 1024 && !sidebar.classList.contains('expanded')) {
                sidebar.classList.add('expanded');
                clearTimeout(this._sidebarHintTimer);
                this._sidebarHintTimer = setTimeout(() => {
                    if (!sidebar.matches(':hover')) sidebar.classList.remove('expanded');
                }, 160);
            }
            if (window.innerWidth < 1024) this.closeSidebarDrawer();
        });

        // 顶部 ☰：统一侧栏的唯一入口
        if (menuBtn) {
            menuBtn.addEventListener('click', () => {
                if (sidebar.classList.contains('drawer')) this.closeSidebarDrawer();
                else this.openSidebarDrawer();
            });
        }
        const closeBtn = document.getElementById('forumSidebarClose');
        if (closeBtn) closeBtn.addEventListener('click', () => this.closeSidebarDrawer());
        if (overlay) overlay.addEventListener('click', () => {
            this.closeSidebarDrawer();
            this.closeSidePanel();
        });

        // 消息与反馈 / 站内 / 退出登录
        const messagesBtn = document.getElementById('forumMessagesBtn');
        if (messagesBtn) messagesBtn.addEventListener('click', () => this.goMessages());
        const navMessagesBtn = document.getElementById('forumNavMessagesBtn');
        if (navMessagesBtn) navMessagesBtn.addEventListener('click', () => this.goMessages());
        const feedbackCenter = document.getElementById('forumFeedbackCenterBtn');
        if (feedbackCenter) feedbackCenter.addEventListener('click', () => this.goFeedback());
        const changelogBtn = document.getElementById('forumChangelogBtn');
        if (changelogBtn) changelogBtn.addEventListener('click', () => this.showChangelog());
        const pluginBtn = document.getElementById('forumPluginCenterBtn');
        if (pluginBtn) pluginBtn.addEventListener('click', () => {
            if (window.PluginManager && typeof window.PluginManager.openPluginCenter === 'function') {
                window.PluginManager.openPluginCenter();
            }
        });
        const settingsBtn = document.getElementById('forumSettingsBtn');
        if (settingsBtn) settingsBtn.addEventListener('click', () => {
            const panel = document.getElementById('settingsPanel');
            // 论坛视图会隐藏 #app，设置面板需挂到 body 才能显示
            if (panel && panel.parentElement && panel.parentElement.id === 'app') {
                document.body.appendChild(panel);
            }
            if (window.UIManager && typeof window.UIManager.openSettingsPanel === 'function') {
                window.UIManager.openSettingsPanel();
            }
        });
        const logoutBtn = document.getElementById('forumLogoutBtn');
        if (logoutBtn) logoutBtn.addEventListener('click', () => this.logoutFromForum());

        // 右侧二级面板
        const panelClose = document.getElementById('forumSidePanelClose');
        if (panelClose) panelClose.addEventListener('click', () => this.closeSidePanel());
        const panelMask = document.getElementById('forumSidePanelMask');
        if (panelMask) panelMask.addEventListener('click', () => this.closeSidePanel());

        // 公告条：聊天室与论坛各一条，点击展开详情 / 关闭
        [['chatAnnouncementBar', 'chat'], ['forumAnnouncementBar', 'forum']].forEach(([barId, scope]) => {
            const bar = document.getElementById(barId);
            if (!bar) return;
            const openDetail = () => this.openAnnouncementDetail(scope);
            bar.addEventListener('click', (e) => {
                if (e.target.closest('.forum-announce-close')) {
                    e.stopPropagation();
                    const strip = e.target.closest('.forum-announce-strip');
                    this.closeAnnouncement(strip && strip.dataset.announceId, scope);
                    return;
                }
                if (e.target.closest('.forum-announce-strip')) openDetail();
            });
            bar.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    if (!e.target.closest('.forum-announce-close')) {
                        e.preventDefault();
                        openDetail();
                    }
                }
            });
        });

        this.bindSupportEvents();

        // Esc 关闭抽屉 / 二级面板 / 弹层，焦点回到 ☰
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            if (document.querySelector('.forum-modal-dialog.show')) {
                this.closeAllForumModals();
                return;
            }
            if (sidebar.classList.contains('drawer')) {
                this.closeSidebarDrawer();
                if (menuBtn) menuBtn.focus();
            }
            this.closeSidePanel();
        });

        // 切回前台且距上次超过 60s，重新加载公告
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState !== 'visible' || !this.active) return;
            if (Date.now() - (this._lastForumFocus || 0) < 60000) return;
            this._lastForumFocus = Date.now();
            this.loadHome();
        });
    },

    bindSupportEvents() {
        // 反馈中心：筛选 / 列表 / 分页 / 提交 / 管理
        const filters = document.getElementById('forumFeedbackFilters');
        if (filters) {
            filters.addEventListener('click', (e) => {
                const pill = e.target.closest('[data-status]');
                if (!pill) return;
                this.loadFeedback(pill.dataset.status, 1);
            });
        }
        const listEl = document.getElementById('forumFeedbackList');
        if (listEl) {
            listEl.addEventListener('click', (e) => {
                const card = e.target.closest('[data-feedback-id]');
                if (card) this.openFeedbackDetail(card.dataset.feedbackId);
            });
            listEl.addEventListener('keydown', (e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                const card = e.target.closest('[data-feedback-id]');
                if (!card) return;
                e.preventDefault();
                this.openFeedbackDetail(card.dataset.feedbackId);
            });
        }
        const pager = document.getElementById('forumFeedbackPager');
        if (pager) {
            pager.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-feedback-page]');
                if (!btn || btn.disabled) return;
                this.loadFeedback(this._feedbackStatus || 'all', parseInt(btn.dataset.feedbackPage) || 1);
            });
        }
        const newBtn = document.getElementById('forumFeedbackNewBtn');
        if (newBtn) newBtn.addEventListener('click', () => this.openFeedbackSubmit());
        const adminFab = document.getElementById('forumFeedbackAdminFab');
        if (adminFab) adminFab.addEventListener('click', () => this.openFeedbackAdminList());

        // 反馈详情弹层
        const detailModal = document.getElementById('forumFeedbackDetailModal');
        if (detailModal) {
            detailModal.addEventListener('click', (e) => {
                if (e.target.closest('[data-feedback-close]') || e.target.closest('#forumFeedbackDetailClose')) {
                    this.closeForumModal(detailModal);
                }
                if (e.target.closest('#forumFeedbackAppendBtn')) this.appendFeedback();
            });
        }

        // 提交反馈弹层
        const submitModal = document.getElementById('forumFeedbackSubmitModal');
        if (submitModal) {
            submitModal.addEventListener('click', (e) => {
                if (e.target.closest('[data-feedback-close]') || e.target.closest('#forumFeedbackSubmitClose') || e.target.closest('#forumFeedbackSubmitCancel')) {
                    this.closeForumModal(submitModal);
                }
                if (e.target.closest('#forumFeedbackSubmitBtn')) this.submitFeedbackForm();
            });
        }

        // 反馈管理弹层
        const adminModal = document.getElementById('forumFeedbackAdminModal');
        if (adminModal) {
            adminModal.addEventListener('click', (e) => {
                if (e.target.closest('[data-feedback-close]') || e.target.closest('#forumFeedbackAdminClose') || e.target.closest('#forumFeedbackAdminCancel')) {
                    this.closeForumModal(adminModal);
                }
                if (e.target.closest('#forumFeedbackAdminSave')) this.saveFeedbackAdmin();
            });
        }

        // 侧栏管理组入口
        const adminFeedbackBtn = document.getElementById('forumAdminFeedbackBtn');
        if (adminFeedbackBtn) adminFeedbackBtn.addEventListener('click', () => this.openFeedbackAdminList());
        const adminMessagesBtn = document.getElementById('forumAdminMessagesBtn');
        if (adminMessagesBtn) adminMessagesBtn.addEventListener('click', () => this.openMessageAdmin());
        const sidePanel = document.getElementById('forumSidePanelBody');
        if (sidePanel) {
            sidePanel.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-admin-feedback]');
                if (btn) this.openFeedbackAdminEdit(btn.dataset.adminFeedback);
            });
        }

        // 消息中心：分类 / 展开 / 回复 / 全部已读
        const cats = document.getElementById('forumMsgCategories');
        if (cats) {
            cats.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-message-category]');
                if (!btn) return;
                this.loadMessages(btn.dataset.messageCategory);
            });
        }
        const msgList = document.getElementById('forumMsgList');
        if (msgList) {
            msgList.addEventListener('click', (e) => {
                const replyBtn = e.target.closest('[data-message-reply]');
                if (replyBtn) {
                    const item = replyBtn.closest('.forum-msg-item');
                    const input = item && item.querySelector('.forum-msg-reply textarea');
                    if (input) this.replyMessage(replyBtn.dataset.messageReply, input.value);
                    return;
                }
                const link = e.target.closest('[data-message-link]');
                if (link) return; // 链接自身跳转，点击不折叠
                const item = e.target.closest('.forum-msg-item');
                if (item && !e.target.closest('.forum-msg-reply')) {
                    this.openMessageItem(item.dataset.messageId);
                }
            });
        }
        const readAll = document.getElementById('forumMessagesReadAll');
        if (readAll) readAll.addEventListener('click', () => this.markAllMessagesRead());

        // 官方消息管理
        const adminMsgModal = document.getElementById('forumMessageAdminModal');
        if (adminMsgModal) {
            adminMsgModal.addEventListener('click', (e) => {
                if (e.target.closest('[data-feedback-close]') || e.target.closest('#forumMessageAdminClose') || e.target.closest('#forumMessageAdminCancel')) {
                    this.closeForumModal(adminMsgModal);
                }
                if (e.target.closest('#forumMessageAdminCreate')) this.createAdminMessage();
                const pin = e.target.closest('[data-admin-message-pin]');
                if (pin) this.toggleAdminMessagePin(pin.dataset.adminMessagePin);
                const recall = e.target.closest('[data-admin-message-recall]');
                if (recall) this.recallAdminMessage(recall.dataset.adminMessageRecall);
            });
        }
    },

    openSidebarDrawer() {
        const sidebar = document.getElementById('forumSidebar');
        const overlay = document.getElementById('forumOverlay');
        if (!sidebar) return;
        sidebar.classList.add('drawer', 'expanded');
        this.closeSidePanel();
        if (overlay) overlay.classList.add('active');
    },

    closeSidebarDrawer() {
        const sidebar = document.getElementById('forumSidebar');
        const overlay = document.getElementById('forumOverlay');
        if (sidebar) sidebar.classList.remove('drawer', 'expanded');
        if (overlay) overlay.classList.remove('active');
    },

    // 打开右侧栏（站点概览）
    openRailPanel() {
        this.openSidePanel('站点概览', `<div class="forum-rail-panel">${this._railCardsHtml(this._railData || null)}</div>`);
        const body = document.getElementById('forumSidePanelBody');
        if (body) this._bindRailEvents(body);
    },

    openSidePanel(title, html) {
        const panel = document.getElementById('forumSidePanel');
        const mask = document.getElementById('forumSidePanelMask');
        const titleEl = document.getElementById('forumSidePanelTitle');
        const body = document.getElementById('forumSidePanelBody');
        if (!panel || !body) return;
        if (titleEl) titleEl.textContent = title;
        body.innerHTML = html;
        if (mask) mask.hidden = false;
        panel.classList.add('open');
        panel.setAttribute('aria-hidden', 'false');
        if (window.innerWidth < 1024) this.closeSidebarDrawer();
    },

    closeSidePanel() {
        const panel = document.getElementById('forumSidePanel');
        const mask = document.getElementById('forumSidePanelMask');
        if (panel) {
            panel.classList.remove('open');
            panel.setAttribute('aria-hidden', 'true');
        }
        if (mask) mask.hidden = true;
    },

    _loadDismissedChangelogs() {
        try {
            const raw = localStorage.getItem('forum_dismissed_changelogs');
            const ids = raw ? JSON.parse(raw) : [];
            this._dismissedChangelogs = new Set(Array.isArray(ids) ? ids : []);
        } catch (e) {
            this._dismissedChangelogs = new Set();
        }
    },

    _saveDismissedChangelogs() {
        try {
            localStorage.setItem('forum_dismissed_changelogs', JSON.stringify([...this._dismissedChangelogs]));
        } catch (e) { /* 忽略存储失败 */ }
    },

    showChangelog() {
        // 优先用服务端下发的日志（管理员可在后台发布），无数据时回退到内置默认
        let logs;
        if (Array.isArray(this._changelogs) && this._changelogs.length > 0) {
            logs = this._changelogs.slice().reverse();
        } else {
            logs = [
                {
                    id: 'default_20261107',
                    version: '2026.11.07',
                    items: [
                        '论坛侧栏升级：板块、消息与反馈、站内、管理分组导航',
                        '公告改为帖子顶部公告条，支持「换一换」与手动关闭',
                        '实心按钮统一改为绿色描边风格',
                        '新增综合频道贴边入口与论坛内聊天小窗'
                    ]
                },
                {
                    id: 'default_20261101',
                    version: '2026.11.01',
                    items: [
                        '论坛新增动态广场、关注流与个人主页',
                        '帖子支持置顶、加精、锁定与搜索'
                    ]
                }
            ];
        }

        if (!this._dismissedChangelogs) this._loadDismissedChangelogs();
        const keyOf = (g, i) => g.id || `v_${g.version}_${i}`;
        const groups = logs
            .map((g, i) => ({ group: g, key: keyOf(g, i) }))
            .filter(item => !this._dismissedChangelogs.has(item.key));

        const body = groups.length === 0
            ? '<div class="forum-empty">暂无更新日志</div>'
            : groups.map(({ group, key }) => `
                <div class="forum-changelog-group" data-log-key="${this.escAttr(key)}">
                    <div class="forum-changelog-head">
                        <span class="forum-changelog-version">${this.esc(group.version)}</span>
                        <button class="forum-changelog-close" type="button" title="删除此条更新日志" data-log-key="${this.escAttr(key)}">
                            <i class="fas fa-times"></i>
                        </button>
                    </div>
                    <ul class="forum-changelog-list">${group.items.map(t => `<li>${this.esc(t)}</li>`).join('')}</ul>
                </div>
            `).join('');

        this.openSidePanel('更新日志', body);

        const panelBody = document.getElementById('forumSidePanelBody');
        if (!panelBody) return;
        panelBody.querySelectorAll('.forum-changelog-close').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const key = btn.dataset.logKey;
                if (!key) return;
                this._dismissedChangelogs.add(key);
                this._saveDismissedChangelogs();
                const group = btn.closest('.forum-changelog-group');
                if (group) {
                    group.classList.add('closing');
                    setTimeout(() => {
                        group.remove();
                        if (!panelBody.querySelector('.forum-changelog-group')) {
                            panelBody.innerHTML = '<div class="forum-empty">暂无更新日志</div>';
                        }
                    }, 200);
                }
            });
        });
    },

    _loadNotifications() {
        try {
            const raw = localStorage.getItem('forum_notifications');
            this._notifications = raw ? JSON.parse(raw) : [];
        } catch (e) {
            this._notifications = [];
        }
        if (!Array.isArray(this._notifications)) this._notifications = [];
        this.updateMessageBadge();
        this.refreshMessageBadge();
    },

    _markLocalNotificationsRead() {
        if (!Array.isArray(this._notifications) || !this._notifications.length) return;
        let changed = false;
        this._notifications.forEach((n) => {
            if (n && !n.read) { n.read = true; changed = true; }
        });
        if (!changed) return;
        try { localStorage.setItem('forum_notifications', JSON.stringify(this._notifications)); } catch (e) {}
    },

    addNotification(text) {
        if (!text) return;
        if (!this._notifications) this._loadNotifications();
        this._notifications.unshift({ text: String(text), ts: Date.now(), read: false });
        this._notifications = this._notifications.slice(0, 30);
        try { localStorage.setItem('forum_notifications', JSON.stringify(this._notifications)); } catch (e) {}
        this.updateMessageBadge();
    },

    updateMessageBadge() {
        const localCount = (this._notifications || []).filter(n => !n.read).length;
        const count = (this._serverUnread || 0) + localCount;
        const text = count > 99 ? '99+' : String(count);
        ['forumMessagesBadge', 'forumNavMessagesBadge', 'forumMobileMsgBadge'].forEach(id => {
            const badge = document.getElementById(id);
            if (!badge) return;
            badge.hidden = count <= 0;
            badge.textContent = text;
        });
    },

    /* ---------- 通用接口与弹层 ---------- */
    _api(path, options = {}) {
        const opts = Object.assign({ headers: {} }, options);
        if (opts.body && typeof opts.body !== 'string') {
            opts.body = JSON.stringify(opts.body);
            opts.headers['Content-Type'] = 'application/json';
        }
        if (!opts.headers['Content-Type'] && opts.body) opts.headers['Content-Type'] = 'application/json';
        // Toy 托管在 bilibili 域下时会用 __CHAT_API_BASE 指回聊天室服务器
        return fetch((window.__CHAT_API_BASE || '') + '/api/fan/forum' + path, opts).then(async (res) => {
            let data = {};
            try { data = await res.json(); } catch (e) { data = {}; }
            if (!res.ok || data.success === false) {
                throw new Error(data.error || ('请求失败（' + res.status + '）'));
            }
            return data;
        });
    },

    _uid() {
        const u = window.UserManager && window.UserManager.getCurrentUser();
        return (u && u.id) ? u.id : null;
    },

    openForumModal(el) {
        if (!el) return;
        el.hidden = false;
        requestAnimationFrame(() => el.classList.add('show'));
        this._scrollLockY = window.scrollY || 0;
        document.body.style.overflow = 'hidden';
    },

    closeForumModal(el) {
        if (!el) return;
        el.classList.remove('show');
        setTimeout(() => {
            el.hidden = true;
            if (!document.querySelector('.forum-modal-dialog.show')) {
                document.body.style.overflow = '';
                window.scrollTo(0, this._scrollLockY || 0);
            }
        }, 180);
    },

    closeAllForumModals() {
        document.querySelectorAll('.forum-modal-dialog.show').forEach(el => {
            el.classList.remove('show');
            setTimeout(() => { el.hidden = true; }, 180);
        });
        document.body.style.overflow = '';
    },

    setSidebarActive(key) {
        document.querySelectorAll('.forum-sidebar-item').forEach(el => el.classList.remove('active'));
        const map = { feedback: 'forumFeedbackCenterBtn', messages: 'forumMessagesBtn' };
        const target = map[key] ? document.getElementById(map[key]) : null;
        if (target) target.classList.add('active');
    },

    /* ---------- 反馈中心 · 用户侧 ---------- */
    goFeedback(status) {
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'feedback', id: status || null });
            return;
        }
        this._feedbackStatus = status || this._feedbackStatus || 'all';
        this._feedbackPage = 1;
        this.showView('feedback');
        this.setSidebarActive('feedback');
        this.updateBreadcrumb();
        this.loadFeedback(this._feedbackStatus, 1);
    },

    _feedbackStatusLabel(status) {
        return ({ pending: '未处理', processing: '处理中', resolved: '已处理', closed: '关闭' })[status] || status;
    },

    _feedbackTypeLabel(type) {
        return ({ bug: 'Bug', idea: '体验建议', content: '内容问题', other: '其他' })[type] || '其他';
    },

    _formatDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
    },

    _formatDateTime(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const pad = (n) => (n < 10 ? '0' + n : String(n));
        return this._formatDate(ts) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    },

    async loadFeedback(status, page) {
        this._feedbackStatus = status || 'all';
        this._feedbackPage = page || 1;
        const listEl = document.getElementById('forumFeedbackList');
        if (listEl) listEl.innerHTML = '<div class="forum-empty">正在加载反馈...</div>';
        try {
            const data = await this._api('/feedback?status=' + encodeURIComponent(this._feedbackStatus) +
                '&page=' + this._feedbackPage + '&pageSize=20');
            this._feedbackItems = data.items || [];
            this._feedbackStats = data.stats || {};
            this.renderFeedbackStats();
            this.renderFeedbackList();
            this.renderFeedbackPager(data);
        } catch (e) {
            if (listEl) listEl.innerHTML = '<div class="forum-empty">加载失败：' + this.esc(e.message) + '</div>';
        }
    },

    renderFeedbackStats() {
        const stats = this._feedbackStats || {};
        document.querySelectorAll('#forumFeedbackStats .forum-feedback-stat').forEach(el => {
            const s = el.dataset.status;
            const num = el.querySelector('.num');
            if (num) num.textContent = String(stats[s] || 0);
        });
        document.querySelectorAll('#forumFeedbackFilters .forum-feedback-pill').forEach(el => {
            const s = el.dataset.status;
            el.classList.toggle('active', s === (this._feedbackStatus || 'all'));
            const em = el.querySelector('em');
            if (em) em.textContent = String(s === 'all' ? (stats.all || 0) : (stats[s] || 0));
        });
    },

    renderFeedbackList() {
        const listEl = document.getElementById('forumFeedbackList');
        if (!listEl) return;
        const items = this._feedbackItems || [];
        if (!items.length) {
            listEl.innerHTML = '<div class="forum-empty">暂无反馈，点「提交反馈」告诉我们吧</div>';
            return;
        }
        listEl.innerHTML = items.map((f) => `
            <article class="forum-feedback-card" data-feedback-id="${this.escAttr(f.id)}" tabindex="0">
                <div class="forum-feedback-card-top">
                    <span class="forum-feedback-status status-${this.escAttr(f.status)}">${this.esc(this._feedbackStatusLabel(f.status))}</span>
                    <span class="forum-feedback-anon-tag">${f.anonymous ? '匿名' : this.esc(f.author || '公开')}</span>
                </div>
                <h3 class="forum-feedback-card-title">${this.esc(f.title)}</h3>
                <p class="forum-feedback-card-summary">${this.esc(f.content)}</p>
                <div class="forum-feedback-card-foot">
                    <span>${this.esc(this._feedbackTypeLabel(f.type))}</span>
                    <span>${this.esc(this._formatDate(f.createdAt))}</span>
                </div>
            </article>
        `).join('');
    },

    renderFeedbackPager(data) {
        const pager = document.getElementById('forumFeedbackPager');
        if (!pager) return;
        if (!data || !data.totalPages || data.totalPages <= 1) { pager.innerHTML = ''; return; }
        const page = data.page || 1;
        pager.innerHTML = `
            <button class="forum-btn forum-btn-ghost forum-btn-sm" data-feedback-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>上一页</button>
            <span class="forum-pager-info">${page} / ${data.totalPages}</span>
            <button class="forum-btn forum-btn-ghost forum-btn-sm" data-feedback-page="${page + 1}" ${page >= data.totalPages ? 'disabled' : ''}>下一页</button>
        `;
    },

    async openFeedbackDetail(id) {
        const modal = document.getElementById('forumFeedbackDetailModal');
        const body = document.getElementById('forumFeedbackDetailBody');
        const titleEl = document.getElementById('forumFeedbackDetailTitle');
        if (!modal || !body) return;
        if (titleEl) titleEl.textContent = '反馈详情';
        body.innerHTML = '<div class="forum-empty">正在加载...</div>';
        this.openForumModal(modal);
        this._feedbackDetailId = id;
        try {
            const uid = this._uid();
            const data = await this._api('/feedback/' + encodeURIComponent(id) + (uid ? '?viewerId=' + encodeURIComponent(uid) : ''));
            const f = data.item;
            if (titleEl) titleEl.textContent = f.title;
            const logs = f.processLogs || [];
            const timeline = logs.map((log, i) => {
                const dotClass = i === 0 ? 'dot-pending'
                    : (log.fromUser ? 'dot-user'
                        : (log.statusTo === 'closed' ? 'dot-closed'
                            : (log.statusTo === 'processing' ? 'dot-processing' : 'dot-resolved')));
                return `
                    <li class="forum-feedback-node" style="animation-delay:${i * 40}ms">
                        <span class="forum-feedback-node-dot ${dotClass}"></span>
                        <div class="forum-feedback-node-main">
                            <div class="forum-feedback-node-head">
                                <span class="forum-feedback-node-action">${this.esc(log.action || '处理')}</span>
                                <span class="forum-feedback-node-time">${this.esc(this._formatDateTime(log.createdAt))}</span>
                            </div>
                            ${log.content ? `<div class="forum-feedback-node-content">${this.esc(log.content)}</div>` : ''}
                            ${log.operator ? `<div class="forum-feedback-node-op">${this.esc(log.operator)}</div>` : ''}
                        </div>
                    </li>
                `;
            }).join('');
            const attachments = (f.attachments || []).length
                ? `<div class="forum-feedback-attachments">${(f.attachments || []).map(a => `<a href="${this.escAttr(a)}" target="_blank" rel="noopener">${this.esc(a)}</a>`).join('')}</div>`
                : '';
            body.innerHTML = `
                <div class="forum-feedback-detail-meta">
                    <span class="forum-feedback-status status-${this.escAttr(f.status)}">${this.esc(this._feedbackStatusLabel(f.status))}</span>
                    <span class="forum-feedback-detail-time">${this.esc(this._formatDateTime(f.createdAt))}</span>
                </div>
                <div class="forum-feedback-detail-content">${this.esc(f.content)}</div>
                ${attachments}
                <div class="forum-feedback-process">
                    <div class="forum-feedback-process-title">处理流程</div>
                    <ul class="forum-feedback-timeline">${timeline || '<li class="forum-empty">暂无处理记录</li>'}</ul>
                </div>
                ${f.mine && f.status !== 'closed' ? `
                    <div class="forum-feedback-append">
                        <textarea id="forumFeedbackAppendInput" class="forum-textarea" rows="2" maxlength="2000" placeholder="补充说明（会追加到处理流程）"></textarea>
                        <button id="forumFeedbackAppendBtn" class="forum-btn forum-btn-ghost forum-btn-sm" type="button">追加补充</button>
                    </div>
                ` : ''}
            `;
        } catch (e) {
            body.innerHTML = '<div class="forum-empty">加载失败：' + this.esc(e.message) + '</div>';
        }
    },

    openFeedbackSubmit() {
        const uid = this._uid();
        if (!uid) {
            this.toast('请先登录后再提交反馈', 'info');
            try { sessionStorage.setItem('forum_pending_feedback', '1'); } catch (e) {}
            if (window.App && typeof window.App.navigateTo === 'function') window.App.navigateTo('login', { tab: 'login' });
            return;
        }
        const modal = document.getElementById('forumFeedbackSubmitModal');
        const typeEl = document.getElementById('forumFeedbackType');
        const titleEl = document.getElementById('forumFeedbackTitle');
        const contentEl = document.getElementById('forumFeedbackContent');
        const attachEl = document.getElementById('forumFeedbackAttachments');
        const contactEl = document.getElementById('forumFeedbackContact');
        const anonEl = document.getElementById('forumFeedbackAnonymous');
        if (typeEl) typeEl.value = 'bug';
        if (titleEl) titleEl.value = '';
        if (contentEl) contentEl.value = '';
        if (attachEl) attachEl.value = '';
        if (contactEl) contactEl.value = '';
        if (anonEl) anonEl.checked = true;
        this.openForumModal(modal);
    },

    async submitFeedbackForm() {
        const uid = this._uid();
        if (!uid) { this.toast('请先登录后再提交反馈', 'info'); return; }
        const title = (document.getElementById('forumFeedbackTitle') || {}).value || '';
        const content = (document.getElementById('forumFeedbackContent') || {}).value || '';
        const type = (document.getElementById('forumFeedbackType') || {}).value || 'bug';
        const contact = (document.getElementById('forumFeedbackContact') || {}).value || '';
        const attachText = (document.getElementById('forumFeedbackAttachments') || {}).value || '';
        const anonymous = !!(document.getElementById('forumFeedbackAnonymous') || {}).checked;
        if (!title.trim()) { this.toast('请填写反馈标题', 'error'); return; }
        if (!content.trim()) { this.toast('请填写反馈描述', 'error'); return; }
        const attachments = attachText.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 5);
        const btn = document.getElementById('forumFeedbackSubmitBtn');
        if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 提交中'; }
        try {
            await this._api('/feedback', {
                method: 'POST',
                body: { userId: uid, type, title: title.trim(), content: content.trim(), contact, attachments, anonymous }
            });
            this.closeForumModal(document.getElementById('forumFeedbackSubmitModal'));
            this.toast('已提交，可在反馈中心查看处理进度', 'success');
            this.loadFeedback(this._feedbackStatus || 'all', 1);
        } catch (e) {
            this.toast(e.message, 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label || '<i class="fas fa-paper-plane"></i> 提交'; }
        }
    },

    async appendFeedback() {
        const uid = this._uid();
        const id = this._feedbackDetailId;
        const input = document.getElementById('forumFeedbackAppendInput');
        const content = input ? input.value.trim() : '';
        if (!uid || !id) return;
        if (!content) { this.toast('请填写补充说明', 'info'); return; }
        try {
            await this._api('/feedback/' + encodeURIComponent(id) + '/append', {
                method: 'POST',
                body: { userId: uid, content }
            });
            this.toast('补充已提交', 'success');
            this.openFeedbackDetail(id);
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    async openFeedbackAdminList() {
        const uid = this._uid();
        if (!uid) { this.toast('请先登录', 'info'); return; }
        try {
            const data = await this._api('/admin/feedback?adminId=' + encodeURIComponent(uid) + '&pageSize=100');
            const items = data.items || [];
            const html = items.length ? items.map(f => `
                <div class="forum-admin-feedback-row">
                    <div class="forum-admin-feedback-main" data-admin-feedback="${this.escAttr(f.id)}">
                        <div class="forum-admin-feedback-title">
                            <span class="forum-feedback-status status-${this.escAttr(f.status)}">${this.esc(this._feedbackStatusLabel(f.status))}</span>
                            ${this.esc(f.title)}
                        </div>
                        <div class="forum-admin-feedback-meta">${this.esc(f.userName || '未知用户')} · ${this.esc(this._formatDateTime(f.createdAt))} · ${this.esc(this._feedbackTypeLabel(f.type))}</div>
                    </div>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-feedback="${this.escAttr(f.id)}">处理</button>
                </div>
            `).join('') : '<div class="forum-empty">暂无反馈</div>';
            this._adminFeedbackItems = items;
            this.openSidePanel('反馈管理', html);
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    openFeedbackAdminEdit(id) {
        const f = (this._adminFeedbackItems || []).find(x => x.id === id);
        if (!f) return;
        this._adminFeedbackEditId = id;
        const modal = document.getElementById('forumFeedbackAdminModal');
        const meta = document.getElementById('forumFeedbackAdminMeta');
        const statusEl = document.getElementById('forumFeedbackAdminStatus');
        const replyEl = document.getElementById('forumFeedbackAdminReply');
        const noteEl = document.getElementById('forumFeedbackAdminNote');
        if (meta) meta.textContent = (f.userName || '未知用户') + ' · ' + f.title;
        if (statusEl) statusEl.value = f.status;
        if (replyEl) replyEl.value = '';
        if (noteEl) noteEl.value = '';
        this.openForumModal(modal);
    },

    async saveFeedbackAdmin() {
        const uid = this._uid();
        const id = this._adminFeedbackEditId;
        if (!uid || !id) return;
        const status = (document.getElementById('forumFeedbackAdminStatus') || {}).value;
        const reply = (document.getElementById('forumFeedbackAdminReply') || {}).value || '';
        const note = (document.getElementById('forumFeedbackAdminNote') || {}).value || '';
        const btn = document.getElementById('forumFeedbackAdminSave');
        if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 保存中'; }
        try {
            await this._api('/admin/feedback/' + encodeURIComponent(id), {
                method: 'PATCH',
                body: { adminId: uid, status, reply, internalNote: note }
            });
            this.toast('已保存', 'success');
            this.closeForumModal(document.getElementById('forumFeedbackAdminModal'));
            this.openFeedbackAdminList();
            this.loadFeedback(this._feedbackStatus || 'all', this._feedbackPage || 1);
        } catch (e) {
            this.toast(e.message, 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label || '<i class="fas fa-save"></i> 保存'; }
        }
    },

    _messageCategories() {
        return [
            { key: 'dm', label: '私信', icon: 'fa-comment' },
            { key: 'reply', label: '回复我的', icon: 'fa-reply' },
            { key: 'at', label: '@ 我的', icon: 'fa-at' },
            { key: 'like', label: '收到的赞', icon: 'fa-thumbs-up' },
            { key: 'system', label: '系统消息', icon: 'fa-cog' },
            { key: 'official', label: '官方通知', icon: 'fa-bullhorn' }
        ];
    },

    goMessages(category) {
        if (!this._skipHistory && window.App && typeof window.App.navigateTo === 'function') {
            window.App.navigateTo('forum', { view: 'messages', id: category || null });
            return;
        }
        if (category) this._messageCategory = category;
        this.showView('messages');
        this.setSidebarActive('messages');
        this.updateBreadcrumb();
        this.loadMessages(this._messageCategory || 'all');
    },

    async refreshMessageBadge() {
        const uid = this._uid();
        if (!uid) return;
        try {
            const data = await this._api('/messages?userId=' + encodeURIComponent(uid));
            this._serverUnread = data.unreadTotal || 0;
            this.updateMessageBadge();
        } catch (e) { /* 静默降级 */ }
    },

    async loadMessages(category) {
        this._messageCategory = category || 'all';
        const uid = this._uid();
        const catsEl = document.getElementById('forumMsgCategories');
        const listEl = document.getElementById('forumMsgList');
        if (!uid) {
            if (catsEl) catsEl.innerHTML = '';
            if (listEl) listEl.innerHTML = '<div class="forum-empty">请先登录后查看消息</div>';
            return;
        }
        if (listEl) listEl.innerHTML = '<div class="forum-empty">正在加载消息...</div>';
        try {
            const data = await this._api('/messages?userId=' + encodeURIComponent(uid) +
                '&category=' + encodeURIComponent(this._messageCategory));
            this._messageItems = data.items || [];
            this._messageStats = data.stats || { total: {}, unread: {} };
            this._serverUnread = data.unreadTotal || 0;
            // 进入消息中心即视为已查看本地提示（新粉丝等），避免红点常驻
            this._markLocalNotificationsRead();
            this.updateMessageBadge();
            this.renderMessageCategories();
            this.renderMessageList();
        } catch (e) {
            if (listEl) listEl.innerHTML = '<div class="forum-empty">加载失败：' + this.esc(e.message) + '</div>';
        }
    },

    renderMessageCategories() {
        const el = document.getElementById('forumMsgCategories');
        if (!el) return;
        const stats = this._messageStats || { total: {}, unread: {} };
        const cats = this._messageCategories();
        const allUnread = cats.reduce((s, c) => s + ((stats.unread || {})[c.key] || 0), 0);
        const row = (key, label, icon, unread) => `
            <button class="forum-msg-cat ${key === (this._messageCategory || 'all') ? 'active' : ''}" type="button" data-message-category="${key}">
                <i class="fas ${icon}"></i><span>${label}</span>
                ${unread > 0 ? `<em>${unread > 99 ? '99+' : unread}</em>` : ''}
            </button>
        `;
        el.innerHTML = row('all', '全部', 'fa-inbox', allUnread) + cats.map(c => row(c.key, c.label, c.icon, (stats.unread || {})[c.key] || 0)).join('');
    },

    renderMessageList() {
        const el = document.getElementById('forumMsgList');
        if (!el) return;
        const items = this._messageItems || [];
        if (!items.length) {
            el.innerHTML = '<div class="forum-empty">暂无消息</div>';
            return;
        }
        const catLabel = (cat) => (this._messageCategories().find(c => c.key === cat) || {}).label || cat;
        el.innerHTML = items.map(item => `
            <div class="forum-msg-item ${item.read ? '' : 'unread'} ${item.pinned ? 'pinned' : ''}" data-message-id="${this.escAttr(item.id)}" data-message-category="${this.escAttr(item.category)}">
                <div class="forum-msg-item-head">
                    <div class="forum-msg-sender">
                        <span class="forum-msg-cat-tag">${this.esc(catLabel(item.category))}</span>
                        <span class="forum-msg-sender-name">${this.esc((item.sender && item.sender.nickname) || '系统')}</span>
                    </div>
                    <span class="forum-msg-time">${this.esc(this._formatDateTime(item.createdAt))}${item.read ? '' : '<i class="forum-msg-dot"></i>'}</span>
                </div>
                <div class="forum-msg-item-title">${this.esc(item.title || '')}</div>
                <div class="forum-msg-item-content">${this.esc(item.content || '')}</div>
                <div class="forum-msg-item-detail">
                    ${item.link ? `<a href="${this.escAttr(item.link)}" class="forum-msg-link" data-message-link="${this.escAttr(item.id)}">查看详情</a>` : ''}
                    <div class="forum-msg-reply">
                        <textarea class="forum-textarea" rows="2" maxlength="2000" placeholder="回复这条消息..."></textarea>
                        <button class="forum-btn forum-btn-primary forum-btn-sm" type="button" data-message-reply="${this.escAttr(item.id)}">回复</button>
                    </div>
                </div>
            </div>
        `).join('');
    },

    async openMessageItem(id) {
        const item = (this._messageItems || []).find(x => x.id === id);
        if (!item) return;
        const el = document.querySelector('.forum-msg-item[data-message-id="' + id.replace(/"/g, '') + '"]');
        if (el) el.classList.toggle('open');
        if (!item.read) {
            const uid = this._uid();
            try {
                await this._api('/messages/read', { method: 'POST', body: { userId: uid, id } });
                item.read = true;
                el && el.classList.remove('unread');
                const dot = el && el.querySelector('.forum-msg-dot');
                if (dot) dot.remove();
                this._applyLocalRead(item);
                this.refreshMessageBadge();
            } catch (e) { /* 忽略 */ }
        }
    },

    _applyLocalRead(item) {
        if (!item) return;
        const cat = item.category || 'other';
        if (!this._messageStats) this._messageStats = { total: {}, unread: {} };
        const unread = this._messageStats.unread || (this._messageStats.unread = {});
        if (typeof unread[cat] === 'number' && unread[cat] > 0) unread[cat] -= 1;
        if (this._serverUnread > 0) this._serverUnread -= 1;
        this.renderMessageCategories();
        this.updateMessageBadge();
    },

    async replyMessage(id, content) {
        const uid = this._uid();
        if (!uid) { this.toast('请先登录', 'info'); return; }
        if (!content || !content.trim()) { this.toast('回复内容不能为空', 'info'); return; }
        try {
            const res = await this._api('/messages/' + encodeURIComponent(id) + '/reply', {
                method: 'POST',
                body: { userId: uid, content: content.trim() }
            });
            this.toast('回复已发送', 'success');
            if (res.threadId) {
                this.loadMessages(this._messageCategory);
                this.goThread(res.threadId, 1);
                return;
            }
            this.loadMessages(this._messageCategory);
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    async markAllMessagesRead() {
        const uid = this._uid();
        if (!uid) { this.toast('请先登录', 'info'); return; }
        try {
            await this._api('/messages/read', { method: 'POST', body: { userId: uid, all: true } });
            this.loadMessages(this._messageCategory || 'all');
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    /* ---------- 官方消息管理 ---------- */
    async openMessageAdmin() {
        const modal = document.getElementById('forumMessageAdminModal');
        this.openForumModal(modal);
        await this.loadAdminMessages();
    },

    async loadAdminMessages() {
        const uid = this._uid();
        const el = document.getElementById('forumMessageAdminList');
        if (!uid) return;
        try {
            const data = await this._api('/admin/messages?adminId=' + encodeURIComponent(uid));
            const items = data.items || [];
            this._adminMessages = items;
            if (!el) return;
            el.innerHTML = items.length ? items.map(m => `
                <div class="forum-msg-admin-row">
                    <div class="forum-msg-admin-main">
                        <div class="forum-msg-admin-title">${m.pinned ? '<i class="fas fa-thumbtack"></i>' : ''}${this.esc(m.title)}</div>
                        <div class="forum-msg-admin-meta">
                            ${this.esc(({ system: '系统消息', official: '官方通知', activity: '活动推送' })[m.category] || m.category)}
                            · 送达 ${m.stats.delivered} · 已读 ${m.stats.read} · 点击 ${m.stats.clicked}
                            ${m.recalled ? ' · 已撤回' : ''}
                        </div>
                    </div>
                    <div class="forum-msg-admin-actions">
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-message-pin="${this.escAttr(m.id)}">${m.pinned ? '取消置顶' : '置顶'}</button>
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-message-recall="${this.escAttr(m.id)}" ${m.recalled ? 'disabled' : ''}>撤回</button>
                    </div>
                </div>
            `).join('') : '<div class="forum-empty">暂无已发布消息</div>';
        } catch (e) {
            if (el) el.innerHTML = '<div class="forum-empty">' + this.esc(e.message) + '</div>';
        }
    },

    async createAdminMessage() {
        const uid = this._uid();
        if (!uid) return;
        const category = (document.getElementById('forumMessageAdminCategory') || {}).value || 'official';
        const title = (document.getElementById('forumMessageAdminTitle') || {}).value || '';
        const content = (document.getElementById('forumMessageAdminContent') || {}).value || '';
        const link = (document.getElementById('forumMessageAdminLink') || {}).value || '';
        const replyable = !!(document.getElementById('forumMessageAdminReplyable') || {}).checked;
        const pinned = !!(document.getElementById('forumMessageAdminPinned') || {}).checked;
        const scopeVal = (document.getElementById('forumMessageAdminScope') || {}).value || 'all';
        const publishVal = (document.getElementById('forumMessageAdminPublishAt') || {}).value || '';
        if (!title.trim() || !content.trim()) { this.toast('请填写标题与内容', 'error'); return; }
        let targetScope = { type: 'all' };
        if (scopeVal === 'role-user') targetScope = { type: 'role', role: 'user' };
        if (scopeVal === 'role-admin') targetScope = { type: 'role', role: 'admin' };
        const publishAt = publishVal ? new Date(publishVal).getTime() : Date.now();
        try {
            await this._api('/admin/messages', {
                method: 'POST',
                body: { adminId: uid, category, title: title.trim(), content: content.trim(), link, replyable, pinned, targetScope, publishAt }
            });
            this.toast('消息已发布', 'success');
            document.getElementById('forumMessageAdminTitle').value = '';
            document.getElementById('forumMessageAdminContent').value = '';
            this.loadAdminMessages();
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    async toggleAdminMessagePin(id) {
        const uid = this._uid();
        const item = (this._adminMessages || []).find(m => m.id === id);
        if (!uid || !item) return;
        try {
            await this._api('/admin/messages/' + encodeURIComponent(id), {
                method: 'PUT',
                body: { adminId: uid, pinned: !item.pinned }
            });
            this.loadAdminMessages();
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    async recallAdminMessage(id) {
        const uid = this._uid();
        if (!uid) return;
        if (!window.confirm('撤回后用户侧将不再展示，确定吗？')) return;
        try {
            await this._api('/admin/messages/' + encodeURIComponent(id) + '?adminId=' + encodeURIComponent(uid), {
                method: 'DELETE'
            });
            this.toast('已撤回', 'success');
            this.loadAdminMessages();
        } catch (e) {
            this.toast(e.message, 'error');
        }
    },

    logoutFromForum() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('当前未登录', 'info');
            return;
        }
        this.closeSidebarDrawer();
        // 手机 / Toy 内原生 confirm 会被拦截，统一走站内确认弹层
        if (window.App && typeof window.App.confirmLogout === 'function') {
            window.App.confirmLogout();
            return;
        }
        if (!window.confirm('确定要退出登录吗？')) return;
        if (window.App && typeof window.App.logout === 'function') window.App.logout(true);
        else {
            window.UserManager.logout();
            this.exit();
        }
    },

    /* 分类标签高亮 */
    applyCategoryTab(tab) {
        if (!tab) return;
        const boardId = tab.dataset.boardId;
        const timeline = tab.dataset.timeline;

        if (timeline) {
            this.switchToTimeline(timeline);
            return;
        }
        if (!boardId) return;

        document.querySelectorAll('.forum-category-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        if (boardId === 'all') {
            this.currentBoardId = null;
            this.goHome();
        } else {
            this.goBoard(boardId, 1);
        }
    },

    setHomeSort(sort) {
        this._homeSort = sort || 'reply';
        this.renderHomeThreads();
    },

    renderHomeThreads() {
        // 置顶帖只在第一页展示，翻页后不再置顶
        const pinned = this.homePage === 1 ? (this._homePinned || []) : [];
        const recent = (this._homeRecent || []).slice();
        const sort = this._homeSort || 'reply';
        if (sort === 'new') {
            recent.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        } else if (sort === 'hot') {
            const score = (t) => (t.likeCount || 0) * 3 + (t.postCount || 0) * 2 + (t.views || 0) * 0.1;
            recent.sort((a, b) => score(b) - score(a));
        }

        this.threads = pinned.concat(recent);

        const homeList = document.getElementById('forumHomeThreads');
        if (homeList) {
            if (this.threads.length === 0) {
                homeList.innerHTML = '<div class="forum-empty">暂无帖子</div>';
            } else {
                homeList.innerHTML = this.threads.map(t => this.renderThreadCard(t)).join('');
                this.bindThreadCardClick(homeList);
            }
        }

        const total = typeof this._homeTotal === 'number' ? this._homeTotal : recent.length;
        const countEl = document.getElementById('forumMobileFilterCount');
        if (countEl) countEl.textContent = '共' + (total + pinned.length) + '篇';
        this.renderPager('forumHomePager', this.homePage, this._homePageSize || 6, total, (p) => this.goHomePage(p));
    },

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
        this._lastForumFocus = Date.now();
        // 已关闭的公告按 id 持久化，同一条不再出现
        if (!this._dismissedAnnouncements) this._loadDismissedAnnouncements();
        const app = document.getElementById('app');
        const forumApp = document.getElementById('forumApp');
        if (app) app.style.display = 'none';
        if (forumApp) forumApp.style.display = 'flex';
        if (this._syncHeaderH) this._syncHeaderH();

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
        if (forumApp) forumApp.classList.remove('forum-profile-mode', 'forum-thread-mode', 'forum-editor-mode');
        document.body.classList.remove('forum-profile-mode', 'forum-thread-mode', 'forum-editor-mode', 'forum-creating');
        this._chatUnread = 0;
        this._updateChatBadge();
        this.closeChatWidget();

        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('roomChange', { room: 'general', type: 'chat' });
        }
    },

    /* 论坛内聊天小窗：可拖动、可关闭 */
    initChatWidget() {
        if (this._chatWidgetBound) return;
        this._chatWidgetBound = true;

        const openBtn = document.getElementById('forumChatBtn');
        if (openBtn) {
            openBtn.addEventListener('click', () => {
                this.clearChatUnread();
                if (window.App && typeof window.App.navigateTo === 'function') {
                    window.App.navigateTo('chat', { room: 'general' });
                } else {
                    this.exit();
                }
            });
        }

        const widgetBtn = document.getElementById('forumChatWidgetBtn');
        if (widgetBtn) {
            widgetBtn.addEventListener('click', () => {
                // 拖动结束时不触发打开
                if (this._chatTriggerDragged) {
                    this._chatTriggerDragged = false;
                    return;
                }
                this.openChatWidget();
            });
            this._bindChatTriggerDrag(widgetBtn);
        }

        const closeBtn = document.getElementById('forumChatWidgetClose');
        if (closeBtn) closeBtn.addEventListener('click', () => this.closeChatWidget());

        const form = document.getElementById('forumChatWidgetForm');
        if (form) {
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                this.sendChatWidgetMessage();
            });
        }

        const head = document.getElementById('forumChatWidgetHead');
        if (head) this._bindChatWidgetDrag(head);

        // 表情面板
        const emojiBtn = document.getElementById('forumChatWidgetEmojiBtn');
        const emojiPanel = document.getElementById('forumChatWidgetEmojiPanel');
        if (emojiBtn && emojiPanel) {
            emojiBtn.addEventListener('click', () => {
                const show = emojiPanel.hidden;
                emojiPanel.hidden = !show;
                emojiBtn.classList.toggle('active', show);
                if (show) this._renderChatWidgetStickers('hl');
            });
            document.querySelectorAll('.forum-chat-widget-emoji-tab').forEach((tab) => {
                tab.addEventListener('click', () => {
                    document.querySelectorAll('.forum-chat-widget-emoji-tab').forEach((t) => {
                        t.classList.toggle('active', t === tab);
                    });
                    this._renderChatWidgetStickers(tab.dataset.emojiPack || 'hl');
                });
            });
        }

        // 图片 / 视频 / 附件
        const attachMap = [
            ['forumChatWidgetImageBtn', 'forumChatWidgetImageInput', 'image'],
            ['forumChatWidgetVideoBtn', 'forumChatWidgetVideoInput', 'video'],
            ['forumChatWidgetFileBtn', 'forumChatWidgetFileInput', 'file']
        ];
        attachMap.forEach(([btnId, inputId, kind]) => {
            const btn = document.getElementById(btnId);
            const input = document.getElementById(inputId);
            if (!btn || !input) return;
            btn.addEventListener('click', () => input.click());
            input.addEventListener('change', (event) => {
                this._sendChatWidgetAttachment(event.target.files && event.target.files[0], kind);
            });
        });

        // 缩放手柄 + 记忆尺寸
        const resizeHandle = document.getElementById('forumChatWidgetResize');
        if (resizeHandle) this._bindChatWidgetResize(resizeHandle);
        this._restoreChatWidgetSize();

        // 窗口尺寸变化时自动缩放，避免小窗超出屏幕
        if (!this._chatWidgetViewportBound) {
            this._chatWidgetViewportBound = true;
            window.addEventListener('resize', () => {
                if (this._chatWidgetOpen) this._clampChatWidget();
            });
        }

        // 窗口内滚动不穿透到论坛页面
        const messagesBox = document.getElementById('forumChatWidgetMessages');
        if (messagesBox) {
            messagesBox.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        }

        // 新消息/历史消息到达时刷新小窗
        if (window.WebSocketManager) {
            ['message', 'historyMessages', 'systemMessage'].forEach((ev) => {
                window.WebSocketManager.on(ev, () => {
                    if (this._chatWidgetOpen) this._scheduleChatWidgetRender();
                });
            });
            // 聊天室未读：论坛内收到他人新消息时在「聊天室 / 综合频道」按钮上显示红点
            window.WebSocketManager.on('message', (data) => this._handleChatUnread(data));
            // 服务端未读提醒：用户不在该聊天房间（论坛房间为 forum）时收不到 user_message，
            // 由服务端补发轻量 ping 计数
            window.WebSocketManager.on('chat_unread_ping', (data) => this._handleChatUnread(data));
        }
        this._updateChatBadge();
    },

    _handleChatUnread(data) {
        if (!data || !this.active) return;
        if (data.room === this.FORUM_ROOM_ID) return;
        if (data.type === 'system' || data.messageType === 'system') return;
        const uid = window.UserManager && window.UserManager.getCurrentUser()
            ? window.UserManager.getCurrentUser().id : null;
        const senderId = (data.sender && data.sender.id) || data.senderId;
        if (uid && senderId && String(senderId) === String(uid)) return;
        if (this._chatWidgetOpen) return; // 小窗开着说明正在看
        this._chatUnread = (this._chatUnread || 0) + 1;
        this._updateChatBadge();
    },

    _updateChatBadge() {
        const n = this._chatUnread || 0;
        const text = n > 99 ? '99+' : String(n);
        ['forumChatBadge', 'forumMobileChatBadge'].forEach((id) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.hidden = n <= 0;
            el.textContent = text;
        });
    },

    clearChatUnread() {
        if (!this._chatUnread) return;
        this._chatUnread = 0;
        this._updateChatBadge();
    },

    // 「综合频道」悬浮按钮：可拖动、位置记忆、边界限制
    _bindChatTriggerDrag(btn) {
        if (!btn || btn.dataset.dragBound === '1') return;
        btn.dataset.dragBound = '1';

        const KEY = 'forum_chat_trigger_pos';
        const apply = (left, top) => {
            btn.style.left = left + 'px';
            btn.style.top = top + 'px';
            btn.style.right = 'auto';
            btn.style.transform = 'none';
        };
        const clamp = (left, top) => {
            const w = btn.offsetWidth || 32;
            const h = btn.offsetHeight || 120;
            return [
                Math.min(Math.max(0, left), Math.max(0, window.innerWidth - w)),
                Math.min(Math.max(0, top), Math.max(0, window.innerHeight - h))
            ];
        };

        // 恢复上次位置；首次默认贴右侧垂直居中
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
        const rect = btn.getBoundingClientRect();
        const hasSaved = saved && Number.isFinite(saved.left) && Number.isFinite(saved.top);
        const init = hasSaved
            ? clamp(saved.left, saved.top)
            : clamp(window.innerWidth - rect.width, (window.innerHeight - rect.height) / 2);
        apply(init[0], init[1]);

        let dragging = false;
        let moved = false;
        let startX = 0, startY = 0, startL = 0, startT = 0;

        btn.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            const r = btn.getBoundingClientRect();
            dragging = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;
            startL = r.left;
            startT = r.top;
            btn.classList.add('dragging');
            try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        });

        btn.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
            moved = true;
            const pos = clamp(startL + dx, startT + dy);
            apply(pos[0], pos[1]);
        });

        const end = (e) => {
            if (!dragging) return;
            dragging = false;
            btn.classList.remove('dragging');
            try { btn.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
            if (moved) {
                this._chatTriggerDragged = true;
                setTimeout(() => { this._chatTriggerDragged = false; }, 300);
                try {
                    localStorage.setItem(KEY, JSON.stringify({
                        left: parseFloat(btn.style.left) || 0,
                        top: parseFloat(btn.style.top) || 0
                    }));
                } catch (err) { /* ignore */ }
            }
        };
        btn.addEventListener('pointerup', end);
        btn.addEventListener('pointercancel', end);

        window.addEventListener('resize', () => {
            const l = parseFloat(btn.style.left);
            const t = parseFloat(btn.style.top);
            if (!Number.isFinite(l) || !Number.isFinite(t)) return;
            const pos = clamp(l, t);
            apply(pos[0], pos[1]);
        });
    },

    openChatWidget() {
        // 手机端不提供聊天小窗
        if (window.innerWidth <= 768) return;
        const widget = document.getElementById('forumChatWidget');
        if (!widget) return;

        this._chatWidgetOpen = true;
        widget.hidden = false;
        widget.classList.add('open');
        this.clearChatUnread();
        const trigger = document.getElementById('forumChatWidgetBtn');
        if (trigger) trigger.hidden = true;
        this._applyChatWidgetGuestMode();
        this._positionChatWidget(widget);
        this._renderChatWidget();

        const input = document.getElementById('forumChatWidgetInput');
        const loggedIn = !!(window.UserManager && window.UserManager.getCurrentUser());
        if (input && loggedIn) setTimeout(() => input.focus(), 60);
    },

    // 游客可打开小窗只读围观：隐藏发送工具、禁用输入，登录后恢复
    _applyChatWidgetGuestMode() {
        const widget = document.getElementById('forumChatWidget');
        if (!widget) return;
        const loggedIn = !!(window.UserManager && window.UserManager.getCurrentUser());
        widget.classList.toggle('guest', !loggedIn);
        const input = document.getElementById('forumChatWidgetInput');
        if (input) {
            input.readOnly = !loggedIn;
            input.placeholder = loggedIn ? '说点什么...' : '游客围观中，登录后可发言';
        }
    },

    closeChatWidget() {
        const widget = document.getElementById('forumChatWidget');
        this._chatWidgetOpen = false;
        this._chatWidgetJoined = false;
        // 游客关闭小窗即退出围观房间，不再接收实时消息
        const loggedIn = !!(window.UserManager && window.UserManager.getCurrentUser());
        if (!loggedIn && window.WebSocketManager) {
            WebSocketManager.leaveRoom('general');
        }
        if (widget) {
            widget.classList.remove('open');
            widget.hidden = true;
        }
        const emojiPanel = document.getElementById('forumChatWidgetEmojiPanel');
        if (emojiPanel) emojiPanel.hidden = true;
        const emojiBtn = document.getElementById('forumChatWidgetEmojiBtn');
        if (emojiBtn) emojiBtn.classList.remove('active');
        const trigger = document.getElementById('forumChatWidgetBtn');
        if (trigger) trigger.hidden = false;
    },

    // 论坛房间没有聊天消息，小窗回落到综合聊天室（但不离开论坛房间，论坛要靠它接收实时更新）
    _chatWidgetRoom() {
        const cm = window.ChatManager;
        const room = (cm && cm.currentRoom) || 'general';
        const target = room !== this.FORUM_ROOM_ID ? room : 'general';
        // 每次打开确保已加入目标房间并拉取一次历史（游客首次打开必须 join 才能收到实时消息）
        if (!this._chatWidgetJoined && window.WebSocketManager) {
            this._chatWidgetJoined = true;
            const known = window.ChatManager && typeof window.ChatManager.getKnownHistorySummary === 'function'
                ? window.ChatManager.getKnownHistorySummary(target) : null;
            WebSocketManager.joinRoom(target, known);
            if (typeof WebSocketManager.sendGetHistory === 'function') {
                WebSocketManager.sendGetHistory(target, 100, known);
            }
        }
        return target;
    },

    _renderChatWidget() {
        const box = document.getElementById('forumChatWidgetMessages');
        if (!box || !window.ChatManager) return;

        const room = this._chatWidgetRoom();
        const messages = (ChatManager.getMessages(room) || []).slice(-100);
        box.innerHTML = '';

        if (!messages.length) {
            box.innerHTML = '<div class="forum-chat-widget-empty">还没有消息，来聊两句吧～</div>';
            return;
        }

        messages.forEach((msg) => ChatManager.renderMessage(msg, false, box));
        box.scrollTop = box.scrollHeight;
    },

    _scheduleChatWidgetRender() {
        if (this._chatWidgetRenderTimer) return;
        this._chatWidgetRenderTimer = setTimeout(() => {
            this._chatWidgetRenderTimer = null;
            if (this._chatWidgetOpen) this._renderChatWidget();
        }, 0);
    },

    sendChatWidgetMessage() {
        const input = document.getElementById('forumChatWidgetInput');
        if (!input) return;
        const currentUser = window.UserManager && window.UserManager.getCurrentUser();
        if (!currentUser) {
            this.toast('请先登录后再发送消息', 'error');
            return;
        }
        const text = (input.value || '').trim();
        if (!text) return;
        if (window.ChatManager) {
            const targetRoom = this._chatWidgetRoom();
            const prevRoom = ChatManager.currentRoom;
            // sendMessage 只认 currentRoom，发送时临时切到小窗房间再还原
            ChatManager.currentRoom = targetRoom;
            ChatManager.sendMessage(text);
            ChatManager.currentRoom = prevRoom;
            input.value = '';
            this._renderChatWidget();
        }
    },

    _sendChatWidgetAttachment(file, kind) {
        const inputIdMap = {
            image: 'forumChatWidgetImageInput',
            video: 'forumChatWidgetVideoInput',
            file: 'forumChatWidgetFileInput'
        };
        const fileInput = document.getElementById(inputIdMap[kind]);
        const reset = () => { if (fileInput) fileInput.value = ''; };
        if (!file) { reset(); return; }

        const canSend = (window.App && typeof App._canSendAttachment === 'function')
            ? App._canSendAttachment()
            : !!(window.WebSocketManager && WebSocketManager.isAuthenticated);
        if (!canSend) { reset(); return; }
        if (!window.ChatManager) { reset(); return; }

        const rules = {
            image: { mime: 'image/', max: 5 * 1024 * 1024, msg: '图片大小不能超过5MB！', tip: '请选择图片文件' },
            video: { mime: 'video/', max: 100 * 1024 * 1024, msg: '视频大小不能超过100MB！', tip: '请选择视频文件' },
            file: { mime: '', max: 100 * 1024 * 1024, msg: '文件大小不能超过100MB！', tip: '请选择文件' }
        };
        const rule = rules[kind] || rules.file;
        if (rule.mime && !file.type.startsWith(rule.mime)) {
            this.toast(rule.tip, 'error');
            reset();
            return;
        }
        if (file.size > rule.max) {
            this.toast(rule.msg, 'error');
            reset();
            return;
        }

        const progressText = kind === 'image' ? '上传图片中...' : kind === 'video' ? '上传视频中...' : '上传附件中...';
        if (window.ForumManager && typeof this.showUploadProgress === 'function') this.showUploadProgress(progressText);

        const reader = new FileReader();
        reader.onload = (event) => {
            if (typeof this.hideUploadProgress === 'function') this.hideUploadProgress();
            const targetRoom = this._chatWidgetRoom();
            const prevRoom = ChatManager.currentRoom;
            ChatManager.currentRoom = targetRoom;
            ChatManager.sendMessage(event.target.result, kind);
            ChatManager.currentRoom = prevRoom;
            reset();
            this._renderChatWidget();
        };
        reader.onerror = () => {
            if (typeof this.hideUploadProgress === 'function') this.hideUploadProgress();
            this.toast('文件读取失败', 'error');
            reset();
        };
        reader.readAsDataURL(file);
    },

    _renderChatWidgetStickers(packKey) {
        const grid = document.getElementById('forumChatWidgetStickerGrid');
        if (!grid || !window.EmojiSystem) return;
        if (grid.dataset.pack === packKey) return;
        grid.dataset.pack = packKey;
        EmojiSystem.renderStickerGrid(grid, (key) => this._insertChatWidgetEmoji(key), packKey);
    },

    _insertChatWidgetEmoji(key) {
        const input = document.getElementById('forumChatWidgetInput');
        if (!input) return;
        const token = '[' + key + ']';
        const start = input.selectionStart != null ? input.selectionStart : input.value.length;
        const end = input.selectionEnd != null ? input.selectionEnd : input.value.length;
        input.value = input.value.slice(0, start) + token + input.value.slice(end);
        const pos = start + token.length;
        input.focus();
        if (typeof input.setSelectionRange === 'function') input.setSelectionRange(pos, pos);
    },

    _bindChatWidgetResize(handle) {
        const widget = document.getElementById('forumChatWidget');
        if (!widget) return;

        let resizing = false;
        let startX = 0, startY = 0, startWidth = 0, startHeight = 0;

        const onMove = (event) => {
            if (!resizing) return;
            const maxWidth = Math.max(260, window.innerWidth - 16);
            const maxHeight = Math.max(300, window.innerHeight - 16);
            const width = Math.min(Math.max(startWidth + event.clientX - startX, 260), maxWidth);
            const height = Math.min(Math.max(startHeight + event.clientY - startY, 300), maxHeight);
            widget.style.width = width + 'px';
            widget.style.height = height + 'px';
            this._clampChatWidget();
        };

        const stop = () => {
            if (!resizing) return;
            resizing = false;
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('pointercancel', stop);
            try {
                localStorage.setItem('forumChatWidgetSize', JSON.stringify({
                    w: widget.offsetWidth,
                    h: widget.offsetHeight
                }));
            } catch (e) {}
        };

        handle.addEventListener('pointerdown', (event) => {
            if (window.innerWidth <= 768) return;
            const rect = widget.getBoundingClientRect();
            resizing = true;
            startX = event.clientX;
            startY = event.clientY;
            startWidth = rect.width;
            startHeight = rect.height;
            widget.style.left = rect.left + 'px';
            widget.style.top = rect.top + 'px';
            widget.style.right = 'auto';
            widget.style.bottom = 'auto';
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', stop);
            window.addEventListener('pointercancel', stop);
            event.preventDefault();
            event.stopPropagation();
        });
    },

    _restoreChatWidgetSize() {
        const widget = document.getElementById('forumChatWidget');
        if (!widget || window.innerWidth <= 768) return;
        try {
            const saved = JSON.parse(localStorage.getItem('forumChatWidgetSize') || 'null');
            if (saved && saved.w && saved.h) {
                widget.style.width = Math.min(Math.max(saved.w, 260), window.innerWidth - 16) + 'px';
                widget.style.height = Math.min(Math.max(saved.h, 300), window.innerHeight - 16) + 'px';
            }
        } catch (e) {}
    },

    _clampChatWidget() {
        const widget = document.getElementById('forumChatWidget');
        if (!widget) return;
        if (window.innerWidth <= 768) {
            widget.style.width = '';
            widget.style.height = '';
            return;
        }
        const rect = widget.getBoundingClientRect();
        const maxWidth = window.innerWidth - 8;
        const maxHeight = window.innerHeight - 8;
        const width = Math.min(rect.width, maxWidth);
        const height = Math.min(rect.height, maxHeight);
        if (rect.width > maxWidth) widget.style.width = width + 'px';
        if (rect.height > maxHeight) widget.style.height = height + 'px';
        const left = Math.min(Math.max(rect.left, 4), Math.max(4, window.innerWidth - width - 4));
        const top = Math.min(Math.max(rect.top, 4), Math.max(4, window.innerHeight - height - 4));
        widget.style.left = left + 'px';
        widget.style.top = top + 'px';
        widget.style.right = 'auto';
        widget.style.bottom = 'auto';
    },

    _positionChatWidget(widget) {
        const isMobile = window.innerWidth <= 768;
        if (isMobile) {
            widget.style.left = '';
            widget.style.top = '';
            widget.style.right = '12px';
            widget.style.bottom = '12px';
            return;
        }
        // 首次打开时放在右下角，之后保留用户拖动的位置
        if (this._chatWidgetPositioned) return;
        this._chatWidgetPositioned = true;
        const rect = widget.getBoundingClientRect();
        const width = rect.width || 340;
        const height = rect.height || 460;
        widget.style.left = Math.max(12, window.innerWidth - width - 24) + 'px';
        widget.style.top = Math.max(12, window.innerHeight - height - 24) + 'px';
        widget.style.right = 'auto';
        widget.style.bottom = 'auto';
    },

    _bindChatWidgetDrag(handle) {
        const widget = document.getElementById('forumChatWidget');
        if (!widget) return;

        let dragging = false;
        let startX = 0, startY = 0, startLeft = 0, startTop = 0;

        const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

        const onMove = (event) => {
            if (!dragging) return;
            const width = widget.offsetWidth;
            const height = widget.offsetHeight;
            const left = clamp(startLeft + event.clientX - startX, 4, window.innerWidth - width - 4);
            const top = clamp(startTop + event.clientY - startY, 4, window.innerHeight - height - 4);
            widget.style.left = left + 'px';
            widget.style.top = top + 'px';
            widget.style.right = 'auto';
            widget.style.bottom = 'auto';
        };

        const stop = () => {
            dragging = false;
            handle.classList.remove('dragging');
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('pointercancel', stop);
        };

        handle.addEventListener('pointerdown', (event) => {
            if (event.target.closest('.forum-chat-widget-close')) return;
            const rect = widget.getBoundingClientRect();
            dragging = true;
            startX = event.clientX;
            startY = event.clientY;
            startLeft = rect.left;
            startTop = rect.top;
            widget.style.left = rect.left + 'px';
            widget.style.top = rect.top + 'px';
            widget.style.right = 'auto';
            widget.style.bottom = 'auto';
            handle.classList.add('dragging');
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', stop);
            window.addEventListener('pointercancel', stop);
            event.preventDefault();
        });
    },

    updateUserInfo() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        const avatarEl = document.getElementById('forumUserAvatar');
        const nickEl = document.getElementById('forumUserNickname');
        const adminGroup = document.getElementById('forumSidebarAdminGroup');
        const logoutBtn = document.getElementById('forumLogoutBtn');
        const adminFab = document.getElementById('forumFeedbackAdminFab');
        const avatarUrl = window.UserManager.getAvatarUrl ? window.UserManager.getAvatarUrl(user?.avatar) : (user?.avatar || 'assets/images/avatar1.jpg');
        const nickname = user ? (user.nickname || user.username || '访客') : '登录';
        // 动态发布框头像跟随当前用户
        const composerAvatarEl = document.getElementById('timelineComposerAvatar');
        if (composerAvatarEl) composerAvatarEl.src = avatarUrl;
        // 未登录时用「登录」按钮替代头像区
        const userInfoEl = document.querySelector('.forum-user-info');
        const guestLoginBtn = document.getElementById('forumGuestLoginBtn');
        if (userInfoEl) userInfoEl.hidden = !user;
        if (guestLoginBtn) guestLoginBtn.hidden = !!user;
        if (user) {
            if (avatarEl) avatarEl.src = avatarUrl;
            if (nickEl) nickEl.textContent = nickname;
            if (adminGroup) adminGroup.hidden = !user.isAdmin;
            if (logoutBtn) logoutBtn.hidden = false;
            if (adminFab) adminFab.hidden = !user.isAdmin;
            this.refreshMessageBadge();
        } else {
            if (avatarEl) avatarEl.src = 'assets/images/avatar1.jpg';
            if (nickEl) nickEl.textContent = '登录';
            if (adminGroup) adminGroup.hidden = true;
            if (logoutBtn) logoutBtn.hidden = true;
            if (adminFab) adminFab.hidden = true;
            this._serverUnread = 0;
            this.updateMessageBadge();
        }
        this._applyChatWidgetGuestMode();
    },

    /* 视图切换 */
    showView(viewName) {
        this.currentView = viewName;
        document.querySelectorAll('.forum-view').forEach(v => v.classList.remove('active'));
        const view = document.getElementById('forumView' + viewName.charAt(0).toUpperCase() + viewName.slice(1));
        if (view) view.classList.add('active');

        // 个人主页全宽沉浸：隐藏应用左右侧栏与右侧站点栏
        const app = document.getElementById('forumApp');
        if (app) app.classList.toggle('forum-profile-mode', viewName === 'profile');
        document.body.classList.toggle('forum-profile-mode', viewName === 'profile');
        // 帖子页：隐藏右侧站点栏，给帖子内的左右信息栏让位
        if (app) app.classList.toggle('forum-thread-mode', viewName === 'thread');
        document.body.classList.toggle('forum-thread-mode', viewName === 'thread');
        // 发帖/创作：全屏沉浸，隐藏顶栏与底栏，仅保留编辑器返回键
        if (app) app.classList.toggle('forum-editor-mode', viewName === 'editor');
        document.body.classList.toggle('forum-editor-mode', viewName === 'editor');

        // 手机端底部导航高亮
        let mobileTab = ({ home: 'home', profile: 'me', editor: 'new' })[viewName] || 'home';
        if (viewName === 'board' && this.currentBoardId === 'tech_share') mobileTab = 'fan';
        document.querySelectorAll('#forumMobileTabbar .forum-mtab').forEach(b => {
            b.classList.toggle('active', b.dataset.tab === mobileTab);
        });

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
        this.homePage = 1;
        // 回到首页时排序恢复默认
        this._homeSort = 'reply';
        document.querySelectorAll('#forumMobileFilter .forum-mobile-filter-tab').forEach(b => {
            b.classList.toggle('active', b.dataset.sort === 'reply');
        });
        this.showView('home');
        this.updateBreadcrumb();
        this.syncCategoryTabs();
        this.loadHome(1);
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
        const boardMain = document.querySelector('.forum-main');
        if (boardMain) boardMain.scrollTop = 0;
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
        this.loadThread(threadId, page, true);
        const threadMain = document.querySelector('.forum-main');
        if (threadMain) threadMain.scrollTop = 0;

        if (window.PluginManager && window.PluginManager.API) {
            window.PluginManager.API.emit('forumThreadOpen', { threadId: threadId, page: page });
        }
    },

    // 用 TZ 号打开帖子（分享短链 #tz/xxx 走这里）
    goThreadByTz(tz, page = 1) {
        const id = this.idFromTz(tz);
        if (!id) {
            if (typeof this.toast === 'function') this.toast('TZ 号无效', 'error');
            return false;
        }
        this.goThread(id, page);
        return true;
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
        if (tabName === 'settings') {
            this.switchAccountNav('profile');
            return;
        }
        this.profileTab = tabName;

        const view = document.getElementById('forumViewProfile');
        if (view) {
            view.querySelectorAll('.forum-profile-tab').forEach(t => t.classList.remove('active'));
            const activeTab = view.querySelector(`.forum-profile-tab[data-profile-tab="${tabName}"]`);
            if (activeTab) activeTab.classList.add('active');
        }
        // 帖子标签始终落在「发帖」面板里
        this.switchAccountNav('home');

        // 用 replace 模式更新 URL，不新增历史条目
        if (!this._skipHistory && window.App && this.profileUserId) {
            window.App.navigateTo('forum', {
                view: 'profile',
                id: this.profileUserId,
                tab: tabName
            }, true);
        }
    },

    /* ===== 新版个人主页：概览 / 左导航 / B站认证 ===== */
    loadProfileOverview(identifier, attempt) {
        const id = identifier || this.profileUserId;
        const n = attempt || 0;
        if (!id) return;
        // 深链首屏路由可能早于 WebSocketManager 就绪，稍后重试
        if (!window.WebSocketManager) {
            if (n < 20) setTimeout(() => this.loadProfileOverview(id, n + 1), 250);
            return;
        }
        const payload = { type: 'get_profile_overview', data: { userId: id, timestamp: Date.now() } };
        if (typeof window.WebSocketManager.ensureSend === 'function') {
            window.WebSocketManager.ensureSend(payload);
        } else {
            window.WebSocketManager.send(payload);
        }
    },

    handleProfileOverview(data) {
        if (!data || !data.success) return;
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        const last = this._lastProfileUser;
        const candidates = [
            this.profileUserId,
            last && last.id,
            last && last.username,
            cur && cur.id
        ].filter(Boolean).map(String);
        const reqId = data.requestedId ? String(data.requestedId) : '';
        const sameRequest = reqId && this.profileUserId && reqId === String(this.profileUserId);
        if (!sameRequest && candidates.indexOf(String(data.userId)) === -1) return;

        this._profileOverview = data;
        this._profileReplies = Array.isArray(data.recentReplies) ? data.recentReplies : [];
        const isSelf = !!data.isSelf || !!(cur && String(cur.id) === String(data.userId));

        const setText = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(value);
        };
        const counts = data.counts || {};
        setText('profilePageLikes', counts.likes || 0);
        setText('profilePageFollowers', counts.followers || 0);
        setText('profilePagePoints', data.points || 0);
        setText('profilePageStreak', data.streak || 0);
        setText('navCountPosts', counts.posts || 0);
        setText('navCountReplies', counts.replies || 0);
        setText('navCountFavorites', counts.favorites || 0);
        setText('navCountFollowing', counts.following || 0);
        setText('navCountPostsChip', counts.posts || 0);
        setText('navCountRepliesChip', counts.replies || 0);
        setText('navCountFavoritesChip', counts.favorites || 0);
        setText('navCountFollowingChip', counts.following || 0);
        setText('profileInfoUsername', data.username || data.userId);
        setText('profileInfoJoined', this.formatTime(data.joinedAt) || '未知');
        setText('profileInfoRole', data.role || '普通用户');
        setText('profileInfoUserId', data.userId);
        setText('profileInfoEmail', data.email || (isSelf ? '未绑定' : '-'));
        setText('profilePointsBig', data.points || 0);
        setText('profilePointsStreak', (Number(data.streak) || 0) + '天连签');
        setText('profilePageLevel', 'Lv.' + (data.level || 1));
        setText('profilePageLevelChip', 'Lv.' + (data.level || 1));
        // 等级随资料一起刷新，资料卡头衔行同步显示最新等级
        if (this._lastProfileUser) this._lastProfileUser.level = data.level;
        if (isSelf && window.UserManager && UserManager.getCurrentUser()) {
            UserManager.getCurrentUser().level = data.level;
        }
        if (this._lastProfileUser) this.renderProfileInfoCard(this._lastProfileUser, isSelf);

        const upVerified = !!(data.bili && data.bili.upVerified);
        const official = data.official || { status: 'none' };
        const officialApproved = official.status === 'approved';
        const upChip = document.getElementById('profilePageUpChip');
        if (upChip) {
            upChip.hidden = !upVerified;
            if (data.bili && data.bili.uid) {
                upChip.href = 'https://space.bilibili.com/' + encodeURIComponent(data.bili.uid);
                upChip.target = '_blank';
                upChip.rel = 'noopener noreferrer';
            }
        }
        const officialChip = document.getElementById('profilePageOfficialChip');
        if (officialChip) {
            officialChip.hidden = !officialApproved;
            if (officialApproved) {
                const labelEl = document.getElementById('profilePageOfficialLabel');
                if (labelEl) labelEl.textContent = official.label || '官方认证';
                officialChip.title = `${official.label || '官方认证'} · ${official.siteName || ''}`.trim();
                if (official.siteUrl) {
                    officialChip.href = official.siteUrl;
                    officialChip.target = '_blank';
                    officialChip.rel = 'noopener noreferrer';
                }
            }
        }
        const verifyBadge = document.getElementById('profileAvatarVerifiedBadge');
        if (verifyBadge) {
            // 金色优先：官方认证（金）覆盖 B站UP认证（蓝）
            verifyBadge.hidden = !(officialApproved || upVerified);
            verifyBadge.classList.toggle('is-official', officialApproved);
            verifyBadge.title = officialApproved
                ? `${official.label || '官方认证'} · ${official.siteName || '小黑窝社区'}`
                : 'B站UP认证 · 小黑窝社区';
        }

        this._profileOverviewIsSelf = isSelf;
        this.applyProfileOwnership(isSelf);
        this.renderBiliSection(data.bili || { bound: false }, isSelf);
        this.renderOfficialVerify(official, isSelf);
        const verifiedTip = document.getElementById('profileVerifiedTip');
        if (verifiedTip) {
            const showTip = officialApproved || !!(data.bili && data.bili.bound && data.bili.upVerified);
            verifiedTip.hidden = !showTip;
            if (showTip) {
                verifiedTip.innerHTML = `<i class="fas fa-circle-check"></i> ${officialApproved ? '你已获得官方认证' : '你已获得 B站UP认证'}`;
            }
        }
        this.refreshToyBindStatus(isSelf);

        if (!isSelf && ['profile', 'security', 'verify'].indexOf(this._accountNav) !== -1) {
            this.switchAccountNav('home');
        } else {
            this.switchAccountNav(this._accountNav || 'home', { silent: true });
        }
    },

    applyProfileOwnership(isSelf) {
        const view = document.getElementById('forumViewProfile');
        if (!view) return;
        view.classList.toggle('forum-account-other', !isSelf);
        const editBtn = document.getElementById('profileEditBtn');
        if (editBtn) editBtn.hidden = !isSelf;
        const historyBtn = document.getElementById('profileHistoryBtn');
        if (historyBtn) historyBtn.hidden = !isSelf;
        const side = document.getElementById('profileAccountSide');
        if (side) side.hidden = false;
        const emailRow = document.getElementById('profileInfoEmailRow');
        if (emailRow) emailRow.hidden = !isSelf;
        const ledgerBtn = document.getElementById('profilePointsLedgerBtn');
        if (ledgerBtn) ledgerBtn.hidden = !isSelf;
        const divider = document.getElementById('profileNavDivider');
        if (divider) divider.hidden = !isSelf;
        const navTitle = document.getElementById('profileNavSettingsTitle');
        if (navTitle) navTitle.hidden = !isSelf;
        view.querySelectorAll('[data-account-nav="profile"],[data-account-nav="security"],[data-account-nav="verify"]').forEach((btn) => {
            btn.hidden = !isSelf;
        });
    },

    switchAccountNav(tab, opts) {
        tab = tab || 'home';
        const options = opts || {};
        if (tab === 'following') {
            if (!options.silent) this.showFollowingListModal();
            return;
        }
        this._accountNav = tab;
        const view = document.getElementById('forumViewProfile');
        if (view) {
            view.querySelectorAll('[data-account-nav]').forEach((btn) => {
                btn.classList.toggle('active', btn.dataset.accountNav === tab);
            });
        }

        const panelKey = (tab === 'profile' || tab === 'security' || tab === 'verify') ? tab : 'home';
        const panelId = 'profilePanel' + panelKey.charAt(0).toUpperCase() + panelKey.slice(1);
        ['profilePanelHome', 'profilePanelProfile', 'profilePanelSecurity', 'profilePanelVerify'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.toggle('hidden', id !== panelId);
        });

        // 「发帖 / 回帖 / 收藏」共用一个面板，切换内部内容
        const tabs = document.querySelector('#profilePanelHome .forum-profile-tabs');
        const toolbar = document.querySelector('#profilePanelHome .forum-profile-toolbar');
        const posts = document.getElementById('profilePagePostsList');
        const replies = document.getElementById('profileRepliesList');
        const title = document.getElementById('profilePostsTitle');
        const isPosts = tab === 'home';
        const isReplies = tab === 'replies';
        const isFavorites = tab === 'favorites';
        if (tabs) tabs.classList.toggle('hidden', !isPosts);
        if (toolbar) toolbar.classList.toggle('hidden', !isPosts);
        if (posts) posts.classList.toggle('hidden', !isPosts);
        if (title) title.textContent = isReplies ? '回帖' : (isFavorites ? '收藏' : '发布的帖子');
        if (replies) {
            replies.classList.toggle('hidden', !(isReplies || isFavorites));
            if (isFavorites) replies.innerHTML = '<div class="forum-empty">还没有收藏内容</div>';
            else if (isReplies) this.renderProfileReplies();
        }

        if (tab === 'profile') this.loadProfileSettings();
        if (tab === 'verify' && this._profileOverview) {
            this.renderBiliSection(this._profileOverview.bili || { bound: false }, !!this._profileOverview.isSelf);
        }
    },

    renderProfileReplies() {
        const list = document.getElementById('profileRepliesList');
        if (!list) return;
        const items = Array.isArray(this._profileReplies) ? this._profileReplies : [];
        if (!items.length) {
            list.innerHTML = '<div class="forum-empty">还没有回帖</div>';
            return;
        }
        list.innerHTML = items.map((r) => `
            <button type="button" class="forum-account-reply-item" data-thread-id="${this.escAttr(r.threadId)}">
                <span class="forum-account-reply-meta">
                    <i class="fas fa-comment-dots"></i>
                    评论于《<b>${this.esc(r.threadTitle || '帖子')}</b>》
                </span>
                <span class="forum-account-reply-snippet">${this.esc(r.content || '')}</span>
                <span class="forum-account-reply-time">${this.esc(this.formatTime(r.createdAt) || '')}</span>
            </button>
        `).join('');
    },

    openCheckinLog() {
        if (!window.UserManager || !window.UserManager.getCurrentUser()) {
            this.toast('请先登录', 'info');
            return;
        }
        if (window.WebSocketManager) {
            window.WebSocketManager.send({ type: 'get_checkin_log', data: { timestamp: Date.now() } });
        }
    },

    refreshToyBindStatus(isSelf) {
        const el = document.getElementById('profileToyBindStatus');
        if (!el) return;
        if (!isSelf) { el.textContent = '-'; return; }
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        const bound = !!(cur && (cur.toyOpenId || cur.toyBound || cur.isToyAccount));
        el.textContent = bound ? '已绑定' : '未绑定';
        el.classList.toggle('forum-account-safe-ok', bound);
    },

    renderBiliSection(bili, isSelf) {
        const boundEl = document.getElementById('profileBiliBound');
        const unboundEl = document.getElementById('profileBiliUnbound');
        const upCard = document.getElementById('profileUpCard');
        const tip = document.getElementById('profileVerifiedTip');
        if (!boundEl || !unboundEl) return;

        const bound = !!(bili && bili.bound);
        boundEl.hidden = !bound;
        unboundEl.hidden = bound;
        if (bound) {
            const avatar = this.escAttr(bili.avatar || 'assets/images/avatar1.jpg');
            boundEl.innerHTML = `
                <div class="forum-account-bili-row">
                    <img class="forum-account-bili-avatar" src="${avatar}" alt="" referrerpolicy="no-referrer" onerror="this.src='assets/images/avatar1.jpg'">
                    <div class="forum-account-bili-info">
                        <div class="forum-account-bili-name">
                            ${this.esc(bili.name || 'B站用户')}
                            ${bili.verified ? '<span class="forum-account-bili-verified"><i class="fas fa-circle-check"></i> 已验证</span>' : ''}
                        </div>
                        <div class="forum-account-bili-meta">UID ${this.esc(bili.uid)} · ${Number(bili.fans) || 0} 粉丝</div>
                    </div>
                    <div class="forum-account-bili-actions">
                        <a class="forum-account-outline-btn" href="https://space.bilibili.com/${encodeURIComponent(bili.uid)}" target="_blank" rel="noopener noreferrer">
                            <i class="fas fa-arrow-up-right-from-square"></i> 主页
                        </a>
                        ${isSelf ? '<button type="button" class="forum-account-danger-btn" id="profileBiliUnbindBtn"><i class="fas fa-link-slash"></i> 解绑</button>' : ''}
                    </div>
                </div>`;
            const unbindBtn = document.getElementById('profileBiliUnbindBtn');
            if (unbindBtn) unbindBtn.addEventListener('click', () => this.unbindBiliAccount());
        } else {
            boundEl.innerHTML = '';
        }
        if (upCard) upCard.hidden = !bound;
        if (tip) tip.hidden = !(bound && bili.upVerified);

        if (bound && isSelf) {
            const statusEl = document.getElementById('profileUpStatus');
            const applyBtn = document.getElementById('profileUpApplyBtn');
            if (statusEl && applyBtn) {
                if (bili.upVerified) {
                    statusEl.innerHTML = '<span class="forum-account-up-ok"><i class="fas fa-circle-check"></i> 已通过认证</span>';
                    applyBtn.hidden = true;
                } else {
                    statusEl.textContent = `当前：粉丝 ${Number(bili.fans) || 0} · 投稿 ${Number(bili.archiveCount) || 0} 个视频`;
                    applyBtn.hidden = false;
                    applyBtn.disabled = false;
                    applyBtn.innerHTML = '<i class="fas fa-paper-plane"></i> 申请认证';
                }
            }
        }
    },

    async bindBiliAccountFlow() {
        const uid = await this.showInputDialog({
            title: '绑定 B站账号',
            message: '请输入你的 B站 UID（个人空间地址中的数字）',
            placeholder: '例如 3546612500531513',
            confirmText: '获取验证码'
        });
        if (!uid || !uid.trim()) return;
        const clean = uid.trim();
        if (!/^\d{3,20}$/.test(clean)) {
            this.toast('UID 必须是纯数字', 'error');
            return;
        }
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({ type: 'start_bili_bind', data: { uid: clean, timestamp: Date.now() } });
    },

    handleBiliBindStarted(data) {
        if (!data) return;
        if (!data.success) {
            this.toast(data.message || '无法获取 B站 账号信息', 'error');
            return;
        }
        const modal = this.showListModal({
            title: '验证 B站 账号归属',
            subtitle: `${data.name || 'B站用户'} · UID ${data.uid} · ${Number(data.fans) || 0} 粉丝`
        });
        modal.render(`
            <div class="forum-account-bili-verify">
                <p>请把下面的验证码填写到你的 <b>B站个人签名</b> 中，保存后再点击「验证归属」。</p>
                <div class="forum-account-bili-code">${this.esc(data.code)}</div>
                <p class="forum-account-form-tip">验证码 10 分钟内有效，验证成功后可以删除签名中的验证码。</p>
                <button type="button" class="forum-btn forum-btn-primary" id="profileBiliVerifyBtn">
                    <i class="fas fa-shield-halved"></i> 验证归属
                </button>
            </div>
        `);
        const verifyBtn = document.getElementById('profileBiliVerifyBtn');
        if (verifyBtn) {
            verifyBtn.addEventListener('click', () => {
                if (!window.WebSocketManager) return;
                verifyBtn.disabled = true;
                verifyBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 验证中...';
                window.WebSocketManager.send({ type: 'verify_bili_bind', data: { timestamp: Date.now() } });
            });
        }
        this._biliVerifyModal = modal;
    },

    handleBiliBindResult(data) {
        if (!data) return;
        if (this._biliVerifyModal) {
            this._biliVerifyModal.close();
            this._biliVerifyModal = null;
        }
        this.toast(data.message || (data.success ? 'B站账号绑定成功' : '验证失败'), data.success ? 'success' : 'error');
        if (data.success) {
            this.loadProfileOverview();
            this.loadProfileSettings();
        }
    },

    handleBiliUnbindResult(data) {
        if (!data) return;
        this.toast(data.message || (data.success ? '已解绑' : '解绑失败'), data.success ? 'success' : 'error');
        if (data.success) this.loadProfileOverview();
    },

    async unbindBiliAccount() {
        const ok = await this.showConfirmDialog({
            title: '解绑 B站账号',
            message: '解绑后会同时失去 UP 认证资格，确定继续吗？',
            confirmText: '解绑',
            danger: true
        });
        if (!ok) return;
        if (window.WebSocketManager) {
            window.WebSocketManager.send({ type: 'unbind_bili', data: { timestamp: Date.now() } });
        }
    },

    applyBiliUp() {
        const btn = document.getElementById('profileUpApplyBtn');
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 申请中...';
        }
        if (window.WebSocketManager) {
            window.WebSocketManager.send({ type: 'apply_bili_up', data: { timestamp: Date.now() } });
        }
    },

    handleBiliUpResult(data) {
        if (!data) return;
        this.toast(data.message || (data.success ? '认证已通过' : '申请未通过'), data.success ? 'success' : 'error');
        if (data.success) {
            this.loadProfileOverview();
        } else {
            const btn = document.getElementById('profileUpApplyBtn');
            if (btn) {
                btn.disabled = false;
                btn.innerHTML = '<i class="fas fa-paper-plane"></i> 申请认证';
            }
        }
    },

    renderOfficialVerify(official, isSelf) {
        const statusEl = document.getElementById('profileOfficialStatus');
        const formEl = document.getElementById('profileOfficialForm');
        const codeBox = document.getElementById('officialCodeBox');
        const card = document.getElementById('profileOfficialCard');
        if (!statusEl || !formEl || !card) return;
        if (!isSelf) { card.hidden = true; return; }
        card.hidden = false;

        const status = official.status || 'none';
        const siteName = official.siteName || '';
        const role = official.role || '';
        const siteUrl = official.siteUrl || '';
        const siteLink = siteUrl
            ? `<a href="${this.escAttr(siteUrl)}" target="_blank" rel="noopener noreferrer">${this.esc(siteName || siteUrl)}</a>`
            : this.esc(siteName);

        if (status === 'approved') {
            statusEl.hidden = false;
            statusEl.className = 'forum-official-status is-approved';
            statusEl.innerHTML = `
                <span class="forum-official-badge-gold"><i class="fas fa-circle-check"></i> ${this.esc(official.label || '官方认证')}</span>
                <p class="forum-official-line">认证身份：${this.esc(role || '—')} · ${siteLink}</p>
                <p class="forum-official-line muted">认证时间：${this.esc(this.formatTime(official.reviewedAt) || '—')}</p>
            `;
            formEl.hidden = true;
            return;
        }

        if (status === 'pending') {
            statusEl.hidden = false;
            statusEl.className = 'forum-official-status is-pending';
            statusEl.innerHTML = `
                <p class="forum-official-line"><i class="fas fa-hourglass-half"></i> 审核中，请等待管理员核验</p>
                <p class="forum-official-line">站点：${siteLink} · 身份：${this.esc(role || '—')}</p>
                <p class="forum-official-line muted">提交时间：${this.esc(this.formatTime(official.appliedAt) || '—')}</p>
            `;
            formEl.hidden = true;
            return;
        }

        // none / draft / rejected：显示表单
        statusEl.hidden = status !== 'rejected';
        if (status === 'rejected') {
            statusEl.className = 'forum-official-status is-rejected';
            statusEl.innerHTML = `<p class="forum-official-line"><i class="fas fa-circle-xmark"></i> 上次申请被驳回：${this.esc(official.rejectReason || '未填写原因')}</p>`;
        }
        formEl.hidden = false;

        const nameEl = document.getElementById('officialSiteName');
        const roleEl = document.getElementById('officialRole');
        const urlEl = document.getElementById('officialSiteUrl');
        const proofEl = document.getElementById('officialProofUrl');
        if (nameEl && !nameEl.value) nameEl.value = siteName;
        if (roleEl && role && !roleEl.value) roleEl.value = role;
        if (urlEl && !urlEl.value) urlEl.value = siteUrl;
        if (proofEl) proofEl.value = official.proofUrl || '';

        const hasCode = !!(official.proofCode && (status === 'draft' || status === 'rejected'));
        if (codeBox) codeBox.hidden = !hasCode;
        const codeText = document.getElementById('officialCodeText');
        if (codeText && hasCode) codeText.textContent = official.proofCode;
    },

    startOfficialVerify() {
        const name = (document.getElementById('officialSiteName') || {}).value || '';
        const role = (document.getElementById('officialRole') || {}).value || '';
        const url = (document.getElementById('officialSiteUrl') || {}).value || '';
        if (name.trim().length < 2) { this.toast('请填写站点名称（至少2字）', 'error'); return; }
        if (!/^https?:\/\//i.test(url.trim())) { this.toast('站点网址需以 http:// 或 https:// 开头', 'error'); return; }
        const btn = document.getElementById('officialGenCodeBtn');
        if (btn) btn.disabled = true;
        window.WebSocketManager.send({
            type: 'start_official_verify',
            data: { siteName: name.trim(), role: role, siteUrl: url.trim(), timestamp: Date.now() }
        });
    },

    handleOfficialVerifyStarted(data) {
        const btn = document.getElementById('officialGenCodeBtn');
        if (btn) btn.disabled = false;
        if (!data) return;
        this.toast(data.message || (data.success ? '验证码已生成' : '生成失败'), data.success ? 'success' : 'error');
        if (!data.success) return;
        const codeBox = document.getElementById('officialCodeBox');
        if (codeBox) codeBox.hidden = false;
        const codeText = document.getElementById('officialCodeText');
        if (codeText && data.code) codeText.textContent = data.code;
        if (data.official) this.renderOfficialVerify(data.official, true);
    },

    submitOfficialVerify() {
        const proof = (document.getElementById('officialProofUrl') || {}).value || '';
        if (!/^https?:\/\//i.test(proof.trim())) { this.toast('请填写证明动态链接（http/https）', 'error'); return; }
        const btn = document.getElementById('officialSubmitBtn');
        if (btn) btn.disabled = true;
        window.WebSocketManager.send({
            type: 'submit_official_verify',
            data: { proofUrl: proof.trim(), timestamp: Date.now() }
        });
    },

    handleOfficialVerifySubmitted(data) {
        const btn = document.getElementById('officialSubmitBtn');
        if (btn) btn.disabled = false;
        if (!data) return;
        this.toast(data.message || (data.success ? '已提交审核' : '提交失败'), data.success ? 'success' : 'error');
        if (data.success && data.official) this.renderOfficialVerify(data.official, true);
    },

    handleOfficialVerifyResult(data) {
        if (!data) return;
        this.toast(data.official && data.official.status === 'approved'
            ? '官方认证已通过'
            : (data.official && data.official.status === 'rejected' ? '认证申请被驳回' : '认证状态已更新'),
            data.official && data.official.status === 'rejected' ? 'error' : 'success');
        if (this.currentView === 'profile' && this._profileOverviewIsSelf) {
            this.loadProfileOverview();
        }
    },

    loadAdminVerifyRequests() {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({ type: 'admin_get_verify_requests', data: { timestamp: Date.now() } });
    },

    renderAdminVerifyRequests(data) {
        const listEl = document.getElementById('forumAdminVerifyList');
        const pendingEl = document.getElementById('forumAdminVerifyPendingCount');
        if (!listEl) return;
        const pending = (data && data.pending) || [];
        const processed = (data && data.processed) || [];
        if (pendingEl) pendingEl.textContent = pending.length;

        const renderItem = (item, isPending) => {
            const siteLink = item.siteUrl
                ? `<a href="${this.escAttr(item.siteUrl)}" target="_blank" rel="noopener noreferrer">${this.esc(item.siteName || item.siteUrl)}</a>`
                : this.esc(item.siteName || '—');
            const proofLink = item.proofUrl
                ? `<a href="${this.escAttr(item.proofUrl)}" target="_blank" rel="noopener noreferrer"><i class="fas fa-external-link-alt"></i> 查看证明动态</a>`
                : '<span class="muted">未提供</span>';
            const statusTag = item.status === 'approved'
                ? `<span class="forum-verify-tag is-approved"><i class="fas fa-circle-check"></i> 已认证${item.label ? ' · ' + this.esc(item.label) : ''}</span>`
                : (item.status === 'rejected'
                    ? '<span class="forum-verify-tag is-rejected"><i class="fas fa-circle-xmark"></i> 已驳回</span>'
                    : (item.status === 'revoked'
                        ? '<span class="forum-verify-tag is-rejected"><i class="fas fa-ban"></i> 已撤回</span>'
                        : ''));
            return `
                <div class="forum-admin-item forum-verify-item" data-verify-user="${this.escAttr(item.userId)}">
                    <div class="forum-admin-item-header">
                        <div class="forum-admin-item-title">${this.esc(item.nickname || item.username)} <span class="forum-verify-username">@${this.esc(item.username)}</span></div>
                        <div class="forum-admin-item-badges">${statusTag}</div>
                    </div>
                    <div class="forum-verify-meta">
                        <span><i class="fas fa-sitemap"></i> ${siteLink}</span>
                        <span><i class="fas fa-user-shield"></i> ${this.esc(item.role || '—')}</span>
                        <span><i class="far fa-clock"></i> ${this.esc(this.formatTime(item.submittedAt) || '—')}</span>
                        <span>${proofLink}</span>
                        ${item.proofCode ? `<span class="forum-verify-code">验证码 ${this.esc(item.proofCode)}</span>` : ''}
                    </div>
                    ${item.rejectReason ? `<div class="forum-verify-reason">驳回原因：${this.esc(item.rejectReason)}</div>` : ''}
                    ${isPending ? `
                        <div class="forum-verify-actions">
                            <input type="text" class="forum-input forum-verify-label" maxlength="12" placeholder="认证标签，如：某某站站长">
                            <button type="button" class="forum-btn forum-btn-primary forum-btn-sm" data-verify-action="approve" data-user-id="${this.escAttr(item.userId)}">通过</button>
                            <button type="button" class="forum-btn forum-btn-ghost forum-btn-sm" data-verify-action="reject" data-user-id="${this.escAttr(item.userId)}">驳回</button>
                        </div>
                    ` : (item.status === 'approved' ? `
                        <div class="forum-verify-actions">
                            <button type="button" class="forum-btn forum-btn-danger forum-btn-sm" data-verify-action="revoke" data-user-id="${this.escAttr(item.userId)}">撤回认证</button>
                        </div>
                    ` : '')}
                </div>
            `;
        };

        listEl.innerHTML = pending.length
            ? pending.map(item => renderItem(item, true)).join('')
            : '<div class="forum-empty">暂无待审核的认证申请</div>'
              + (processed.length ? `<div class="forum-verify-processed-title">最近处理</div>${processed.slice(0, 20).map(item => renderItem(item, false)).join('')}` : '');
    },

    reviewOfficialVerify(userId, action) {
        if (!userId || !action) return;
        const row = document.querySelector(`.forum-verify-item[data-verify-user="${userId}"]`);
        const labelInput = row ? row.querySelector('.forum-verify-label') : null;
        const payload = { userId: userId, action: action, timestamp: Date.now() };
        if (action === 'approve') {
            const label = labelInput ? labelInput.value.trim() : '';
            if (!label) { this.toast('请填写认证标签（最多12字）', 'error'); return; }
            payload.label = label;
        } else if (action === 'reject') {
            const reason = window.prompt('请输入驳回原因', '证明动态未找到验证码');
            if (!reason || !reason.trim()) return;
            payload.reason = reason.trim();
        } else if (action === 'revoke') {
            if (!window.confirm('确定撤回该用户的官方认证？')) return;
        }
        window.WebSocketManager.send({ type: 'admin_review_verify', data: payload });
    },

    findVerifyUser() {
        const input = document.getElementById('forumVerifySearchInput');
        const identifier = input ? input.value.trim() : '';
        if (!identifier) { this.toast('请输入用户名或昵称', 'error'); return; }
        const btn = document.getElementById('forumVerifySearchBtn');
        if (btn) btn.disabled = true;
        window.WebSocketManager.send({
            type: 'admin_find_verify_user',
            data: { identifier: identifier, timestamp: Date.now() }
        });
    },

    renderVerifyUserResult(data) {
        const btn = document.getElementById('forumVerifySearchBtn');
        if (btn) btn.disabled = false;
        const box = document.getElementById('forumVerifySearchResult');
        if (!box) return;
        box.hidden = false;
        if (!data || !data.success || !data.user) {
            box.innerHTML = `<div class="forum-empty">${this.esc((data && data.message) || '未找到该用户')}</div>`;
            return;
        }
        const u = data.user;
        const statusMap = { none: '未认证', pending: '审核中', approved: '已认证', rejected: '已驳回', revoked: '已撤回', draft: '待提交' };
        const statusText = statusMap[u.status] || '未认证';
        const isApproved = u.status === 'approved';
        box.innerHTML = `
            <div class="forum-verify-grant-user">
                <span class="forum-avatar-wrap">
                    <img src="${this.escAttr(this.getAvatarUrl(u.avatar))}" alt="头像" onerror="this.src='assets/images/avatar1.jpg'">
                </span>
                <div class="forum-verify-grant-info">
                    <strong>${this.esc(u.nickname || u.username)}</strong>
                    <p>@${this.esc(u.username)} · <span class="forum-verify-grant-status">${this.esc(statusText)}</span>
                        ${isApproved && u.label ? `· ${this.esc(u.label)}` : ''}</p>
                </div>
            </div>
            <div class="forum-verify-grant-fields">
                <input type="text" id="forumGrantLabel" class="forum-input" maxlength="12"
                    placeholder="认证标签，如：某某站站长" value="${this.escAttr(u.label || '')}">
                <input type="text" id="forumGrantSite" class="forum-input" maxlength="40"
                    placeholder="站点名称（可选）" value="${this.escAttr(u.siteName || '')}">
                <button type="button" class="forum-btn forum-btn-primary forum-btn-sm" id="forumGrantBtn" data-user-id="${this.escAttr(u.userId)}">
                    <i class="fas fa-circle-check"></i> ${isApproved ? '更新认证' : '授予认证'}
                </button>
            </div>
        `;
    },

    grantVerify(userId) {
        if (!userId) return;
        const labelEl = document.getElementById('forumGrantLabel');
        const siteEl = document.getElementById('forumGrantSite');
        const label = labelEl ? labelEl.value.trim() : '';
        if (!label) { this.toast('请填写认证标签（最多12字）', 'error'); return; }
        const btn = document.getElementById('forumGrantBtn');
        if (btn) btn.disabled = true;
        window.WebSocketManager.send({
            type: 'admin_grant_verify',
            data: {
                userId: userId,
                label: label,
                siteName: siteEl ? siteEl.value.trim() : '',
                timestamp: Date.now()
            }
        });
    },

    changePasswordFromProfile() {
        const oldEl = document.getElementById('profileOldPassword');
        const newEl = document.getElementById('profileNewPassword');
        const oldPassword = oldEl ? oldEl.value : '';
        const newPassword = newEl ? newEl.value : '';
        if (!newPassword || newPassword.length < 6) {
            this.toast('新密码至少需要 6 位', 'error');
            return;
        }
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'change_password',
            data: { oldPassword: oldPassword, newPassword: newPassword }
        });
    },

    handleProfilePasswordChanged(data) {
        if (!data) return;
        if (data.success) {
            const oldEl = document.getElementById('profileOldPassword');
            const newEl = document.getElementById('profileNewPassword');
            if (oldEl) oldEl.value = '';
            if (newEl) newEl.value = '';
            this.toast(data.message || '密码已更新', 'success');
        } else {
            this.toast(data.message || '修改密码失败', 'error');
        }
    },

    goProfile(identifier) {
        // 记录来源视图，供个人主页返回键使用
        if (this.currentView && this.currentView !== 'profile') {
            this._profileBackTarget = {
                view: this.currentView,
                threadId: this.currentThreadId,
                boardId: this.currentBoardId,
                page: this.currentView === 'thread' ? this.threadPage : (this.currentView === 'board' ? this.boardPage : 1)
            };
        }
        const cur = window.UserManager && window.UserManager.getCurrentUser();
        if (!identifier) {
            if (!cur) {
                // 未登录点击头像/昵称：打开登录界面（不跳转聊天室）
                if (window.App && typeof window.App.showLoginView === 'function') {
                    window.App.showLoginView({ tab: 'login' });
                } else {
                    this.toast('请先登录', 'error');
                }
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
        this._profileOverview = null;
        this._profileReplies = [];
        this._accountNav = 'home';
        this.showView('profile');
        this.updateBreadcrumb();
        this.switchAccountNav('home');
        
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
        this.loadProfileOverview(identifier);
        
        if (this._profileLoadTimer) clearTimeout(this._profileLoadTimer);
        this._profileLoadTimer = setTimeout(() => {
            // 兜底再拉一次概览：首屏连接/登录态未就绪时这次会补上
            this.loadProfileOverview(identifier);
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

    goProfileBack() {
        const target = this._profileBackTarget;
        this._profileBackTarget = null;
        if (target && target.view && target.view !== 'profile') {
            if (target.view === 'thread' && target.threadId) return this.goThread(target.threadId, target.page || 1);
            if (target.view === 'board' && target.boardId) return this.goBoard(target.boardId, target.page || 1);
            if (target.view === 'search') return this.goSearch(this.currentKeyword, 1);
            if (target.view === 'messages') return this.goMessages();
        }
        this.goHome();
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
        const navFollowingEl = document.getElementById('navCountFollowing');
        if (followingEl && typeof data.followingCount === 'number') followingEl.textContent = data.followingCount;
        if (navFollowingEl && typeof data.followingCount === 'number') navFollowingEl.textContent = data.followingCount;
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
            if (user.title && user.title !== '插件达人') {
                const badge = document.createElement('span');
                badge.id = 'privateChatTitleBadge';
                badge.className = 'user-title-badge';
                badge.dataset.badgeUserId = user.id || user.username || '';
                badge.dataset.level = Number(user.level) || 0;
                badge.textContent = (badge.dataset.level ? 'LV' + badge.dataset.level + ' ' : '') + user.title;
                Utils.applyTitleBadgeColor(badge, user.titleColor);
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
                    <img src="${this.escAttr(avatarUrl)}" alt="头像" class="forum-user-list-avatar" onerror="this.src='assets/images/avatar1.jpg'">
                    <div class="forum-user-list-info">
                        <div class="forum-user-list-name">
                            ${this.esc(u.nickname || u.username || '匿名')}${Utils.renderUserBadges(u)}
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
        if (nameEl && user.title && user.title !== '插件达人') {
            const badge = document.createElement('span');
            badge.id = 'profileTitleBadge';
            badge.className = 'user-title-badge';
            badge.dataset.badgeUserId = user.id || user.username || '';
            badge.dataset.level = Number(user.level) || 0;
            badge.textContent = (badge.dataset.level ? 'LV' + badge.dataset.level + ' ' : '') + user.title;
            Utils.applyTitleBadgeColor(badge, user.titleColor);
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
            if (el.dataset.inlineEditBound === '1') return;
            el.dataset.inlineEditBound = '1';
            el.addEventListener('click', (e) => {
                // 编辑框内的输入框/确认/取消按钮不触发再次进入编辑
                if (e.target.closest && e.target.closest('.forum-profile-edit-container')) return;
                this.startInlineEdit(el);
            });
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
        
        confirmBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleConfirm();
        });
        cancelBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleCancel();
        });
        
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
                    <span class="forum-info-card-value">${Utils.renderUserBadges(user, 'margin-left:0') || '无'}</span>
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
            // 左栏导航：发帖 / 回帖 / 收藏 / 关注 / 设置
            const navBtn = e.target.closest('[data-account-nav]');
            if (navBtn) {
                const nav = navBtn.dataset.accountNav;
                if (nav === 'following') this.showFollowingListModal();
                else this.switchAccountNav(nav);
                return;
            }
            // 回帖条目跳转到原帖
            const replyItem = e.target.closest('.forum-account-reply-item');
            if (replyItem) {
                const tid = parseInt(replyItem.dataset.threadId, 10);
                if (tid) this.goThread(tid, 1);
                return;
            }
            // 编辑资料
            if (e.target.closest('#profileEditBtn')) {
                this.switchAccountNav('profile');
                return;
            }
            // 签到流水
            if (e.target.closest('#profileHistoryBtn') || e.target.closest('#profilePointsLedgerBtn')) {
                this.openCheckinLog();
                return;
            }
            // B站绑定 / UP认证 / 修改密码
            if (e.target.closest('#profileBiliBindBtn')) {
                this.bindBiliAccountFlow();
                return;
            }
            if (e.target.closest('#profileUpApplyBtn')) {
                this.applyBiliUp();
                return;
            }
            // 官方认证：生成验证码 / 复制 / 提交
            if (e.target.closest('#officialGenCodeBtn')) {
                this.startOfficialVerify();
                return;
            }
            if (e.target.closest('#officialCopyCodeBtn')) {
                const codeEl = document.getElementById('officialCodeText');
                const code = codeEl ? codeEl.textContent.trim() : '';
                if (!code) return;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(code).then(
                        () => this.toast('验证码已复制', 'success'),
                        () => this.toast('复制失败，请手动选择', 'error')
                    );
                } else {
                    this.toast('请手动复制验证码', 'error');
                }
                return;
            }
            if (e.target.closest('#officialSubmitBtn')) {
                this.submitOfficialVerify();
                return;
            }
            if (e.target.closest('#profileChangePasswordBtn')) {
                this.changePasswordFromProfile();
                return;
            }
            // 卡片折叠
            const collapseHead = e.target.closest('[data-collapse]');
            if (collapseHead) {
                const card = collapseHead.closest('.forum-account-card');
                const body = card && card.querySelector('.forum-account-card-body');
                if (body) {
                    body.hidden = !body.hidden;
                    collapseHead.classList.toggle('collapsed', body.hidden);
                }
                return;
            }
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

            // 更多按钮
            const menuBtn = e.target.closest('.forum-profile-menu-btn') || e.target.closest('#profileMoreMenuBtn');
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
                    this.switchAccountNav('profile');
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
                this.openReportDialog({ targetType: 'user', targetId: targetId, snippet: '举报用户：' + displayName });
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

    /* 后台发布通道：公告（显示在论坛首页标题下、帖子列表上） */
    sendAdminAnnouncement() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user || !user.isAdmin) {
            this.toast('无权限：仅管理员可操作', 'error');
            return;
        }
        const ta = document.getElementById('forumAdminAnnounceContent');
        const content = (ta && ta.value || '').trim();
        if (!content) {
            this.toast('公告内容不能为空', 'error');
            return;
        }
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'admin_send_announcement',
            // 论坛公告发到论坛房间，只会在论坛首页显示
            data: { content: content, target: 'room', roomId: 'forum', timestamp: Date.now() }
        });
    },

    /* 后台发布通道：历史公告列表与删除 */
    loadAdminAnnouncements() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user || !user.isAdmin || !window.WebSocketManager) return;
        // 只取论坛房间（forum）的公告
        window.WebSocketManager.send({ type: 'admin_get_announcements', data: { scope: 'forum', timestamp: Date.now() } });
    },

    /* 后台友链审核 */
    loadAdminFriendLinks() {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({ type: 'admin_get_friend_links', data: { timestamp: Date.now() } });
    },

    renderAdminFriendLinks(data) {
        if (data && data.success === false) {
            this.toast(data.message || '加载失败', 'error');
            return;
        }
        const list = Array.isArray(data && data.links) ? data.links : [];
        const box = document.getElementById('forumAdminLinkList');
        const pendingEl = document.getElementById('forumAdminLinkPendingCount');
        const totalEl = document.getElementById('forumAdminLinkTotalCount');
        const pendingCount = list.filter(l => l.status === 'pending').length;
        if (pendingEl) pendingEl.textContent = pendingCount;
        if (totalEl) totalEl.textContent = list.length;
        if (!box) return;
        if (list.length === 0) {
            box.innerHTML = '<div class="forum-empty">暂无友链申请</div>';
            return;
        }
        const statusText = { pending: '待审核', approved: '已通过', rejected: '已拒绝' };
        box.innerHTML = list.map(l => {
            const st = statusText[l.status] || l.status;
            const actions = l.status === 'pending'
                ? `<button type="button" class="forum-btn forum-btn-primary forum-btn-sm" data-link-action="approve" data-link-id="${this.escAttr(l.id)}">通过</button>
                   <button type="button" class="forum-btn forum-btn-ghost forum-btn-sm" data-link-action="reject" data-link-id="${this.escAttr(l.id)}">拒绝</button>`
                : `<button type="button" class="forum-btn forum-btn-ghost forum-btn-sm" data-link-action="reject" data-link-id="${this.escAttr(l.id)}">下线</button>`;
            return `<div class="forum-admin-link-item ${this.escAttr(l.status || '')}">
                <div class="forum-admin-link-main">
                    <div class="forum-admin-link-title">
                        ${this._linkLogoHtml(l)}
                        <span class="forum-admin-link-name">${this.escAttr(l.name || '')}</span>
                        <span class="forum-admin-link-status ${this.escAttr(l.status || '')}">${st}</span>
                    </div>
                    <a class="forum-admin-link-url" href="${this.escAttr(l.url || '#')}" target="_blank" rel="noopener noreferrer nofollow">${this.escAttr(l.url || '')}</a>
                    <div class="forum-admin-link-meta">${this.escAttr(l.applicantName || '')}${l.desc ? ' · ' + this.escAttr(l.desc) : ''}</div>
                </div>
                <div class="forum-admin-link-actions">
                    ${actions}
                    <button type="button" class="forum-btn forum-btn-danger forum-btn-sm" data-link-action="delete" data-link-id="${this.escAttr(l.id)}">删除</button>
                </div>
            </div>`;
        }).join('');
    },

    /* 后台站点运营：数据看板 + 模块/签到规则/关于本站配置 */
    loadAdminSiteOps() {
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({ type: 'admin_get_site_config', data: { timestamp: Date.now() } });
    },

    renderAdminSiteOps(data) {
        if (!data) return;
        if (data.success === false) {
            this.toast(data.message || '加载失败', 'error');
            return;
        }
        const st = data.stats || {};
        const cfg = data.config || {};
        const about = cfg.about || {};
        const mods = cfg.modules || {};
        const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
        const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
        const setChecked = (id, v) => { const el = document.getElementById(id); if (el) el.checked = !!v; };

        setText('siteOpsUsers', Number(st.users) || 0);
        setText('siteOpsUsersSub', `今日 +${Number(st.usersToday) || 0} · 本周 +${Number(st.usersWeek) || 0}`);
        setText('siteOpsThreads', Number(st.threads) || 0);
        setText('siteOpsThreadsSub', `今日 +${Number(st.threadsToday) || 0} · 本周 +${Number(st.threadsWeek) || 0}`);
        setText('siteOpsPosts', Number(st.posts) || 0);
        setText('siteOpsPostsSub', `今日 +${Number(st.postsToday) || 0} · 本周 +${Number(st.postsWeek) || 0}`);
        setText('siteOpsOnline', `${Number(st.online) || 0} / ${Number(st.onlinePeak) || 0}`);
        setText('siteOpsLinksSub', `友链待审 ${Number(st.links && st.links.pending) || 0} · 已通过 ${Number(st.links && st.links.approved) || 0}`);

        setChecked('siteOpsModCheckin', mods.checkin !== false);
        setChecked('siteOpsModActiveMembers', mods.activeMembers !== false);
        setChecked('siteOpsModFriendLinks', mods.friendLinks !== false);

        const layout = data.checkinRules || {};
        setChecked('siteOpsCheckinEnabled', layout.enabled !== false);
        setVal('siteOpsBasePoints', layout.basePoints !== undefined ? layout.basePoints : 3);
        setVal('siteOpsStreakBonus', layout.streakBonus !== undefined ? layout.streakBonus : 1);
        setVal('siteOpsMaxStreakBonus', layout.maxStreakBonus !== undefined ? layout.maxStreakBonus : 10);

        setVal('siteOpsAboutTitle', about.title || '');
        setVal('siteOpsAboutDesc', about.desc || '');
        setVal('siteOpsDocsUrl', about.docsUrl || '');
        setVal('siteOpsDocsLabel', about.docsLabel || '');
    },

    saveAdminSiteOps() {
        if (!window.WebSocketManager) return;
        const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
        const checked = (id) => { const el = document.getElementById(id); return el ? !!el.checked : false; };
        window.WebSocketManager.send({
            type: 'admin_save_site_config',
            data: {
                modules: {
                    checkin: checked('siteOpsModCheckin'),
                    activeMembers: checked('siteOpsModActiveMembers'),
                    friendLinks: checked('siteOpsModFriendLinks')
                },
                checkinRules: {
                    enabled: checked('siteOpsCheckinEnabled'),
                    basePoints: Number(val('siteOpsBasePoints')) || 0,
                    streakBonus: Number(val('siteOpsStreakBonus')) || 0,
                    maxStreakBonus: Number(val('siteOpsMaxStreakBonus')) || 0
                },
                about: {
                    title: val('siteOpsAboutTitle'),
                    desc: val('siteOpsAboutDesc'),
                    docsUrl: val('siteOpsDocsUrl'),
                    docsLabel: val('siteOpsDocsLabel')
                },
                timestamp: Date.now()
            }
        });
    },

    renderAdminAnnouncements(list) {        const box = document.getElementById('forumAdminAnnounceList');
        if (!box) return;
        if (!Array.isArray(list) || list.length === 0) {
            box.innerHTML = '<div class="forum-empty">暂无历史公告</div>';
            return;
        }
        box.innerHTML = '';
        list.forEach(a => {
            const row = document.createElement('div');
            row.className = 'forum-admin-announce-item';

            const main = document.createElement('div');
            main.className = 'forum-admin-announce-main';

            const content = document.createElement('div');
            content.className = 'forum-admin-announce-content';
            content.textContent = a.content || '';
            content.title = a.content || '';

            const meta = document.createElement('div');
            meta.className = 'forum-admin-announce-meta';
            const time = a.timestamp ? this.formatTime(a.timestamp) : '';
            meta.textContent = `${a.sender || '管理员'}${time ? ' · ' + time : ''}`;

            main.appendChild(content);
            main.appendChild(meta);

            const del = document.createElement('button');
            del.type = 'button';
            del.className = 'forum-btn forum-btn-danger forum-btn-sm forum-admin-announce-del';
            del.innerHTML = '<i class="fas fa-trash"></i> 删除';
            del.addEventListener('click', () => {
                if (!confirm('确定删除这条公告吗？')) return;
                // 走 ensureSend：连接重建中也会补发，避免“点了删除没反应”
                if (window.WebSocketManager.adminDeleteAnnouncement) {
                    window.WebSocketManager.adminDeleteAnnouncement(a.id);
                } else {
                    window.WebSocketManager.send({
                        type: 'admin_delete_announcement',
                        data: { id: a.id, timestamp: Date.now() }
                    });
                }
            });

            row.appendChild(main);
            row.appendChild(del);
            box.appendChild(row);
        });
    },

    /* 后台发布通道：更新日志（侧栏「更新日志」面板实时更新） */
    sendAdminChangelog() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user || !user.isAdmin) {
            this.toast('无权限：仅管理员可操作', 'error');
            return;
        }
        const versionEl = document.getElementById('forumAdminChangelogVersion');
        const itemsEl = document.getElementById('forumAdminChangelogItems');
        const version = (versionEl && versionEl.value || '').trim();
        const items = (itemsEl && itemsEl.value || '').split('\n').map(t => t.trim()).filter(t => t.length > 0);
        if (!version) {
            this.toast('请填写版本号', 'error');
            return;
        }
        if (items.length === 0) {
            this.toast('请填写更新内容（每行一条）', 'error');
            return;
        }
        if (!window.WebSocketManager) return;
        window.WebSocketManager.send({
            type: 'admin_send_changelog',
            data: { version: version, items: items, timestamp: Date.now() }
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
            // 传入的板块 id 不存在时会清空 value，兜底选中首个有效板块
            if (!select.value && select.options.length) select.selectedIndex = 0;
        }
        
        const title = document.getElementById('forumEditorTitle');
        const content = document.getElementById('forumEditorContent');
        const count = document.getElementById('forumEditorCount');
        const titleCount = document.getElementById('forumEditorTitleCount');
        if (title) title.value = this._pendingEditorTitle || '';
        if (content) content.innerHTML = '';
        if (count) count.textContent = '0';
        if (titleCount) titleCount.textContent = String(title ? title.value.length : 0);
        this._pendingEditorTitle = '';

        // 重置编辑器状态（预览 / 全屏 / 光标缓存）
        this._editorPreviewing = false;
        this._editorRange = null;
        const preview = document.getElementById('forumEditorPreview');
        if (preview) { preview.hidden = true; preview.innerHTML = ''; }
        const previewBtn = document.getElementById('forumEditorPreviewBtn');
        if (previewBtn) {
            previewBtn.classList.remove('on');
            const sp = previewBtn.querySelector('span');
            if (sp) sp.textContent = '预览';
        }
        const shell = document.querySelector('.forum-editor-shell');
        if (shell) shell.classList.remove('fullscreen');
        const fullBtn = document.getElementById('forumEditorFullBtn');
        if (fullBtn) fullBtn.classList.remove('on');

        // 默认回到「帖子」分区，并重置创作表单
        this.setEditorMode('post');
        this.setCreateType('art');
        this.resetComicForm();

        setTimeout(() => { if (title) title.focus(); }, 50);
    },

    // 编辑自己发布的主题帖：复用发帖编辑器
    openEditThread(threadId) {
        const thread = this._threadDetailData;
        if (!thread || String(thread.id) !== String(threadId)) {
            this.toast('帖子数据未加载，请稍后重试', 'error');
            return;
        }
        this._editingThreadId = threadId;
        const prevSkip = this._skipHistory;
        this._skipHistory = true;
        this.openEditor(thread.board && thread.board.id ? thread.board.id : (thread.boardId || this.currentBoardId));
        this._skipHistory = prevSkip;
        const title = document.getElementById('forumEditorTitle');
        const content = document.getElementById('forumEditorContent');
        const titleCount = document.getElementById('forumEditorTitleCount');
        if (title) title.value = thread.title || '';
        if (content) content.innerHTML = this.sanitizeWithEmoji(thread.content || '');
        if (titleCount) titleCount.textContent = String((thread.title || '').length);
        if (content) content.dispatchEvent(new Event('input', { bubbles: true }));
        const kicker = document.querySelector('.forum-editor-kicker');
        if (kicker) kicker.textContent = '编辑帖子';
        const submit = document.getElementById('forumEditorSubmitBtn');
        if (submit) submit.innerHTML = '<i class="fas fa-save"></i> 保存修改';
        const boardRow = document.querySelector('.forum-editor-board-row');
        if (boardRow) boardRow.style.display = 'none';
        setTimeout(() => { if (title) title.focus(); }, 60);
    },

    // 编辑自己发布的回复：复用回复框
    openEditPost(threadId, postId) {
        const thread = this._threadDetailData;
        const post = thread && (thread.posts || []).find(p => String(p.id) === String(postId));
        if (!post) {
            this.toast('回复数据未加载，请稍后重试', 'error');
            return;
        }
        this._editingPostId = postId;
        const input = document.getElementById('forumReplyContent');
        const btn = document.getElementById('forumReplySubmitBtn');
        if (input) {
            input.value = post.content || '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            input.focus();
        }
        if (btn) btn.innerHTML = '<i class="fas fa-save"></i> 保存修改';
    },

    // 重置编辑态（取消或提交后调用）
    resetForumEditState() {
        this._editingThreadId = null;
        this._editingPostId = null;
        const kicker = document.querySelector('.forum-editor-kicker');
        if (kicker) kicker.textContent = '写新帖';
        const boardRow = document.querySelector('.forum-editor-board-row');
        if (boardRow) boardRow.style.display = '';
        const submit = document.getElementById('forumEditorSubmitBtn');
        if (submit) submit.innerHTML = '<i class="fas fa-paper-plane"></i> 发布帖子';
        const replyBtn = document.getElementById('forumReplySubmitBtn');
        if (replyBtn) replyBtn.innerHTML = '<i class="fas fa-paper-plane"></i> 发表回复';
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
        } else if (this.currentView === 'feedback') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">反馈中心</span>`;
        } else if (this.currentView === 'messages') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">消息中心</span>`;
        } else if (this.currentView === 'board') {
            html += `<span class="forum-crumb-sep">/</span><span class="forum-crumb active">${this.esc(this.boards.find(b => b.id === this.currentBoardId)?.name || '')}</span>`;
        }
        bc.innerHTML = html;
    },

    /* 数据加载（发送请求） */
    loadHome(page) {
        if (!window.WebSocketManager) return;
        const p = Math.max(1, parseInt(page, 10) || this.homePage || 1);
        this.homePage = p;
        this._homeReqPage = p;
        window.WebSocketManager.send({
            type: 'get_forum_data',
            data: { page: p, pageSize: 6, timestamp: Date.now() }
        });
    },

    /* 首页翻页：每页 6 帖 */
    goHomePage(page) {
        const p = Math.max(1, parseInt(page, 10) || 1);
        if (p === this.homePage) return;
        this.loadHome(p);
        const main = document.querySelector('.forum-main');
        if (main) main.scrollTop = 0;
    },

    loadBoard(boardId, page) {
        if (!window.WebSocketManager) return;
        this._boardReq = { boardId: String(boardId), page: Number(page) || 1 };
        window.WebSocketManager.send({
            type: 'get_forum_board_threads',
            data: { boardId: boardId, page: page, pageSize: this.pageSize, timestamp: Date.now() }
        });
    },

    loadThread(threadId, page, showLoading) {
        if (!window.WebSocketManager) return;
        if (!this._threadPasswords) this._threadPasswords = {};
        // 记录本次请求：高延迟下旧帖子的响应可能后到，不能让它覆盖当前帖子
        this._threadReqSeq = (this._threadReqSeq || 0) + 1;
        this._threadReq = { threadId: String(threadId), page: Number(page) || 1, seq: this._threadReqSeq };
        if (showLoading) {
            const article = document.getElementById('forumThreadArticle');
            if (article) article.innerHTML = '<div class="forum-empty">加载中…</div>';
        }
        window.WebSocketManager.send({
            type: 'get_forum_thread',
            data: {
                threadId: threadId,
                page: page,
                pageSize: 30,
                accessPassword: this._threadPasswords[threadId] || '',
                clientType: this._getClientType(),
                timestamp: Date.now()
            }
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
        // 忽略过期的翻页响应，避免高延迟时先闪出上一页内容
        if (data.page !== undefined && this._homeReqPage && Number(data.page) !== Number(this._homeReqPage)) return;
        this.boards = data.boards || [];
        // 置顶帖固定排在首页最前，其余按最近回复排序
        this._homePinned = Array.isArray(data.pinnedThreads) ? data.pinnedThreads : [];
        const pinnedIds = new Set(this._homePinned.map(t => String(t.id)));
        this._homeRecent = (data.recentThreads || data.hotThreads || data.threads || [])
            .filter(t => !pinnedIds.has(String(t.id)));
        this._homeTotal = typeof data.recentTotal === 'number' ? data.recentTotal : this._homeRecent.length;
        this._homePageSize = data.pageSize || 6;
        this.homePage = Math.max(1, parseInt(data.page, 10) || this.homePage || 1);
        this.setAnnouncements(data.announcements || []);
        if (Array.isArray(data.changelogs)) {
            this._changelogs = data.changelogs;
        }

        this.renderHomeThreads();
        
        const statTotal = document.getElementById('forumStatTotal');
        if (statTotal) statTotal.textContent = data.totalThreads || 0;

        if (data.sidebar) this.renderRail(data.sidebar);
    },

    /* ===== 右侧站点栏：站点数据 / 最新注册 / 活跃成员 / 友链 / 关于 ===== */
    renderRail(sidebar) {
        if (!sidebar) return;
        this._railData = sidebar;
        const rail = document.getElementById('forumRail');
        if (rail) {
            rail.innerHTML = this._railCardsHtml(sidebar);
            this._bindRailEvents(rail);
            requestAnimationFrame(() => this.syncRailSticky());
        }
        const footer = document.getElementById('forumFooter');
        if (footer) {
            footer.innerHTML = '';
            footer.hidden = true;
        }
    },

    /* 右栏 sticky 停靠位置：滚动时跟着内容上移，自身底部贴住视口底后停住 */
    syncRailSticky() {
        const rail = document.getElementById('forumRail');
        if (!rail) return;
        if (window.innerWidth < 1280) {
            rail.style.removeProperty('--forum-rail-top');
            return;
        }
        const vh = window.innerHeight;
        const h = rail.offsetHeight;
        if (!h) return;
        // .forum-main 顶部在顶栏下方，故减去顶栏高度；底部留 16px
        const headerH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--forum-header-h')) || 60;
        const stopTop = vh - h - headerH - 16;
        // 矮于视口时按常规 12px 吸顶，高于视口时用负偏移让底部正好停住
        const top = Math.min(12, stopTop);
        rail.style.setProperty('--forum-rail-top', Math.round(top) + 'px');
    },

    _railCardsHtml(sidebar) {
        if (!sidebar) return '<div class="forum-rail-empty">正在加载站点数据...</div>';
        const s = sidebar.stats || {};
        const c = sidebar.checkin || {};
        const enabled = c.enabled !== false;
        const checked = !!c.checkedToday;
        const btnText = !enabled ? '已关闭' : (checked ? '已签' : '签到');
        const mods = sidebar.modules || {};
        const today = (n) => (Number(n) > 0 ? `<span class="forum-rail-delta">+${Number(n)} 今日</span>` : '');

        const statsCard = `
            <div class="forum-rail-card">
                <div class="forum-rail-head">
                    <span>站点数据</span>
                    <span class="forum-rail-live"><i></i>实时</span>
                </div>
                <div class="forum-rail-metrics">
                    <div>
                        <div class="forum-rail-label">注册用户</div>
                        <div class="forum-rail-value">${Number(s.users) || 0}${today(s.usersToday)}</div>
                    </div>
                    <div>
                        <div class="forum-rail-label">话题</div>
                        <div class="forum-rail-value">${Number(s.threads) || 0}${today(s.threadsToday)}</div>
                    </div>
                    <div>
                        <div class="forum-rail-label">在线</div>
                        <div class="forum-rail-value">${Number(s.online) || 0}<span class="forum-rail-delta">峰值 ${Number(s.onlinePeak) || 0}</span></div>
                    </div>
                    <div>
                        <div class="forum-rail-label">回复</div>
                        <div class="forum-rail-value">${Number(s.posts) || 0}${today(s.postsToday)}</div>
                    </div>
                </div>
                ${mods.checkin === false ? '' : `
                <div class="forum-rail-checkin">
                    <div class="forum-rail-checkin-info">
                        <div class="forum-rail-checkin-title">每日签到</div>
                        <div class="forum-rail-checkin-sub">连签 ${Number(c.streak) || 0} 天 · 余额 ${Number(c.balance) || 0}</div>
                    </div>
                    <button type="button" class="forum-rail-btn${checked ? ' checked' : ''}" data-rail-checkin ${(!enabled || checked) ? 'disabled' : ''}>${btnText}</button>
                    <button type="button" class="forum-rail-link" data-rail-log>流水</button>
                </div>`}
            </div>`;

        const latest = Array.isArray(sidebar.latestUsers) ? sidebar.latestUsers.slice(0, 8) : [];
        const avatars = latest.length > 0
            ? latest.map(u => {
                const name = u.nickname || u.username || '';
                return `<img class="forum-rail-avatar" src="${this.escAttr(this.getAvatarUrl(u.avatar))}" alt="${this.escAttr(name)}" title="${this.escAttr(name)}" data-rail-user="${this.escAttr(u.username || u.id || '')}" onerror="this.src='assets/images/avatar1.jpg'">`;
            }).join('')
            : '<div class="forum-rail-empty">暂无注册用户</div>';
        const latestCard = `
            <div class="forum-rail-card">
                <div class="forum-rail-head"><span>最新注册</span></div>
                <div class="forum-rail-avatars">${avatars}</div>
            </div>`;

        const members = Array.isArray(sidebar.activeMembers) ? sidebar.activeMembers.slice(0, 5) : [];
        const membersHtml = members.length > 0
            ? members.map((m, i) => {
                const name = m.nickname || m.username || '';
                const top = i === 0 ? ' top' : '';
                return `<div class="forum-rail-member${top}" data-rail-member="${this.escAttr(m.username || m.id || '')}">
                    <span class="forum-rail-rank">${i + 1}</span>
                    <img class="forum-rail-avatar" src="${this.escAttr(this.getAvatarUrl(m.avatar))}" alt="${this.escAttr(name)}" onerror="this.src='assets/images/avatar1.jpg'">
                    <span class="forum-rail-name">${this.escAttr(name)}</span>
                    <span class="forum-rail-score" title="发帖 ${Number(m.threads) || 0} · 回复 ${Number(m.posts) || 0}">${Number(m.points) || 0}</span>
                </div>`;
            }).join('')
            : '<div class="forum-rail-empty">本周暂无活跃记录</div>';
        const membersCard = mods.activeMembers === false ? '' : `
            <div class="forum-rail-card">
                <div class="forum-rail-head">
                    <span>活跃成员 · 本周</span>
                    <span class="forum-rail-live">积分</span>
                </div>
                <div class="forum-rail-members">${membersHtml}</div>
            </div>`;

        const links = Array.isArray(sidebar.links) ? sidebar.links : [];
        // 右栏只展示前 4 条（2 列 × 2 行），其余走「查看全部友链」
        const railLinks = links.slice(0, 4);
        const linksHtml = railLinks.length > 0
            ? `<div class="forum-rail-links">${railLinks.map(l => `<a class="forum-rail-link-chip" href="${this.escAttr(l.url)}" target="_blank" rel="noopener noreferrer nofollow" title="${this.escAttr(l.desc || l.url)}">${this._linkLogoHtml(l)}<span class="forum-rail-link-text">${this.escAttr(l.name)}</span></a>`).join('')}</div>`
            : '<div class="forum-rail-empty">暂无友情链接</div>';
        const linksCard = mods.friendLinks === false ? '' : `
            <div class="forum-rail-card">
                <div class="forum-rail-head">
                    <span>友情链接</span>
                    <button type="button" class="forum-rail-link" data-rail-link-apply>申请</button>
                </div>
                ${linksHtml}
                ${links.length > 4 ? '<button type="button" class="forum-rail-more" data-rail-links-all>查看全部友链</button>' : ''}
            </div>`;

        const about = sidebar.about || {};
        const aboutCard = (about.title || about.desc) ? `
            <div class="forum-rail-card forum-rail-about">
                <div class="forum-rail-head"><span>${this.escAttr(about.title || '关于本站')}</span></div>
                <div class="forum-rail-about-desc">${this.escAttr(about.desc || '')}</div>
                ${about.docsUrl ? `<button type="button" class="forum-rail-more" data-rail-docs>${this.escAttr(about.docsLabel || '站点文档')}</button>` : ''}
            </div>` : '';
        this._railAbout = about;

        return `${statsCard}${latestCard}${membersCard}${linksCard}${aboutCard}`;
    },

    _bindRailEvents(root) {
        if (!root || root.dataset.railBound === '1') return;
        root.dataset.railBound = '1';
        root.addEventListener('click', (e) => {
            const docsBtn = e.target.closest('[data-rail-docs]');
            if (docsBtn) {
                const url = this._railAbout && this._railAbout.docsUrl;
                if (url) window.open(url, '_blank', 'noopener,noreferrer');
                return;
            }
            const member = e.target.closest('[data-rail-member]');
            if (member) {
                const key = member.dataset.railMember;
                if (key) {
                    this.closeSidePanel();
                    this.goProfile(key);
                }
                return;
            }
            const applyBtn = e.target.closest('[data-rail-link-apply]');
            if (applyBtn) {
                this.openLinkApply();
                return;
            }
            const allBtn = e.target.closest('[data-rail-links-all]');
            if (allBtn) {
                if (window.WebSocketManager) {
                    window.WebSocketManager.send({ type: 'get_friend_links', data: { timestamp: Date.now() } });
                }
                return;
            }
            const avatar = e.target.closest('[data-rail-user]');
            if (avatar) {
                const key = avatar.dataset.railUser;
                if (key) {
                    this.closeSidePanel();
                    this.goProfile(key);
                }
                return;
            }
            const logBtn = e.target.closest('[data-rail-log]');
            if (logBtn) {
                if (!window.WebSocketManager) return;
                window.WebSocketManager.send({ type: 'get_checkin_log', data: { timestamp: Date.now() } });
                return;
            }
            const checkinBtn = e.target.closest('[data-rail-checkin]');
            if (checkinBtn) {
                if (checkinBtn.disabled) return;
                if (!window.UserManager || !window.UserManager.getCurrentUser()) {
                    this.toast('请先登录后再签到', 'info');
                    return;
                }
                checkinBtn.disabled = true;
                checkinBtn.textContent = '签到中…';
                if (window.WebSocketManager) {
                    window.WebSocketManager.send({ type: 'forum_checkin', data: { timestamp: Date.now() } });
                }
            }
        });
    },

    handleCheckinResult(data) {
        if (!data) return;
        this.toast(data.message || (data.success ? '签到成功' : '签到失败'), data.success ? 'success' : 'info');
        if (data.checkin && this._railData) {
            this._railData.checkin = data.checkin;
            this.renderRail(this._railData);
        }
    },

    openLinkApply() {
        if (!window.UserManager || !window.UserManager.getCurrentUser()) {
            this.toast('请先登录后再申请友链', 'info');
            return;
        }
        const html = `
            <div class="forum-link-form">
                <label>站点名称<input type="text" id="forumLinkName" maxlength="24" placeholder="例如：小黑窝友站"></label>
                <label>站点链接<input type="text" id="forumLinkUrl" maxlength="200" placeholder="https://example.com"></label>
                <label>一句话简介<textarea id="forumLinkDesc" maxlength="80" rows="2" placeholder="选填，20 字以内更佳"></textarea></label>
                <div class="forum-link-form-tip">提交后需管理员审核，通过后会展示在论坛右侧栏。</div>
                <button type="button" class="forum-rail-btn" id="forumLinkSubmit">提交申请</button>
            </div>`;
        this.openSidePanel('申请友情链接', html);
        const btn = document.getElementById('forumLinkSubmit');
        if (btn) {
            btn.addEventListener('click', () => {
                const name = (document.getElementById('forumLinkName') || {}).value || '';
                const url = (document.getElementById('forumLinkUrl') || {}).value || '';
                const desc = (document.getElementById('forumLinkDesc') || {}).value || '';
                if (name.trim().length < 2) { this.toast('站点名称至少 2 个字', 'info'); return; }
                if (!/^https?:\/\/[^\s]+$/i.test(url.trim())) { this.toast('请填写以 http(s):// 开头的完整链接', 'info'); return; }
                btn.disabled = true;
                btn.textContent = '提交中…';
                if (window.WebSocketManager) {
                    window.WebSocketManager.send({ type: 'apply_friend_link', data: { name: name.trim(), url: url.trim(), desc: desc.trim(), timestamp: Date.now() } });
                }
            });
        }
    },

    handleFriendLinkApplied(data) {
        if (!data) return;
        this.toast(data.message || (data.success ? '申请已提交' : '申请失败'), data.success ? 'success' : 'error');
        if (data.success) this.closeSidePanel();
    },

    /* 友链站点图标：优先自定义 logo，否则取站点 favicon，失败退回首字母 */
    _linkLogoHtml(link) {
        const name = String((link && link.name) || '').trim();
        const letter = (name[0] || '?').toUpperCase();
        let host = '';
        try { host = new URL(link && link.url).hostname; } catch (e) { host = ''; }
        const src = (link && link.logo) || (host ? `https://${host}/favicon.ico` : '');
        const fallback = host ? `https://favicon.im/${host}` : '';
        const img = src
            ? `<img class="forum-link-logo-img" src="${this.escAttr(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${this.escAttr(fallback)}" onerror="var f=this.dataset.fallback;if(f){this.dataset.fallback='';this.src=f;}else{this.remove();}">`
            : '';
        return `<span class="forum-link-logo"><span class="forum-link-logo-letter">${this.escAttr(letter)}</span>${img}</span>`;
    },

    renderFriendLinks(data) {
        const links = Array.isArray(data && data.links) ? data.links : [];
        const rows = links.length > 0
            ? links.map(l => `<a class="forum-rail-link-chip" href="${this.escAttr(l.url)}" target="_blank" rel="noopener noreferrer nofollow">${this._linkLogoHtml(l)}<span class="forum-rail-link-text">${this.escAttr(l.name)}</span></a>`).join('')
            : '<div class="forum-rail-empty">暂无友情链接</div>';
        this.openSidePanel('友情链接', `<div class="forum-rail-links forum-rail-links-all">${rows}</div>`);
    },

    renderCheckinLog(data) {
        if (!data) return;
        const ledger = Array.isArray(data.ledger) ? data.ledger : [];
        const head = `<div class="forum-rail-checkin-sub" style="margin-bottom:10px;">连签 ${Number(data.streak) || 0} 天 · 累计 ${Number(data.totalDays) || 0} 天 · 余额 ${Number(data.balance) || 0}</div>`;
        const rows = ledger.length > 0
            ? ledger.map(item => `<div class="forum-rail-log-row"><span>${this.escAttr(item.date || '')}</span><span>+${Number(item.points) || 0}</span></div>`).join('')
            : '<div class="forum-rail-empty">暂无签到记录</div>';
        this.openSidePanel('签到流水', head + `<div class="forum-rail-log">${rows}</div>`);
    },

    /* 公告：聊天室与论坛各一条公告条，互不混用 */
    setAnnouncements(list) {
        this._announcements = (list || []).filter(a => a && a.content);
        this._announceIndex = 0;
        this._renderAnnouncementBar('forum');
    },

    setChatAnnouncements(list, opts) {
        this._chatAnnouncements = (list || []).filter(a => a && a.content);
        this._chatAnnounceIndex = 0;
        this._renderAnnouncementBar('chat');
        if (opts && opts.autoPopup) this.maybeAutoPopupChatAnnouncement();
    },

    /* 进入聊天室后自动弹出最新公告：同一条公告每台设备只弹一次 */
    _seenChatAnnouncements() {
        try {
            const raw = localStorage.getItem('chat_announcements_seen');
            const arr = JSON.parse(raw);
            return new Set(Array.isArray(arr) ? arr.map(String) : []);
        } catch (e) {
            return new Set();
        }
    },

    _markChatAnnouncementSeen(id) {
        try {
            const seen = this._seenChatAnnouncements();
            seen.add(String(id));
            localStorage.setItem('chat_announcements_seen', JSON.stringify(Array.from(seen).slice(-100)));
        } catch (e) {}
    },

    maybeAutoPopupChatAnnouncement() {
        const items = this._chatAnnouncements || [];
        if (items.length === 0) return;
        const latest = items[items.length - 1];
        if (!latest || !latest.id) return;
        if (this._seenChatAnnouncements().has(String(latest.id))) return;
        // 等页面切换稳定后再弹，且只在聊天室界面可见时弹（避免在论坛/登录页打断）
        setTimeout(() => {
            const app = document.getElementById('app');
            if (!app || app.style.display === 'none') return;
            this._markChatAnnouncementSeen(latest.id);
            this.showChatAnnouncementPopup(latest, items.length);
        }, 700);
    },

    showChatAnnouncementPopup(item, total) {
        const old = document.getElementById('chatAnnouncePopup');
        if (old) old.remove();
        const time = item.timestamp ? this.formatTime(item.timestamp) : '';
        const who = item.sender ? this.esc(item.sender) : '管理员';
        const popup = document.createElement('div');
        popup.id = 'chatAnnouncePopup';
        popup.className = 'chat-announce-popup';
        popup.innerHTML = `
            <div class="chat-announce-overlay"></div>
            <div class="chat-announce-card" role="dialog" aria-modal="true" aria-labelledby="chatAnnounceTitle">
                <div class="chat-announce-head">
                    <span class="chat-announce-icon"><i class="fas fa-bullhorn"></i></span>
                    <h4 class="chat-announce-title" id="chatAnnounceTitle">最新公告</h4>
                </div>
                <div class="chat-announce-body">${this.esc(item.content)}</div>
                <div class="chat-announce-meta">${who}${time ? ' · ' + this.esc(time) : ''}${total > 1 ? ` · 共 ${total} 条` : ''}</div>
                <div class="chat-announce-actions">
                    <button class="chat-announce-ok" type="button">知道了</button>
                </div>
            </div>
        `;
        document.body.appendChild(popup);
        requestAnimationFrame(() => popup.classList.add('show'));
        const close = () => {
            popup.classList.remove('show');
            setTimeout(() => popup.remove(), 200);
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        popup.querySelector('.chat-announce-overlay').addEventListener('click', close);
        popup.querySelector('.chat-announce-ok').addEventListener('click', close);
        document.addEventListener('keydown', onKey);
    },

    _loadDismissedAnnouncements() {
        try {
            const raw = localStorage.getItem('forum_announcements_dismissed');
            this._dismissedAnnouncements = new Set(Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : []);
        } catch (e) {
            this._dismissedAnnouncements = new Set();
        }
    },

    _saveDismissedAnnouncements() {
        try {
            localStorage.setItem('forum_announcements_dismissed', JSON.stringify(Array.from(this._dismissedAnnouncements || [])));
        } catch (e) {}
    },

    _announcementState(scope) {
        const isChat = scope === 'chat';
        return {
            barId: isChat ? 'chatAnnouncementBar' : 'forumAnnouncementBar',
            getIndex: () => (isChat ? (this._chatAnnounceIndex || 0) : (this._announceIndex || 0)),
            setIndex: (v) => { if (isChat) this._chatAnnounceIndex = v; else this._announceIndex = v; },
            clearTimer: () => {
                const key = isChat ? '_chatRotateTimer' : '_announceRotateTimer';
                if (this[key]) { clearInterval(this[key]); this[key] = null; }
            },
            setTimer: (t) => { if (isChat) this._chatRotateTimer = t; else this._announceRotateTimer = t; }
        };
    },

    _visibleAnnouncements(scope = 'forum') {
        if (!this._dismissedAnnouncements) this._loadDismissedAnnouncements();
        const list = scope === 'chat' ? (this._chatAnnouncements || []) : (this._announcements || []);
        return list
            .filter(a => !this._dismissedAnnouncements.has(String(a.id)))
            .slice()
            .reverse();
    },

    _renderAnnouncementBar(scope) {
        const st = this._announcementState(scope);
        st.clearTimer();
        const bar = document.getElementById(st.barId);
        if (!bar) return;
        const items = this._visibleAnnouncements(scope);
        if (items.length === 0) {
            bar.innerHTML = '';
            return;
        }
        let index = st.getIndex();
        if (!index || index >= items.length) index = 0;
        st.setIndex(index);
        const item = items[index];
        const multiple = items.length > 1;
        bar.innerHTML = `
            <div class="forum-announce-strip" data-announce-id="${this.escAttr(String(item.id))}" role="button" tabindex="0" title="查看公告详情">
                <span class="forum-announce-megaphone"><i class="fas fa-bullhorn"></i></span>
                <span class="forum-announce-label">公告</span>
                <div class="forum-announce-scroll"><div class="forum-announce-text">${this.esc(item.content)}</div></div>
                ${multiple ? `<span class="forum-announce-count">${index + 1}/${items.length}</span>` : ''}
                <button class="forum-announce-more" type="button">详情</button>
                <button class="forum-announce-close" type="button" title="关闭公告"><i class="fas fa-times"></i></button>
            </div>
        `;
        if (multiple) {
            st.setTimer(setInterval(() => {
                if (document.hidden) return;
                st.setIndex((st.getIndex() + 1) % items.length);
                this._renderAnnouncementBar(scope);
            }, 6000));
        }
    },

    renderAnnouncements() {
        this._renderAnnouncementBar('forum');
    },

    openAnnouncementDetail(scope = 'forum') {
        const items = this._visibleAnnouncements(scope);
        if (items.length === 0) return;
        const old = document.getElementById('forumAnnounceDetailDialog');
        if (old) old.remove();
        const dialog = document.createElement('div');
        dialog.id = 'forumAnnounceDetailDialog';
        dialog.className = 'forum-modal-dialog';
        const rows = items.map(a => {
            const time = a.timestamp ? this.formatTime(a.timestamp) : '';
            const who = a.sender ? this.esc(a.sender) : '管理员';
            return `<div class="forum-announce-detail-item">
                <div class="forum-announce-detail-text">${this.esc(a.content)}</div>
                <div class="forum-announce-detail-meta">${who}${time ? ' · ' + this.esc(time) : ''}</div>
            </div>`;
        }).join('');
        dialog.innerHTML = `
            <div class="forum-modal-dialog-overlay"></div>
            <div class="forum-modal-dialog-content forum-announce-detail-dialog">
                <h4 class="forum-modal-dialog-title">公告</h4>
                <div class="forum-announce-detail-list">${rows}</div>
                <div class="forum-modal-dialog-actions">
                    <button class="forum-btn forum-btn-ghost forum-announce-detail-ok" type="button">知道了</button>
                </div>
            </div>
        `;
        document.body.appendChild(dialog);
        const close = () => {
            dialog.classList.remove('show');
            setTimeout(() => dialog.remove(), 180);
            document.removeEventListener('keydown', onKey);
        };
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        dialog.querySelector('.forum-modal-dialog-overlay').addEventListener('click', close);
        dialog.querySelector('.forum-announce-detail-ok').addEventListener('click', close);
        document.addEventListener('keydown', onKey);
        requestAnimationFrame(() => dialog.classList.add('show'));
    },

    closeAnnouncement(id, scope = 'forum') {
        if (!id) return;
        if (!this._dismissedAnnouncements) this._loadDismissedAnnouncements();
        this._dismissedAnnouncements.add(id);
        this._saveDismissedAnnouncements();
        const st = this._announcementState(scope);
        const card = document.querySelector('#' + st.barId + ' .forum-announce-strip');
        const rerender = () => {
            st.setIndex(0);
            this._renderAnnouncementBar(scope);
        };
        if (card) {
            card.classList.add('closing');
            setTimeout(rerender, 220);
        } else {
            rerender();
        }
    },

    handleBoardThreads(data) {
        if (!data) return;
        const req = this._boardReq;
        if (req) {
            const respBoardId = String(data.boardId || (data.board && data.board.id) || '');
            const respPage = Number(data.page) || 1;
            if (respBoardId && respBoardId !== req.boardId) return;
            if (respPage !== req.page) return;
        }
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
        const isCreative = board.id === 'tech_share';
        const viewEl = document.getElementById('forumViewBoard');
        if (viewEl) viewEl.classList.toggle('forum-creative-board', isCreative);
        if (list) {
            const threads = data.threads || [];
            list.classList.toggle('forum-creative-list', isCreative);
            if (isCreative) this.requestOfficialGallery();
            if (threads.length === 0) {
                list.innerHTML = '<div class="forum-empty">该板块暂无帖子，快来抢沙发</div>';
            } else if (isCreative) {
                list.innerHTML = this.renderCreativeBoard(threads);
                this.bindCreativeBoardClick(list);
                this.applyCreativeMasonry(list);
            } else {
                list.innerHTML = threads.map(t => this.renderThreadItem(t)).join('');
                this.bindThreadItemClick(list);
            }
        }
        this.renderPager('forumBoardPager', data.page, data.pageSize, data.total, (p) => this.goBoard(data.boardId, p));
    },

    renderThreadRails(thread, data) {
        const left = document.getElementById('forumThreadRailLeft');
        const right = document.getElementById('forumThreadRailRight');
        if (!left || !right) return;

        const author = thread.author || {};
        const stats = (data && data.authorStats) || { posts: 0, replies: 0, points: 0, streak: 0, level: 1 };
        const board = thread.board || null;
        const authorId = author.username || author.id || '';
        const avatarUrl = this.getAvatarUrl(author.avatar);

        const upChip = (author.verified && author.biliUid)
            ? `<a class="forum-tpost-up" href="https://space.bilibili.com/${this.escAttr(author.biliUid)}" target="_blank" rel="noopener noreferrer" title="UP · 点击打开 B 站主页"><i class="fab fa-bilibili"></i> UP</a>`
            : '';

        left.innerHTML = `
            <section class="forum-tpost-card">
                <h4 class="forum-tpost-title"><i class="fas fa-layer-group"></i> 所属板块</h4>
                <div class="forum-tpost-board">
                    <span class="forum-tpost-board-ico"><i class="fas fa-comments"></i></span>
                    <div class="forum-tpost-board-info">
                        <strong>${this.esc(board ? board.name : '未知板块')}</strong>
                        <p>${this.esc((board && board.description) || '')}</p>
                    </div>
                </div>
                ${board ? '<button type="button" class="forum-tpost-btn" id="forumRailBoardBtn">查看该板讨论</button>' : ''}
            </section>
            <section class="forum-tpost-card">
                <h4 class="forum-tpost-title"><i class="fas fa-user"></i> 作者</h4>
                <div class="forum-tpost-author">
                    <span class="forum-avatar-wrap forum-tpost-author-avatar">
                        <img src="${this.escAttr(avatarUrl)}" alt="头像" onerror="this.src='assets/images/avatar1.jpg'">
                        ${this.verifiedAvatarBadge(author)}
                    </span>
                    <div class="forum-tpost-author-info">
                        <div class="forum-tpost-author-name">
                            <span>${this.esc(author.nickname || '匿名')}</span>
                            <span class="forum-tpost-level">Lv.${stats.level || 1}</span>
                        </div>
                        <p class="forum-tpost-username">@${this.esc(author.username || author.id || 'unknown')}</p>
                    </div>
                </div>
                ${upChip ? `<div class="forum-tpost-chiprow">${upChip}</div>` : ''}
                ${author.signature ? `<p class="forum-tpost-sign">${this.esc(author.signature)}</p>` : ''}
                <div class="forum-tpost-stats">
                    <div><strong>${stats.posts || 0}</strong><span>发帖</span></div>
                    <div><strong>${stats.replies || 0}</strong><span>评论</span></div>
                    <div><strong>${stats.points || 0}</strong><span>积分</span></div>
                </div>
                ${stats.streak ? `<p class="forum-tpost-streak"><i class="fas fa-fire"></i> 连签 ${stats.streak} 天</p>` : ''}
                ${authorId ? '<button type="button" class="forum-tpost-btn" id="forumRailAuthorBtn">访问主页</button>' : ''}
            </section>
            <section class="forum-tpost-card">
                <h4 class="forum-tpost-title"><i class="fas fa-pen-nib"></i> TA 的其他帖子</h4>
                ${(() => {
                    const others = Array.isArray(data && data.authorThreads) ? data.authorThreads : [];
                    if (!others.length) return '<div class="forum-empty forum-tpost-empty">暂无其他帖子</div>';
                    return `<ul class="forum-tpost-others">${others.map(t => `
                        <li>
                            <a href="javascript:void(0)" class="forum-tpost-other-item" data-other-id="${t.id}">
                                <span class="forum-tpost-other-title">${this.esc(t.title || '未命名帖子')}</span>
                                <span class="forum-tpost-other-date">${this.formatShortDate(t.createdAt)}</span>
                            </a>
                        </li>`).join('')}</ul>`;
                })()}
                ${authorId ? '<button type="button" class="forum-tpost-btn forum-tpost-btn-ghost" id="forumRailAuthorMoreBtn">查看 TA 的全部帖子</button>' : ''}
            </section>
        `;

        const related = Array.isArray(data && data.related) ? data.related : [];
        right.innerHTML = `
            <section class="forum-tpost-card">
                <h4 class="forum-tpost-title"><i class="fas fa-list-ul"></i> 目录</h4>
                <div id="forumRailTocBody"><div class="forum-empty forum-tpost-empty">暂无目录</div></div>
            </section>
            <section class="forum-tpost-card">
                <h4 class="forum-tpost-title"><i class="fas fa-fire"></i> 同板块热议</h4>
                ${related.length ? `
                    <ol class="forum-tpost-hot">
                        ${related.map((t, i) => `
                            <li>
                                <a class="forum-tpost-hot-item" href="javascript:void(0)" data-related-id="${t.id}">
                                    <span class="forum-tpost-hot-no">${i + 1}</span>
                                    <span class="forum-tpost-hot-body">
                                        <span class="forum-tpost-hot-title">${this.esc(t.title)}</span>
                                        <span class="forum-tpost-hot-meta">
                                            <span><i class="far fa-comment"></i>${t.postCount || 0}</span>
                                            <span><i class="far fa-heart"></i>${t.likeCount || 0}</span>
                                        </span>
                                    </span>
                                </a>
                            </li>
                        `).join('')}
                    </ol>
                ` : '<div class="forum-empty forum-tpost-empty">暂无相关帖子</div>'}
                ${board ? '<button type="button" class="forum-tpost-btn forum-tpost-btn-ghost" id="forumRailMoreBtn">查看全部</button>' : ''}
            </section>
        `;

        const boardBtn = document.getElementById('forumRailBoardBtn');
        if (boardBtn && board) boardBtn.addEventListener('click', () => this.goBoard(board.id, 1));
        const moreBtn = document.getElementById('forumRailMoreBtn');
        if (moreBtn && board) moreBtn.addEventListener('click', () => this.goBoard(board.id, 1));
        const authorBtn = document.getElementById('forumRailAuthorBtn');
        if (authorBtn && authorId) authorBtn.addEventListener('click', () => this.goProfile(authorId));
        right.querySelectorAll('[data-related-id]').forEach(el => {
            el.addEventListener('click', () => {
                const tid = parseInt(el.dataset.relatedId, 10);
                if (tid) this.goThread(tid, 1);
            });
        });
        const authorMoreBtn = document.getElementById('forumRailAuthorMoreBtn');
        if (authorMoreBtn && authorId) authorMoreBtn.addEventListener('click', () => this.goProfile(authorId));
        left.querySelectorAll('[data-other-id]').forEach(el => {
            el.addEventListener('click', () => {
                const tid = parseInt(el.dataset.otherId, 10);
                if (tid) this.goThread(tid, 1);
            });
        });
    },

    // 正文 / 回复里的 B 站链接（BV 号、b23.tv、视频链接）→ 视频卡片
    decorateBiliCards(root) {
        if (!root || !window.ChatManager) return;
        const cm = window.ChatManager;
        if (typeof cm.buildBiliCardHtml !== 'function') return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        const nodes = [];
        let node = walker.nextNode();
        while (node) {
            const text = node.nodeValue || '';
            if (/BV[0-9A-Za-z]{10}|b23\.tv\/[A-Za-z0-9]+|bilibili\.com\/video\//i.test(text)) {
                const parent = node.parentElement;
                if (parent && !parent.closest('a, script, style, textarea, .bili-video-card')) nodes.push(node);
            }
            node = walker.nextNode();
        }
        nodes.forEach((n) => {
            const text = n.nodeValue || '';
            const cardHtml = cm.buildBiliCardHtml(text);
            if (!cardHtml) return;
            const wrap = document.createElement('span');
            wrap.innerHTML = cardHtml;
            const card = wrap.firstElementChild;
            if (!card) return;
            // 整段就是链接时直接替换，否则保留原文并在后面放卡片
            const plain = text.trim();
            const isOnlyLink = /^(?:https?:\/\/)?(?:www\.)?(?:bilibili\.com\/video\/|b23\.tv\/|BV)\S*$/i.test(plain);
            if (isOnlyLink) n.parentNode.replaceChild(card, n);
            else n.parentNode.insertBefore(card, n.nextSibling);
        });
        if (typeof cm.hydrateBiliCards === 'function') cm.hydrateBiliCards(root);
    },

    // 右侧栏目录：从正文标题生成锚点（没有标题时用加粗小标题兜底）
    buildThreadToc(article) {
        const box = document.getElementById('forumRailTocBody');
        if (!box || !article) return;
        const content = article.querySelector('.forum-thread-content');
        if (!content) {
            box.innerHTML = '<div class="forum-empty forum-tpost-empty">暂无目录</div>';
            return;
        }
        let heads = Array.from(content.querySelectorAll('h1, h2, h3, h4, h5, h6'));
        if (!heads.length) {
            heads = Array.from(content.querySelectorAll('p, div')).filter(el => {
                const first = el.firstElementChild;
                if (!first || !/^(B|STRONG)$/.test(first.tagName)) return false;
                if (el.children.length > 2) return false;
                const text = (el.textContent || '').trim();
                return text.length > 0 && text.length <= 40;
            });
        }
        const items = [];
        heads.forEach((el, i) => {
            const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (!text) return;
            const id = 'forumTocHeading' + i;
            el.id = id;
            const level = /^H\d$/.test(el.tagName) ? Math.min(3, Number(el.tagName[1])) : 3;
            items.push({ id, text: text.length > 40 ? text.slice(0, 40) + '…' : text, level });
        });
        if (!items.length) {
            box.innerHTML = '<div class="forum-empty forum-tpost-empty">暂无目录</div>';
            return;
        }
        box.innerHTML = `<ol class="forum-tpost-toc">${items.map(it => `
            <li class="forum-toc-lv${it.level}"><a href="javascript:void(0)" data-toc-id="${it.id}">${this.esc(it.text)}</a></li>`).join('')}
        </ol>`;
        box.querySelectorAll('[data-toc-id]').forEach(a => {
            a.addEventListener('click', () => {
                const target = document.getElementById(a.dataset.tocId);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        });
    },

    handleThreadDetail(data) {
        // 只渲染与最近一次请求匹配的响应，避免网络延迟时先显示上一个帖子/上一页
        const req = this._threadReq;
        if (req && data && data.thread) {
            const respThreadId = String(data.thread.id);
            const respPage = Number(data.page) || 1;
            if (respThreadId !== req.threadId || respPage !== req.page) return;
        }
        if (!data || !data.thread) {
            const article = document.getElementById('forumThreadArticle');
            if (article) { article.innerHTML = '<div class="forum-empty">帖子不存在或已被删除</div>'; article.removeAttribute('data-pub-theme'); }
            const l = document.getElementById('forumThreadRailLeft');
            const r = document.getElementById('forumThreadRailRight');
            if (l) l.innerHTML = '';
            if (r) r.innerHTML = '';
            return;
        }
        const thread = data.thread;
        this.renderThreadRails(thread, data);
        this._threadDetailData = thread;
        const article = document.getElementById('forumThreadArticle');
        if (article) {
            const user = window.UserManager && window.UserManager.getCurrentUser();
            const isOwner = user && thread.author && thread.author.id === user.id;
            const isAdmin = user && user.isAdmin;
            const avatarUrl = this.getAvatarUrl(thread.author && thread.author.avatar);

            let badges = '';
            if (thread.pinned) badges += '<span class="forum-badge forum-badge-pinned"><i class="fas fa-thumbtack"></i>置顶</span>';
            if (thread.essence) badges += '<span class="forum-badge forum-badge-essence-tag"><i class="fas fa-star"></i>精华</span>';
            if (thread.locked) badges += '<span class="forum-badge forum-badge-lock">锁定</span>';

            const moreItems = [];
            if (isAdmin) {
                moreItems.push(`<button type="button" class="forum-more-item" data-action="pin" data-thread-id="${thread.id}"><i class="fas fa-thumbtack"></i>${thread.pinned ? '取消置顶' : '置顶'}</button>`);
                moreItems.push(`<button type="button" class="forum-more-item" data-action="essence" data-thread-id="${thread.id}"><i class="fas fa-star"></i>${thread.essence ? '取消精华' : '加精'}</button>`);
                moreItems.push(`<button type="button" class="forum-more-item" data-action="lock" data-thread-id="${thread.id}"><i class="fas fa-lock"></i>${thread.locked ? '解锁' : '锁定'}</button>`);
            }
            if (isOwner) {
                moreItems.push(`<button type="button" class="forum-more-item" data-action="edit-thread" data-thread-id="${thread.id}"><i class="fas fa-edit"></i>编辑</button>`);
            }
            if (isOwner || isAdmin) {
                moreItems.push(`<button type="button" class="forum-more-item is-danger" data-action="delete-thread" data-thread-id="${thread.id}"><i class="fas fa-trash"></i>删除</button>`);
            }
            if (user && !isOwner) {
                moreItems.push(`<button type="button" class="forum-more-item" data-action="report-thread" data-thread-id="${thread.id}"><i class="fas fa-flag"></i>举报</button>`);
            }
            const actions = this.buildMoreMenu(moreItems, 'forum-thread-more');

            // 作品型帖子：常规排版 + 阅读入口
            let workMedia = '';
            if (thread.work) {
                const w = thread.work;
                const readerType = (w.type || 'art') === 'art' ? 'art' : (w.subMode === 'comic' ? 'comic' : 'novel');
                const cover = w.cover ? this.fanCoverUrl(w.cover) : '';
                const workTags = (w.tags || [])
                    .map(tag => `<span class="forum-work-tag">${this.esc(tag)}</span>`).join('');
                const readerLabel = readerType === 'art' ? '查看大图' : (readerType === 'comic' ? '阅读漫画' : '开始阅读');
                const readerIcon = readerType === 'art' ? 'fa-magnifying-glass-plus' : (readerType === 'comic' ? 'fa-book-open' : 'fa-book');
                const readerMeta = readerType === 'novel'
                    ? `${w.chapterCount || 0} 章 · ${w.wordCount || 0} 字`
                    : (readerType === 'comic' ? `${w.pageCount || 0} 页` : '画作');
                if (cover) {
                    workMedia = `
                        <div class="forum-work-media" data-reader-open="${readerType}">
                            <img src="${this.escAttr(cover)}" alt="${this.escAttr(w.title || thread.title)}" onerror="this.src='assets/images/avatar1.jpg'">
                            <span class="forum-work-media-hint"><i class="fas ${readerIcon}"></i> ${readerLabel}</span>
                        </div>`;
                } else {
                    workMedia = `
                        <div class="forum-work-nocover" data-reader-open="${readerType}">
                            <i class="fas ${readerIcon}"></i>
                            <span>${this.esc(w.title || thread.title)}</span>
                        </div>`;
                }
                workMedia += workTags ? `<div class="forum-work-tags">${workTags}</div>` : '';
                workMedia += `
                    <div class="forum-work-reader-bar">
                        <span>${this.esc(readerMeta)}</span>
                        <button class="forum-btn forum-btn-primary forum-btn-sm" type="button" data-reader-open="${readerType}">
                            <i class="fas ${readerIcon}"></i> ${readerLabel}
                        </button>
                    </div>`;
            }

            const ps = thread.publishSettings || {};
            const pubCover = ps.cover;
            const pubIcon = ps.icon;
            const displayTitle = ps.name || thread.title;
            const pubFlags = ps.visibility && ps.visibility !== 'public'
                ? `<span class="forum-pub-flag"><i class="fas ${ps.visibility === 'password' ? 'fa-lock' : 'fa-link'}"></i>${ps.visibility === 'password' ? '密码访问' : '链接访问'}</span>` : '';
            const actBadge = ps.activity ? '<span class="forum-pub-flag pub-activity"><i class="fas fa-medal"></i>参与活动</span>' : '';
            // 展示主题：仅作用于帖子正文容器，不改全局主题
            const pubTheme = ps.theme === 'light' ? 'light' : (ps.theme === 'dark' ? 'dark' : '');
            article.setAttribute('data-pub-theme', pubTheme || 'auto');
            // 访问者水印
            const curUser = window.UserManager && window.UserManager.getCurrentUser();
            const watermarkText = ps.watermark
                ? `访问者 ${curUser ? (curUser.id || curUser.username || '访客') : '访客'}` : '';
            const watermarkHtml = watermarkText
                ? `<div class="pub-watermark" aria-hidden="true">${ Array(6).fill('<span>' + this.esc(watermarkText) + '</span>').join('') }</div>` : '';
            // 帖子 TZ 号：服务端下发，旧数据本地按 id 现算
            const threadTz = thread.tz || this.tzFromId(thread.id);
            article.innerHTML = `
                ${pubCover ? `<div class="forum-pub-cover"><img src="${this.escAttr(pubCover)}" alt="封面"></div>` : ''}
                <h2 class="forum-thread-article-title">
                    ${pubIcon ? `<img class="pub-title-icon" src="${this.escAttr(pubIcon)}" alt="图标">` : ''}
                    <span class="forum-thread-title-text">${this.sanitize(displayTitle)}</span>${badges}${pubFlags}${actBadge}
                </h2>
                <div class="forum-thread-article-meta">
                    <span class="forum-avatar-wrap">
                        <img src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(thread.author && (thread.author.username || thread.author.id) || '')}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/avatar1.jpg'">
                        ${this.verifiedAvatarBadge(thread.author)}
                    </span>
                    <strong data-author-id="${this.escAttr(thread.author && (thread.author.username || thread.author.id) || '')}" style="cursor:pointer" title="查看作者主页">${this.esc(thread.author && thread.author.nickname || '匿名')}</strong>${thread.author ? Utils.renderUserBadges(thread.author) : ''}
                    ${thread.author && thread.author.signature ? `<span class="forum-post-signature">${this.esc(thread.author.signature)}</span>` : ''}
                    <span><i class="far fa-clock"></i>${this.formatTime(thread.createdAt)}</span>
                    <span><i class="far fa-eye"></i>${thread.views || 0} 浏览</span>
                    <span><i class="far fa-comment"></i>${thread.postCount || 0} 回复</span>
                    <div class="forum-thread-article-actions">${actions}</div>
                </div>
                <div class="forum-thread-content pub-content-wrap">${watermarkHtml}${workMedia}${this.sanitizeWithEmoji(thread.content)}</div>
                <div class="forum-thread-footer">
                    <button class="forum-like-btn ${thread.likedByMe ? 'liked' : ''}" data-action="like-thread" data-thread-id="${thread.id}">
                        <i class="far fa-heart"></i>
                        <span>${thread.likedByMe ? '已赞' : '点赞'}</span>
                        <strong>${thread.likeCount || 0}</strong>
                    </button>
                    ${thread.board ? `<span class="forum-reply-hint">板块：<span class="forum-crumb" data-nav="board" data-board-id="${this.escAttr(thread.board.id)}">${this.esc(thread.board.name)}</span></span>` : ''}
                    <span class="forum-thread-tz">
                        <span class="forum-tz-label">TZ号</span>
                        <button type="button" class="forum-tz-code" data-action="copy-tz" data-tz="${this.escAttr(threadTz)}" title="点击复制 TZ 号">${this.esc(threadTz)}</button>
                        <button type="button" class="forum-tz-share-btn" data-action="copy-tz-link" data-tz="${this.escAttr(threadTz)}" title="复制短链"><i class="fas fa-link"></i>复制短链</button>
                    </span>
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
                    else if (action === 'copy-tz') {
                        this.copyToClipboard(btn.dataset.tz || '');
                        this.toast('TZ 号已复制', 'success');
                    } else if (action === 'copy-tz-link') {
                        this.copyToClipboard(this.tzShortUrl(btn.dataset.tz));
                        this.toast('短链已复制，可直接发到聊天室', 'success');
                    }
                    else if (action === 'pin') this.pinThread(tid, !thread.pinned);
                    else if (action === 'essence') this.essenceThread(tid, !thread.essence);
                    else if (action === 'lock') this.lockThread(tid, !thread.locked);
                    else if (action === 'edit-thread') this.openEditThread(tid);
                    else if (action === 'delete-thread') this.deleteThread(tid);
                    else if (action === 'report-thread') this.openReportDialog({ targetType: 'thread', targetId: tid, threadId: tid });
                });
            });
            
            // 打开对应阅读器
            article.querySelectorAll('[data-reader-open]').forEach(el => {
                el.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.openWorkReader(el.dataset.readerOpen, thread.work);
                });
            });

            const boardCrumb = article.querySelector('[data-nav="board"]');
            if (boardCrumb) {
                boardCrumb.addEventListener('click', () => this.goBoard(boardCrumb.dataset.boardId, 1));
            }
            // 正文渲染完再生成右侧目录（需要标题元素已在 DOM 里）
            this.buildThreadToc(article);
            // 正文里的 B 站视频链接 → 卡片
            this.decorateBiliCards(article.querySelector('.forum-thread-content'));
            // 正文里的 QQ 群号 → 群名片
            if (window.ChatGroupCards) ChatGroupCards.decorate(article.querySelector('.forum-thread-content'));
            // 正文里的普通网址 / 插入的链接 → 链接小卡片
            if (window.ChatLinkCards) ChatLinkCards.decorate(article.querySelector('.forum-thread-content'));
        }

        const postsList = document.getElementById('forumPostsList');
        if (postsList) {
            const posts = data.posts || [];
            if (posts.length === 0) {
                postsList.innerHTML = '<div class="forum-empty">暂无回复，快来抢沙发</div>';
            } else {
                postsList.innerHTML = posts.map(p => this.renderPostItem(p, thread)).join('');
                this.bindPostActions(postsList, thread);
                // 回复里的 B 站视频链接 → 卡片
                this.decorateBiliCards(postsList);
                // 回复里的 QQ 群号 → 群名片
                if (window.ChatGroupCards) ChatGroupCards.decorate(postsList);
                // 回复里的普通网址 / 插入的链接 → 链接小卡片
                if (window.ChatLinkCards) ChatLinkCards.decorate(postsList);
            }
        }
        this.renderPager('forumPostsPager', data.page, data.pageSize, data.totalPosts, (p) => this.goThread(thread.id, p));

        // 论坛后台「回复管理」：同一份帖子数据同时渲染到管理列表
        if (this.currentView === 'admin' && String(this.adminCurrentThreadId) === String(thread.id)) {
            this.renderAdminPosts(thread, data.posts || []);
        }

        const replyBox = document.querySelector('.forum-reply-box');
        if (replyBox) {
            if (thread.locked) {
                replyBox.style.opacity = '.5';
                replyBox.style.pointerEvents = 'none';
                const h4 = replyBox.querySelector('h4');
                if (h4) h4.textContent = '该帖子已被锁定，无法回复';
                this.cancelReplyTo();
            } else {
                replyBox.style.opacity = '';
                replyBox.style.pointerEvents = '';
                this.cancelReplyTo();
            }
        }
    },

    /* ===== 创作阅读器：漫画 / 小说 / 画作 ===== */
    initWorkReaders() {
        if (this._workReadersBound) return;
        this._workReadersBound = true;
        this._novelChapters = [];
        this._novelIndex = 0;
        this._novelFontSize = 17;

        document.querySelectorAll('[data-reader-close]').forEach(btn => {
            btn.addEventListener('click', () => this.closeReader());
        });
        const tocBtn = document.getElementById('forumNovelTocBtn');
        if (tocBtn) {
            tocBtn.addEventListener('click', () => {
                const reader = document.getElementById('forumNovelReader');
                if (reader) reader.classList.toggle('toc-open');
            });
        }
        const fontMinus = document.getElementById('forumNovelFontMinus');
        if (fontMinus) fontMinus.addEventListener('click', () => this.setNovelFontSize((this._novelFontSize || 17) - 1));
        const fontPlus = document.getElementById('forumNovelFontPlus');
        if (fontPlus) fontPlus.addEventListener('click', () => this.setNovelFontSize((this._novelFontSize || 17) + 1));
        const prev = document.getElementById('forumNovelPrev');
        if (prev) prev.addEventListener('click', () => this.goNovelChapter((this._novelIndex || 0) - 1));
        const next = document.getElementById('forumNovelNext');
        if (next) next.addEventListener('click', () => this.goNovelChapter((this._novelIndex || 0) + 1));
        const artImg = document.getElementById('forumArtViewerImg');
        if (artImg) {
            artImg.addEventListener('click', () => {
                const body = document.getElementById('forumArtViewerBody');
                if (body) body.classList.toggle('zoomed');
            });
        }
        document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
            const anyOpen = Array.from(document.querySelectorAll('.forum-reader')).some(el => !el.hidden);
            if (anyOpen) this.closeReader();
        });
    },

    openWorkReader(type, work) {
        if (!work) return;
        if (type === 'comic') return this.openComicReader(work);
        if (type === 'novel') return this.openNovelReader(work);
        return this.openArtViewer(work);
    },

    showReader(id) {
        document.querySelectorAll('.forum-reader').forEach(el => { el.hidden = el.id !== id; });
        const reader = document.getElementById(id);
        if (reader) reader.hidden = false;
        document.body.classList.add('forum-reader-open');
    },

    closeReader() {
        document.querySelectorAll('.forum-reader').forEach(el => { el.hidden = true; });
        document.body.classList.remove('forum-reader-open');
        const novelReader = document.getElementById('forumNovelReader');
        if (novelReader) novelReader.classList.remove('toc-open');
        const artBody = document.getElementById('forumArtViewerBody');
        if (artBody) artBody.classList.remove('zoomed');
        const comicWrap = document.getElementById('forumComicPages');
        if (comicWrap) comicWrap.onscroll = null;
    },

    async openComicReader(work) {
        if (!work || !work.id) return;
        this.showReader('forumComicReader');
        const titleEl = document.getElementById('forumComicReaderTitle');
        if (titleEl) titleEl.textContent = work.title || '漫画';
        const wrap = document.getElementById('forumComicPages');
        const counter = document.getElementById('forumComicCounter');
        if (!wrap) return;
        wrap.innerHTML = '<div class="forum-reader-loading">加载中...</div>';
        if (counter) counter.textContent = '0 / 0';
        try {
            const res = await fetch('/api/fan/works/' + encodeURIComponent(work.id) + '?type=novel', { credentials: 'same-origin' });
            const data = await res.json();
            const pages = (res.ok && data.success && data.data && Array.isArray(data.data.pages)) ? data.data.pages : [];
            const urls = pages.map(p => p && (p.imageUrl || p.cover || p.src || p.url))
                .filter(Boolean).map(u => this.fanCoverUrl(u));
            if (!urls.length) {
                wrap.innerHTML = '<div class="forum-reader-empty">暂无漫画页面</div>';
                return;
            }
            wrap.innerHTML = urls.map((u, i) =>
                `<img src="${this.escAttr(u)}" alt="第 ${i + 1} 页" loading="lazy" data-page-index="${i}" onerror="this.style.visibility='hidden'">`
            ).join('');
            if (counter) counter.textContent = '1 / ' + urls.length;
            wrap.scrollTop = 0;
            wrap.onscroll = () => {
                const imgs = wrap.querySelectorAll('img');
                let cur = 1;
                const base = wrap.getBoundingClientRect().top;
                imgs.forEach((img, i) => {
                    if (img.getBoundingClientRect().top - base <= 80) cur = i + 1;
                });
                if (counter) counter.textContent = cur + ' / ' + imgs.length;
            };
        } catch (e) {
            wrap.innerHTML = '<div class="forum-reader-empty">加载失败</div>';
        }
    },

    async openNovelReader(work) {
        if (!work || !work.id) return;
        this.showReader('forumNovelReader');
        const titleEl = document.getElementById('forumNovelReaderTitle');
        if (titleEl) titleEl.textContent = work.title || '小说';
        const body = document.getElementById('forumNovelChapters');
        const toc = document.getElementById('forumNovelToc');
        if (body) body.innerHTML = '<div class="forum-reader-loading">加载中...</div>';
        if (toc) toc.innerHTML = '';
        this.setNovelFontSize(this._novelFontSize || 17);
        try {
            const res = await fetch('/api/fan/works/' + encodeURIComponent(work.id) + '?type=novel', { credentials: 'same-origin' });
            const data = await res.json();
            const list = (res.ok && data.success && data.data && Array.isArray(data.data.chapters)) ? data.data.chapters : [];
            const chapters = list.filter(c => c && !c.hidden);
            if (!chapters.length) {
                if (body) body.innerHTML = '<div class="forum-reader-empty">暂无公开章节</div>';
                return;
            }
            this._novelChapters = chapters;
            this._novelIndex = 0;
            if (toc) {
                toc.innerHTML = chapters.map((c, i) =>
                    `<button type="button" class="forum-novel-toc-item${i === 0 ? ' active' : ''}" data-chapter-index="${i}">${this.esc(c.title || ('第 ' + (i + 1) + ' 章'))}</button>`
                ).join('');
                toc.querySelectorAll('[data-chapter-index]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        this.goNovelChapter(parseInt(btn.dataset.chapterIndex, 10));
                        const reader = document.getElementById('forumNovelReader');
                        if (reader) reader.classList.remove('toc-open');
                    });
                });
            }
            if (body) {
                body.innerHTML = chapters.map((c, i) => `
                    <section class="forum-novel-chapter" data-chapter-index="${i}">
                        <h2 class="forum-novel-chapter-title">${this.esc(c.title || ('第 ' + (i + 1) + ' 章'))}</h2>
                        <div class="forum-novel-chapter-content"></div>
                    </section>`).join('');
                body.querySelectorAll('.forum-novel-chapter-content').forEach((el, i) => {
                    const raw = chapters[i].contentHtml || chapters[i].html || chapters[i].content || chapters[i].text || chapters[i].body || '';
                    if (!raw) {
                        el.textContent = '（暂无内容）';
                        el.classList.add('is-empty');
                    } else if (/<[a-z][\s\S]*>/i.test(String(raw))) {
                        el.innerHTML = this.sanitizeWithEmoji(raw);
                    } else {
                        el.textContent = raw;
                        el.classList.add('is-plain');
                    }
                });
                body.onscroll = () => {
                    const sections = body.querySelectorAll('.forum-novel-chapter');
                    let idx = 0;
                    const base = body.getBoundingClientRect().top + 30;
                    sections.forEach((sec, i) => {
                        if (sec.getBoundingClientRect().top <= base) idx = i;
                    });
                    this.setNovelIndex(idx);
                };
                body.scrollTop = 0;
            }
            this.setNovelIndex(0);
        } catch (e) {
            if (body) body.innerHTML = '<div class="forum-reader-empty">加载失败</div>';
        }
    },

    setNovelIndex(index) {
        const total = (this._novelChapters || []).length;
        if (!total) return;
        const idx = Math.max(0, Math.min(total - 1, index));
        this._novelIndex = idx;
        const label = document.getElementById('forumNovelChapterLabel');
        if (label) label.textContent = '第 ' + (idx + 1) + ' 章';
        document.querySelectorAll('#forumNovelToc [data-chapter-index]').forEach((b, i) => {
            b.classList.toggle('active', i === idx);
        });
        const prev = document.getElementById('forumNovelPrev');
        if (prev) prev.disabled = idx <= 0;
        const next = document.getElementById('forumNovelNext');
        if (next) next.disabled = idx >= total - 1;
    },

    goNovelChapter(index) {
        const total = (this._novelChapters || []).length;
        if (!total) return;
        const idx = Math.max(0, Math.min(total - 1, index));
        const body = document.getElementById('forumNovelChapters');
        const section = body && body.querySelector(`.forum-novel-chapter[data-chapter-index="${idx}"]`);
        if (body && section) {
            body.scrollTo({ top: section.offsetTop, behavior: 'smooth' });
        }
        this.setNovelIndex(idx);
    },

    setNovelFontSize(size) {
        this._novelFontSize = Math.max(14, Math.min(26, size));
        const el = document.getElementById('forumNovelChapters');
        if (el) el.style.setProperty('--novel-fs', this._novelFontSize + 'px');
    },

    openArtViewer(work) {
        if (!work) return;
        this.showReader('forumArtViewer');
        const titleEl = document.getElementById('forumArtViewerTitle');
        if (titleEl) titleEl.textContent = work.title || '画作';
        const img = document.getElementById('forumArtViewerImg');
        if (img) img.src = work.cover ? this.fanCoverUrl(work.cover) : '';
        const body = document.getElementById('forumArtViewerBody');
        if (body) { body.classList.remove('zoomed'); body.scrollTop = 0; }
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
            this.cancelReplyTo();
            
            if (this.currentThreadId === data.threadId) {
                this.loadThread(this.currentThreadId, this.threadPage);
            }
        } else if (this.active && this.currentThreadId === data.threadId) {
            
            const postsList = document.getElementById('forumPostsList');
            if (postsList) {
                const empty = postsList.querySelector('.forum-empty');
                if (empty) empty.remove();
                const thread = { locked: false };
                if (post.parentId) {
                    const parent = postsList.querySelector(`.forum-post-item[data-post-id="${post.parentId}"]`);
                    const host = parent ? parent.lastElementChild : null;
                    let children = host ? host.querySelector('.forum-post-children') : null;
                    if (host && !children) {
                        children = document.createElement('div');
                        children.className = 'forum-post-children';
                        host.appendChild(children);
                    }
                    if (children) {
                        const tmp = document.createElement('div');
                        tmp.innerHTML = this.renderPostItem(post, thread, true);
                        if (tmp.firstChild) children.appendChild(tmp.firstChild);
                        this.bindPostActions(children, thread);
                    }
                } else {
                    const tmp = document.createElement('div');
                    tmp.innerHTML = this.renderPostItem(post, thread);
                    if (tmp.firstChild) {
                        postsList.appendChild(tmp.firstChild);
                        this.bindPostActions(postsList, thread);
                    }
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

    handleThreadEdited(data) {
        if (!data || !data.success) return;
        if (this._returnToThreadAfterEdit) {
            this._returnToThreadAfterEdit = false;
            this.showView('thread');
            this.loadThread(data.threadId, 1);
            this.toast('帖子已更新', 'success');
            return;
        }
        if (this.currentThreadId === data.threadId) {
            const y = window.scrollY;
            this.loadThread(data.threadId, this.threadPage);
            setTimeout(() => { window.scrollTo(0, y); }, 120);
        }
    },

    handlePostEdited(data) {
        if (!data || !data.success) return;
        if (this.currentThreadId !== data.threadId) return;
        const item = document.querySelector('.forum-post-item[data-post-id="' + data.postId + '"]');
        if (item) {
            const contentEl = item.querySelector('.forum-post-content');
            if (contentEl) contentEl.innerHTML = this.sanitizeWithEmoji(data.content || '');
        }
        const input = document.getElementById('forumReplyContent');
        if (input && this._editingPostId === data.postId) {
            this._editingPostId = null;
            input.value = '';
            const btn = document.getElementById('forumReplySubmitBtn');
            if (btn) btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发表回复';
            this.toast('回复已更新', 'success');
        }
    },

    handleThreadPinned(data) {
        if (!data || !data.success) return;
        this.toast(data.pinned ? '已置顶' : '已取消置顶', 'success');
        if (this.currentThreadId === data.threadId) this.loadThread(this.currentThreadId, this.threadPage);
        if (this.currentView === 'admin') this.loadAdminThreads();
        // 首页/板块页需要在顶部置顶区即时体现
        if (this.currentView === 'home') this.loadHome();
        else if (this.currentView === 'board') this.loadBoard(this.currentBoardId, this.boardPage);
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

    // 客户端类型：Toy/原生客户端会在 UA 或全局变量中标识；网页版默认 web
    _getClientType() {
        if (window.__XH_CLIENT_TYPE__) return window.__XH_CLIENT_TYPE__;
        try {
            const ua = navigator.userAgent || '';
            if (/XiaoheiwoApp|小黑窝客户端|xh-app/i.test(ua)) return 'app';
            if (/Toy/i.test(ua)) return 'toy';
        } catch (e) {}
        return 'web';
    },

    // 收到"需要访问密码"：弹出密码框，验证后缓存并重载
    handleThreadPasswordRequired(data) {
        if (!data || !data.threadId) return;
        const preview = data.preview || {};
        const title = preview.title || '加密帖子';
        const tip = '「' + title + '」设置了访问密码，请输入后查看';
        const input = window.prompt(tip, '');
        if (input === null) { this.goBackFromThread && this.goBackFromThread(); return; }
        const code = String(input).trim();
        if (!code) { this.toast('密码不能为空', 'error'); return; }
        if (!this._threadPasswords) this._threadPasswords = {};
        this._threadPasswords[data.threadId] = code;
        this.loadThread(data.threadId, 1);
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
                        (t.excerpt ? `<div class="forum-thread-excerpt">${this.esc(this.stripHtml(t.excerpt))}</div>` : '') + '</div></div><div class="forum-thread-stats"');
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
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) {
            this.toast('请先登录', 'error');
            return;
        }
        const boardSelect = document.getElementById('forumEditorBoard');
        const titleInput = document.getElementById('forumEditorTitle');
        const contentEl = document.getElementById('forumEditorContent');
        if (!boardSelect || !titleInput || !contentEl) return;

        const boardId = boardSelect.value;
        const title = titleInput.value.trim();
        // 剔除编辑器内的删除角标，避免发布后残留到正文
        const contentClone = contentEl.cloneNode(true);
        contentClone.querySelectorAll('.forum-post-plugin-card-del').forEach(n => n.remove());
        const content = contentClone.innerHTML.trim();
        const plain = (contentEl.textContent || '').trim();
        const hasImage = !!contentEl.querySelector('img');

        if (!boardId) { this.toast('请选择板块', 'error'); return; }
        if (!title) { this.toast('请输入标题', 'error'); return; }
        if (!plain && !hasImage) { this.toast('请输入内容', 'error'); return; }
        if (title.length > 256) { this.toast('标题过长（最多256字符）', 'error'); return; }
        if (plain.length > 20000) { this.toast('正文过长（最多20000字符）', 'error'); return; }

        this._threadSubmitting = true;
        const btn = document.getElementById('forumEditorSubmitBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发布中...'; }

        // 发布工作台设置（封面 / 图标 / 主题 / 可见范围等）
        let publishSettings = null;
        const panel = document.getElementById('forumPublishPanel');
        if (panel && !panel.hidden && window.PublishUI) {
            publishSettings = PublishUI.collect(panel, 'fp');
            publishSettings.name = publishSettings.name || title;
        }

        const editingThreadId = this._editingThreadId;
        if (editingThreadId) {
            this._returnToThreadAfterEdit = true;
            window.WebSocketManager.send({
                type: 'edit_forum_thread',
                data: { threadId: editingThreadId, title: title, content: content, timestamp: Date.now() }
            });
            this.resetForumEditState();
            if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 保存中...'; }
        } else {
            window.WebSocketManager.send({
                type: 'create_forum_thread',
                data: {
                    boardId: boardId,
                    title: title,
                    content: content,
                    contentType: 'html',
                    tags: [],
                    publishSettings: publishSettings,
                    timestamp: Date.now()
                }
            });
        }

        setTimeout(() => {
            this._threadSubmitting = false;
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发布帖子'; }
        }, 1500);
    },

    initCreateHub() {
        if (this._createHubBound) return;
        this._createHubBound = true;
        this._comicFiles = [];
        this._artFile = null;
        this._editorMode = 'post';
        this._createType = 'art';

        const modes = document.getElementById('forumEditorModes');
        if (modes) {
            modes.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-editor-mode]');
                if (btn) this.setEditorMode(btn.dataset.editorMode);
            });
        }

        const types = document.getElementById('forumCreateTypes');
        if (types) {
            types.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-create-type]');
                if (btn) this.setCreateType(btn.dataset.createType);
            });
        }

        const fileInput = document.getElementById('forumComicFiles');
        if (fileInput) {
            fileInput.addEventListener('change', () => this.addComicFiles(fileInput.files));
        }
        const list = document.getElementById('forumComicList');
        if (list) {
            list.addEventListener('click', (e) => {
                const rm = e.target.closest('[data-comic-remove]');
                if (!rm) return;
                const i = parseInt(rm.dataset.comicRemove, 10);
                if (!isNaN(i)) { this._comicFiles.splice(i, 1); this.renderComicList(); }
            });
        }
        const publishBtn = document.getElementById('forumComicPublishBtn');
        if (publishBtn) publishBtn.addEventListener('click', () => this.publishComic());

        const artFile = document.getElementById('forumArtFile');
        if (artFile) {
            artFile.addEventListener('change', () => this.setArtFile(artFile.files && artFile.files[0]));
        }
        const artDesc = document.getElementById('forumArtDesc');
        if (artDesc) {
            artDesc.addEventListener('input', () => {
                const count = document.getElementById('forumArtDescCount');
                if (count) count.textContent = String(Math.max(0, 1000 - artDesc.value.length));
            });
        }
        const artRemove = document.getElementById('forumArtRemove');
        if (artRemove) artRemove.addEventListener('click', () => this.setArtFile(null));
        const artPublish = document.getElementById('forumArtPublishBtn');
        if (artPublish) artPublish.addEventListener('click', () => this.publishArt());

        const novelAdd = document.getElementById('forumNovelAddChapter');
        if (novelAdd) novelAdd.addEventListener('click', () => this.addNovelChapter());
        const novelChapters = document.getElementById('forumNovelChapters');
        if (novelChapters) {
            novelChapters.addEventListener('click', (e) => {
                const ex = e.target.closest('[data-novel-expand]');
                if (ex) {
                    this.openNovelFullscreen(ex.closest('.forum-novel-chapter'));
                    return;
                }
                const rm = e.target.closest('[data-novel-remove]');
                if (!rm) return;
                const items = novelChapters.querySelectorAll('.forum-novel-chapter');
                if (items.length <= 1) { this.toast('至少保留一章', 'info'); return; }
                rm.closest('.forum-novel-chapter').remove();
                this.reindexNovelChapters();
            });
        }
        const novelPublish = document.getElementById('forumNovelPublishBtn');
        if (novelPublish) novelPublish.addEventListener('click', () => this.publishNovel());

        // 小说 / 漫画封面
        ['Novel', 'Comic'].forEach((kind) => {
            const key = kind.toLowerCase();
            const input = document.getElementById('forum' + kind + 'CoverFile');
            if (input) input.addEventListener('change', () => this.setWorkCover(key, input.files && input.files[0]));
            const remove = document.getElementById('forum' + kind + 'CoverRemove');
            if (remove) remove.addEventListener('click', () => this.setWorkCover(key, null));
        });

        // 小说章节全屏编辑
        const fsClose = document.getElementById('forumNovelFsClose');
        if (fsClose) fsClose.addEventListener('click', () => this.closeNovelFullscreen());
        const fsDone = document.getElementById('forumNovelFsDone');
        if (fsDone) fsDone.addEventListener('click', () => this.closeNovelFullscreen());
        const fsOverlay = document.getElementById('forumNovelFullscreen');
        if (fsOverlay) {
            fsOverlay.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') this.closeNovelFullscreen();
            });
        }
        ['forumNovelFsTitle', 'forumNovelFsContent'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', () => this.syncNovelFullscreen());
        });
    },

    setEditorMode(mode) {
        const m = mode === 'create' ? 'create' : 'post';
        this._editorMode = m;
        const shell = document.querySelector('.forum-editor-shell');
        if (shell) shell.classList.toggle('mode-create', m === 'create');
        document.body.classList.toggle('forum-creating', m === 'create');
        // 帖子区与创作区严格互斥
        ['.forum-editor-title-row', '.forum-editor-toolbar', '#forumEditorContent', '#forumEditorPreview', '.forum-editor-foot'].forEach((sel) => {
            const el = document.querySelector(sel);
            if (el) el.style.display = m === 'create' ? 'none' : '';
        });
        document.querySelectorAll('#forumEditorModes .forum-editor-mode-tab').forEach(b => {
            b.classList.toggle('active', b.dataset.editorMode === m);
        });
        const pane = document.getElementById('forumCreatePane');
        if (pane) pane.hidden = m !== 'create';
        const board = document.getElementById('forumEditorBoard');
        if (board) {
            if (m === 'create') {
                if (!Array.from(board.options).some(o => o.value === 'tech_share')) {
                    const opt = document.createElement('option');
                    opt.value = 'tech_share';
                    opt.textContent = '创作分享';
                    board.appendChild(opt);
                }
                board.value = 'tech_share';
                board.disabled = true;
            } else {
                board.disabled = false;
            }
        }
        if (m === 'create') {
            this.setCreateType(this._createType || 'art');
            this.hideCreateStatus();
        }
    },

    setCreateType(type) {
        const t = ['art', 'novel', 'comic', 'poster', 'lihui'].includes(type) ? type : 'art';
        this._createType = t;
        document.querySelectorAll('#forumCreateTypes .forum-create-type').forEach(b => {
            b.classList.toggle('active', b.dataset.createType === t);
        });
        document.querySelectorAll('.forum-create-panel').forEach(p => {
            p.hidden = p.dataset.createPanel !== t;
        });
        if (t === 'poster' || t === 'lihui') this.requestOfficialGallery();
    },

    initOfficialGalleryUI() {
        if (this._officialUIBound) return;
        this._officialUIBound = true;
        this._officialGallery = { poster: [], lihui: [] };

        ['forumOfficialGridPoster', 'forumOfficialGridLihui'].forEach((id) => {
            const grid = document.getElementById(id);
            if (!grid) return;
            grid.addEventListener('click', (e) => {
                const card = e.target.closest('[data-official-index]');
                if (!card) return;
                const kind = card.dataset.officialKind;
                const idx = parseInt(card.dataset.officialIndex, 10);
                const list = (this._officialGallery && this._officialGallery[kind]) || [];
                const item = list[idx];
                if (item) this.openOfficialViewer(item);
            });
        });

        const viewer = document.getElementById('forumOfficialViewer');
        if (viewer) {
            viewer.addEventListener('click', (e) => {
                if (e.target.closest('[data-official-close]')) this.closeOfficialViewer();
            });
        }
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && viewer && !viewer.hidden) this.closeOfficialViewer();
        });

        // 后台：分类切换 / 选图 / 上传 / 刷新 / 列表操作
        const kindSelect = document.getElementById('forumAdminOfficialKind');
        if (kindSelect) kindSelect.addEventListener('change', () => this.renderAdminOfficialList());

        const fileInput = document.getElementById('forumAdminOfficialFile');
        if (fileInput) {
            fileInput.addEventListener('change', () => {
                const label = document.getElementById('forumAdminOfficialFileName');
                const file = fileInput.files && fileInput.files[0];
                if (label) label.textContent = file ? file.name : '未选择文件';
            });
        }

        const uploadBtn = document.getElementById('forumAdminOfficialUploadBtn');
        if (uploadBtn) uploadBtn.addEventListener('click', () => this.uploadAdminOfficial());

        const refreshBtn = document.getElementById('forumAdminOfficialRefreshBtn');
        if (refreshBtn) refreshBtn.addEventListener('click', () => this.loadAdminOfficial(true));

        const list = document.getElementById('forumAdminOfficialList');
        if (list) {
            list.addEventListener('click', (e) => {
                const btn = e.target.closest('[data-official-action]');
                if (!btn) return;
                const itemEl = btn.closest('[data-official-admin-id]');
                if (!itemEl) return;
                this.operateAdminOfficial(btn.dataset.officialAction, itemEl.dataset.officialAdminId);
            });
        }

        // 页面初始化后预载一次，进入创作板块时无需再等
        setTimeout(() => this.requestOfficialGallery(true), 600);

        window.addEventListener('resize', () => {
            document.querySelectorAll('.forum-creative-masonry').forEach(grid => this.layoutCreativeMasonry(grid));
        });

        // 列表重绘后自动重排瀑布流（覆盖手机端等其它渲染路径）
        const boardList = document.getElementById('forumBoardThreads');
        if (boardList && window.MutationObserver) {
            const observer = new MutationObserver(() => {
                clearTimeout(this._masonryTimer);
                this._masonryTimer = setTimeout(() => {
                    this.applyCreativeMasonry(boardList);
                    setTimeout(() => this.applyCreativeMasonry(boardList), 400);
                }, 60);
            });
            observer.observe(boardList, { childList: true });
        }
    },

    siteBase() {
        const p = location.pathname || '/';
        const idx = p.indexOf('/chat');
        return idx >= 0 ? p.slice(0, idx + 1) : '/';
    },

    officialImageUrl(src) {
        const raw = String(src || '').trim();
        if (!raw) return '';
        if (/^(https?:)?\/\//i.test(raw) || raw.startsWith('data:')) return raw;
        if (raw.startsWith('/xiaoheiwo/')) return raw;
        if (raw.startsWith('/')) return raw;
        return this.siteBase() + raw;
    },

    requestOfficialGallery(force) {
        if (!window.WebSocketManager || typeof window.WebSocketManager.send !== 'function') return;
        if (this._officialLoading && !force) return;
        // 数据刚拉过就不再重复请求，避免渲染触发请求、请求回来又渲染的死循环
        if (!force && this._officialLoadedAt && Date.now() - this._officialLoadedAt < 30000) return;
        this._officialLoading = true;
        const stamp = Date.now();
        this._officialReqStamp = stamp;
        window.WebSocketManager.send({ type: 'get_official_gallery', data: { timestamp: stamp } });
        setTimeout(() => {
            this._officialLoading = false;
            // 首次进入未拿到数据时自动重试，避免必须点官方标签才加载
            if (this._officialReqStamp === stamp && !this._officialLoadedAt && (this._officialRetry || 0) < 3) {
                this._officialRetry = (this._officialRetry || 0) + 1;
                this.requestOfficialGallery(true);
            }
        }, force ? 800 : 1500);
    },

    // 创作板块打开时确保官方素材已加载：没拿到就轮询请求，直到有数据
    ensureOfficialGallery() {
        const hasData = this._officialGallery && ((this._officialGallery.poster || []).length || (this._officialGallery.lihui || []).length);
        if (hasData) {
            if (this._officialPollTimer) { clearInterval(this._officialPollTimer); this._officialPollTimer = null; }
            return;
        }
        if (this._officialPollTimer) return;
        let tries = 0;
        const poll = () => {
            const loaded = this._officialGallery && ((this._officialGallery.poster || []).length || (this._officialGallery.lihui || []).length);
            if (loaded || tries++ > 20) {
                clearInterval(this._officialPollTimer);
                this._officialPollTimer = null;
                return;
            }
            this._officialLoadedAt = 0;
            this.requestOfficialGallery(true);
        };
        poll();
        this._officialPollTimer = setInterval(poll, 1000);
    },

    handleOfficialGallery(data) {
        this._officialLoading = false;
        if (!data || !data.success || !data.gallery) return;
        this._officialLoadedAt = Date.now();
        this._officialGallery = {
            poster: Array.isArray(data.gallery.poster) ? data.gallery.poster : [],
            lihui: Array.isArray(data.gallery.lihui) ? data.gallery.lihui : []
        };
        this.renderOfficialGrid('poster');
        this.renderOfficialGrid('lihui');
        const adminPanel = document.getElementById('forumAdminOfficial');
        if (adminPanel && adminPanel.style.display !== 'none') this.renderAdminOfficialList();
        // 创作板块正在展示时，数据到达后立即重绘（无需再点官方标签）
        const view = document.getElementById('forumViewBoard');
        const boardVisible = view ? view.offsetParent !== null : false;
        if (boardVisible && this._creativeThreads && (this._creativeCat === 'poster' || this._creativeCat === 'lihui' || this._creativeCat === 'all')) {
            const list = document.getElementById('forumBoardThreads');
            if (list) {
                const main = document.querySelector('.forum-main');
                const scrollTop = main ? main.scrollTop : 0;
                list.innerHTML = this.renderCreativeBoard(this._creativeThreads || []);
                this.bindCreativeBoardClick(list);
                this.applyCreativeMasonry(list);
                if (main) main.scrollTop = scrollTop;
            }
        }
    },

    officialCardsHtml(kind, withBadge, silentWhenEmpty) {
        const items = (this._officialGallery && this._officialGallery[kind]) || [];
        if (!items.length) {
            if (silentWhenEmpty) return '';
            const tip = this._officialLoading
                ? '正在加载官方素材...'
                : (kind === 'poster' ? '后台还没有上传官方海报' : '后台还没有上传官方立绘');
            return `<div class="forum-empty">${this.esc(tip)}</div>`;
        }
        const badgeLabel = kind === 'poster' ? '官方海报' : '官方立绘';
        return items.map((item, i) => {
            const title = item.title || badgeLabel;
            return `
                <button class="forum-official-card" type="button" data-official-kind="${kind}" data-official-index="${i}" title="${this.escAttr(title)}">
                    <img src="${this.escAttr(this.officialImageUrl(item.thumb || item.src))}" alt="${this.escAttr(title)}" loading="lazy" decoding="async">
                    ${withBadge ? `<span class="forum-official-card-badge">${badgeLabel}</span>` : ''}
                    <span class="forum-official-card-title">${this.esc(title)}</span>
                </button>
            `;
        }).join('');
    },

    renderOfficialGrid(kind) {
        const grid = document.getElementById(kind === 'poster' ? 'forumOfficialGridPoster' : 'forumOfficialGridLihui');
        if (!grid) return;
        grid.innerHTML = this.officialCardsHtml(kind);
    },

    openOfficialViewer(item) {
        const box = document.getElementById('forumOfficialViewer');
        const img = document.getElementById('forumOfficialViewerImg');
        const cap = document.getElementById('forumOfficialViewerCaption');
        if (!box || !img) return;
        img.src = this.officialImageUrl(item.src);
        img.alt = item.title || '官方素材';
        if (cap) cap.textContent = item.title || '';
        box.hidden = false;
        document.body.classList.add('forum-official-viewer-open');
    },

    closeOfficialViewer() {
        const box = document.getElementById('forumOfficialViewer');
        const img = document.getElementById('forumOfficialViewerImg');
        if (box) box.hidden = true;
        if (img) img.removeAttribute('src');
        document.body.classList.remove('forum-official-viewer-open');
    },

    loadAdminOfficial(force) {
        this.requestOfficialGallery(!!force);
        this.renderAdminOfficialList();
    },

    renderAdminOfficialList() {
        const wrap = document.getElementById('forumAdminOfficialList');
        if (!wrap) return;
        const kind = (document.getElementById('forumAdminOfficialKind') || {}).value || 'poster';
        const items = (this._officialGallery && this._officialGallery[kind]) || [];
        if (!items.length) {
            wrap.innerHTML = '<div class="forum-empty">这个分类还没有素材，选一张图片上传吧</div>';
            return;
        }
        wrap.innerHTML = items.map((item, i) => {
            const title = item.title || '未命名素材';
            return `
                <div class="forum-official-admin-item" data-official-admin-id="${this.escAttr(String(item.id || ''))}">
                    <img src="${this.escAttr(this.officialImageUrl(item.thumb || item.src))}" alt="${this.escAttr(title)}" loading="lazy" decoding="async">
                    <div class="forum-official-admin-meta">
                        <span class="forum-official-admin-title">${this.esc(title)}</span>
                        <span class="forum-official-admin-src">${this.esc(item.group || '')}</span>
                    </div>
                    <div class="forum-official-admin-actions">
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" type="button" data-official-action="up" ${i === 0 ? 'disabled' : ''} title="上移"><i class="fas fa-arrow-up"></i></button>
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" type="button" data-official-action="down" ${i === items.length - 1 ? 'disabled' : ''} title="下移"><i class="fas fa-arrow-down"></i></button>
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" type="button" data-official-action="delete"><i class="fas fa-trash"></i> 删除</button>
                    </div>
                </div>
            `;
        }).join('');
    },

    async uploadAdminOfficial() {
        const input = document.getElementById('forumAdminOfficialFile');
        const btn = document.getElementById('forumAdminOfficialUploadBtn');
        const file = input && input.files && input.files[0];
        if (!file) { this.toast('请先选择图片', 'info'); return; }
        if (!/^image\//.test(file.type)) { this.toast('请选择图片文件', 'error'); return; }
        const kind = (document.getElementById('forumAdminOfficialKind') || {}).value || 'poster';
        const title = ((document.getElementById('forumAdminOfficialTitle') || {}).value || '').trim();
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 上传中...'; }
        try {
            const dataUrl = await this.readFileAsDataUrl(file);
            window.WebSocketManager.send({
                type: 'admin_official_upload',
                data: { kind, title, fileName: file.name, fileData: dataUrl }
            });
            if (input) input.value = '';
            const label = document.getElementById('forumAdminOfficialFileName');
            if (label) label.textContent = '未选择文件';
            const titleInput = document.getElementById('forumAdminOfficialTitle');
            if (titleInput) titleInput.value = '';
        } catch (e) {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-cloud-upload-alt"></i> 上传'; }
            this.toast('读取图片失败', 'error');
        }
    },

    operateAdminOfficial(action, id) {
        const kind = (document.getElementById('forumAdminOfficialKind') || {}).value || 'poster';
        if (!id) return;
        if (action === 'delete') {
            if (!window.confirm('确定删除这张官方素材？')) return;
            window.WebSocketManager.send({ type: 'admin_official_delete', data: { kind, id } });
        } else if (action === 'up' || action === 'down') {
            window.WebSocketManager.send({ type: 'admin_official_move', data: { kind, id, dir: action } });
        }
    },

    async setWorkCover(kind, file) {
        const isNovel = kind === 'novel';
        const prefix = isNovel ? 'forumNovel' : 'forumComic';
        const stateKey = isNovel ? '_novelCoverDataUrl' : '_comicCoverDataUrl';
        this[stateKey] = '';
        const input = document.getElementById(prefix + 'CoverFile');
        if (input) input.value = '';
        const img = document.getElementById(prefix + 'CoverImg');
        const placeholder = document.querySelector(`.forum-cover-picker[for="${prefix}CoverFile"] .forum-cover-placeholder`);
        const remove = document.getElementById(prefix + 'CoverRemove');
        if (!file) {
            if (img) { img.hidden = true; img.removeAttribute('src'); }
            if (placeholder) placeholder.hidden = false;
            if (remove) remove.hidden = true;
            return;
        }
        if (!/^image\//.test(file.type)) { this.toast('请选择图片文件', 'error'); return; }
        try {
            const dataUrl = await this.readFileAsDataUrl(file);
            this[stateKey] = dataUrl;
            if (img) { img.src = dataUrl; img.hidden = false; }
            if (placeholder) placeholder.hidden = true;
            if (remove) remove.hidden = false;
        } catch (e) {
            this.toast('读取图片失败', 'error');
        }
    },

    /* ---------- 画作：上传图片 ---------- */
    async setArtFile(file) {
        this._artFile = file || null;
        this._artDataUrl = '';
        const input = document.getElementById('forumArtFile');
        if (input) input.value = '';
        const preview = document.getElementById('forumArtPreview');
        const img = document.getElementById('forumArtPreviewImg');
        if (!file) {
            if (preview) preview.hidden = true;
            if (img) img.removeAttribute('src');
            return;
        }
        if (!/^image\//.test(file.type)) {
            this.toast('请选择图片文件', 'error');
            this._artFile = null;
            return;
        }
        try {
            const dataUrl = await this.readFileAsDataUrl(file);
            if (this._artFile !== file) return;
            this._artDataUrl = dataUrl;
            if (img) img.src = dataUrl;
            if (preview) preview.hidden = false;
        } catch (e) {
            this.toast('读取图片失败', 'error');
            this._artFile = null;
        }
    },

    async publishArt() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) { this.toast('请先登录', 'error'); return; }
        if (!this._artFile) { this.toast('请先选择一张画作图片', 'error'); return; }
        const title = ((document.getElementById('forumArtTitle') || {}).value || '').trim() || '未命名画作';
        const desc = ((document.getElementById('forumArtDesc') || {}).value || '').trim();
        const tagsRaw = ((document.getElementById('forumArtTags') || {}).value || '').trim();
        const tags = tagsRaw ? tagsRaw.split(/[\s,，]+/).filter(Boolean).slice(0, 8) : [];
        const btn = document.getElementById('forumArtPublishBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发布中...'; }
        try {
            const uploadDataUrl = this._artDataUrl || await this.readFileAsDataUrl(this._artFile);
            const res = await fetch('/api/fan/works', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    type: 'art',
                    title: title,
                    description: desc,
                    tags: tags,
                    uploadDataUrl: uploadDataUrl,
                    published: true,
                    isDraft: false,
                    authorId: user.id,
                    authorNickname: user.nickname || user.username,
                    authorAvatar: user.avatar || ''
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || data.message || '发布失败');
            this.toast('画作已发布', 'success');
            this.showCreateStatus(data.threadId, title);
        } catch (e) {
            this.toast(e.message || '发布失败', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发布画作'; }
        }
    },

    /* ---------- 小说：章节编辑 ---------- */
    addNovelChapter(title, content) {
        const wrap = document.getElementById('forumNovelChapters');
        if (!wrap) return;
        const item = document.createElement('div');
        item.className = 'forum-novel-chapter';
        item.innerHTML = `
            <div class="forum-novel-chapter-head">
                <span class="forum-novel-chapter-index"></span>
                <span class="forum-novel-chapter-actions">
                    <button type="button" class="forum-novel-chapter-expand" data-novel-expand><i class="fas fa-expand"></i> 全屏</button>
                    <button type="button" class="forum-novel-chapter-remove" data-novel-remove>移除</button>
                </span>
            </div>
            <input type="text" class="forum-comic-input" data-novel-title maxlength="80" placeholder="章节标题">
            <textarea class="forum-comic-textarea" data-novel-content rows="6" placeholder="章节正文"></textarea>`;
        wrap.appendChild(item);
        const titleEl = item.querySelector('[data-novel-title]');
        const contentEl = item.querySelector('[data-novel-content]');
        if (titleEl && title) titleEl.value = title;
        if (contentEl && content) contentEl.value = content;
        this.reindexNovelChapters();
    },

    reindexNovelChapters() {
        const wrap = document.getElementById('forumNovelChapters');
        if (!wrap) return;
        const items = wrap.querySelectorAll('.forum-novel-chapter');
        items.forEach((item, i) => {
            const idx = item.querySelector('.forum-novel-chapter-index');
            if (idx) idx.textContent = '第 ' + (i + 1) + ' 章';
            const titleEl = item.querySelector('[data-novel-title]');
            if (titleEl && !titleEl.value) titleEl.placeholder = '第 ' + (i + 1) + ' 章标题';
        });
        const count = document.getElementById('forumNovelCount');
        if (count) count.textContent = String(items.length);
    },

    openNovelFullscreen(item) {
        if (!item) return;
        this._novelFsItem = item;
        const idx = item.querySelector('.forum-novel-chapter-index');
        const label = document.getElementById('forumNovelFsIndex');
        if (label) label.textContent = idx ? idx.textContent : '章节';
        const title = item.querySelector('[data-novel-title]');
        const content = item.querySelector('[data-novel-content]');
        const fsTitle = document.getElementById('forumNovelFsTitle');
        const fsContent = document.getElementById('forumNovelFsContent');
        if (fsTitle) fsTitle.value = title ? title.value : '';
        if (fsContent) fsContent.value = content ? content.value : '';
        const overlay = document.getElementById('forumNovelFullscreen');
        if (overlay) overlay.hidden = false;
        document.body.classList.add('forum-novel-fs-open');
        setTimeout(() => { if (fsContent) fsContent.focus(); }, 30);
    },

    syncNovelFullscreen() {
        const item = this._novelFsItem;
        if (!item) return;
        const title = item.querySelector('[data-novel-title]');
        const content = item.querySelector('[data-novel-content]');
        const fsTitle = document.getElementById('forumNovelFsTitle');
        const fsContent = document.getElementById('forumNovelFsContent');
        if (title && fsTitle) title.value = fsTitle.value;
        if (content && fsContent) content.value = fsContent.value;
    },

    closeNovelFullscreen() {
        this.syncNovelFullscreen();
        const overlay = document.getElementById('forumNovelFullscreen');
        if (overlay) overlay.hidden = true;
        document.body.classList.remove('forum-novel-fs-open');
        this._novelFsItem = null;
    },

    resetNovelForm() {
        this.closeNovelFullscreen();
        this.setWorkCover('novel', null);
        ['forumNovelTitle', 'forumNovelDesc', 'forumNovelTags'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const wrap = document.getElementById('forumNovelChapters');
        if (wrap) wrap.innerHTML = '';
        this.addNovelChapter();
    },

    async publishNovel() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) { this.toast('请先登录', 'error'); return; }
        const title = ((document.getElementById('forumNovelTitle') || {}).value || '').trim();
        if (!title) { this.toast('请输入小说标题', 'error'); return; }
        const desc = ((document.getElementById('forumNovelDesc') || {}).value || '').trim();
        const tagsRaw = ((document.getElementById('forumNovelTags') || {}).value || '').trim();
        const tags = tagsRaw ? tagsRaw.split(/[\s,，]+/).filter(Boolean).slice(0, 8) : [];
        const wrap = document.getElementById('forumNovelChapters');
        const chapters = [];
        if (wrap) {
            wrap.querySelectorAll('.forum-novel-chapter').forEach((item, i) => {
                const t = (item.querySelector('[data-novel-title]') || {}).value || '';
                const c = (item.querySelector('[data-novel-content]') || {}).value || '';
                if (String(c).trim()) {
                    chapters.push({ title: String(t).trim() || ('第 ' + (i + 1) + ' 章'), content: String(c) });
                }
            });
        }
        if (!chapters.length) { this.toast('请至少写一章正文', 'error'); return; }

        const btn = document.getElementById('forumNovelPublishBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发布中...'; }
        try {
            const res = await fetch('/api/fan/works', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    type: 'novel',
                    subMode: 'prose',
                    title: title,
                    description: desc,
                    tags: tags,
                    uploadDataUrl: this._novelCoverDataUrl || undefined,
                    chapters: chapters,
                    published: true,
                    isDraft: false,
                    authorId: user.id,
                    authorNickname: user.nickname || user.username,
                    authorAvatar: user.avatar || ''
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || data.message || '发布失败');
            this.toast('小说已发布', 'success');
            this.showCreateStatus(data.threadId, title);
        } catch (e) {
            this.toast(e.message || '发布失败', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发布小说'; }
        }
    },

    resetComicForm() {
        this._comicFiles = [];
        this.setWorkCover('comic', null);
        ['forumComicTitle', 'forumComicDesc', 'forumComicTags'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const input = document.getElementById('forumComicFiles');
        if (input) input.value = '';
        this.renderComicList();
        this.resetArtForm();
        this.resetNovelForm();
        this.hideCreateStatus();
    },

    resetArtForm() {
        ['forumArtTitle', 'forumArtTags', 'forumArtDesc'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const count = document.getElementById('forumArtDescCount');
        if (count) count.textContent = '1000';
        this.setArtFile(null);
    },

    async addComicFiles(fileList) {
        const files = Array.from(fileList || []).filter(f => /^image\//.test(f.type));
        const max = 40;
        const input = document.getElementById('forumComicFiles');
        if (input) input.value = '';
        for (const f of files) {
            if (this._comicFiles.length >= max) break;
            try {
                const dataUrl = await this.readFileAsDataUrl(f);
                this._comicFiles.push({ file: f, dataUrl: dataUrl });
            } catch (e) {}
        }
        if (files.length && this._comicFiles.length >= max) this.toast('最多 40 页', 'info');
        this.renderComicList();
    },

    renderComicList() {
        const wrap = document.getElementById('forumComicList');
        const count = document.getElementById('forumComicCount');
        const files = this._comicFiles || [];
        if (count) count.textContent = String(files.length);
        if (!wrap) return;
        if (!files.length) {
            wrap.innerHTML = '<div class="forum-comic-empty">还没有选择图片</div>';
            return;
        }
        wrap.innerHTML = files.map((item, i) => `
            <div class="forum-comic-item">
                <img src="${item.dataUrl || ''}" alt="第 ${i + 1} 页">
                <span>${i + 1}</span>
                <button type="button" data-comic-remove="${i}" title="移除"><i class="fas fa-times"></i></button>
            </div>`).join('');
    },

    readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('读取图片失败'));
            reader.readAsDataURL(file);
        });
    },

    async publishComic() {
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) { this.toast('请先登录', 'error'); return; }
        if (!this._comicFiles || !this._comicFiles.length) { this.toast('请先选择漫画图片', 'error'); return; }

        const title = ((document.getElementById('forumComicTitle') || {}).value || '').trim() || '未命名漫画';
        const desc = ((document.getElementById('forumComicDesc') || {}).value || '').trim();
        const tagsRaw = ((document.getElementById('forumComicTags') || {}).value || '').trim();
        const tags = tagsRaw ? tagsRaw.split(/[\s,，]+/).filter(Boolean).slice(0, 8) : [];

        const btn = document.getElementById('forumComicPublishBtn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 发布中...'; }
        try {
            const pageImages = [];
            for (const item of this._comicFiles) {
                pageImages.push(item.dataUrl || await this.readFileAsDataUrl(item.file || item));
            }
            const res = await fetch('/api/fan/works', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({
                    type: 'novel',
                    subMode: 'comic',
                    title: title,
                    description: desc,
                    tags: tags,
                    uploadDataUrl: this._comicCoverDataUrl || undefined,
                    chapters: [],
                    pageImages: pageImages,
                    published: true,
                    isDraft: false,
                    authorId: user.id,
                    authorNickname: user.nickname || user.username,
                    authorAvatar: user.avatar || ''
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || data.message || '发布失败');
            this.toast('漫画已发布', 'success');
            this.showCreateStatus(data.threadId, title);
        } catch (e) {
            this.toast(e.message || '发布失败', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fas fa-paper-plane"></i> 发布漫画'; }
        }
    },

    showCreateStatus(threadId, title) {
        const el = document.getElementById('forumCreateStatus');
        if (!el) return;
        el.hidden = false;
        el.innerHTML = `
            <span><i class="fas fa-check-circle"></i> 已发布${title ? '：' + this.esc(title) : ''}</span>
            <span class="forum-create-status-actions">
                ${threadId ? `<button class="forum-btn forum-btn-primary" type="button" data-create-view="${threadId}">查看帖子</button>` : ''}
                <button class="forum-btn forum-btn-ghost" type="button" data-create-goto-board>去创作板块</button>
            </span>`;
        el.querySelectorAll('[data-create-view]').forEach(b => {
            b.addEventListener('click', () => this.goThread(parseInt(b.dataset.createView, 10), 1));
        });
        el.querySelectorAll('[data-create-goto-board]').forEach(b => {
            b.addEventListener('click', () => this.goBoard('tech_share', 1));
        });
    },

    hideCreateStatus() {
        const el = document.getElementById('forumCreateStatus');
        if (el) { el.hidden = true; el.innerHTML = ''; }
    },

    submitReply() {
        if (this._replySubmitting) return;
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

        const editingPostId = this._editingPostId;
        if (editingPostId) {
            window.WebSocketManager.send({
                type: 'edit_forum_post',
                data: { threadId: this.currentThreadId, postId: editingPostId, content: content, timestamp: Date.now() }
            });
            this._editingPostId = null;
            this.cancelReplyTo();
        } else {
            window.WebSocketManager.send({
                type: 'create_forum_post',
                data: {
                    threadId: this.currentThreadId,
                    content: content,
                    contentType: 'html',
                    parentId: this._replyingToPostId || 0,
                    timestamp: Date.now()
                }
            });
            this.cancelReplyTo();
        }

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
                    <span><i class="far fa-user"></i> ${this.esc(t.author && t.author.nickname || '匿名')}${t.author ? Utils.renderUserBadges(t.author) : ''}</span>
                    <span><i class="far fa-clock"></i> ${this.formatTime(t.createdAt)}</span>
                    <span><i class="far fa-eye"></i> ${t.views || 0}</span>
                    <span><i class="far fa-comment"></i> ${t.postCount || 0}</span>
                    <span><i class="far fa-heart"></i> ${t.likeCount || 0}</span>
                </div>
                <div class="forum-admin-item-actions">
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="view" data-thread-id="${t.id}"><i class="fas fa-eye"></i> 查看</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="posts" data-thread-id="${t.id}"><i class="fas fa-comments"></i> 回复</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="pin" data-thread-id="${t.id}" data-pinned="${!!t.pinned}"><i class="fas fa-thumbtack"></i> ${t.pinned ? '取消置顶' : '置顶'}</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="essence" data-thread-id="${t.id}" data-essenced="${!!t.essence}"><i class="fas fa-star"></i> ${t.essence ? '取消精华' : '加精'}</button>
                    <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="lock" data-thread-id="${t.id}" data-locked="${!!t.locked}"><i class="fas fa-lock"></i> ${t.locked ? '解锁' : '锁定'}</button>
                    <button class="forum-btn forum-btn-danger forum-btn-sm" data-admin-action="delete" data-thread-id="${t.id}"><i class="fas fa-trash"></i> 删除</button>
                </div>
            </div>
        `;
    },

    // 在后台内切换到「回复管理」并加载指定帖子的回复
    openAdminPostsFor(threadId) {
        this.adminCurrentThreadId = threadId;
        this.adminPostPage = 1;
        const tab = document.querySelector('.forum-admin-tab[data-admin-tab="posts"]');
        if (tab) tab.click();
        else this.loadAdminPosts();
    },

    loadAdminReports() {
        const listEl = document.getElementById('forumAdminReportList');
        if (listEl) listEl.innerHTML = '<div class="forum-empty">加载中...</div>';
        if (window.WebSocketManager && window.WebSocketManager.ensureSend) {
            window.WebSocketManager.ensureSend({ type: 'admin_report_list', data: {} });
        }
    },

    renderAdminReports(reports) {
        const listEl = document.getElementById('forumAdminReportList');
        if (!listEl) return;
        const pending = (reports || []).filter(r => r.status !== 'handled').length;
        const countEl = document.getElementById('forumAdminReportPendingCount');
        if (countEl) countEl.textContent = String(pending);
        if (!reports || !reports.length) {
            listEl.innerHTML = '<div class="forum-empty">暂无举报记录</div>';
            return;
        }
        const labels = { thread: '帖子', post: '回复', message: '消息', user: '用户' };
        listEl.innerHTML = reports.map(r => {
            const author = r.targetAuthor || {};
            const reporter = r.reporter || {};
            const snippet = String(r.snippet || '').slice(0, 160);
            return `
                <div class="forum-admin-report-item ${r.status === 'handled' ? 'is-handled' : ''}" data-report-id="${this.escAttr(r.id)}">
                    <div class="forum-report-head">
                        <span class="forum-report-type">${this.esc(labels[r.type] || r.type || '内容')}</span>
                        <span class="forum-report-reason-tag">${this.esc(r.reason || '')}</span>
                        <span class="forum-report-time">${this.esc(this.formatTime(r.createdAt))}</span>
                        <span class="forum-report-status">${r.status === 'handled' ? '已处理' : '待处理'}</span>
                    </div>
                    <div class="forum-report-snippet">${this.esc(snippet)}</div>
                    ${r.detail ? `<div class="forum-report-detail">${this.esc(r.detail)}</div>` : ''}
                    <div class="forum-report-meta">举报人：${this.esc(reporter.nickname || reporter.username || '匿名')} · 被举报：${this.esc(author.nickname || author.username || '未知')}</div>
                    <div class="forum-report-actions">
                        ${r.status !== 'handled' ? `<button class="forum-btn forum-btn-ghost forum-btn-sm" data-report-action="handled">标记已处理</button>` : ''}
                        ${r.type !== 'user' ? `<button class="forum-btn forum-btn-danger forum-btn-sm" data-report-action="delete">删除内容</button>` : ''}
                    </div>
                </div>`;
        }).join('');
    },

    loadAdminPosts() {
        const listEl = document.getElementById('forumAdminPostList');
        if (!this.adminCurrentThreadId) {
            if (listEl) listEl.innerHTML = '<div class="forum-empty">请先在「帖子管理」中点击某个帖子的「回复」，再查看回复内容</div>';
            return;
        }
        if (listEl) listEl.innerHTML = '<div class="forum-empty">加载中...</div>';
        // 只请求数据，不跳转到帖子详情页
        this.loadThread(this.adminCurrentThreadId, this.adminPostPage || 1);
    },

    // 后台回复列表渲染
    renderAdminPosts(thread, posts) {
        const box = document.getElementById('forumAdminPostList');
        if (!box) return;
        if (!posts || posts.length === 0) {
            box.innerHTML = '<div class="forum-empty">该帖子还没有回复</div>';
            return;
        }
        box.innerHTML = `
            <div class="forum-admin-post-thread"><i class="fas fa-file-alt"></i> ${this.esc(thread.title || '')}</div>
            ${posts.map(p => `
                <div class="forum-admin-item">
                    <div class="forum-admin-item-meta">
                        <span><i class="far fa-user"></i> ${this.esc((p.author && p.author.nickname) || '匿名')}</span>
                        <span><i class="far fa-clock"></i> ${this.formatTime(p.createdAt)}</span>
                    </div>
                    <div class="forum-admin-post-content">${this.sanitizeWithEmoji(p.content || '')}</div>
                    <div class="forum-admin-item-actions">
                        <button class="forum-btn forum-btn-ghost forum-btn-sm" data-admin-action="view-post" data-thread-id="${thread.id}" data-post-id="${p.id}"><i class="fas fa-eye"></i> 查看</button>
                        <button class="forum-btn forum-btn-danger forum-btn-sm" data-admin-action="delete-post" data-thread-id="${thread.id}" data-post-id="${p.id}"><i class="fas fa-trash"></i> 删除</button>
                    </div>
                </div>
            `).join('')}
        `;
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
    verifiedAvatarBadge(author) {
        if (!author || !author.verified) return '';
        if (author.verifyType === 'official') {
            const label = this.escAttr(author.verifyLabel || '官方认证');
            return `<span class="forum-avatar-verified is-official" title="${label}"><i class="fas fa-check"></i></span>`;
        }
        return '<span class="forum-avatar-verified" title="B站UP认证"><i class="fas fa-check"></i></span>';
    },

    renderThreadItem(t) {
        const avatarUrl = this.getAvatarUrl(t.author && t.author.avatar);
        const authorId = (t.author && (t.author.username || t.author.id)) || '';
        const cls = (t.pinned ? 'pinned ' : '') + (t.essence ? 'essence ' : '');
        let badges = '';
        if (t.pinned) badges += '<span class="forum-badge forum-badge-pinned"><i class="fas fa-thumbtack"></i>置顶</span>';
        if (t.essence) badges += '<span class="forum-badge forum-badge-essence-tag"><i class="fas fa-star"></i>精华</span>';
        if (t.locked) badges += '<span class="forum-badge forum-badge-lock">锁</span>';
        if (t.visibility === 'password') badges += '<span class="forum-badge" title="密码访问"><i class="fas fa-lock"></i></span>';
        else if (t.visibility === 'link') badges += '<span class="forum-badge" title="链接访问"><i class="fas fa-link"></i></span>';
        const tags = (t.tags && t.tags.length > 0)
            ? '<span class="forum-thread-tags">' + t.tags.map(tg => `<span class="forum-badge" style="background:rgba(0,0,0,.06);color:var(--text-muted,#666);">${this.esc(tg)}</span>`).join('') + '</span>'
            : '';
        return `
            <div class="forum-thread-item ${cls}" data-thread-id="${t.id}">
                <span class="forum-avatar-wrap">
                    <img class="forum-thread-avatar" src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(authorId)}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/avatar1.jpg'">
                    ${this.verifiedAvatarBadge(t.author)}
                </span>
                <div class="forum-thread-body">
                    <div class="forum-thread-title">
                        ${badges}<span class="forum-thread-title-text">${this.esc(t.title)}</span>
                    </div>
                    <div class="forum-thread-meta">
                        <span><i class="far fa-user"></i>${this.esc(t.author && t.author.nickname || '匿名')}${t.author ? Utils.renderUserBadges(t.author) : ''}</span>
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

    // 同人作品封面地址归一化（兼容 fan 站相对路径）
    fanCoverUrl(cover) {
        const raw = String(cover || '').trim();
        if (!raw) return 'assets/images/avatar1.jpg';
        if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
        if (raw.startsWith('/xiaoheiwo/')) return raw;
        if (raw.startsWith('/chat/uploads/')) return '/xiaoheiwo' + raw;
        if (raw.startsWith('/fan/')) return '/xiaoheiwo' + raw;
        if (raw.startsWith('fan/')) return '/xiaoheiwo/' + raw;
        if (raw.startsWith('/uploads/')) return '/xiaoheiwo/fan' + raw;
        if (raw.startsWith('uploads/')) return '/xiaoheiwo/fan/' + raw;
        return raw;
    },

    // 创作板块：顶部分类 + 作品瀑布流 + 讨论帖
    renderCreativeBoard(threads) {
        this._creativeThreads = threads || [];
        const cat = this._creativeCat || 'all';
        this._creativeCat = cat;
        const isOfficial = cat === 'poster' || cat === 'lihui';
        if (isOfficial || cat === 'all') this.ensureOfficialGallery();
        const works = this._creativeThreads.filter(t => t.work);
        const posts = this._creativeThreads.filter(t => !t.work);
        const filtered = cat === 'all'
            ? works
            : works.filter(t => this.workCategory(t.work) === cat);
        const officialAll = (cat === 'all')
            ? (this.officialCardsHtml('poster', true, true) + this.officialCardsHtml('lihui', true, true))
            : '';
        let grid;
        if (isOfficial) {
            grid = `<div class="forum-official-grid">${this.officialCardsHtml(cat)}</div>`;
        } else if (cat === 'all') {
            // 官方素材直接接在作品后面，同一条瀑布流里自然混排
            const items = filtered.map(t => this.renderCreativeCard(t)).join('') + officialAll;
            grid = `<div class="forum-creative-grid forum-creative-masonry">${items || '<div class="forum-empty forum-creative-empty">这个分类还没有作品</div>'}</div>`;
        } else {
            grid = `<div class="forum-creative-grid">${filtered.length
                ? filtered.map(t => this.renderCreativeCard(t)).join('')
                : '<div class="forum-empty forum-creative-empty">这个分类还没有作品</div>'}</div>`;
        }
        const postsHtml = (cat === 'all' && posts.length)
            ? `<div class="forum-creative-posts">${posts.map(t => this.renderCreativePost(t)).join('')}</div>`
            : '';
        return `
            <div class="forum-creative-tabs">
                <button class="forum-creative-tab${cat === 'all' ? ' active' : ''}" data-creative-cat="all" type="button">全部</button>
                <button class="forum-creative-tab${cat === 'art' ? ' active' : ''}" data-creative-cat="art" type="button">画作</button>
                <button class="forum-creative-tab${cat === 'novel' ? ' active' : ''}" data-creative-cat="novel" type="button">小说</button>
                <button class="forum-creative-tab${cat === 'comic' ? ' active' : ''}" data-creative-cat="comic" type="button">漫画</button>
                <button class="forum-creative-tab${cat === 'poster' ? ' active' : ''}" data-creative-cat="poster" type="button">官方海报</button>
                <button class="forum-creative-tab${cat === 'lihui' ? ' active' : ''}" data-creative-cat="lihui" type="button">官方立绘</button>
            </div>
            ${grid}
            ${postsHtml}
        `;
    },

    // 作品分类：画作 / 小说 / 漫画
    workCategory(work) {
        if (!work) return 'novel';
        if ((work.type || 'art') === 'art') return 'art';
        return (work.subMode === 'comic') ? 'comic' : 'novel';
    },

    renderCreativeCard(t) {
        const work = t.work;
        const authorId = (t.author && (t.author.username || t.author.id)) || '';
        const avatarUrl = this.getAvatarUrl(t.author && t.author.avatar);
        const cover = this.fanCoverUrl(work.cover);
        const title = work.title || t.title || '未命名作品';
        const likeCount = t.likeCount || work.likeCount || 0;
        const bookCls = this.workCategory(work) === 'art' ? 'is-art' : 'is-book';
        return `
            <article class="forum-creative-card ${bookCls}" data-thread-id="${t.id}">
                <div class="forum-creative-cover">
                    <img src="${this.escAttr(cover)}" alt="${this.escAttr(title)}" loading="lazy" onerror="this.src='assets/images/avatar1.jpg'">
                </div>
                <div class="forum-creative-body">
                    <h3 class="forum-creative-title">${this.esc(title)}</h3>
                    <div class="forum-creative-meta">
                        <img class="forum-creative-avatar" src="${this.escAttr(avatarUrl)}" alt="作者" data-author-id="${this.escAttr(authorId)}" onerror="this.src='assets/images/avatar1.jpg'">
                        <span class="forum-creative-author" data-author-id="${this.escAttr(authorId)}">${this.esc(t.author && t.author.nickname || work.authorNickname || '匿名')}</span>
                        <span class="forum-creative-like"><i class="far fa-heart"></i>${likeCount}</span>
                    </div>
                </div>
            </article>
        `;
    },

    renderCreativePost(t) {
        const avatarUrl = this.getAvatarUrl(t.author && t.author.avatar);
        const authorId = (t.author && (t.author.username || t.author.id)) || '';
        return `
            <article class="forum-creative-post" data-thread-id="${t.id}">
                <img class="forum-creative-avatar" src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(authorId)}" onerror="this.src='assets/images/avatar1.jpg'">
                <div class="forum-creative-post-main">
                    <div class="forum-creative-post-title">${this.esc(t.title)}</div>
                    <div class="forum-creative-post-meta">
                        <span>${this.esc(t.author && t.author.nickname || '匿名')}</span>
                        <span>${this.formatTime(t.lastReplyAt || t.createdAt)}</span>
                    </div>
                </div>
                <div class="forum-creative-post-stats">
                    <span><i class="far fa-comment"></i>${t.postCount || 0}</span>
                    <span><i class="far fa-eye"></i>${t.views || 0}</span>
                </div>
            </article>
        `;
    },

    // 瀑布流混排：按卡片实际高度计算网格行跨度，官方素材与作品自然衔接
    applyCreativeMasonry(list) {
        if (!list) return;
        list.querySelectorAll('.forum-creative-masonry').forEach(grid => {
            if (!grid._masonryBound) {
                grid._masonryBound = true;
                grid.querySelectorAll('img').forEach(img => {
                    if (!img.complete) img.addEventListener('load', () => this.layoutCreativeMasonry(grid), { once: true });
                });
                // 视图从隐藏切到显示、屏幕旋转、宽度变化时重新排布，避免高度按 0 计算导致重叠
                if (window.ResizeObserver) {
                    const ro = new ResizeObserver(() => this.layoutCreativeMasonry(grid));
                    ro.observe(grid);
                    grid._masonryRO = ro;
                }
            }
            this.layoutCreativeMasonry(grid);
            // 图片/字体异步加载完成后高度会变化，延迟再排一次
            setTimeout(() => this.layoutCreativeMasonry(grid), 350);
        });
    },

    layoutCreativeMasonry(grid) {
        if (!grid || !grid.isConnected) return;
        // 容器还没有实际宽度时先不计算，等 ResizeObserver 触发
        if (grid.clientWidth < 40) return;
        const cs = window.getComputedStyle(grid);
        const rowH = parseFloat(cs.gridAutoRows) || 8;
        const gap = parseFloat(cs.rowGap) || 18;
        Array.from(grid.children).forEach(el => {
            if (el.classList.contains('forum-empty')) return;
            el.style.gridRowEnd = 'auto';
            const h = el.getBoundingClientRect().height;
            el.style.gridRowEnd = 'span ' + Math.max(1, Math.ceil((h + gap) / (rowH + gap)));
        });
    },

    bindCreativeBoardClick(container) {
        container.querySelectorAll('.forum-creative-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                this._creativeCat = btn.dataset.creativeCat || 'all';
                const list = document.getElementById('forumBoardThreads');
                if (!list) return;
                const main = document.querySelector('.forum-main');
                const scrollTop = main ? main.scrollTop : 0;
                list.innerHTML = this.renderCreativeBoard(this._creativeThreads || []);
                this.bindCreativeBoardClick(list);
                this.applyCreativeMasonry(list);
                if (main) main.scrollTop = scrollTop;
            });
        });
        container.querySelectorAll('[data-official-index]').forEach(card => {
            card.addEventListener('click', () => {
                const kind = card.dataset.officialKind;
                const idx = parseInt(card.dataset.officialIndex, 10);
                const items = (this._officialGallery && this._officialGallery[kind]) || [];
                const item = items[idx];
                if (item) this.openOfficialViewer(item);
            });
        });
        container.querySelectorAll('[data-thread-id]').forEach(item => {
            item.addEventListener('click', (e) => {
                const authorTarget = e.target.closest('[data-author-id]');
                if (authorTarget && authorTarget.dataset.authorId) {
                    e.stopPropagation();
                    this.goProfile(authorTarget.dataset.authorId);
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
        const avatarUrl = this.getAvatarUrl(t.author && t.author.avatar);
        const tag = Array.isArray(t.tags) && t.tags.length ? t.tags[0] : '';
        const dateStr = this.formatCardDate(t.lastReplyAt || t.createdAt);
        const stateCls = (t.pinned ? ' is-pinned' : '') + (t.essence ? ' is-essence' : '');
        return `
            <article class="forum-thread-card${stateCls}" data-thread-id="${t.id}">
                <span class="forum-avatar-wrap forum-avatar-wrap-md">
                    <img class="forum-thread-avatar" src="${this.escAttr(avatarUrl)}" alt="头像"
                         data-author-id="${this.escAttr(authorId)}" title="查看作者主页"
                         onerror="this.src='assets/images/avatar1.jpg'">
                    ${this.verifiedAvatarBadge(t.author)}
                </span>
                <div class="forum-thread-card-main">
                    <div class="forum-thread-card-top">
                        <div class="forum-thread-meta">
                            <span class="forum-thread-category ${this.escAttr(boardClass)}">${this.esc(boardName)}</span>
                            ${tag
                                ? `<span class="forum-thread-chip"><i class="fas fa-hashtag"></i>${this.esc(tag)}</span>`
                                : `<span class="forum-thread-chip"><i class="fas fa-globe"></i>公共空间</span>`}
                            <span class="forum-thread-author" data-author-id="${this.escAttr(authorId)}" style="cursor:pointer" title="查看作者主页">${this.esc(t.author && t.author.nickname || '匿名')}</span>${t.author ? Utils.renderUserBadges(t.author) : ''}
                            ${t.pinned ? '<span class="forum-badge forum-badge-pinned"><i class="fas fa-thumbtack"></i>置顶</span>' : ''}
                            ${t.essence ? '<span class="forum-badge forum-badge-essence-tag"><i class="fas fa-star"></i>精华</span>' : ''}
                        </div>
                        <span class="forum-thread-time">${this.esc(dateStr)}</span>
                    </div>
                    <h3 class="forum-thread-card-title">${this.esc(t.title)}</h3>
                    <div class="forum-thread-card-excerpt">${this.esc(this.stripHtml(t.excerpt || t.content || ''))}</div>
                    <div class="forum-thread-card-stats">
                        <span><i class="far fa-eye"></i><strong>${t.views || 0}</strong></span>
                        <span><i class="far fa-thumbs-up"></i><strong>${t.likeCount || 0}</strong></span>
                        <span><i class="far fa-comment"></i><strong>${t.postCount || 0}</strong></span>
                    </div>
                </div>
            </article>
        `;
    },

    formatCardDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        if (isNaN(d.getTime())) return '';
        return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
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

    renderPostItem(p, thread, isChild) {
        const avatarUrl = this.getAvatarUrl(p.author && p.author.avatar);
        const authorId = (p.author && (p.author.username || p.author.id)) || '';
        const user = window.UserManager && window.UserManager.getCurrentUser();
        const isOwner = user && p.author && String(p.author.id) === String(user.id);
        const isAdmin = user && user.isAdmin;
        const isThreadOwner = user && thread && thread.author && String(thread.author.id) === String(user.id);
        const isOp = thread && thread.author && p.author && String(thread.author.id) === String(p.author.id);
        const floorClass = isChild ? 'forum-child-post-item' : ((p.floor === 1) ? 'floor-op' : '');
        const postMoreItems = [];
        if (isOwner) {
            postMoreItems.push(`<button type="button" class="forum-more-item" data-action="edit-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}"><i class="fas fa-edit"></i>编辑</button>`);
        }
        if (isOwner || isThreadOwner || isAdmin) {
            postMoreItems.push(`<button type="button" class="forum-more-item is-danger" data-action="delete-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}"><i class="fas fa-trash"></i>删除</button>`);
        }
        if (user) {
            postMoreItems.push(`<button type="button" class="forum-more-item" data-action="report-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}"><i class="fas fa-flag"></i>举报</button>`);
        }
        return `
            <div class="forum-post-item ${floorClass}" data-post-id="${p.id}">
                <span class="forum-avatar-wrap">
                    <img class="forum-post-avatar" src="${this.escAttr(avatarUrl)}" alt="头像" data-author-id="${this.escAttr(authorId)}" title="查看作者主页" style="cursor:pointer" onerror="this.src='assets/images/avatar1.jpg'">
                    ${this.verifiedAvatarBadge(p.author)}
                </span>
                <div>
                    <div class="forum-post-header">
                        <strong data-author-id="${this.escAttr(authorId)}" style="cursor:pointer" title="查看作者主页">${this.esc(p.author && p.author.nickname || '匿名')}</strong>${p.author ? Utils.renderUserBadges(p.author) : ''}
                        ${p.author && p.author.signature ? `<span class="forum-post-signature">${this.esc(p.author.signature)}</span>` : ''}
                        ${isOp ? '<span class="forum-badge forum-badge-op"><i class="fas fa-user-tie"></i>楼主</span>' : ''}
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
                        ${!isChild && user ? `<button class="forum-reply-btn" data-action="reply-post" data-thread-id="${this.currentThreadId}" data-post-id="${p.id}" data-nickname="${this.escAttr(p.author && p.author.nickname || '')}"><i class="fas fa-reply"></i>回复</button>` : ''}
                        ${this.buildMoreMenu(postMoreItems, 'forum-post-more')}
                    </div>
                    ${!isChild && (p.children || []).length ? `<div class="forum-post-children">${p.children.map(c => this.renderPostItem(c, thread, true)).join('')}</div>` : ''}
                </div>
            </div>
        `;
    },

    startReplyTo(threadId, postId, nickname) {
        if (!postId) return;
        this._replyingToPostId = postId;
        let tip = document.getElementById('forumReplyTarget');
        if (!tip) {
            tip = document.createElement('div');
            tip.id = 'forumReplyTarget';
            tip.className = 'forum-reply-target';
            const text = document.createElement('span');
            text.className = 'forum-reply-target-text';
            const cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'forum-reply-target-cancel';
            cancel.title = '取消回复';
            cancel.innerHTML = '<i class="fas fa-times"></i>';
            cancel.addEventListener('click', () => this.cancelReplyTo());
            tip.appendChild(text);
            tip.appendChild(cancel);
            const textarea = document.getElementById('forumReplyContent');
            if (textarea && textarea.parentNode) textarea.parentNode.insertBefore(tip, textarea);
        }
        const textEl = tip.querySelector('.forum-reply-target-text');
        if (textEl) textEl.textContent = `正在回复 @${nickname || ('#' + postId)}`;
        tip.hidden = false;
        const input = document.getElementById('forumReplyContent');
        if (input) {
            input.focus();
            if (input.scrollIntoView) input.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    },

    cancelReplyTo() {
        this._replyingToPostId = null;
        const tip = document.getElementById('forumReplyTarget');
        if (tip) tip.hidden = true;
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
                if (action === 'reply-post') this.startReplyTo(tid, pid, btn.dataset.nickname);
                else if (action === 'like-post') this.togglePostLike(tid, pid);
                else if (action === 'edit-post') this.openEditPost(tid, pid);
                else if (action === 'delete-post') this.deletePost(tid, pid);
                else if (action === 'report-post') {
                    const p = thread && (thread.posts || []).find(x => String(x.id) === String(pid));
                    this.openReportDialog({
                        targetType: 'post', targetId: pid, threadId: tid,
                        snippet: p ? this.stripHtml(p.content || '') : ''
                    });
                }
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

    _initForumPublishPanel() {
        if (this._forumPwBound) return;
        this._forumPwBound = true;
        const panel = document.getElementById('forumPublishPanel');
        if (!panel) return;
        const pub = window.PublishUI;
        const toast = (m, t) => this.toast(m, t || 'info');

        // 展开/收起
        const toggle = document.getElementById('fpToggleBtn');
        if (toggle) toggle.addEventListener('click', () => {
            panel.hidden = !panel.hidden;
            toggle.classList.toggle('active', !panel.hidden);
            if (!panel.hidden && panel._pwRefreshPreview) panel._pwRefreshPreview();
        });

        // 封面 / 图标选择
        if (pub) {
            ['Cover', 'Icon'].forEach(kind => {
                const drop = document.getElementById('fp' + kind + 'Drop');
                const dataEl = document.getElementById('fp' + kind + 'Data');
                const imgEl = document.getElementById('fp' + kind + 'Img');
                pub.bindImagePicker(panel, {
                    dropSel: '#fp' + kind + 'Drop',
                    inputSel: '#fp' + kind + 'Input',
                    maxSide: kind === 'Cover' ? 1200 : 500,
                    toast,
                    onChange: (dataUrl) => {
                        if (dataEl) dataEl.value = dataUrl;
                        if (imgEl) { imgEl.src = dataUrl; imgEl.hidden = false; }
                        drop?.querySelector('.pw-drop-text')?.setAttribute('hidden', '');
                        drop?.querySelector('.pw-drop-icon')?.setAttribute('hidden', '');
                        const rm = drop?.querySelector('[data-publish-remove-img]');
                        if (rm) rm.hidden = false;
                        panel._pwRefreshPreview && panel._pwRefreshPreview();
                    }
                });
                const rm = drop?.querySelector('[data-publish-remove-img]');
                if (rm) rm.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (dataEl) dataEl.value = '';
                    if (imgEl) { imgEl.removeAttribute('src'); imgEl.hidden = true; }
                    drop.querySelector('.pw-drop-text')?.removeAttribute('hidden');
                    drop.querySelector('.pw-drop-icon')?.removeAttribute('hidden');
                    rm.hidden = true;
                    panel._pwRefreshPreview && panel._pwRefreshPreview();
                });
            });

            panel._pwRefreshPreview = pub.bindPreview(panel, 'fp', {
                getConfig: () => {
                    const titleInput = document.getElementById('forumEditorTitle');
                    return {
                        defaultTitle: (titleInput && titleInput.value.trim()) || '等待预览内容...',
                        shareUrl: () => location.origin + location.pathname + '#forum/thread/new'
                    };
                }
            });
            // 标题输入时同步预览
            const titleInput = document.getElementById('forumEditorTitle');
            if (titleInput) titleInput.addEventListener('input', () => panel._pwRefreshPreview && panel._pwRefreshPreview());
            pub.bindChoiceCards(panel, 'fp');
            pub.bindVisibility(panel, 'fp');
        }

        // 复制分享链接 / 活动链接
        const copyBtn = document.getElementById('fpCopyShareUrl');
        if (copyBtn) copyBtn.addEventListener('click', () => {
            const url = document.getElementById('fpShareUrl');
            if (url && url.value) navigator.clipboard?.writeText(url.value).then(() => this.toast('链接已复制', 'success')).catch(() => {});
        });
        panel.querySelectorAll('[data-publish-activity-link]').forEach(a => {
            a.addEventListener('click', (e) => { e.preventDefault(); this.toast('活动报名即将开放', 'info'); });
        });
    },

    initThreadEditor() {
        const editor = document.getElementById('forumEditorContent');
        const toolbar = document.getElementById('forumEditorToolbar');
        const titleInput = document.getElementById('forumEditorTitle');
        const titleCount = document.getElementById('forumEditorTitleCount');
        if (!editor) return;

        this._initForumPublishPanel();

        if (titleInput && titleCount) {
            const sync = () => { titleCount.textContent = String(titleInput.value.length); };
            titleInput.addEventListener('input', sync);
            titleInput.addEventListener('keydown', (e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); this.submitThread(); }
            });
        }

        ['keyup', 'mouseup', 'focus'].forEach((ev) => editor.addEventListener(ev, () => this._saveEditorRange()));
        editor.addEventListener('input', () => {
            this._updateEditorCount();
            this._saveEditorRange();
        });
        editor.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); this.submitThread(); }
        });
        editor.addEventListener('paste', (e) => this._handleEditorPaste(e));
        editor.addEventListener('dragover', (e) => {
            if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault();
        });
        editor.addEventListener('drop', (e) => this._handleEditorDrop(e));
        // 编辑器内插件卡片：点右上角角标移除整块
        editor.addEventListener('click', (e) => {
            const del = e.target.closest('.forum-post-plugin-card-del');
            if (!del) return;
            e.preventDefault();
            e.stopPropagation();
            const card = del.closest('.forum-post-plugin-card');
            if (card) card.remove();
            this._updateEditorCount();
            this._saveEditorRange();
        });

        const backBtn = document.getElementById('forumEditorBackBtn');
        if (backBtn) backBtn.addEventListener('click', () => this._cancelEditor());

        if (!toolbar) return;
        // 点击工具栏不抢走编辑器选区
        toolbar.addEventListener('mousedown', (e) => {
            if (e.target.closest('button')) e.preventDefault();
        });
        toolbar.addEventListener('click', (e) => {
            const btn = e.target.closest('button');
            if (!btn) return;
            e.preventDefault();
            const cmd = btn.dataset.cmd;
            if (cmd) {
                this._restoreEditorRange();
                try { document.execCommand(cmd, false, null); } catch (err) { /* ignore */ }
                this._updateEditorCount();
                this._refreshToolbarState();
                return;
            }
            if (btn.dataset.format) {
                this._restoreEditorRange();
                try { document.execCommand('formatBlock', false, btn.dataset.format); } catch (err) { /* ignore */ }
                return;
            }
            if (btn.dataset.block) {
                this._restoreEditorRange();
                try { document.execCommand('formatBlock', false, btn.dataset.block); } catch (err) { /* ignore */ }
                return;
            }
            if (btn.dataset.inline === 'code') { this._insertInlineCode(); return; }

            const act = btn.dataset.act;
            if (act === 'link') { this._insertEditorLink(); return; }
            if (act === 'image') { this._insertEditorImage(); return; }
            if (act === 'plugin') { this._insertEditorPluginCard(); return; }
            if (act === 'table') { this._insertEditorTable(); return; }
            if (act === 'preview') { this._toggleEditorPreview(); return; }
            if (act === 'full') { this._toggleEditorFullscreen(); return; }
        });

        editor.addEventListener('keyup', () => this._refreshToolbarState());
        editor.addEventListener('mouseup', () => this._refreshToolbarState());
        document.addEventListener('selectionchange', () => {
            const sel = window.getSelection();
            if (sel && sel.anchorNode && editor.contains(sel.anchorNode)) this._refreshToolbarState();
        });
    },

    _saveEditorRange() {
        const editor = document.getElementById('forumEditorContent');
        const sel = window.getSelection();
        if (!editor || !sel || !sel.rangeCount) return;
        const node = sel.anchorNode;
        if (node && editor.contains(node)) this._editorRange = sel.getRangeAt(0).cloneRange();
    },

    _restoreEditorRange() {
        const editor = document.getElementById('forumEditorContent');
        if (!editor) return;
        editor.focus();
        const sel = window.getSelection();
        if (!sel) return;
        sel.removeAllRanges();
        if (this._editorRange) {
            try { sel.addRange(this._editorRange); return; } catch (e) { /* 选区已失效 */ }
        }
        const r = document.createRange();
        r.selectNodeContents(editor);
        r.collapse(false);
        sel.addRange(r);
    },

    insertEditorHtml(html) {
        this._restoreEditorRange();
        try {
            document.execCommand('insertHTML', false, html);
        } catch (e) {
            const editor = document.getElementById('forumEditorContent');
            if (editor) editor.insertAdjacentHTML('beforeend', html);
        }
        this._updateEditorCount();
        this._saveEditorRange();
    },

    // 块级卡片专用插入：插到光标所在顶层节点之后，避免 execCommand 把新卡片塞进上一张卡片内部导致重叠
    insertEditorBlockHtml(html) {
        const editor = document.getElementById('forumEditorContent');
        if (!editor || !html) return;
        editor.focus();
        const temp = document.createElement('div');
        temp.innerHTML = html;
        let anchor = null;
        const sel = window.getSelection();
        if (sel && sel.rangeCount) {
            let node = sel.anchorNode;
            while (node && node !== editor && node.parentNode !== editor) node = node.parentNode;
            if (node && node !== editor && node.parentNode === editor && editor.contains(node)) anchor = node;
        }
        const nodes = Array.from(temp.childNodes);
        const ref = anchor ? anchor.nextSibling : null;
        nodes.forEach((n) => { editor.insertBefore(n, ref); });
        const last = nodes[nodes.length - 1];
        const r = document.createRange();
        if (last) { r.setStartAfter(last); r.collapse(true); }
        else { r.selectNodeContents(editor); r.collapse(false); }
        const sel2 = window.getSelection();
        if (sel2) { sel2.removeAllRanges(); sel2.addRange(r); }
        this._editorRange = r.cloneRange();
        this._updateEditorCount();
    },

    _updateEditorCount() {
        const editor = document.getElementById('forumEditorContent');
        const count = document.getElementById('forumEditorCount');
        if (!editor || !count) return;
        const len = (editor.textContent || '').length;
        count.textContent = String(len);
        count.style.color = len > 20000 ? 'var(--forum-error)' : '';
    },

    _refreshToolbarState() {
        const toolbar = document.getElementById('forumEditorToolbar');
        if (!toolbar) return;
        const cmds = ['bold', 'italic', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'];
        toolbar.querySelectorAll('button[data-cmd]').forEach((btn) => {
            const cmd = btn.dataset.cmd;
            if (cmds.indexOf(cmd) === -1) return;
            let on = false;
            try { on = document.queryCommandState(cmd); } catch (e) { /* ignore */ }
            btn.classList.toggle('active', !!on);
        });
    },

    _insertInlineCode() {
        const sel = window.getSelection();
        const text = sel ? String(sel.toString()) : '';
        this.insertEditorHtml('<code>' + this.esc(text || '代码') + '</code>&nbsp;');
    },

    _insertEditorLink() {
        const sel = window.getSelection();
        const hasSel = sel && sel.rangeCount && !sel.isCollapsed;
        const url = window.prompt('请输入链接地址（https://...）', 'https://');
        if (!url) return;
        this._restoreEditorRange();
        if (hasSel) {
            try { document.execCommand('createLink', false, url); return; } catch (e) { /* ignore */ }
        }
        this.insertEditorHtml('<a href="' + this.escAttr(url) + '" target="_blank" rel="noopener noreferrer">' + this.esc(url) + '</a>');
    },

    _insertEditorImage() {
        this._saveEditorRange();
        this.showImageUrlDialog((url) => {
            if (!url) return;
            this.insertEditorHtml('<img src="' + this.escAttr(url) + '" alt="图片">');
        });
    },

    _insertEditorTable() {
        this.insertEditorHtml('<table><tbody><tr><th>列 1</th><th>列 2</th></tr><tr><td>内容</td><td>内容</td></tr></tbody></table><p><br></p>');
    },

    // 插入插件卡片 / 网址小程序卡片：弹出选择器
    async _insertEditorPluginCard() {
        const cur = (window.UserManager && window.UserManager.getCurrentUser()) || this.API?.getCurrentUser?.();
        if (!cur || !cur.id) { this.toast('请先登录', 'error'); return; }
        let mine = [];
        if (window.PluginManager && window.PluginManager.fetchMarketPlugins) {
            this.toast('正在加载我的插件...', 'info');
            try {
                const all = await window.PluginManager.fetchMarketPlugins();
                mine = (all || []).filter(p => p.uploaderId && String(p.uploaderId) === String(cur.id));
            } catch (e) {}
        }

        this._saveEditorRange();
        let overlay = document.getElementById('forumPluginPickerModal');
        if (overlay) overlay.remove();
        overlay = document.createElement('div');
        overlay.id = 'forumPluginPickerModal';
        overlay.className = 'modal-overlay open';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:400;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.5);';
        const items = mine.map((p, i) => {
            const meta = p.publishMeta || {};
            const nm = this.escapeHtml(meta.displayName || p.name || p.filename);
            const cat = this.escapeHtml(p.category || '插件');
            return `<div class="fpp-item" data-fpp-index="${i}" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border-color);border-radius:8px;cursor:pointer;margin-bottom:8px;">
                ${window.PluginManager ? window.PluginManager.getPluginIconHtml(p, 20) : '<i class="fas fa-puzzle-piece" style="color:var(--primary-color);font-size:20px;"></i>'}
                <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${nm}</div><div style="font-size:11px;color:var(--text-secondary);">${cat} · ${this.escapeHtml(p.author || '')}</div></div>
                <i class="fas fa-plus" style="color:var(--primary-color);"></i>
            </div>`;
        }).join('');
        const webItem = `<div class="fpp-item" data-fpp-web style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--primary-color);border-radius:8px;cursor:pointer;margin-bottom:8px;background:rgba(var(--primary-rgb),.06);">
            <i class="fas fa-globe" style="color:var(--primary-color);font-size:20px;width:20px;text-align:center;"></i>
            <div style="flex:1;min-width:0;"><div style="font-size:13px;font-weight:600;">网址小程序</div><div style="font-size:11px;color:var(--text-secondary);">输入网址，自动抓取图标与介绍，内嵌网页</div></div>
            <i class="fas fa-plus" style="color:var(--primary-color);"></i>
        </div>`;
        overlay.innerHTML = `<div style="width:440px;max-width:92vw;max-height:80vh;overflow:auto;background:var(--surface-color);border-radius:14px;padding:18px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
                <h4 style="margin:0;font-size:16px;">插入插件卡片</h4>
                <button type="button" data-fpp-close style="background:none;border:none;font-size:20px;cursor:pointer;color:var(--text-secondary);">&times;</button>
            </div>
            <div class="fpp-list">${webItem}${mine.length ? '<div style="font-size:11px;color:var(--text-secondary);margin:10px 0 8px;">我的插件</div>' + items : ''}</div>
        </div>`;
        document.body.appendChild(overlay);
        const close = () => { overlay.remove(); };
        overlay.querySelector('[data-fpp-close]').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        overlay.querySelector('[data-fpp-web]').addEventListener('click', () => this._showWebEmbedForm(overlay, close));
        overlay.querySelectorAll('[data-fpp-index]').forEach(el => {
            el.addEventListener('click', () => {
                const p = mine[Number(el.dataset.fppIndex)];
                const meta = p.publishMeta || {};
                const nm = this.escapeHtml(meta.displayName || p.name || p.filename.replace(/\.(ctpark|mlpack)$/i, ''));
                const author = this.escapeHtml(p.author || '未知作者');
                const cat = this.escapeHtml(p.category || '插件');
                const downloads = Number(p.downloads || 0);
                // 注意：前端 sanitize 会删 button/data:图片，故用 div + data 属性；图标只能用字体类（图片会被过滤）
                const rawCardIcon = (meta && (meta.icon || meta.manifestIcon)) || (p.ui && p.ui.icon) || '';
                const cardIconClass = (rawCardIcon && !/^(https?:|data:|blob:|\/)/i.test(rawCardIcon)) ? rawCardIcon : 'fas fa-puzzle-piece';
                const cardHtml = `<div class="forum-post-plugin-card" data-plugin-file="${this.escapeHtml(p.filename)}" style="position:relative;display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--border-color);border-radius:10px;margin:10px 0;background:rgba(0,0,0,.03);cursor:pointer;">`
                    + `<div style="width:44px;height:44px;flex-shrink:0;border-radius:8px;background:rgba(var(--primary-rgb),.12);display:flex;align-items:center;justify-content:center;"><i class="${this.escapeHtml(cardIconClass)}" style="color:var(--primary-color);"></i></div>`
                    + `<div style="flex:1;min-width:0;"><div style="font-weight:600;font-size:14px;">${nm}</div><div style="font-size:11px;color:var(--text-secondary);margin-top:3px;">${cat} · ${author}${downloads ? ' · ' + downloads + ' 次下载' : ''}</div></div>`
                    + `<div style="flex-shrink:0;background:var(--primary-color);color:#fff;padding:7px 14px;border-radius:8px;font-size:13px;">去试试</div>`
                    + `<span class="forum-post-plugin-card-del" contenteditable="false" data-del-plugin-card="1" title="移除卡片">×</span>`
                    + `</div><p><br></p>`;
                close();
                this._restoreEditorRange();
                this.insertEditorBlockHtml(cardHtml);
            });
        });
    },

    // 网址小程序：输入网址 → 服务端抓取 logo/介绍 → 插入卡片
    _showWebEmbedForm(overlay, close) {
        const list = overlay.querySelector('.fpp-list');
        if (!list) return;
        list.innerHTML = `<div style="padding:4px 0;">
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px;">输入网址后会自动抓取网站图标和简介，发布后点击卡片即可在小程序内打开网页。</div>
            <input id="fppWebUrl" type="url" placeholder="https://example.com" style="width:100%;box-sizing:border-box;padding:10px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-color);color:var(--text-primary);font-size:13px;">
            <div id="fppWebError" style="min-height:18px;font-size:11px;color:#e05b5b;margin-top:4px;"></div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
                <button type="button" data-fpp-web-cancel style="padding:8px 14px;border:1px solid var(--border-color);border-radius:8px;background:transparent;color:var(--text-primary);cursor:pointer;">取消</button>
                <button type="button" data-fpp-web-ok style="padding:8px 14px;border:none;border-radius:8px;background:var(--primary-color);color:#fff;cursor:pointer;">抓取并插入</button>
            </div>
        </div>`;
        const input = list.querySelector('#fppWebUrl');
        const errorEl = list.querySelector('#fppWebError');
        const okBtn = list.querySelector('[data-fpp-web-ok]');
        list.querySelector('[data-fpp-web-cancel]').addEventListener('click', close);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') okBtn.click(); });
        okBtn.addEventListener('click', async () => {
            const raw = String(input.value || '').trim();
            let url;
            try { url = new URL(raw); } catch (e) { errorEl.textContent = '请输入完整网址（含 http:// 或 https://）'; return; }
            if (url.protocol !== 'https:' && url.protocol !== 'http:') { errorEl.textContent = '仅支持 http/https 网址'; return; }
            errorEl.textContent = '';
            okBtn.disabled = true;
            okBtn.textContent = '正在抓取...';
            try {
                const resp = await fetch('/api/plugins/website-meta?url=' + encodeURIComponent(url.href), { cache: 'no-store' });
                const meta = await resp.json();
                if (!meta || !meta.success) throw new Error((meta && meta.error) || '抓取失败');
                close();
                this._restoreEditorRange();
                this.insertEditorBlockHtml(this._buildWebCardHtml(meta));
            } catch (e) {
                errorEl.textContent = e && e.message ? e.message : '抓取失败，请检查网址';
                okBtn.disabled = false;
                okBtn.textContent = '抓取并插入';
            }
        });
        input.focus();
    },

    // 网址卡片 HTML：logo + 标题 + 抓取到的 description/og:description
    _buildWebCardHtml(meta) {
        const url = String(meta.url || '').trim();
        let host = url;
        try { host = new URL(url).hostname; } catch (e) {}
        const title = this.escapeHtml(String(meta.title || host).slice(0, 80));
        const desc = String(meta.description || '').slice(0, 140);
        const descHtml = this.escapeHtml(desc || host);
        const logo = /^https?:\/\//i.test(meta.logo || '') ? this.escapeHtml(meta.logo) : '';
        const perms = Array.isArray(meta.permissions)
            ? meta.permissions.map(p => typeof p === 'string' ? p : (p && p.key)).filter(k => typeof k === 'string' && /^[a-z-]+$/.test(k)).slice(0, 8)
            : [];
        const permsAttr = perms.length ? ` data-web-permissions="${this.escapeHtml(perms.join(','))}"` : '';
        const iconHtml = logo
            ? `<span class="forum-web-logo-wrap"><img src="${logo}" alt="" referrerpolicy="no-referrer"></span>`
            : '<span class="forum-web-logo-wrap forum-web-logo-ph"><i class="fas fa-globe"></i></span>';
        return `<div class="forum-post-plugin-card forum-post-web-card" data-web-url="${this.escapeHtml(url)}" data-web-title="${title}"${permsAttr} style="position:relative;display:flex;align-items:center;gap:12px;padding:12px;border:1px solid var(--border-color);border-radius:10px;margin:10px 0;background:rgba(0,0,0,.03);cursor:pointer;">`
            + iconHtml
            + `<div style="flex:1;min-width:0;"><div class="forum-web-card-title" style="font-weight:600;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${title}</div><div class="forum-web-card-desc" style="font-size:11px;color:var(--text-secondary);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${descHtml}</div></div>`
            + `<div style="flex-shrink:0;background:var(--primary-color);color:#fff;padding:7px 14px;border-radius:8px;font-size:13px;">打开</div>`
            + `<span class="forum-post-plugin-card-del" contenteditable="false" data-del-plugin-card="1" title="移除卡片">×</span>`
            + `</div><p><br></p>`;
    },

    _toggleEditorPreview() {
        const editor = document.getElementById('forumEditorContent');
        const preview = document.getElementById('forumEditorPreview');
        const btn = document.getElementById('forumEditorPreviewBtn');
        if (!editor || !preview) return;
        this._editorPreviewing = !this._editorPreviewing;
        if (this._editorPreviewing) {
            preview.innerHTML = this.sanitizeWithEmoji(editor.innerHTML);
            preview.hidden = false;
            editor.hidden = true;
            if (btn) {
                btn.classList.add('on');
                const sp = btn.querySelector('span');
                if (sp) sp.textContent = '编辑';
            }
        } else {
            preview.hidden = true;
            editor.hidden = false;
            if (btn) {
                btn.classList.remove('on');
                const sp = btn.querySelector('span');
                if (sp) sp.textContent = '预览';
            }
        }
    },

    _toggleEditorFullscreen() {
        const shell = document.querySelector('.forum-editor-shell');
        const btn = document.getElementById('forumEditorFullBtn');
        if (!shell) return;
        const on = shell.classList.toggle('fullscreen');
        if (btn) btn.classList.toggle('on', on);
    },

    _handleEditorPaste(e) {
        const items = e.clipboardData && e.clipboardData.items;
        if (items) {
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                if (it && it.type && it.type.indexOf('image/') === 0) {
                    e.preventDefault();
                    const file = it.getAsFile();
                    if (file) this._uploadAndInsertEditorImage(file);
                    return;
                }
            }
        }
        // 粘贴 HTML：清洗后再插入，避免带入外部样式
        const html = e.clipboardData && e.clipboardData.getData('text/html');
        if (html) {
            e.preventDefault();
            this.insertEditorHtml(this.sanitize(html));
        }
    },

    _handleEditorDrop(e) {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (!files || !files.length) return;
        e.preventDefault();
        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (f && f.type && f.type.indexOf('image/') === 0) this._uploadAndInsertEditorImage(f);
        }
    },

    async _uploadAndInsertEditorImage(file) {
        if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
            this.toast('仅支持 jpg / png / gif / webp', 'error');
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            this.toast('图片不能超过 5MB', 'error');
            return;
        }
        this.toast('图片上传中...', 'info');
        try {
            const url = await this.uploadForumImage(file);
            this.insertEditorHtml('<img src="' + this.escAttr(url) + '" alt="图片">');
        } catch (err) {
            this.toast(err && err.message ? err.message : '上传失败', 'error');
        }
    },

    /* 编辑器工具栏：插入简单 HTML 标签（渲染时按 HTML 解析，所见即所得地在正文生效） */
    insertEditorTag(tag, targetId = 'forumEditorContent') {
        const textarea = document.getElementById(targetId);
        if (!textarea) return;
        const countId = targetId === 'forumReplyContent' ? 'forumReplyCount' : 'forumEditorCount';
        const updateCount = (len) => {
            const el = document.getElementById(countId);
            if (el) el.textContent = len;
        };
        const start = textarea.selectionStart ?? textarea.value.length;
        const end = textarea.selectionEnd ?? start;
        const sel = textarea.value.substring(start, end);

        const apply = (inserted, inner) => {
            const newVal = textarea.value.substring(0, start) + inserted + textarea.value.substring(end);
            textarea.value = newVal;
            updateCount(newVal.length);
            textarea.focus();
            if (inner) {
                const iStart = start + inserted.indexOf(inner);
                textarea.setSelectionRange(iStart, iStart + inner.length);
            } else {
                const pos = start + inserted.length;
                textarea.setSelectionRange(pos, pos);
            }
            textarea.dispatchEvent(new Event('input', { bubbles: true }));
        };

        if (tag === 'b' || tag === 'i' || tag === 'code' || tag === 'quote') {
            const defaults = { b: '粗体文本', i: '斜体文本', code: '代码片段', quote: '引用内容' };
            const inner = sel || defaults[tag];
            const wrap = {
                b: ['<b>', '</b>'],
                i: ['<i>', '</i>'],
                code: ['<pre><code>', '</code></pre>'],
                quote: ['<blockquote>', '</blockquote>']
            }[tag];
            apply(wrap[0] + inner + wrap[1], sel ? '' : inner);
            return;
        }

        if (tag === 'img') {
            this.showImageUrlDialog((url) => {
                if (!url) return;
                const el = document.getElementById(targetId);
                if (!el) return;
                const s = el.selectionStart ?? el.value.length;
                const e = el.selectionEnd ?? s;
                const inserted = `<img src="${this.escAttr(url)}" alt="图片">`;
                const newVal = el.value.substring(0, s) + inserted + el.value.substring(e);
                el.value = newVal;
                updateCount(newVal.length);
                el.focus();
                el.setSelectionRange(s + inserted.length, s + inserted.length);
                el.dispatchEvent(new Event('input', { bubbles: true }));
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
                // 面板在编辑器下方，展开后滚到可见区域，避免被视口裁掉
                setTimeout(() => {
                    if (panel.offsetParent) panel.scrollIntoView({ block: 'nearest' });
                }, 0);
                const grid = document.getElementById('forumStickerGrid');
                if (grid && grid.dataset.loaded !== '1' && window.EmojiSystem) {
                    EmojiSystem.renderStickerGrid(grid, (num) => {
                        // 编辑器是 contenteditable，直接按选区插入表情编号
                        const content = document.getElementById('forumEditorContent');
                        if (!content) return;
                        this.insertEditorHtml('[' + num + ']');
                        // 手机端保持面板展开不弹键盘
                        if (window.innerWidth >= 768) content.focus();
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

    // 举报弹窗：预设原因 + 补充说明，提交给服务端统一记录并通知管理员
    buildMoreMenu(items, extraClass) {
        if (!items || !items.length) return '';
        return `<div class="forum-more-wrap ${extraClass || ''}">
            <button type="button" class="forum-more-btn" data-more-toggle title="更多操作" aria-label="更多操作"><i class="fas fa-ellipsis-h"></i></button>
            <div class="forum-more-menu">${items.join('')}</div>
        </div>`;
    },

    openReportDialog(target) {
        const t = target || {};
        const user = window.UserManager && window.UserManager.getCurrentUser();
        if (!user) { this.toast('请先登录后再举报', 'error'); return; }
        const labels = { thread: '帖子', post: '回复', message: '消息', user: '用户' };
        const reasons = ['垃圾广告', '人身攻击', '色情低俗', '侵权内容', '其他'];
        const dialog = document.createElement('div');
        dialog.className = 'forum-modal-dialog';
        dialog.innerHTML = `
            <div class="forum-modal-dialog-overlay"></div>
            <div class="forum-modal-dialog-content">
                <h4 class="forum-modal-dialog-title">举报${this.esc(labels[t.targetType] || '内容')}</h4>
                <p class="forum-modal-dialog-message">请选择举报原因，可补充具体说明。</p>
                <div class="forum-report-reasons">
                    ${reasons.map((r, i) => `<label class="forum-report-reason"><input type="radio" name="reportReason" value="${r}" ${i === 0 ? 'checked' : ''}>${r}</label>`).join('')}
                </div>
                <textarea class="forum-modal-dialog-input" rows="3" maxlength="300" placeholder="补充说明（选填）"></textarea>
                <div class="forum-modal-dialog-actions">
                    <button class="forum-btn forum-btn-ghost forum-modal-cancel">取消</button>
                    <button class="forum-btn forum-btn-primary forum-modal-confirm">提交举报</button>
                </div>
            </div>`;
        document.body.appendChild(dialog);
        const close = () => {
            dialog.classList.remove('show');
            setTimeout(() => dialog.remove(), 180);
        };
        dialog.querySelector('.forum-modal-cancel').addEventListener('click', close);
        dialog.querySelector('.forum-modal-dialog-overlay').addEventListener('click', close);
        dialog.querySelector('.forum-modal-confirm').addEventListener('click', () => {
            const checked = dialog.querySelector('input[name="reportReason"]:checked');
            if (!checked) { this.toast('请选择举报原因', 'error'); return; }
            const detail = (dialog.querySelector('textarea').value || '').trim();
            if (window.WebSocketManager) {
                window.WebSocketManager.ensureSend({
                    type: 'submit_report',
                    data: {
                        targetType: t.targetType,
                        targetId: t.targetId,
                        threadId: t.threadId || null,
                        room: t.room || null,
                        snippet: t.snippet || '',
                        reason: checked.value,
                        detail,
                        timestamp: Date.now()
                    }
                });
            }
            close();
        });
        requestAnimationFrame(() => dialog.classList.add('show'));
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

    /* 上传图片到聊天室服务器，返回可直接引用的 URL */
    uploadForumImage(file) {
        return new Promise((resolve, reject) => {
            if (!window.WebSocketManager || typeof window.WebSocketManager.send !== 'function') {
                reject(new Error('未连接到服务器'));
                return;
            }
            const ext = (String(file.name).match(/\.[a-z0-9]+$/i) || ['.png'])[0].toLowerCase();
            const fileName = 'forum_' + Date.now() + ext;
            const reader = new FileReader();
            reader.onerror = () => reject(new Error('文件读取失败'));
            reader.onload = () => {
                let settled = false;
                const handler = (payload) => {
                    if (!payload || settled) return;
                    if (payload.fileName && payload.fileName !== fileName) return;
                    settled = true;
                    window.WebSocketManager.off('forum_image_uploaded', handler);
                    if (payload.success && payload.url) resolve(payload.url);
                    else reject(new Error(payload.message || '上传失败'));
                };
                window.WebSocketManager.on('forum_image_uploaded', handler);
                window.WebSocketManager.send({
                    type: 'upload_forum_image',
                    data: { fileName, fileData: reader.result, timestamp: Date.now() }
                });
                setTimeout(() => {
                    if (settled) return;
                    settled = true;
                    window.WebSocketManager.off('forum_image_uploaded', handler);
                    reject(new Error('上传超时，请重试'));
                }, 30000);
            };
            reader.readAsDataURL(file);
        });
    },

    showImageUrlDialog(callback) {
        const dialog = document.createElement('div');
        dialog.className = 'forum-image-url-dialog';
        dialog.innerHTML = `
            <div class="forum-image-url-dialog-overlay"></div>
            <div class="forum-image-url-dialog-content">
                <h4>插入图片</h4>
                <div class="forum-image-upload-row">
                    <input type="file" class="forum-image-file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label="选择图片文件">
                    <button type="button" class="forum-btn forum-btn-ghost forum-btn-upload">
                        <i class="fas fa-upload"></i> 上传图片
                    </button>
                    <span class="forum-image-upload-tip">支持 jpg / png / gif / webp，最大 5MB</span>
                </div>
                <input type="text" class="forum-image-url-input" placeholder="或粘贴图片链接（https://...）">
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
        const fileInput = dialog.querySelector('.forum-image-file');
        const uploadBtn = dialog.querySelector('.forum-btn-upload');
        
        const close = () => {
            if (dialog.parentNode) document.body.removeChild(dialog);
        };
        
        const confirm = () => {
            const url = input.value.trim();
            callback(url);
            close();
        };

        uploadBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (!/^image\/(png|jpe?g|gif|webp)$/i.test(file.type)) {
                this.toast('仅支持 jpg / png / gif / webp', 'error');
                fileInput.value = '';
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                this.toast('图片不能超过 5MB', 'error');
                fileInput.value = '';
                return;
            }
            uploadBtn.disabled = true;
            uploadBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> 上传中...';
            try {
                const url = await this.uploadForumImage(file);
                callback(url);
                close();
            } catch (err) {
                this.toast(err && err.message ? err.message : '上传失败', 'error');
                uploadBtn.disabled = false;
                uploadBtn.innerHTML = '<i class="fas fa-upload"></i> 上传图片';
                fileInput.value = '';
            }
        });
        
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
    // 列表摘要用：剥掉富文本标签与实体，只留纯文本
    stripHtml(html) {
        return String(html || '')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<\/(p|div|li|blockquote|pre)>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/&nbsp;/g, ' ')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim();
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
    // 侧栏用的短日期：2026.12.07
    formatShortDate(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        if (isNaN(d.getTime())) return '';
        const pad = n => String(n).padStart(2, '0');
        return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    },
    getAvatarUrl(avatar) {
        if (window.UserManager && typeof window.UserManager.getAvatarUrl === 'function') {
            return window.UserManager.getAvatarUrl(avatar);
        }
        if (!avatar) return 'assets/images/avatar1.jpg';
        if (avatar.startsWith('/uploads/') || avatar.startsWith('http')) return avatar;
        if (avatar.startsWith('/assets/images/')) return 'assets/images/' + avatar.slice('/assets/images/'.length);
        if (avatar.startsWith('assets/images/')) return avatar;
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
        let stack = document.getElementById('toastStack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'toastStack';
            document.body.appendChild(stack);
        }
        stack.appendChild(t);
        requestAnimationFrame(() => t.classList.add('show'));
        setTimeout(() => {
            t.classList.remove('show');
            setTimeout(() => t.remove(), 280);
        }, 2800);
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
        const activeTabs = document.querySelectorAll(`.forum-category-tab[data-timeline="${timeline}"]`);
        activeTabs.forEach(t => t.classList.add('active'));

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
                    <img src="${avatarUrl}" alt="头像" class="note-avatar" data-user-id="${note.authorId}" onerror="this.src='assets/images/avatar1.jpg'">
                    <div class="note-info">
                        <div class="note-author" data-user-id="${note.authorId}">${this.escapeHtml(note.author?.nickname || note.author?.username || '未知用户')}</div>
                        <div class="note-meta">${timeStr}</div>
                    </div>
                </div>
                <div class="note-content">${contentHtml}</div>
                ${this.renderNotePluginCard(note)}
                ${renoteHtml}
                ${reactionsHtml}
                ${actionsHtml}
            </div>
        `;
    },

    // 打开网页应用前确认权限，勾选后通过 iframe allow 间接授予
    openWebPermissionDialog(url, title, keys) {
        const labels = {
            camera: '摄像头', microphone: '麦克风', geolocation: '位置信息',
            notifications: '通知', 'clipboard-read': '读取剪贴板',
            'clipboard-write': '写入剪贴板', fullscreen: '全屏', midi: 'MIDI 设备'
        };
        const valid = keys.filter(k => Object.prototype.hasOwnProperty.call(labels, k));
        if (!valid.length) {
            const pmOpen = window.PluginManager;
            if (pmOpen && typeof pmOpen.openWebMiniprogram === 'function') {
                pmOpen.openWebMiniprogram(url, title);
            }
            return;
        }
        let overlay = document.getElementById('forumWebPermissionModal');
        if (overlay) overlay.remove();
        overlay = document.createElement('div');
        overlay.id = 'forumWebPermissionModal';
        overlay.className = 'modal-overlay open';
        overlay.style.cssText = 'position:fixed;inset:0;z-index:420;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.5);';
        const items = valid.map(k => `<label class="forum-web-perm-item" style="display:flex;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border-color);border-radius:8px;margin-bottom:8px;cursor:pointer;"><input type="checkbox" data-perm-key="${k}" checked><span>${labels[k]}</span></label>`).join('');
        overlay.innerHTML = `<div style="width:380px;max-width:92vw;background:var(--surface-color);border-radius:14px;padding:18px;">
            <h4 style="margin:0 0 10px;font-size:16px;">网页应用权限请求</h4>
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:12px;">「${this.escapeHtml(String(title))}」可能使用以下权限，选择允许后才会传递给该网页应用。</div>
            <div>${items}</div>
            <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px;">
                <button type="button" data-perm-cancel style="padding:8px 14px;border:1px solid var(--border-color);border-radius:8px;background:transparent;color:var(--text-primary);cursor:pointer;">取消</button>
                <button type="button" data-perm-ok style="padding:8px 14px;border:none;border-radius:8px;background:var(--primary-color);color:#fff;cursor:pointer;">允许并打开</button>
            </div>
        </div>`;
        document.body.appendChild(overlay);
        overlay.querySelector('[data-perm-cancel]').addEventListener('click', () => overlay.remove());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
        overlay.querySelector('[data-perm-ok]').addEventListener('click', () => {
            const granted = Array.from(overlay.querySelectorAll('input[data-perm-key]:checked')).map(el => el.dataset.permKey);
            overlay.remove();
            const pmOpen = window.PluginManager;
            if (pmOpen && typeof pmOpen.openWebMiniprogram === 'function') {
                pmOpen.openWebMiniprogram(url, title, granted);
            }
        });
    },

    // 插件跳转卡片点击（动态卡片 + 帖子内插入的卡片），事件委托
    _bindPluginCardClicks() {
        const handler = async (e) => {
            const card = e.target.closest('.note-plugin-card, .forum-post-plugin-card');
            if (!card) return;
            // 编辑器内的卡片用于编辑/删除，不触发打开插件
            if (card.closest('#forumEditorContent, [contenteditable="true"]')) return;
            e.preventDefault();
            e.stopPropagation();
            const webUrl = card.dataset.webUrl;
            if (webUrl) {
                const webTitle = card.dataset.webTitle || '网页';
                const keys = String(card.dataset.webPermissions || '').split(',').filter(Boolean);
                if (keys.length && typeof this.openWebPermissionDialog === 'function') {
                    this.openWebPermissionDialog(webUrl, webTitle, keys);
                } else if (window.PluginManager && typeof window.PluginManager.openWebMiniprogram === 'function') {
                    window.PluginManager.openWebMiniprogram(webUrl, webTitle);
                } else if (window.open) {
                    window.open(webUrl, '_blank', 'noopener,noreferrer');
                }
                return;
            }
            const filename = card.dataset.pluginFile;
            if (!filename || !window.PluginManager) return;
            const pm = window.PluginManager;
            try {
                await pm.openMarketPluginByFilename(filename);
            } catch (err) {
                console.error('打开插件失败:', err);
                if (this.toast) this.toast('打开插件失败', 'error');
            }
        };
        document.addEventListener('click', handler);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                const card = e.target.closest && e.target.closest('.note-plugin-card');
                if (card) handler(e);
            }
        });
    },

    // 动态里的插件跳转小卡片
    renderNotePluginCard(note) {
        const card = note.pluginCard || {};
        const filename = note.pluginFilename || card.filename || '';
        if (!filename) return '';
        const name = this.escapeHtml(card.name || filename.replace(/\.(ctpark|mlpack)$/i, ''));
        const author = this.escapeHtml(card.author || '未知作者');
        const cat = this.escapeHtml(card.category || '插件');
        const downloads = Number(card.downloads || 0);
        // 封面优先取动态自带的 card.cover，历史动态回退市场缓存；不再用图标代替封面
        let thumb = '';
        try {
            const pm = window.PluginManager;
            const m = pm && (pm._marketCache || []).find(x => x.filename === filename);
            const meta = (m && m.publishMeta) || {};
            const img = card.cover || meta.cover;
            if (img && /^(https?:|data:image|\/)/.test(img)) {
                thumb = `<img src="${this.escapeHtml(img)}" alt="" class="note-plugin-thumb">`;
            }
        } catch (e) {}
        if (!thumb) thumb = '<div class="note-plugin-thumb-ph"><i class="fas fa-puzzle-piece"></i></div>';
        return `
            <div class="note-plugin-card" data-plugin-file="${this.escapeHtml(filename)}" role="button" tabindex="0">
                <div class="note-plugin-thumb-wrap">${thumb}</div>
                <div class="note-plugin-info">
                    <div class="note-plugin-name">${name}</div>
                    <div class="note-plugin-meta"><span class="note-plugin-cat">${cat}</span><span class="note-plugin-author">${author}</span>${downloads ? `<span class="note-plugin-downloads">${downloads} 次下载</span>` : ''}</div>
                </div>
                <div class="note-plugin-go">去试试 <i class="fas fa-arrow-right"></i></div>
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

