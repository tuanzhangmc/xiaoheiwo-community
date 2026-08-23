(function() {
    'use strict';

    var state = {
        workId: null,
        work: null,
        author: null,
        interactions: { liked: false, favorited: false, likeCount: 0, favoriteCount: 0 },
        following: false,
        comments: [],
        commentPage: 1,
        commentPageSize: 20,
        commentHasMore: true,
        commentTotal: 0,
        me: null,
        floorCounter: 0,
        repliedCommentsExpanded: {}
    };


    // 移动端软键盘弹出时武装守卫，到收起后解除

    var _kbGuardUntil = 0;
    function _kbArmGuard() {
        _kbGuardUntil = Date.now() + 450;
        setTimeout(function() { _kbGuardUntil = 0; }, 600);
    }
    function _kbGuarded() { return _kbGuardUntil > 0 && Date.now() < _kbGuardUntil; }
    if (window.visualViewport) {
        var _lastVh = window.visualViewport.height;
        window.visualViewport.addEventListener('resize', function() {
            var vh = window.visualViewport.height;
            // 视口变高 = 软键盘收起
            if (vh > _lastVh + 60) _kbArmGuard();
            _lastVh = vh;
        });
    }
    document.addEventListener('focusout', function(e) {
        var t = e.target;
        if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) _kbArmGuard();
    });
    document.addEventListener('focusin', function(e) {
        var t = e.target;
        if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) _kbGuardUntil = 0;
    });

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

    function showToast(message, type) {
        var toast = document.createElement('div');
        toast.className = 'toast' + (type ? ' ' + type : ' info');
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(function() {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 2500);
    }

    function animateNum(el, target, duration) {
        if (!el) return;
        var start = parseInt(el.textContent) || 0;
        duration = duration || 800;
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

    function formatDate(dateStr) {
        if (!dateStr) return '';
        try {
            var d = new Date(dateStr);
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

    function escapeHtml(s) {
        if (!s) return '';
        return String(s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function getWorkId() {
        var search = window.location.search || '';
        var match = search.match(/[?&]id=([^&]+)/);
        if (!match) return null;
        try { return decodeURIComponent(match[1]); } catch (e) { return match[1]; }
    }

    function isEditMode() {
        var search = window.location.search || '';
        return /[?&]edit=1/.test(search);
    }

    function getDefaultAvatar(id) {
        var DEFAULT_AVATARS = [
            '../chat/assets/images/avatar1.jpg',
            '../chat/assets/images/avatar2.jpg',
            '../chat/assets/images/avatar3.png',
            '../chat/assets/images/avatar4.png'
        ];
        var idx = 0;
        if (id) {
            if (typeof id === 'number') idx = Math.abs(id) % 4;
            else {
                var h = 0;
                var s = String(id);
                for (var i = 0; i < s.length; i++) {
                    h = ((h << 5) - h) + s.charCodeAt(i);
                    h |= 0;
                }
                idx = Math.abs(h) % 4;
            }
        }
        return DEFAULT_AVATARS[idx];
    }

    function getUserAvatar(u) {
        if (!u) return getDefaultAvatar();
        return u.avatar || u.avatarUrl || u.headImg || getDefaultAvatar(u.id);
    }

    function requireLogin(onOk) {
        if (window.FanAuth && FanAuth.requireLogin) {
            FanAuth.requireLogin(onOk);
            return;
        }
        if (typeof onOk === 'function' && state.me) onOk(state.me);
    }

    function getCurrentUser() {
        if (state.me) return state.me;
        if (window.FanAuth && FanAuth.getUser) {
            state.me = FanAuth.getUser();
            return state.me;
        }
        return null;
    }

    function showErrorBanner(message, onRetry) {
        var main = document.getElementById('workMain');
        if (!main) return;
        main.innerHTML = '';
        var banner = document.createElement('div');
        banner.className = 'error-banner';
        var msg = document.createElement('span');
        msg.textContent = message;
        banner.appendChild(msg);
        if (typeof onRetry === 'function') {
            var btn = document.createElement('button');
            btn.className = 'error-banner-btn';
            btn.textContent = '重试';
            btn.addEventListener('click', onRetry);
            banner.appendChild(btn);
        }
        main.appendChild(banner);
    }

    function show404() {
        var main = document.getElementById('workMain');
        if (!main) return;
        main.innerHTML = '';
        var card = document.createElement('div');
        card.className = 'error-404-card';
        card.innerHTML = [
            '<div class="error-404-num">404</div>',
            '<div class="error-404-title">作品不存在</div>',
            '<div class="error-404-desc">该作品可能已被删除或链接无效</div>',
            '<a href="index.html" class="error-404-btn">← 返回作品列表</a>'
        ].join('');
        main.appendChild(card);
    }

    function removeSkeleton() {
        var sk = document.getElementById('skeletonWrap');
        if (sk && sk.parentNode) sk.parentNode.removeChild(sk);
    }

    function loadAll() {
        var id = getWorkId();
        if (!id) {
            window.location.href = 'index.html';
            return;
        }
        state.workId = id;
        state.me = getCurrentUser();

        var apiWork = fetch('/api/fan/works/' + encodeURIComponent(id))
            .then(function(r) {
                if (!r.ok) throw new Error('work not found');
                return r.json();
            })
            .then(function(d) { return d.work || d.data || d; });

        var apiInteractions = Promise.resolve({ liked: false, favorited: false, likeCount: 0, favoriteCount: 0 });
        if (state.me) {
            apiInteractions = fetch('/api/fan/works/' + encodeURIComponent(id) + '/interactions?userId=' + encodeURIComponent(state.me.id))
                .then(function(r) { if (!r.ok) return null; return r.json(); })
                .then(function(d) { return d || { liked: false, favorited: false, likeCount: 0, favoriteCount: 0 }; })
                .catch(function() { return { liked: false, favorited: false, likeCount: 0, favoriteCount: 0 }; });
        }

        var apiComments = fetch('/api/fan/works/' + encodeURIComponent(id) + '/comments?page=1&pageSize=' + state.commentPageSize)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) { return d || { comments: [], total: 0, hasMore: false }; })
            .catch(function() { return { comments: [], total: 0, hasMore: false }; });

        var apiAuthor = Promise.resolve(null);

        Promise.all([apiWork, apiInteractions, apiComments])
            .then(function(results) {
                var work = results[0];
                if (!work || !work.id) {
                    removeSkeleton();
                    show404();
                    return;
                }
                state.work = work;
                state.interactions = Object.assign(state.interactions, results[1] || {});
                var cdata = results[2] || {};
                state.comments = cdata.comments || [];
                state.commentTotal = cdata.total || (state.comments.length);
                state.commentHasMore = !!cdata.hasMore;
                if (!state.commentHasMore && state.comments.length >= state.commentPageSize) {
                    state.commentHasMore = true;
                }

                if (work.authorId) {
                    fetch('/api/fan/users/' + encodeURIComponent(work.authorId))
                        .then(function(r) { if (!r.ok) return null; return r.json(); })
                        .then(function(d) {
                            state.author = d && (d.user || d) ? (d.user || d) : null;
                            if (state.author) {
                                state.following = !!state.author.following;
                            }
                            renderAll();
                        })
                        .catch(function() { renderAll(); });
                } else {
                    renderAll();
                }
            })
            .catch(function(err) {
                removeSkeleton();
                if (err && err.message === 'work not found') {
                    show404();
                } else {
                    showErrorBanner('加载失败，请检查网络', function() { loadAll(); });
                }
            });
    }

    function renderAll() {
        removeSkeleton();
        var main = document.getElementById('workMain');
        if (!main) return;
        main.innerHTML = '';

        main.appendChild(renderHero());
        main.appendChild(renderContent());
        main.appendChild(renderCommentSection());

        initBackToTop();

        if (isEditMode() && state.work) {
            setTimeout(function() { showEditInfoPanel(); }, 300);
        }
    }

    function renderHero() {
        var hero = document.createElement('section');
        hero.className = 'hero-work';

        var left = document.createElement('div');
        left.className = 'work-cover';
        left.id = 'workCover';

        var w = state.work;
        if (w.type === 'art') {
            var img = document.createElement('img');
            var imgSrc = w.cover || w.imageUrl || w.thumbnail;
            if (imgSrc) {
                img.src = imgSrc;
                img.alt = escapeHtml(w.title || '');
                img.onerror = function() {
                    left.innerHTML = '<div class="work-cover-placeholder"><svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path><circle cx="11" cy="11" r="2"></circle></svg></div>';
                };
                left.appendChild(img);
            } else {
                left.innerHTML = '<div class="work-cover-placeholder"><svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path><circle cx="11" cy="11" r="2"></circle></svg></div>';
            }
        } else if (w.type === 'novel') {
            var subMode = w.subMode || 'prose';
            if (subMode === 'prose') {
                var prose = document.createElement('div');
                prose.className = 'work-prose-cover';
                prose.innerHTML = [
                    '<svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path><path d="M8 7h8"></path><path d="M8 11h8"></path><path d="M8 15h5"></path></svg>'
                ].join('');
                var chs = document.createElement('div');
                chs.className = 'work-prose-chapters';
                var chapters = (w.chapters || []).filter(function(c) { return !c.hidden; });
                var showCount = Math.min(chapters.length, 12);
                for (var i = 0; i < showCount; i++) {
                    var pill = document.createElement('span');
                    pill.className = 'work-prose-chapter-pill';
                    pill.textContent = (chapters[i] && chapters[i].title) ? escapeHtml(chapters[i].title) : ('第 ' + (i+1) + ' 章');
                    chs.appendChild(pill);
                }
                if (chapters.length > showCount) {
                    var more = document.createElement('span');
                    more.className = 'work-prose-chapter-pill';
                    more.textContent = '+ ' + (chapters.length - showCount);
                    chs.appendChild(more);
                }
                if (chapters.length === 0) {
                    var empty = document.createElement('span');
                    empty.className = 'work-prose-chapter-pill';
                    empty.textContent = '暂无章节';
                    chs.appendChild(empty);
                }
                prose.appendChild(chs);
                left.appendChild(prose);
            } else {
                var chapters2 = w.chapters || w.pages || [];
                var previews = Math.min(chapters2.length, 4);
                if (previews > 0) {
                    var grid = document.createElement('div');
                    grid.className = 'work-comic-preview';
                    for (var j = 0; j < previews; j++) {
                        var pg = chapters2[j];
                        var pimg = document.createElement('img');
                        var psrc = (pg && (pg.imageUrl || pg.cover || pg.src)) || '';
                        pimg.src = psrc;
                        pimg.alt = '第 ' + (j+1) + ' 页';
                        pimg.addEventListener('click', function() {
                            var t = document.getElementById('workContent');
                            if (t) t.scrollIntoView({ behavior: 'smooth' });
                        });
                        grid.appendChild(pimg);
                    }
                    left.appendChild(grid);
                    if (chapters2.length > 4) {
                        var expand = document.createElement('button');
                        expand.className = 'work-comic-expand';
                        expand.textContent = '展开全部 (' + chapters2.length + ')';
                        expand.addEventListener('click', function() {
                            var t = document.getElementById('workContent');
                            if (t) t.scrollIntoView({ behavior: 'smooth' });
                        });
                        left.appendChild(expand);
                    }
                } else {
                    left.innerHTML = '<div class="work-cover-placeholder"><svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path></svg></div>';
                }
            }
        }

        var right = document.createElement('div');
        right.className = 'work-info';
        right.id = 'workInfo';

        var h1 = document.createElement('h1');
        h1.className = 'work-title';
        if (w.published === false || w.isDraft === true) {
            h1.innerHTML = escapeHtml(w.title || '未命名作品') + '<em class="work-unpublished">未发布</em>';
        } else {
            h1.textContent = w.title || '未命名作品';
        }
        right.appendChild(h1);

        var tagsWrap = document.createElement('div');
        tagsWrap.className = 'work-tags';
        var tags = w.tags || [];
        if (tags.length > 0) {
            for (var k = 0; k < tags.length; k++) {
                var tag = document.createElement('span');
                tag.className = 'work-tag';
                tag.textContent = escapeHtml(tags[k]);
                tagsWrap.appendChild(tag);
            }
        }
        right.appendChild(tagsWrap);

        var author = renderAuthorCard();
        right.appendChild(author);

        var stats = document.createElement('div');
        stats.className = 'work-stats';
        var statItems = [];
        if (w.type === 'art') {
            statItems.push('画作');
        } else {
            var chCount = (w.chapters && w.chapters.length) || w.chapterCount || 0;
            statItems.push(chCount + ' 章');
        }
        if (w.wordCount || w.word_count) {
            statItems.push((w.wordCount || w.word_count) + ' 字');
        }
        if (w.createdAt || w.date || w.publishDate) {
            statItems.push(formatDate(w.createdAt || w.date || w.publishDate));
        }
        stats.innerHTML = statItems.map(function(t, i) {
            return '<span' + (i > 0 ? ' class="work-stat-dot"' : '') + '>' + escapeHtml(t) + '</span>';
        }).join('');
        right.appendChild(stats);

        var actions = document.createElement('div');
        actions.className = 'work-actions';

        var likeBtn = document.createElement('button');
        likeBtn.className = 'work-action-btn' + (state.interactions.liked ? ' active-like' : '');
        likeBtn.id = 'workLikeBtn';
        likeBtn.innerHTML = [
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-6 0v4"></path><path d="M7 22h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2z"></path><path d="M14 9h5l1 7h-6"></path></svg>',
            '<span>点赞</span>',
            '<span class="work-number-animate" id="workLikeCount">' + (state.interactions.likeCount || 0) + '</span>'
        ].join('');
        likeBtn.addEventListener('click', function() { toggleLike(); });
        actions.appendChild(likeBtn);

        var favBtn = document.createElement('button');
        favBtn.className = 'work-action-btn' + (state.interactions.favorited ? ' active-fav' : '');
        favBtn.id = 'workFavBtn';
        favBtn.innerHTML = [
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>',
            '<span>收藏</span>',
            '<span class="work-number-animate" id="workFavCount">' + (state.interactions.favoriteCount || 0) + '</span>'
        ].join('');
        favBtn.addEventListener('click', function() { toggleFavorite(); });
        actions.appendChild(favBtn);

        var shareBtn = document.createElement('button');
        shareBtn.className = 'work-action-btn';
        shareBtn.innerHTML = [
            '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>',
            '<span>分享</span>'
        ].join('');
        shareBtn.addEventListener('click', function() { openShareModal(); });
        actions.appendChild(shareBtn);
        right.appendChild(actions);

        var isOwner = state.me && w.authorId && (String(state.me.id) === String(w.authorId));
        var isAdmin = state.me && !!state.me.isAdmin;
        if (isOwner || isAdmin) {
            var ownerActions = document.createElement('div');
            ownerActions.className = 'work-owner-actions';

            if (isOwner) {
                var editUrl = w.type === 'art'
                    ? 'art-editor.html?id=' + encodeURIComponent(state.workId)
                    : 'novel-editor.html?id=' + encodeURIComponent(state.workId);
                var editBtn = document.createElement('a');
                editBtn.href = editUrl;
                editBtn.className = 'work-edit-btn';
                editBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg> 编辑';
                ownerActions.appendChild(editBtn);

                var coverBtn = document.createElement('button');
                coverBtn.type = 'button';
                coverBtn.className = 'work-edit-btn';
                coverBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg> 更换封面';
                coverBtn.addEventListener('click', function() { triggerCoverUpload(); });
                ownerActions.appendChild(coverBtn);

                var coverFileInput = document.createElement('input');
                coverFileInput.type = 'file';
                coverFileInput.accept = 'image/*';
                coverFileInput.style.display = 'none';
                coverFileInput.id = 'coverFileInput';
                document.body.appendChild(coverFileInput);
                coverFileInput.addEventListener('change', function(e) {
                    var file = e.target.files && e.target.files[0];
                    if (!file) return;
                    if (file.size > 10 * 1024 * 1024) {
                        showToast('封面不能超过 10MB', 'error');
                        coverFileInput.value = '';
                        return;
                    }
                    uploadWorkCover(file);
                });
            }

            var delBtn = document.createElement('button');
            delBtn.className = 'work-delete-btn';
            delBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg> 删除';
            delBtn.addEventListener('click', function() { deleteWork(); });
            ownerActions.appendChild(delBtn);

            right.appendChild(ownerActions);
        }

        hero.appendChild(left);
        hero.appendChild(right);
        return hero;
    }

    function renderAuthorCard() {
        var w = state.work;
        var a = state.author || {};
        var authorId = w.authorId || (a && a.id);
        var nickname = a.nickname || a.nick || w.authorNickname || w.authorName || w.author || '匿名作者';
        var avatar = getUserAvatar(a);
        var signature = a.signature || a.bio || '这个人很懒，什么都没写';
        var followingCount = a.followingCount != null ? a.followingCount : (a.followings != null ? a.followings : 0);
        var followersCount = a.followersCount != null ? a.followersCount : (a.followers != null ? a.followers : 0);
        state.following = !!a.following;

        var card = document.createElement('div');
        card.className = 'work-author';

        var avatarLink = document.createElement('a');
        avatarLink.href = authorId ? ('user.html?id=' + encodeURIComponent(authorId)) : 'javascript:void(0)';
        avatarLink.style.flexShrink = '0';
        avatarLink.style.textDecoration = 'none';
        var avImg = document.createElement('img');
        avImg.className = 'work-author-avatar';
        avImg.src = avatar;
        avImg.alt = escapeHtml(nickname);
        avImg.onerror = function() { this.src = getDefaultAvatar(authorId); };
        avatarLink.appendChild(avImg);
        card.appendChild(avatarLink);

        var info = document.createElement('div');
        info.className = 'work-author-info';

        var nameRow = document.createElement('div');
        nameRow.className = 'work-author-name';
        var nameLink = document.createElement('a');
        nameLink.href = authorId ? ('user.html?id=' + encodeURIComponent(authorId)) : 'javascript:void(0)';
        nameLink.textContent = nickname;
        nameRow.appendChild(nameLink);
        info.appendChild(nameRow);

        var sig = document.createElement('div');
        sig.className = 'work-author-signature';
        sig.textContent = signature;
        info.appendChild(sig);

        var stats = document.createElement('div');
        stats.className = 'work-author-stats';
        stats.innerHTML = '<span>关注 <b style="color:var(--fan-fg-highlighted)">' + followingCount + '</b></span><span>·</span><span>粉丝 <b style="color:var(--fan-fg-highlighted)">' + followersCount + '</b></span>';
        info.appendChild(stats);

        card.appendChild(info);

        var me = getCurrentUser();
        var isOwner = me && authorId && (String(me.id) === String(authorId));
        if (!isOwner && authorId) {
            var followBtn = document.createElement('button');
            followBtn.className = 'work-follow-btn' + (state.following ? ' following' : '');
            followBtn.id = 'workFollowBtn';
            followBtn.textContent = state.following ? '已关注' : '+ 关注';
            followBtn.addEventListener('click', function() { toggleFollow(authorId); });
            card.appendChild(followBtn);
        }

        return card;
    }

    function renderContent() {
        var wrap = document.createElement('section');
        wrap.className = 'work-content';
        wrap.id = 'workContent';

        var w = state.work;

        var desc = document.createElement('div');
        desc.className = 'work-description';
        desc.textContent = w.description || w.desc || w.summary || '';
        if (!desc.textContent.trim()) {
            desc.textContent = '（作者没有填写简介）';
            desc.style.color = 'var(--fan-text-muted)';
        }
        wrap.appendChild(desc);

        if (w.type === 'novel') {
            var subMode = w.subMode || 'prose';
            var chapters = w.chapters || [];
            var hasDocOnly = !chapters.length && w.attachment && w.attachment.url;
            if (hasDocOnly) {
                // 纯文档作品（通过上传本地文件创建）：直接渲染文档内容
                var attSec = renderAttachment(w);
                if (attSec) wrap.appendChild(attSec);
            } else {
                if (subMode === 'prose') {
                    wrap.appendChild(renderProseChapters(chapters));
                } else {
                    wrap.appendChild(renderComicPages(chapters || w.pages || []));
                }
                var attSec = renderAttachment(w);
                if (attSec) wrap.appendChild(attSec);
            }
        }

        return wrap;
    }

    function formatSize(bytes) {
        if (!bytes && bytes !== 0) return '';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function renderAttachment(w) {
        var att = w && w.attachment;
        if (!att || !att.url) return null;
        var sec = document.createElement('section');
        sec.className = 'work-attachment';

        // 文档作为作品本体内容直接渲染，不显示"作品附件"标题
        var viewer = document.createElement('div');
        viewer.className = 'work-attachment-viewer';
        if ((att.type === 'docx' || att.type === 'txt') && att.htmlUrl) {
            var ifr = document.createElement('iframe');
            ifr.src = att.htmlUrl;
            ifr.loading = 'lazy';
            viewer.appendChild(ifr);
        } else if (att.type === 'pdf') {
            var ifr2 = document.createElement('iframe');
            ifr2.src = att.url;
            ifr2.loading = 'lazy';
            viewer.appendChild(ifr2);
        } else if (att.type === 'pptx') {
            var abs = location.origin + att.url;
            var ov = document.createElement('iframe');
            ov.src = 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(abs);
            ov.loading = 'lazy';
            viewer.appendChild(ov);
        }
        sec.appendChild(viewer);

        var bar = document.createElement('div');
        bar.className = 'work-attachment-bar';
        bar.innerHTML = '<span class="att-filename">' + escapeHtml(att.filename || '') + '</span>' +
            (att.size ? '<span class="att-size">' + formatSize(att.size) + '</span>' : '') +
            ' <a class="att-download" href="' + escapeHtml(att.url) + '" download target="_blank" rel="noopener">下载文件</a>';
        sec.appendChild(bar);
        return sec;
    }

    function renderComicPages(pages) {
        var wrap = document.createElement('div');
        wrap.className = 'work-comic-pages';
        if (!pages || pages.length === 0) {
            wrap.innerHTML = '<div style="padding:40px;text-align:center;color:var(--fan-text-muted);background:var(--fan-card-bg);border-radius:var(--fan-radius-lg);border:1px solid var(--fan-border-light);">暂无页面</div>';
            return wrap;
        }
        for (var i = 0; i < pages.length; i++) {
            var pg = pages[i];
            var card = document.createElement('div');
            card.className = 'work-page';
            if (Array.isArray(pg.elements) && pg.elements.length) {
                var pw = pg.width || 720;
                var ph = pg.height || 1080;
                card.style.position = 'relative';
                card.style.width = '100%';
                card.style.maxWidth = Math.min(pw, 720) + 'px';
                card.style.margin = '0 auto';
                card.style.aspectRatio = pw + ' / ' + ph;
                card.style.background = '#fff';
                card.style.boxShadow = '0 2px 10px rgba(0,0,0,.08)';
                var els = pg.elements.slice().sort(function(a, b) { return (a.zIndex || 0) - (b.zIndex || 0); });
                for (var k = 0; k < els.length; k++) {
                    var el = els[k];
                    if (!el || el.visible === false) continue;
                    if (el.type === 'image' && el.src) {
                        var img = document.createElement('img');
                        img.src = el.src;
                        img.alt = '第 ' + (i + 1) + ' 页';
                        img.loading = 'lazy';
                        img.style.position = 'absolute';
                        img.style.left = (el.x || 0) + 'px';
                        img.style.top = (el.y || 0) + 'px';
                        img.style.width = (el.w || el.width || 200) + 'px';
                        if (el.h || el.height) img.style.height = (el.h || el.height) + 'px';
                        if (el.rotation) img.style.transform = 'rotate(' + el.rotation + 'deg)';
                        if (typeof el.opacity === 'number') img.style.opacity = el.opacity;
                        img.style.zIndex = el.zIndex || 0;
                        img.onerror = function() { this.style.display = 'none'; };
                        card.appendChild(img);
                    } else if (el.type === 'bubble') {
                        var div = document.createElement('div');
                        div.className = 'work-page-bubble';
                        div.textContent = el.content || '';
                        div.style.position = 'absolute';
                        div.style.left = (el.x || 0) + 'px';
                        div.style.top = (el.y || 0) + 'px';
                        div.style.width = (el.w || el.width || 200) + 'px';
                        if (el.h || el.height) div.style.height = (el.h || el.height) + 'px';
                        div.style.color = el.color || '#000';
                        div.style.background = el.fill || 'transparent';
                        if (el.stroke) div.style.border = (el.strokeWidth || 2) + 'px solid ' + el.stroke;
                        div.style.fontSize = (el.fontSize || 16) + 'px';
                        if (el.fontWeight) div.style.fontWeight = el.fontWeight;
                        if (el.fontStyle) div.style.fontStyle = el.fontStyle;
                        if (el.textDecoration) div.style.textDecoration = el.textDecoration;
                        if (el.textAlign) div.style.textAlign = el.textAlign;
                        if (el.lineHeight) div.style.lineHeight = el.lineHeight;
                        if (el.rotation) div.style.transform = 'rotate(' + el.rotation + 'deg)';
                        if (typeof el.opacity === 'number') div.style.opacity = el.opacity;
                        div.style.zIndex = el.zIndex || 0;
                        div.style.boxSizing = 'border-box';
                        div.style.padding = '4px 8px';
                        div.style.wordBreak = 'break-word';
                        if (el.shape === 'oval') div.style.borderRadius = '50%';
                        else if (el.shape === 'round') div.style.borderRadius = '12px';
                        card.appendChild(div);
                    }
                }
            } else {
                var src = pg.imageUrl || pg.cover || pg.src || pg.url;
                if (src) {
                    var img2 = document.createElement('img');
                    img2.src = src;
                    img2.alt = '第 ' + (i + 1) + ' 页';
                    img2.loading = 'lazy';
                    img2.onerror = function() {
                        this.style.display = 'none';
                        var ph = document.createElement('div');
                        ph.style.cssText = 'height:200px;display:flex;align-items:center;justify-content:center;color:var(--fan-text-muted);background:var(--fan-hover-bg);';
                        ph.textContent = '图片加载失败';
                        this.parentNode.appendChild(ph);
                    };
                    card.appendChild(img2);
                } else {
                    var ph2 = document.createElement('div');
                    ph2.style.cssText = 'height:200px;display:flex;align-items:center;justify-content:center;color:var(--fan-text-muted);background:var(--fan-hover-bg);border-radius:var(--fan-radius-lg);';
                    ph2.textContent = '第 ' + (i + 1) + ' 页';
                    card.appendChild(ph2);
                }
            }
            wrap.appendChild(card);
        }
        return wrap;
    }

    function renderProseChapters(chapters) {
        var vis = (chapters || []).filter(function(c) { return !c.hidden; });
        var layout = document.createElement('div');
        layout.className = 'work-prose-layout';

        var toc = document.createElement('nav');
        toc.className = 'work-prose-toc';
        toc.id = 'workToc';
        var tocTitle = document.createElement('div');
        tocTitle.className = 'work-prose-toc-title';
        tocTitle.textContent = '章节目录';
        toc.appendChild(tocTitle);

        var body = document.createElement('div');
        body.className = 'work-prose-body';

        if (!vis.length) {
            body.innerHTML = '<div style="padding:40px;text-align:center;color:var(--fan-text-muted);">暂无公开章节内容</div>';
            layout.appendChild(toc);
            layout.appendChild(body);
            return layout;
        }

        for (var i = 0; i < vis.length; i++) {
            var ch = vis[i];
            var chId = 'chapter-' + (ch.id || i);
            var chTitle = ch.title || ('第 ' + (i+1) + ' 章');

            var tocItem = document.createElement('a');
            tocItem.href = '#' + chId;
            tocItem.className = 'work-prose-toc-item' + (i === 0 ? ' active' : '');
            tocItem.dataset.chapterId = chId;
            tocItem.textContent = chTitle;
            tocItem.addEventListener('click', function(e) {
                e.preventDefault();
                var tid = this.dataset.chapterId;
                var target = document.getElementById(tid);
                if (target) {
                    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    var items = toc.querySelectorAll('.work-prose-toc-item');
                    items.forEach(function(it) { it.classList.toggle('active', it === this); }, this);
                }
            });
            toc.appendChild(tocItem);

            var chEl = document.createElement('section');
            chEl.className = 'work-chapter';
            chEl.id = chId;
            var chTitleEl = document.createElement('h2');
            chTitleEl.className = 'work-chapter-title';
            chTitleEl.textContent = chTitle;
            chEl.appendChild(chTitleEl);

            var chContent = document.createElement('div');
            chContent.className = 'work-chapter-content';
            if (ch.contentHtml || ch.html || ch.content) {
                chContent.innerHTML = ch.contentHtml || ch.html || ch.content;
            } else if (ch.text || ch.body) {
                chContent.textContent = ch.text || ch.body;
                chContent.style.whiteSpace = 'pre-wrap';
            } else {
                chContent.textContent = '（暂无内容）';
                chContent.style.color = 'var(--fan-text-muted)';
            }
            chEl.appendChild(chContent);
            body.appendChild(chEl);
        }

        setTimeout(function() {
            var items = toc.querySelectorAll('.work-prose-toc-item');
            var chEls = body.querySelectorAll('.work-chapter');
            function onScroll() {
                var pos = (window.scrollY || document.documentElement.scrollTop) + 120;
                var activeIdx = 0;
                for (var i = 0; i < chEls.length; i++) {
                    var t = chEls[i].offsetTop;
                    if (pos >= t) activeIdx = i;
                }
                items.forEach(function(it, idx) { it.classList.toggle('active', idx === activeIdx); });
            }
            // 防止重复渲染时滚动监听叠加
            if (window.__workTocOnScroll) {
                window.removeEventListener('scroll', window.__workTocOnScroll);
                window.__workTocOnScroll = null;
            }
            window.addEventListener('scroll', onScroll, { passive: true });
            window.__workTocOnScroll = onScroll;
        }, 100);

        layout.appendChild(toc);
        layout.appendChild(body);
        return layout;
    }

    function renderCommentSection() {
        var sec = document.createElement('section');
        sec.className = 'comment-section';
        sec.id = 'commentSection';

        var header = document.createElement('div');
        header.className = 'comment-header';
        var title = document.createElement('div');
        title.className = 'comment-title';
        title.innerHTML = '评论 <span class="comment-count" id="commentTotalCount">' + state.commentTotal + '</span>';
        header.appendChild(title);
        sec.appendChild(header);

        var inputWrap = document.createElement('div');
        inputWrap.className = 'comment-input-wrap';
        var ta = document.createElement('textarea');
        ta.className = 'comment-textarea';
        ta.id = 'commentTextarea';
        ta.placeholder = '说点什么吧...（Ctrl+Enter 发送）';
        ta.rows = 3;
        // 安卓软键盘右下角显示"完成"而非"发送/回车"，降低误触发送
        ta.setAttribute('enterkeyhint', 'done');
        inputWrap.appendChild(ta);

        var actions = document.createElement('div');
        actions.className = 'comment-input-actions';
        actions.style.display = 'flex';
        actions.style.alignItems = 'center';
        actions.style.gap = '8px';

        var emojiBtn = document.createElement('button');
        emojiBtn.className = 'comment-send-btn';
        emojiBtn.style.cssText = 'padding:6px 10px;font-size:0.85rem;background:transparent;border:1px solid var(--fan-input-border,#ddd);color:var(--fan-text-muted,#888);box-shadow:none;flex-shrink:0;';
        emojiBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>';
        emojiBtn.title = '表情包';
        // 手机端：按下瞬间先收起键盘（焦点未转移时 blur 最可靠）
        emojiBtn.addEventListener('pointerdown', function() {
            if (window.innerWidth < 768) {
                var active = document.activeElement;
                if (active && active.id === 'commentTextarea') active.blur();
            }
        });
        emojiBtn.addEventListener('click', function(e) {
            e.preventDefault();
            var panel = document.getElementById('fanCommentEmojiPanel');
            if (!panel) {
                panel = document.createElement('div');
                panel.id = 'fanCommentEmojiPanel';
                panel.style.cssText = 'position:absolute;z-index:500;background:var(--fan-card-bg,#fff);border:1px solid var(--fan-input-border,#ddd);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.12);max-width:400px;';
                inputWrap.appendChild(panel);
                if (window.EmojiSystem) {
                    var grid = document.createElement('div');
                    grid.className = 'yl-sticker-grid';
                    panel.appendChild(grid);
                    EmojiSystem.renderStickerGrid(grid, function(num) {
                        var ta = document.getElementById('commentTextarea');
                        if (ta) {
                            var text = '[' + num + ']';
                            var start = ta.selectionStart;
                            var end = ta.selectionEnd;
                            ta.value = ta.value.substring(0, start) + text + ta.value.substring(end);
                            if (window.innerWidth >= 768) {
                                ta.focus();
                                ta.setSelectionRange(start + text.length, start + text.length);
                            }
                        }
                    });
                }
            }
            var willOpen = panel.style.display === 'none';
            panel.style.display = willOpen ? 'block' : 'none';
        });
        actions.appendChild(emojiBtn);

        var sendBtn = document.createElement('button');
        sendBtn.className = 'comment-send-btn';
        sendBtn.id = 'commentSendBtn';
        sendBtn.textContent = '发送';
        sendBtn.addEventListener('click', function() {
            if (_kbGuarded()) { showToast('键盘正在收起，请稍候再发送', 'info'); return; }
            submitComment();
        });
        actions.appendChild(sendBtn);
        inputWrap.appendChild(actions);

        inputWrap.style.position = 'relative';
        sec.appendChild(inputWrap);

        ta.addEventListener('keydown', function(e) {
            // 中文输入法选字确认（isComposing）的 Enter 不触发发送
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                // 触屏设备（手机/平板）：软键盘回车/返回键不发送，仅收起键盘，防止误触发送
                if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
                    e.preventDefault();
                    ta.blur();
                    return;
                }
                // 电脑端：Ctrl+Enter 发送（避免普通回车误发）
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    submitComment();
                }
            }
        });

        var list = document.createElement('div');
        list.className = 'comment-list';
        list.id = 'commentList';
        sec.appendChild(list);

        var pag = document.createElement('div');
        pag.className = 'comment-pagination';
        var loadMore = document.createElement('button');
        loadMore.className = 'comment-loadmore';
        loadMore.id = 'commentLoadMore';
        loadMore.textContent = '加载更多评论';
        loadMore.style.display = state.commentHasMore ? 'inline-flex' : 'none';
        loadMore.addEventListener('click', function() { loadMoreComments(); });
        pag.appendChild(loadMore);
        sec.appendChild(pag);

        renderCommentList();
        return sec;
    }

    function renderCommentList() {
        var list = document.getElementById('commentList');
        if (!list) return;
        list.innerHTML = '';
        var startFloor = state.floorCounter;
        for (var i = 0; i < state.comments.length; i++) {
            var c = state.comments[i];
            list.appendChild(renderCommentItem(c, i + 1));
        }
        var loadMore = document.getElementById('commentLoadMore');
        if (loadMore) {
            loadMore.style.display = state.commentHasMore ? 'inline-flex' : 'none';
            loadMore.disabled = false;
        }
    }

    function renderCommentItem(comment, floor) {
        var me = getCurrentUser();
        var item = document.createElement('div');
        item.className = 'comment-item';
        item.dataset.commentId = comment.id;

        var top = document.createElement('div');
        top.className = 'comment-top';

        var av = document.createElement('img');
        av.className = 'comment-avatar';
        av.src = getUserAvatar(comment);
        av.alt = escapeHtml(comment.nickname || comment.userNickname || '');
        av.onerror = function() { this.src = getDefaultAvatar(comment.userId || comment.user_id); };
        top.appendChild(av);

        var body = document.createElement('div');
        body.className = 'comment-body';

        var meta = document.createElement('div');
        meta.className = 'comment-meta';
        var nick = document.createElement('span');
        nick.className = 'comment-nickname';
        var uid = comment.userId || comment.user_id;
        if (uid) {
            var aLink = document.createElement('a');
            aLink.href = 'user.html?id=' + encodeURIComponent(uid);
            aLink.textContent = comment.nickname || comment.userNickname || '用户';
            nick.appendChild(aLink);
        } else {
            nick.textContent = comment.nickname || comment.userNickname || '用户';
        }
        meta.appendChild(nick);
        var floorEl = document.createElement('span');
        floorEl.className = 'comment-floor';
        floorEl.textContent = '#' + floor;
        meta.appendChild(floorEl);
        var time = document.createElement('span');
        time.className = 'comment-time';
        time.textContent = formatDate(comment.createdAt || comment.time || comment.date);
        meta.appendChild(time);
        body.appendChild(meta);

        var content = document.createElement('div');
        content.className = 'comment-content';
        content.innerHTML = window.EmojiSystem ? EmojiSystem.parseText(comment.content || comment.text || '') : escapeHtml(comment.content || comment.text || '');
        body.appendChild(content);

        var ops = document.createElement('div');
        ops.className = 'comment-ops';

        var replyBtn = document.createElement('button');
        replyBtn.className = 'comment-op';
        replyBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg> 回复';
        replyBtn.addEventListener('click', function() {
            requireLogin(function() {
                openReplyInput(comment, floor);
            });
        });
        ops.appendChild(replyBtn);

        var likedClass = comment._liked ? ' liked' : '';
        var likeBtn = document.createElement('button');
        likeBtn.className = 'comment-op' + likedClass;
        likeBtn.dataset.likeCount = comment.likeCount || comment.like_count || 0;
        likeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-6 0v4"></path><path d="M7 22h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2z"></path><path d="M14 9h5l1 7h-6"></path></svg> <span>' + (comment.likeCount || comment.like_count || 0) + '</span>';
        likeBtn.addEventListener('click', function() {
            requireLogin(function() {
                comment._liked = !comment._liked;
                var oldCount = parseInt(likeBtn.dataset.likeCount) || 0;
                var newCount = comment._liked ? oldCount + 1 : Math.max(0, oldCount - 1);
                likeBtn.dataset.likeCount = newCount;
                likeBtn.querySelector('span').textContent = newCount;
                likeBtn.classList.toggle('liked', comment._liked);
            });
        });
        ops.appendChild(likeBtn);

        var canDelete = (me && uid && String(me.id) === String(uid))
            || (me && state.work && state.work.authorId && String(me.id) === String(state.work.authorId))
            || (me && me.isAdmin);
        if (canDelete) {
            var delBtn = document.createElement('button');
            delBtn.className = 'comment-op danger';
            delBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"></path></svg> 删除';
            (function(cid) {
                delBtn.addEventListener('click', function() { deleteComment(cid, item); });
            })(comment.id);
            ops.appendChild(delBtn);
        }
        body.appendChild(ops);

        var replies = comment.replies || comment.children || [];
        if (replies && replies.length > 0) {
            var toggleBtn = document.createElement('button');
            toggleBtn.className = 'comment-reply-toggle';
            toggleBtn.textContent = '收起回复 (' + replies.length + ')';
            toggleBtn.dataset.expanded = '1';
            toggleBtn.addEventListener('click', function() {
                var expanded = this.dataset.expanded === '1';
                this.dataset.expanded = expanded ? '0' : '1';
                this.textContent = (expanded ? '查看' : '收起') + '回复 (' + replies.length + ')';
                var rl = item.querySelector('.comment-replies');
                if (rl) rl.style.display = expanded ? 'none' : 'flex';
            });
            body.appendChild(toggleBtn);

            var replyList = document.createElement('div');
            replyList.className = 'comment-replies';
            for (var r = 0; r < replies.length; r++) {
                replyList.appendChild(renderReplyItem(replies[r], comment));
            }
            body.appendChild(replyList);
        }

        top.appendChild(body);
        item.appendChild(top);
        return item;
    }

    function renderReplyItem(reply, parentComment) {
        var me = getCurrentUser();
        var item = document.createElement('div');
        item.className = 'comment-item';
        item.style.padding = '12px 14px';
        item.style.border = '1px solid var(--fan-divider)';
        item.dataset.commentId = reply.id;

        var top = document.createElement('div');
        top.className = 'comment-top';

        var av = document.createElement('img');
        av.className = 'comment-avatar reply';
        av.src = getUserAvatar(reply);
        av.onerror = function() { this.src = getDefaultAvatar(reply.userId || reply.user_id); };
        top.appendChild(av);

        var body = document.createElement('div');
        body.className = 'comment-body';

        if (reply.replyToUserId || reply.reply_to_user_id || reply.replyToNickname) {
            var to = document.createElement('div');
            to.className = 'comment-reply-to';
            var toNick = reply.replyToNickname || reply.reply_to_nickname || '用户';
            var toUid = reply.replyToUserId || reply.reply_to_user_id;
            if (toUid) {
                to.innerHTML = '回复 <a href="user.html?id=' + encodeURIComponent(toUid) + '">@' + escapeHtml(toNick) + '</a>';
            } else {
                to.textContent = '回复 @' + toNick;
            }
            body.appendChild(to);
        }

        var meta = document.createElement('div');
        meta.className = 'comment-meta';
        var nick = document.createElement('span');
        nick.className = 'comment-nickname';
        var uid = reply.userId || reply.user_id;
        if (uid) {
            var aLink = document.createElement('a');
            aLink.href = 'user.html?id=' + encodeURIComponent(uid);
            aLink.style.fontSize = '13px';
            aLink.textContent = reply.nickname || reply.userNickname || '用户';
            nick.appendChild(aLink);
        } else {
            nick.style.fontSize = '13px';
            nick.textContent = reply.nickname || reply.userNickname || '用户';
        }
        meta.appendChild(nick);
        var time = document.createElement('span');
        time.className = 'comment-time';
        time.textContent = formatDate(reply.createdAt || reply.time || reply.date);
        meta.appendChild(time);
        body.appendChild(meta);

        var content = document.createElement('div');
        content.className = 'comment-content';
        content.style.fontSize = '13px';
        content.innerHTML = window.EmojiSystem ? EmojiSystem.parseText(reply.content || reply.text || '') : escapeHtml(reply.content || reply.text || '');
        body.appendChild(content);

        var ops = document.createElement('div');
        ops.className = 'comment-ops';

        var replyBtn = document.createElement('button');
        replyBtn.className = 'comment-op';
        replyBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"></polyline><path d="M20 18v-2a4 4 0 0 0-4-4H4"></path></svg> 回复';
        (function(rep) {
            replyBtn.addEventListener('click', function() {
                requireLogin(function() {
                    openReplyInput(parentComment, null, rep);
                });
            });
        })(reply);
        ops.appendChild(replyBtn);

        var likedClass = reply._liked ? ' liked' : '';
        var likeBtn = document.createElement('button');
        likeBtn.className = 'comment-op' + likedClass;
        likeBtn.dataset.likeCount = reply.likeCount || reply.like_count || 0;
        likeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9V5a3 3 0 0 0-6 0v4"></path><path d="M7 22h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2z"></path></svg> <span>' + (reply.likeCount || reply.like_count || 0) + '</span>';
        likeBtn.addEventListener('click', function() {
            requireLogin(function() {
                reply._liked = !reply._liked;
                var oldCount = parseInt(likeBtn.dataset.likeCount) || 0;
                var newCount = reply._liked ? oldCount + 1 : Math.max(0, oldCount - 1);
                likeBtn.dataset.likeCount = newCount;
                likeBtn.querySelector('span').textContent = newCount;
                likeBtn.classList.toggle('liked', reply._liked);
            });
        });
        ops.appendChild(likeBtn);

        var canDelete = (me && uid && String(me.id) === String(uid))
            || (me && state.work && state.work.authorId && String(me.id) === String(state.work.authorId))
            || (me && me.isAdmin);
        if (canDelete) {
            var delBtn = document.createElement('button');
            delBtn.className = 'comment-op danger';
            delBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"></path></svg>';
            (function(cid) {
                delBtn.addEventListener('click', function() { deleteComment(cid, item); });
            })(reply.id);
            ops.appendChild(delBtn);
        }
        body.appendChild(ops);

        top.appendChild(body);
        item.appendChild(top);
        return item;
    }

    function openReplyInput(parentComment, floor, replyTo) {
        var parentItem = document.querySelector('.comment-item[data-comment-id="' + parentComment.id + '"]');
        if (!parentItem) return;

        var old = parentItem.querySelector('.comment-reply-input');
        if (old) { old.parentNode.removeChild(old); }

        var me = getCurrentUser();
        var wrap = document.createElement('div');
        wrap.className = 'comment-reply-input';

        var ta = document.createElement('textarea');
        var placeholder = replyTo
            ? ('回复 @' + (replyTo.nickname || replyTo.userNickname || '用户') + '...')
            : ('回复评论...');
        ta.placeholder = placeholder;
        ta.rows = 2;
        // 安卓软键盘右下角显示"完成"而非"发送/回车"
        ta.setAttribute('enterkeyhint', 'done');
        wrap.appendChild(ta);

        var actions = document.createElement('div');
        actions.className = 'comment-reply-input-actions';
        actions.style.display = 'flex';
        actions.style.alignItems = 'center';
        actions.style.gap = '6px';

        var rEmojiBtn = document.createElement('button');
        rEmojiBtn.className = 'comment-reply-cancel';
        rEmojiBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/></svg>';
        rEmojiBtn.title = '表情包';
        // 手机端：按下瞬间先收起键盘（焦点未转移时 blur 最可靠）
        rEmojiBtn.addEventListener('pointerdown', function() {
            if (window.innerWidth < 768) {
                var active = document.activeElement;
                if (active && active === ta) active.blur();
            }
        });
        rEmojiBtn.addEventListener('click', function(e) {
            e.preventDefault();
            var panel = wrap.querySelector('.fan-reply-emoji-panel');
            if (!panel) {
                panel = document.createElement('div');
                panel.className = 'fan-reply-emoji-panel';
                panel.style.cssText = 'position:absolute;z-index:500;background:var(--fan-card-bg,#fff);border:1px solid var(--fan-input-border,#ddd);border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.12);max-width:400px;';
                wrap.style.position = 'relative';
                wrap.appendChild(panel);
                if (window.EmojiSystem) {
                    var grid = document.createElement('div');
                    grid.className = 'yl-sticker-grid';
                    panel.appendChild(grid);
                    EmojiSystem.renderStickerGrid(grid, function(num) {
                        var text = '[' + num + ']';
                        var start = ta.selectionStart;
                        var end = ta.selectionEnd;
                        ta.value = ta.value.substring(0, start) + text + ta.value.substring(end);
                        if (window.innerWidth >= 768) {
                            ta.focus();
                            ta.setSelectionRange(start + text.length, start + text.length);
                        }
                    });
                }
            }
            var willOpen = panel.style.display === 'none';
            panel.style.display = willOpen ? 'block' : 'none';
        });
        actions.appendChild(rEmojiBtn);

        var cancel = document.createElement('button');
        cancel.className = 'comment-reply-cancel';
        cancel.textContent = '取消';
        cancel.addEventListener('click', function() { wrap.parentNode.removeChild(wrap); });
        actions.appendChild(cancel);

        var submit = document.createElement('button');
        submit.className = 'comment-reply-submit';
        submit.textContent = '发送';
        submit.addEventListener('click', function() {
            if (_kbGuarded()) { showToast('键盘正在收起，请稍候再发送', 'info'); return; }
            var val = ta.value.trim();
            if (!val) { showToast('请输入内容', 'error'); return; }
            submit.disabled = true;
            submitReplyComment(parentComment, replyTo, val, wrap, submit);
        });
        actions.appendChild(submit);
        wrap.appendChild(actions);

        ta.addEventListener('keydown', function(e) {
            // 中文输入法选字确认（isComposing）的 Enter 不触发发送
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                // 触屏设备（手机/平板）：软键盘回车/返回键不发送，仅收起键盘，防止误触发送
                if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
                    e.preventDefault();
                    ta.blur();
                    return;
                }
                // 电脑端：Ctrl+Enter 发送（避免普通回车误发）
                if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    submit.click();
                }
            }
        });

        parentItem.querySelector('.comment-body').appendChild(wrap);
        ta.focus();
    }

    function submitComment() {
        if (_kbGuarded()) { showToast('键盘正在收起，请稍候再发送', 'info'); return; }
        var ta = document.getElementById('commentTextarea');
        var btn = document.getElementById('commentSendBtn');
        if (!ta || !btn) return;
        var val = ta.value.trim();
        if (!val) { showToast('请输入评论内容', 'error'); return; }
        var me = getCurrentUser();
        if (!me) {
            requireLogin(function() { submitComment(); });
            return;
        }
        btn.disabled = true;
        btn.textContent = '发送中...';

        var optComment = {
            id: 'temp_' + Date.now(),
            userId: me.id,
            nickname: me.nickname,
            avatar: me.avatar,
            content: val,
            createdAt: new Date().toISOString(),
            likeCount: 0,
            replies: [],
            _optimistic: true
        };

        state.comments.unshift(optComment);
        state.commentTotal += 1;
        var totalEl = document.getElementById('commentTotalCount');
        if (totalEl) totalEl.textContent = state.commentTotal;
        ta.value = '';
        renderCommentList();

        fetch('/api/fan/works/' + encodeURIComponent(state.workId) + '/comments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: me.id, content: val })
        }).then(function(r) {
            try { return r.json(); } catch(e) { return null; }
        }).then(function(d) {
            var newC = d && (d.comment || d.data || d);
            if (newC && newC.id) {
                for (var i = 0; i < state.comments.length; i++) {
                    if (state.comments[i]._optimistic) {
                        state.comments[i] = newC;
                        break;
                    }
                }
                renderCommentList();
                showToast('评论成功', 'success');
            } else {
                showToast((d && d.message) || '评论成功', 'success');
            }
        }).catch(function() {
            showToast('评论失败，请稍后重试', 'error');
            for (var j = 0; j < state.comments.length; j++) {
                if (state.comments[j]._optimistic) {
                    state.comments.splice(j, 1);
                    state.commentTotal = Math.max(0, state.commentTotal - 1);
                    var tel = document.getElementById('commentTotalCount');
                    if (tel) tel.textContent = state.commentTotal;
                    renderCommentList();
                    break;
                }
            }
        }).finally(function() {
            btn.disabled = false;
            btn.textContent = '发送';
        });
    }

    function submitReplyComment(parentComment, replyTo, content, wrapEl, btnEl) {
        var me = getCurrentUser();
        if (!me) return;
        btnEl.disabled = true;
        btnEl.textContent = '发送中...';

        var body = {
            userId: me.id,
            content: content
        };
        if (replyTo && replyTo.id) {
            body.replyToCommentId = replyTo.id;
            body.replyToUserId = replyTo.userId || replyTo.user_id;
        } else {
            body.replyToCommentId = parentComment.id;
            body.replyToUserId = parentComment.userId || parentComment.user_id;
        }

        var optReply = {
            id: 'rtemp_' + Date.now(),
            userId: me.id,
            nickname: me.nickname,
            avatar: me.avatar,
            content: content,
            createdAt: new Date().toISOString(),
            replyToUserId: body.replyToUserId,
            replyToNickname: replyTo ? (replyTo.nickname || replyTo.userNickname || '') : (parentComment.nickname || parentComment.userNickname || ''),
            likeCount: 0,
            _optimistic: true
        };

        if (!parentComment.replies) parentComment.replies = [];
        parentComment.replies.push(optReply);
        if (wrapEl && wrapEl.parentNode) wrapEl.parentNode.removeChild(wrapEl);
        renderCommentList();
        showToast('回复成功', 'success');

        fetch('/api/fan/works/' + encodeURIComponent(state.workId) + '/comments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        }).then(function(r) {
            try { return r.json(); } catch(e) { return null; }
        }).then(function(d) {
            var newR = d && (d.comment || d.data || d);
            if (newR && newR.id && parentComment.replies) {
                for (var i = 0; i < parentComment.replies.length; i++) {
                    if (parentComment.replies[i]._optimistic) {
                        parentComment.replies[i] = Object.assign(parentComment.replies[i], newR);
                        delete parentComment.replies[i]._optimistic;
                        break;
                    }
                }
            }
        }).catch(function() {
            if (parentComment.replies) {
                for (var j = 0; j < parentComment.replies.length; j++) {
                    if (parentComment.replies[j]._optimistic) {
                        parentComment.replies.splice(j, 1);
                        renderCommentList();
                        showToast('回复失败，请重试', 'error');
                        break;
                    }
                }
            }
        });
    }

    function deleteComment(commentId, itemEl) {
        if (!confirm('确定要删除这条评论吗？')) return;
        var me = getCurrentUser();
        if (!me) return;
        fetch('/api/fan/comments/' + encodeURIComponent(commentId), {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ operatorUserId: me.id })
        }).then(function(r) {
            if (!r.ok) throw new Error('fail');
            try { return r.json(); } catch(e) { return { success: true }; }
        }).then(function() {
            if (itemEl && itemEl.parentNode) {
                itemEl.style.transition = 'all .2s';
                itemEl.style.opacity = '0';
                itemEl.style.transform = 'translateX(-10px)';
                setTimeout(function() {
                    itemEl.parentNode.removeChild(itemEl);
                }, 180);
            }
            state.commentTotal = Math.max(0, state.commentTotal - 1);
            var tel = document.getElementById('commentTotalCount');
            if (tel) tel.textContent = state.commentTotal;
            showToast('已删除', 'success');
        }).catch(function() {
            showToast('删除失败', 'error');
        });
    }

    function loadMoreComments() {
        var btn = document.getElementById('commentLoadMore');
        if (btn) { btn.disabled = true; btn.textContent = '加载中...'; }
        var nextPage = state.commentPage + 1;
        fetch('/api/fan/works/' + encodeURIComponent(state.workId) + '/comments?page=' + nextPage + '&pageSize=' + state.commentPageSize)
            .then(function(r) { if (!r.ok) return null; return r.json(); })
            .then(function(d) {
                if (!d) { if (btn) { btn.disabled = false; btn.textContent = '加载更多评论'; } return; }
                var more = d.comments || [];
                state.comments = state.comments.concat(more);
                state.commentPage = nextPage;
                state.commentHasMore = !!d.hasMore;
                if (d.total) state.commentTotal = d.total;
                renderCommentList();
                var totalEl = document.getElementById('commentTotalCount');
                if (totalEl) totalEl.textContent = state.commentTotal;
            })
            .catch(function() {
                if (btn) { btn.disabled = false; btn.textContent = '加载更多评论'; }
                showToast('加载失败', 'error');
            });
    }

    function toggleLike() {
        var me = getCurrentUser();
        if (!me) { requireLogin(function() { toggleLike(); }); return; }
        var btn = document.getElementById('workLikeBtn');
        var countEl = document.getElementById('workLikeCount');
        if (btn) btn.style.transition = 'transform .15s';
        if (btn) btn.style.transform = 'scale(.92)';
        setTimeout(function() { if (btn) btn.style.transform = 'scale(1)'; }, 150);

        var oldLiked = state.interactions.liked;
        var oldCount = parseInt(countEl ? countEl.textContent : state.interactions.likeCount) || 0;
        var newLiked = !oldLiked;
        var newCount = newLiked ? oldCount + 1 : Math.max(0, oldCount - 1);
        state.interactions.liked = newLiked;
        state.interactions.likeCount = newCount;
        if (btn) btn.classList.toggle('active-like', newLiked);
        if (countEl) animateNum(countEl, newCount);

        fetch('/api/fan/works/' + encodeURIComponent(state.workId) + '/like', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: me.id })
        }).then(function(r) {
            if (!r.ok) throw new Error('fail');
            try { return r.json(); } catch(e) { return { liked: newLiked, likeCount: newCount }; }
        }).then(function(d) {
            if (d) {
                if (typeof d.liked === 'boolean') state.interactions.liked = d.liked;
                if (typeof d.likeCount === 'number') state.interactions.likeCount = d.likeCount;
                if (btn) btn.classList.toggle('active-like', state.interactions.liked);
                if (countEl && state.interactions.likeCount !== newCount) animateNum(countEl, state.interactions.likeCount);
            }
            showToast(state.interactions.liked ? '点赞成功' : '已取消点赞', 'success');
        }).catch(function() {
            state.interactions.liked = oldLiked;
            state.interactions.likeCount = oldCount;
            if (btn) btn.classList.toggle('active-like', oldLiked);
            if (countEl) animateNum(countEl, oldCount);
            showToast('操作失败', 'error');
        });
    }

    function toggleFavorite() {
        var me = getCurrentUser();
        if (!me) { requireLogin(function() { toggleFavorite(); }); return; }
        var btn = document.getElementById('workFavBtn');
        var countEl = document.getElementById('workFavCount');
        if (btn) { btn.style.transition = 'transform .15s'; btn.style.transform = 'scale(.92)'; }
        setTimeout(function() { if (btn) btn.style.transform = 'scale(1)'; }, 150);

        var oldFav = state.interactions.favorited;
        var oldCount = parseInt(countEl ? countEl.textContent : state.interactions.favoriteCount) || 0;
        var newFav = !oldFav;
        var newCount = newFav ? oldCount + 1 : Math.max(0, oldCount - 1);
        state.interactions.favorited = newFav;
        state.interactions.favoriteCount = newCount;
        if (btn) btn.classList.toggle('active-fav', newFav);
        if (countEl) animateNum(countEl, newCount);

        fetch('/api/fan/works/' + encodeURIComponent(state.workId) + '/favorite', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: me.id })
        }).then(function(r) {
            if (!r.ok) throw new Error('fail');
            try { return r.json(); } catch(e) { return { favorited: newFav, favoriteCount: newCount }; }
        }).then(function(d) {
            if (d) {
                if (typeof d.favorited === 'boolean') state.interactions.favorited = d.favorited;
                if (typeof d.favoriteCount === 'number') state.interactions.favoriteCount = d.favoriteCount;
                if (btn) btn.classList.toggle('active-fav', state.interactions.favorited);
                if (countEl && state.interactions.favoriteCount !== newCount) animateNum(countEl, state.interactions.favoriteCount);
            }
            showToast(state.interactions.favorited ? '收藏成功' : '已取消收藏', 'success');
        }).catch(function() {
            state.interactions.favorited = oldFav;
            state.interactions.favoriteCount = oldCount;
            if (btn) btn.classList.toggle('active-fav', oldFav);
            if (countEl) animateNum(countEl, oldCount);
            showToast('操作失败', 'error');
        });
    }

    function toggleFollow(authorId) {
        var me = getCurrentUser();
        if (!me) { requireLogin(function() { toggleFollow(authorId); }); return; }
        var btn = document.getElementById('workFollowBtn');
        if (btn) { btn.style.transition = 'transform .15s'; btn.style.transform = 'scale(.92)'; }
        setTimeout(function() { if (btn) btn.style.transform = 'scale(1)'; }, 150);

        var oldFollowing = state.following;
        var newFollowing = !oldFollowing;
        state.following = newFollowing;
        if (btn) {
            btn.classList.toggle('following', newFollowing);
            btn.textContent = newFollowing ? '已关注' : '+ 关注';
        }

        fetch('/api/fan/users/' + encodeURIComponent(authorId) + '/follow', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ followerUserId: me.id })
        }).then(function(r) {
            if (!r.ok) throw new Error('fail');
            try { return r.json(); } catch(e) { return { following: newFollowing }; }
        }).then(function(d) {
            if (d && typeof d.following === 'boolean') {
                state.following = d.following;
                if (btn) {
                    btn.classList.toggle('following', state.following);
                    btn.textContent = state.following ? '已关注' : '+ 关注';
                }
            }
            showToast(state.following ? '关注成功' : '已取消关注', 'success');
        }).catch(function() {
            state.following = oldFollowing;
            if (btn) {
                btn.classList.toggle('following', oldFollowing);
                btn.textContent = oldFollowing ? '已关注' : '+ 关注';
            }
            showToast('操作失败', 'error');
        });
    }

    function openShareModal() {
        var existing = document.querySelector('.share-modal-mask');
        if (existing) existing.parentNode.removeChild(existing);

        var mask = document.createElement('div');
        mask.className = 'share-modal-mask';
        mask.addEventListener('click', function(e) {
            if (e.target === mask) mask.parentNode.removeChild(mask);
        });

        var box = document.createElement('div');
        box.className = 'share-modal-box';
        box.addEventListener('click', function(e) { e.stopPropagation(); });
        box.innerHTML = '<div class="share-modal-title">分享作品</div>';

        var row = document.createElement('div');
        row.className = 'share-modal-input-row';
        var input = document.createElement('input');
        input.className = 'share-modal-input';
        input.value = window.location.href;
        input.readOnly = true;
        row.appendChild(input);
        var copyBtn = document.createElement('button');
        copyBtn.className = 'share-modal-copy-btn';
        copyBtn.textContent = '复制';
        copyBtn.addEventListener('click', function() {
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(input.value).then(function() {
                        showToast('链接已复制', 'success');
                        mask.parentNode.removeChild(mask);
                    }).catch(function() { fallbackCopy(input, mask); });
                } else {
                    fallbackCopy(input, mask);
                }
            } catch (e) {
                fallbackCopy(input, mask);
            }
        });
        row.appendChild(copyBtn);
        box.appendChild(row);
        mask.appendChild(box);
        document.body.appendChild(mask);
        setTimeout(function() { input.select(); }, 50);
    }

    function fallbackCopy(input, mask) {
        try {
            input.select();
            input.setSelectionRange(0, input.value.length);
            document.execCommand('copy');
            showToast('链接已复制', 'success');
            if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
        } catch (e) {
            showToast('复制失败，请手动复制', 'error');
        }
    }

    function showEditInfoPanel() {
        if (!state.work) return;
        var existing = document.getElementById('editInfoModal');
        if (existing) existing.remove();

        var overlay = document.createElement('div');
        overlay.id = 'editInfoModal';
        overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:9999;display:flex;align-items:center;justify-content:center;';

        var dialog = document.createElement('div');
        dialog.style.cssText = 'background:var(--fan-card-bg,#fff);border-radius:16px;padding:28px;width:90%;max-width:480px;box-shadow:0 8px 32px rgba(0,0,0,0.2);';

        var w = state.work;
        var isDark = document.body.getAttribute('data-theme') === 'dark';
        var inputBg = isDark ? 'rgba(255,255,255,0.06)' : '#f5f5f7';
        var inputBorder = isDark ? 'rgba(255,255,255,0.1)' : '#e0e0e0';

        dialog.innerHTML = ''
            + '<h3 style="margin:0 0 4px;font-size:20px;color:var(--fan-text,#333);">编辑作品信息</h3>'
            + '<p style="margin:0 0 20px;font-size:13px;color:var(--fan-text-muted,#999);">上传成功！请填写作品标题和描述后再发布</p>'
            + '<div style="margin-bottom:16px;">'
            +   '<label style="display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:var(--fan-text,#333);">作品标题</label>'
            +   '<input id="editTitle" type="text" value="' + escapeHtml(w.title || '') + '" placeholder="给作品起个名字" maxlength="60" style="width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid ' + inputBorder + ';border-radius:8px;font-size:15px;background:' + inputBg + ';color:var(--fan-text,#333);outline:none;" />'
            + '</div>'
            + '<div style="margin-bottom:16px;">'
            +   '<label style="display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:var(--fan-text,#333);">作品描述</label>'
            +   '<textarea id="editDesc" placeholder="介绍一下你的作品..." maxlength="500" rows="3" style="width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid ' + inputBorder + ';border-radius:8px;font-size:14px;background:' + inputBg + ';color:var(--fan-text,#333);outline:none;resize:none;">' + escapeHtml(w.description || '') + '</textarea>'
            + '</div>'
            + '<div style="margin-bottom:24px;">'
            +   '<label style="display:block;margin-bottom:6px;font-size:13px;font-weight:600;color:var(--fan-text,#333);">标签（逗号分隔，最多5个）</label>'
            +   '<input id="editTags" type="text" value="' + escapeHtml((w.tags || []).join(', ')) + '" placeholder="如：罗小黑, 同人, 插画" style="width:100%;box-sizing:border-box;padding:10px 14px;border:1px solid ' + inputBorder + ';border-radius:8px;font-size:14px;background:' + inputBg + ';color:var(--fan-text,#333);outline:none;" />'
            + '</div>'
            + '<div style="display:flex;gap:10px;justify-content:flex-end;">'
            +   '<button id="editSkipBtn" style="padding:9px 20px;border:1px solid ' + inputBorder + ';border-radius:8px;background:transparent;color:var(--fan-text-muted,#999);font-size:14px;cursor:pointer;">跳过</button>'
            +   '<button id="editSaveBtn" style="padding:9px 24px;border:none;border-radius:8px;background:var(--fan-accent,#4CAF50);color:#fff;font-size:14px;font-weight:600;cursor:pointer;">保存并发布</button>'
            + '</div>';

        overlay.appendChild(dialog);
        document.body.appendChild(overlay);

        var titleInput = document.getElementById('editTitle');
        if (titleInput) titleInput.focus();

        document.getElementById('editSkipBtn').addEventListener('click', function() {
            overlay.remove();
            cleanEditUrl();
        });

        overlay.addEventListener('click', function(e) {
            if (e.target === overlay) { overlay.remove(); cleanEditUrl(); }
        });

        document.getElementById('editSaveBtn').addEventListener('click', function() {
            var title = document.getElementById('editTitle').value.trim();
            var desc = document.getElementById('editDesc').value.trim();
            var tagsStr = document.getElementById('editTags').value.trim();
            var tags = tagsStr ? tagsStr.split(/[,，、]/).map(function(t) { return t.trim(); }).filter(Boolean).slice(0, 5) : [];

            if (!title) { showToast('请填写作品标题', 'error'); return; }

            var btn = this;
            btn.textContent = '保存中...';
            btn.disabled = true;

            var me = getCurrentUser();
            fetch('/api/fan/works/' + encodeURIComponent(state.workId), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    title: title,
                    description: desc,
                    tags: tags,
                    authorId: me ? me.id : w.authorId,
                    published: true,
                    isDraft: false
                })
            }).then(function(r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            }).then(function(res) {
                if (res.success) {
                    showToast('保存成功！', 'success');
                    overlay.remove();
                    cleanEditUrl();
                    loadAll();
                } else {
                    throw new Error(res.error || '保存失败');
                }
            }).catch(function(err) {
                console.error('[Work] edit info save failed:', err);
                showToast('保存失败：' + (err.message || '网络错误'), 'error');
                btn.textContent = '保存并发布';
                btn.disabled = false;
            });
        });
    }

    function cleanEditUrl() {
        var url = new URL(window.location.href);
        url.searchParams.delete('edit');
        window.history.replaceState({}, document.title, url.toString());
    }

    function deleteWork() {
        if (!confirm('确定要删除该作品吗？此操作不可恢复！')) return;
        var me = getCurrentUser();
        if (!me) return;
        fetch('/api/fan/works/' + encodeURIComponent(state.workId), {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ operatorUserId: me.id })
        }).then(function(r) {
            if (!r.ok) throw new Error('fail');
            try { return r.json(); } catch(e) { return { success: true }; }
        }).then(function() {
            showToast('删除成功', 'success');
            setTimeout(function() { window.location.href = 'index.html'; }, 600);
        }).catch(function() {
            showToast('删除失败', 'error');
        });
    }

    function triggerCoverUpload() {
        var input = document.getElementById('coverFileInput');
        if (input) input.click();
    }

    function uploadWorkCover(file) {
        var me = getCurrentUser();
        if (!me) { showToast('请先登录', 'error'); return; }
        var formData = new FormData();
        formData.append('userId', me.id);
        formData.append('workId', state.workId);
        formData.append('file', file);
        var xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/fan/upload-cover', true);
        xhr.onload = function() {
            if (xhr.status === 200) {
                try {
                    var res = JSON.parse(xhr.responseText);
                    if (res.success && res.coverUrl) {
                        if (state.work) state.work.cover = res.coverUrl;
                        var coverEl = document.getElementById('workCover');
                        if (coverEl) {
                            coverEl.innerHTML = '';
                            var img = document.createElement('img');
                            img.src = res.coverUrl;
                            img.alt = escapeHtml(state.work ? state.work.title : '');
                            img.onerror = function() {
                                coverEl.innerHTML = '<div class="work-cover-placeholder">封面加载失败</div>';
                            };
                            coverEl.appendChild(img);
                        }
                        showToast('封面更新成功', 'success');
                    } else {
                        showToast(res.error || '封面上传失败', 'error');
                    }
                } catch(e) { showToast('封面上传失败', 'error'); }
            } else {
                showToast('封面上传失败：HTTP ' + xhr.status, 'error');
            }
        };
        xhr.onerror = function() { showToast('网络错误', 'error'); };
        xhr.send(formData);
    }

    function initBackToTop() {
        var btn = document.getElementById('backToTop');
        if (!btn) return;
        function onScroll() {
            var y = window.scrollY || document.documentElement.scrollTop;
            btn.classList.toggle('show', y > 400);
        }
        window.addEventListener('scroll', onScroll, { passive: true });
        btn.addEventListener('click', function() {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
        onScroll();
    }

    function init() {
        initTheme();
        loadAll();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.FanWorkPage = {
        reload: loadAll,
        toggleLike: toggleLike,
        toggleFavorite: toggleFavorite
    };
})();
