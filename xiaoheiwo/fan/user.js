// user.js v20260729 — B站风格用户空间脚本
(function() {
    'use strict';

    var state = {
        userId: null,
        user: null,
        me: null,
        isSelf: false,
        currentTab: 'home',
        following: false,
        pendingAvatarUrl: null,
        pages: {
            art: 1,
            novel: 1,
            favorites: 1,
            followings: 1,
            followers: 1
        },
        loaded: {
            home: false,
            art: false,
            novel: false,
            favorites: false,
            followings: false,
            followers: false
        },
        hasMore: {
            art: true,
            novel: true,
            favorites: true,
            followings: true,
            followers: true
        },
        loading: {
            art: false,
            novel: false,
            favorites: false,
            followings: false,
            followers: false
        },
        pageSize: {
            art: 16,
            novel: 10,
            favorites: 16,
            followings: 20,
            followers: 20
        }
    };

    var DEFAULT_AVATARS = [
        '../chat/assets/images/avatar1.jpg',
        '../chat/assets/images/avatar2.jpg',
        '../chat/assets/images/avatar3.png',
        '../chat/assets/images/avatar4.png'
    ];

    function hashStr(s) {
        var h = 0;
        for (var i = 0; i < s.length; i++) {
            h = ((h << 5) - h) + s.charCodeAt(i);
            h |= 0;
        }
        return h;
    }

    function getDefaultAvatar(id) {
        var idx = 0;
        if (id) {
            if (typeof id === 'number') idx = Math.abs(id) % 4;
            else idx = Math.abs(hashStr(String(id))) % 4;
        }
        return DEFAULT_AVATARS[idx];
    }

    function getUserAvatar(u) {
        if (!u) return getDefaultAvatar();
        return u.avatar || u.avatarUrl || u.headImg || getDefaultAvatar(u.id);
    }

    function escapeHtml(s) {
        if (!s) return '';
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatDate(dateStr) {
        if (!dateStr) return '';
        try {
            var d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            var now = new Date();
            var diff = now - d;
            var mins = Math.floor(diff / 60000);
            if (mins < 1) return '刚刚';
            if (mins < 60) return mins + ' 分钟前';
            var hours = Math.floor(mins / 60);
            if (hours < 24) return hours + ' 小时前';
            var days = Math.floor(hours / 24);
            if (days === 1) return '昨天';
            if (days < 7) return days + ' 天前';
            if (days < 30) return Math.floor(days / 7) + ' 周前';
            return d.toLocaleDateString('zh-CN');
        } catch (e) {
            return String(dateStr);
        }
    }

    function formatDateShort(dateStr) {
        if (!dateStr) return '';
        try {
            var d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            return (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
        } catch (e) {
            return String(dateStr);
        }
    }

    function formatCount(n) {
        if (n == null) return 0;
        var num = Number(n) || 0;
        if (num >= 10000) return (num / 10000).toFixed(1).replace(/\.0$/, '') + '万';
        if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
        return String(num);
    }

    function animateNum(el, target) {
        if (!el) return;
        var start = parseInt(el.textContent) || 0;
        var duration = 700;
        var startTime = null;
        function step(ts) {
            if (!startTime) startTime = ts;
            var p = Math.min(1, (ts - startTime) / duration);
            var eased = 1 - Math.pow(1 - p, 3);
            el.textContent = Math.floor(start + (target - start) * eased);
            if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
    }

    function showToast(message, type) {
        var toast = document.createElement('div');
        toast.className = 'toast' + (type ? ' ' + type : ' info');
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(function() {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 2500);
    }

    function initTheme() {
        var toggle = document.getElementById('themeToggle');
        if (!toggle) return;
        var sunIcon = toggle.querySelector('.icon-sun');
        var moonIcon = toggle.querySelector('.icon-moon');
        function updateIcons() {
            var theme = document.documentElement.getAttribute('data-theme') || 'light';
            if (theme === 'dark') {
                if (sunIcon) sunIcon.style.display = 'none';
                if (moonIcon) moonIcon.style.display = 'block';
            } else {
                if (sunIcon) sunIcon.style.display = 'block';
                if (moonIcon) moonIcon.style.display = 'none';
            }
        }
        toggle.addEventListener('click', function() {
            var current = document.documentElement.getAttribute('data-theme') || 'light';
            var next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            try { localStorage.setItem('fan-theme', next); } catch(e) {}
            updateIcons();
        });
        try {
            var stored = localStorage.getItem('fan-theme');
            if (stored === 'dark' || stored === 'light') {
                document.documentElement.setAttribute('data-theme', stored);
            }
        } catch(e) {}
        updateIcons();
    }

    function initAuth() {
        if (window.FanAuth && FanAuth.initHeader) {
            FanAuth.initHeader(document.getElementById('fanUserBox'));
        }
    }

    function getUserIdFromUrl() {
        var search = window.location.search || '';
        var match = search.match(/[?&]id=([^&]+)/);
        if (match) {
            try { return decodeURIComponent(match[1]); } catch (e) { return match[1]; }
        }
        return null;
    }

    function getChatSignature() {
        try {
            var raw = localStorage.getItem('lxh_chat_user_info');
            if (raw) {
                var obj = JSON.parse(raw);
                return obj && obj.signature ? obj.signature : '';
            }
        } catch(e) {}
        return '';
    }

    function normalizeUser(u) {
        if (!u) return null;
        var obj = u.user || u.data || u;
        return {
            id: obj.id || obj.userId || obj.uid,
            nickname: obj.nickname || obj.nick || obj.username || ('用户' + (obj.id || '')),
            username: obj.username || obj.user || '',
            avatar: obj.avatar || obj.avatarUrl || obj.headImg || '',
            banner: obj.banner || '',
            signature: obj.signature || obj.bio || obj.sign || '',
            createdAt: obj.createdAt || obj.createTime || obj.joinDate || obj.date || '',
            location: obj.location || obj.ipLocation || obj.region || '',
            artCount: obj.artCount != null ? obj.artCount : (obj.worksArtCount || 0),
            novelCount: obj.novelCount != null ? obj.novelCount : (obj.worksNovelCount || 0),
            followingsCount: obj.followingsCount != null ? obj.followingsCount : (obj.followingCount || obj.followings || 0),
            followersCount: obj.followersCount != null ? obj.followersCount : (obj.followerCount || obj.followers || 0),
            likeCount: obj.likeCount != null ? obj.likeCount : (obj.totalLikes || obj.likes || 0),
            following: !!obj.following,
            followedBy: !!obj.followedBy
        };
    }

    function normalizeWork(w) {
        return {
            id: w.id || w.workId || w._id || ('w_' + Math.random().toString(36).slice(2, 10)),
            title: w.title || '未命名作品',
            type: w.type || 'art',
            cover: w.cover || w.thumbnail || w.coverUrl || w.imageUrl || '',
            date: w.date || w.createdAt || w.updateTime || w.publishDate || '',
            likeCount: w.likeCount || w.likes || w.like_count || 0,
            favoriteCount: w.favoriteCount || w.favorites || w.favCount || 0,
            wordCount: w.wordCount || w.words || w.word_count || 0,
            chapterCount: w.chapterCount || w.chapters || (Array.isArray(w.chapters) ? w.chapters.length : 0),
            description: w.description || w.desc || w.summary || '',
            authorId: w.authorId || w.userId || w.uid || null,
            author: w.authorNickname || w.author || w.authorName || '',
            draft: !!(w.isDraft === true || w.published === false)
        };
    }

    function normalizeFriendUser(u) {
        return {
            id: u.id || u.userId || u.uid || u.friendId || '',
            nickname: u.nickname || u.nick || u.username || '用户',
            avatar: u.avatar || u.avatarUrl || u.headImg || '',
            signature: u.signature || u.bio || '',
            following: u.following != null ? u.following : (u.isFollowing || false),
            followedBy: u.followedBy != null ? u.followedBy : (u.followsMe || false)
        };
    }

    // 初始化
    function init() {
        initTheme();
        initAuth();

        var urlId = getUserIdFromUrl();
        state.me = window.FanAuth && FanAuth.getUser ? FanAuth.getUser() : null;

        if (!urlId) {
            if (state.me && state.me.id) {
                state.userId = state.me.id;
            } else {
                window.location.href = 'index.html';
                return;
            }
        } else {
            state.userId = urlId;
        }

        state.isSelf = !!(state.me && state.userId && (
            String(state.me.id) === String(state.userId) ||
            (state.me.username && String(state.me.username) === String(state.userId))
        ));

        initTabs();
        initBannerStats();
        initBannerUpload();
        loadUser();
    }

    function initBannerUpload() {
        var uploadBtn = document.getElementById('bannerUploadBtn');
        var resetBtn = document.getElementById('bannerResetBtn');
        var fileInput = document.getElementById('bannerFileInput');
        if (uploadBtn && fileInput) {
            uploadBtn.addEventListener('click', function() { fileInput.click(); });
            fileInput.addEventListener('change', function(e) {
                var file = e.target.files && e.target.files[0];
                if (!file) return;
                if (file.size > 10 * 1024 * 1024) {
                    showToast('封面不能超过 10MB', 'error');
                    fileInput.value = '';
                    return;
                }
                uploadBanner(file);
            });
        }
        if (resetBtn) {
            resetBtn.addEventListener('click', function() { resetBanner(); });
        }
    }

    function uploadBanner(file) {
        var curUser = (window.FanAuth && FanAuth.getUser) ? FanAuth.getUser() : null;
        var curId = curUser ? (curUser.id || curUser.username) : state.userId;
        if (!curId) { showToast('请先登录', 'error'); return; }
        var formData = new FormData();
        formData.append('userId', curId);
        formData.append('file', file);
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/fan/upload-banner', true);
        xhr.onload = function() {
            if (xhr.status === 200) {
                try {
                    var res = JSON.parse(xhr.responseText);
                    if (res.success && res.bannerUrl) {
                        if (state.user) state.user.banner = res.bannerUrl;
                        if (state.me && window.FanAuth && FanAuth.saveUser) {
                            var newMe = Object.assign({}, state.me, { banner: res.bannerUrl });
                            FanAuth.saveUser(newMe);
                            state.me = FanAuth.getUser();
                        }
                        renderBanner();
                        showToast('封面更新成功', 'success');
                    } else {
                        showToast(res.error || '上传失败', 'error');
                    }
                } catch(e) { showToast('上传失败', 'error'); }
            } else {
                showToast('上传失败：HTTP ' + xhr.status, 'error');
            }
        };
        xhr.onerror = function() { showToast('网络错误', 'error'); };
        xhr.send(formData);
    }

    function resetBanner() {
        if (!state.user || !state.user.banner) return;
        if (!confirm('确定要恢复默认封面吗？')) return;
        fetch('/api/fan/users/' + encodeURIComponent(state.userId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: state.userId, banner: '' })
        }).then(function(r) { return r.json().catch(function() { return {}; }); })
        .then(function() {
            if (state.user) state.user.banner = '';
            if (state.me && window.FanAuth && FanAuth.saveUser) {
                var newMe = Object.assign({}, state.me);
                delete newMe.banner;
                FanAuth.saveUser(newMe);
                state.me = FanAuth.getUser();
            }
            renderBanner();
            showToast('已恢复默认封面', 'success');
        }).catch(function() { showToast('网络错误', 'error'); });
    }

    function initTabs() {
        var tabs = document.querySelectorAll('.space-tab');
        tabs.forEach(function(tab) {
            tab.addEventListener('click', function() {
                switchTab(tab.dataset.tab);
            });
        });
    }

    function switchTab(tabName) {
        if (!tabName) return;
        state.currentTab = tabName;

        var tabs = document.querySelectorAll('.space-tab');
        tabs.forEach(function(t) {
            t.classList.toggle('active', t.dataset.tab === tabName);
        });

        var panels = document.querySelectorAll('.space-tab-panel');
        panels.forEach(function(p) {
            p.classList.toggle('active', p.id === 'panel-' + tabName);
        });

        if (!state.loaded[tabName]) {
            loadTabContent(tabName);
        }

        var statsTabs = ['followings', 'followers'];
        if (statsTabs.indexOf(tabName) === -1) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }

    function initBannerStats() {
        var items = document.querySelectorAll('.user-stat-item[data-tab]');
        items.forEach(function(item) {
            item.addEventListener('click', function() {
                switchTab(item.dataset.tab);
            });
        });
    }

    // 加载用户基本信息
    function loadUser() {
        var url = '/api/fan/users/' + encodeURIComponent(state.userId);
        if (state.me && state.me.id) {
            url += '?viewerId=' + encodeURIComponent(state.me.id);
        }
        fetch(url)
            .then(function(r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function(data) {
                var user = normalizeUser(data);
                if (!user || !user.id) {
                    show404();
                    return;
                }
                state.user = user;
                state.following = !!user.following;
                renderBanner();
                renderProfileCard();
                loadTabContent(state.currentTab);
            })
            .catch(function() {
                var fallback = {
                    id: state.userId,
                    nickname: '用户' + String(state.userId).slice(-6),
                    signature: '这个人很懒，什么都没写',
                    avatar: '',
                    createdAt: '',
                    location: '',
                    artCount: 0,
                    novelCount: 0,
                    followingsCount: 0,
                    followersCount: 0,
                    likeCount: 0,
                    following: false
                };
                state.user = fallback;
                renderBanner();
                renderProfileCard();
                loadTabContent(state.currentTab);
            });
    }

    function show404() {
        var main = document.querySelector('.space-main');
        if (!main) return;
        main.innerHTML = '<div class="space-empty"><div class="space-empty-icon"><svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg></div><div class="space-empty-text">用户不存在</div><div class="space-empty-sub">该用户可能已被删除</div><a href="index.html" class="back-link" style="margin-top:16px;display:inline-block">返回广场</a></div>';
    }

    // 渲染横幅
    function renderBanner() {
        var u = state.user;
        var banner = document.getElementById('userBanner');
        if (banner && u.banner) {
            banner.classList.add('has-custom-bg');
            banner.style.backgroundImage = 'url(' + u.banner + ')';
        } else if (banner) {
            banner.classList.remove('has-custom-bg');
            banner.style.backgroundImage = '';
        }

        var bgUpload = document.getElementById('bannerBgUpload');
        if (bgUpload) {
            bgUpload.style.display = state.isSelf ? 'flex' : 'none';
        }

        var av = document.getElementById('userAvatar');
        if (av) {
            av.src = getUserAvatar(u);
            av.onerror = function() {
                if (this.getAttribute('data-avatar-fallback')) { this.style.display = 'none'; return; }
                this.setAttribute('data-avatar-fallback', '1');
                this.src = getDefaultAvatar(u.id);
            };
        }
        var nm = document.getElementById('userName');
        if (nm) nm.textContent = u.nickname || '用户';
        var bio = document.getElementById('userBio');
        if (bio) bio.textContent = u.signature || '这个人很懒，什么都没写~';
        var idTag = document.getElementById('userIdTag');
        if (idTag) {
            var shortId = String(u.id).slice(-8);
            idTag.textContent = 'ID: ' + shortId;
            idTag.title = 'UID: ' + u.id;
        }

        var worksTotal = (Number(u.artCount) || 0) + (Number(u.novelCount) || 0);
        animateNum(document.getElementById('statFollowings'), Number(u.followingsCount) || 0);
        animateNum(document.getElementById('statFollowers'), Number(u.followersCount) || 0);
        animateNum(document.getElementById('statLikes'), Number(u.likeCount) || 0);
        animateNum(document.getElementById('statWorks'), worksTotal);

        renderActions();
    }

    function renderActions() {
        var wrap = document.getElementById('userActions');
        if (!wrap) return;
        wrap.innerHTML = '';

        if (state.isSelf) {
            var editBtn = document.createElement('button');
            editBtn.className = 'user-action-btn edit';
            editBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg> 编辑资料';
            editBtn.addEventListener('click', openEditModal);
            wrap.appendChild(editBtn);
        } else {
            var followBtn = document.createElement('button');
            var mutual = state.following && state.user.followedBy;
            var backFollow = !state.following && state.user.followedBy;
            followBtn.className = 'user-action-btn ' + (mutual ? 'followed mutual' : (state.following ? 'followed' : 'follow'));
            followBtn.id = 'followBtn';
            followBtn.textContent = mutual ? '互相关注' : (state.following ? '已关注' : (backFollow ? '回关' : '+ 关注'));
            followBtn.addEventListener('click', function() { toggleFollow(); });
            wrap.appendChild(followBtn);

            var msgBtn = document.createElement('button');
            msgBtn.className = 'user-action-btn message';
            msgBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg> 发私信';
            msgBtn.addEventListener('click', function() { openMsgModal(state.user.id); });
            wrap.appendChild(msgBtn);
        }
    }

    // 渲染个人资料卡
    function renderProfileCard() {
        var card = document.getElementById('userProfileCard');
        if (!card) return;
        var u = state.user;

        var joinStr = '';
        if (u.createdAt) {
            try {
                var d = new Date(u.createdAt);
                joinStr = d.getFullYear() + '年' + (d.getMonth() + 1) + '月';
            } catch(e) { joinStr = String(u.createdAt); }
        }

        var chatSig = getChatSignature();
        var authorIntro = u.signature || chatSig || '这个人很神秘，什么都没有留下~';

        card.innerHTML = [
            '<div class="user-profile-top">',
                '<img class="user-profile-avatar" src="' + escapeHtml(getUserAvatar(u)) + '" alt="" onerror="this.src=\'' + getDefaultAvatar(u.id) + '\'">',
                '<div class="user-profile-name">' + escapeHtml(u.nickname) + '</div>',
                '<div class="user-profile-bio">' + escapeHtml(u.signature || '这个人很懒，什么都没写') + '</div>',
                '<div class="user-profile-stats">',
                    '<div class="user-profile-stat" onclick="window.SpacePage.switchTab(\'followings\')"><span class="up-num">' + (u.followingsCount || 0) + '</span><span class="up-label">关注</span></div>',
                    '<div class="up-divider"></div>',
                    '<div class="user-profile-stat" onclick="window.SpacePage.switchTab(\'followers\')"><span class="up-num">' + (u.followersCount || 0) + '</span><span class="up-label">粉丝</span></div>',
                    '<div class="up-divider"></div>',
                    '<div class="user-profile-stat"><span class="up-num">' + (u.likeCount || 0) + '</span><span class="up-label">获赞</span></div>',
                '</div>',
            '</div>',
            '<div class="user-profile-section">',
                '<div class="user-profile-row"><span class="up-row-label">加入时间</span><span class="up-row-val">' + escapeHtml(joinStr || '未知') + '</span></div>',
                '<div class="user-profile-row"><span class="up-row-label">IP属地</span><span class="up-row-val">' + escapeHtml(u.location || '未知地区') + '</span></div>',
            '</div>',
            '<div class="user-profile-section">',
                '<div class="user-profile-signature">' + escapeHtml(authorIntro) + '</div>',
            '</div>'
        ].join('');
    }

    // Tab 内容加载
    function loadTabContent(tabName) {
        state.loaded[tabName] = true;
        switch(tabName) {
            case 'home': loadHomeContent(); break;
            case 'art': loadArt(1, true); break;
            case 'novel': loadNovel(1, true); break;
            case 'favorites': loadFavorites(1, true); break;
            case 'followings': loadFollowings(1, true); break;
            case 'followers': loadFollowers(1, true); break;
        }
    }

    // 主页
    function loadHomeContent() {
        var draftParam = state.isSelf ? '&includeDrafts=1' : '';
        var artUrl = '/api/fan/works?authorId=' + encodeURIComponent(state.userId) + '&type=art&page=1&pageSize=4' + draftParam;
        var novelUrl = '/api/fan/works?authorId=' + encodeURIComponent(state.userId) + '&type=novel&page=1&pageSize=4' + draftParam;

        var artPromise = fetch(artUrl)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                if (!d) return [];
                var arr = Array.isArray(d) ? d : (d.works || d.data || d.art || []);
                return arr.slice(0, 4).map(normalizeWork);
            })
            .catch(function() { return []; });

        var novelPromise = fetch(novelUrl)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                if (!d) return [];
                var arr = Array.isArray(d) ? d : (d.works || d.data || d.novel || []);
                return arr.slice(0, 4).map(normalizeWork);
            })
            .catch(function() { return []; });

        Promise.all([artPromise, novelPromise]).then(function(results) {
            renderHomeArt(results[0]);
            renderHomeNovel(results[1]);
        });
    }

    function renderHomeArt(works) {
        var container = document.getElementById('homeArtList');
        if (!container) return;
        if (!works || works.length === 0) {
            container.innerHTML = emptyHtml('还没有画作投稿', '作者还没有发布任何画作');
            return;
        }
        container.innerHTML = '';
        works.forEach(function(w) {
            container.appendChild(createMiniArtCard(w));
        });
    }

    function createMiniArtCard(w) {
        var div = document.createElement('div');
        div.className = 'user-card-mini';
        var coverSrc = w.cover || '';
        var coverHtml = coverSrc
            ? '<img src="' + escapeHtml(coverSrc) + '" alt="" onerror="this.parentNode.innerHTML=\'<div class=\\\'placeholder\\\' style=\\\'display:flex;align-items:center;justify-content:center;height:100%;opacity:.4;color:var(--fan-text-muted)\\\'><svg width=\\\'32\\\' height=\\\'32\\\' viewBox=\\\'0 0 24 24\\\' fill=\\\'none\\\' stroke=\\\'currentColor\\\' stroke-width=\\\'1.5\\\'><path d=\\\'M12 19l7-7 3 3-7 7-3-3z\\\'/><circle cx=\\\'11\\\' cy=\\\'11\\\' r=\\\'2\\\'/></svg></div>\'">'
            : '<div class="placeholder" style="display:flex;align-items:center;justify-content:center;height:100%;opacity:.4;color:var(--fan-text-muted)"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 19l7-7 3 3-7 7-3-3z"/><circle cx="11" cy="11" r="2"/></svg></div>';

        div.innerHTML = [
            '<div class="user-card-mini-thumb">' + coverHtml + '</div>',
            '<div class="user-card-mini-body">',
                '<div class="user-card-mini-title" title="' + escapeHtml(w.title) + '">' + escapeHtml(w.title) + (w.draft ? '<em class="draft-badge">草稿</em>' : '') + '</div>',
                '<div class="user-card-mini-meta">',
                    '<span>' + formatDateShort(w.date) + '</span>',
                    '<span>' + formatCount(w.likeCount) + ' 赞</span>',
                '</div>',
            '</div>'
        ].join('');

        div.addEventListener('click', function() {
            window.location.href = 'work.html?id=' + encodeURIComponent(w.id);
        });
        return div;
    }

    function renderHomeNovel(works) {
        var container = document.getElementById('homeNovelList');
        if (!container) return;
        if (!works || works.length === 0) {
            container.innerHTML = emptyHtml('还没有小说投稿', '作者还没有发布任何小说章节');
            return;
        }
        container.innerHTML = '';
        works.forEach(function(w) {
            container.appendChild(createMiniNovelCard(w));
        });
    }

    function createMiniNovelCard(w) {
        var div = document.createElement('div');
        div.className = 'user-novel-mini';
        var coverSrc = w.cover || '';
        var coverHtml = coverSrc
            ? '<img src="' + escapeHtml(coverSrc) + '" alt="" onerror="this.parentNode.innerHTML=\'<svg width=32 height=32 viewBox=\\\'0 0 24 24\\\' fill=none stroke=currentColor stroke-width=1.5><path d=\\\'M4 19.5A2.5 2.5 0 0 1 6.5 17H20\\\'/><path d=\\\'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z\\\'/></svg>\'">'
            : '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="opacity:.55"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';

        div.innerHTML = [
            '<div class="user-novel-mini-cover">' + coverHtml + '</div>',
            '<div class="user-novel-mini-info">',
                '<div class="user-novel-mini-title" title="' + escapeHtml(w.title) + '">' + escapeHtml(w.title) + (w.draft ? '<em class="draft-badge">草稿</em>' : '') + '</div>',
                '<div class="user-novel-mini-desc">' + escapeHtml(w.description || '暂无简介') + '</div>',
                '<div class="user-novel-mini-stats">',
                    '<span>' + formatCount(w.wordCount) + ' 字</span>',
                    '<span>·</span>',
                    '<span>' + (w.chapterCount || 0) + ' 章</span>',
                    '<span>·</span>',
                    '<span>' + formatDateShort(w.date) + '</span>',
                '</div>',
            '</div>'
        ].join('');

        div.addEventListener('click', function() {
            window.location.href = 'work.html?id=' + encodeURIComponent(w.id);
        });
        return div;
    }

    function emptyHtml(title, sub) {
        return '<div class="space-empty" style="padding:40px 20px"><div class="space-empty-icon"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div><div class="space-empty-text">' + escapeHtml(title) + '</div><div class="space-empty-sub">' + escapeHtml(sub || '') + '</div></div>';
    }

    // 画作
    function loadArt(page, reset) {
        if (state.loading.art) return;
        state.loading.art = true;
        var container = document.getElementById('artList');
        var loadMore = document.getElementById('artLoadMore');
        if (reset && container) {
            container.innerHTML = '<div class="loading" style="grid-column:1/-1"><div class="spinner"></div>加载中...</div>';
        }
        var url = '/api/fan/works?authorId=' + encodeURIComponent(state.userId) + '&type=art&page=' + page + '&pageSize=' + state.pageSize.art + (state.isSelf ? '&includeDrafts=1' : '');
        fetch(url)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                state.loading.art = false;
                var arr = [];
                if (d) {
                    arr = Array.isArray(d) ? d : (d.works || d.data || d.art || []);
                }
                arr = arr.map(normalizeWork);
                var total = d && (d.total != null) ? d.total : (Array.isArray(d) ? d.length : null);
                renderArt(arr, reset, total);
            })
            .catch(function() {
                state.loading.art = false;
                renderArt([], reset, null);
            });
    }

    function renderArt(list, reset, total) {
        var container = document.getElementById('artList');
        var loadMore = document.getElementById('artLoadMore');
        if (!container) return;

        if (reset) {
            if (list.length === 0) {
                container.innerHTML = emptyHtml('还没有画作投稿', '快去创作你的第一幅作品吧~');
                if (loadMore) loadMore.style.display = 'none';
                return;
            }
            container.innerHTML = '';
        } else {
            var oldLoading = container.querySelector('.loading');
            if (oldLoading) oldLoading.parentNode.removeChild(oldLoading);
        }

        list.forEach(function(w) {
            container.appendChild(createArtCard(w));
        });

        var rendered = container.querySelectorAll('.user-art-card').length;
        var hasMore = list.length >= state.pageSize.art;
        if (total != null) hasMore = rendered < total;
        state.hasMore.art = hasMore;
        if (loadMore) {
            loadMore.style.display = hasMore ? 'flex' : 'none';
            var btn = loadMore.querySelector('button');
            if (btn) btn.disabled = false;
        }
    }

    function createArtCard(w) {
        var div = document.createElement('div');
        div.className = 'user-art-card';
        var coverSrc = w.cover || '';
        var coverHtml = coverSrc
            ? '<img src="' + escapeHtml(coverSrc) + '" alt="" loading="lazy" onerror="this.style.display=\'none\';this.parentNode.innerHTML=\'<div style=\\\'display:flex;align-items:center;justify-content:center;height:100%;opacity:.4;color:var(--fan-text-muted)\\\'><svg width=48 height=48 viewBox=\\\'0 0 24 24\\\' fill=none stroke=currentColor stroke-width=1.5><path d=\\\'M12 19l7-7 3 3-7 7-3-3z\\\'/><circle cx=11 cy=11 r=2/></svg></div>\'">'
            : '<div style="display:flex;align-items:center;justify-content:center;height:100%;opacity:.4;color:var(--fan-text-muted)"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 19l7-7 3 3-7 7-3-3z"/><circle cx="11" cy="11" r="2"/></svg></div>';

        div.innerHTML = [
            '<div class="user-art-cover">' + coverHtml + '</div>',
            '<div class="user-art-body">',
                '<div class="user-art-title" title="' + escapeHtml(w.title) + '">' + escapeHtml(w.title) + (w.draft ? '<em class="draft-badge">草稿</em>' : '') + '</div>',
                '<div class="user-art-meta">',
                    '<span class="uam-left">',
                        '<span class="uam-stat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-6 0v4"/><path d="M7 22h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2z"/></svg> ' + formatCount(w.likeCount) + '</span>',
                        '<span class="uam-stat"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> ' + formatCount(w.favoriteCount) + '</span>',
                    '</span>',
                    '<span>' + formatDate(w.date) + '</span>',
                '</div>',
            '</div>'
        ].join('');

        div.addEventListener('click', function() {
            window.location.href = 'work.html?id=' + encodeURIComponent(w.id);
        });
        return div;
    }

    // 小说
    function loadNovel(page, reset) {
        if (state.loading.novel) return;
        state.loading.novel = true;
        var container = document.getElementById('novelList');
        if (reset && container) {
            container.innerHTML = '<div class="loading"><div class="spinner"></div>加载中...</div>';
        }
        var url = '/api/fan/works?authorId=' + encodeURIComponent(state.userId) + '&type=novel&page=' + page + '&pageSize=' + state.pageSize.novel + (state.isSelf ? '&includeDrafts=1' : '');
        fetch(url)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                state.loading.novel = false;
                var arr = [];
                if (d) {
                    arr = Array.isArray(d) ? d : (d.works || d.data || d.novel || []);
                }
                arr = arr.map(normalizeWork);
                var total = d && (d.total != null) ? d.total : null;
                renderNovel(arr, reset, total);
            })
            .catch(function() {
                state.loading.novel = false;
                renderNovel([], reset, null);
            });
    }

    function renderNovel(list, reset, total) {
        var container = document.getElementById('novelList');
        var loadMore = document.getElementById('novelLoadMore');
        if (!container) return;

        if (reset) {
            if (list.length === 0) {
                container.innerHTML = emptyHtml('还没有小说投稿', '快来写下你的第一篇小说吧~');
                if (loadMore) loadMore.style.display = 'none';
                return;
            }
            container.innerHTML = '';
        } else {
            var oldLoading = container.querySelector('.loading');
            if (oldLoading) oldLoading.parentNode.removeChild(oldLoading);
        }

        list.forEach(function(w) {
            container.appendChild(createNovelCard(w));
        });

        var rendered = container.querySelectorAll('.user-novel-card').length;
        var hasMore = list.length >= state.pageSize.novel;
        if (total != null) hasMore = rendered < total;
        state.hasMore.novel = hasMore;
        if (loadMore) {
            loadMore.style.display = hasMore ? 'flex' : 'none';
            var btn = loadMore.querySelector('button');
            if (btn) btn.disabled = false;
        }
    }

    function createNovelCard(w) {
        var div = document.createElement('div');
        div.className = 'user-novel-card';
        var coverSrc = w.cover || '';
        var coverHtml = coverSrc
            ? '<img src="' + escapeHtml(coverSrc) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'
            : '';

        div.innerHTML = [
            '<div class="user-novel-cover">',
                coverHtml,
                (coverSrc ? '' : '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'),
            '</div>',
            '<div class="user-novel-info">',
                '<div class="user-novel-title" title="' + escapeHtml(w.title) + '">' + escapeHtml(w.title) + (w.draft ? '<em class="draft-badge">草稿</em>' : '') + '</div>',
                '<div class="user-novel-desc">' + escapeHtml(w.description || '暂无简介，快来阅读吧~') + '</div>',
                '<div class="user-novel-bottom">',
                    '<div class="user-novel-stats">',
                        '<span><svg class="feat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg> ' + (w.chapterCount || 0) + ' 章</span>',
                        '<span><svg class="feat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg> ' + formatCount(w.wordCount) + ' 字</span>',
                        '<span><svg class="feat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg> ' + formatCount(w.likeCount) + ' 赞</span>',
                    '</div>',
                    '<span class="user-novel-updated">更新：' + formatDate(w.date) + '</span>',
                '</div>',
            '</div>'
        ].join('');

        div.addEventListener('click', function() {
            window.location.href = 'work.html?id=' + encodeURIComponent(w.id);
        });
        return div;
    }

    // 收藏
    function loadFavorites(page, reset) {
        if (state.loading.favorites) return;
        state.loading.favorites = true;
        var container = document.getElementById('favList');
        if (reset && container) {
            container.innerHTML = '<div class="loading" style="grid-column:1/-1"><div class="spinner"></div>加载中...</div>';
        }
        var url = '/api/fan/users/' + encodeURIComponent(state.userId) + '/favorites?page=' + page + '&pageSize=' + state.pageSize.favorites;
        fetch(url)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                state.loading.favorites = false;
                var arr = [];
                if (d) {
                    arr = Array.isArray(d) ? d : (d.works || d.data || d.favorites || []);
                }
                arr = arr.map(normalizeWork);
                var total = d && (d.total != null) ? d.total : null;
                renderFavorites(arr, reset, total);
            })
            .catch(function() {
                state.loading.favorites = false;
                renderFavorites([], reset, null);
            });
    }

    function renderFavorites(list, reset, total) {
        var container = document.getElementById('favList');
        var loadMore = document.getElementById('favLoadMore');
        if (!container) return;

        if (reset) {
            if (list.length === 0) {
                container.innerHTML = '<div style="grid-column:1/-1">' + emptyHtml('还没有收藏任何作品', '快去广场逛逛，发现喜欢的作品吧~') + '</div>';
                if (loadMore) loadMore.style.display = 'none';
                return;
            }
            container.innerHTML = '';
        } else {
            var oldLoading = container.querySelector('.loading');
            if (oldLoading) oldLoading.parentNode.removeChild(oldLoading);
        }

        list.forEach(function(w) {
            container.appendChild(createFavCard(w));
        });

        var rendered = container.querySelectorAll('.user-fav-card').length;
        var hasMore = list.length >= state.pageSize.favorites;
        if (total != null) hasMore = rendered < total;
        state.hasMore.favorites = hasMore;
        if (loadMore) {
            loadMore.style.display = hasMore ? 'flex' : 'none';
            var btn = loadMore.querySelector('button');
            if (btn) btn.disabled = false;
        }
    }

    function createFavCard(w) {
        var div = document.createElement('div');
        div.className = 'user-fav-card';
        var isNovel = w.type === 'novel';
        var coverSrc = w.cover || '';
        var thumbClass = isNovel ? 'user-fav-thumb novel-thumb' : 'user-fav-thumb';
        var coverHtml;
        if (coverSrc) {
            coverHtml = '<img src="' + escapeHtml(coverSrc) + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">';
        } else if (isNovel) {
            coverHtml = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>';
        } else {
            coverHtml = '<div style="display:flex;align-items:center;justify-content:center;height:100%;opacity:.45;color:var(--fan-text-muted)"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 19l7-7 3 3-7 7-3-3z"/><circle cx="11" cy="11" r="2"/></svg></div>';
        }

        div.innerHTML = [
            '<span class="user-fav-badge">已收藏</span>',
            '<div class="' + thumbClass + '">' + coverHtml + '</div>',
            '<div class="user-fav-body">',
                '<div class="user-fav-title" title="' + escapeHtml(w.title) + '">' + escapeHtml(w.title) + '</div>',
                '<div class="user-fav-meta">' + (isNovel ? (formatCount(w.wordCount) + ' 字 · ' + (w.chapterCount||0) + ' 章') : (formatCount(w.likeCount) + ' 赞')) + ' · ' + formatDateShort(w.date) + '</div>',
            '</div>'
        ].join('');

        div.addEventListener('click', function() {
            window.location.href = 'work.html?id=' + encodeURIComponent(w.id);
        });
        return div;
    }

    // 关注
    function loadFollowings(page, reset) {
        if (state.loading.followings) return;
        state.loading.followings = true;
        var container = document.getElementById('followingsList');
        if (reset && container) {
            container.innerHTML = '<div class="loading" style="grid-column:1/-1"><div class="spinner"></div>加载中...</div>';
        }
        var url = '/api/fan/users/' + encodeURIComponent(state.userId) + '/followings?page=' + page + '&pageSize=' + state.pageSize.followings;
        if (state.me && state.me.id) {
            url += '&viewerId=' + encodeURIComponent(state.me.id);
        }
        fetch(url)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                state.loading.followings = false;
                var arr = [];
                if (d) {
                    arr = Array.isArray(d) ? d : (d.users || d.data || d.list || d.followings || []);
                }
                arr = arr.map(normalizeFriendUser);
                var total = d && (d.total != null) ? d.total : null;
                renderFollowings(arr, reset, total);
            })
            .catch(function() {
                state.loading.followings = false;
                renderFollowings([], reset, null);
            });
    }

    function renderFollowings(list, reset, total) {
        var container = document.getElementById('followingsList');
        var loadMore = document.getElementById('followingsLoadMore');
        if (!container) return;

        if (reset) {
            if (list.length === 0) {
                container.innerHTML = '<div style="grid-column:1/-1">' + emptyHtml('还没有关注任何人', '去广场发现感兴趣的作者吧~') + '</div>';
                if (loadMore) loadMore.style.display = 'none';
                return;
            }
            container.innerHTML = '';
        } else {
            var oldLoading = container.querySelector('.loading');
            if (oldLoading) oldLoading.parentNode.removeChild(oldLoading);
        }

        list.forEach(function(u) {
            container.appendChild(createFriendCard(u, 'following'));
        });

        var rendered = container.querySelectorAll('.user-friend-card').length;
        var hasMore = list.length >= state.pageSize.followings;
        if (total != null) hasMore = rendered < total;
        state.hasMore.followings = hasMore;
        if (loadMore) {
            loadMore.style.display = hasMore ? 'flex' : 'none';
            var btn = loadMore.querySelector('button');
            if (btn) btn.disabled = false;
        }
    }

    // 粉丝
    function loadFollowers(page, reset) {
        if (state.loading.followers) return;
        state.loading.followers = true;
        var container = document.getElementById('followersList');
        if (reset && container) {
            container.innerHTML = '<div class="loading" style="grid-column:1/-1"><div class="spinner"></div>加载中...</div>';
        }
        var url = '/api/fan/users/' + encodeURIComponent(state.userId) + '/followers?page=' + page + '&pageSize=' + state.pageSize.followers;
        if (state.me && state.me.id) {
            url += '&viewerId=' + encodeURIComponent(state.me.id);
        }
        fetch(url)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                state.loading.followers = false;
                var arr = [];
                if (d) {
                    arr = Array.isArray(d) ? d : (d.users || d.data || d.list || d.followers || []);
                }
                arr = arr.map(normalizeFriendUser);
                var total = d && (d.total != null) ? d.total : null;
                renderFollowers(arr, reset, total);
            })
            .catch(function() {
                state.loading.followers = false;
                renderFollowers([], reset, null);
            });
    }

    function renderFollowers(list, reset, total) {
        var container = document.getElementById('followersList');
        var loadMore = document.getElementById('followersLoadMore');
        if (!container) return;

        if (reset) {
            if (list.length === 0) {
                container.innerHTML = '<div style="grid-column:1/-1">' + emptyHtml('还没有粉丝', '多多发布优质作品来吸引粉丝吧~') + '</div>';
                if (loadMore) loadMore.style.display = 'none';
                return;
            }
            container.innerHTML = '';
        } else {
            var oldLoading = container.querySelector('.loading');
            if (oldLoading) oldLoading.parentNode.removeChild(oldLoading);
        }

        list.forEach(function(u) {
            container.appendChild(createFriendCard(u, 'follower'));
        });

        var rendered = container.querySelectorAll('.user-friend-card').length;
        var hasMore = list.length >= state.pageSize.followers;
        if (total != null) hasMore = rendered < total;
        state.hasMore.followers = hasMore;
        if (loadMore) {
            loadMore.style.display = hasMore ? 'flex' : 'none';
            var btn = loadMore.querySelector('button');
            if (btn) btn.disabled = false;
        }
    }

    function createFriendCard(u, mode) {
        var div = document.createElement('div');
        div.className = 'user-friend-card';
        var isMe = state.me && state.me.id && String(u.id) === String(state.me.id);

        var btnHtml = '';
        if (!isMe && state.me) {
            var isMutual = u.following && u.followedBy;
            if (mode === 'follower') {
                if (isMutual) {
                    btnHtml = '<button class="user-friend-btn followed" data-uid="' + u.id + '">已关注</button>';
                } else if (u.following) {
                    btnHtml = '<button class="user-friend-btn followed" data-uid="' + u.id + '">已关注</button>';
                } else {
                    btnHtml = '<button class="user-friend-btn follow-back" data-uid="' + u.id + '">回关</button>';
                }
            } else {
                if (isMutual) {
                    btnHtml = '<button class="user-friend-btn followed" data-uid="' + u.id + '">已关注</button>';
                } else if (u.following) {
                    btnHtml = '<button class="user-friend-btn followed" data-uid="' + u.id + '">已关注</button>';
                } else {
                    btnHtml = '<button class="user-friend-btn follow" data-uid="' + u.id + '">+ 关注</button>';
                }
            }
        }

        var bio = u.signature || (mode === 'follower' ? '这个人很神秘~' : '');
        var av = getUserAvatar(u);
        var mutualBadge = (u.following && u.followedBy) ? '<span class="user-friend-mutual">互关</span>' : '';
        div.innerHTML = [
            '<a href="user.html?id=' + encodeURIComponent(u.id) + '" style="text-decoration:none">',
                '<img class="user-friend-avatar" src="' + escapeHtml(av) + '" alt="" onerror="this.src=\'' + getDefaultAvatar(u.id) + '\'">',
            '</a>',
            '<div class="user-friend-name" onclick="window.location.href=\'user.html?id=' + encodeURIComponent(u.id) + '\'">' + escapeHtml(u.nickname) + mutualBadge + '</div>',
            '<div class="user-friend-bio">' + escapeHtml(bio) + '</div>',
            btnHtml
        ].join('');

        var btn = div.querySelector('.user-friend-btn');
        if (btn) {
            btn.addEventListener('click', function(e) {
                e.stopPropagation();
                toggleFriendFollow(u.id, btn);
            });
        }
        return div;
    }

    // 分页加载更多
    function loadMore(type) {
        if (!state.hasMore[type] || state.loading[type]) return;
        state.pages[type]++;
        var loadMoreDiv = document.getElementById(type + 'LoadMore');
        var btn = loadMoreDiv && loadMoreDiv.querySelector('button');
        if (btn) {
            btn.disabled = true;
            btn.textContent = '加载中...';
        }
        switch(type) {
            case 'art': loadArt(state.pages.art, false); break;
            case 'novel': loadNovel(state.pages.novel, false); break;
            case 'favorites': loadFavorites(state.pages.favorites, false); break;
            case 'followings': loadFollowings(state.pages.followings, false); break;
            case 'followers': loadFollowers(state.pages.followers, false); break;
        }
        if (btn) setTimeout(function() { btn.textContent = '加载更多'; }, 600);
    }

    // 操作：关注 / 编辑资料
    function toggleFollow() {
        if (!state.me) {
            if (window.FanAuth && FanAuth.requireLogin) {
                FanAuth.requireLogin(function() { toggleFollow(); });
            }
            return;
        }
        var url = '/api/fan/users/' + encodeURIComponent(state.userId) + '/follow';
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: state.me.id, action: state.following ? 'unfollow' : 'follow' })
        })
        .then(function(r) { try { return r.json(); } catch(e) { return { success: r.ok }; } })
        .then(function(d) {
            var ok = d && (d.success || d.ok);
            if (ok) {
                state.following = !state.following;
                if (d.followedBy != null) {
                    if (state.user) state.user.followedBy = !!d.followedBy;
                }
                var btn = document.getElementById('followBtn');
                if (btn) {
                    var mutual = state.following && state.user.followedBy;
                    var backFollow = !state.following && state.user.followedBy;
                    btn.className = 'user-action-btn ' + (mutual ? 'followed mutual' : (state.following ? 'followed' : 'follow'));
                    btn.textContent = mutual ? '互相关注' : (state.following ? '已关注' : (backFollow ? '回关' : '+ 关注'));
                }
                if (state.user) {
                    state.user.followersCount = Math.max(0, (Number(state.user.followersCount) || 0) + (state.following ? 1 : -1));
                    var s = document.getElementById('statFollowers');
                    if (s) s.textContent = state.user.followersCount;
                }
                showToast(state.following ? '关注成功' : '已取消关注', 'success');
            } else {
                showToast((d && (d.message || d.error)) || '操作失败', 'error');
            }
        })
        .catch(function() { showToast('网络错误，请稍后重试', 'error'); });
    }

    function toggleFriendFollow(uid, btn) {
        if (!state.me) {
            if (window.FanAuth && FanAuth.requireLogin) {
                FanAuth.requireLogin(function() { toggleFriendFollow(uid, btn); });
            }
            return;
        }
        var currentFollowing = btn && btn.classList.contains('followed');
        var url = '/api/fan/users/' + encodeURIComponent(uid) + '/follow';
        btn.disabled = true;
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: state.me.id, action: currentFollowing ? 'unfollow' : 'follow' })
        })
        .then(function(r) { try { return r.json(); } catch(e) { return { success: r.ok }; } })
        .then(function(d) {
            btn.disabled = false;
            var ok = d && (d.success || d.ok);
            if (ok) {
                var nowFollowing = !currentFollowing;
                btn.classList.toggle('followed', nowFollowing);
                btn.classList.toggle('follow', !nowFollowing && !btn.classList.contains('follow-back'));
                if (btn.classList.contains('follow-back') && nowFollowing) {
                    btn.classList.remove('follow-back');
                    btn.classList.add('followed');
                }
                btn.textContent = nowFollowing ? '已关注' : (btn.classList.contains('follow-back') ? '回关' : '+ 关注');
                showToast(nowFollowing ? '关注成功' : '已取消关注', 'success');
            } else {
                showToast((d && (d.message || d.error)) || '操作失败', 'error');
            }
        })
        .catch(function() {
            btn.disabled = false;
            showToast('网络错误', 'error');
        });
    }

    function openEditModal() {
        var modal = document.getElementById('editModal');
        var nickInput = document.getElementById('editNickname');
        var bioInput = document.getElementById('editBio');
        var usernameInput = document.getElementById('editUsername');
        var avatarPreview = document.getElementById('editAvatarPreview');
        state.pendingAvatarUrl = null;
        if (avatarPreview) {
            avatarPreview.src = getUserAvatar(state.user) || getDefaultAvatar(state.userId);
        }
        if (usernameInput) usernameInput.value = state.user ? (state.user.username || '') : '';
        if (nickInput) nickInput.value = state.user ? (state.user.nickname || '') : '';
        if (bioInput) bioInput.value = state.user ? (state.user.signature || '') : '';
        if (modal) modal.classList.add('active');
        if (nickInput) setTimeout(function() { nickInput.focus(); }, 50);

        var uploadBtn = document.getElementById('uploadAvatarBtn');
        var fileInput = document.getElementById('avatarFileInput');
        if (uploadBtn && fileInput) {
            uploadBtn.onclick = function() { fileInput.click(); };
            fileInput.onchange = function(e) {
                var file = e.target.files && e.target.files[0];
                if (!file) return;
                if (file.size > 10 * 1024 * 1024) {
                    showToast('头像不能超过 10MB', 'error');
                    fileInput.value = '';
                    return;
                }
                var reader = new FileReader();
                reader.onload = function(ev) {
                    var dataUrl = ev.target.result;
                    if (avatarPreview) avatarPreview.src = dataUrl;
                    uploadAvatarToServer(file, dataUrl);
                };
                reader.readAsDataURL(file);
            };
        }
    }

    function uploadAvatarToServer(file, dataUrl) {
        var curUser = (window.FanAuth && FanAuth.getUser) ? FanAuth.getUser() : null;
        var curId = curUser ? (curUser.id || curUser.username) : state.userId;
        var formData = new FormData();
        formData.append('userId', curId);
        formData.append('file', file);
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/fan/upload-avatar', true);
        xhr.onload = function() {
            if (xhr.status === 200) {
                try {
                    var res = JSON.parse(xhr.responseText);
                    if (res.success && res.avatarUrl) {
                        state.pendingAvatarUrl = res.avatarUrl;
                        showToast('头像上传成功，点击保存生效', 'success');
                    } else {
                        showToast(res.error || '上传失败', 'error');
                    }
                } catch(e) { showToast('上传失败', 'error'); }
            } else {
                showToast('上传失败：HTTP ' + xhr.status, 'error');
            }
        };
        xhr.onerror = function() { showToast('网络错误', 'error'); };
        xhr.send(formData);
    }

    function closeEditModal() {
        var modal = document.getElementById('editModal');
        if (modal) modal.classList.remove('active');
    }

    function saveEdit() {
        var nickInput = document.getElementById('editNickname');
        var bioInput = document.getElementById('editBio');
        var usernameInput = document.getElementById('editUsername');
        var nickname = nickInput ? nickInput.value.trim() : '';
        var bio = bioInput ? bioInput.value.trim() : '';
        var username = usernameInput ? usernameInput.value.trim() : '';
        if (!nickname) { showToast('昵称不能为空', 'error'); return; }
        if (nickname.length > 20) { showToast('昵称不能超过20字', 'error'); return; }
        if (bio.length > 60) { showToast('签名不能超过60字', 'error'); return; }
        if (username && !/^[A-Za-z0-9_]{3,20}$/.test(username)) {
            showToast('用户名需为3-20位字母、数字或下划线', 'error');
            return;
        }

        var url = '/api/fan/users/' + encodeURIComponent(state.userId);
        var curUser = (window.FanAuth && FanAuth.getUser) ? FanAuth.getUser() : null;
        var curId = curUser ? (curUser.id || curUser.username) : state.userId;
        var payload = { userId: curId, nickname: nickname, signature: bio, username: username };
        if (state.pendingAvatarUrl) {
            payload.avatar = state.pendingAvatarUrl;
        }
        fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        })
        .then(function(r) { try { return r.json(); } catch(e) { return { success: r.ok }; } })
        .then(function(d) {
            var ok = d && (d.success || d.ok);
            if (ok) {
                var usernameChanged = false;
                if (state.user) {
                    if (username && state.user.username !== username) {
                        state.user.username = username;
                        usernameChanged = true;
                    }
                    state.user.nickname = nickname;
                    state.user.signature = bio;
                    if (state.pendingAvatarUrl) state.user.avatar = state.pendingAvatarUrl;
                }
                if (state.me && window.FanAuth && FanAuth.saveUser) {
                    var newMe = Object.assign({}, state.me, { nickname: nickname, signature: bio });
                    if (username && state.me.username !== username) {
                        newMe.username = username;
                        usernameChanged = true;
                    }
                    if (state.pendingAvatarUrl) newMe.avatar = state.pendingAvatarUrl;
                    FanAuth.saveUser(newMe);
                    state.me = FanAuth.getUser();
                }
                // 聊天登录信息
                if (usernameChanged) {
                    syncChatUserInfo({ username: username, nickname: nickname, signature: bio });
                }
                state.pendingAvatarUrl = null;
                renderBanner();
                renderProfileCard();
                if (state.loaded.home) renderProfileCard();
                closeEditModal();
                showToast(usernameChanged ? '保存成功，下次请用新用户名登录' : '保存成功', 'success');
            } else {
                showToast((d && (d.message || d.error)) || '保存失败', 'error');
            }
        })
        .catch(function() { showToast('网络错误，请稍后重试', 'error'); });
    }

    function syncChatUserInfo(patch) {
        try {
            var raw = localStorage.getItem('lxh_chat_user_info');
            if (!raw) return;
            var obj = JSON.parse(raw);
            if (!obj || typeof obj !== 'object') return;
            Object.keys(patch).forEach(function(k) {
                obj[k] = patch[k];
            });
            localStorage.setItem('lxh_chat_user_info', JSON.stringify(obj));
        } catch(e) {}
    }

    // 私信面板
    var msgState = {
        open: false,
        friendId: null,
        friend: null,
        messages: [],
        polling: null,
        sendLock: false
    };

    function openMsgModal(friendId) {
        if (!state.me) {
            if (window.FanAuth && FanAuth.requireLogin) {
                FanAuth.requireLogin(function() { openMsgModal(friendId); });
            }
            return;
        }
        var modal = document.getElementById('msgModal');
        if (!modal) return;
        msgState.open = true;
        modal.classList.add('active');

        var header = document.getElementById('msgHeader');
        var sessions = document.getElementById('msgSessions');
        var list = document.getElementById('msgList');
        var inputRow = document.getElementById('msgInputRow');
        if (header) header.style.display = 'none';
        if (sessions) sessions.style.display = '';
        if (list) list.style.display = 'none';
        if (inputRow) inputRow.style.display = 'none';

        if (friendId) {
            openConversation(friendId);
        } else {
            loadMsgSessions();
        }
    }

    function closeMsgModal() {
        stopMsgPolling();
        msgState.open = false;
        msgState.friendId = null;
        msgState.friend = null;
        msgState.messages = [];
        var modal = document.getElementById('msgModal');
        if (modal) modal.classList.remove('active');
    }

    function loadMsgSessions() {
        var sessions = document.getElementById('msgSessions');
        if (!sessions) return;
        sessions.innerHTML = '<div class="fan-msg-empty">加载中...</div>';
        fetch('/api/fan/messages/sessions?userId=' + encodeURIComponent(state.me.id))
            .then(function(r) { return r.json().catch(function() { return {}; }); })
            .then(function(d) {
                if (!d || !d.success) {
                    sessions.innerHTML = '<div class="fan-msg-empty">加载失败</div>';
                    return;
                }
                renderMsgSessions(d.sessions || []);
            })
            .catch(function() {
                sessions.innerHTML = '<div class="fan-msg-empty">加载失败</div>';
            });
    }

    function renderMsgSessions(sessions) {
        var container = document.getElementById('msgSessions');
        if (!container) return;
        if (!sessions || sessions.length === 0) {
            container.innerHTML = '<div class="fan-msg-empty">暂无会话</div>';
            return;
        }
        container.innerHTML = '';
        sessions.forEach(function(s) {
            var f = s.friend || {};
            var last = s.lastMessage || {};
            var item = document.createElement('div');
            item.className = 'fan-msg-session-item';
            item.innerHTML = [
                '<img src="' + escapeHtml(getUserAvatar(f)) + '" alt="" onerror="this.src=\'' + getDefaultAvatar(f.id) + '\'">',
                '<div class="fan-msg-session-info">',
                    '<div class="fan-msg-session-name">' + escapeHtml(f.nickname || f.username || '用户') + '</div>',
                    '<div class="fan-msg-session-preview">' + escapeHtml(last.content || '') + '</div>',
                '</div>',
                '<div class="fan-msg-session-time">' + formatMsgTime(last.timestamp) + '</div>'
            ].join('');
            item.addEventListener('click', function() { openConversation(s.friendId || f.id); });
            container.appendChild(item);
        });
    }

    function openConversation(friendId) {
        if (!friendId) return;
        stopMsgPolling();
        msgState.friendId = friendId;
        msgState.friend = null;
        msgState.messages = [];

        var header = document.getElementById('msgHeader');
        var sessions = document.getElementById('msgSessions');
        var list = document.getElementById('msgList');
        var inputRow = document.getElementById('msgInputRow');
        var backBtn = document.getElementById('msgBackBtn');
        if (header) {
            header.style.display = 'flex';
            var nameEl = document.getElementById('msgHeaderName');
            var statusEl = document.getElementById('msgHeaderStatus');
            if (nameEl) nameEl.textContent = '加载中...';
            if (statusEl) statusEl.textContent = '';
        }
        if (sessions) sessions.style.display = 'none';
        if (list) {
            list.style.display = 'flex';
            list.innerHTML = '<div class="fan-msg-empty">加载中...</div>';
        }
        if (inputRow) inputRow.style.display = 'flex';
        if (backBtn) {
            backBtn.onclick = function() {
                var s2 = document.getElementById('msgSessions');
                var h2 = document.getElementById('msgHeader');
                var l2 = document.getElementById('msgList');
                var ir2 = document.getElementById('msgInputRow');
                stopMsgPolling();
                msgState.friendId = null;
                msgState.friend = null;
                if (h2) h2.style.display = 'none';
                if (l2) l2.style.display = 'none';
                if (ir2) ir2.style.display = 'none';
                if (s2) s2.style.display = '';
                loadMsgSessions();
            };
        }

        fetch('/api/fan/messages?userId=' + encodeURIComponent(state.me.id) + '&friendId=' + encodeURIComponent(friendId) + '&limit=50')
            .then(function(r) { return r.json().catch(function() { return {}; }); })
            .then(function(d) {
                if (!d || !d.success) {
                    var l = document.getElementById('msgList');
                    if (l) l.innerHTML = '<div class="fan-msg-empty">加载失败</div>';
                    return;
                }
                msgState.friend = d.friend || {};
                renderMsgHeader(msgState.friend);
                msgState.messages = (d.messages || []).map(normalizeMsg);
                renderMsgList();
            })
            .catch(function() {
                var l = document.getElementById('msgList');
                if (l) l.innerHTML = '<div class="fan-msg-empty">加载失败</div>';
            });

        startMsgPolling();
    }

    function renderMsgHeader(f) {
        var nameEl = document.getElementById('msgHeaderName');
        var statusEl = document.getElementById('msgHeaderStatus');
        var avatarEl = document.getElementById('msgHeaderAvatar');
        if (nameEl) nameEl.textContent = f.nickname || f.username || '用户';
        if (avatarEl) avatarEl.src = getUserAvatar(f);
        if (statusEl) {
            statusEl.textContent = (msgState.friend && msgState.friend.followedBy) ? '已关注你' : '';
        }
    }

    function normalizeMsg(m) {
        return {
            id: m.id || ('m_' + Math.random().toString(36).slice(2, 10)),
            fromUserId: m.fromUserId || (m.sender && m.sender.id) || '',
            content: m.content || '',
            timestamp: m.timestamp || m.time || Date.now()
        };
    }

    function renderMsgList() {
        var list = document.getElementById('msgList');
        if (!list) return;
        if (msgState.messages.length === 0) {
            list.innerHTML = '<div class="fan-msg-empty">暂无消息，打个招呼吧~</div>';
            return;
        }
        list.innerHTML = '';
        var meId = state.me ? state.me.id : '';
        msgState.messages.forEach(function(m) {
            var isMe = String(m.fromUserId) === String(meId);
            var item = document.createElement('div');
            item.className = 'fan-msg-item' + (isMe ? ' me' : '');
            var av = isMe ? getUserAvatar(state.me) : getUserAvatar(msgState.friend);
            item.innerHTML = [
                '<img class="fan-msg-avatar" src="' + escapeHtml(av) + '" alt="" onerror="this.src=\'' + getDefaultAvatar(isMe ? state.me.id : msgState.friend.id) + '\'">',
                '<div class="fan-msg-body">',
                    '<div class="fan-msg-bubble">' + escapeHtml(m.content) + '</div>',
                    '<div class="fan-msg-time">' + formatMsgTime(m.timestamp) + '</div>',
                '</div>'
            ].join('');
            list.appendChild(item);
        });
        list.scrollTop = list.scrollHeight;
    }

    function formatMsgTime(ts) {
        if (!ts) return '';
        try {
            var d = new Date(ts);
            if (isNaN(d.getTime())) return '';
            var now = new Date();
            var sameDay = d.toDateString() === now.toDateString();
            var pad = function(n) { return (n < 10 ? '0' : '') + n; };
            var hm = pad(d.getHours()) + ':' + pad(d.getMinutes());
            if (sameDay) return hm;
            return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + hm;
        } catch(e) { return ''; }
    }

    function sendMsg() {
        if (!state.me) { showToast('请先登录', 'error'); return; }
        if (!msgState.friendId) { showToast('请先选择会话', 'error'); return; }
        if (msgState.sendLock) return;
        var input = document.getElementById('msgInput');
        if (!input) return;
        var content = input.value.trim();
        if (!content) { showToast('消息内容不能为空', 'error'); return; }
        msgState.sendLock = true;
        fetch('/api/fan/messages/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ senderId: state.me.id, receiverId: msgState.friendId, content: content })
        })
        .then(function(r) { return r.json().catch(function() { return {}; }); })
        .then(function(d) {
            msgState.sendLock = false;
            if (d && d.success) {
                input.value = '';
                msgState.messages.push(normalizeMsg(d.message));
                renderMsgList();
            } else {
                showToast((d && (d.error || d.message)) || '发送失败', 'error');
            }
        })
        .catch(function() {
            msgState.sendLock = false;
            showToast('网络错误，请稍后重试', 'error');
        });
    }

    function startMsgPolling() {
        stopMsgPolling();
        msgState.polling = setInterval(function() {
            if (!msgState.open || !msgState.friendId || !state.me) return;
            fetch('/api/fan/messages?userId=' + encodeURIComponent(state.me.id) + '&friendId=' + encodeURIComponent(msgState.friendId) + '&limit=50')
                .then(function(r) { return r.json().catch(function() { return {}; }); })
                .then(function(d) {
                    if (!d || !d.success || !msgState.open) return;
                    if (!msgState.friend && d.friend) {
                        msgState.friend = d.friend;
                        renderMsgHeader(msgState.friend);
                    }
                    var incoming = (d.messages || []).map(normalizeMsg);
                    var lastId = msgState.messages.length ? msgState.messages[msgState.messages.length - 1].id : null;
                    if (incoming.length === 0) return;
                    if (lastId === null) {
                        msgState.messages = incoming;
                        renderMsgList();
                        return;
                    }
                    var newOnes = incoming.filter(function(m) {
                        return !msgState.messages.some(function(om) { return om.id === m.id; });
                    });
                    if (newOnes.length > 0) {
                        msgState.messages = msgState.messages.concat(newOnes);
                        renderMsgList();
                    }
                })
                .catch(function() {});
        }, 3000);
    }

    function stopMsgPolling() {
        if (msgState.polling) {
            clearInterval(msgState.polling);
            msgState.polling = null;
        }
    }

    // 暴露到全局
    window.SpacePage = {
        switchTab: switchTab,
        loadMore: loadMore,
        openEditModal: openEditModal,
        closeEditModal: closeEditModal,
        saveEdit: saveEdit,
        openMsgModal: openMsgModal,
        closeMsgModal: closeMsgModal,
        sendMsg: sendMsg,
        getState: function() { return state; }
    };

    // 点击模态蒙层
    document.addEventListener('click', function(e) {
        var modal = document.getElementById('editModal');
        if (modal && modal.classList.contains('active') && e.target === modal) {
            closeEditModal();
        }
        var msgModal = document.getElementById('msgModal');
        if (msgModal && msgModal.classList.contains('active') && e.target === msgModal) {
            closeMsgModal();
        }
    });
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
            closeEditModal();
            closeMsgModal();
        }
    });

    // 私信按钮回车
    var msgSendBtn = document.getElementById('msgSendBtn');
    if (msgSendBtn) msgSendBtn.addEventListener('click', sendMsg);
    var msgInputEl = document.getElementById('msgInput');
    if (msgInputEl) {
        msgInputEl.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendMsg();
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
