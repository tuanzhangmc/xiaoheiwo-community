// fan.js v20260730a — 同人创作系统独立脚本
(function() {
    'use strict';

    var state = {
        currentType: 'art',
        filterTag: '',
        works: [],
        loading: false,
        pageSize: 20,
        sort: 'new',
        serverOnline: null
    };

    var SAMPLE_ART = [];
    var SAMPLE_NOVEL = [];

    // 服务器健康
    function checkServerHealth() {
        return fetch('/api/fan/works?type=art&page=1&pageSize=1', { method: 'GET', cache: 'no-store' })
            .then(function(r) { return r.ok; })
            .catch(function() { return false; });
    }

    function showServerStatus() {
        checkServerHealth().then(function(online) {
            state.serverOnline = online;
            var existing = document.getElementById('fan-server-status');
            if (!existing) {
                existing = document.createElement('div');
                existing.id = 'fan-server-status';
                existing.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;padding:8px 14px;border-radius:20px;font-size:12px;font-weight:600;display:flex;align-items:center;gap:6px;transition:all .3s;box-shadow:0 2px 8px rgba(0,0,0,.1);';
                document.body.appendChild(existing);
            }
            if (online) {
                existing.style.background = 'rgba(76,175,80,.15)';
                existing.style.color = '#4CAF50';
                existing.style.border = '1px solid rgba(76,175,80,.4)';
                existing.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#4CAF50;"></span>服务正常';
                existing.title = '后端服务运行中';
            } else {
                existing.style.background = 'rgba(236,65,55,.1)';
                existing.style.color = '#ec4137';
                existing.style.border = '1px solid rgba(236,65,55,.4)';
                existing.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#ec4137;animation:sso-pulse 1.5s ease-in-out infinite;"></span>后端服务离线';
                existing.title = '后端服务未启动，上传功能将不可用。请运行 start-all.bat 启动服务。';
            }
        });
    }

    function getCurrentUserId() {
        try {
            if (window.FanAuth && typeof window.FanAuth.getUser === 'function') {
                var cu = window.FanAuth.getUser();
                if (cu) return cu.id || cu.userId || cu.uid || null;
            }
        } catch(e) {}
        try {
            var u = localStorage.getItem('fan_user_info');
            if (u) {
                var obj = JSON.parse(u);
                return obj.id || obj.userId || obj.uid || null;
            }
        } catch(e) {}
        return null;
    }

    // 主题切换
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
        }, 3000);
    }

    // 统计更新（优先用新接口，失败走旧接口）
    function updateStats() {
        var statArt = document.getElementById('statArt');
        var statNovel = document.getElementById('statNovel');
        if (!statArt || !statNovel) return;

        function fetchCount(type, el) {
            var url = '/api/fan/works?type=' + encodeURIComponent(type) + '&page=1&pageSize=1';
            fetch(url)
                .then(function(r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.json();
                })
                .then(function(data) {
                    var total = 0;
                    if (typeof data.total === 'number') total = data.total;
                    else if (data.data && typeof data.data.total === 'number') total = data.data.total;
                    else if (Array.isArray(data)) total = data.length;
                    else if (data.works && Array.isArray(data.works)) total = data.works.length;
                    else if (type === 'art' && Array.isArray(data.art)) total = data.art.length;
                    else if (type === 'novel' && Array.isArray(data.novel)) total = data.novel.length;
                    animateNum(el, total);
                })
                .catch(function() {
                    var fallback = getFallbackWorks(type);
                    animateNum(el, fallback.length);
                });
        }

        fetchCount('art', statArt);
        fetchCount('novel', statNovel);
    }

    function animateNum(el, target) {
        var start = 0;
        var duration = 800;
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

    // 数据加载（优先新接口，失败走旧接口）
    var loadSeq = 0; // 请求序号,防止快速切换 Tab 时旧响应覆盖新列表
    function loadWorks(type) {
        var reqId = ++loadSeq;
        state.loading = true;
        showLoading(true);

        var params = [
            'type=' + encodeURIComponent(type),
            'page=1',
            'pageSize=' + state.pageSize,
            'sort=' + encodeURIComponent(state.sort)
        ];
        if (state.filterTag) {
            params.push('tag=' + encodeURIComponent(state.filterTag));
        }
        var url = '/api/fan/works?' + params.join('&');

        fetch(url)
            .then(function(r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function(data) {
                if (reqId !== loadSeq) return; // 过期响应,丢弃
                state.loading = false;
                showLoading(false);
                var works = [];
                if (Array.isArray(data)) works = data;
                else if (Array.isArray(data.items)) works = data.items;
                else if (Array.isArray(data.works)) works = data.works;
                else if (data.data && Array.isArray(data.data.works)) works = data.data.works;
                else if (data.data && Array.isArray(data.data)) works = data.data;
                else if (data.data && Array.isArray(data.data.items)) works = data.data.items;
                else if (type === 'art' && Array.isArray(data.art)) works = data.art;
                else if (type === 'novel' && Array.isArray(data.novel)) works = data.novel;
                works = works.map(normalizeWork);
                state.works = works;
                renderCards(works);
            })
            .catch(function(err) {
                console.error('[Fan] loadWorks primary fetch failed:', err);
                handleFanWorksLegacy(type, reqId);
            });
    }

    function normalizeWork(w) {
        return {
            id: w.id || w.workId || w._id || ('w_' + Math.random().toString(36).slice(2, 10)),
            title: w.title || '未命名作品',
            type: w.type || (state.currentType === 'novel' ? 'novel' : 'art'),
            author: w.authorNickname || w.author || w.authorName || w.nickname || '匿名',
            authorId: w.authorId || w.userId || w.uid || null,
            date: w.date || w.createdAt || w.updateTime || '',
            cover: w.cover || w.thumbnail || w.coverUrl || '',
            thumbnail: w.thumbnail || w.cover || '',
            tags: Array.isArray(w.tags) ? w.tags : (w.tag ? [w.tag] : []),
            chapterCount: w.chapterCount || w.chapters || 0,
            wordCount: w.wordCount || w.words || 0
        };
    }

    function handleFanWorksLegacy(type, reqId) {
        fetch('/api/fan/works?type=' + type)
            .then(function(r) { return r.json(); })
            .then(function(data) {
                if (reqId !== undefined && reqId !== loadSeq) return; // 过期响应,丢弃
                state.loading = false;
                showLoading(false);
                var works = Array.isArray(data.items) ? data.items : (data.works || (data.art || data.novel));
                works = works.map(normalizeWork);
                state.works = works;
                renderCards(works);
            })
            .catch(function() {
                if (reqId !== undefined && reqId !== loadSeq) return;
                state.loading = false;
                showLoading(false);
                var fallback = getFallbackWorks(type);
                state.works = fallback;
                renderCards(fallback);
            });
    }

    function getFallbackWorks(type) {
        try {
            var stored = localStorage.getItem('fanWorks');
            if (stored) {
                var works = JSON.parse(stored);
                var filtered = works.filter(function(w) { return w.type === type; });
                if (filtered.length > 0) return filtered.map(normalizeWork);
            }
        } catch (e) {}
        return [];
    }

    function showLoading(show) {
        var loading = document.getElementById('loading');
        var grid = document.getElementById('grid');
        if (!loading || !grid) return;
        loading.style.display = show ? 'block' : 'none';
        grid.style.display = show ? 'none' : 'grid';
    }

    // 渲染卡片
    function renderCards(works) {
        var grid = document.getElementById('grid');
        var empty = document.getElementById('empty');
        if (!grid) return;

        grid.innerHTML = '';

        if (!works || works.length === 0) {
            grid.style.display = 'none';
            if (empty) empty.style.display = 'block';
            return;
        }

        grid.style.display = 'grid';
        if (empty) empty.style.display = 'none';

        works.forEach(function(work) {
            grid.appendChild(createCard(work));
        });
    }

    function createCard(work) {
        var card = document.createElement('div');
        card.className = 'card';
        card.dataset.workId = work.id;
        card.dataset.id = work.id;
        card.dataset.type = work.type;

        var thumb = document.createElement('div');
        thumb.className = 'card-thumb';

        var coverSrc = work.cover || work.thumbnail || '';
        if (coverSrc && coverSrc.indexOf('data:') === 0) {
            var img = document.createElement('img');
            img.src = coverSrc;
            img.alt = work.title;
            thumb.appendChild(img);
        } else if (coverSrc && (coverSrc.indexOf('http') === 0 || coverSrc.indexOf('/') === 0)) {
            var img2 = document.createElement('img');
            img2.src = coverSrc;
            img2.alt = work.title;
            img2.onerror = function() {
                thumb.innerHTML = '';
                thumb.appendChild(createPlaceholder(work.type));
            };
            thumb.appendChild(img2);
        } else {
            thumb.appendChild(createPlaceholder(work.type));
        }

        var editBtn = document.createElement('button');
        editBtn.className = 'card-edit-btn';
        editBtn.type = 'button';
        editBtn.title = '编辑作品';
        editBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>';
        var curUid = getCurrentUserId();
        var isAuthor = !!(work.authorId && curUid && String(work.authorId) === String(curUid));
        editBtn.style.display = isAuthor ? 'flex' : 'none';
        editBtn.addEventListener('click', function(e) {
            e.stopPropagation();
            if (work.type === 'art') {
                window.location.href = 'art-editor.html?id=' + encodeURIComponent(work.id);
            } else {
                window.location.href = 'novel-editor.html?id=' + encodeURIComponent(work.id);
            }
        });
        thumb.appendChild(editBtn);

        var body = document.createElement('div');
        body.className = 'card-body';

        var title = document.createElement('div');
        title.className = 'card-title';
        title.textContent = work.title;

        var meta = document.createElement('div');
        meta.className = 'card-meta';

        var badge = document.createElement('span');
        badge.className = 'badge ' + work.type;
        badge.textContent = work.type === 'art' ? '画作' : '小说';

        var date = document.createElement('span');
        date.textContent = work.date ? formatDate(work.date) : '';

        meta.appendChild(badge);
        meta.appendChild(date);

        var authorLine = document.createElement('div');
        authorLine.className = 'card-author';
        var authorLink = document.createElement('a');
        authorLink.href = work.authorId ? ('user.html?id=' + encodeURIComponent(work.authorId)) : 'javascript:void(0)';
        authorLink.className = 'card-author-link';
        authorLink.textContent = work.author || '匿名';
        authorLink.addEventListener('click', function(e) {
            if (!work.authorId) {
                e.preventDefault();
                return;
            }
            e.stopPropagation();
        });
        authorLine.appendChild(authorLink);

        body.appendChild(title);
        body.appendChild(meta);
        body.appendChild(authorLine);

        card.appendChild(thumb);
        card.appendChild(body);

        card.addEventListener('click', function(e) {
            if (e.target.closest('.card-edit-btn')) return;
            if (e.target.closest('.card-author-link')) return;
            window.location.href = 'work.html?id=' + encodeURIComponent(work.id);
        });

        return card;
    }

    function createPlaceholder(type) {
        var placeholder = document.createElement('div');
        placeholder.className = 'placeholder';
        if (type === 'art') {
            placeholder.innerHTML = '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path><path d="M2 2l7.586 7.586"></path><circle cx="11" cy="11" r="2"></circle></svg>';
        } else {
            placeholder.innerHTML = '<svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path><path d="M8 7h8"></path><path d="M8 11h8"></path><path d="M8 15h5"></path></svg>';
        }
        return placeholder;
    }

    function formatDate(dateStr) {
        if (!dateStr) return '';
        try {
            var d = new Date(dateStr);
            if (isNaN(d.getTime())) return dateStr;
            var now = new Date();
            var diff = now - d;
            var days = Math.floor(diff / 86400000);
            if (days === 0) return '今天';
            if (days === 1) return '昨天';
            if (days < 7) return days + ' 天前';
            if (days < 30) return Math.floor(days / 7) + ' 周前';
            return d.toLocaleDateString('zh-CN');
        } catch (e) {
            return dateStr;
        }
    }

    // Tab 切换
    function initTabs() {
        var tabs = document.querySelectorAll('.tab');
        tabs.forEach(function(tab) {
            tab.addEventListener('click', function() {
                tabs.forEach(function(t) { t.classList.remove('active'); });
                tab.classList.add('active');
                state.currentType = tab.dataset.type;
                loadWorks(state.currentType);
            });
        });
    }

    // 标签筛选条
    function initFilterTags() {
        var container = document.getElementById('filterTags');
        if (!container) return;
        container.innerHTML = '';

        var allPill = document.createElement('span');
        allPill.className = 'tag-pill active';
        allPill.dataset.tag = '';
        allPill.textContent = '全部';
        allPill.addEventListener('click', function() {
            setFilterTag('');
        });
        container.appendChild(allPill);

        fetch('/api/fan/tags')
            .then(function(r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                return r.json();
            })
            .then(function(data) {
                var list = [];
                if (Array.isArray(data)) list = data;
                else if (Array.isArray(data.tags)) list = data.tags;
                else if (data.data && Array.isArray(data.data)) list = data.data;
                else if (data.data && Array.isArray(data.data.tags)) list = data.data.tags;
                list = list.slice(0, 12);
                list.forEach(function(item) {
                    var tagName = typeof item === 'string' ? item : (item.tag || item.name || '');
                    var count = typeof item === 'object' ? (item.count || 0) : 0;
                    if (!tagName) return;
                    var pill = document.createElement('span');
                    pill.className = 'tag-pill';
                    pill.dataset.tag = tagName;
                    pill.textContent = tagName + (count > 0 ? (' · ' + count) : '');
                    pill.addEventListener('click', function() {
                        setFilterTag(tagName);
                    });
                    container.appendChild(pill);
                });
            })
            .catch(function() {
                // 静默失败，只显示"全部"
            });
    }

    function setFilterTag(tag) {
        state.filterTag = tag || '';
        var container = document.getElementById('filterTags');
        if (container) {
            var pills = container.querySelectorAll('.tag-pill');
            pills.forEach(function(p) {
                if ((p.dataset.tag || '') === state.filterTag) {
                    p.classList.add('active');
                } else {
                    p.classList.remove('active');
                }
            });
        }
        loadWorks(state.currentType);
    }

    // 多步骤向导
    function openCreateWizard() {
        var existing = document.getElementById('createWizardModal');
        if (existing) existing.parentNode.removeChild(existing);

        var mask = document.createElement('div');
        mask.id = 'createWizardModal';
        mask.className = 'create-wizard-mask';

        var wizard = document.createElement('div');
        wizard.className = 'create-wizard';
        mask.appendChild(wizard);

        var closeBtn = document.createElement('button');
        closeBtn.className = 'wizard-close';
        closeBtn.type = 'button';
        closeBtn.title = '关闭';
        closeBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
        closeBtn.addEventListener('click', closeWizard);
        wizard.appendChild(closeBtn);

        var progress = document.createElement('div');
        progress.className = 'wizard-progress';
        progress.innerHTML = '<span class="wizard-dot active" data-step="1"></span><span class="wizard-dot" data-step="2"></span>';
        wizard.appendChild(progress);

        var stepContainer = document.createElement('div');
        stepContainer.className = 'wizard-step-container';
        wizard.appendChild(stepContainer);

        function closeWizard() {
            if (mask.parentNode) mask.parentNode.removeChild(mask);
        }

        mask.addEventListener('click', function(e) {
            if (e.target === mask) closeWizard();
        });

        document.addEventListener('keydown', function escHandler(e) {
            if (e.key === 'Escape') {
                if (document.getElementById('createWizardModal') === mask) {
                    closeWizard();
                    document.removeEventListener('keydown', escHandler);
                }
            }
        });

        function renderStep1() {
            setStep(1);
            stepContainer.innerHTML = '';

            var header = document.createElement('div');
            header.className = 'wizard-header';
            header.innerHTML = '<h3>创建新作品</h3><p class="wizard-desc">选择你要创作的作品类型</p>';
            stepContainer.appendChild(header);

            var cards = document.createElement('div');
            cards.className = 'wizard-cards';

            var artCard = document.createElement('div');
            artCard.className = 'wizard-step-card art';
            artCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"></path><path d="M2 2l7.586 7.586"></path><circle cx="11" cy="11" r="2"></circle></svg></div><div class="wsc-title">我要画画</div><div class="wsc-sub">同人画作创作</div>';
            artCard.addEventListener('click', function() { renderStep2Art(); });
            cards.appendChild(artCard);

            var novelCard = document.createElement('div');
            novelCard.className = 'wizard-step-card novel';
            novelCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path><path d="M8 7h8"></path><path d="M8 11h8"></path><path d="M8 15h5"></path></svg></div><div class="wsc-title">我要写文</div><div class="wsc-sub">同人小说创作</div>';
            novelCard.addEventListener('click', function() { renderStep2Novel(); });
            cards.appendChild(novelCard);

            stepContainer.appendChild(cards);

            var actions = document.createElement('div');
            actions.className = 'wizard-actions';
            var cancel = document.createElement('button');
            cancel.className = 'wizard-btn ghost';
            cancel.type = 'button';
            cancel.textContent = '取消';
            cancel.addEventListener('click', closeWizard);
            actions.appendChild(cancel);
            stepContainer.appendChild(actions);
        }

        function renderStep2Art() {
            setStep(2);
            stepContainer.innerHTML = '';

            var header = document.createElement('div');
            header.className = 'wizard-header';
            header.innerHTML = '<h3>创建画作</h3><p class="wizard-desc">选择创作方式</p>';
            stepContainer.appendChild(header);

            var cards = document.createElement('div');
            cards.className = 'wizard-cards';

            var uploadCard = document.createElement('div');
            uploadCard.className = 'wizard-step-card upload';
            uploadCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg></div><div class="wsc-title">上传已有图片</div><div class="wsc-sub">支持 JPG/PNG，≤ 100MB</div>';

            var fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = 'image/*';
            fileInput.style.display = 'none';
            fileInput.addEventListener('change', function() {
                var f = fileInput.files && fileInput.files[0];
                if (!f) return;
                if (f.size > 100 * 1024 * 1024) {
                    uploadCard.classList.add('error-shake');
                    setTimeout(function() { uploadCard.classList.remove('error-shake'); }, 300);
                    showToast('图片不能超过 100MB', 'error');
                    fileInput.value = '';
                    return;
                }
                showToast('正在上传并创建作品...', 'info');
                checkServerHealth().then(function(online) {
                    if (!online) {
                        showToast('后端服务离线，请先运行 start-all.bat 启动服务', 'error');
                        showServerStatus();
                        return;
                    }
                    var reader = new FileReader();
                    reader.onload = function(ev) {
                        var dataUrl = ev.target.result;
                        var authorId = getCurrentUserId() || 'anonymous';
                        var payload = {
                            type: 'art',
                            title: '',
                            description: '',
                            authorId: authorId,
                            tags: [],
                            uploadDataUrl: dataUrl
                        };
                        fetch('/api/fan/works', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(payload)
                        }).then(function(r) {
                            if (!r.ok) throw new Error('HTTP ' + r.status);
                            return r.json();
                        }).then(function(res) {
                            if (res && res.success && res.id) {
                                window.location.href = 'work.html?id=' + encodeURIComponent(res.id) + '&edit=1';
                            } else {
                                showToast('创建作品失败：' + (res.error || '未知错误'), 'error');
                            }
                        }).catch(function(err) {
                            console.error('[Fan] upload failed:', err);
                            showServerStatus();
                            showToast('上传失败：' + (err && err.message ? err.message : '网络连接异常'), 'error');
                        });
                    };
                    reader.onerror = function() {
                        showToast('读取图片失败', 'error');
                    };
                    reader.readAsDataURL(f);
                });
            });
            uploadCard.appendChild(fileInput);
            uploadCard.addEventListener('click', function(e) {
                if (e.target === fileInput) return;
                fileInput.click();
            });
            cards.appendChild(uploadCard);

            var newCard = document.createElement('div');
            newCard.className = 'wizard-step-card newcanvas';
            newCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg></div><div class="wsc-title">新建空白画布</div><div class="wsc-sub">选择画布尺寸开始创作</div>';
            newCard.addEventListener('click', function() { openSizeDialog(); });
            cards.appendChild(newCard);

            stepContainer.appendChild(cards);

            var actions = document.createElement('div');
            actions.className = 'wizard-actions';
            var back = document.createElement('button');
            back.className = 'wizard-btn ghost';
            back.type = 'button';
            back.textContent = '← 返回';
            back.addEventListener('click', renderStep1);
            var cancel = document.createElement('button');
            cancel.className = 'wizard-btn ghost';
            cancel.type = 'button';
            cancel.textContent = '取消';
            cancel.addEventListener('click', closeWizard);
            actions.appendChild(back);
            actions.appendChild(cancel);
            stepContainer.appendChild(actions);
        }

        function openSizeDialog() {
            var overlay = document.createElement('div');
            overlay.className = 'size-dialog-mask';
            var box = document.createElement('div');
            box.className = 'size-dialog';

            box.innerHTML = '<h4>选择画布尺寸</h4>';
            var presets = document.createElement('div');
            presets.className = 'size-presets';
            var presetSizes = [
                { label: '800 × 600', w: 800, h: 600 },
                { label: '1024 × 768', w: 1024, h: 768 },
                { label: '1920 × 1080', w: 1920, h: 1080 }
            ];
            var selectedSize = { w: 800, h: 600 };
            presetSizes.forEach(function(p, idx) {
                var btn = document.createElement('button');
                btn.className = 'size-preset' + (idx === 0 ? ' active' : '');
                btn.type = 'button';
                btn.textContent = p.label;
                btn.addEventListener('click', function() {
                    presets.querySelectorAll('.size-preset').forEach(function(b) { b.classList.remove('active'); });
                    btn.classList.add('active');
                    selectedSize = { w: p.w, h: p.h };
                    wInput.value = p.w;
                    hInput.value = p.h;
                });
                presets.appendChild(btn);
            });
            box.appendChild(presets);

            var custom = document.createElement('div');
            custom.className = 'size-custom';
            custom.innerHTML = '<label>自定义尺寸</label>';
            var row = document.createElement('div');
            row.className = 'size-custom-row';
            var wInput = document.createElement('input');
            wInput.type = 'number';
            wInput.min = '100';
            wInput.max = '8000';
            wInput.value = '800';
            wInput.placeholder = '宽';
            var sep = document.createElement('span');
            sep.textContent = '×';
            var hInput = document.createElement('input');
            hInput.type = 'number';
            hInput.min = '100';
            hInput.max = '8000';
            hInput.value = '600';
            hInput.placeholder = '高';
            function onInputChange() {
                presets.querySelectorAll('.size-preset').forEach(function(b) { b.classList.remove('active'); });
                selectedSize = { w: parseInt(wInput.value) || 0, h: parseInt(hInput.value) || 0 };
            }
            wInput.addEventListener('input', onInputChange);
            hInput.addEventListener('input', onInputChange);
            row.appendChild(wInput);
            row.appendChild(sep);
            row.appendChild(hInput);
            custom.appendChild(row);
            box.appendChild(custom);

            var actions = document.createElement('div');
            actions.className = 'size-actions';
            var cancel = document.createElement('button');
            cancel.className = 'wizard-btn ghost';
            cancel.type = 'button';
            cancel.textContent = '取消';
            cancel.addEventListener('click', function() {
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            });
            var ok = document.createElement('button');
            ok.className = 'wizard-btn primary';
            ok.type = 'button';
            ok.textContent = '确定';
            ok.addEventListener('click', function() {
                var w = parseInt(wInput.value);
                var h = parseInt(hInput.value);
                if (!w || !h || w < 100 || h < 100 || w > 8000 || h > 8000) {
                    showToast('请输入 100 - 8000 之间的尺寸', 'error');
                    return;
                }
                window.location.href = 'art-editor.html?new=1&w=' + w + '&h=' + h;
            });
            actions.appendChild(cancel);
            actions.appendChild(ok);
            box.appendChild(actions);

            overlay.appendChild(box);
            overlay.addEventListener('click', function(e) {
                if (e.target === overlay) overlay.parentNode.removeChild(overlay);
            });
            mask.appendChild(overlay);
        }

        function renderStep2Novel() {
            setStep(2);
            stepContainer.innerHTML = '';

            var header = document.createElement('div');
            header.className = 'wizard-header';
            header.innerHTML = '<h3>创建小说</h3><p class="wizard-desc">选择创作模式</p>';
            stepContainer.appendChild(header);

            var cards = document.createElement('div');
            cards.className = 'wizard-cards';

            var proseCard = document.createElement('div');
            proseCard.className = 'wizard-step-card prose';
            proseCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path><path d="M8 7h8"></path><path d="M8 11h8"></path><path d="M8 15h5"></path></svg></div><div class="wsc-title">纯小说模式</div><div class="wsc-sub">章节制文字编辑</div>';
            proseCard.addEventListener('click', function() {
                showNovelModeOptions('prose');
            });
            cards.appendChild(proseCard);

            var comicCard = document.createElement('div');
            comicCard.className = 'wizard-step-card comic';
            comicCard.innerHTML = '<div class="wsc-icon"><svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect></svg></div><div class="wsc-title">漫画模式</div><div class="wsc-sub">上传 PPT / PDF 作品</div>';
            comicCard.addEventListener('click', function() {
                showNovelModeOptions('comic');
            });
            cards.appendChild(comicCard);

            stepContainer.appendChild(cards);

            var actions = document.createElement('div');
            actions.className = 'wizard-actions';
            var back = document.createElement('button');
            back.className = 'wizard-btn ghost';
            back.type = 'button';
            back.textContent = '← 返回';
            back.addEventListener('click', renderStep1);
            var cancel = document.createElement('button');
            cancel.className = 'wizard-btn ghost';
            cancel.type = 'button';
            cancel.textContent = '取消';
            cancel.addEventListener('click', closeWizard);
            actions.appendChild(back);
            actions.appendChild(cancel);
            stepContainer.appendChild(actions);
        }

        function setStep(n) {
            var dots = wizard.querySelectorAll('.wizard-dot');
            dots.forEach(function(d, i) {
                var stepNum = parseInt(d.dataset.step);
                d.classList.toggle('active', stepNum <= n);
                d.classList.toggle('current', stepNum === n);
            });
        }

        // 小说/漫画模式：弹出「新建 / 上传本地文件」两个选项
        function showNovelModeOptions(mode) {
            var overlay = document.createElement('div');
            overlay.className = 'size-dialog-mask';
            var box = document.createElement('div');
            box.className = 'size-dialog novel-mode-dialog';

            var modeName = mode === 'comic' ? '漫画模式' : '纯小说模式';
            var uploadExt = mode === 'comic' ? '.pptx, .pdf' : '.txt, .docx';
            var uploadAccept = mode === 'comic' ? '.pptx,.pdf' : '.txt,.docx';
            var onlyUpload = mode === 'comic';

            box.innerHTML = '<h4>' + modeName + '</h4>'
                + '<p class="nm-sub">' + (onlyUpload ? '仅支持上传本地文件' : '选择创建方式') + '</p>';

            var row = document.createElement('div');
            row.className = 'novel-mode-options' + (onlyUpload ? ' single' : '');

            var uploadBtn = document.createElement('button');
            uploadBtn.type = 'button';
            uploadBtn.className = 'novel-mode-opt';
            uploadBtn.innerHTML = '<span class="nm-opt-icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg></span><span class="nm-opt-text"><b>上传本地文件</b><i>支持 ' + uploadExt + '，上传后填写介绍并发布</i></span>';

            var fileInput = document.createElement('input');
            fileInput.type = 'file';
            fileInput.accept = uploadAccept;
            fileInput.style.display = 'none';
            fileInput.addEventListener('change', function() {
                var f = fileInput.files && fileInput.files[0];
                if (!f) return;
                overlay.parentNode.removeChild(overlay);
                uploadNovelFile(mode, f);
            });
            uploadBtn.appendChild(fileInput);
            uploadBtn.addEventListener('click', function(e) {
                if (e.target === fileInput) return;
                fileInput.click();
            });

            row.appendChild(uploadBtn);
            if (!onlyUpload) {
                var createBtn = document.createElement('button');
                createBtn.type = 'button';
                createBtn.className = 'novel-mode-opt';
                createBtn.innerHTML = '<span class="nm-opt-icon"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"></path></svg></span><span class="nm-opt-text"><b>新建作品</b><i>进入编辑器从零开始</i></span>';
                createBtn.addEventListener('click', function() {
                    overlay.parentNode.removeChild(overlay);
                    window.location.href = 'novel-editor.html?mode=' + mode;
                });
                row.appendChild(createBtn);
            }
            box.appendChild(row);

            var actions = document.createElement('div');
            actions.className = 'novel-mode-actions';
            var cancel = document.createElement('button');
            cancel.className = 'wizard-btn ghost';
            cancel.type = 'button';
            cancel.textContent = '取消';
            cancel.addEventListener('click', function() {
                if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            });
            actions.appendChild(cancel);
            box.appendChild(actions);

            overlay.appendChild(box);
            overlay.addEventListener('click', function(e) {
                if (e.target === overlay) overlay.parentNode.removeChild(overlay);
            });
            mask.appendChild(overlay);
        }

        // 本地文件作品
        function uploadNovelFile(mode, file) {
            showToast('正在上传文件并创建作品...', 'info');
            checkServerHealth().then(function(online) {
                if (!online) {
                    showToast('后端服务离线，请先运行 start-all.bat 启动服务', 'error');
                    showServerStatus();
                    return;
                }
                var allowed = mode === 'comic'
                    ? ['.pptx', '.pdf']
                    : ['.txt', '.docx'];
                var ext = (file.name.match(/\.([^.]+)$/) || [])[1];
                ext = ext ? '.' + ext.toLowerCase() : '';
                if (allowed.indexOf(ext) === -1) {
                    showToast('格式不支持，请选择 ' + allowed.join(' / '), 'error');
                    return;
                }
                if (file.size > 100 * 1024 * 1024) {
                    showToast('文件不能超过 100MB', 'error');
                    return;
                }
                var authorId = getCurrentUserId();
                if (!authorId) {
                    showToast('请先登录后再上传作品', 'error');
                    return;
                }
                var payload = {
                    type: 'novel',
                    subMode: mode,
                    title: (file.name || '').replace(/\.(txt|docx|pptx|pdf)$/i, ''),
                    description: '',
                    authorId: authorId,
                    tags: [],
                    chapters: []
                };
                fetch('/api/fan/works', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                }).then(function(r) {
                    if (!r.ok) throw new Error('HTTP ' + r.status);
                    return r.json();
                }).then(function(res) {
                    if (!res || !res.success || !res.id) {
                        showToast('创建作品失败：' + (res && (res.error || res.message) ? (res.error || res.message) : '未知错误'), 'error');
                        return;
                    }
                    var workId = res.id;
                    var fd = new FormData();
                    fd.append('file', file);
                    fd.append('userId', authorId);
                    return fetch('/api/fan/works/' + encodeURIComponent(workId) + '/attachment', { method: 'POST', body: fd })
                        .then(function(r2) { return r2.json(); })
                        .then(function(res2) {
                            if (res2 && res2.success && res2.attachment) {
                                window.location.href = 'work.html?id=' + encodeURIComponent(workId) + '&edit=1';
                            } else {
                                showToast('附件上传失败：' + (res2 && (res2.message || res2.error) ? (res2.message || res2.error) : '未知错误'), 'error');
                            }
                        });
                }).catch(function(err) {
                    console.error('[Fan] upload novel failed:', err);
                    showServerStatus();
                    showToast('上传失败：' + (err && err.message ? err.message : '网络连接异常'), 'error');
                });
            });
        }

        document.body.appendChild(mask);
        renderStep1();
    }

    function initCreateButtons() {
        var createBtn = document.getElementById('createBtn');
        var emptyCreateBtn = document.getElementById('emptyCreateBtn');
        if (createBtn) createBtn.addEventListener('click', openCreateWizard);
        if (emptyCreateBtn) emptyCreateBtn.addEventListener('click', openCreateWizard);
    }

    // 旧模态框兼容（防止重复绑定）
    function initModalLegacy() {
        var modal = document.getElementById('modal');
        if (!modal) return;
        modal.addEventListener('click', function(e) {
            if (e.target.id === 'modalClose') {
                modal.classList.remove('active');
            }
        });
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && modal.classList.contains('active')) {
                modal.classList.remove('active');
            }
        });
    }

    // 初始化
    function init() {
        initTheme();
        initTabs();
        initFilterTags();
        initCreateButtons();
        initModalLegacy();
        showServerStatus();
        loadWorks(state.currentType);
        updateStats();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.FanTheme = {
        init: initTheme,
        toggle: function() {
            var current = document.documentElement.getAttribute('data-theme') || 'light';
            var next = current === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            try { localStorage.setItem('fan-theme', next); } catch(e) {}
            var toggle = document.getElementById('themeToggle');
            if (toggle) toggle.click();
        }
    };

    window.FanWorksAPI = {
        getState: function() { return state; },
        reload: function() { loadWorks(state.currentType); },
        openCreateWizard: openCreateWizard
    };
})();
