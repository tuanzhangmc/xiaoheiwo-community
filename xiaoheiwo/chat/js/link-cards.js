// 聊天室链接小卡片：消息里的普通网址自动抓取 logo / 网站名 / 说明，渲染成可点击卡片
const ChatLinkCards = {

    _cache: new Map(),      // url -> info（或 null）
    _pending: new Map(),    // url -> Promise

    // 网址匹配：遇到空白、引号、中文标点就截断
    URL_RE: /https?:\/\/[^\s<>"'）)】\]，。、；：！？]+/gi,
    TRAIL_RE: /[.,;:!?，。、；：！？]+$/,

    esc(text) {
        if (window.Utils && typeof Utils.escapeHtml === 'function') return Utils.escapeHtml(String(text == null ? '' : text));
        return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    // 这些链接已有专门卡片（群名片 / 帖子 / 视频）或不是网页，交给别的模块处理
    shouldSkip(url) {
        if (!url) return true;
        if (/^https?:\/\/(?:www\.)?xiaoheiwo\.cn/i.test(url)) return true;
        if (/qm\.qq\.com/i.test(url)) return true;
        if (/bilibili\.com|b23\.tv/i.test(url)) return true;
        // 图片/音视频/压缩包/文档直链不做卡片
        if (/\.(png|jpe?g|gif|webp|svg|bmp|ico|mp4|webm|mov|mp3|wav|flac|zip|rar|7z|pdf|apk|exe)(?:[?#].*)?$/i.test(url)) return true;
        return false;
    },

    decorate(root) {
        if (!root || !document.createTreeWalker) return;
        const nodes = [];
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
        let node = walker.nextNode();
        while (node) {
            const text = node.nodeValue || '';
            if (/https?:\/\//i.test(text)) {
                const parent = node.parentElement;
                if (parent && !parent.closest('.chat-link-card, .chat-post-card, .chat-qq-card, .bili-video-card, a, script, style, textarea, [contenteditable="true"]')) {
                    nodes.push(node);
                }
            }
            node = walker.nextNode();
        }
        nodes.forEach(n => this._splitNode(n));
        this._decorateAnchors(root);
    },

    // 编辑器「插入链接」生成的是 <a> 标签，这里也换成卡片
    _decorateAnchors(root) {
        if (typeof root.querySelectorAll !== 'function') return;
        const anchors = Array.from(root.querySelectorAll('a[href]'));
        anchors.forEach(a => {
            if (a.closest('.chat-link-card, .chat-post-card, .chat-qq-card, .bili-video-card, [contenteditable="true"]')) return;
            if (a.querySelector('img, video, picture')) return;
            const href = a.getAttribute('href') || '';
            if (!/^https?:\/\//i.test(href) || this.shouldSkip(href)) return;
            const text = (a.textContent || '').trim();
            if (!text) return;
            // 长段落里的文字链接保持不变，只把链接文本本身换成卡片
            const isBareUrl = /^https?:\/\//i.test(text);
            if (!isBareUrl && text.length > 40) return;
            const card = this.createCard(href);
            if (a.parentNode) a.parentNode.replaceChild(card, a);
        });
    },

    _splitNode(node) {
        const text = node.nodeValue || '';
        const re = new RegExp(this.URL_RE.source, 'gi');
        const hits = [];
        let m;
        while ((m = re.exec(text)) !== null) {
            const url = m[0].replace(this.TRAIL_RE, '');
            if (!url || this.shouldSkip(url)) continue;
            hits.push({ start: m.index, end: m.index + url.length, url: url });
        }
        if (!hits.length || !node.parentNode) return;
        const frag = document.createDocumentFragment();
        let cursor = 0;
        hits.forEach(hit => {
            if (hit.start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, hit.start)));
            frag.appendChild(this.createCard(hit.url));
            cursor = hit.end;
        });
        if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
        node.parentNode.replaceChild(frag, node);
    },

    domainOf(url) {
        try { return new URL(url).hostname.replace(/^www\./i, ''); } catch (e) { return url; }
    },

    preview(url) {
        if (this._cache.has(url)) return Promise.resolve(this._cache.get(url));
        if (this._pending.has(url)) return this._pending.get(url);
        const task = fetch('/api/yaoLing/link-preview?url=' + encodeURIComponent(url), {
            credentials: 'include',
            cache: 'no-store'
        }).then(r => r.json()).then(data => {
            const info = (data && data.success && data.info) ? data.info : null;
            this._cache.set(url, info);
            return info;
        }).catch(() => {
            this._cache.set(url, null);
            return null;
        }).then(info => {
            this._pending.delete(url);
            return info;
        });
        this._pending.set(url, task);
        return task;
    },

    createCard(url) {
        const domain = this.domainOf(url);
        const card = document.createElement('span');
        card.className = 'chat-link-card';
        card.setAttribute('role', 'link');
        card.setAttribute('tabindex', '0');
        card.title = url;
        card.innerHTML = `
            <span class="chat-link-card-icon"><i class="fas fa-link"></i></span>
            <span class="chat-link-card-body">
                <span class="chat-link-card-title">${this.esc(domain)}</span>
                <span class="chat-link-card-desc is-loading">正在获取链接预览…</span>
                <span class="chat-link-card-foot">
                    <span class="chat-link-card-domain">${this.esc(domain)}</span>
                </span>
            </span>
        `;

        const open = (e) => {
            e.preventDefault();
            e.stopPropagation();
            window.open(url, '_blank', 'noopener,noreferrer');
        };
        card.addEventListener('click', open);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') open(e);
        });

        this.preview(url).then(info => {
            if (!info || !card.isConnected) return;
            const iconBox = card.querySelector('.chat-link-card-icon');
            const src = info.image || info.favicon || '';
            if (src && iconBox) {
                const img = document.createElement('img');
                img.className = 'chat-link-card-logo';
                img.src = src;
                img.alt = '';
                img.loading = 'lazy';
                img.onerror = () => {
                    // og:image 挂了就退回网站图标
                    if (info.favicon && img.src !== new URL(info.favicon, location.href).href) {
                        img.src = info.favicon;
                    } else {
                        img.style.display = 'none';
                    }
                };
                iconBox.innerHTML = '';
                iconBox.appendChild(img);
            }
            const titleEl = card.querySelector('.chat-link-card-title');
            if (titleEl && info.title) titleEl.textContent = info.title;
            const descEl = card.querySelector('.chat-link-card-desc');
            if (descEl) {
                descEl.textContent = info.desc || '';
                descEl.classList.remove('is-loading');
                if (!info.desc) descEl.style.display = 'none';
            }
            const footEl = card.querySelector('.chat-link-card-foot');
            if (footEl) {
                const name = info.siteName || info.domain || domain;
                footEl.innerHTML = (src && info.favicon
                    ? `<img class="chat-link-card-favicon" src="${this.esc(info.favicon)}" alt="" loading="lazy" onerror="this.style.display='none'">`
                    : '') + `<span class="chat-link-card-domain">${this.esc(name)}</span>`;
            }
        });
        return card;
    }
};

window.ChatLinkCards = ChatLinkCards;
