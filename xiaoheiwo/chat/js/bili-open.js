// B站视频卡片：点击询问「在哔哩终端打开 / 在 B 站打开」，可选记住默认，设置里可清除
const BiliVideoOpen = {

    PREF_KEY: 'xh_bili_open_mode',   // 'terminal' | 'web'
    _bound: false,
    _modal: null,

    init() {
        if (this._bound) return;
        this._bound = true;
        // 拦截所有 B站视频卡片（聊天室消息与论坛正文共用）
        document.addEventListener('click', (e) => {
            const card = e.target && e.target.closest ? e.target.closest('.bili-video-card') : null;
            if (!card) return;
            e.preventDefault();
            e.stopPropagation();
            this.handleCard(card);
        }, true);

        const clearBtn = document.getElementById('biliOpenPrefClear');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => this.clearPref());
        }
        this.updateSettingsState();
    },

    pref() {
        try { return localStorage.getItem(this.PREF_KEY) || ''; } catch (e) { return ''; }
    },

    savePref(mode) {
        try { localStorage.setItem(this.PREF_KEY, mode); } catch (e) {}
        this.updateSettingsState();
    },

    clearPref() {
        try { localStorage.removeItem(this.PREF_KEY); } catch (e) {}
        this.updateSettingsState();
        this.toast('已清除 B站视频默认打开方式，下次点击会重新询问', 'success');
    },

    updateSettingsState() {
        const el = document.getElementById('biliOpenPrefState');
        if (!el) return;
        const p = this.pref();
        el.textContent = p === 'terminal' ? '默认打开方式：哔哩终端'
            : (p === 'web' ? '默认打开方式：在 B 站打开' : '默认打开方式：未设置（每次点击都会询问）');
    },

    // 游戏内面板：CEF 内核没有 H.264/AAC 解码，站内播放必然黑屏，直接交给系统浏览器
    inGamePanel() {
        try { return /[?&#]mc=panel/.test(location.href); } catch (e) { return false; }
    },

    handleCard(card) {
        const bvid = card.dataset.bvid || '';
        const url = card.href || '';
        if (this.inGamePanel()) {
            this.toast('客户端内核不支持 B 站解码，已用浏览器打开');
            this.openWeb({ bvid: bvid, url: url });
            return;
        }
        const pref = this.pref();
        if (pref) {
            this.run(pref, { bvid: bvid, url: url });
            return;
        }
        this.showChooser({ bvid: bvid, url: url });
    },

    run(mode, ctx) {
        if (mode === 'terminal') {
            this.openTerminal(ctx);
        } else {
            this.openWeb(ctx);
        }
    },

    openWeb(ctx) {
        const url = ctx.url || (ctx.bvid ? 'https://www.bilibili.com/video/' + ctx.bvid : '');
        if (!url) return;
        window.open(url, '_blank', 'noopener,noreferrer');
    },

    isMobile() {
        try {
            if (window.PluginManager && typeof window.PluginManager.isMobile === 'boolean') return window.PluginManager.isMobile;
        } catch (e) {}
        return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
            || window.matchMedia('(max-width: 820px)').matches;
    },

    // 打开站内哔哩终端，并把 BV 号发给终端让它直接播放
    openTerminal(ctx) {
        // 手机端直接全屏小程序样式打开，支持横屏
        if (this.isMobile()) {
            this.openMobileTerminal(ctx.bvid || '');
            return;
        }
        if (typeof window.biliTerminalOpen === 'function') {
            window.biliTerminalOpen();
        } else if (!this.openCompanion()) {
            this.toast('哔哩终端暂不可用，已改为在 B 站打开');
            this.openWeb(ctx);
            return;
        }
        if (ctx.bvid) this.waitAndPlay(ctx.bvid);
    },

    // 插件脚本没加载时，直接调用插件管理器的伴侣视图打开哔哩终端
    openCompanion() {
        const pm = window.PluginManager;
        if (!pm || typeof pm.createContext !== 'function' || typeof pm.openCompanionView !== 'function') return false;
        let pluginData = null;
        try { pluginData = pm.plugins && pm.plugins.get ? pm.plugins.get('biliterminal') : null; } catch (e) {}
        const pd = pluginData || {
            id: 'biliterminal',
            name: '哔哩终端',
            ui: {},
            companion: { basePath: '/apps/biliterminal/', entry: 'index.html', health: 'index.html' },
            window: { width: 1080, height: 700 }
        };
        const pctx = pm.createContext(pd);
        let theme = 'dark';
        try {
            if (pctx.getTheme) theme = (pctx.getTheme() === 'light') ? 'light' : 'dark';
        } catch (e) {}
        pctx.openCompanionView({
            id: 'biliterminal-card',
            title: '哔哩终端',
            name: '哔哩终端',
            basePath: '/apps/biliterminal/',
            entry: 'index.html',
            health: 'index.html',
            width: 1080,
            height: 700,
            query: '?theme=' + theme
        });
        return true;
    },

    // ===== 手机端：全屏小程序样式打开哔哩终端 =====
    async openMobileTerminal(bvid) {
        if (this._mobileView) {
            this._mobileView.style.display = 'flex';
            if (bvid) this.sendToMobileFrame(bvid);
            return;
        }
        let theme = 'dark';
        try {
            theme = (document.documentElement.getAttribute('data-theme') === 'light') ? 'light' : 'dark';
        } catch (e) {}

        const view = document.createElement('div');
        view.className = 'bili-mobile-view';
        view.innerHTML = `
            <div class="bmv-bar">
                <button type="button" class="bmv-btn bmv-close" title="关闭"><i class="fas fa-chevron-left"></i></button>
                <span class="bmv-title">哔哩终端</span>
                <button type="button" class="bmv-btn bmv-rotate" title="切换横屏"><i class="fas fa-mobile-screen-button"></i><span>横屏</span></button>
            </div>
            <div class="bmv-body"><div class="bmv-loading"><i class="fas fa-circle-notch fa-spin"></i><span>正在连接哔哩终端…</span></div></div>
        `;
        document.body.appendChild(view);
        this._mobileView = view;

        view.querySelector('.bmv-close').addEventListener('click', () => this.closeMobileTerminal());
        view.querySelector('.bmv-rotate').addEventListener('click', () => this.toggleLandscape());

        // 用户在系统层退出全屏时，横屏状态也跟着复位
        this._fsHandler = () => {
            if (document.fullscreenElement) return;
            this._mobileLandscapeLocked = false;
            if (!this._mobileView) return;
            this._mobileView.classList.remove('landscape');
            const label = this._mobileView.querySelector('.bmv-rotate span');
            if (label) label.textContent = '横屏';
        };
        document.addEventListener('fullscreenchange', this._fsHandler);

        const ticket = await this.requestTicket();
        if (!this._mobileView) return;

        let query = '?theme=' + theme;
        if (ticket && ticket.uid && ticket.sig) {
            query += '&bt_uid=' + encodeURIComponent(ticket.uid)
                + '&bt_ts=' + encodeURIComponent(ticket.ts)
                + '&bt_sig=' + encodeURIComponent(ticket.sig);
        }

        const iframe = document.createElement('iframe');
        iframe.className = 'bmv-frame';
        iframe.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
        iframe.setAttribute('allowfullscreen', 'true');
        iframe.src = '/apps/biliterminal/index.html' + query;

        const body = view.querySelector('.bmv-body');
        body.innerHTML = '';
        body.appendChild(iframe);
        this._mobileFrame = iframe;

        if (bvid) {
            iframe.addEventListener('load', () => setTimeout(() => this.sendToMobileFrame(bvid), 500), { once: true });
        }
    },

    closeMobileTerminal() {
        this.unlockOrientation();
        if (this._fsHandler) {
            document.removeEventListener('fullscreenchange', this._fsHandler);
            this._fsHandler = null;
        }
        if (this._mobileView) {
            this._mobileView.remove();
            this._mobileView = null;
            this._mobileFrame = null;
        }
    },

    // 手机端全屏时切换横屏：先立即 CSS 旋转，再尝试系统横屏（成功则撤掉 CSS 旋转）
    toggleLandscape() {
        const view = this._mobileView;
        if (!view) return;
        const btn = view.querySelector('.bmv-rotate span');
        const isLandscape = view.classList.contains('landscape') || this._mobileLandscapeLocked;
        if (isLandscape) {
            view.classList.remove('landscape');
            this._mobileLandscapeLocked = false;
            this.unlockOrientation();
            if (btn) btn.textContent = '横屏';
            return;
        }
        view.classList.add('landscape');
        if (btn) btn.textContent = '竖屏';
        this.trySystemLandscape(view);
    },

    // 系统横屏锁定：成功说明屏幕真的转了，撤掉 CSS 旋转
    trySystemLandscape(view) {
        const attempt = async () => {
            try {
                if (view.requestFullscreen) await view.requestFullscreen();
                if (screen.orientation && typeof screen.orientation.lock === 'function') {
                    await screen.orientation.lock('landscape');
                    this._mobileLandscapeLocked = true;
                    view.classList.remove('landscape');
                }
            } catch (e) {
                // 不支持就保留 CSS 旋转
            }
        };
        attempt();
    },

    unlockOrientation() {
        this._mobileLandscapeLocked = false;
        try {
            if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
        } catch (e) {}
        try {
            if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
        } catch (e) {}
        if (this._mobileView) {
            this._mobileView.classList.remove('landscape');
            const btn = this._mobileView.querySelector('.bmv-rotate span');
            if (btn) btn.textContent = '横屏';
        }
    },

    // 向伴侣服务申请身份票据（与插件逻辑一致，未登录时返回 null）
    requestTicket() {
        return new Promise((resolve) => {
            const wsm = window.WebSocketManager;
            if (!wsm || typeof wsm.send !== 'function' || typeof wsm.on !== 'function') return resolve(null);
            let done = false;
            const finish = (v) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                resolve(v);
            };
            const timer = setTimeout(() => finish(null), 2500);
            wsm.on('plugin_ticket', (data) => {
                if (!data || data.plugin !== 'biliterminal') return;
                finish(data.success ? data : null);
            });
            wsm.send({ type: 'get_plugin_ticket', data: { plugin: 'biliterminal' } });
        });
    },

    sendToMobileFrame(bvid) {
        const frame = this._mobileFrame;
        if (!frame || !bvid) return;
        const send = () => {
            try {
                frame.contentWindow.postMessage({ __biliHost: true, type: 'bili:play', bvid: bvid }, location.origin);
            } catch (e) {}
        };
        send();
        setTimeout(() => {
            try {
                const doc = frame.contentDocument;
                const text = doc && doc.body ? (doc.body.innerText || '') : '';
                if (text.indexOf(bvid) === -1) send();
            } catch (e) {}
        }, 2500);
    },

    // 等终端 iframe 出现并加载完，把视频 BV 号发进去
    waitAndPlay(bvid) {
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            const frames = Array.prototype.slice.call(document.querySelectorAll('iframe'));
            const frame = frames.find(f => (f.getAttribute('src') || '').indexOf('/apps/biliterminal/') >= 0);
            if (frame) {
                clearInterval(timer);
                this.playInFrame(frame, bvid);
            } else if (tries > 40) {
                clearInterval(timer);
            }
        }, 300);
    },

    playInFrame(frame, bvid) {
        const send = () => {
            try {
                // 终端只接受带 __biliHost 标记的宿主消息
                frame.contentWindow.postMessage({ __biliHost: true, type: 'bili:play', bvid: bvid }, location.origin);
            } catch (e) {}
        };
        // 终端没跳过去时补发一次（已跳过去就不重复发，避免重新加载视频）
        const sendWithRetry = () => {
            send();
            setTimeout(() => {
                try {
                    const doc = frame.contentDocument;
                    const text = doc && doc.body ? (doc.body.innerText || '') : '';
                    if (text.indexOf(bvid) === -1) send();
                } catch (e) {}
            }, 2500);
        };
        // 已加载完直接发；还在加载则等 load 之后再发
        try {
            if (frame.contentDocument && frame.contentDocument.readyState === 'complete') {
                setTimeout(sendWithRetry, 400);
                return;
            }
        } catch (e) {}
        frame.addEventListener('load', () => setTimeout(sendWithRetry, 400), { once: true });
    },

    showChooser(ctx) {
        if (this._modal) this._modal.remove();
        const modal = document.createElement('div');
        modal.className = 'bili-open-modal';
        modal.innerHTML = `
            <div class="bili-open-box">
                <div class="bili-open-title">打开方式</div>
                <button type="button" class="bili-open-option" data-mode="terminal">
                    <i class="fas fa-tv bili-open-ico"></i>
                    <span class="bili-open-text">
                        <strong>在哔哩终端打开</strong>
                        <small>站内播放器，不跳出聊天室</small>
                    </span>
                </button>
                <button type="button" class="bili-open-option" data-mode="web">
                    <i class="fas fa-up-right-from-square bili-open-ico"></i>
                    <span class="bili-open-text">
                        <strong>在 B 站打开</strong>
                        <small>跳转 bilibili.com</small>
                    </span>
                </button>
                <label class="bili-open-remember">
                    <input type="checkbox" id="biliOpenRemember">
                    <span>设为默认，下次不再询问</span>
                </label>
                <button type="button" class="bili-open-cancel">取消</button>
            </div>
        `;
        const close = () => {
            modal.remove();
            this._modal = null;
        };
        modal.addEventListener('click', (e) => {
            if (e.target === modal) close();
        });
        modal.querySelector('.bili-open-cancel').addEventListener('click', close);
        modal.querySelectorAll('.bili-open-option').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.dataset.mode;
                const remember = modal.querySelector('#biliOpenRemember').checked;
                if (remember) this.savePref(mode);
                close();
                this.run(mode, ctx);
            });
        });
        document.body.appendChild(modal);
        this._modal = modal;
    },

    toast(msg, type) {
        if (window.UIManager && typeof window.UIManager.showToast === 'function') {
            window.UIManager.showToast(msg, type || 'info');
        } else {
            console.log('[BiliOpen]', msg);
        }
    }
};

window.BiliVideoOpen = BiliVideoOpen;
