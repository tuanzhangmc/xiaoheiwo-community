// QQ 群名片：正文里的已登记群号 / qm.qq.com 链接 → QQ 风格卡片，点击自动进群
const ChatGroupCards = {

    groups: [],
    _loaded: false,
    _loading: null,
    _pendingRoots: new Set(),
    _bound: false,
    // 后台没登记时的简易卡片资料缓存（QQ 默认头像 / 群分享页里的群名简介）
    _simpleCache: new Map(),
    _simpleLoading: new Map(),

    // 群号识别：允许「QQ群 123456789」「群号：123456789」这类前缀，正文只匹配后台登记过的群号
    _numberRe: null,

    init() {
        if (this._bound) return;
        this._bound = true;
        this.load();
        // 后台新登记/改了群名片后，已打开的页面自动同步（切回页面、聚焦、每 5 分钟）
        const refresh = () => this.refresh();
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
        window.addEventListener('focus', refresh);
        setInterval(refresh, 5 * 60 * 1000);
    },

    esc(text) {
        if (window.Utils && typeof Utils.escapeHtml === 'function') return Utils.escapeHtml(String(text == null ? '' : text));
        return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    _fetchGroups() {
        // Toy 托管在 bilibili 域下，拿不到通行证接口（跨域），直接跳过
        if (window.__CHAT_API_BASE) return Promise.resolve(this.groups);
        return fetch('/api/yaoLing/qq-groups?t=' + Date.now(), {
            credentials: 'include',
            cache: 'no-store'
        }).then(res => res.json()).then(data => {
            if (data && data.success && Array.isArray(data.groups)) {
                this.groups = data.groups;
                this._buildNumberRe();
            }
            return this.groups;
        });
    },

    load() {
        if (this._loaded) return Promise.resolve(this.groups);
        if (this._loading) return this._loading;
        this._loading = this._fetchGroups().then(groups => {
            this._loaded = true;
            this._loading = null;
            this._lastRefresh = Date.now();
            // 加载完成前渲染过的区域补一遍
            const roots = Array.from(this._pendingRoots);
            this._pendingRoots.clear();
            roots.forEach(root => this.decorate(root));
            return groups;
        }).catch(() => {
            this._loading = null;
            this._loaded = true;
            return this.groups;
        });
        return this._loading;
    },

    // 重新拉群列表，并把页面上已有的正文重扫一遍
    refresh() {
        const now = Date.now();
        if (now - (this._lastRefresh || 0) < 30000) return;
        this._lastRefresh = now;
        this._fetchGroups().then(() => {
            this._loaded = true;
            this.redraw();
        }).catch(() => {});
    },

    redraw() {
        const sel = '.message-text, .forum-thread-content, #forumPostsList, .forum-post-content';
        document.querySelectorAll(sel).forEach(el => this.decorate(el));
    },

    _buildNumberRe() {
        const nums = this.groups.filter(g => g.enabled !== false).map(g => g.number).filter(Boolean);
        if (!nums.length) {
            this._numberRe = null;
            return;
        }
        // 长的放前面，避免短号先命中长号的一部分
        nums.sort((a, b) => b.length - a.length);
        const alt = nums.map(n => n.replace(/\D/g, '')).join('|');
        this._numberRe = new RegExp(
            '(^|[^0-9A-Za-z])' +
            '(?:(?:QQ群号|QQ群|qq群号|qq群|群号|Q群)\\s*[:：]?\\s*)?' +
            '(' + alt + ')' +
            '(?![0-9A-Za-z])',
            'g'
        );
    },

    findByNumber(number) {
        const n = String(number || '').replace(/\D/g, '');
        return this.groups.find(g => g.number === n) || null;
    },

    // 从 qm.qq.com 分享链接反查群名片：优先 k 参数与后台登记链接一致，其次链接里带群号
    findByLink(url) {
        const link = String(url || '');
        if (!link) return null;
        const kOf = (u) => {
            const m = u.match(/[?&]k=([^&#]+)/);
            return m ? m[1] : '';
        };
        const k = kOf(link);
        if (k) {
            const hit = this.groups.find(g => g.shareUrl && kOf(g.shareUrl) === k);
            if (hit) return hit;
        }
        const num = link.match(/(?:uin|group_code|gc)=(\d{5,12})/);
        if (num) {
            const hit = this.findByNumber(num[1]);
            if (hit) return hit;
        }
        return null;
    },

    // 容器渲染完后调用：把文本里的群号/群链接换成卡片
    decorate(root) {
        if (!root || !document.createTreeWalker) return;
        if (!this._loaded) {
            this._pendingRoots.add(root);
            this.load();
            return;
        }
        if (!this._numberRe && !this.groups.length) return;

        const nodes = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let node = walker.nextNode();
        while (node) {
            const text = node.nodeValue || '';
            const hitNumber = this._numberRe && new RegExp(this._numberRe.source).test(text);
            // 未登记的「QQ群 123456789」「QQ 123456789」也要进扫描
            const hitPlain = /(?:QQ群号|QQ群|qq群号|qq群|QQ号|QQ|qq号|qq|群号|Q群)\s*[:：]?\s*\d{5,12}/i.test(text);
            if (text && (hitNumber || hitPlain || /qm\.qq\.com/i.test(text))) {
                const parent = node.parentElement;
                if (parent && !parent.closest('.chat-qq-card, a, script, style, textarea, [contenteditable="true"]')) {
                    nodes.push(node);
                }
            }
            node = walker.nextNode();
        }
        nodes.forEach(n => this._splitNode(n));
    },

    _collectMatches(text) {
        const matches = [];
        const overlaps = (s, e) => matches.some(it => s < it.end && e > it.start);
        let m;
        // 1) qm.qq.com 分享链接：后台登记过的用完整卡片，没登记的用简易卡片
        const linkRe = /https?:\/\/qm\.qq\.com\/[^\s<>"'）)】]+/gi;
        while ((m = linkRe.exec(text)) !== null) {
            const start = m.index;
            const end = m.index + m[0].length;
            const group = this.findByLink(m[0]) || this.buildSimpleGroup('', m[0]);
            matches.push({ start: start, end: end, group: group });
        }
        // 2) 后台登记过的群号（可带「QQ群 / 群号：」前缀）
        if (this._numberRe) {
            const numRe = new RegExp(this._numberRe.source, 'g');
            while ((m = numRe.exec(text)) !== null) {
                const group = this.findByNumber(m[2]);
                if (!group) continue;
                const start = m.index + m[1].length;
                const end = m.index + m[0].length;
                if (!overlaps(start, end)) matches.push({ start: start, end: end, group: group });
            }
        }
        // 3) 没登记、但消息里明确写了「QQ群 / 群号 / QQ 123456789」→ 简易卡片（裸数字不处理，避免误伤）
        const plainRe = /(?:QQ群号|QQ群|qq群号|qq群|QQ号|QQ|qq号|qq|群号|Q群)\s*[:：]?\s*(\d{5,12})(?![0-9A-Za-z])/g;
        while ((m = plainRe.exec(text)) !== null) {
            if (this.findByNumber(m[1])) continue;
            const end = m.index + m[0].length;
            if (overlaps(m.index, end)) continue;
            matches.push({ start: m.index, end: end, group: this.buildSimpleGroup(m[1], '') });
        }
        if (!matches.length) return matches;
        matches.sort((a, b) => a.start - b.start);
        // 去掉重叠区间
        const out = [];
        let lastEnd = -1;
        for (const it of matches) {
            if (it.start < lastEnd) continue;
            out.push(it);
            lastEnd = it.end;
        }
        return out;
    },

    _splitNode(node) {
        const text = node.nodeValue || '';
        const matches = this._collectMatches(text);
        if (!matches.length || !node.parentNode) return;
        const frag = document.createDocumentFragment();
        let cursor = 0;
        matches.forEach(mt => {
            if (mt.start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, mt.start)));
            frag.appendChild(this.createCard(mt.group));
            cursor = mt.end;
        });
        if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
        node.parentNode.replaceChild(frag, node);
    },

    // 后台没登记时用的简易群名片：只有群号 / 群链接
    buildSimpleGroup(number, shareUrl) {
        const n = String(number || '').replace(/\D/g, '').slice(0, 12);
        return {
            number: n,
            shareUrl: shareUrl || '',
            simple: true,
            name: '',
            desc: '',
            avatar: n ? ('https://p.qlogo.cn/gh/' + n + '/' + n + '/100') : ''
        };
    },

    // 简易卡片补资料：QQ 默认群头像 + 群分享页里的群名/简介
    resolveSimple(group, card) {
        if (!group || !group.shareUrl || !card) return;
        const key = group.shareUrl;
        const apply = (info) => {
            if (!info) return;
            if (info.number && !group.number) group.number = info.number;
            if (info.name) group.name = info.name;
            if (info.desc) group.desc = info.desc;
            if (info.avatar) group.avatar = info.avatar;
            if (!card.isConnected) return;
            if (group.number) card.dataset.qq = group.number;
            const nameEl = card.querySelector('.chat-qq-card-name');
            if (nameEl && info.name) nameEl.textContent = info.name;
            const descEl = card.querySelector('.chat-qq-card-desc');
            if (descEl && info.desc) descEl.textContent = info.desc;
            const numEl = card.querySelector('.chat-qq-card-num');
            if (numEl && group.number) numEl.textContent = 'QQ ' + group.number;
            const holder = card.querySelector('.chat-qq-card-avatar');
            if (holder && info.avatar && holder.tagName !== 'IMG') {
                const img = document.createElement('img');
                img.className = 'chat-qq-card-avatar';
                img.src = info.avatar;
                img.alt = '';
                img.loading = 'lazy';
                img.onerror = () => { img.style.display = 'none'; };
                holder.parentNode.replaceChild(img, holder);
            } else if (holder && info.avatar) {
                holder.src = info.avatar;
            }
        };
        if (this._simpleCache.has(key)) {
            apply(this._simpleCache.get(key));
            return;
        }
        let task = this._simpleLoading.get(key);
        if (!task) {
            const qs = new URLSearchParams();
            if (group.number) qs.set('number', group.number);
            qs.set('url', group.shareUrl);
            task = fetch('/api/yaoLing/qq-group-info?' + qs.toString(), {
                credentials: 'include',
                cache: 'no-store'
            }).then(r => r.json()).then(data => {
                const info = (data && data.success && data.info) ? data.info : null;
                this._simpleCache.set(key, info);
                return info;
            }).catch(() => {
                this._simpleCache.set(key, null);
                return null;
            }).then(info => {
                this._simpleLoading.delete(key);
                return info;
            });
            this._simpleLoading.set(key, task);
        }
        task.then(apply);
    },

    // 按 QQ 群分享卡片的样式生成：圆头像 + 群名 + 认证勾 + 绿色群号 + 标签 + 描述 + 右上角外链箭头
    // 后台没登记的群只显示 QQ 默认的群头像 + 群名 + 简介（简易卡片）
    createCard(group) {
        const isSimple = !!group.simple;
        const number = group.number || '';
        const card = document.createElement('span');
        card.className = 'chat-qq-card' + (isSimple ? ' is-simple' : '');
        card.dataset.qq = number;
        card.setAttribute('role', 'link');
        card.setAttribute('tabindex', '0');
        card.title = number ? ('点击加入 QQ 群 ' + number) : '点击加入 QQ 群';

        const avatar = group.avatar
            ? `<img class="chat-qq-card-avatar" src="${this.esc(group.avatar)}" alt="" loading="lazy" onerror="this.style.display='none'">`
            : `<span class="chat-qq-card-avatar is-fallback">群</span>`;
        const tags = (group.tags || []).map(t => `<span class="chat-qq-card-tag">${this.esc(t)}</span>`).join('');
        const name = group.name || (number ? ('QQ群 ' + number) : 'QQ 群');
        const desc = group.desc || (isSimple ? (group.shareUrl ? '正在获取群资料…' : '点击加入该 QQ 群') : '');
        card.innerHTML = `
            ${avatar}
            <span class="chat-qq-card-body">
                <span class="chat-qq-card-head">
                    <span class="chat-qq-card-name">${this.esc(name)}</span>
                    ${(!isSimple && group.verified !== false) ? '<i class="fas fa-check-circle chat-qq-card-verified"></i>' : ''}
                    <i class="fas fa-external-link-alt chat-qq-card-arrow"></i>
                </span>
                ${number ? `<span class="chat-qq-card-num">QQ ${this.esc(number)}</span>` : ''}
                ${!isSimple && tags ? `<span class="chat-qq-card-tags">${tags}</span>` : ''}
                ${desc ? `<span class="chat-qq-card-desc">${this.esc(desc)}</span>` : ''}
            </span>
        `;
        const open = (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.open(group);
        };
        card.addEventListener('click', open);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') open(e);
        });
        if (isSimple && group.shareUrl) this.resolveSimple(group, card);
        return card;
    },

    // 点击：手机用 mqqapi 直接唤起 QQ 进加群页，电脑打开网页（优先后台配置的分享链接）
    open(group) {
        if (!group) return;
        const num = group.number;
        const ua = navigator.userAgent || '';
        const isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS|OpenHarmony/i.test(ua);
        if (isMobile && num) {
            const fallback = () => this.fallbackOpen(group);
            const timer = setTimeout(fallback, 2200);
            window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
            window.addEventListener('blur', () => clearTimeout(timer), { once: true });
            try {
                location.href = 'mqqapi://card/show_pslcard?src_type=internal&version=1&uin=' + encodeURIComponent(num)
                    + '&card_type=group&source=qrcode';
            } catch (e) {
                clearTimeout(timer);
                fallback();
            }
            return;
        }
        this.fallbackOpen(group);
    },

    fallbackOpen(group) {
        if (group.shareUrl) {
            window.open(group.shareUrl, '_blank', 'noopener');
            return;
        }
        const num = group.number;
        if (!num) return;
        const done = () => this.toast('群号 ' + num + ' 已复制，打开 QQ 搜索群号即可加入');
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(num).then(done).catch(() => this.toast('群号：' + num));
        } else {
            this.toast('群号：' + num);
        }
    },

    toast(msg) {
        if (window.UIManager && typeof window.UIManager.showToast === 'function') {
            window.UIManager.showToast(msg, 'info');
        } else if (window.ForumManager && typeof window.ForumManager.toast === 'function') {
            window.ForumManager.toast(msg, 'info');
        } else {
            console.log('[QQGroup]', msg);
        }
    }
};

window.ChatGroupCards = ChatGroupCards;
