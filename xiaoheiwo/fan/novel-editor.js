(function() {
    'use strict';

    /* ============================================================
     * 小说编辑器 — 核心脚本
     * 两大模式：漫画模式(自由版式PPT) + 纯小说模式(章节富文本)
     * ============================================================ */

    /* 1. 工具函数 */
    var $ = function(id) { return document.getElementById(id); };
    var $$ = function(sel, root) { return Array.prototype.slice.call((root||document).querySelectorAll(sel)); };
    var uid = function(prefix) { return (prefix||'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,8); };
    var deepClone = function(obj) { try { return JSON.parse(JSON.stringify(obj)); } catch(e) { return obj; } };
    var debounce = function(fn, wait) { var t; return function() { var c=this, a=arguments; clearTimeout(t); t=setTimeout(function(){ fn.apply(c,a); }, wait||300); }; };
    function toast(msg, type) {
        var t = document.createElement('div');
        t.textContent = msg;
        t.style.cssText = 'position:fixed;top:80px;left:50%;transform:translateX(-50%);padding:10px 20px;background:' +
            (type==='success'?'#4CAF50':type==='error'?'#ec4137':'rgba(50,50,50,.92)') +
            ';color:#fff;border-radius:8px;font-size:13px;font-weight:600;z-index:99999;box-shadow:0 4px 16px rgba(0,0,0,.2);animation:fanAuthPop .18s;';
        document.body.appendChild(t);
        setTimeout(function(){ if(t.parentNode) t.parentNode.removeChild(t); }, 2500);
    }

    /* 2. 全局状态 */
    var State = {
        mode: 'prose',
        workId: null,
        title: '我的同人作品',
        description: '',
        tags: [],
        published: false,
        chapters: [],
        currentChapterIdx: 0,
        selectedElementId: null,
        zoom: 1,
        panX: 0,
        panY: 0,
        snapEnabled: false,
        comicRightTab: 'layers',
        charEditMode: false,
        selectedBubbleId: null,
        attachment: null
    };

    var ComicHistory = { stack: [], idx: -1, max: 50 };
    var ProseHistory = { stack: [], idx: -1, max: 30 };

    /* 3. 主题切换 */
    function initTheme() {
        var saved = localStorage.getItem('fan-theme');
        if (saved) {
            document.documentElement.setAttribute('data-theme', saved);
            updateThemeIcons(saved);
        }
        $('themeToggle').addEventListener('click', function() {
            var cur = document.documentElement.getAttribute('data-theme');
            var next = cur === 'dark' ? 'light' : 'dark';
            document.documentElement.setAttribute('data-theme', next);
            localStorage.setItem('fan-theme', next);
            updateThemeIcons(next);
            applyGridBg();
        });
    }
    function updateThemeIcons(theme) {
        var sun = document.querySelector('#themeToggle .icon-sun');
        var moon = document.querySelector('#themeToggle .icon-moon');
        if (theme === 'dark') {
            sun.style.display = 'none';
            moon.style.display = '';
        } else {
            sun.style.display = '';
            moon.style.display = 'none';
        }
    }

    /* 4. 标签管理 */
    function renderTags() {
        var box = $('tagsContainer');
        var input = $('tagInput');
        box.querySelectorAll('.tag-pill').forEach(function(n){ n.remove(); });
        State.tags.forEach(function(tag, i) {
            var pill = document.createElement('span');
            pill.className = 'tag-pill';
            pill.innerHTML = tag + '<button class="tag-pill-remove">×</button>';
            pill.querySelector('.tag-pill-remove').addEventListener('click', function() {
                State.tags.splice(i, 1);
                renderTags();
                markDirty();
            });
            box.insertBefore(pill, input);
        });
    }
    function initTags() {
        var input = $('tagInput');
        input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                var v = this.value.trim().replace(/,$/,'').trim();
                if (v && State.tags.indexOf(v) === -1) {
                    State.tags.push(v);
                    renderTags();
                    markDirty();
                }
                this.value = '';
            } else if (e.key === 'Backspace' && !this.value && State.tags.length) {
                State.tags.pop();
                renderTags();
                markDirty();
            }
        });
    }

    /* 5. 开关切换 */
    function initSwitches() {
        $('publishSwitch').addEventListener('click', function() {
            this.classList.toggle('on');
            State.published = this.classList.contains('on');
            markDirty();
        });
        $('chapterHiddenSwitch').addEventListener('click', function() {
            this.classList.toggle('on');
            if (State.mode === 'prose' && State.chapters[State.currentChapterIdx]) {
                State.chapters[State.currentChapterIdx].hidden = this.classList.contains('on');
                renderChaptersList();
                markDirty();
            }
        });
    }

    /* 6. URL 载入 / 保存流程 */
    function parseURL() {
        var sp = new URLSearchParams(location.search);
        State.workId = sp.get('id') || null;
        var m = sp.get('mode');
        if (m === 'comic' || m === 'prose') State.mode = m;
    }

    function loadWork() {
        if (!State.workId) { initEmptyWork(); return; }
        fetch('/api/fan/works/' + State.workId + '?type=novel')
            .then(function(r){ try { return r.json(); } catch(e){ return null; } })
            .then(function(res) {
                if (res && res.success && res.data) {
                    var d = res.data;
                    State.title = d.title || State.title;
                    State.description = d.description || '';
                    State.tags = Array.isArray(d.tags) ? d.tags.slice() : [];
                    State.published = !!d.published;
                    State.chapters = Array.isArray(d.chapters) ? d.chapters.map(normalizeChapter) : [];
                    State.attachment = d.attachment || null;
                    if (d.subMode === 'comic' || d.subMode === 'prose') State.mode = d.subMode;
                    if (!State.chapters.length) initEmptyChapters();
                    applyStateToUI();
                } else {
                    toast('作品加载失败，已新建', 'error');
                    initEmptyWork();
                }
            })
            .catch(function() {
                toast('网络错误，已新建空作品', 'error');
                initEmptyWork();
            });
    }

    function initEmptyWork() {
        initEmptyChapters();
        applyStateToUI();
    }
    function initEmptyChapters() {
        if (State.mode === 'comic') {
            State.chapters = [newComicPage(1)];
        } else {
            State.chapters = [newProseChapter(1)];
        }
        State.currentChapterIdx = 0;
    }
    function newComicPage(n) {
        return {
            id: uid('page'),
            title: '第' + n + '页',
            width: 720,
            height: 1080,
            elements: []
        };
    }
    function newProseChapter(n) {
        var now = Date.now();
        return {
            id: uid('ch'),
            title: '第' + n + '章',
            contentHtml: '',
            wordCount: 0,
            imageCount: 0,
            hidden: false,
            createdAt: now,
            updatedAt: now
        };
    }
    function normalizeChapter(c) {
        if (!c || typeof c !== 'object') return State.mode === 'comic' ? newComicPage(1) : newProseChapter(1);
        if (State.mode === 'comic') {
            return {
                id: c.id || uid('page'),
                title: c.title || '页面',
                width: c.width || 720,
                height: c.height || 1080,
                elements: Array.isArray(c.elements) ? c.elements.map(normalizeElement) : []
            };
        } else {
            return {
                id: c.id || uid('ch'),
                title: c.title || '章节',
                contentHtml: c.contentHtml || '',
                wordCount: c.wordCount || 0,
                imageCount: c.imageCount || 0,
                hidden: !!c.hidden,
                createdAt: c.createdAt || Date.now(),
                updatedAt: c.updatedAt || Date.now()
            };
        }
    }
    function normalizeElement(e) {
        if (!e) return null;
        var base = {
            id: e.id || uid('el'),
            type: e.type || 'bubble',
            x: e.x || 40, y: e.y || 40,
            w: e.w || 200, h: e.h || 120,
            rotation: e.rotation || 0,
            zIndex: e.zIndex || 0,
            visible: e.visible !== false,
            locked: !!e.locked,
            opacity: typeof e.opacity === 'number' ? e.opacity : 1
        };
        if (e.type === 'image') {
            return Object.assign(base, {
                type: 'image',
                src: e.src || '',
                preserveRatio: e.preserveRatio !== false
            });
        } else {
            return Object.assign(base, {
                type: 'bubble',
                shape: e.shape || 'round',
                fill: e.fill || '#ffffff',
                stroke: e.stroke || '#000000',
                strokeWidth: typeof e.strokeWidth === 'number' ? e.strokeWidth : 2,
                fontFamily: e.fontFamily || '',
                fontSize: e.fontSize || 16,
                fontWeight: e.fontWeight || 400,
                fontStyle: e.fontStyle || 'normal',
                textDecoration: e.textDecoration || 'none',
                color: e.color || '#000000',
                textAlign: e.textAlign || 'left',
                lineHeight: e.lineHeight || 1.5,
                content: e.content || ''
            });
        }
    }

    function applyStateToUI() {
        $('workTitle').value = State.title;
        $('metaTitle').value = State.title;
        $('metaDesc').value = State.description;
        renderTags();
        var ps = $('publishSwitch');
        if (State.published) ps.classList.add('on'); else ps.classList.remove('on');

        if (State.mode === 'comic') {
            $('modeTabs').querySelectorAll('.mode-tab').forEach(function(t){
                t.classList.toggle('active', t.dataset.mode==='comic');
            });
            $('comicMode').classList.add('active');
            $('proseMode').classList.remove('active');
            $('proseOnlySwitch').style.display = 'none';
            var gtab = $('globalTabs').querySelector('[data-gtab="structure"]');
            if (gtab) gtab.textContent = '页面';
            renderPagesList();
            renderComicStage();
            renderComicRightPanel();
            updateAttachmentUI();
        } else {
            $('modeTabs').querySelectorAll('.mode-tab').forEach(function(t){
                t.classList.toggle('active', t.dataset.mode==='prose');
            });
            $('proseMode').classList.add('active');
            $('comicMode').classList.remove('active');
            $('proseOnlySwitch').style.display = '';
            var gtab = $('globalTabs').querySelector('[data-gtab="structure"]');
            if (gtab) gtab.textContent = '章节';
            var ch = State.chapters[State.currentChapterIdx];
            if (ch) {
                var chs = $('chapterHiddenSwitch');
                if (ch.hidden) chs.classList.add('on'); else chs.classList.remove('on');
            }
            renderChaptersList();
            renderProseEditor();
            renderGlobalStructure();
        }
        updateZoomUI();
    }

    /* 7. 模式切换 */
    function initModeTabs() {
        $('modeTabs').addEventListener('click', function(e) {
            var btn = e.target.closest('.mode-tab');
            if (!btn) return;
            var newMode = btn.dataset.mode;
            if (newMode === State.mode) return;
            if (!confirm('切换模式会重置当前模式数据面板，是否确认？（草稿已自动保存）')) return;
            saveDraftLocal();
            State.mode = newMode;
            if (!State.chapters.length || !isChaptersMatchMode()) initEmptyChapters();
            applyStateToUI();
            saveDraftLocal();
        });
    }
    function isChaptersMatchMode() {
        if (!State.chapters.length) return false;
        var c0 = State.chapters[0];
        if (State.mode === 'comic') return Array.isArray(c0.elements);
        return typeof c0.contentHtml === 'string';
    }

    /* 全局Sidebar结构 */
    function renderGlobalStructure() {
        // 模式结构
        if (State.mode === 'comic') {
            // 复制页面列表
        } else {
            // 章节列表 + 统计
        }
    }
    function initGlobalTabs() {
        $('globalTabs').addEventListener('click', function(e) {
            var t = e.target.closest('.global-sidebar-tab');
            if (!t) return;
            this.querySelectorAll('.global-sidebar-tab').forEach(function(x){ x.classList.toggle('active', x===t); });
            // 切换面板（本版 meta始终展示，结构在 comic/prose 内部也有，此处可扩展）
        });
    }

    /* 9. 标题 / 元数据联动 */
    function initMetaBindings() {
        $('workTitle').addEventListener('input', debounce(function() {
            State.title = this.value;
            if ($('metaTitle').value !== this.value) $('metaTitle').value = this.value;
            markDirty();
        }, 300));
        $('metaTitle').addEventListener('input', debounce(function() {
            State.title = this.value;
            if ($('workTitle').value !== this.value) $('workTitle').value = this.value;
            markDirty();
        }, 300));
        $('metaDesc').addEventListener('input', debounce(function() {
            State.description = this.value;
            markDirty();
        }, 400));
    }

    /* 10. 保存（草稿/发布）+ 自动草稿 */
    var dirty = false;
    function markDirty() { dirty = true; }

    function getDraftKey() { return 'fan_draft_novel_' + (State.workId || 'new'); }

    function saveDraftLocal() {
        try {
            var data = { mode: State.mode, title: State.title, description: State.description,
                tags: State.tags.slice(), published: State.published, attachment: State.attachment,
                chapters: deepClone(State.chapters) };
            localStorage.setItem(getDraftKey(), JSON.stringify(data));
        } catch(e) {}
    }
    var autoDraftTimer = null;
    function initAutoDraft() {
        setInterval(function() { if (dirty) { saveDraftLocal(); dirty = false; } }, 30000);
        var deb = debounce(function() { saveDraftLocal(); dirty = false; }, 800);
        document.addEventListener('input', function() { markDirty(); deb(); });
        document.addEventListener('change', function() { markDirty(); deb(); });
    }

    function buildPayload(publish) {
        var user = FanAuth.getUser();
        if (!user) return null;
        return {
            type: 'novel',
            subMode: State.mode === 'comic' ? 'comic' : 'prose',
            title: State.title,
            description: State.description,
            tags: State.tags.slice(),
            isDraft: !publish,
            published: !!publish,
            chapters: deepClone(State.chapters),
            authorId: user.id,
            authorNickname: user.nickname,
            authorAvatar: user.avatar,
            attachment: State.attachment,
            cover: generateCover()
        };
    }
    function generateCover() {
        if (State.mode === 'comic' && State.chapters[0] && State.chapters[0].elements) {
            var imgs = State.chapters[0].elements.filter(function(e){ return e.type==='image' && e.src; });
            if (imgs.length) return imgs[0].src;
        }
        return null;
    }

    function doSave(publish, cb) {
        FanAuth.requireLogin(function() {
            var payload = buildPayload(publish);
            if (!payload) { toast('请先登录', 'error'); if (cb) cb(null); return; }
            var url = State.workId ? ('/api/fan/works/' + State.workId) : '/api/fan/works';
            var method = State.workId ? 'PUT' : 'POST';
            fetch(url, {
                method: method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            })
            .then(function(r){ try { return r.json(); } catch(e){ return {success:false, message:'服务器响应异常'}; } })
            .then(function(res) {
                if (res && res.success) {
                    if (res.data && res.data.id && !State.workId) {
                        State.workId = res.data.id;
                        var sp = new URLSearchParams(location.search);
                        sp.set('id', State.workId);
                        history.replaceState(null, '', 'novel-editor.html?' + sp.toString());
                    }
                    saveDraftLocal();
                    toast(publish ? '发布成功' : '已保存草稿', 'success');
                    if (cb) cb(res.data && res.data.id ? res.data.id : (State.workId || null));
                } else {
                    saveDraftLocal();
                    var baseMsg = (res && (res.message || res.error)) || (publish ? '发布失败' : '保存失败');
                    toast(baseMsg + '，本地草稿已保底', 'error');
                    if (cb) cb(null);
                }
            })
            .catch(function() {
                saveDraftLocal();
                toast('网络错误，本地草稿已保底', 'error');
                if (cb) cb(null);
            });
        });
    }

    function initSaveBtns() {
        $('saveDraftBtn').addEventListener('click', function(){ doSave(false); });
        $('publishBtn').addEventListener('click', function(){ doSave(true); });
        $('sideDraftBtn').addEventListener('click', function(){ doSave(false); });
        $('sidePublishBtn').addEventListener('click', function(){ doSave(true); });
    }

    /* 漫画模式 */
    var Comic = {};

    Comic.currentPage = function() { return State.chapters[State.currentChapterIdx]; };

    /* 页面管理 */
    function renderPagesList() {
        var list = $('pagesList');
        list.innerHTML = '';
        State.chapters.forEach(function(pg, i) {
            var item = document.createElement('div');
            item.className = 'page-thumb' + (i === State.currentChapterIdx ? ' active' : '');
            item.draggable = true;
            item.dataset.idx = i;
            item.innerHTML = '<div class="page-thumb-handle" title="拖拽排序">⋮⋮</div>' +
                '<div class="page-thumb-canvas"></div>' +
                '<div class="page-thumb-name" title="' + pg.title + '">' + pg.title + '</div>';
            item.addEventListener('click', function() {
                State.currentChapterIdx = i;
                State.selectedElementId = null;
                applyStateToUI();
                snapFit();
            });
            // 拖拽排序
            item.addEventListener('dragstart', function(e) {
                this.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(i));
            });
            item.addEventListener('dragend', function() { this.classList.remove('dragging'); });
            item.addEventListener('dragover', function(e) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                this.classList.add('drag-over');
            });
            item.addEventListener('dragleave', function() { this.classList.remove('drag-over'); });
            item.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('drag-over');
                var from = parseInt(e.dataTransfer.getData('text/plain'),10);
                var to = parseInt(item.dataset.idx,10);
                if (isNaN(from) || isNaN(to) || from === to) return;
                Comic.pushHistory();
                var arr = State.chapters;
                var mv = arr.splice(from,1)[0];
                arr.splice(to,0,mv);
                State.currentChapterIdx = to;
                applyStateToUI();
                markDirty();
            });
            // 双击重命名
            item.querySelector('.page-thumb-name').addEventListener('dblclick', function(e) {
                e.stopPropagation();
                var cur = pg.title;
                var nv = prompt('重命名页面：', cur);
                if (nv && nv.trim() && nv.trim() !== cur) {
                    pg.title = nv.trim();
                    applyStateToUI();
                    markDirty();
                }
            });
            list.appendChild(item);
        });
    }
    function initPageActions() {
        $('addPageBtn').addEventListener('click', function() {
            Comic.pushHistory();
            var n = State.chapters.length + 1;
            State.chapters.push(newComicPage(n));
            State.currentChapterIdx = State.chapters.length - 1;
            applyStateToUI();
            snapFit();
            markDirty();
        });
        $('copyPageBtn').addEventListener('click', function() {
            if (!State.chapters.length) return;
            Comic.pushHistory();
            var src = State.chapters[State.currentChapterIdx];
            var cp = deepClone(src);
            cp.id = uid('page');
            cp.title = src.title + ' 副本';
            cp.elements = (cp.elements||[]).map(function(e){ e = deepClone(e); e.id = uid('el'); return e; });
            State.chapters.splice(State.currentChapterIdx+1, 0, cp);
            State.currentChapterIdx += 1;
            applyStateToUI();
            markDirty();
        });
        $('delPageBtn').addEventListener('click', function() {
            if (State.chapters.length <= 1) { toast('至少保留一页', 'error'); return; }
            if (!confirm('确定删除此页面？')) return;
            Comic.pushHistory();
            State.chapters.splice(State.currentChapterIdx, 1);
            if (State.currentChapterIdx >= State.chapters.length) State.currentChapterIdx = State.chapters.length - 1;
            State.selectedElementId = null;
            applyStateToUI();
            markDirty();
        });
    }

    /* 撤销重做 */
    Comic.pushHistory = function() {
        var snap = deepClone(State.chapters);
        ComicHistory.stack = ComicHistory.stack.slice(0, ComicHistory.idx + 1);
        ComicHistory.stack.push(snap);
        if (ComicHistory.stack.length > ComicHistory.max) ComicHistory.stack.shift();
        ComicHistory.idx = ComicHistory.stack.length - 1;
    };
    Comic.undo = function() {
        if (ComicHistory.idx <= 0) return;
        ComicHistory.idx--;
        State.chapters = deepClone(ComicHistory.stack[ComicHistory.idx]);
        State.selectedElementId = null;
        renderPagesList();
        renderComicStage();
        renderComicRightPanel();
    };
    Comic.redo = function() {
        if (ComicHistory.idx >= ComicHistory.stack.length - 1) return;
        ComicHistory.idx++;
        State.chapters = deepClone(ComicHistory.stack[ComicHistory.idx]);
        State.selectedElementId = null;
        renderPagesList();
        renderComicStage();
        renderComicRightPanel();
    };
    function initComicHistory() {
        $('undoBtn').addEventListener('click', Comic.undo);
        $('redoBtn').addEventListener('click', Comic.redo);
    }

    /* 画布缩放 + 平移 */
    function applyTransform() {
        var st = $('comicStage');
        st.style.transform = 'translate(' + State.panX + 'px,' + State.panY + 'px) scale(' + State.zoom + ')';
        updateZoomUI();
    }
    function updateZoomUI() {
        var pct = Math.round(State.zoom * 100);
        $('zoomSlider').value = String(pct);
        $('zoomLabel').textContent = pct + '%';
        var sb = $('statusBar');
        if (sb) sb.textContent = pct + '% · 第 ' + (State.currentChapterIdx+1) + ' 页 · 共 ' + State.chapters.length + ' 页';
    }
    function initZoomPan() {
        $('zoomSlider').addEventListener('input', function() {
            State.zoom = parseInt(this.value,10) / 100;
            applyTransform();
        });
        $('zoomInBtn').addEventListener('click', function() {
            var newZoom = Math.min(4, State.zoom + 0.1);
            zoomTo(newZoom);
        });
        $('zoomOutBtn').addEventListener('click', function() {
            var newZoom = Math.max(0.25, State.zoom - 0.1);
            zoomTo(newZoom);
        });
        $('zoom100Btn').addEventListener('click', function() {
            State.zoom = 1; State.panX = 0; State.panY = 0;
            applyTransform();
        });
        $('zoomFitBtn').addEventListener('click', snapFit);
        // Ctrl + 滚轮：以光标为中心缩放
        $('stageViewport').addEventListener('wheel', function(e) {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                var rect = this.getBoundingClientRect();
                var mx = e.clientX - rect.left;
                var my = e.clientY - rect.top;
                var delta = e.deltaY < 0 ? 1.1 : 1/1.1;
                var newZoom = State.zoom * delta;
                zoomTo(newZoom, mx, my);
            } else {
                e.preventDefault();
                State.panX -= e.deltaX || 0;
                State.panY -= e.deltaY || 0;
                applyTransform();
            }
        }, { passive: false });
        // 空格 + 拖拽平移画布
        var spaceDown = false, panning = false, panStart = {x:0,y:0,px:0,py:0};
        window.addEventListener('keydown', function(e) {
            if (e.code === 'Space' && !spaceDown && document.activeElement.tagName !== 'INPUT'
                && document.activeElement.tagName !== 'TEXTAREA' && !document.activeElement.isContentEditable) {
                spaceDown = true;
                $('stageWrap').classList.add('panning');
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && State.mode === 'comic') {
                e.preventDefault(); Comic.undo();
            }
            if ((e.ctrlKey || e.metaKey) && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y') && State.mode === 'comic') {
                e.preventDefault(); Comic.redo();
            }
            if (e.key === 'Delete' && State.mode === 'comic' && State.selectedElementId
                && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
                e.preventDefault();
                deleteSelectedElement();
            }
            if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
                e.preventDefault();
                zoomTo(State.zoom + 0.1);
            }
            if ((e.ctrlKey || e.metaKey) && e.key === '-') {
                e.preventDefault();
                zoomTo(State.zoom - 0.1);
            }
            if ((e.ctrlKey || e.metaKey) && e.key === '0') {
                e.preventDefault();
                State.zoom = 1; State.panX = 0; State.panY = 0;
                applyTransform();
            }
        });
        window.addEventListener('keyup', function(e) {
            if (e.code === 'Space') {
                spaceDown = false;
                $('stageWrap').classList.remove('panning');
                panning = false;
            }
        });
        $('stageViewport').addEventListener('mousedown', function(e) {
            if (!spaceDown) return;
            panning = true;
            panStart.x = e.clientX; panStart.y = e.clientY;
            panStart.px = State.panX; panStart.py = State.panY;
            e.preventDefault();
        });
        window.addEventListener('mousemove', function(e) {
            if (!panning) return;
            State.panX = panStart.px + (e.clientX - panStart.x);
            State.panY = panStart.py + (e.clientY - panStart.y);
            applyTransform();
        });
        window.addEventListener('mouseup', function() { panning = false; });
    }
    function snapFit() {
        var pg = Comic.currentPage();
        if (!pg) return;
        var vp = $('stageViewport');
        var rect = vp.getBoundingClientRect();
        var pad = 20;
        var sx = (rect.width - pad*2) / pg.width;
        var sy = (rect.height - pad*2) / pg.height;
        State.zoom = Math.min(4, Math.max(0.25, Math.min(sx, sy)));
        State.panX = (rect.width - pg.width * State.zoom) / 2;
        State.panY = (rect.height - pg.height * State.zoom) / 2;
        applyTransform();
    }
    function zoomTo(newZoom, centerX, centerY) {
        newZoom = Math.max(0.25, Math.min(4, newZoom));
        if (centerX != null && centerY != null) {
            var ratio = newZoom / State.zoom;
            State.panX = centerX - (centerX - State.panX) * ratio;
            State.panY = centerY - (centerY - State.panY) * ratio;
        }
        State.zoom = newZoom;
        applyTransform();
    }

    /* 网格背景 */
    function applyGridBg() {
        var theme = document.documentElement.getAttribute('data-theme');
        var col = theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
        var line = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        $$('.comic-page').forEach(function(p) {
            p.style.backgroundImage = 'linear-gradient(' + line + ' 1px, transparent 1px), linear-gradient(90deg, ' + line + ' 1px, transparent 1px)';
            p.style.backgroundColor = col;
        });
    }
    function initSnapToggle() {
        $('snapBtn').addEventListener('click', function() {
            State.snapEnabled = !State.snapEnabled;
            this.classList.toggle('active', State.snapEnabled);
            toast(State.snapEnabled ? '网格吸附开启' : '网格吸附关闭');
        });
    }
    function doSnap(val, lines) {
        if (!State.snapEnabled) return val;
        var threshold = 8;
        var candidates = [0];
        var page = Comic.currentPage();
        for (var g = 8; g < Math.max(page.width, page.height); g += 8) { candidates.push(g); candidates.push(-g); }
        (page.elements||[]).forEach(function(el) {
            candidates.push(el.x); candidates.push(el.x + el.w); candidates.push(el.y); candidates.push(el.y + el.h);
            candidates.push(el.x + el.w/2); candidates.push(el.y + el.h/2);
        });
        for (var i = 0; i < candidates.length; i++) {
            if (Math.abs(val - candidates[i]) < threshold) return candidates[i];
        }
        return val;
    }
    function renderSnapLines(vLines, hLines) {
        // vLines/hLines: 数组坐标（相对页面）
        var page = $$('.comic-page', $('comicStage'))[0];
        if (!page) return;
        page.querySelectorAll('.snap-line').forEach(function(n){ n.remove(); });
        (vLines||[]).forEach(function(v) {
            var d = document.createElement('div');
            d.className = 'snap-line v';
            d.style.left = v + 'px';
            page.appendChild(d);
        });
        (hLines||[]).forEach(function(h) {
            var d = document.createElement('div');
            d.className = 'snap-line h';
            d.style.top = h + 'px';
            page.appendChild(d);
        });
    }

    /* 渲染画布 + 元素 */
    function renderComicStage() {
        var stage = $('comicStage');
        stage.innerHTML = '';
        var pg = Comic.currentPage();
        if (!pg) return;
        var pageEl = document.createElement('div');
        pageEl.className = 'comic-page';
        pageEl.style.width = pg.width + 'px';
        pageEl.style.height = pg.height + 'px';
        pageEl.dataset.pageId = pg.id;

        var sorted = (pg.elements||[]).slice().sort(function(a,b){ return (a.zIndex||0) - (b.zIndex||0); });
        sorted.forEach(function(el) {
            if (!el.visible) return;
            pageEl.appendChild(renderElement(el));
        });
        stage.appendChild(pageEl);
        applyGridBg();
        applyTransform();
        if (State.selectedElementId) attachHandles(State.selectedElementId);
    }
    function renderElement(el) {
        var d = document.createElement('div');
        d.className = 'comic-element' + (State.selectedElementId===el.id?' selected':'') + (el.locked?' locked':'') + (el.visible===false?' hidden-el':'');
        d.style.cssText = 'left:'+el.x+'px;top:'+el.y+'px;width:'+el.w+'px;height:'+el.h+'px;z-index:'+(el.zIndex||0)+';opacity:'+(el.opacity??1)+';transform:rotate('+(el.rotation||0)+'deg);';
        d.dataset.id = el.id;
        d.dataset.type = el.type;
        if (el.type === 'image') {
            var img = document.createElement('img');
            img.src = el.src || '';
            img.alt = '';
            d.appendChild(img);
        } else {
            var shape = document.createElement('div');
            shape.className = 'bubble-shape ' + (el.shape||'round');
            shape.style.setProperty('--fill', el.fill||'#fff');
            shape.style.setProperty('--stroke', el.stroke||'#000');
            shape.style.setProperty('--strokeWidth', (el.strokeWidth||2) + 'px');
            var ta = document.createElement('textarea');
            ta.className = 'bubble-textarea';
            ta.value = stripHtml(el.content||'');
            ta.placeholder = '输入对话...';
            applyBubbleTextStyle(ta, el);
            ta.addEventListener('input', function() {
                var cur = Comic.findElement(el.id);
                if (cur) {
                    cur.content = escapeHtml(this.value);
                    if (State.charEditMode && State.selectedBubbleId === el.id) {
                        // 逐字模式下，保存为纯文本后在退出时再分词；或直接支持HTML输入
                    }
                    markDirty();
                }
            });
            ta.addEventListener('focus', function(e) {
                e.stopPropagation();
            });
            ta.addEventListener('dblclick', function(e) {
                e.stopPropagation();
                enterCharEditMode(el.id);
            });
            shape.appendChild(ta);
            d.appendChild(shape);
        }
        bindElementDrag(d, el);
        d.addEventListener('mousedown', function(e) {
            if (e.target.classList.contains('resize-handle') || e.target.classList.contains('rotate-handle')) return;
            if (el.locked) return;
            State.selectedElementId = el.id;
            $$('.comic-element').forEach(function(x){ x.classList.toggle('selected', x.dataset.id===el.id); });
            attachHandles(el.id);
            renderComicRightPanel();
        });
        return d;
    }
    function applyBubbleTextStyle(ta, el) {
        var w = '';
        if (el.fontFamily) w += 'font-family:' + el.fontFamily + ';';
        w += 'font-size:' + (el.fontSize||16) + 'px;';
        w += 'font-weight:' + (el.fontWeight||400) + ';';
        w += 'font-style:' + (el.fontStyle||'normal') + ';';
        w += 'text-decoration:' + (el.textDecoration||'none') + ';';
        w += 'color:' + (el.color||'#000') + ';';
        w += 'text-align:' + (el.textAlign||'left') + ';';
        w += 'line-height:' + (el.lineHeight||1.5) + ';';
        ta.style.cssText += w;
    }
    function stripHtml(s) {
        var d = document.createElement('div');
        d.innerHTML = s || '';
        return d.innerText || d.textContent || '';
    }
    function escapeHtml(s) {
        return String(s||'').replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; });
    }

    Comic.findElement = function(id) {
        var pg = Comic.currentPage();
        if (!pg || !pg.elements) return null;
        for (var i = 0; i < pg.elements.length; i++) if (pg.elements[i].id === id) return pg.elements[i];
        return null;
    };

    function attachHandles(id) {
        var el = document.querySelector('.comic-element[data-id="'+id+'"]');
        if (!el) return;
        el.querySelectorAll('.resize-handle, .rotate-handle').forEach(function(n){ n.remove(); });
        var positions = ['nw','n','ne','e','se','s','sw','w'];
        positions.forEach(function(p) {
            var h = document.createElement('div');
            h.className = 'resize-handle ' + p;
            bindResize(h, id, p);
            el.appendChild(h);
        });
        var rh = document.createElement('div');
        rh.className = 'rotate-handle';
        bindRotate(rh, id);
        el.appendChild(rh);
    }

    /* 元素拖拽 / 缩放 / 旋转 */
    function bindElementDrag(node, el) {
        node.addEventListener('mousedown', function(e) {
            if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.isContentEditable) return;
            if (e.target.classList.contains('resize-handle') || e.target.classList.contains('rotate-handle')) return;
            if (el.locked) return;
            e.preventDefault();
            var startX = e.clientX, startY = e.clientY;
            var ox = el.x, oy = el.y;
            var moved = false;
            var altPressed = e.altKey;
            // Alt + 拖拽：复制元素
            var copyId = null;
            if (altPressed) {
                Comic.pushHistory();
                var cp = deepClone(el);
                cp.id = uid('el');
                Comic.currentPage().elements.push(cp);
                copyId = cp.id;
                State.selectedElementId = copyId;
                renderComicStage();
                var newNode = document.querySelector('.comic-element[data-id="'+copyId+'"]');
                if (!newNode) return;
                el = cp;
                node = newNode;
                ox = cp.x; oy = cp.y;
                moved = true;
            }
            var vm = function(ev) {
                moved = true;
                var dx = (ev.clientX - startX) / State.zoom;
                var dy = (ev.clientY - startY) / State.zoom;
                var nx = Math.round(ox + dx);
                var ny = Math.round(oy + dy);
                var vX = [], vY = [];
                var sX = doSnap(nx,[]), sY = doSnap(ny,[]);
                var sX2 = doSnap(nx + el.w,[]) - el.w;
                var sY2 = doSnap(ny + el.h,[]) - el.h;
                if (Math.abs(sX-nx) < Math.abs(sX2-nx)) { if (sX !== nx) vX.push(sX); nx = sX; }
                else if (sX2 !== nx+el.w) { vX.push(sX2+el.w); nx = sX2; }
                if (Math.abs(sY-ny) < Math.abs(sY2-ny)) { if (sY !== ny) vY.push(sY); ny = sY; }
                else if (sY2 !== ny+el.h) { vY.push(sY2+el.h); ny = sY2; }
                el.x = nx; el.y = ny;
                node.style.left = nx + 'px';
                node.style.top = ny + 'px';
                renderSnapLines(vX, vY);
            };
            var vu = function() {
                document.removeEventListener('mousemove', vm);
                document.removeEventListener('mouseup', vu);
                renderSnapLines([],[]);
                if (moved) {
                    if (!altPressed) Comic.pushHistory();
                    markDirty();
                }
            };
            document.addEventListener('mousemove', vm);
            document.addEventListener('mouseup', vu);
        });
    }
    function bindResize(handle, id, pos) {
        handle.addEventListener('mousedown', function(e) {
            e.stopPropagation();
            var el = Comic.findElement(id);
            if (!el || el.locked) return;
            e.preventDefault();
            var node = document.querySelector('.comic-element[data-id="'+id+'"]');
            var sx = e.clientX, sy = e.clientY;
            var ow = el.w, oh = el.h, ox = el.x, oy = el.y;
            var ratio = (el.preserveRatio ? (ow/oh) : 0);
            var vm = function(ev) {
                var dx = (ev.clientX - sx) / State.zoom;
                var dy = (ev.clientY - sy) / State.zoom;
                var nw = ow, nh = oh, nx = ox, ny = oy;
                if (pos.indexOf('e') !== -1) nw = Math.max(20, ow + dx);
                if (pos.indexOf('s') !== -1) nh = Math.max(20, oh + dy);
                if (pos.indexOf('w') !== -1) { nw = Math.max(20, ow - dx); nx = ox + (ow - nw); }
                if (pos.indexOf('n') !== -1) { nh = Math.max(20, oh - dy); ny = oy + (oh - nh); }
                if (el.type === 'image' && el.preserveRatio && ratio) {
                    if (Math.abs(dx) > Math.abs(dy)) { nh = nw / ratio; if (pos.indexOf('n')!==-1) ny = oy + (oh - nh); }
                    else { nw = nh * ratio; if (pos.indexOf('w')!==-1) nx = ox + (ow - nw); }
                }
                if (pos === 'e' || pos === 'w') nw = doSnap(nw,[]);
                if (pos === 's' || pos === 'n') nh = doSnap(nh,[]);
                el.w = Math.round(nw); el.h = Math.round(nh);
                el.x = Math.round(nx); el.y = Math.round(ny);
                node.style.left = el.x + 'px';
                node.style.top = el.y + 'px';
                node.style.width = el.w + 'px';
                node.style.height = el.h + 'px';
            };
            var vu = function() {
                document.removeEventListener('mousemove', vm);
                document.removeEventListener('mouseup', vu);
                Comic.pushHistory();
                markDirty();
            };
            document.addEventListener('mousemove', vm);
            document.addEventListener('mouseup', vu);
        });
    }
    function bindRotate(handle, id) {
        handle.addEventListener('mousedown', function(e) {
            e.stopPropagation();
            var el = Comic.findElement(id);
            if (!el || el.locked) return;
            e.preventDefault();
            var node = document.querySelector('.comic-element[data-id="'+id+'"]');
            var box = node.getBoundingClientRect();
            var cx = box.left + box.width/2;
            var cy = box.top + box.height/2;
            var vm = function(ev) {
                var ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI + 90;
                if (ev.shiftKey) ang = Math.round(ang / 15) * 15;
                el.rotation = ang;
                node.style.transform = 'rotate(' + ang + 'deg)';
            };
            var vu = function() {
                document.removeEventListener('mousemove', vm);
                document.removeEventListener('mouseup', vu);
                Comic.pushHistory();
                markDirty();
            };
            document.addEventListener('mousemove', vm);
            document.addEventListener('mouseup', vu);
        });
    }

    /* 工具栏：图层 + 添加元素 */
    function initComicToolbar() {
        $('layerUpBtn').addEventListener('click', function() { moveSelectedZ(1); });
        $('layerDownBtn').addEventListener('click', function() { moveSelectedZ(-1); });
        $('layerTopBtn').addEventListener('click', function() { moveSelectedZ(Infinity); });
        $('layerBottomBtn').addEventListener('click', function() { moveSelectedZ(-Infinity); });
        $('lockBtn').addEventListener('click', toggleLockSelected);
        $('deleteElBtn').addEventListener('click', deleteSelectedElement);
        $('addImageBtn').addEventListener('click', function() { $('imageFileInput').click(); });
        $$('[data-bubble]', $('comicToolbar')).forEach(function(b) {
            b.addEventListener('click', function() { createBubble(this.dataset.bubble); });
        });
        $('imageFileInput').addEventListener('change', function() {
            var files = this.files;
            if (!files || !files.length) return;
            Comic.pushHistory();
            Array.prototype.forEach.call(files, function(file) {
                var reader = new FileReader();
                reader.onload = function(ev) {
                    addImageElement(ev.target.result);
                };
                reader.readAsDataURL(file);
            });
            this.value = '';
        });
    }
    function moveSelectedZ(delta) {
        if (!State.selectedElementId) return;
        var pg = Comic.currentPage();
        var els = (pg.elements||[]).slice().sort(function(a,b){ return (a.zIndex||0)-(b.zIndex||0); });
        var idx = -1;
        for (var i = 0; i < els.length; i++) if (els[i].id === State.selectedElementId) { idx = i; break; }
        if (idx === -1) return;
        Comic.pushHistory();
        els.forEach(function(e, i) { e.zIndex = i; });
        var cur = els[idx];
        if (delta === Infinity) {
            els.splice(idx,1); els.push(cur);
        } else if (delta === -Infinity) {
            els.splice(idx,1); els.unshift(cur);
        } else {
            var to = idx + delta;
            to = Math.max(0, Math.min(els.length-1, to));
            els.splice(idx,1); els.splice(to,0,cur);
        }
        els.forEach(function(e, i) { e.zIndex = i; });
        renderComicStage();
        renderComicRightPanel();
        markDirty();
    }
    function toggleLockSelected() {
        if (!State.selectedElementId) return;
        var el = Comic.findElement(State.selectedElementId);
        if (!el) return;
        el.locked = !el.locked;
        renderComicStage();
        renderComicRightPanel();
        markDirty();
    }
    function deleteSelectedElement() {
        if (!State.selectedElementId) return;
        var pg = Comic.currentPage();
        if (!pg) return;
        Comic.pushHistory();
        pg.elements = (pg.elements||[]).filter(function(e){ return e.id !== State.selectedElementId; });
        State.selectedElementId = null;
        renderComicStage();
        renderComicRightPanel();
        markDirty();
    }
    function addImageElement(src) {
        var pg = Comic.currentPage();
        if (!pg) return;
        var maxZ = pg.elements.reduce(function(m,e){ return Math.max(m, e.zIndex||0); }, -1);
        var el = {
            id: uid('el'), type: 'image',
            x: 40 + Math.random()*40, y: 40 + Math.random()*40,
            w: 300, h: 300,
            rotation: 0, zIndex: maxZ+1, visible: true, locked: false, opacity: 1,
            src: src, preserveRatio: true
        };
        var img = new Image();
        img.onload = function() {
            var ratio = img.width / img.height;
            el.w = 300; el.h = Math.round(300 / ratio);
            if (el.w > pg.width*0.8) { el.w = Math.round(pg.width*0.8); el.h = Math.round(el.w / ratio); }
            pg.elements.push(el);
            State.selectedElementId = el.id;
            renderComicStage();
            renderComicRightPanel();
            markDirty();
        };
        img.onerror = function() {
            pg.elements.push(el);
            State.selectedElementId = el.id;
            renderComicStage();
            renderComicRightPanel();
            markDirty();
        };
        img.src = src;
    }
    function createBubble(shape) {
        var pg = Comic.currentPage();
        if (!pg) return;
        Comic.pushHistory();
        var maxZ = pg.elements.reduce(function(m,e){ return Math.max(m, e.zIndex||0); }, -1);
        var sizes = { round:{w:220,h:120}, boom:{w:180,h:180}, 'tail-bl':{w:240,h:140}, square:{w:200,h:140}, ellipse:{w:220,h:140} };
        var sz = sizes[shape] || sizes.round;
        var el = {
            id: uid('el'), type:'bubble',
            x: 60 + Math.random()*60, y: 60 + Math.random()*60,
            w: sz.w, h: sz.h,
            rotation: 0, zIndex: maxZ+1, visible: true, locked: false, opacity: 1,
            shape: shape, fill:'#ffffff', stroke:'#000000', strokeWidth: 2,
            fontFamily:'', fontSize:16, fontWeight:400, fontStyle:'normal', textDecoration:'none',
            color:'#000000', textAlign:'left', lineHeight: 1.5, content:''
        };
        pg.elements.push(el);
        State.selectedElementId = el.id;
        renderComicStage();
        renderComicRightPanel();
        markDirty();
    }

    /* 右侧面板（图层/属性/元数据） */
    function initComicRightTabs() {
        $$('.comic-right-tab').forEach(function(t) {
            t.addEventListener('click', function() {
                State.comicRightTab = this.dataset.crtab;
                $$('.comic-right-tab').forEach(function(x){ x.classList.toggle('active', x===t); });
                renderComicRightPanel();
            });
        });
    }
    function renderComicRightPanel() {
        var body = $('comicRightBody');
        if (State.comicRightTab === 'layers') renderLayersTab(body);
        else if (State.comicRightTab === 'props') renderPropsTab(body);
        else renderComicMetaTab(body);
    }
    function renderLayersTab(body) {
        var pg = Comic.currentPage();
        var els = (pg ? (pg.elements||[]).slice().sort(function(a,b){ return (b.zIndex||0) - (a.zIndex||0); }) : []);
        if (!els.length) { body.innerHTML = '<div class="prop-empty">暂无图层，点击工具栏添加图片或气泡</div>'; return; }
        var html = '<div class="layers-list">';
        els.forEach(function(el, i) {
            var sel = (el.id === State.selectedElementId);
            var thumb = '';
            if (el.type === 'image') thumb = '<img src="'+(el.src||'')+'" alt="">';
            else thumb = '<svg class="feat-icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>';
            var name = (el.type==='image'?'图片':'气泡') + '-' + (i+1);
            var lockIcon = el.locked
                ? '<svg class="feat-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>'
                : '<svg class="feat-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M15 11V7a3 3 0 1 0-6 0"></path></svg>';
            html += '<div class="layer-item' + (sel?' selected':'') + '" data-id="'+el.id+'" draggable="true">' +
                '<button class="layer-btn layer-up" title="上移">↑</button>' +
                '<button class="layer-btn layer-down" title="下移">↓</button>' +
                '<button class="layer-btn layer-eye' + (el.visible===false?'':' active') + '" title="显示/隐藏">' + (el.visible===false?'◯':'◉') + '</button>' +
                '<button class="layer-btn layer-lock' + (el.locked?' active':'') + '" title="锁定">' + lockIcon + '</button>' +
                '<div class="layer-thumb">' + thumb + '</div>' +
                '<div class="layer-name" data-name>' + name + '</div>' +
                '</div>';
        });
        html += '</div>';
        body.innerHTML = html;
        // 绑定图层面板事件
        $$('.layer-item', body).forEach(function(item) {
            var id = item.dataset.id;
            item.addEventListener('click', function(e) {
                if (e.target.classList.contains('layer-up') || e.target.classList.contains('layer-down')
                    || e.target.classList.contains('layer-eye') || e.target.classList.contains('layer-lock')) return;
                State.selectedElementId = id;
                $$('.comic-element').forEach(function(x){ x.classList.toggle('selected', x.dataset.id===id); });
                attachHandles(id);
                renderComicRightPanel();
            });
            item.querySelector('.layer-up').addEventListener('click', function(e) { e.stopPropagation(); State.selectedElementId = id; moveSelectedZ(1); });
            item.querySelector('.layer-down').addEventListener('click', function(e) { e.stopPropagation(); State.selectedElementId = id; moveSelectedZ(-1); });
            item.querySelector('.layer-eye').addEventListener('click', function(e) {
                e.stopPropagation();
                var el = Comic.findElement(id); if (!el) return;
                el.visible = !el.visible;
                renderComicStage();
                renderComicRightPanel();
                markDirty();
            });
            item.querySelector('.layer-lock').addEventListener('click', function(e) {
                e.stopPropagation();
                var el = Comic.findElement(id); if (!el) return;
                el.locked = !el.locked;
                renderComicStage();
                renderComicRightPanel();
                markDirty();
            });
            item.querySelector('[data-name]').addEventListener('dblclick', function(e) {
                e.stopPropagation();
                var cur = this.textContent;
                var nv = prompt('重命名图层', cur);
                // 图层名：存储在 name 属性；若不存在可扩展 el.name
                // 本版简化：不改 el，仅重绘时按类型+索引
            });
            // 拖拽排序图层
            item.addEventListener('dragstart', function(e) {
                this.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
            });
            item.addEventListener('dragend', function() { this.classList.remove('dragging'); });
            item.addEventListener('dragover', function(e) { e.preventDefault(); this.classList.add('drag-over'); });
            item.addEventListener('dragleave', function() { this.classList.remove('drag-over'); });
            item.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('drag-over');
                var fromId = e.dataTransfer.getData('text/plain');
                if (!fromId || fromId === id) return;
                var arr = (pg.elements||[]).slice().sort(function(a,b){ return (a.zIndex||0)-(b.zIndex||0); });
                var fi = -1, ti = -1;
                for (var k = 0; k < arr.length; k++) { if (arr[k].id === fromId) fi = k; if (arr[k].id === id) ti = k; }
                if (fi === -1 || ti === -1) return;
                Comic.pushHistory();
                var mv = arr.splice(fi,1)[0];
                arr.splice(ti,0,mv);
                arr.forEach(function(e,i){ e.zIndex = i; });
                renderComicStage();
                renderComicRightPanel();
                markDirty();
            });
        });
    }
    function renderPropsTab(body) {
        if (!State.selectedElementId) { body.innerHTML = '<div class="prop-empty">选中一个元素查看属性</div>'; return; }
        var el = Comic.findElement(State.selectedElementId);
        if (!el) { body.innerHTML = '<div class="prop-empty">选中一个元素查看属性</div>'; return; }
        if (el.type === 'image') {
            body.innerHTML = imagePropsHTML(el);
            bindImageProps(el, body);
        } else {
            body.innerHTML = bubblePropsHTML(el);
            bindBubbleProps(el, body);
        }
    }
    function imagePropsHTML(el) {
        return '<div class="prop-row"><span class="prop-label">类型</span><span style="font-size:12px;">图片</span></div>' +
            '<div class="prop-row"><span class="prop-label">X</span><input class="prop-input" data-k="x" type="number" value="'+el.x+'"></div>' +
            '<div class="prop-row"><span class="prop-label">Y</span><input class="prop-input" data-k="y" type="number" value="'+el.y+'"></div>' +
            '<div class="prop-row"><span class="prop-label">宽</span><input class="prop-input" data-k="w" type="number" value="'+el.w+'"><button class="prop-btn pr-lock' + (el.preserveRatio?' active':'') + '" title="等比锁">🔗</button></div>' +
            '<div class="prop-row"><span class="prop-label">高</span><input class="prop-input" data-k="h" type="number" value="'+el.h+'"></div>' +
            '<div class="prop-row"><span class="prop-label">旋转</span><input class="prop-input" data-k="rotation" type="number" value="'+(el.rotation||0)+'">°</div>' +
            '<div class="prop-row"><span class="prop-label">透明度</span><input class="prop-slider" data-k="opacity" type="range" min="0" max="1" step="0.05" value="'+(el.opacity??1)+'"><span style="font-size:12px;">'+Math.round((el.opacity??1)*100)+'%</span></div>';
    }
    function bindImageProps(el, body) {
        $$('.prop-input, .prop-slider', body).forEach(function(inp) {
            inp.addEventListener('change', function() {
                var k = this.dataset.k;
                var v = this.type === 'number' ? parseFloat(this.value) : (this.type === 'range' ? parseFloat(this.value) : this.value);
                if (!isNaN(v)) {
                    el[k] = v;
                    Comic.pushHistory();
                    renderComicStage();
                    markDirty();
                }
            });
            inp.addEventListener('input', function() {
                var k = this.dataset.k;
                var v = this.type === 'number' ? parseFloat(this.value) : (this.type === 'range' ? parseFloat(this.value) : this.value);
                if (!isNaN(v)) {
                    if (k === 'opacity') {
                        var node = document.querySelector('.comic-element[data-id="'+el.id+'"]');
                        if (node) node.style.opacity = v;
                        if (this.type === 'range') {
                            var sp = this.parentNode.querySelector('span');
                            if (sp) sp.textContent = Math.round(v*100)+'%';
                        }
                    }
                }
            });
        });
        var lockBtn = body.querySelector('.pr-lock');
        if (lockBtn) lockBtn.addEventListener('click', function() {
            el.preserveRatio = !el.preserveRatio;
            this.classList.toggle('active', el.preserveRatio);
            markDirty();
        });
    }
    function bubblePropsHTML(el) {
        var shapes = [['round','圆角矩形'],['boom','爆炸框'],['tail-bl','对话气泡(左下)'],['square','方形'],['ellipse','椭圆']];
        var fonts = [['','系统默认'],["'Source Han Sans CN'","思源黑体"],["'ZCOOL QingKe HuangYou'","站酷文艺体"],["'ZCOOL KuaiLe'","站酷快乐体"],["'HYCuYuanJ'","汉仪粗圆"],["'Alibaba PuHuiTi'","阿里巴巴普惠体"]];
        var shapeOpts = shapes.map(function(s){ return '<option value="'+s[0]+'"' + (el.shape===s[0]?' selected':'') + '>'+s[1]+'</option>'; }).join('');
        var fontOpts = fonts.map(function(s){ return '<option value="'+s[0]+'"' + ((el.fontFamily||'')===s[0]?' selected':'') + '>'+s[1]+'</option>'; }).join('');
        return '<div class="prop-row"><span class="prop-label">类型</span><span style="font-size:12px;">文字气泡</span></div>' +
            '<div class="prop-row"><span class="prop-label">X</span><input class="prop-input" data-k="x" type="number" value="'+el.x+'"></div>' +
            '<div class="prop-row"><span class="prop-label">Y</span><input class="prop-input" data-k="y" type="number" value="'+el.y+'"></div>' +
            '<div class="prop-row"><span class="prop-label">宽</span><input class="prop-input" data-k="w" type="number" value="'+el.w+'"></div>' +
            '<div class="prop-row"><span class="prop-label">高</span><input class="prop-input" data-k="h" type="number" value="'+el.h+'"></div>' +
            '<div class="prop-row"><span class="prop-label">旋转</span><input class="prop-input" data-k="rotation" type="number" value="'+(el.rotation||0)+'">°</div>' +
            '<div class="prop-row"><span class="prop-label">形状</span><select class="prop-input" data-k="shape">'+shapeOpts+'</select></div>' +
            '<div class="prop-row"><span class="prop-label">填充</span><input type="color" class="prop-color" data-k="fill" value="'+(el.fill||'#fff')+'"></div>' +
            '<div class="prop-row"><span class="prop-label">描边</span><input type="color" class="prop-color" data-k="stroke" value="'+(el.stroke||'#000')+'"><input class="prop-input" style="width:44px;" data-k="strokeWidth" type="number" min="0" max="10" value="'+(el.strokeWidth||2)+'"></div>' +
            '<div class="prop-row"><span class="prop-label">字体</span><select class="prop-input" data-k="fontFamily">'+fontOpts+'</select></div>' +
            '<div class="prop-row"><span class="prop-label">字号</span><input class="prop-input" data-k="fontSize" type="number" min="8" max="120" value="'+(el.fontSize||16)+'"></div>' +
            '<div class="prop-row"><span class="prop-label">样式</span>' +
                '<button class="prop-btn pr-b' + (el.fontWeight>=600?' active':'') + '" data-tog="bold"><b>B</b></button>' +
                '<button class="prop-btn pr-i' + (el.fontStyle==='italic'?' active':'') + '" data-tog="italic"><i>I</i></button>' +
                '<button class="prop-btn pr-u' + (el.textDecoration==='underline'?' active':'') + '" data-tog="underline"><u>U</u></button>' +
            '</div>' +
            '<div class="prop-row"><span class="prop-label">颜色</span><input type="color" class="prop-color" data-k="color" value="'+(el.color||'#000')+'"></div>' +
            '<div class="prop-row"><span class="prop-label">对齐</span>' +
                '<button class="prop-btn pr-al' + (el.textAlign==='left'?' active':'') + '" data-al="left">⇤</button>' +
                '<button class="prop-btn pr-ac' + (el.textAlign==='center'?' active':'') + '" data-al="center">≡</button>' +
                '<button class="prop-btn pr-ar' + (el.textAlign==='right'?' active':'') + '" data-al="right">⇥</button>' +
            '</div>' +
            '<div class="prop-row"><span class="prop-label">行距</span><input class="prop-input" data-k="lineHeight" type="number" step="0.1" min="1" max="3" value="'+(el.lineHeight||1.5)+'"></div>' +
            '<div class="prop-row"><span class="prop-label">透明度</span><input class="prop-slider" data-k="opacity" type="range" min="0" max="1" step="0.05" value="'+(el.opacity??1)+'"></div>' +
            '<div class="prop-row"><span class="prop-label">逐字</span><button class="prop-btn char-edit-toggle" style="flex:1;">' + (State.charEditMode && State.selectedBubbleId===el.id?'退出逐字编辑':'进入逐字编辑') + '</button></div>';
    }
    function bindBubbleProps(el, body) {
        $$('.prop-input, .prop-color, .prop-slider', body).forEach(function(inp) {
            inp.addEventListener('change', function() {
                var k = this.dataset.k; if (!k) return;
                var v;
                if (this.type === 'color') v = this.value;
                else if (this.type === 'number' || this.type === 'range') v = parseFloat(this.value);
                else v = this.value;
                if (this.type === 'number' && isNaN(v)) return;
                el[k] = v;
                Comic.pushHistory();
                renderComicStage();
                markDirty();
            });
            inp.addEventListener('input', function() {
                var k = this.dataset.k; if (!k) return;
                var node = document.querySelector('.comic-element[data-id="'+el.id+'"]');
                if (!node) return;
                if (k === 'x') node.style.left = this.value + 'px';
                if (k === 'y') node.style.top = this.value + 'px';
                if (k === 'w') node.style.width = this.value + 'px';
                if (k === 'h') node.style.height = this.value + 'px';
                if (k === 'rotation') node.style.transform = 'rotate(' + this.value + 'deg)';
                if (k === 'opacity') node.style.opacity = this.value;
            });
        });
        $$('.pr-b, .pr-i, .pr-u', body).forEach(function(b) {
            b.addEventListener('click', function() {
                var t = this.dataset.tog;
                if (t === 'bold') el.fontWeight = (el.fontWeight>=600) ? 400 : 700;
                if (t === 'italic') el.fontStyle = (el.fontStyle==='italic') ? 'normal' : 'italic';
                if (t === 'underline') el.textDecoration = (el.textDecoration==='underline') ? 'none' : 'underline';
                Comic.pushHistory();
                renderComicStage();
                renderComicRightPanel();
                markDirty();
            });
        });
        $$('.pr-al, .pr-ac, .pr-ar', body).forEach(function(b) {
            b.addEventListener('click', function() {
                el.textAlign = this.dataset.al;
                Comic.pushHistory();
                renderComicStage();
                renderComicRightPanel();
                markDirty();
            });
        });
        var tog = body.querySelector('.char-edit-toggle');
        if (tog) tog.addEventListener('click', function() {
            if (State.charEditMode && State.selectedBubbleId === el.id) exitCharEditMode();
            else enterCharEditMode(el.id);
            renderComicRightPanel();
        });
    }
    function renderComicMetaTab(body) {
        var pg = Comic.currentPage();
        body.innerHTML =
            '<div class="sidebar-section"><div class="sidebar-label">当前页面</div>' +
            '<div class="prop-row"><span class="prop-label">名称</span><input class="prop-input" id="pgName" value="'+(pg?pg.title:'')+'"></div>' +
            '<div class="prop-row"><span class="prop-label">宽度</span><input class="prop-input" id="pgW" type="number" value="'+(pg?pg.width:720)+'"></div>' +
            '<div class="prop-row"><span class="prop-label">高度</span><input class="prop-input" id="pgH" type="number" value="'+(pg?pg.height:1080)+'"></div>' +
            '</div>' +
            '<div class="sidebar-section"><div class="sidebar-label">作品元数据</div>' +
            '<div class="prop-row"><span class="prop-label">标题</span><input class="prop-input" id="cmTitle" value="'+State.title+'"></div>' +
            '<div class="prop-row"><span class="prop-label" style="align-self:flex-start;padding-top:8px;">简介</span><textarea class="prop-input" id="cmDesc" style="min-height:70px;resize:vertical;">'+State.description+'</textarea></div>' +
            '</div>' +
            '<div class="sidebar-btns"><button class="btn-draft" id="cmDraft" style="flex:1;">存草稿</button><button class="btn-publish" id="cmPub" style="flex:1;">发布</button></div>';
        $('pgName').addEventListener('change', function() {
            if (pg) { pg.title = this.value; renderPagesList(); markDirty(); }
        });
        $('pgW').addEventListener('change', function() {
            if (pg) { pg.width = Math.max(100, parseInt(this.value,10)||720); renderComicStage(); markDirty(); }
        });
        $('pgH').addEventListener('change', function() {
            if (pg) { pg.height = Math.max(100, parseInt(this.value,10)||1080); renderComicStage(); markDirty(); }
        });
        $('cmTitle').addEventListener('input', debounce(function() {
            State.title = this.value;
            if ($('workTitle').value !== this.value) $('workTitle').value = this.value;
            if ($('metaTitle').value !== this.value) $('metaTitle').value = this.value;
            markDirty();
        }, 300));
        $('cmDesc').addEventListener('input', debounce(function() {
            State.description = this.value;
            if ($('metaDesc').value !== this.value) $('metaDesc').value = this.value;
            markDirty();
        }, 400));
        $('cmDraft').addEventListener('click', function(){ doSave(false); });
        $('cmPub').addEventListener('click', function(){ doSave(true); });
    }

    /* 气泡逐字编辑模式 */
    function enterCharEditMode(bubbleId) {
        State.charEditMode = true;
        State.selectedBubbleId = bubbleId;
        var el = Comic.findElement(bubbleId);
        if (!el) return;
        var node = document.querySelector('.comic-element[data-id="'+bubbleId+'"]');
        if (!node) return;
        var ta = node.querySelector('.bubble-textarea');
        if (ta) {
            // 替换为 contentEditable div 支持 HTML
            var cd = document.createElement('div');
            cd.contentEditable = 'true';
            cd.className = 'bubble-textarea';
            cd.innerHTML = el.content || '';
            cd.setAttribute('data-role', 'char-edit');
            applyBubbleTextStyle(cd, el);
            cd.style.cssText += ';pointer-events:auto;';
            ta.parentNode.insertBefore(cd, ta);
            ta.style.display = 'none';
            cd.addEventListener('keyup', handleCharSelection);
            cd.addEventListener('mouseup', handleCharSelection);
            cd.addEventListener('input', function() {
                el.content = cd.innerHTML;
                markDirty();
            });
            cd.focus();
        }
        toast('逐字编辑：选中部分文字即可改样式');
    }
    function exitCharEditMode() {
        if (State.charEditMode && State.selectedBubbleId) {
            var el = Comic.findElement(State.selectedBubbleId);
            var node = document.querySelector('.comic-element[data-id="'+State.selectedBubbleId+'"]');
            if (node && el) {
                var cd = node.querySelector('[data-role="char-edit"]');
                var ta = node.querySelector('textarea.bubble-textarea');
                if (cd && ta) {
                    el.content = cd.innerHTML;
                    ta.value = stripHtml(el.content);
                    cd.remove();
                    ta.style.display = '';
                }
            }
        }
        State.charEditMode = false;
        State.selectedBubbleId = null;
        $('charToolbar').classList.remove('active');
    }
    function handleCharSelection() {
        setTimeout(function() {
            var sel = window.getSelection();
            var tb = $('charToolbar');
            if (!sel || sel.isCollapsed || !sel.toString()) {
                tb.classList.remove('active');
                return;
            }
            var range = sel.getRangeAt(0);
            var rect = range.getBoundingClientRect();
            tb.style.left = (rect.left + rect.width/2 - tb.offsetWidth/2) + 'px';
            tb.style.top = (rect.top - 48) + 'px';
            tb.classList.add('active');
        }, 10);
    }
    function initCharToolbar() {
        $$('#charToolbar select, #charToolbar input[type="color"]').forEach(function(inp) {
            inp.addEventListener('change', function() {
                var sel = window.getSelection();
                if (!sel || sel.isCollapsed) return;
                var range = sel.getRangeAt(0);
                var span = document.createElement('span');
                if (this.id === 'charFont') span.style.fontFamily = this.value;
                if (this.id === 'charSize') span.style.fontSize = this.value;
                if (this.id === 'charColor') span.style.color = this.value;
                try {
                    var contents = range.extractContents();
                    span.appendChild(contents);
                    range.insertNode(span);
                    // 同步 content
                    if (State.selectedBubbleId) {
                        var el = Comic.findElement(State.selectedBubbleId);
                        if (el) {
                            var cd = document.querySelector('.comic-element[data-id="'+State.selectedBubbleId+'"] [data-role="char-edit"]');
                            if (cd) el.content = cd.innerHTML;
                        }
                    }
                    markDirty();
                } catch(e) {}
            });
        });
        $$('#charToolbar button').forEach(function(b) {
            b.addEventListener('click', function() {
                var cmd = this.dataset.cmd;
                var sel = window.getSelection();
                if (!sel || sel.isCollapsed) return;
                var range = sel.getRangeAt(0);
                var span = document.createElement('span');
                if (cmd === 'bold') span.style.fontWeight = '700';
                if (cmd === 'italic') span.style.fontStyle = 'italic';
                if (cmd === 'underline') span.style.textDecoration = 'underline';
                try {
                    var contents = range.extractContents();
                    span.appendChild(contents);
                    range.insertNode(span);
                    if (State.selectedBubbleId) {
                        var el = Comic.findElement(State.selectedBubbleId);
                        if (el) {
                            var cd = document.querySelector('.comic-element[data-id="'+State.selectedBubbleId+'"] [data-role="char-edit"]');
                            if (cd) el.content = cd.innerHTML;
                        }
                    }
                    markDirty();
                } catch(e) {}
            });
        });
    }

    /* 导出长图 PNG */
    function initExport() {
        $('exportBtn').addEventListener('click', doExportLongImage);
    }
    function doExportLongImage() {
        if (!State.chapters.length) { toast('无页面可导出', 'error'); return; }
        var pages = State.chapters;
        var GAP = 24;
        var totalW = 0, totalH = 0;
        pages.forEach(function(p){ if (p.width > totalW) totalW = p.width; totalH += (p.height + GAP); });
        totalH -= GAP;
        var canvas = document.createElement('canvas');
        canvas.width = totalW;
        canvas.height = totalH;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0,0,totalW,totalH);

        var yOff = 0, pIdx = 0;
        function next() {
            if (pIdx >= pages.length) {
                // 完成，下载
                try {
                    var url = canvas.toDataURL('image/png');
                    var a = document.createElement('a');
                    a.href = url;
                    a.download = (State.title || 'comic') + '_长图.png';
                    document.body.appendChild(a);
                    a.click();
                    setTimeout(function(){ if (a.parentNode) a.parentNode.removeChild(a); }, 100);
                    toast('长图导出完成', 'success');
                } catch(e) {
                    console.error(e);
                    toast('导出失败：' + (e.message||'Canvas错误'), 'error');
                }
                return;
            }
            var pg = pages[pIdx];
            drawPageToContext(ctx, pg, 0, yOff, function() {
                yOff += pg.height + GAP;
                pIdx++;
                setTimeout(next, 20);
            });
        }
        toast('正在生成 ' + pages.length + ' 页...');
        next();
    }
    function drawPageToContext(ctx, pg, ox, oy, cb) {
        // 填充页面背景
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ox, oy, pg.width, pg.height);
        // 按 zIndex 排序
        var els = (pg.elements||[]).slice().sort(function(a,b){ return (a.zIndex||0)-(b.zIndex||0); });
        var idx = 0;
        function drawNext() {
            if (idx >= els.length) { cb(); return; }
            var el = els[idx++];
            if (!el.visible) { drawNext(); return; }
            try {
                drawElement(ctx, el, ox, oy, drawNext);
            } catch(e) {
                console.warn('skip element', e);
                drawNext();
            }
        }
        drawNext();
    }
    function drawElement(ctx, el, ox, oy, cb) {
        ctx.save();
        // 变换：旋转中心 -> 元素中心
        var cx = ox + el.x + el.w/2;
        var cy = oy + el.y + el.h/2;
        ctx.globalAlpha = (el.opacity ?? 1);
        ctx.translate(cx, cy);
        ctx.rotate((el.rotation||0) * Math.PI / 180);
        var lx = -el.w/2, ly = -el.h/2;
        if (el.type === 'image') {
            var img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = function() {
                ctx.drawImage(img, lx, ly, el.w, el.h);
                ctx.restore();
                cb();
            };
            img.onerror = function() {
                ctx.fillStyle = '#eee';
                ctx.fillRect(lx, ly, el.w, el.h);
                ctx.fillStyle = '#aaa';
                ctx.font = '12px sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText('图片加载失败', lx + el.w/2, ly + el.h/2);
                ctx.restore();
                cb();
            };
            img.src = el.src || '';
            return;
        }
        // 气泡：先画形状
        drawBubbleShape(ctx, el, lx, ly);
        // 文字：解析 HTML，按 segment 逐字绘制
        var textContent = el.content || '';
        var segments = parseHtmlToSegments(textContent, el);
        var padX = 8, padY = 8;
        drawSegments(ctx, segments, el, lx + padX, ly + padY, el.w - padX*2, el.h - padY*2);
        ctx.restore();
        cb();
    }
    function drawBubbleShape(ctx, el, x, y) {
        ctx.save();
        ctx.fillStyle = el.fill || '#fff';
        ctx.strokeStyle = el.stroke || '#000';
        ctx.lineWidth = el.strokeWidth || 2;
        var w = el.w, h = el.h;
        var sw = el.strokeWidth || 2;
        var r = 0;
        switch (el.shape) {
            case 'round': r = 16; break;
            case 'boom': drawBoomShape(ctx, x, y, w, h); ctx.fill(); ctx.stroke(); ctx.restore(); return;
            case 'tail-bl': drawTailBLShape(ctx, x, y, w, h, r=16); ctx.fill(); ctx.stroke(); ctx.restore(); return;
            case 'square': r = 4; break;
            case 'ellipse':
                ctx.beginPath();
                ctx.ellipse(x+w/2, y+h/2, w/2 - sw, h/2 - sw, 0, 0, Math.PI*2);
                ctx.fill(); ctx.stroke(); ctx.restore(); return;
            default: r = 16;
        }
        roundRect(ctx, x+sw, y+sw, w-sw*2, h-sw*2, r);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }
    function roundRect(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x+r, y);
        ctx.lineTo(x+w-r, y);
        ctx.quadraticCurveTo(x+w, y, x+w, y+r);
        ctx.lineTo(x+w, y+h-r);
        ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
        ctx.lineTo(x+r, y+h);
        ctx.quadraticCurveTo(x, y+h, x, y+h-r);
        ctx.lineTo(x, y+r);
        ctx.quadraticCurveTo(x, y, x+r, y);
        ctx.closePath();
    }
    function drawBoomShape(ctx, x, y, w, h) {
        // 简化版锯齿：用多边形近似
        var pts = 16;
        ctx.beginPath();
        for (var i = 0; i < pts*2; i++) {
            var ang = (i / (pts*2)) * Math.PI*2 - Math.PI/2;
            var rad = (i % 2 === 0) ? (Math.min(w,h)/2 - 2) : (Math.min(w,h)/2 - 10);
            var cx = x + w/2 + Math.cos(ang) * (rad * w / Math.min(w,h));
            var cy = y + h/2 + Math.sin(ang) * (rad * h / Math.min(w,h));
            if (i===0) ctx.moveTo(cx,cy); else ctx.lineTo(cx,cy);
        }
        ctx.closePath();
    }
    function drawTailBLShape(ctx, x, y, w, h, r) {
        ctx.beginPath();
        ctx.moveTo(x+r, y);
        ctx.lineTo(x+w-r, y);
        ctx.quadraticCurveTo(x+w, y, x+w, y+r);
        ctx.lineTo(x+w, y+h-r);
        ctx.quadraticCurveTo(x+w, y+h, x+w-r, y+h);
        ctx.lineTo(x + w*0.25, y+h);
        ctx.lineTo(x + w*0.15, y+h+16);
        ctx.lineTo(x + w*0.1, y+h);
        ctx.lineTo(x+r, y+h);
        ctx.quadraticCurveTo(x, y+h, x, y+h-r);
        ctx.lineTo(x, y+r);
        ctx.quadraticCurveTo(x, y, x+r, y);
        ctx.closePath();
    }

    function parseHtmlToSegments(html, el) {
        // 将气泡 HTML 解析为 segment 数组：{text, style:{fontFamily,fontSize,fontWeight,fontStyle,color,textDecoration}}
        var segments = [];
        var defaultStyle = {
            fontFamily: el.fontFamily || '',
            fontSize: el.fontSize || 16,
            fontWeight: el.fontWeight || 400,
            fontStyle: el.fontStyle || 'normal',
            color: el.color || '#000',
            textDecoration: el.textDecoration || 'none'
        };
        function walk(node, style) {
            if (!node) return;
            if (node.nodeType === 3) {
                var txt = node.nodeValue || '';
                if (txt) segments.push({ text: txt, style: Object.assign({}, style) });
                return;
            }
            if (node.nodeType !== 1) return;
            var s = Object.assign({}, style);
            var st = node.getAttribute && node.getAttribute('style');
            if (st) {
                var parts = st.split(';');
                parts.forEach(function(p) {
                    var idx = p.indexOf(':');
                    if (idx <= 0) return;
                    var k = p.slice(0,idx).trim().toLowerCase();
                    var v = p.slice(idx+1).trim();
                    if (k === 'font-family') s.fontFamily = v;
                    if (k === 'font-size') s.fontSize = parseFloat(v) || s.fontSize;
                    if (k === 'font-weight') s.fontWeight = parseInt(v,10) || (v==='bold'?700:400);
                    if (k === 'font-style') s.fontStyle = v;
                    if (k === 'color') s.color = v;
                    if (k === 'text-decoration') s.textDecoration = v;
                });
            }
            if (node.tagName === 'B' || node.tagName === 'STRONG') s.fontWeight = 700;
            if (node.tagName === 'I' || node.tagName === 'EM') s.fontStyle = 'italic';
            if (node.tagName === 'U') s.textDecoration = 'underline';
            if (node.tagName === 'BR') { segments.push({ text:'\n', style: s }); return; }
            var child = node.firstChild;
            while (child) { walk(child, s); child = child.nextSibling; }
        }
        var host = document.createElement('div');
        host.innerHTML = html || '';
        walk(host, defaultStyle);
        return segments;
    }
    function drawSegments(ctx, segments, el, x, y, w, h) {
        var textAlign = el.textAlign || 'left';
        var lineHeight = (el.lineHeight || 1.5);
        var lines = [];
        var current = [];
        segments.forEach(function(seg) {
            var chars = seg.text.split('');
            chars.forEach(function(ch) {
                if (ch === '\n') {
                    lines.push(current);
                    current = [];
                    return;
                }
                var st = seg.style;
                var fontCss = buildFontCss(st);
                ctx.font = fontCss;
                var ww = ctx.measureText(ch).width;
                current.push({ ch: ch, style: st, w: ww });
            });
        });
        if (current.length) lines.push(current);

        // 行折行：按最大宽度 w
        var wrapped = [];
        lines.forEach(function(line) {
            var cur = [], curW = 0;
            line.forEach(function(c) {
                if (curW + c.w > w && cur.length) {
                    wrapped.push(cur);
                    cur = [];
                    curW = 0;
                }
                cur.push(c);
                curW += c.w;
            });
            wrapped.push(cur);
        });

        // 渲染
        var cy = y;
        var rowGap = 0;
        wrapped.forEach(function(line) {
            var maxSize = 0;
            line.forEach(function(c){ if (c.style.fontSize > maxSize) maxSize = c.style.fontSize; });
            var lineH = maxSize * lineHeight;
            if (cy + maxSize > y + h) return;
            var totalW = line.reduce(function(a,b){ return a+b.w; }, 0);
            var cx = x;
            if (textAlign === 'center') cx = x + (w - totalW)/2;
            else if (textAlign === 'right') cx = x + (w - totalW);
            line.forEach(function(c) {
                var st = c.style;
                ctx.font = buildFontCss(st);
                ctx.fillStyle = st.color;
                var baselineY = cy + maxSize;
                if (st.textDecoration === 'underline') {
                    ctx.save();
                    ctx.strokeStyle = st.color;
                    ctx.lineWidth = Math.max(1, maxSize * 0.06);
                    ctx.beginPath();
                    ctx.moveTo(cx, baselineY + 1);
                    ctx.lineTo(cx + c.w, baselineY + 1);
                    ctx.stroke();
                    ctx.restore();
                }
                ctx.textBaseline = 'alphabetic';
                ctx.fillText(c.ch, cx, baselineY);
                cx += c.w;
            });
            cy += lineH;
        });
    }
    function buildFontCss(st) {
        var parts = [];
        if (st.fontStyle && st.fontStyle !== 'normal') parts.push(st.fontStyle);
        var w = parseInt(st.fontWeight,10) || 400;
        if (w >= 600) parts.push('bold');
        var sz = st.fontSize || 16;
        parts.push(sz + 'px');
        var fam = st.fontFamily || 'sans-serif';
        if (fam) parts.push(fam);
        else parts.push('sans-serif');
        return parts.join(' ');
    }

    /* 纯小说模式 */
    var Prose = {};
    Prose.current = function() { return State.chapters[State.currentChapterIdx]; };

    function renderChaptersList() {
        var list = $('chaptersList');
        list.innerHTML = '';
        State.chapters.forEach(function(ch, i) {
            var item = document.createElement('div');
            item.className = 'chapter-item' + (i === State.currentChapterIdx ? ' active' : '') + (ch.hidden ? ' hidden-ch' : '');
            item.draggable = true;
            item.dataset.idx = i;
            item.innerHTML =
                '<div class="chapter-handle" title="拖拽排序"><span></span><span></span><span></span></div>' +
                '<div class="chapter-info">' +
                '<div class="chapter-title">' + escapeHtml(ch.title) + '</div>' +
                '<div class="chapter-meta"><span class="chapter-index">#' + (i+1) + '</span><span>' + (ch.wordCount||0) + ' 字 · ' + (ch.imageCount||0) + ' 图</span></div>' +
                '</div>';
            item.addEventListener('click', function() {
                Prose.saveContentSnapshot();
                State.currentChapterIdx = i;
                renderChaptersList();
                renderProseEditor();
                updateProseSwitches();
            });
            // 重命名
            item.querySelector('.chapter-title').addEventListener('dblclick', function(e) {
                e.stopPropagation();
                var cur = ch.title;
                var nv = prompt('重命名章节', cur);
                if (nv && nv.trim() && nv.trim() !== cur) {
                    ch.title = nv.trim();
                    Prose.pushHistory();
                    renderChaptersList();
                    markDirty();
                }
            });
            // 长按菜单（简化：右键）
            item.addEventListener('contextmenu', function(e) {
                e.preventDefault();
                var opt = prompt('操作：\n1=重命名  2=复制  3=删除  4=上移  5=下移  （输入数字）', '');
                if (opt === '1') {
                    var t = prompt('章节标题：', ch.title);
                    if (t && t.trim()) { ch.title = t.trim(); renderChaptersList(); markDirty(); }
                } else if (opt === '2') {
                    Prose.pushHistory();
                    var cp = deepClone(ch);
                    cp.id = uid('ch');
                    cp.title = ch.title + ' 副本';
                    State.chapters.splice(i+1, 0, cp);
                    renderChaptersList();
                    markDirty();
                } else if (opt === '3') {
                    if (State.chapters.length <= 1) { toast('至少保留一章', 'error'); return; }
                    if (confirm('确定删除该章节？')) {
                        Prose.pushHistory();
                        State.chapters.splice(i, 1);
                        if (State.currentChapterIdx >= State.chapters.length) State.currentChapterIdx = State.chapters.length - 1;
                        renderChaptersList();
                        renderProseEditor();
                        markDirty();
                    }
                } else if (opt === '4' || opt === '5') {
                    var to = i + (opt === '4' ? -1 : 1);
                    if (to < 0 || to >= State.chapters.length) return;
                    Prose.pushHistory();
                    var mv = State.chapters.splice(i,1)[0];
                    State.chapters.splice(to,0,mv);
                    State.currentChapterIdx = to;
                    renderChaptersList();
                    markDirty();
                }
            });
            // 拖拽排序
            item.addEventListener('dragstart', function(e) {
                this.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(i));
            });
            item.addEventListener('dragend', function() { this.classList.remove('dragging'); });
            item.addEventListener('dragover', function(e) { e.preventDefault(); this.classList.add('drag-over'); });
            item.addEventListener('dragleave', function() { this.classList.remove('drag-over'); });
            item.addEventListener('drop', function(e) {
                e.preventDefault();
                this.classList.remove('drag-over');
                var from = parseInt(e.dataTransfer.getData('text/plain'),10);
                var to = parseInt(this.dataset.idx,10);
                if (isNaN(from) || isNaN(to) || from === to) return;
                Prose.pushHistory();
                var mv = State.chapters.splice(from,1)[0];
                State.chapters.splice(to,0,mv);
                State.currentChapterIdx = to;
                renderChaptersList();
                renderProseEditor();
                markDirty();
            });
            list.appendChild(item);
        });
    }
    function initProseChapterActions() {
        $('addChapterBtn').addEventListener('click', function() {
            Prose.pushHistory();
            var n = State.chapters.length + 1;
            var ch = newProseChapter(n);
            State.chapters.push(ch);
            State.currentChapterIdx = State.chapters.length - 1;
            renderChaptersList();
            renderProseEditor();
            markDirty();
        });
    }

    function renderProseEditor() {
        var ch = Prose.current();
        var ed = $('proseEditor');
        ProseHistory.stack = [];
        ProseHistory.idx = -1;
        Prose._lastSnapshot = null;
        ed.innerHTML = ch ? (ch.contentHtml || '') : '';
        ed.setAttribute('data-placeholder', '在这里开始写作 ' + (ch ? ch.title : '章节') + '...');
        updateProseCounts();
        updateProseSwitches();
    }
    function updateProseCounts() {
        var ch = Prose.current();
        if (!ch) return;
        var html = ch.contentHtml || '';
        var host = document.createElement('div');
        host.innerHTML = html;
        var txt = host.innerText || host.textContent || '';
        ch.wordCount = txt.length;
        ch.imageCount = host.querySelectorAll('img').length;
    }
    function updateProseSwitches() {
        var ch = Prose.current();
        if (!ch) return;
        var sw = $('chapterHiddenSwitch');
        if (ch.hidden) sw.classList.add('on'); else sw.classList.remove('on');
        $('proseOnlySwitch').style.display = '';
    }

    /* 富文本工具栏命令 */
    function initProseToolbar() {
        $$('#proseToolbar [data-cmd]').forEach(function(btn) {
            btn.addEventListener('mousedown', function(e){ e.preventDefault(); });
            btn.addEventListener('click', function() {
                var cmd = this.dataset.cmd;
                var val = this.dataset.value || null;
                if (cmd === 'formatBlock') val = (this.dataset.value || 'p');
                document.execCommand(cmd, false, val);
                syncProseContent(true);
                updateToolbarState();
            });
        });
        $('formatBlock').addEventListener('change', function() {
            var v = this.value;
            document.execCommand('formatBlock', false, v);
            syncProseContent(true);
        });
        $('fontFamily').addEventListener('change', function() {
            var v = this.value;
            if (v) document.execCommand('fontName', false, v);
            else document.execCommand('removeFormat', false, null);
            syncProseContent(true);
        });
        $('fontSize').addEventListener('change', function() {
            applyFontSize(this.value);
        });
        $('textColor').addEventListener('input', function() {
            document.execCommand('foreColor', false, this.value);
            syncProseContent(true);
        });
        $('bgColor').addEventListener('input', function() {
            document.execCommand('hiliteColor', false, this.value);
            syncProseContent(true);
        });
        $('insertImgBtn').addEventListener('click', function() { $('proseImgInput').click(); });
        $('proseImgInput').addEventListener('change', function() {
            var f = this.files && this.files[0];
            if (!f) return;
            FanAuth.requireLogin(function(user) {
                uploadProseImage(f, user);
            });
            this.value = '';
        });
        $('proseUndoBtn').addEventListener('click', function(e){ e.preventDefault(); Prose.undo(); });
        $('proseRedoBtn').addEventListener('click', function(e){ e.preventDefault(); Prose.redo(); });
        $('previewBtn').addEventListener('click', openPreview);
        $('previewCloseBtn').addEventListener('click', closePreview);

        // 键盘快捷键
        $('proseEditor').addEventListener('keydown', function(e) {
            if ((e.ctrlKey||e.metaKey) && e.key.toLowerCase()==='z' && !e.shiftKey) {
                e.preventDefault(); Prose.undo();
            }
            if ((e.ctrlKey||e.metaKey) && ((e.key.toLowerCase()==='z' && e.shiftKey) || e.key.toLowerCase()==='y')) {
                e.preventDefault(); Prose.redo();
            }
        });
    }
    function applyFontSize(sizePx) {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
        var range = sel.getRangeAt(0);
        var span = document.createElement('span');
        span.style.fontSize = sizePx;
        try {
            var contents = range.extractContents();
            span.appendChild(contents);
            range.insertNode(span);
            sel.removeAllRanges();
            var r = document.createRange();
            r.selectNodeContents(span);
            sel.addRange(r);
        } catch(e) {}
        syncProseContent(true);
    }
    function uploadProseImage(file, user) {
        var fd = new FormData();
        fd.append('file', file);
        if (user) fd.append('userId', user.id);
        if (State.workId) fd.append('workId', State.workId);
        var toastId = toast('图片上传中...', 'info');
        fetch('/api/fan/upload', { method: 'POST', body: fd })
            .then(function(r){ try { return r.json(); } catch(e){ return null; } })
            .then(function(res) {
                if (res && res.success && res.url) {
                    var img = '<img src="' + res.url + '" style="max-width:100%;" />';
                    document.execCommand('insertHTML', false, img);
                    syncProseContent(true);
                    toast('图片插入成功', 'success');
                } else {
                    toast('上传失败：' + (res && (res.message||res.error) ? (res.message||res.error) : '未知错误'), 'error');
                }
            })
            .catch(function() {
                toast('上传失败：网络错误', 'error');
            });
    }

    /* Word 导入（小说模式） */
    function importDocx(file) {
        var fd = new FormData();
        fd.append('file', file);
        toast('Word 导入中...', 'info');
        fetch('/api/fan/import-docx', { method: 'POST', body: fd })
            .then(function(r){ try { return r.json(); } catch(e){ return null; } })
            .then(function(res) {
                if (res && res.success && res.html) {
                    var ch = Prose.current();
                    if (!ch) { toast('请先创建章节再导入', 'error'); return; }
                    Prose.pushHistory();
                    var oldHtml = ch.contentHtml || '';
                    var hasContent = !!oldHtml.replace(/<[^>]*>/g, '').trim();
                    ch.contentHtml = hasContent
                        ? oldHtml + '<hr style="border:none;border-top:1px dashed var(--fan-divider);margin:24px 0;">' + res.html
                        : res.html;
                    // 章节标题为默认"第N章"时自动替换为文档标题
                    if (/^第\d+章$/.test(ch.title || '')) ch.title = res.title || ch.title;
                    ch.updatedAt = Date.now();
                    if (State.mode === 'prose') $('proseEditor').innerHTML = ch.contentHtml;
                    updateProseCounts();
                    Prose.pushHistory();
                    markDirty();
                    renderChaptersList();
                    toast('Word 导入成功' + (res.title ? '：《' + res.title + '》' : ''), 'success');
                } else {
                    toast('导入失败：' + (res && (res.message || res.error) ? (res.message || res.error) : '未知错误'), 'error');
                }
            })
            .catch(function() { toast('导入失败：网络错误', 'error'); });
    }

    /* 附件上传（PPT / PDF / Word） */
    function uploadAttachment(file) {
        function doUpload() {
            var fd = new FormData();
            fd.append('file', file);
            var user = FanAuth.getUser();
            if (user) fd.append('userId', user.id);
            toast('附件上传中...', 'info');
            fetch('/api/fan/works/' + State.workId + '/attachment', { method: 'POST', body: fd })
                .then(function(r){ try { return r.json(); } catch(e){ return null; } })
                .then(function(res) {
                    if (res && res.success && res.attachment) {
                        State.attachment = res.attachment;
                        markDirty();
                        updateAttachmentUI();
                        toast('附件上传成功，发布后可在站内在线阅读', 'success');
                    } else {
                        toast('上传失败：' + (res && (res.message || res.error) ? (res.message || res.error) : '未知错误'), 'error');
                    }
                })
                .catch(function() { toast('上传失败：网络错误', 'error'); });
        }
        if (!State.workId) {
            // 尚无作品 id，先创建作品再上传
            toast('正在创建作品，请稍候...', 'info');
            doSave(false, function(id) {
                if (!id) { toast('作品创建失败，无法上传附件', 'error'); return; }
                doUpload();
            });
        } else {
            doUpload();
        }
    }

    function updateAttachmentUI() {
        var att = State.attachment;
        var pptBtn = $('uploadPptBtn');
        var pdfBtn = $('uploadPdfBtn');
        if (pptBtn) pptBtn.classList.toggle('active', !!(att && att.type === 'pptx'));
        if (pdfBtn) pdfBtn.classList.toggle('active', !!(att && att.type === 'pdf'));
        var st = $('attachmentStatus');
        if (st) {
            if (att) {
                var typeName = att.type === 'pptx' ? 'PPT' : att.type === 'pdf' ? 'PDF' : 'Word';
                st.innerHTML = '已附加 ' + typeName + ' 文档<span class="att-status-rm" title="移除附件">×</span>';
                st.style.display = 'inline-flex';
                var rm = st.querySelector('.att-status-rm');
                if (rm) rm.addEventListener('click', function(e) {
                    e.stopPropagation();
                    State.attachment = null;
                    updateAttachmentUI();
                    markDirty();
                    toast('已移除附件标记，保存后生效', 'info');
                });
            } else {
                st.style.display = 'none';
            }
        }
    }

    function initDocImport() {
        var docxBtn = $('importDocxBtn');
        var docxInput = $('docxFileInput');
        if (docxBtn && docxInput) {
            docxBtn.addEventListener('click', function() { docxInput.click(); });
            docxInput.addEventListener('change', function() {
                var f = this.files && this.files[0];
                this.value = '';
                if (!f) return;
                FanAuth.requireLogin(function() { importDocx(f); });
            });
        }
        var attInput = $('attachmentFileInput');
        var pptBtn = $('uploadPptBtn');
        var pdfBtn = $('uploadPdfBtn');
        if (attInput && (pptBtn || pdfBtn)) {
            if (pptBtn) pptBtn.addEventListener('click', function() { attInput.click(); });
            if (pdfBtn) pdfBtn.addEventListener('click', function() { attInput.click(); });
            attInput.addEventListener('change', function() {
                var f = this.files && this.files[0];
                this.value = '';
                if (!f) return;
                FanAuth.requireLogin(function() { uploadAttachment(f); });
            });
        }
    }

    function syncProseContent(pushHistory) {
        var ch = Prose.current();
        var ed = $('proseEditor');
        if (!ch) return;
        ch.contentHtml = ed.innerHTML;
        ch.updatedAt = Date.now();
        updateProseCounts();
        if (pushHistory) Prose.pushHistory();
        else markDirty();
    }

    /* 富文本历史（30步） */
    Prose._lastSnapshot = null;
    Prose.pushHistory = function() {
        var ch = Prose.current();
        if (!ch) return;
        var snap = ch.contentHtml;
        if (snap === Prose._lastSnapshot) return;
        Prose._lastSnapshot = snap;
        ProseHistory.stack = ProseHistory.stack.slice(0, ProseHistory.idx + 1);
        ProseHistory.stack.push(snap);
        if (ProseHistory.stack.length > ProseHistory.max) ProseHistory.stack.shift();
        ProseHistory.idx = ProseHistory.stack.length - 1;
    };
    Prose.undo = function() {
        if (ProseHistory.idx <= 0) return;
        ProseHistory.idx--;
        var snap = ProseHistory.stack[ProseHistory.idx];
        Prose._lastSnapshot = snap;
        var ch = Prose.current(); if (ch) ch.contentHtml = snap;
        $('proseEditor').innerHTML = snap || '';
        updateProseCounts();
        markDirty();
    };
    Prose.redo = function() {
        if (ProseHistory.idx >= ProseHistory.stack.length - 1) return;
        ProseHistory.idx++;
        var snap = ProseHistory.stack[ProseHistory.idx];
        Prose._lastSnapshot = snap;
        var ch = Prose.current(); if (ch) ch.contentHtml = snap;
        $('proseEditor').innerHTML = snap || '';
        updateProseCounts();
        markDirty();
    };
    Prose.saveContentSnapshot = function() { syncProseContent(true); };

    function initProseEditorEvents() {
        var ed = $('proseEditor');
        var historyTimer = null;
        ed.addEventListener('input', function() {
            syncProseContent(false);
            if (historyTimer) clearTimeout(historyTimer);
            historyTimer = setTimeout(function() { syncProseContent(true); }, 500);
        });
        // 点击图片 -> 选中 + 尺寸面板
        ed.addEventListener('click', function(e) {
            if (e.target.tagName === 'IMG') {
                $$('.prose-editor img.selected').forEach(function(i){ i.classList.remove('selected'); });
                e.target.classList.add('selected');
                showImgSizeControls(e.target);
            } else {
                $$('.prose-editor img.selected').forEach(function(i){ i.classList.remove('selected'); });
                $('imgSizeControls').style.display = 'none';
            }
        });
        // 自动保存
        var autosave = debounce(function() {
            saveDraftLocal();
            dirty = false;
        }, 1000);
        ed.addEventListener('input', function() { markDirty(); autosave(); });
    }
    function showImgSizeControls(img) {
        var ctl = $('imgSizeControls');
        ctl.style.display = 'flex';
        var rect = img.getBoundingClientRect();
        ctl.style.left = (rect.left + rect.width/2 - ctl.offsetWidth/2) + 'px';
        ctl.style.top = (rect.top - 42) + 'px';
        ctl.querySelectorAll('button').forEach(function(b) {
            b.onclick = function() {
                var s = parseFloat(this.dataset.size) || 1;
                if (s === 1) { img.style.width = '100%'; img.style.height = 'auto'; }
                else { img.style.width = (s*100) + '%'; img.style.height = 'auto'; img.style.display = 'block';
                    if (s < 1) { img.style.marginLeft = 'auto'; img.style.marginRight = 'auto'; } }
                syncProseContent(true);
            };
        });
    }

    function updateToolbarState() {
        try {
            $$('#proseToolbar [data-cmd]').forEach(function(b) {
                var cmd = b.dataset.cmd;
                var st = false;
                try { st = document.queryCommandState(cmd); } catch(e) {}
                b.classList.toggle('active', !!st);
            });
        } catch(e) {}
    }

    /* 预览模式 */
    function openPreview() {
        if (State.mode !== 'prose') { toast('预览仅小说模式可用', 'info'); return; }
        // 保存当前
        syncProseContent(false);
        $('previewTitle').textContent = State.title || '作品预览';
        var list = $('previewChapterList');
        list.innerHTML = '';
        State.chapters.forEach(function(ch, i) {
            if (ch.hidden) return;
            var it = document.createElement('div');
            it.className = 'preview-chapter-item' + (i === State.currentChapterIdx ? ' active' : '');
            it.textContent = ch.title;
            it.addEventListener('click', function() {
                list.querySelectorAll('.preview-chapter-item').forEach(function(x){x.classList.toggle('active', x===it);});
                renderPreviewContent(ch);
            });
            list.appendChild(it);
        });
        var cur = State.chapters[State.currentChapterIdx];
        if (cur) renderPreviewContent(cur);
        $('previewOverlay').classList.add('active');
    }
    function renderPreviewContent(ch) {
        var pc = $('previewContent');
        pc.innerHTML = '<h1 style="text-align:center;">' + escapeHtml(ch.title) + '</h1><hr style="border:none;border-top:1px dashed var(--fan-divider);margin:24px 0;">' + (ch.contentHtml || '<p style="color:var(--fan-text-muted);text-align:center;padding:40px;">暂无内容</p>');
    }
    function closePreview() { $('previewOverlay').classList.remove('active'); }

    /* 11. 启动 */
    function init() {
        parseURL();
        // header
        if (window.FanAuth) FanAuth.initHeader($('fanUserBox'));
        initTheme();
        initTags();
        initSwitches();
        initModeTabs();
        initGlobalTabs();
        initMetaBindings();
        initSaveBtns();
        // Comic
        initPageActions();
        initComicHistory();
        initZoomPan();
        initSnapToggle();
        initComicToolbar();
        initComicRightTabs();
        initExport();
        initCharToolbar();
        // Prose
        initProseChapterActions();
        initProseToolbar();
        initProseEditorEvents();
        // Word 导入 / 附件上传
        initDocImport();
        // 载入
        loadWork();
        initAutoDraft();
        // 第一次历史快照 + 自动适配
        setTimeout(function() {
            if (State.mode === 'comic') {
                snapFit();
                Comic.pushHistory();
            } else {
                Prose.pushHistory();
            }
        }, 600);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    /* * 暴露全局（调试/外部调用） */
    window.NovelEditor = {
        State: State,
        Comic: Comic,
        Prose: Prose,
        save: doSave,
        exportImage: doExportLongImage
    };

})();
