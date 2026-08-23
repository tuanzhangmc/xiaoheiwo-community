/* 插件协议系统 */
const PLUGIN_PROTOCOL_SECRET = 'lxh-plugin-protocol-2026';
const PLUGIN_PROTOCOL_VERSION = 1;

class PluginManager {
    constructor() {
        this.plugins = new Map();
        this.loadedPlugins = new Map();
        this.pluginSettings = {};
        this.hooks = {};
        this.entries = new Map();
        this.entryCounter = 0;
        this.currentMessageContext = null;
        this.commandPaletteActiveIndex = 0;
        this.commandPaletteItems = [];
        this.pluginTimers = new Map();
        this.pluginMessageHandlers = new Map();
        this.themeChangeHandlers = new Map();
        this.floatingPositions = this.loadFloatingPositions();
        this._isMobile = this.detectMobile();
        this._touchTargets = new Map();
        this._setupThemeObserver();
        this.setupEventListeners();
        this.init();
    }

    detectMobile() {
        const ua = navigator.userAgent || navigator.vendor || window.opera;
        return (/android/i.test(ua) || /iphone|ipad|ipod/i.test(ua) || /blackberry/i.test(ua) || /windows phone/i.test(ua) || 'ontouchstart' in window || (navigator.maxTouchPoints && navigator.maxTouchPoints > 1));
    }

    get isMobile() {
        return this._isMobile;
    }

    ensureTouchSupport(element) {
        if (!this.isMobile) return;
        element.style.touchAction = 'manipulation';
        element.style.cursor = 'pointer';
    }

    attachTouchClick(element, handler, options = {}) {
        let lastTouch = 0;
        const handleTouch = (e) => {
            if (e.type === 'touchstart') {
                lastTouch = Date.now();
                e.preventDefault();
            } else if (e.type === 'touchend') {
                const now = Date.now();
                if (now - lastTouch < 300) {
                    handler.call(element, e);
                }
            }
        };
        element.addEventListener('touchstart', handleTouch, options);
        element.addEventListener('touchend', handleTouch, options);
        this._touchTargets.set(element, handleTouch);
        return () => {
            element.removeEventListener('touchstart', handleTouch);
            element.removeEventListener('touchend', handleTouch);
            this._touchTargets.delete(element);
        };
    }

    detachTouchHandlers(element) {
        const handler = this._touchTargets.get(element);
        if (handler) {
            element.removeEventListener('touchstart', handler);
            element.removeEventListener('touchend', handler);
            this._touchTargets.delete(element);
        }
    }

    setupEventListeners() {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                this.closeAllModals();
            }
        });

        window.addEventListener('popstate', () => {
            this.closeAllModals();
        });

        document.addEventListener('plugin:closeAllModals', () => {
            this.closeAllModals();
        });

        document.addEventListener('plugin:upload', (e) => {
            this.handleFileUpload(e.detail.file);
        });
    }

    async init() {
        this.bindEntryUI();
        this.loadPluginSettings();
        this.loadSavedPlugins();
        this.setupRoomPluginSync();
        this.setupRoomOwnerButton();
        this.setupMiniprogramUI();
        this.autoLoadMiniprograms();
    }

    setupMiniprogramUI() {
        // 侧边栏小程序入口按钮
        const miniprogramBtn = document.getElementById('miniprogramBtn');
        if (miniprogramBtn) {
            miniprogramBtn.addEventListener('click', () => {
                // 收回侧边栏
                if (window.UIManager && typeof window.UIManager.closeSidebar === 'function') {
                    window.UIManager.closeSidebar();
                }
                this.openMiniprogramDrawer();
            });
        }

        // 抽屉关闭按钮
        const closeDrawerBtn = document.getElementById('closeMiniprogramDrawer');
        if (closeDrawerBtn) {
            closeDrawerBtn.addEventListener('click', () => {
                this.closeMiniprogramDrawer();
            });
        }

        // 抽屉遮罩点击
        const drawerMask = document.getElementById('miniprogramDrawerMask');
        if (drawerMask) {
            drawerMask.addEventListener('click', () => {
                this.closeMiniprogramDrawer();
            });
        }

        // 实时筛选
        const searchInput = document.getElementById('miniprogramSearch');
        if (searchInput) {
            let searchTimer = null;
            searchInput.addEventListener('input', () => {
                clearTimeout(searchTimer);
                searchTimer = setTimeout(() => {
                    this.renderMiniprogramList(searchInput.value);
                }, 200);
            });
        }

        // 刷新按钮
        const refreshBtn = document.getElementById('miniprogramRefreshBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', async () => {
                refreshBtn.querySelector('i').style.transform = 'rotate(360deg)';
                refreshBtn.querySelector('i').style.transition = 'transform 0.5s ease';
                // 清空缓存后重新拉取
                this._miniprogramCache = null;
                this._miniprogramCacheTime = 0;
                await this.autoLoadMiniprograms();
                const searchInput = document.getElementById('miniprogramSearch');
                this.renderMiniprogramList(searchInput ? searchInput.value : '');
                setTimeout(() => {
                    refreshBtn.querySelector('i').style.transform = '';
                    refreshBtn.querySelector('i').style.transition = '';
                }, 500);
            });
        }

        // 小程序顶部导航 - 返回按钮
        const navBack = document.getElementById('miniprogramNavBack');
        if (navBack) {
            navBack.addEventListener('click', () => {
                this.closeMiniprogram();
            });
        }

        // 小程序顶部胶囊 - 关闭按钮
        const closeBtn = document.getElementById('miniprogramCloseBtn');
        if (closeBtn) {
            closeBtn.addEventListener('click', () => {
                this.closeMiniprogram();
            });
        }

        // 小程序顶部胶囊 - 更多按钮
        const moreBtn = document.getElementById('miniprogramMoreBtn');
        if (moreBtn) {
            moreBtn.addEventListener('click', () => {
                this.API.showToast('更多功能开发中', 'info');
            });
        }
    }

    /* 房间插件互通 */

    setupRoomPluginSync() {
        if (window.WebSocketManager) {
            window.WebSocketManager.on('room_plugins', (data) => {
                this.handleRoomPlugins(data);
            });
            window.WebSocketManager.on('room_plugins_updated', (data) => {
                this.handleRoomPluginsUpdated(data);
            });
        }
    }

    /* 房主悬浮按钮 */

    setupRoomOwnerButton() {
        this._roomOwnerBtn = null;
        const checkAndShow = () => {
            const currentUser = this.API.getCurrentUser();
            if (!currentUser || !window.ChatManager) return;
            const roomId = window.ChatManager.currentRoom;
            // forum 房间固定不显示房主按钮
            if (!roomId || roomId === 'general' || roomId === 'forum') {
                this.hideRoomOwnerButton();
                return;
            }
            
            if (window.ForumManager && window.ForumManager.active) {
                this.hideRoomOwnerButton();
                return;
            }
            const room = window.ChatManager.rooms.get(roomId);
            if (room && room.createdBy === currentUser.id) {
                this.showRoomOwnerButton(roomId);
            } else {
                this.hideRoomOwnerButton();
            }
        };
        if (window.ChatManager && window.ChatManager.rooms) {
            checkAndShow();
        }
        document.addEventListener('click', (e) => {
            if (e.target.closest('.room-item')) {
                setTimeout(checkAndShow, 200);
            }
        });
        if (window.WebSocketManager) {
            window.WebSocketManager.on('room_plugins', () => {
                setTimeout(checkAndShow, 100);
            });
        }
    }

    showRoomOwnerButton(roomId) {
        if (this._roomOwnerBtn) {
            this._roomOwnerBtn.dataset.roomId = roomId;
            return;
        }
        const btn = document.createElement('button');
        btn.className = 'plugin-btn plugin-btn-floating room-owner-plugin-btn';
        btn.dataset.roomId = roomId;
        btn.title = '房间插件管理';
        btn.innerHTML = '<i class="fas fa-sliders-h"></i>';
        btn.style.cssText = 'position:fixed;bottom:80px;right:24px;z-index:9998;width:48px;height:48px;border-radius:12px;border:none;background:var(--primary-color);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 4px 12px rgba(0,0,0,.2);transition:transform .15s;';
        btn.addEventListener('mouseenter', () => { btn.style.transform = 'scale(1.1)'; });
        btn.addEventListener('mouseleave', () => { btn.style.transform = 'scale(1)'; });
        btn.addEventListener('click', () => {
            const rid = btn.dataset.roomId;
            if (rid && window.openRoomPluginModal) {
                window.openRoomPluginModal(rid);
            }
        });
        this.ensureTouchSupport(btn);
        document.body.appendChild(btn);
        this._roomOwnerBtn = btn;
    }

    hideRoomOwnerButton() {
        if (this._roomOwnerBtn) {
            this._roomOwnerBtn.remove();
            this._roomOwnerBtn = null;
        }
    }

    /* 房间插件独立 */

    uninstallRoomPlugins(roomId) {
        const installed = this.getInstalledRoomPluginIds();
        const roomPluginIds = installed[roomId] || [];
        if (roomPluginIds.length === 0) return;
        let removedCount = 0;
        for (const pid of roomPluginIds) {
            const pd = this.plugins.get(pid);
            if (pd && pd._fromRoom === roomId) {
                this.removePlugin(pid);
                removedCount++;
            }
        }
        delete installed[roomId];
        try {
            localStorage.setItem('lxh_room_plugins_installed', JSON.stringify(installed));
        } catch (e) {}
        if (removedCount > 0) {
            console.log(`[房间插件] 离开房间 ${roomId}，已移除 ${removedCount} 个房间插件`);
        }
    }

    getRoomPluginAuthKey(roomId) {
        return 'lxh_room_plugin_auth_' + roomId;
    }

    hasRoomPluginAuth(roomId) {
        try {
            return localStorage.getItem(this.getRoomPluginAuthKey(roomId)) === '1';
        } catch (e) {
            return false;
        }
    }

    setRoomPluginAuth(roomId, authorized) {
        try {
            if (authorized) {
                localStorage.setItem(this.getRoomPluginAuthKey(roomId), '1');
            } else {
                localStorage.removeItem(this.getRoomPluginAuthKey(roomId));
            }
        } catch (e) {}
    }

    getInstalledRoomPluginIds() {
        try {
            const data = localStorage.getItem('lxh_room_plugins_installed');
            return data ? JSON.parse(data) : {};
        } catch (e) {
            return {};
        }
    }

    setInstalledRoomPlugin(roomId, pluginIds) {
        try {
            const all = this.getInstalledRoomPluginIds();
            all[roomId] = pluginIds;
            localStorage.setItem('lxh_room_plugins_installed', JSON.stringify(all));
        } catch (e) {}
    }

    handleRoomPlugins(data) {
        if (!data || !data.plugins || data.plugins.length === 0) return;

        const roomId = data.roomId;
        const isDefaultRoom = data.isDefaultRoom;
        const plugins = data.plugins;

        console.log(`[房间插件] 收到房间 ${roomId} 的插件列表，共 ${plugins.length} 个`);

        if (isDefaultRoom) {
            if (this.hasRoomPluginAuth(roomId)) {
                this.installRoomPlugins(roomId, plugins);
            } else {
                this.showRoomPluginAuthDialog(roomId, plugins);
            }
        } else {
            this.installRoomPlugins(roomId, plugins);
        }
    }

    handleRoomPluginsUpdated(data) {
        if (!data || !data.plugins) return;

        const roomId = data.roomId;
        const isDefaultRoom = data.isDefaultRoom;
        const plugins = data.plugins;
        const updatedBy = data.updatedBy || {};

        console.log(`[房间插件] 房间 ${roomId} 的插件已更新，共 ${plugins.length} 个`);

        if (this.API && this.API.showToast) {
            this.API.showToast(`${updatedBy.nickname || '有人'} 更新了房间插件`, 'info');
        }

        if (isDefaultRoom) {
            if (this.hasRoomPluginAuth(roomId)) {
                this.installRoomPlugins(roomId, plugins);
            }
        } else {
            this.installRoomPlugins(roomId, plugins);
        }
    }

    showRoomPluginAuthDialog(roomId, plugins) {
        const pluginListHtml = plugins.map(p => {
            const icon = p.ui && p.ui.icon ? p.ui.icon : 'fas fa-puzzle-piece';
            const isUrl = icon.startsWith('http://') || icon.startsWith('https://') || icon.startsWith('data:') || icon.startsWith('blob:');
            const iconHtml = isUrl 
                ? `<img src="${this.escapeHtml(icon)}" style="width:24px;height:24px;border-radius:4px;" />`
                : `<i class="${icon}"></i>`;
            return `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:rgba(0,0,0,.05);border-radius:8px;margin-bottom:6px;">
                <div style="width:36px;height:36px;border-radius:8px;background:var(--primary-color);color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    ${iconHtml}
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-weight:600;font-size:14px;">${this.escapeHtml(p.name || p.id)}</div>
                    <div style="font-size:12px;color:var(--text-muted,#888);">${this.escapeHtml(p.description || 'v' + (p.version || '1.0.0'))}</div>
                </div>
            </div>
        `}).join('');

        const modal = document.createElement('div');
        modal.className = 'gtp-modal';
        modal.style.display = 'flex';
        modal.innerHTML = `
            <div class="gtp-modal-overlay"></div>
            <div class="gtp-modal-content" style="max-width:420px;">
                <div class="gtp-modal-header">
                    <h3><i class="fas fa-puzzle-piece"></i> 房间插件</h3>
                    <button class="gtp-modal-close">&times;</button>
                </div>
                <div class="gtp-modal-body">
                    <div style="margin-bottom:12px;font-size:14px;line-height:1.6;">
                        当前房间设置了 <strong>${plugins.length}</strong> 个默认插件，是否允许安装？
                    </div>
                    <div style="max-height:280px;overflow-y:auto;margin-bottom:16px;">
                        ${pluginListHtml}
                    </div>
                    <div style="font-size:12px;color:var(--text-muted,#888);margin-bottom:16px;padding:8px 12px;background:rgba(255,193,7,.1);border-radius:8px;border-left:3px solid #ffc107;">
                        <i class="fas fa-exclamation-triangle" style="color:#ffc107;"></i>
                        插件来自房间设置者，请确认来源可信后再安装
                    </div>
                    <div style="display:flex;gap:10px;justify-content:flex-end;">
                        <button class="sc-btn" id="rpAuthCancel" style="padding:8px 20px;height:auto;width:auto;border-radius:20px;background:rgba(0,0,0,.06);color:var(--text-color);">暂不安装</button>
                        <button class="sc-btn" id="rpAuthConfirm" style="padding:8px 20px;height:auto;width:auto;border-radius:20px;background:var(--primary-color);color:#fff;">全部安装</button>
                    </div>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        modal.querySelector('.gtp-modal-close').addEventListener('click', () => {
            modal.remove();
        });
        modal.querySelector('.gtp-modal-overlay').addEventListener('click', () => {
            modal.remove();
        });
        modal.querySelector('#rpAuthCancel').addEventListener('click', () => {
            modal.remove();
        });
        modal.querySelector('#rpAuthConfirm').addEventListener('click', () => {
            this.setRoomPluginAuth(roomId, true);
            this.installRoomPlugins(roomId, plugins);
            modal.remove();
            if (this.API && this.API.showToast) {
                this.API.showToast('房间插件已安装', 'success');
            }
        });
    }

    installRoomPlugins(roomId, plugins) {
        const installedIds = [];
        let addedCount = 0;

        for (const pluginData of plugins) {
            if (!pluginData || !pluginData.id) continue;

            if (this.plugins.has(pluginData.id)) {
                installedIds.push(pluginData.id);
                continue;
            }

            try {
                pluginData._fromRoom = roomId;
                this.plugins.set(pluginData.id, pluginData);
                const settings = this.getPluginSettings(pluginData.id);
                if (pluginData.category !== 'theme' && pluginData.type !== 'theme') {
                    settings.enabled = true;
                }
                settings._fromRoom = roomId;
                this.savePluginSettings();
                this.applyPlugin(pluginData);
                installedIds.push(pluginData.id);
                addedCount++;
            } catch (e) {
                console.error(`安装房间插件失败: ${pluginData.id}`, e);
            }
        }

        this.savePluginsData();
        this.setInstalledRoomPlugin(roomId, installedIds);

        if (addedCount > 0 && this.API && this.API.showToast) {
            this.API.showToast(`已安装 ${addedCount} 个房间插件`, 'success');
        }

        this.refreshPluginList();
    }

    setRoomDefaultPlugins(roomId, plugins) {
        if (!window.WebSocketManager || !window.WebSocketManager.isConnected()) {
            if (this.API && this.API.showToast) {
                this.API.showToast('未连接服务器', 'error');
            }
            return false;
        }

        window.WebSocketManager.send({
            type: 'set_room_plugins',
            data: {
                roomId: roomId,
                plugins: plugins
            }
        });

        return true;
    }

    getRoomPlugins(roomId) {
        if (!window.WebSocketManager || !window.WebSocketManager.isConnected()) {
            return null;
        }

        window.WebSocketManager.send({
            type: 'get_room_plugins',
            data: { roomId: roomId }
        });
    }

    /* 插件协议验证 */

    /* 插件协议签名 */
    async verifyProtocol(pluginData) {
        if (!pluginData.protocol || typeof pluginData.protocol !== 'object') {
            return false;
        }
        const proto = pluginData.protocol;
        if (proto.v !== PLUGIN_PROTOCOL_VERSION) {
            return false;
        }
        if (!proto.sig || typeof proto.sig !== 'string') {
            return false;
        }
        try {
            const payload = pluginData.id + '|' + pluginData.name + '|' + pluginData.version;
            let computedSig;
            
            if (crypto && crypto.subtle) {
                const encoder = new TextEncoder();
                const key = await crypto.subtle.importKey(
                    'raw',
                    encoder.encode(PLUGIN_PROTOCOL_SECRET),
                    { name: 'HMAC', hash: 'SHA-256' },
                    false,
                    ['sign']
                );
                const data = encoder.encode(payload);
                const sigBuffer = await crypto.subtle.sign('HMAC', key, data);
                computedSig = Array.from(new Uint8Array(sigBuffer))
                    .map(b => b.toString(16).padStart(2, '0'))
                    .join('');
            } else {
                computedSig = this._hmacSha256(PLUGIN_PROTOCOL_SECRET, payload);
            }
            
            return computedSig.toLowerCase() === proto.sig.toLowerCase();
        } catch (e) {
            console.warn('[插件协议] 验证失败:', e);
            return false;
        }
    }
    
    _hmacSha256(key, message) {
        function sha256(str) {
            function rotr(n, x) { return (x >>> n) | (x << (32 - n)); }
            function ch(x, y, z) { return (x & y) ^ (~x & z); }
            function maj(x, y, z) { return (x & y) ^ (x & z) ^ (y & z); }
            function ep0(x) { return rotr(2, x) ^ rotr(13, x) ^ rotr(22, x); }
            function ep1(x) { return rotr(6, x) ^ rotr(11, x) ^ rotr(25, x); }
            function sig0(x) { return rotr(7, x) ^ rotr(18, x) ^ (x >>> 3); }
            function sig1(x) { return rotr(17, x) ^ rotr(19, x) ^ (x >>> 10); }
            
            const K = [
                0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5,
                0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
                0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
                0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
                0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
                0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
                0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
                0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
                0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
                0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
                0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
                0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
                0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5,
                0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
                0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
                0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
            ];
            
            const encoder = new TextEncoder();
            const data = encoder.encode(str);
            const len = data.length;
            const bitLen = len * 8;
            
            const blocks = [];
            const blockCount = Math.ceil((len + 9) / 64);
            for (let i = 0; i < blockCount; i++) {
                blocks.push(new Uint8Array(64));
            }
            
            for (let i = 0; i < len; i++) {
                blocks[Math.floor(i / 64)][i % 64] = data[i];
            }
            blocks[Math.floor(len / 64)][len % 64] = 0x80;
            
            const lastBlock = blocks[blockCount - 1];
            lastBlock[56] = (bitLen / 0x100000000) | 0;
            lastBlock[57] = (bitLen / 0x1000000) & 0xff;
            lastBlock[58] = (bitLen / 0x10000) & 0xff;
            lastBlock[59] = (bitLen / 0x100) & 0xff;
            lastBlock[60] = (bitLen) & 0xff;
            lastBlock[61] = 0;
            lastBlock[62] = 0;
            lastBlock[63] = 0;
            
            let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
            let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
            
            for (const block of blocks) {
                const w = new Uint32Array(64);
                for (let i = 0; i < 16; i++) {
                    w[i] = (block[i*4] << 24) | (block[i*4+1] << 16) | (block[i*4+2] << 8) | block[i*4+3];
                }
                for (let i = 16; i < 64; i++) {
                    w[i] = (sig1(w[i-2]) + w[i-7] + sig0(w[i-15]) + w[i-16]) | 0;
                }
                
                let a = h0, b = h1, c = h2, d = h3;
                let e = h4, f = h5, g = h6, h = h7;
                
                for (let i = 0; i < 64; i++) {
                    const t1 = (h + ep1(e) + ch(e, f, g) + K[i] + w[i]) | 0;
                    const t2 = (ep0(a) + maj(a, b, c)) | 0;
                    h = g; g = f; f = e;
                    e = (d + t1) | 0;
                    d = c; c = b; b = a;
                    a = (t1 + t2) | 0;
                }
                
                h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
                h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
            }
            
            const result = new Uint8Array(32);
            const h = [h0>>>0, h1>>>0, h2>>>0, h3>>>0, h4>>>0, h5>>>0, h6>>>0, h7>>>0];
            for (let i = 0; i < 8; i++) {
                result[i*4] = (h[i] >>> 24) & 0xff;
                result[i*4+1] = (h[i] >>> 16) & 0xff;
                result[i*4+2] = (h[i] >>> 8) & 0xff;
                result[i*4+3] = h[i] & 0xff;
            }
            return result;
        }
        
        const blockSize = 64;
        const encoder = new TextEncoder();
        let keyBytes = encoder.encode(key);
        
        if (keyBytes.length > blockSize) {
            keyBytes = sha256(key);
        }
        
        const oKeyPad = new Uint8Array(blockSize);
        const iKeyPad = new Uint8Array(blockSize);
        for (let i = 0; i < blockSize; i++) {
            const k = i < keyBytes.length ? keyBytes[i] : 0;
            oKeyPad[i] = k ^ 0x5c;
            iKeyPad[i] = k ^ 0x36;
        }
        
        const msgBytes = encoder.encode(message);
        const inner = new Uint8Array(blockSize + msgBytes.length);
        inner.set(iKeyPad);
        inner.set(msgBytes, blockSize);
        const innerHash = sha256(String.fromCharCode.apply(null, inner));
        
        const outer = new Uint8Array(blockSize + innerHash.length);
        outer.set(oKeyPad);
        outer.set(innerHash, blockSize);
        const outerHash = sha256(String.fromCharCode.apply(null, outer));
        
        return Array.from(outerHash)
            .map(b => b.toString(16).padStart(2, '0'))
            .join('');
    }

    /* 插件数据受信 */
    async verifyAndApplyPlugin(pluginData) {
        const trusted = await this.verifyProtocol(pluginData);
        pluginData._trusted = trusted;
        if (trusted) {
            console.log(`[插件协议] "${pluginData.name}" 协议验证通过，已授予受信任权限`);
        }
        this.applyPlugin(pluginData);
    }

    loadPluginSettings() {
        try {
            const data = localStorage.getItem('lxh_plugin_settings');
            if (data) {
                this.pluginSettings = JSON.parse(data);
            }
        } catch (e) {
            console.error('加载插件设置失败:', e);
        }
    }

    savePluginSettings() {
        try {
            localStorage.setItem('lxh_plugin_settings', JSON.stringify(this.pluginSettings));
        } catch (e) {
            console.error('保存插件设置失败:', e);
        }
    }

    async loadSavedPlugins() {
        try {
            const savedPlugins = localStorage.getItem('lxh_plugins_data');
            if (savedPlugins) {
                const pluginsData = JSON.parse(savedPlugins);
                
                const deprecatedIds = [
                    'fireworks-game', 'guess-number-game', 'rock-paper-scissors', 'example-plugin', 'bilibili',
                    'fireworks-pro', 'chat-screenshot', 'floating-clock', 'mc-world',
                    'pixel-art-board', 'xiaohe-toolkit'
                ];
                let validPlugins = pluginsData.filter(p => !deprecatedIds.includes(p.id));

                // 收集使用旧 CDN 依赖（three/simplex-noise）的插件
                const incompatibleIds = [];
                const cdnPatterns = ['cdn.jsdelivr.net/npm/three', 'cdn.jsdelivr.net/npm/simplex-noise'];
                for (const p of validPlugins) {
                    if (p.js && cdnPatterns.some(pat => p.js.includes(pat))) {
                        incompatibleIds.push(p.id);
                    }
                }

                // 收集缺少协议签名的插件
                const noProtocolIds = [];
                for (const p of validPlugins) {
                    if (!p.protocol || typeof p.protocol !== 'object') {
                        noProtocolIds.push(p.id);
                    }
                }

                // 合并两类需要更新的插件 ID
                const needsUpdateIds = [...new Set([...incompatibleIds, ...noProtocolIds])];

                // 需要更新的插件从服务器拉取最新版
                if (needsUpdateIds.length > 0) {
                    console.log('[插件系统] 检测到需要更新的插件（不兼容或缺少协议签名），从服务器获取最新版本:', needsUpdateIds);
                    await this.refreshOnlinePlugins();
                    const onlinePlugins = this._onlinePluginCache || [];
                    
                    for (const oldId of needsUpdateIds) {
                        const onlinePlugin = onlinePlugins.find(p => p.id === oldId);
                        if (onlinePlugin && onlinePlugin._filename) {
                            try {
                                await this.installOnlinePlugin(onlinePlugin._filename);
                                console.log('[插件系统] 插件', oldId, '已从服务器更新');
                            } catch (e) {
                                console.warn('[插件系统] 更新插件', oldId, '失败:', e);
                            }
                        }
                    }
                    
                    // 已更新为服务器版本，从本地列表移除旧条目
                    validPlugins = validPlugins.filter(p => !needsUpdateIds.includes(p.id));
                }

                for (const pluginData of validPlugins) {
                    this.plugins.set(pluginData.id, pluginData);
                    await this.preparePluginAssets(pluginData);
                    await this.verifyAndApplyPlugin(pluginData);
                }

                // 自动安装/更新 bilibili-client.mlpack
                const biliClientIdx = validPlugins.findIndex(p => p.id === 'bilibili-client');
                const needsBiliUpdate = biliClientIdx === -1 ||
                    (validPlugins[biliClientIdx] && validPlugins[biliClientIdx].js &&
                     !validPlugins[biliClientIdx].js.includes('x/v2/reply/main')) ||
                    (validPlugins[biliClientIdx] && validPlugins[biliClientIdx].version !== '3.5.6') ||
                    (validPlugins[biliClientIdx] && validPlugins[biliClientIdx].js &&
                     !validPlugins[biliClientIdx].js.includes('window.bilibiliClientInit'));
                if (needsBiliUpdate) {
                    console.log('[插件系统] 自动安装/更新 bilibili-client.mlpack');
                    if (biliClientIdx >= 0) {
                        validPlugins.splice(biliClientIdx, 1);
                        this.removePlugin('bilibili-client');
                    }
                    try {
                        await this.installOnlinePlugin('bilibili-client.mlpack');
                    } catch (e) {
                        console.warn('[插件系统] 自动安装 bilibili-client 失败:', e);
                    }
                }

                // 清理废弃插件
                const deprecatedRemoved = pluginsData.filter(p => deprecatedIds.includes(p.id));
                if (deprecatedRemoved.length > 0) {
                    console.log('[插件系统] 清理废弃插件:', deprecatedRemoved.map(p => p.id).join(', '));
                    for (const depPlugin of deprecatedRemoved) {
                        this.removePlugin(depPlugin.id);
                    }
                }

                if (validPlugins.length !== pluginsData.length) {
                    localStorage.setItem('lxh_plugins_data', JSON.stringify(validPlugins));
                }
            }
        } catch (e) {
            console.error('加载已保存插件失败:', e);
        }
    }

    /* 从服务器安装 */
    async autoUpgradePlugins(pluginIds) {
        try {
            const onlinePlugins = await this.fetchOnlinePlugins();
            if (!onlinePlugins || onlinePlugins.length === 0) return;

            // 旧插件 id 到新插件 id 的映射
            const idMapping = {
                'mc-world-3d': 'mc-world',
            };

            for (const oldId of pluginIds) {
                const newId = idMapping[oldId] || oldId;
                const onlinePlugin = onlinePlugins.find(p => p.id === newId);
                if (onlinePlugin && onlinePlugin._filename) {
                    console.log(`[插件系统] 自动更新插件: ${oldId} -> ${newId} <- ${onlinePlugin._filename}`);
                    await this.installOnlinePlugin(onlinePlugin._filename);
                }
            }
        } catch (e) {
            console.warn('[插件系统] 自动更新插件失败:', e);
        }
    }

    async loadDefaultPlugins() {
        
        this.savePluginsData();
    }

    savePluginsData() {
        const pluginsData = Array.from(this.plugins.values());
        localStorage.setItem('lxh_plugins_data', JSON.stringify(pluginsData));
    }

    async handleFileUpload(file) {
        if (!file || (!file.name.endsWith('.ctpark') && !file.name.endsWith('.mlpack'))) {
            this.API.showToast('请选择 .ctpark 或 .mlpack 格式的插件文件', 'error');
            return;
        }

        try {
            let pluginData;

            if (file.name.endsWith('.mlpack')) {
                const arrayBuffer = await this.readFileAsArrayBuffer(file);
                pluginData = await this.parseMlpackPlugin(arrayBuffer);
            } else {
                const content = await this.readFileAsText(file);
                try {
                    pluginData = JSON.parse(content);
                } catch (e) {
                    this.API.showToast('插件文件格式错误', 'error');
                    return;
                }
            }

            if (!pluginData.id || !pluginData.name || !pluginData.version) {
                this.API.showToast('插件缺少必要信息', 'error');
                return;
            }

            if (this.plugins.has(pluginData.id)) {
                this.removePlugin(pluginData.id);
            }

            this.plugins.set(pluginData.id, pluginData);
            await this.preparePluginAssets(pluginData);
            await this.verifyAndApplyPlugin(pluginData);
            this.savePluginsData();

            this.API.showToast(`插件 "${pluginData.name}" 安装成功`, 'success');
        } catch (e) {
            console.error('加载插件失败:', e);
            this.API.showToast('插件加载失败', 'error');
        }
    }

    readFileAsArrayBuffer(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => resolve(e.target.result);
            reader.onerror = () => reject(new Error('文件读取失败'));
            reader.readAsArrayBuffer(file);
        });
    }

    async parseMlpackPlugin(arrayBuffer) {
        if (typeof JSZip === 'undefined') {
            throw new Error('JSZip 未加载，无法解析 .mlpack 插件');
        }

        const zip = await JSZip.loadAsync(arrayBuffer);
        const pluginData = {};
        const files = Object.keys(zip.files);

        for (const filename of files) {
            const normalizedName = filename.replace(/\\/g, '/');
            if (normalizedName.startsWith('__')) continue;

            if (normalizedName === 'manifest.json') {
                const content = await zip.file(filename).async('text');
                try {
                    const manifest = JSON.parse(content);
                    Object.assign(pluginData, manifest);
                } catch (e) {
                    throw new Error('manifest.json 格式错误');
                }
            } else if (normalizedName === 'main.js') {
                const content = await zip.file(filename).async('text');
                pluginData.js = content;
            } else if (normalizedName === 'style.css') {
                const content = await zip.file(filename).async('text');
                pluginData.css = content;
            } else if (normalizedName.startsWith('assets/')) {
                if (!pluginData._assets) pluginData._assets = {};
                const assetName = normalizedName.substring('assets/'.length);
                const buffer = await zip.file(filename).async('arraybuffer');
                const blob = new Blob([buffer], { type: this._guessMimeType(assetName) });
                const dataUrl = await new Promise((resolve) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result);
                    reader.readAsDataURL(blob);
                });
                pluginData._assets[assetName] = dataUrl;

                if (assetName === 'icon.png' && (!pluginData.ui || !pluginData.ui.icon)) {
                    pluginData.ui = pluginData.ui || {};
                    pluginData.ui.icon = pluginData._assets['icon.png'];
                }
            }
        }

        if (!pluginData.id || !pluginData.name || !pluginData.version) {
            throw new Error('manifest.json 缺少必要字段（id、name、version）');
        }

        if (pluginData.entry && !pluginData.ui) {
            pluginData.ui = {
                entry: 'button',
                mount: 'floating',
                label: pluginData.name,
                action: pluginData.entry
            };
        }

        return pluginData;
    }

    _guessMimeType(filename) {
        const ext = filename.split('.').pop().toLowerCase();
        const mimeTypes = {
            'png': 'image/png',
            'jpg': 'image/jpeg',
            'jpeg': 'image/jpeg',
            'gif': 'image/gif',
            'svg': 'image/svg+xml',
            'webp': 'image/webp',
            'mp3': 'audio/mpeg',
            'wav': 'audio/wav',
            'ogg': 'audio/ogg',
            'json': 'application/json',
            'txt': 'text/plain'
        };
        return mimeTypes[ext] || 'application/octet-stream';
    }

    
    async preparePluginAssets(pluginData) {
        if (pluginData.cssFile && !pluginData.css) {
            try {
                const resp = await fetch('plugins/' + pluginData.cssFile);
                if (resp.ok) pluginData.css = await resp.text();
            } catch (e) {
                console.warn(`加载插件 ${pluginData.id} 的 CSS 文件 (${pluginData.cssFile}) 失败:`, e);
            }
        }
        if (pluginData.jsFile && !pluginData.js) {
            try {
                const resp = await fetch('plugins/' + pluginData.jsFile);
                if (resp.ok) pluginData.js = await resp.text();
            } catch (e) {
                console.warn(`加载插件 ${pluginData.id} 的 JS 文件 (${pluginData.jsFile}) 失败:`, e);
            }
        }
    }

    applyPlugin(pluginData) {
        const settings = this.getPluginSettings(pluginData.id);
        if (!settings.enabled) {
            return;
        }

        // 先移除旧按钮，避免重复挂载
        this.removePluginButtons(pluginData.id);

        if (pluginData.css) {
            this.injectCSS(pluginData.id, pluginData.css);
        }

        if (pluginData.js) {
            this.executeJS(pluginData.id, pluginData.js);
        }

        // mlpack 格式：调用 entry 初始化函数（仅首次加载时调用）
        if (pluginData.entry && typeof window[pluginData.entry] === 'function') {
            const entryKey = `${pluginData.id}:${pluginData.entry}`;
            if (!this._calledEntries) this._calledEntries = new Set();
            if (!this._calledEntries.has(entryKey)) {
                try {
                    const ctx = this.createContext(pluginData);
                    window[pluginData.entry](ctx);
                    this._calledEntries.add(entryKey);
                } catch (e) {
                    console.error(`插件 ${pluginData.id} entry 函数执行失败:`, e);
                }
            }
        }

        if (pluginData.ui) {
            // 小程序模式插件不创建悬浮按钮
            const isMiniprogramOnly = pluginData.ui.mobileMode === 'miniprogram';
            if (!isMiniprogramOnly) {
                this.mountUI(pluginData);
            } else {
                console.log(`插件 ${pluginData.name} 为小程序模式，跳过悬浮按钮创建`);
            }
            this.registerStaticEntry(pluginData);
        }

        if (pluginData.hooks) {
            this.registerHooks(pluginData.id, pluginData.hooks);
        }

        // 主题插件：锁定深浅模式 + 替换默认图片
        if (pluginData.category === 'theme' || pluginData.type === 'theme') {
            this.applyThemeMode(pluginData);
            this.applyThemeImages(pluginData);
        }

        this.loadedPlugins.set(pluginData.id, pluginData);
        console.log(`插件 ${pluginData.name} 已加载`);
    }

    injectCSS(pluginId, css) {
        
        const old = document.getElementById(`plugin-css-${pluginId}`);
        if (old) old.remove();
        const style = document.createElement('style');
        style.id = `plugin-css-${pluginId}`;
        style.textContent = css;
        document.head.appendChild(style);
    }

    executeJS(pluginId, js) {
        const pluginData = this.plugins.get(pluginId);
        const isTrusted = pluginData && pluginData._trusted;

        const old = document.getElementById(`plugin-js-${pluginId}`);
        if (old) old.remove();

        // 受信任插件跳过语法预检
        if (!isTrusted) {
            try {
                new Function(js);
            } catch (syntaxErr) {
                console.error(`插件 ${pluginId} JS 语法错误:`, syntaxErr);
                this.API.showToast(`插件 "${pluginId}" JS 语法错误: ${syntaxErr.message}`, 'error');
                return;
            }
        }

        try {
            const script = document.createElement('script');
            script.id = `plugin-js-${pluginId}`;
            script.textContent = js;
            document.head.appendChild(script);
        } catch (e) {
            console.error(`执行插件 ${pluginId} 的JS代码失败:`, e);
            this.API.showToast(`插件 "${pluginId}" 执行失败: ${e.message}`, 'error');
        }
    }

    mountUI(pluginData) {
        const ui = pluginData.ui;
        if (!ui || !ui.entry) return;

        const entryType = ui.entry;
        const mountPoint = ui.mount || 'toolbar';

        // panel 与右键菜单入口为动态渲染，不在此挂载
        if (mountPoint === 'panel' || mountPoint === 'context-menu') {
            return;
        }

        if (entryType === 'button' || entryType === 'sidebar-button' || entryType === 'toolbar-button') {
            this.createButton(pluginData, mountPoint);
        }
    }

    removePluginButtons(pluginId) {
        // 移除该插件在各类容器中的旧按钮
        const containers = ['pluginToolbar', 'pluginFloatingContainer', 'pluginSidebar', 'pluginInputToolbar'];
        for (const cid of containers) {
            const container = document.getElementById(cid);
            if (container) {
                const oldBtns = container.querySelectorAll(`[data-plugin-id="${pluginId}"]`);
                oldBtns.forEach(btn => btn.remove());
            }
        }
        // 清理旧的静态入口 DOM
        const entryId = `static:${pluginId}`;
        if (this.entries.has(entryId)) {
            this.removeEntryDom(entryId);
            this.entries.delete(entryId);
        }
    }

    createButton(pluginData, mountPoint) {
        // 先清理旧按钮，防止重复
        this.removePluginButtons(pluginData.id);

        const ui = pluginData.ui;
        const btn = document.createElement('button');
        btn.className = `plugin-btn plugin-btn-${mountPoint}`;
        btn.dataset.pluginId = pluginData.id;
        btn.dataset.entryId = `static:${pluginData.id}`;
        btn.dataset.ownerPlugin = pluginData.id;
        btn.title = ui.label || pluginData.name;

        if (ui.icon) {
            const isUrl = ui.icon.startsWith('http://') || ui.icon.startsWith('https://') || ui.icon.startsWith('data:') || ui.icon.startsWith('blob:');
            const iconHtml = isUrl 
                ? `<img src="${ui.icon}" class="plugin-btn-icon-img" />`
                : `<i class="${ui.icon}"></i>`;
            
            if (mountPoint === 'toolbar' || mountPoint === 'floating' || mountPoint === 'input-toolbar') {
                btn.innerHTML = iconHtml;
            } else {
                btn.innerHTML = iconHtml + (ui.label ? `<span>${ui.label}</span>` : '');
            }
        } else {
            btn.textContent = ui.label || pluginData.name;
        }

        btn.addEventListener('click', (e) => {
            if (btn.dataset.justDragged === '1') {
                e.stopPropagation();
                e.preventDefault();
                return;
            }
            this.handlePluginClick(pluginData);
        });

        this.ensureTouchSupport(btn);
        this.attachToMountPoint(btn, mountPoint);

        
        if (mountPoint === 'floating') {
            const entryId = `static:${pluginData.id}`;
            this.restoreFloatingPosition(btn, entryId);
            this.makeFloatingDraggable(btn, entryId);
        }
    }

    attachToMountPoint(element, mountPoint) {
        let container;

        switch (mountPoint) {
            case 'sidebar':
                container = document.getElementById('pluginSidebar');
                if (!container) {
                    container = document.createElement('div');
                    container.id = 'pluginSidebar';
                    container.className = 'plugin-sidebar-container';
                    const sidebar = document.querySelector('.sidebar');
                    if (sidebar) {
                        sidebar.appendChild(container);
                    }
                }
                break;
            case 'floating':
                container = document.getElementById('pluginFloatingContainer');
                break;
            case 'input-toolbar':
                container = document.getElementById('pluginInputToolbar');
                break;
            case 'context-menu':
                container = document.getElementById('pluginContextMenuItems');
                break;
            case 'panel':
                // panel 入口单独处理，不在此挂载
                return;
            case 'toolbar':
            default:
                container = document.getElementById('pluginToolbar');
                if (!container) {
                    container = document.createElement('div');
                    container.id = 'pluginToolbar';
                    container.className = 'plugin-toolbar-container';
                    const navbarRight = document.querySelector('.navbar-right');
                    if (navbarRight) {
                        navbarRight.insertBefore(container, navbarRight.firstChild);
                    }
                }
                break;
        }

        if (container) {
            container.appendChild(element);
        }
    }

    handlePluginClick(pluginData) {
        const ctx = this.createContext(pluginData);
        const ui = pluginData.ui || {};

        // mobileMode: miniprogram -> 始终以小程序全屏模式打开（从小程序页进入）
        if (ui.mobileMode === 'miniprogram') {
            this.openMiniprogram(pluginData);
            return;
        }

        // type: miniprogram -> 始终以小程序模式打开
        if (pluginData.type === 'miniprogram') {
            this.openMiniprogram(pluginData);
            return;
        }

        if (ui.mount === 'modal') {
            this.openModal(ctx, pluginData);
            return;
        }

        const action = ui.action;
        if (typeof action === 'function') {
            try {
                action(ctx);
            } catch (err) {
                console.error(`插件 ${pluginData.id} 入口执行失败:`, err);
                this.API.showToast(`插件执行出错: ${err.message}`, 'error');
            }
        } else if (typeof action === 'string' && window[action]) {
            try {
                window[action](ctx);
            } catch (err) {
                console.error(`插件 ${pluginData.id} 入口 ${action} 执行失败:`, err);
                this.API.showToast(`插件执行出错: ${err.message}`, 'error');
            }
        } else {
            // window 上找不到 action 时给出提示
            const hint = action
                ? `找不到入口函数 "${action}"，请在 JS 中定义 window.${action} = function(ctx) { ... }`
                : '该插件未配置 action 入口函数';
            this.API.showToast(hint, 'info');
            console.warn(`[插件 ${pluginData.id}] ${hint}`);
        }
    }

    createContext(pluginData) {
        const pid = pluginData.id;
        
        const declared = Array.isArray(pluginData.permissions) ? pluginData.permissions : [];
        const isTrusted = pluginData._trusted === true;
        // 受信任插件直接获得全部权限
        const allPerms = ['storage', 'network', 'notify', 'clipboard', 'audio', 'theme', 'interplugin', 'timers', 'dom'];
        const effectivePerms = isTrusted ? allPerms : declared;
        const has = (p) => effectivePerms.includes(p);

        const ctx = {
            pluginId: pid,
            permissions: effectivePerms.slice(),
            isTrusted: isTrusted,
            isMobile: this.isMobile,
            images: pluginData._assets || pluginData.images || {},
            openModal: (dom) => this.openModalInternal(dom, pluginData),
            closeModal: () => this.closeModalInternal(pid),
            openFloatingCard: (config) => this.openFloatingCard(config, pid),
            closeFloatingCard: (cardId) => this.closeFloatingCard(cardId),
            showToast: (message, type = 'info') => this.API.showToast(message, type),
            sendMessage: (message) => this.API.sendMessage(message),
            getCurrentUser: () => this.API.getCurrentUser(),
            // 论坛（默认房间2）相关钩子
            getCurrentRoomType: () => this.API.getCurrentRoomType(),
            getCurrentRoomId: () => this.API.getCurrentRoomId(),
            isForumMode: () => this.API.isForumMode(),
            getForumState: () => this.API.getForumState(),
            on: (eventName, callback) => this.API.on(eventName, callback),
            emit: (eventName, data) => this.API.emit(eventName, data),
            addEntry: (config) => this.registerEntry({ ...config, ownerPlugin: config.ownerPlugin || pid, source: 'dynamic' }),
            removeEntry: (entryId) => this.removeEntry(entryId),
            updateEntry: (entryId, patch) => this.updateEntry(entryId, patch),
            getEntries: (filter) => this.getEntries(filter),
            registerFloatingButton: (config) => this.registerEntry({ ...config, mount: 'floating', ownerPlugin: config.ownerPlugin || pid, source: 'dynamic' }),
            registerInputButton: (config) => this.registerEntry({ ...config, mount: 'input-toolbar', ownerPlugin: config.ownerPlugin || pid, source: 'dynamic' }),
            registerContextMenuItem: (config) => this.registerEntry({ ...config, mount: 'context-menu', ownerPlugin: config.ownerPlugin || pid, source: 'dynamic' }),
            registerPanelItem: (config) => this.registerEntry({ ...config, mount: 'panel', ownerPlugin: config.ownerPlugin || pid, source: 'dynamic' }),
            openCommandPalette: () => this.openCommandPalette(),
            openPluginCenter: () => this.openPluginCenter(),
            setFloatingPosition: (entryId, x, y) => this.setFloatingPositionExternal(entryId, x, y),
            getFloatingPosition: (entryId) => this.getFloatingPositionExternal(entryId),
            resetFloatingPosition: (entryId) => this.resetFloatingPosition(entryId),
            ensureTouchSupport: (element) => this.ensureTouchSupport(element),
            attachTouchClick: (element, handler, options) => this.attachTouchClick(element, handler, options),
            // 小程序相关 API
            setNavigationBarTitle: (title) => this.setMiniprogramNavTitle(title),
            showNavigationBarBackButton: (show) => this.showMiniprogramBackButton(show),
            navigateTo: (url) => this.miniprogramNavigateTo(url, pid),
            navigateBack: (delta) => this.miniprogramNavigateBack(delta, pid),
            switchTab: (index) => this.miniprogramSwitchTab(index, pid),
            closeMiniprogram: () => this.closeMiniprogram(pid)
        };

        // 受控能力：按声明权限挂载
        if (has('storage')) {
            ctx.storage = this.createPluginStorage(pid);
        }
        if (has('network')) {
            ctx.fetch = (url, options = {}) => this.pluginFetch(url, options, pid);
        }
        if (has('notify')) {
            ctx.notify = (title, options = {}) => this.pluginNotify(pid, title, options);
        }
        if (has('clipboard')) {
            ctx.clipboard = {
                write: (text) => this.clipboardWrite(text),
                read: () => this.clipboardRead()
            };
        }
        if (has('audio')) {
            ctx.playSound = (source) => this.playSound(pid, source);
        }
        if (has('theme')) {
            ctx.getTheme = () => this.getTheme();
            ctx.onThemeChange = (callback) => this.onThemeChange(pid, callback);
        }
        if (has('interplugin')) {
            ctx.sendToPlugin = (targetId, message) => this.sendToPlugin(pid, targetId, message);
            ctx.onPluginMessage = (callback) => this.onPluginMessage(pid, callback);
            ctx.getPlugin = (targetId) => this.getPluginInfo(targetId);
            ctx.listPlugins = () => this.listPluginsInfo();
        }
        if (has('timers')) {
            ctx.setTimeout = (fn, delay) => this.managedSetTimeout(pid, fn, delay);
            ctx.setInterval = (fn, delay) => this.managedSetInterval(pid, fn, delay);
            ctx.clearTimer = (id) => this.clearManagedTimer(pid, id);
        }
        if (has('dom')) {
            ctx.getMountContainer = (mount) => this.getMountContainer(mount);
        }

        return ctx;
    }

    /* 权限能力实现 */

    // ---- storage：命名空间隔离的本地存储 ----
    createPluginStorage(pid) {
        const prefix = `plugin:${pid}:storage:`;
        return {
            get: (key) => {
                try {
                    const v = localStorage.getItem(prefix + key);
                    return v === null ? null : JSON.parse(v);
                } catch (e) { return null; }
            },
            set: (key, value) => {
                try { localStorage.setItem(prefix + key, JSON.stringify(value)); } catch (e) {
                    console.warn(`[${pid}] storage.set 失败:`, e);
                }
            },
            remove: (key) => { localStorage.removeItem(prefix + key); },
            clear: () => {
                const toDel = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) toDel.push(k);
                }
                toDel.forEach(k => localStorage.removeItem(k));
            },
            keys: () => {
                const keys = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && k.startsWith(prefix)) keys.push(k.slice(prefix.length));
                }
                return keys;
            }
        };
    }

    // ---- network：受控 fetch（默认超时 15s） ----
    async pluginFetch(url, options, pid) {
        const timeout = options.timeout || 15000;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);
        try {
            const resp = await fetch(url, { ...options, signal: controller.signal });
            return resp;
        } catch (err) {
            console.warn(`[${pid}] fetch 失败:`, err.message);
            throw err;
        } finally {
            clearTimeout(timer);
        }
    }

    // ---- notify：浏览器通知 ----
    async pluginNotify(pid, title, options = {}) {
        if (!('Notification' in window)) {
            console.warn(`[${pid}] 浏览器不支持通知`);
            return false;
        }
        if (Notification.permission === 'default') {
            await Notification.requestPermission();
        }
        if (Notification.permission !== 'granted') return false;
        try {
            const n = new Notification(title, {
                body: options.body || '',
                icon: options.icon || '',
                tag: options.tag || `plugin-${pid}`
            });
            if (options.onclick) n.onclick = options.onclick;
            return true;
        } catch (e) {
            console.warn(`[${pid}] 通知发送失败:`, e);
            return false;
        }
    }

    // ---- clipboard：剪贴板 ----
    async clipboardWrite(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
        }
        
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        } catch (e) { return false; }
    }

    async clipboardRead() {
        if (navigator.clipboard && navigator.clipboard.readText) {
            try { return await navigator.clipboard.readText(); } catch (e) {}
        }
        return '';
    }

    // ---- audio：音频播放（url 或蜂鸣 { freq, duration, type }） ----
    playSound(pid, source) {
        try {
            if (typeof source === 'string') {
                const audio = new Audio(source);
                audio.play().catch(e => console.warn(`[${pid}] 音频播放失败:`, e));
                return audio;
            }
            // WebAudio 蜂鸣
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) { console.warn(`[${pid}] 不支持 WebAudio`); return null; }
            const ctx = new AC();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = source.type || 'sine';
            osc.frequency.value = source.freq || 440;
            const dur = (source.duration || 200) / 1000;
            gain.gain.setValueAtTime(source.volume || 0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
            osc.start();
            osc.stop(ctx.currentTime + dur);
            setTimeout(() => ctx.close(), dur * 1000 + 100);
            return osc;
        } catch (e) {
            console.warn(`[${pid}] playSound 失败:`, e);
            return null;
        }
    }

    // ---- theme：主题查询与监听 ----
    getTheme() {
        return document.documentElement.getAttribute('data-theme') || 'light';
    }

    onThemeChange(pid, callback) {
        if (!this.themeChangeHandlers.has(pid)) this.themeChangeHandlers.set(pid, new Set());
        this.themeChangeHandlers.get(pid).add(callback);
    }

    _setupThemeObserver() {
        
        const observer = new MutationObserver(() => {
            const theme = this.getTheme();
            for (const handlers of this.themeChangeHandlers.values()) {
                handlers.forEach(fn => {
                    try { fn(theme); } catch (e) { console.error('主题变更回调失败:', e); }
                });
            }
        });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    // ---- interplugin：插件间通信 ----
    sendToPlugin(fromPid, targetId, message) {
        const handlers = this.pluginMessageHandlers.get(targetId);
        if (!handlers || handlers.size === 0) return false;
        handlers.forEach(fn => {
            try { fn(fromPid, message); } catch (e) { console.error(`插件间消息回调失败 [${targetId}]:`, e); }
        });
        return true;
    }

    onPluginMessage(pid, callback) {
        if (!this.pluginMessageHandlers.has(pid)) this.pluginMessageHandlers.set(pid, new Set());
        this.pluginMessageHandlers.get(pid).add(callback);
    }

    getPluginInfo(targetId) {
        const p = this.plugins.get(targetId);
        if (!p) return null;
        return { id: p.id, name: p.name, version: p.version, description: p.description || '' };
    }

    listPluginsInfo() {
        return Array.from(this.plugins.values()).map(p => ({
            id: p.id, name: p.name, version: p.version, description: p.description || ''
        }));
    }

    // ---- timers：托管定时器（卸载时自动清理） ----
    managedSetTimeout(pid, fn, delay) {
        const id = setTimeout(() => {
            try { fn(); } catch (e) { console.error(`[${pid}] setTimeout 回调失败:`, e); }
            this._untrackTimer(pid, { id, type: 'timeout' });
        }, delay);
        this._trackTimer(pid, { id, type: 'timeout' });
        return id;
    }

    managedSetInterval(pid, fn, delay) {
        const id = setInterval(() => {
            try { fn(); } catch (e) { console.error(`[${pid}] setInterval 回调失败:`, e); }
        }, delay);
        this._trackTimer(pid, { id, type: 'interval' });
        return id;
    }

    clearManagedTimer(pid, id) {
        clearTimeout(id);
        clearInterval(id);
        this._untrackTimer(pid, { id });
    }

    _trackTimer(pid, timer) {
        if (!this.pluginTimers.has(pid)) this.pluginTimers.set(pid, new Set());
        this.pluginTimers.get(pid).add(timer);
    }

    _untrackTimer(pid, timer) {
        const set = this.pluginTimers.get(pid);
        if (!set) return;
        for (const t of set) {
            if (t.id === timer.id) { set.delete(t); break; }
        }
    }

    clearPluginTimers(pid) {
        const set = this.pluginTimers.get(pid);
        if (!set) return;
        set.forEach(({ id, type }) => {
            if (type === 'interval') clearInterval(id);
            else clearTimeout(id);
        });
        set.clear();
        this.pluginTimers.delete(pid);
    }

    // ---- dom：获取挂载点容器 ----
    getMountContainer(mount) {
        const map = {
            'toolbar': 'pluginToolbar',
            'sidebar': 'pluginSidebar',
            'floating': 'pluginFloatingContainer',
            'input-toolbar': 'pluginInputToolbar',
            'context-menu': 'pluginContextMenuItems'
        };
        const id = map[mount] || map['toolbar'];
        return document.getElementById(id);
    }

    // 悬浮按钮位置
    setFloatingPositionExternal(entryId, x, y) {
        const el = document.querySelector(`[data-entry-id="${entryId}"]`);
        if (!el) return false;
        el.style.position = 'fixed';
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.margin = '0';
        el.dataset.customPosition = '1';
        this.saveFloatingPosition(entryId, x + 'px', y + 'px');
        return true;
    }

    getFloatingPositionExternal(entryId) {
        const pos = this.floatingPositions[entryId];
        if (!pos) return null;
        return { x: parseFloat(pos.x), y: parseFloat(pos.y) };
    }

    
    cleanupPluginResources(pid) {
        this.clearPluginTimers(pid);
        this.themeChangeHandlers.delete(pid);
        this.pluginMessageHandlers.delete(pid);
    }

    openModal(ctx, pluginData) {
        const modal = document.createElement('div');
        modal.id = `plugin-modal-${pluginData.id}`;
        modal.className = 'gtp-modal';
        
        let content = '';
        if (pluginData.html) {
            content = pluginData.html;
        } else if (window[pluginData.ui.action]) {
            const result = window[pluginData.ui.action](ctx);
            if (result && result.innerHTML) {
                content = result.innerHTML;
            }
        }

        modal.innerHTML = `
            <div class="gtp-modal-overlay" onclick="window.PluginManager.closeModal('${pluginData.id}')"></div>
            <div class="gtp-modal-content">
                <div class="gtp-modal-header">
                    <h3>${pluginData.name}</h3>
                    <button class="gtp-modal-close" onclick="window.PluginManager.closeModal('${pluginData.id}')">×</button>
                </div>
                <div class="gtp-modal-body">${content}</div>
            </div>
        `;

        document.body.appendChild(modal);
        modal.style.display = 'flex';
        
        if (pluginData.js) {
            setTimeout(() => {
                if (window[`plugin_${pluginData.id}_init`]) {
                    window[`plugin_${pluginData.id}_init`](ctx);
                }
            }, 100);
        }
    }

    openModalInternal(dom, pluginData) {
        const modal = document.createElement('div');
        modal.id = `plugin-modal-${pluginData.id}`;
        modal.className = 'gtp-modal';
        
        modal.innerHTML = `
            <div class="gtp-modal-overlay" onclick="window.PluginManager.closeModal('${pluginData.id}')"></div>
            <div class="gtp-modal-content">
                <div class="gtp-modal-header">
                    <h3>${pluginData.name}</h3>
                    <button class="gtp-modal-close" onclick="window.PluginManager.closeModal('${pluginData.id}')">×</button>
                </div>
                <div class="gtp-modal-body"></div>
            </div>
        `;

        modal.querySelector('.gtp-modal-body').appendChild(dom);
        document.body.appendChild(modal);
        modal.style.display = 'flex';
    }

    closeModal(pluginId) {
        this.closeModalInternal(pluginId);
    }

    closeAllModals() {
        const modals = document.querySelectorAll('.gtp-modal');
        modals.forEach(modal => {
            const pluginId = modal.id.replace('plugin-modal-', '');
            this.closeModalInternal(pluginId);
        });
    }

    closeModalInternal(pluginId) {
        const modal = document.getElementById(`plugin-modal-${pluginId}`);
        if (modal) {
            modal.style.display = 'none';
            modal.remove();
        }

        if (window[`plugin_${pluginId}_destroy`]) {
            window[`plugin_${pluginId}_destroy`]();
        }
    }

    /* 悬浮可拖卡片 */

    openFloatingCard(config, pluginId) {
        const cfg = config || {};
        const id = 'fc-' + (cfg.id || (pluginId + '-' + Date.now()));
        const title = cfg.title || '卡片';
        const width = Math.max(160, Math.min(800, cfg.width || 320));
        const height = Math.max(80, Math.min(900, cfg.height || 220));
        const closable = cfg.closable !== false;
        const resizable = cfg.resizable === true;

        
        this.closeFloatingCard(id);

        const card = document.createElement('div');
        card.className = 'lxh-float-card';
        card.id = id;
        card.dataset.pluginId = pluginId;
        card.style.width = width + 'px';
        card.style.height = height + 'px';

        
        if (typeof cfg.x === 'number' && typeof cfg.y === 'number') {
            card.style.left = Math.max(0, Math.min(cfg.x, window.innerWidth - 100)) + 'px';
            card.style.top = Math.max(0, Math.min(cfg.y, window.innerHeight - 60)) + 'px';
        } else {
            const offset = (this._floatCardCount || 0) * 28;
            card.style.left = Math.max(12, (window.innerWidth - width) / 2 + offset) + 'px';
            card.style.top = Math.max(12, (window.innerHeight - height) / 2 + offset) + 'px';
        }
        this._floatCardCount = (this._floatCardCount || 0) + 1;

        
        const header = document.createElement('div');
        header.className = 'lxh-float-card-header';
        header.innerHTML = `<span class="lxh-float-card-title">${this.escapeHtml(title)}</span>`;
        if (closable) {
            const closeBtn = document.createElement('button');
            closeBtn.className = 'lxh-float-card-close';
            closeBtn.innerHTML = '&times;';
            closeBtn.title = '关闭';
            header.appendChild(closeBtn);
        }

        
        const body = document.createElement('div');
        body.className = 'lxh-float-card-body';

        card.appendChild(header);
        card.appendChild(body);
        document.body.appendChild(card);

        
        const content = cfg.content;
        if (content) {
            if (typeof content === 'string') {
                body.innerHTML = content;
            } else if (content instanceof HTMLElement) {
                body.appendChild(content);
            } else if (typeof content === 'function') {
                try { content(body); } catch (e) { console.error('悬浮卡片内容渲染失败:', e); }
            }
        }

        
        const cleanupDrag = this.makeCardDraggable(card, header);

        
        let cleanupResize = null;
        if (resizable) {
            cleanupResize = this.makeCardResizable(card);
        }
        
        if (closable) {
            const closeBtn = card.querySelector('.lxh-float-card-close');
            if (closeBtn) {
                closeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.closeFloatingCard(id);
                });
            }
        }

        
        card.style.animation = 'floatCardIn 0.24s cubic-bezier(0.22, 1, 0.36, 1) both';

        
        this.bringCardToFront(card);

        
        card.addEventListener('pointerdown', () => this.bringCardToFront(card), true);

        
        const onResize = () => this.clampCardPosition(card);
        window.addEventListener('resize', onResize);

        
        if (!this._floatCards) this._floatCards = new Map();
        this._floatCards.set(id, { card, pluginId, onResize, onClose: cfg.onClose, cleanupDrag, cleanupResize });

        console.log(`[悬浮卡片] 已打开: ${id}`);
        return id;
    }

    closeFloatingCard(cardId) {
        if (!this._floatCards) return false;
        const entry = this._floatCards.get(cardId);
        if (!entry) {
            
            const el = document.getElementById(cardId);
            if (el) el.remove();
            return false;
        }
        if (entry.onResize) {
            window.removeEventListener('resize', entry.onResize);
        }
        if (typeof entry.cleanupDrag === 'function') {
            try { entry.cleanupDrag(); } catch (e) { /* ignore */ }
        }
        if (typeof entry.cleanupResize === 'function') {
            try { entry.cleanupResize(); } catch (e) { /* ignore */ }
        }
        if (typeof entry.onClose === 'function') {
            try { entry.onClose(); } catch (e) { /* ignore */ }
        }
        entry.card.remove();
        this._floatCards.delete(cardId);
        console.log(`[悬浮卡片] 已关闭: ${cardId}`);
        return true;
    }

    closeAllFloatingCards(pluginId) {
        if (!this._floatCards) return;
        const ids = [];
        this._floatCards.forEach((entry, id) => {
            if (!pluginId || entry.pluginId === pluginId) ids.push(id);
        });
        ids.forEach(id => this.closeFloatingCard(id));
    }

    bringCardToFront(card) {
        if (!this._floatCards) return;
        let maxZ = 1000;
        this._floatCards.forEach(entry => {
            const z = parseInt(entry.card.style.zIndex || 1000, 10);
            if (z > maxZ) maxZ = z;
        });
        card.style.zIndex = String(maxZ + 1);
    }

    clampCardPosition(card) {
        const w = card.offsetWidth;
        const h = card.offsetHeight;
        const left = parseFloat(card.style.left) || 0;
        const top = parseFloat(card.style.top) || 0;
        let nx = Math.max(-w + 80, Math.min(left, window.innerWidth - 60));
        let ny = Math.max(0, Math.min(top, window.innerHeight - 40));
        if (nx !== left || ny !== top) {
            card.style.left = nx + 'px';
            card.style.top = ny + 'px';
        }
    }

    makeCardDraggable(card, handle) {
        let dragging = false;
        let startX = 0, startY = 0, origX = 0, origY = 0;

        const onDown = (e) => {
            if (e.target.classList.contains('lxh-float-card-close')) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            
            dragging = true;
            startX = e.clientX;
            startY = e.clientY;
            origX = parseFloat(card.style.left) || 0;
            origY = parseFloat(card.style.top) || 0;
            card.classList.add('dragging');
            
            e.preventDefault();
            e.stopPropagation();
        };

        const onMove = (e) => {
            if (!dragging) return;
            
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            const w = card.offsetWidth;
            const h = card.offsetHeight;
            let nx = origX + dx;
            let ny = origY + dy;
            
            nx = Math.max(-w + 120, Math.min(nx, window.innerWidth - 40));
            ny = Math.max(0, Math.min(ny, window.innerHeight - 40));
            card.style.left = nx + 'px';
            card.style.top = ny + 'px';
            
            e.preventDefault();
            e.stopPropagation();
        };

        const onUp = (e) => {
            if (!dragging) return;
            
            dragging = false;
            card.classList.remove('dragging');
            
            e.preventDefault();
            e.stopPropagation();
        };

        handle.addEventListener('pointerdown', onDown, { passive: false });
        document.addEventListener('pointermove', onMove, { passive: false });
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);

        // 返回清理函数：关闭时移除 document 级监听，防止监听器累积
        return () => {
            handle.removeEventListener('pointerdown', onDown);
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
        };
    }

    makeCardResizable(card) {
        const resizer = document.createElement('div');
        resizer.className = 'lxh-float-card-resizer';
        card.appendChild(resizer);

        let resizing = false;
        let startX = 0, startY = 0, startW = 0, startH = 0;

        const onDown = (e) => {
            resizing = true;
            startX = e.clientX;
            startY = e.clientY;
            startW = card.offsetWidth;
            startH = card.offsetHeight;
            e.preventDefault();
            e.stopPropagation();
        };

        const onMove = (e) => {
            if (!resizing) return;
            const w = Math.max(160, startW + (e.clientX - startX));
            const h = Math.max(80, startH + (e.clientY - startY));
            card.style.width = w + 'px';
            card.style.height = h + 'px';
            e.preventDefault();
            e.stopPropagation();
        };

        const onUp = (e) => {
            resizing = false;
            e.preventDefault();
            e.stopPropagation();
        };

        resizer.addEventListener('pointerdown', onDown, { passive: false });
        document.addEventListener('pointermove', onMove, { passive: false });
        document.addEventListener('pointerup', onUp);
        document.addEventListener('pointercancel', onUp);

        // 返回清理函数：卡片关闭时移除 document 级监听
        return () => {
            resizer.removeEventListener('pointerdown', onDown);
            document.removeEventListener('pointermove', onMove);
            document.removeEventListener('pointerup', onUp);
            document.removeEventListener('pointercancel', onUp);
        };
    }

    removePlugin(pluginId) {
        const cssEl = document.getElementById(`plugin-css-${pluginId}`);
        if (cssEl) cssEl.remove();

        const jsEl = document.getElementById(`plugin-js-${pluginId}`);
        if (jsEl) jsEl.remove();

        this.closeModalInternal(pluginId);
        this.closeAllFloatingCards(pluginId);

        const toolbarContainer = document.getElementById('pluginToolbar');
        if (toolbarContainer) {
            const btn = toolbarContainer.querySelector(`[data-plugin-id="${pluginId}"]`);
            if (btn) btn.remove();
        }

        const sidebarContainer = document.getElementById('pluginSidebar');
        if (sidebarContainer) {
            const btn = sidebarContainer.querySelector(`[data-plugin-id="${pluginId}"]`);
            if (btn) btn.remove();
        }

        const floatingContainer = document.getElementById('pluginFloatingContainer');
        if (floatingContainer) {
            floatingContainer.querySelectorAll(`[data-plugin-id="${pluginId}"], [data-owner-plugin="${pluginId}"]`).forEach(el => el.remove());
        }

        const inputToolbar = document.getElementById('pluginInputToolbar');
        if (inputToolbar) {
            inputToolbar.querySelectorAll(`[data-plugin-id="${pluginId}"], [data-owner-plugin="${pluginId}"]`).forEach(el => el.remove());
        }

        this.unregisterHooks(pluginId);
        this.loadedPlugins.delete(pluginId);
        this.plugins.delete(pluginId);
        
        this.removeEntriesByOwner(pluginId);
        
        this.cleanupPluginResources(pluginId);
        this.savePluginsData();
        console.log(`插件 ${pluginId} 已移除`);
    }

    togglePlugin(pluginId) {
        const settings = this.getPluginSettings(pluginId);
        settings.enabled = !settings.enabled;
        this.savePluginSettings();

        const pluginData = this.plugins.get(pluginId);
        if (pluginData) {
            const isThemePlugin = pluginData.category === 'theme' || pluginData.type === 'theme';
            if (settings.enabled) {
                if (isThemePlugin) {
                    // 主题互斥：启用当前主题时，自动关闭其他已启用的主题插件
                    this.plugins.forEach((other, otherId) => {
                        if (otherId !== pluginId && (other.category === 'theme' || other.type === 'theme')) {
                            const otherSettings = this.getPluginSettings(otherId);
                            if (otherSettings.enabled) {
                                otherSettings.enabled = false;
                                this.disablePlugin(otherId);
                            }
                        }
                    });
                    this.savePluginSettings();
                }
                this.applyPlugin(pluginData);
            } else {
                
                this.disablePlugin(pluginId);
            }
        }

        this.refreshPluginList();
        return settings.enabled;
    }

    
    disablePlugin(pluginId) {
        const cssEl = document.getElementById(`plugin-css-${pluginId}`);
        if (cssEl) cssEl.remove();
        const jsEl = document.getElementById(`plugin-js-${pluginId}`);
        if (jsEl) jsEl.remove();
        this.closeModalInternal(pluginId);
        ['pluginToolbar', 'pluginSidebar', 'pluginFloatingContainer', 'pluginInputToolbar'].forEach(id => {
            const c = document.getElementById(id);
            if (c) c.querySelectorAll(`[data-plugin-id="${pluginId}"]`).forEach(el => el.remove());
        });
        document.querySelectorAll(`[data-owner-plugin="${pluginId}"]`).forEach(el => el.remove());
        this.removeEntriesByOwner(pluginId);
        this.unregisterHooks(pluginId);
        this.loadedPlugins.delete(pluginId);
        // 主题插件：恢复深浅模式与默认图片
        this.restoreThemeMode();
        this.restoreThemeImages();
        this.cleanupPluginResources(pluginId);
        console.log(`插件 ${pluginId} 已禁用`);
    }

    applyThemeMode(pluginData) {
        // 主题插件可声明锁定深浅模式：themeMode: 'light' | 'dark'
        const mode = pluginData.themeMode || pluginData.mode;
        if (!mode || (mode !== 'light' && mode !== 'dark')) return;
        const html = document.documentElement;
        if (this._themeModeRestore === undefined) {
            this._themeModeRestore = html.getAttribute('data-theme') || 'light';
        }
        html.setAttribute('data-theme', mode);
    }

    restoreThemeMode() {
        if (this._themeModeRestore === undefined) return;
        document.documentElement.setAttribute('data-theme', this._themeModeRestore);
        this._themeModeRestore = undefined;
    }

    applyThemeImages(pluginData) {
        // 主题插件替换默认图片：replaceImages: { "选择器": "assets/图片名" }
        const map = pluginData.replaceImages || pluginData.imageMap;
        if (!map || typeof map !== 'object') return;
        if (!this._imageRestore) this._imageRestore = [];
        const assets = pluginData._assets || {};
        Object.entries(map).forEach(([selector, assetName]) => {
            const src = assets[assetName] || assetName;
            if (!src || typeof src !== 'string') return;
            document.querySelectorAll(selector).forEach(el => {
                const isImg = el.tagName === 'IMG';
                const orig = isImg ? (el.getAttribute('src') || '') : (el.style.backgroundImage || '');
                this._imageRestore.push({ el, isImg, orig });
                if (isImg) {
                    el.setAttribute('src', src);
                } else {
                    el.style.backgroundImage = `url("${src}")`;
                }
            });
        });
    }

    restoreThemeImages() {
        if (!this._imageRestore) return;
        this._imageRestore.forEach(({ el, isImg, orig }) => {
            if (!el || !el.isConnected) return;
            if (isImg) {
                el.setAttribute('src', orig);
            } else {
                el.style.backgroundImage = orig;
            }
        });
        this._imageRestore = [];
    }

    getPluginSettings(pluginId) {
        if (!this.pluginSettings[pluginId]) {
            const pluginData = this.plugins.get(pluginId);
            // 主题类插件默认关闭，需用户在插件中心手动开启
            const isThemePlugin = pluginData && (pluginData.category === 'theme' || pluginData.type === 'theme');
            const defaultSettings = { enabled: !isThemePlugin };
            if (pluginData && pluginData.settings) {
                pluginData.settings.forEach(setting => {
                    defaultSettings[setting.key] = setting.default;
                });
            }
            this.pluginSettings[pluginId] = defaultSettings;
        }
        return this.pluginSettings[pluginId];
    }

    setPluginSetting(pluginId, key, value) {
        const settings = this.getPluginSettings(pluginId);
        settings[key] = value;
        this.savePluginSettings();
    }

    registerHooks(pluginId, hooks) {
        for (const [hookName, handler] of Object.entries(hooks)) {
            if (!this.hooks[hookName]) {
                this.hooks[hookName] = [];
            }
            this.hooks[hookName].push({ pluginId, handler });
        }
    }

    unregisterHooks(pluginId) {
        for (const hookName of Object.keys(this.hooks)) {
            this.hooks[hookName] = this.hooks[hookName].filter(h => h.pluginId !== pluginId);
        }
    }

    async triggerHook(hookName, ...args) {
        const handlers = this.hooks[hookName] || [];
        for (const { handler } of handlers) {
            try {
                if (typeof handler === 'function') {
                    await handler(...args);
                }
            } catch (e) {
                console.error(`钩子 ${hookName} 执行失败:`, e);
            }
        }
    }

    refreshPluginList() {
        if (window.SettingsManager && window.SettingsManager.renderPluginList) {
            window.SettingsManager.renderPluginList();
        }
    }

    getAllPlugins() {
        return Array.from(this.plugins.values()).map(plugin => ({
            ...plugin,
            settings: this.getPluginSettings(plugin.id)
        }));
    }

    /* 统一入口注册 */

    registerStaticEntry(pluginData) {
        const ui = pluginData.ui;
        if (!ui) return;
        const mount = ui.mount || 'toolbar';
        const entry = {
            id: `static:${pluginData.id}`,
            ownerPlugin: pluginData.id,
            mount,
            label: ui.label || pluginData.name,
            icon: ui.icon || '',
            action: ui.action,
            category: ui.category || pluginData.name,
            order: ui.order || 0,
            source: 'static',
            pluginData
        };
        
        this.entries.set(entry.id, entry);
    }

    
    registerEntry(config) {
        if (!config || !config.mount) {
            console.warn('registerEntry: 缺少 mount 参数', config);
            return null;
        }
        const id = config.id
            ? (config.source === 'static' ? config.id : `dynamic:${config.id}`)
            : `dynamic:auto:${++this.entryCounter}`;

        const entry = {
            id,
            ownerPlugin: config.ownerPlugin || 'unknown',
            mount: config.mount,
            label: config.label || '未命名入口',
            icon: config.icon || '',
            action: config.action,
            category: config.category || '插件',
            order: config.order || 0,
            source: config.source || 'dynamic',
            pluginData: config.pluginData || null
        };

        
        if (this.entries.has(id)) {
            this.removeEntryDom(id);
        }
        this.entries.set(id, entry);
        this.mountDynamicEntry(entry);
        return id;
    }

    removeEntry(entryId) {
        if (!this.entries.has(entryId)) return false;
        this.removeEntryDom(entryId);
        this.entries.delete(entryId);
        return true;
    }

    updateEntry(entryId, patch) {
        const entry = this.entries.get(entryId);
        if (!entry) return false;
        Object.assign(entry, patch);
        
        this.removeEntryDom(entryId);
        this.mountDynamicEntry(entry);
        return true;
    }

    getEntries(filter = null) {
        let list = Array.from(this.entries.values());
        if (filter) {
            if (filter.mount) list = list.filter(e => e.mount === filter.mount);
            if (filter.ownerPlugin) list = list.filter(e => e.ownerPlugin === filter.ownerPlugin);
            if (filter.source) list = list.filter(e => e.source === filter.source);
        }
        return list.sort((a, b) => (a.order || 0) - (b.order || 0));
    }

    removeEntriesByOwner(pluginId) {
        const toRemove = [];
        for (const [id, entry] of this.entries) {
            if (entry.ownerPlugin === pluginId) toRemove.push(id);
        }
        toRemove.forEach(id => this.removeEntry(id));
    }

    
    mountDynamicEntry(entry) {
        if (entry.mount === 'panel' || entry.mount === 'context-menu') return;

        const el = document.createElement('button');
        el.className = `plugin-btn plugin-btn-${entry.mount}`;
        el.dataset.entryId = entry.id;
        el.dataset.ownerPlugin = entry.ownerPlugin;
        el.title = entry.label;

        if (entry.icon) {
            const isUrl = entry.icon.startsWith('http://') || entry.icon.startsWith('https://') || entry.icon.startsWith('data:') || entry.icon.startsWith('blob:');
            const iconHtml = isUrl 
                ? `<img src="${entry.icon}" class="plugin-btn-icon-img" />`
                : `<i class="${entry.icon}"></i>`;
            if (entry.mount === 'toolbar' || entry.mount === 'floating' || entry.mount === 'input-toolbar') {
                el.innerHTML = iconHtml;
            } else {
                el.innerHTML = iconHtml + `<span>${entry.label}</span>`;
            }
        } else {
            el.textContent = entry.label;
        }

        el.addEventListener('click', (e) => {
            
            if (el.dataset.justDragged === '1') {
                e.stopPropagation();
                e.preventDefault();
                return;
            }
            e.stopPropagation();
            this.handleEntryClick(entry);
        });

        this.attachToMountPoint(el, entry.mount);

        
        if (entry.mount === 'floating') {
            this.restoreFloatingPosition(el, entry.id);
            this.makeFloatingDraggable(el, entry.id);
        }
    }

    removeEntryDom(entryId) {
        const el = document.querySelector(`[data-entry-id="${entryId}"]`);
        if (el) el.remove();
    }

    /* 悬浮按钮拖拽 */

    loadFloatingPositions() {
        try {
            return JSON.parse(localStorage.getItem('lxh_floating_positions') || '{}');
        } catch (e) {
            return {};
        }
    }

    saveFloatingPositions() {
        try {
            localStorage.setItem('lxh_floating_positions', JSON.stringify(this.floatingPositions));
        } catch (e) {
            console.warn('保存悬浮按钮位置失败:', e);
        }
    }

    saveFloatingPosition(entryId, x, y) {
        this.floatingPositions[entryId] = { x, y };
        this.saveFloatingPositions();
    }

    
    restoreFloatingPosition(el, entryId) {
        const pos = this.floatingPositions[entryId];
        if (!pos) return;
        el.style.position = 'fixed';
        el.style.left = pos.x;
        el.style.top = pos.y;
        el.style.right = 'auto';
        el.style.bottom = 'auto';
        el.style.margin = '0';
        el.dataset.customPosition = '1';
    }

    
    resetFloatingPosition(entryId) {
        delete this.floatingPositions[entryId];
        this.saveFloatingPositions();
        const el = document.querySelector(`[data-entry-id="${entryId}"]`);
        if (el) {
            el.style.position = '';
            el.style.left = '';
            el.style.top = '';
            el.style.right = '';
            el.style.bottom = '';
            el.style.margin = '';
            delete el.dataset.customPosition;
        }
    }

    
    makeFloatingDraggable(el, entryId) {
        if (el.dataset.draggable === '1') return;
        el.dataset.draggable = '1';

        let dragging = false;
        let moved = false;
        let startX = 0, startY = 0;
        let origX = 0, origY = 0;
        let pointerId = null;

        const onDown = (e) => {
            
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            dragging = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;
            const rect = el.getBoundingClientRect();
            origX = rect.left;
            origY = rect.top;
            pointerId = e.pointerId;
            try { el.setPointerCapture(pointerId); } catch (_) {}
            e.preventDefault();
        };

        const onMove = (e) => {
            if (!dragging) return;
            const dx = e.clientX - startX;
            const dy = e.clientY - startY;
            
            if (!moved && Math.hypot(dx, dy) > 4) {
                moved = true;
                el.classList.add('dragging');
                
                el.style.position = 'fixed';
                el.style.left = origX + 'px';
                el.style.top = origY + 'px';
                el.style.right = 'auto';
                el.style.bottom = 'auto';
                el.style.margin = '0';
            }
            if (moved) {
                const w = el.offsetWidth;
                const h = el.offsetHeight;
                let nx = origX + dx;
                let ny = origY + dy;
                
                nx = Math.max(-w / 2, Math.min(nx, window.innerWidth - w / 2));
                ny = Math.max(-h / 2, Math.min(ny, window.innerHeight - h / 2));
                el.style.left = nx + 'px';
                el.style.top = ny + 'px';
            }
        };

        const onUp = (e) => {
            if (!dragging) return;
            dragging = false;
            try { el.releasePointerCapture(pointerId); } catch (_) {}
            pointerId = null;
            el.classList.remove('dragging');
            if (moved) {
                
                this.saveFloatingPosition(entryId, el.style.left, el.style.top);
                el.dataset.customPosition = '1';
                
                el.dataset.justDragged = '1';
                setTimeout(() => { delete el.dataset.justDragged; }, 50);
            }
        };

        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
    }

    
    clampFloatingPositions() {
        let changed = false;
        for (const [entryId, pos] of Object.entries(this.floatingPositions)) {
            const el = document.querySelector(`[data-entry-id="${entryId}"]`);
            if (!el) continue;
            const w = el.offsetWidth || 44;
            const h = el.offsetHeight || 44;
            let x = parseFloat(pos.x);
            let y = parseFloat(pos.y);
            let nx = Math.max(-w / 2, Math.min(x, window.innerWidth - w / 2));
            let ny = Math.max(-h / 2, Math.min(y, window.innerHeight - h / 2));
            if (nx !== x || ny !== y) {
                el.style.left = nx + 'px';
                el.style.top = ny + 'px';
                this.floatingPositions[entryId] = { x: nx + 'px', y: ny + 'px' };
                changed = true;
            }
        }
        if (changed) this.saveFloatingPositions();
    }

    
    handleEntryClick(entry) {
        const pluginData = this.plugins.get(entry.ownerPlugin) || entry.pluginData || { id: entry.ownerPlugin, name: entry.label, ui: {} };
        const ctx = this.createContext(pluginData);

        if (entry.mount === 'modal' || (entry.pluginData && entry.pluginData.ui && entry.pluginData.ui.mount === 'modal')) {
            this.openModal(ctx, entry.pluginData || pluginData);
            return;
        }
        if (typeof entry.action === 'function') {
            try {
                entry.action(ctx, this.currentMessageContext);
            } catch (err) {
                console.error(`入口 ${entry.id} 执行失败:`, err);
            }
        } else if (typeof entry.action === 'string' && window[entry.action]) {
            window[entry.action](ctx, this.currentMessageContext);
        } else {
            this.API.showToast(`入口 "${entry.label}" 未定义 action`, 'info');
        }
    }

    /* 小程序运行时 */

    _miniprogramState = {
        currentPluginId: null,
        pages: [],
        pageStack: [],
        currentTabIndex: 0,
        tabBarConfig: null
    };

    openMiniprogram(pluginData) {
        const container = document.getElementById('miniprogramContainer');
        if (!container) return;

        this.closeMiniprogramDrawer();

        const state = this._miniprogramState;
        state.currentPluginId = pluginData.id;
        state.pageStack = [];
        state.currentTabIndex = 0;
        state.tabBarConfig = pluginData.tabBar || null;
        state.pages = Array.isArray(pluginData.pages) ? pluginData.pages : [];

        const titleEl = document.getElementById('miniprogramNavTitle');
        if (titleEl) titleEl.textContent = pluginData.name || '小程序';

        const backBtn = document.getElementById('miniprogramNavBack');
        if (backBtn) backBtn.classList.add('hidden');

        // 渲染tabBar
        this.renderMiniprogramTabbar(pluginData);

        // 渲染首页
        this.renderMiniprogramHome(pluginData);

        container.classList.add('show');
    }

    closeMiniprogram() {
        const container = document.getElementById('miniprogramContainer');
        if (container) {
            // 清理 pageEl 上的 MutationObserver
            const pageEl = container.querySelector('.miniprogram-page');
            if (pageEl) {
                this.disconnectPluginImages(pageEl);
            }
            container.classList.remove('show');
        }
        this._miniprogramState.currentPluginId = null;
        this._miniprogramState.pageStack = [];
    }

    renderMiniprogramTabbar(pluginData) {
        const tabbar = document.getElementById('miniprogramTabbar');
        const tabbarList = document.getElementById('miniprogramTabbarList');
        if (!tabbar || !tabbarList) return;

        const tabBarConfig = pluginData.tabBar;
        if (!tabBarConfig || !Array.isArray(tabBarConfig.list) || tabBarConfig.list.length < 2) {
            tabbar.style.display = 'none';
            return;
        }

        tabbar.style.display = 'flex';
        tabbarList.innerHTML = tabBarConfig.list.map((tab, idx) => {
            const isIconUrl = tab.iconPath && (tab.iconPath.startsWith('http') || tab.iconPath.startsWith('data:') || tab.iconPath.startsWith('blob:'));
            const iconHtml = tab.iconPath
                ? (isIconUrl ? `<img src="${this.escapeHtml(tab.iconPath)}" class="tab-icon" />` : `<i class="${tab.iconPath}"></i>`)
                : `<i class="fas fa-circle"></i>`;
            return `<div class="miniprogram-tabbar-item${idx === 0 ? ' active' : ''}" data-tab-index="${idx}">
                ${iconHtml}
                <span>${this.escapeHtml(tab.text || '')}</span>
            </div>`;
        }).join('');

        tabbarList.querySelectorAll('.miniprogram-tabbar-item').forEach(item => {
            item.addEventListener('click', () => {
                const idx = parseInt(item.dataset.tabIndex);
                this.miniprogramSwitchTab(idx, pluginData.id);
            });
        });
    }

    fixPluginImages(container) {
        if (!container) return;
        const fix = (img) => {
            if (!img.src) return;
            if (img.src.startsWith('http://')) {
                img.src = 'https://' + img.src.substring(7);
            } else if (img.src.startsWith('//')) {
                img.src = 'https:' + img.src;
            }
        };
        const imgs = container.querySelectorAll('img');
        for (let i = 0; i < imgs.length; i++) fix(imgs[i]);
        
        if (!container._miniprogramImageObserver) {
            container._miniprogramImageObserver = new MutationObserver((mutations) => {
                for (const m of mutations) {
                    if (m.type === 'childList') {
                        m.addedNodes.forEach((n) => {
                            if (n.nodeType === 1) {
                                if (n.tagName === 'IMG') fix(n);
                                const sub = n.querySelectorAll && n.querySelectorAll('img');
                                if (sub) for (let i = 0; i < sub.length; i++) fix(sub[i]);
                            }
                        });
                    } else if (m.type === 'attributes' && m.attributeName === 'src') {
                        fix(m.target);
                    }
                }
            });
            container._miniprogramImageObserver.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        }
    }

    disconnectPluginImages(container) {
        if (container && container._miniprogramImageObserver) {
            container._miniprogramImageObserver.disconnect();
            container._miniprogramImageObserver = null;
        }
    }

    _cleanupMiniprogramGlobalListeners() {
        // 预留：清理插件累积的全局命名引用
    }

    renderMiniprogramHome(pluginData) {
        const pageContainer = document.getElementById('miniprogramPageContainer');
        if (!pageContainer) return;

        // 清理旧页面上的 MutationObserver
        const oldPageEl = pageContainer.querySelector('.miniprogram-page');
        if (oldPageEl) {
            this.disconnectPluginImages(oldPageEl);
        }
        
        // 清理全局 document 监听器
        this._cleanupMiniprogramGlobalListeners();
        
        pageContainer.innerHTML = '';

        if (pluginData.pages && pluginData.pages.length > 0 && pluginData.tabBar && pluginData.tabBar.list) {
            // 多页面tabBar模式：渲染所有页面，激活第一个
            pluginData.pages.forEach((page, idx) => {
                const pageEl = document.createElement('div');
                pageEl.className = `miniprogram-page${idx === 0 ? ' active' : ''}`;
                pageEl.dataset.pageIndex = idx;
                if (page.content) pageEl.innerHTML = page.content;
                pageContainer.appendChild(pageEl);
            });
        } else {
            // 单页面模式：使用html或action渲染
            const pageEl = document.createElement('div');
            pageEl.className = 'miniprogram-page active';
            
            if (pluginData.html) {
                pageEl.innerHTML = pluginData.html;
            } else if (pluginData.ui && pluginData.ui.action && typeof window[pluginData.ui.action] === 'function') {
                const ctx = this.createContext(pluginData);
                const self = this;
                
                // 拦截 openFloatingCard：插件调用此方法时，将内容渲染到全屏容器而非悬浮卡片
                ctx.openFloatingCard = function(config) {
                    const cfg = config || {};
                    const content = cfg.content;
                    if (content) {
                        // 内容元素赋id
                        if (cfg.id && !content.id) {
                            content.id = cfg.id;
                        }
                        pageEl.innerHTML = '';
                        if (typeof content === 'string') {
                            pageEl.innerHTML = content;
                        } else if (content instanceof HTMLElement) {
                            pageEl.appendChild(content);
                        } else if (typeof content === 'function') {
                            try { content(pageEl); } catch (e) { console.error('小程序内容渲染失败:', e); }
                        }
                    }
                    // 绑定关闭回调
                    if (cfg.onClose) {
                        pageEl._miniprogramOnClose = cfg.onClose;
                    }
                    // 图片修复
                    self.fixPluginImages(pageEl);
                };
                
                // 拦截 closeFloatingCard：关闭全屏
                ctx.closeFloatingCard = function() {
                    self.closeMiniprogram();
                };
                
                try {
                    window[pluginData.ui.action](ctx);
                } catch (e) {
                    console.error('小程序页面渲染失败:', e);
                }
            }
            pageContainer.appendChild(pageEl);
        }

        // 执行插件JS
        if (pluginData.js) {
            const ctx = this.createContext(pluginData);
            setTimeout(() => {
                if (window[`plugin_${pluginData.id}_init`]) {
                    try {
                        window[`plugin_${pluginData.id}_init`](ctx);
                    } catch (e) {
                        console.error('小程序初始化JS执行失败:', e);
                    }
                }
            }, 50);
        }
    }

    setMiniprogramNavTitle(title) {
        const titleEl = document.getElementById('miniprogramNavTitle');
        if (titleEl && title) titleEl.textContent = title;
    }

    showMiniprogramBackButton(show) {
        const backBtn = document.getElementById('miniprogramNavBack');
        if (backBtn) {
            if (show) {
                backBtn.classList.remove('hidden');
            } else {
                backBtn.classList.add('hidden');
            }
        }
    }

    miniprogramNavigateTo(url, pluginId) {
        const state = this._miniprogramState;
        if (state.currentPluginId !== pluginId) return;
        console.log('[小程序] navigateTo:', url);
        // 简化实现：预留接口
    }

    miniprogramNavigateBack(delta, pluginId) {
        const state = this._miniprogramState;
        if (state.currentPluginId !== pluginId) return;
        console.log('[小程序] navigateBack:', delta || 1);
    }

    miniprogramSwitchTab(index, pluginId) {
        const state = this._miniprogramState;
        if (state.currentPluginId !== pluginId) return;
        if (!state.tabBarConfig || !state.tabBarConfig.list) return;

        const tabIdx = parseInt(index);
        if (isNaN(tabIdx) || tabIdx < 0 || tabIdx >= state.tabBarConfig.list.length) return;

        state.currentTabIndex = tabIdx;

        // tabBar激活状态
        document.querySelectorAll('.miniprogram-tabbar-item').forEach((item, i) => {
            item.classList.toggle('active', i === tabIdx);
        });

        // 更新页面显示
        const pages = document.querySelectorAll('#miniprogramPageContainer .miniprogram-page');
        pages.forEach((page, i) => {
            page.classList.toggle('active', i === tabIdx);
        });

        // 更新标题
        const tab = state.tabBarConfig.list[tabIdx];
        if (tab && tab.text) {
            this.setMiniprogramNavTitle(tab.text);
        }
    }

    /* 小程序抽屉面板 */

    openMiniprogramDrawer() {
        const drawer = document.getElementById('miniprogramDrawer');
        const mask = document.getElementById('miniprogramDrawerMask');
        if (drawer) drawer.classList.add('show');
        if (mask) mask.classList.add('show');
        // 每次打开抽屉都清缓存，确保显示最新数据
        this._miniprogramCache = null;
        this._miniprogramCacheTime = 0;
        this.autoLoadMiniprograms().then(() => {
            const searchInput = document.getElementById('miniprogramSearch');
            this.renderMiniprogramList(searchInput ? searchInput.value : '');
        });
    }

    closeMiniprogramDrawer() {
        const drawer = document.getElementById('miniprogramDrawer');
        const mask = document.getElementById('miniprogramDrawerMask');
        if (drawer) drawer.classList.remove('show');
        if (mask) mask.classList.remove('show');
    }

    renderMiniprogramList(filter = '') {
        const listEl = document.getElementById('miniprogramList');
        if (!listEl) return;

        const kw = (filter || '').trim().toLowerCase();

        // 筛选出小程序类型插件
        const miniprograms = Array.from(this.plugins.values()).filter(p => {
            return p.type === 'miniprogram' ||
                   (p.ui && p.ui.mobileMode === 'miniprogram') ||
                   p._source === 'miniprograms';
        });

        // 搜索筛选
        const filtered = kw
            ? miniprograms.filter(p => {
                const name = (p.name || '').toLowerCase();
                const id = (p.id || '').toLowerCase();
                const desc = (p.description || '').toLowerCase();
                return name.includes(kw) || id.includes(kw) || desc.includes(kw);
            })
            : miniprograms;

        if (filtered.length === 0) {
            listEl.innerHTML = kw
                ? '<div class="forum-empty">未找到相关小程序</div>'
                : '<div class="forum-empty">暂无小程序</div>';
            return;
        }

        listEl.innerHTML = filtered.map(p => {
            const icon = p.ui && p.ui.icon ? p.ui.icon : 'fas fa-mobile-alt';
            const isIconUrl = icon && (icon.startsWith('http') || icon.startsWith('data:') || icon.startsWith('blob:'));
            const iconHtml = isIconUrl
                ? `<img src="${this.escapeHtml(icon)}" />`
                : `<i class="${icon}"></i>`;
            const typeBadge = p.type === 'miniprogram'
                ? '<span class="miniprogram-type-badge" title="纯小程序">M</span>'
                : '<span class="miniprogram-type-badge adaptive" title="多端适配">A</span>';
            return `<div class="miniprogram-item" data-plugin-id="${p.id}">
                <div class="miniprogram-item-icon">${iconHtml}${typeBadge}</div>
                <div class="miniprogram-item-name">${this.escapeHtml(p.name || p.id)}</div>
            </div>`;
        }).join('');

        listEl.querySelectorAll('.miniprogram-item').forEach(item => {
            item.addEventListener('click', () => {
                const pid = item.dataset.pluginId;
                const pluginData = this.plugins.get(pid);
                if (pluginData) {
                    this.handlePluginClick(pluginData);
                }
            });
        });
    }

    /* 插件中心抽屉 */

    openPluginCenter() {
        const panel = document.getElementById('pluginCenterPanel');
        if (panel) {
            this.renderPluginCenter();
            panel.classList.add('open');
        }
    }

    closePluginCenter() {
        const panel = document.getElementById('pluginCenterPanel');
        if (panel) panel.classList.remove('open');
    }

    /* 插件市场 */

    // 插件市场分类（与后端 PLUGIN_CATEGORIES 对应）
    static PLUGIN_MARKET_CATS = [
        { id: 'tools', label: '工具', icon: 'fas fa-wrench' },
        { id: 'fun', label: '娱乐', icon: 'fas fa-gamepad' },
        { id: 'chat', label: '聊天', icon: 'fas fa-comments' },
        { id: 'theme', label: '主题', icon: 'fas fa-palette' },
        { id: 'media', label: '媒体', icon: 'fas fa-photo-video' },
        { id: 'other', label: '其他', icon: 'fas fa-box' }
    ];

    getMarketCatInfo(catId) {
        const found = PluginManager.PLUGIN_MARKET_CATS.find(c => c.id === catId);
        return found || PluginManager.PLUGIN_MARKET_CATS[PluginManager.PLUGIN_MARKET_CATS.length - 1];
    }

    // 打开插件市场
    openPluginMarket() {
        const panel = document.getElementById('pluginMarketPanel');
        if (!panel) return;
        this.renderMarketCats();
        panel.classList.add('open');
        this.renderMarketList(
            document.getElementById('pluginMarketSearch')?.value || '',
            this._marketActiveCat || 'all'
        );
    }

    closePluginMarket() {
        const panel = document.getElementById('pluginMarketPanel');
        if (panel) panel.classList.remove('open');
    }

    // 渲染分类栏
    renderMarketCats() {
        const wrap = document.getElementById('pluginMarketCats');
        if (!wrap) return;
        const active = this._marketActiveCat || 'all';
        const html = [
            { id: 'all', label: '全部' },
            ...PluginManager.PLUGIN_MARKET_CATS
        ].map(c => `
            <button class="plugin-market-cat ${c.id === active ? 'active' : ''}" data-cat="${c.id}">
                ${c.label}
            </button>
        `).join('');
        wrap.innerHTML = html;
        wrap.querySelectorAll('.plugin-market-cat').forEach(btn => {
            btn.addEventListener('click', () => {
                this._marketActiveCat = btn.dataset.cat;
                this.renderMarketCats();
                this.renderMarketList(
                    document.getElementById('pluginMarketSearch')?.value || '',
                    this._marketActiveCat
                );
            });
        });
    }

    // 获取市场插件列表（后端 API + manifest 合并）
    async fetchMarketPlugins() {
        // 在线插件 manifest（名称/描述/图标）
        const online = await this.fetchOnlinePlugins();
        const manifestMap = new Map();
        if (Array.isArray(online)) {
            online.forEach(p => {
                if (p._filename) manifestMap.set(p._filename, p);
            });
        }

        let marketMeta = [];
        try {
            const resp = await fetch('/api/plugins/market', { cache: 'no-store' });
            if (resp.ok) {
                const data = await resp.json();
                if (data.success) marketMeta = data.plugins || [];
            }
        } catch (e) {
            console.warn('插件市场 API 不可用，回退到目录扫描:', e);
        }

        // API 可用：用市场元数据 + manifest 合并
        if (marketMeta.length > 0) {
            return marketMeta.map(m => {
                const manifest = manifestMap.get(m.filename) || null;
                return {
                    ...m,
                    name: manifest ? (manifest.name || manifest.id || m.filename) : (m.filename || '').replace(/\.(ctpark|mlpack)$/i, ''),
                    version: manifest ? (manifest.version || '') : '',
                    description: manifest ? (manifest.description || m.note || '') : (m.note || ''),
                    ui: manifest ? (manifest.ui || null) : null,
                    pluginId: manifest ? manifest.id : ''
                };
            });
        }

        // API 不可用：纯目录扫描结果（保持原有在线插件能力）
        return (online || []).map(p => ({
            filename: p._filename || '',
            category: 'other',
            author: '',
            note: '',
            uploadTime: 0,
            size: 0,
            downloads: 0,
            name: p.name || p.id || p._filename || '',
            version: p.version || '',
            description: p.description || '',
            ui: p.ui || null,
            pluginId: p.id || ''
        }));
    }

    // 渲染市场列表
    async renderMarketList(filter = '', category = 'all') {
        const list = document.getElementById('pluginMarketList');
        if (!list) return;

        list.innerHTML = `
            <div class="plugin-online-loading">
                <div class="plugin-online-spinner"></div>
                <span>加载插件市场中...</span>
            </div>
        `;

        const plugins = await this.fetchMarketPlugins();
        if (plugins === null) {
            list.innerHTML = `
                <div class="plugin-online-empty">
                    <i class="fas fa-exclamation-triangle"></i>
                    <div>加载失败，请点击刷新重试</div>
                </div>
            `;
            return;
        }

        const kw = (filter || '').trim().toLowerCase();
        let filtered = plugins;
        if (category && category !== 'all') {
            filtered = filtered.filter(p => p.category === category);
        }
        if (kw) {
            filtered = filtered.filter(p =>
                (p.name || '').toLowerCase().includes(kw) ||
                (p.pluginId || '').toLowerCase().includes(kw) ||
                (p.description || '').toLowerCase().includes(kw) ||
                (p.author || '').toLowerCase().includes(kw)
            );
        }

        if (filtered.length === 0) {
            list.innerHTML = `
                <div class="plugin-online-empty">
                    <i class="fas fa-store"></i>
                    <div>${kw ? '未匹配到插件' : (category !== 'all' ? '该分类下暂无插件' : '暂无可用的市场插件')}</div>
                </div>
            `;
            return;
        }

        const html = filtered.map(p => {
            const cat = this.getMarketCatInfo(p.category);
            const installed = p.pluginId && this.plugins.has(p.pluginId);
            const icon = (p.ui && p.ui.icon) || '';
            const isIconUrl = icon && (icon.startsWith('http://') || icon.startsWith('https://') || icon.startsWith('data:') || icon.startsWith('blob:'));
            const iconHtml = isIconUrl
                ? `<img src="${this.escapeHtml(icon)}" style="width:22px;height:22px;border-radius:6px;" />`
                : `<i class="${icon || cat.icon}"></i>`;
            const sizeText = p.size ? this.formatFileSize(p.size) : '';
            const timeText = p.uploadTime ? this.formatTimeAgo(p.uploadTime) : '';
            const versionText = p.version ? `v${p.version}` : '';

            return `
                <div class="plugin-market-card" data-file="${this.escapeHtml(p.filename)}" data-plugin-id="${this.escapeHtml(p.pluginId)}">
                    <div class="plugin-market-card-header">
                        <div class="plugin-market-card-icon">${iconHtml}</div>
                        <div class="plugin-market-card-info">
                            <div class="plugin-market-card-name">
                                ${this.escapeHtml(p.name)}
                                ${p.type === 'miniprogram'
                                    ? '<span class="plugin-market-type-badge type-miniprogram"><i class="fas fa-mobile-alt"></i>小程序</span>'
                                    : '<span class="plugin-market-type-badge type-plugin"><i class="fas fa-puzzle-piece"></i>插件</span>'}
                                <span class="plugin-market-card-cat"><i class="${cat.icon}"></i>${cat.label}</span>
                            </div>
                            <div class="plugin-market-card-meta">
                                <span>${versionText ? this.escapeHtml(versionText) : '未知版本'}</span>
                                <span><i class="fas fa-user"></i>${this.escapeHtml(p.author || '未知作者')}</span>
                                <span><i class="fas fa-download"></i>${p.downloads || 0}</span>
                            </div>
                        </div>
                    </div>
                    ${p.description ? `<div class="plugin-market-card-desc">${this.escapeHtml(p.description)}</div>` : ''}
                    <div class="plugin-market-card-foot">
                        <div class="plugin-market-card-stats">
                            ${sizeText ? `<span><i class="fas fa-file-archive"></i>${this.escapeHtml(sizeText)}</span>` : ''}
                            ${timeText ? `<span><i class="fas fa-clock"></i>${this.escapeHtml(timeText)}</span>` : ''}
                        </div>
                        <div class="plugin-market-card-actions">
                            <button class="plugin-market-dl-btn" data-dl="${this.escapeHtml(p.filename)}" title="下载到本地">
                                <i class="fas fa-download"></i>下载
                            </button>
                            <button class="plugin-market-install-btn ${installed ? 'installed' : ''}" data-install="${this.escapeHtml(p.filename)}" data-pid="${this.escapeHtml(p.pluginId)}" ${installed ? 'disabled' : ''}>
                                <i class="fas fa-plus"></i>${installed ? '已安装' : '安装'}
                            </button>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        list.innerHTML = html;

        // 下载事件
        list.querySelectorAll('[data-dl]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.downloadMarketPlugin(btn.dataset.dl);
            });
        });

        // 安装事件
        list.querySelectorAll('[data-install]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (btn.classList.contains('installed')) return;
                const filename = btn.dataset.install;
                btn.disabled = true;
                btn.textContent = '安装中...';
                const ok = await this.installOnlinePlugin(filename);
                if (ok) {
                    btn.classList.add('installed');
                    btn.textContent = '已安装';
                    if (this.API && this.API.showToast) this.API.showToast('插件安装成功', 'success');
                } else {
                    btn.disabled = false;
                    btn.textContent = '安装';
                }
            });
        });
    }

    // 下载市场插件到本地
    async downloadMarketPlugin(filename) {
        if (!filename) return;
        try {
            // 异步统计下载次数（失败不影响下载）
            fetch('/api/plugins/download-count?file=' + encodeURIComponent(filename), { cache: 'no-store' }).catch(() => {});
            const resp = await fetch('plugins/' + encodeURIComponent(filename) + '?v=' + Date.now());
            if (!resp.ok) {
                if (this.API && this.API.showToast) this.API.showToast('下载失败，插件不存在', 'error');
                return;
            }
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
            if (this.API && this.API.showToast) this.API.showToast('已开始下载 ' + filename, 'success');
        } catch (e) {
            console.error('下载插件失败:', filename, e);
            if (this.API && this.API.showToast) this.API.showToast('下载失败: ' + e.message, 'error');
        }
    }

    formatFileSize(bytes) {
        if (!bytes && bytes !== 0) return '';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    formatTimeAgo(ts) {
        if (!ts) return '';
        const diff = Date.now() - ts;
        const min = Math.floor(diff / 60000);
        if (min < 1) return '刚刚';
        if (min < 60) return min + ' 分钟前';
        const hour = Math.floor(min / 60);
        if (hour < 24) return hour + ' 小时前';
        const day = Math.floor(hour / 24);
        if (day < 30) return day + ' 天前';
        const d = new Date(ts);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    // 打开上传弹窗
    openMarketUpload() {
        const modal = document.getElementById('pluginMarketUploadModal');
        if (!modal) return;
        this._marketUploadCat = this._marketActiveCat && this._marketActiveCat !== 'all' ? this._marketActiveCat : 'tools';
        this._marketUploadType = 'plugin';
        this.renderMarketTypeSelect();
        this.renderMarketCatSelect();
        // 预填上传者昵称
        const currentUser = this.API.getCurrentUser();
        const authorInput = document.getElementById('pluginMarketAuthorInput');
        if (authorInput && currentUser) {
            authorInput.value = currentUser.nickname || currentUser.username || '';
        }
        modal.classList.add('open');
    }

    // 渲染上传弹窗内的类型选择（插件 / 小程序）
    renderMarketTypeSelect() {
        const wrap = document.getElementById('pluginMarketTypeSelect');
        if (!wrap) return;
        const active = this._marketUploadType || 'plugin';
        wrap.querySelectorAll('.plugin-market-type-option').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.type === active);
        });
        // 切换时同步文件选择提示与 accept
        const fileInput = document.getElementById('pluginMarketFileInput');
        const nameEl = document.getElementById('pluginMarketFileName');
        if (active === 'miniprogram') {
            if (fileInput) fileInput.accept = '.ctpark,.mlpack';
            if (nameEl) nameEl.textContent = '选择 .ctpark / .mlpack 文件（小程序）';
        } else {
            if (fileInput) fileInput.accept = '.ctpark,.mlpack';
            if (nameEl) nameEl.textContent = '选择 .ctpark / .mlpack 文件';
        }
    }

    closeMarketUpload() {
        const modal = document.getElementById('pluginMarketUploadModal');
        if (modal) modal.classList.remove('open');
    }

    // 打开 AI 开发手册教程弹窗
    openAiDocTutorial() {
        const modal = document.getElementById('pluginMarketAiDocModal');
        if (!modal) return;
        modal.classList.add('open');
    }

    closeAiDocTutorial() {
        const modal = document.getElementById('pluginMarketAiDocModal');
        if (modal) modal.classList.remove('open');
    }

    copyAiDocPrompt() {
        const pre = document.getElementById('pluginMarketAiDocPrompt');
        if (!pre) return;
        const text = pre.innerText;
        const done = () => {
            if (this.API && this.API.showToast) this.API.showToast('提示词已复制，发给 AI 吧', 'success');
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done).catch(() => this._fallbackCopyPrompt(text, done));
        } else {
            this._fallbackCopyPrompt(text, done);
        }
    }

    _fallbackCopyPrompt(text, done) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
            document.execCommand('copy');
            done();
        } catch (e) {
            if (this.API && this.API.showToast) this.API.showToast('复制失败，请手动选择复制', 'error');
        }
        document.body.removeChild(ta);
    }

    // 渲染上传弹窗内的分类选择
    renderMarketCatSelect() {
        const wrap = document.getElementById('pluginMarketCatSelect');
        if (!wrap) return;
        const active = this._marketUploadCat || 'tools';
        wrap.innerHTML = PluginManager.PLUGIN_MARKET_CATS.map(c => `
            <button class="plugin-market-cat-option ${c.id === active ? 'active' : ''}" data-cat="${c.id}">
                <i class="${c.icon}"></i>${c.label}
            </button>
        `).join('');
        wrap.querySelectorAll('.plugin-market-cat-option').forEach(btn => {
            btn.addEventListener('click', () => {
                this._marketUploadCat = btn.dataset.cat;
                this.renderMarketCatSelect();
            });
        });
    }

    // 提交上传插件到市场
    async submitMarketUpload() {
        const fileInput = document.getElementById('pluginMarketFileInput');
        const file = fileInput && fileInput.files[0];
        if (!file) {
            if (this.API && this.API.showToast) this.API.showToast('请先选择插件文件', 'error');
            return;
        }
        if (!file.name.endsWith('.ctpark') && !file.name.endsWith('.mlpack')) {
            if (this.API && this.API.showToast) this.API.showToast('仅支持 .ctpark 或 .mlpack 插件文件', 'error');
            return;
        }
        const authorInput = document.getElementById('pluginMarketAuthorInput');
        const noteInput = document.getElementById('pluginMarketNoteInput');
        const author = (authorInput && authorInput.value.trim()) || '匿名用户';
        const note = (noteInput && noteInput.value.trim()) || '';

        const submitBtn = document.getElementById('pluginMarketUploadSubmit');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.querySelector('span').textContent = '上传中...';
        }

        try {
            const formData = new FormData();
            formData.append('file', file);
            formData.append('type', this._marketUploadType === 'miniprogram' ? 'miniprogram' : 'plugin');
            formData.append('category', this._marketUploadCat || 'other');
            formData.append('author', author);
            formData.append('note', note);
            // 关联当前登录用户：上传有几率获得专属头衔（聊天室/论坛通用）
            const cur = window.UserManager && window.UserManager.getCurrentUser();
            if (cur) {
                if (cur.id) formData.append('userId', cur.id);
                if (cur.username) formData.append('username', cur.username);
            }

            const resp = await fetch('/api/plugins/upload', { method: 'POST', body: formData });
            const data = await resp.json().catch(() => ({}));
            if (data.success) {
                if (data.titleGranted) {
                    // 中奖：实时更新自己的头衔
                    if (window.UserManager) {
                        UserManager.updateCurrentUser({ title: data.titleGranted });
                        if (window.UIManager && UIManager.updateUserInfo) UIManager.updateUserInfo();
                    }
                    if (this.API && this.API.showToast) {
                        this.API.showToast('🎉 恭喜获得专属头衔：' + data.titleGranted + '！', 'success');
                    } else if (window.ForumManager && typeof ForumManager.toast === 'function') {
                        ForumManager.toast('🎉 恭喜获得专属头衔：' + data.titleGranted + '！', 'success');
                    }
                } else {
                    if (this.API && this.API.showToast) this.API.showToast('插件上传成功！', 'success');
                }
                this.closeMarketUpload();
                // 刷新在线插件缓存 + 市场列表
                await this.refreshOnlinePlugins();
                this.renderMarketList(
                    document.getElementById('pluginMarketSearch')?.value || '',
                    this._marketActiveCat || 'all'
                );
                // 清空表单
                if (fileInput) fileInput.value = '';
                if (noteInput) noteInput.value = '';
            } else {
                if (this.API && this.API.showToast) this.API.showToast(data.error || '上传失败', 'error');
            }
        } catch (e) {
            console.error('上传插件失败:', e);
            if (this.API && this.API.showToast) this.API.showToast('上传失败: ' + e.message, 'error');
        } finally {
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.querySelector('span').textContent = '上传';
            }
        }
    }


    renderPluginCenter(filter = '') {
        const list = document.getElementById('pluginCenterList');
        if (!list) return;
        const plugins = Array.from(this.plugins.values());
        const kw = (filter || '').trim().toLowerCase();

        if (plugins.length === 0) {
            list.innerHTML = '<div class="plugin-center-empty">暂无已安装插件，点击下方「上传插件」安装 .ctpark 或 .mlpack 文件</div>';
            return;
        }

        const html = plugins.map(p => {
            const settings = this.getPluginSettings(p.id);
            const enabled = settings.enabled !== false;
            const entries = this.getEntries({ ownerPlugin: p.id });
            const name = p.name || p.id;
            const version = p.version || '';
            const desc = p.description || '';
            const isTheme = p.category === 'theme' || p.type === 'theme';

            const matchPlugin = !kw || name.toLowerCase().includes(kw) || (p.id || '').toLowerCase().includes(kw);
            const matchedEntries = entries.filter(e => !kw || matchPlugin || (e.label || '').toLowerCase().includes(kw) || (e.category || '').toLowerCase().includes(kw));
            if (kw && !matchPlugin && matchedEntries.length === 0) return '';

            const entryChips = entries
                .filter(e => e.mount !== 'context-menu')
                .map(e => {
                    if (kw && !matchPlugin && !(e.label || '').toLowerCase().includes(kw)) return '';
                    const isUrl = e.icon && (e.icon.startsWith('http://') || e.icon.startsWith('https://') || e.icon.startsWith('data:') || e.icon.startsWith('blob:'));
                    const iconHtml = e.icon ? (isUrl ? `<img src="${this.escapeHtml(e.icon)}" style="width:16px;height:16px;border-radius:2px;" />` : `<i class="${e.icon}"></i>`) : '';
                    return `<button class="plugin-entry-chip" data-entry-id="${e.id}" title="${this.escapeHtml(e.mount)}">
                        ${iconHtml}<span>${this.escapeHtml(e.label)}</span>
                    </button>`;
                }).join('');

            const perms = Array.isArray(p.permissions) ? p.permissions : [];
            const permBadges = perms.length > 0
                ? `<div class="plugin-card-perms">${perms.map(pm => `<span class="plugin-perm-badge" title="权限: ${this.escapeHtml(pm)}">${this.escapeHtml(pm)}</span>`).join('')}</div>`
                : '';

            const pluginIcon = p.ui && p.ui.icon ? p.ui.icon : '';
            const isIconUrl = pluginIcon && (pluginIcon.startsWith('http://') || pluginIcon.startsWith('https://') || pluginIcon.startsWith('data:') || pluginIcon.startsWith('blob:'));
            const iconHtml = isIconUrl ? `<img src="${this.escapeHtml(pluginIcon)}" style="width:24px;height:24px;border-radius:4px;" />` : `<i class="${pluginIcon || 'fas fa-puzzle-piece'}"></i>`;

            return `
                <div class="plugin-card${enabled ? '' : ' disabled'}" data-plugin-id="${p.id}">
                    <div class="plugin-card-header">
                        <div class="plugin-card-icon">${iconHtml}</div>
                        <div class="plugin-card-info">
                            <div class="plugin-card-name">${this.escapeHtml(name)}${isTheme ? '<span class="plugin-theme-badge" title="主题类插件，需在插件中心手动开启"><i class="fas fa-palette"></i>主题</span>' : ''}${p._trusted ? '<span class="plugin-trusted-badge" title="已通过协议验证"><i class="fas fa-shield-alt"></i></span>' : ''}</div>
                            <div class="plugin-card-meta">v${this.escapeHtml(version)} · ${entries.length} 个入口</div>
                        </div>
                        <button class="plugin-card-toggle${enabled ? ' on' : ''}" data-toggle-plugin="${p.id}" title="${enabled ? '已启用' : '已禁用'}"></button>
                    </div>
                    ${desc ? `<div class="plugin-card-desc">${this.escapeHtml(desc)}</div>` : ''}
                    ${permBadges}
                    ${entryChips ? `<div class="plugin-card-entries">${entryChips}</div>` : ''}
                </div>
            `;
        }).join('');

        list.innerHTML = html || '<div class="plugin-center-empty">未匹配到插件</div>';

        
        list.querySelectorAll('[data-toggle-plugin]').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const pid = btn.dataset.togglePlugin;
                this.togglePlugin(pid);
                
                setTimeout(() => this.renderPluginCenter(document.getElementById('pluginCenterSearch')?.value || ''), 50);
            });
        });
        list.querySelectorAll('[data-entry-id]').forEach(chip => {
            chip.addEventListener('click', (e) => {
                e.stopPropagation();
                const entry = this.entries.get(chip.dataset.entryId);
                if (entry) this.handleEntryClick(entry);
            });
        });
    }

    /* 插件中心当前标签页 */
    get pluginCenterTab() {
        return this._pluginCenterTab || 'installed';
    }
    set pluginCenterTab(val) {
        this._pluginCenterTab = val;
    }

    
    async fetchOnlinePlugins() {
        if (this._onlinePluginCache && Date.now() - this._onlinePluginCacheTime < 60000) {
            return this._onlinePluginCache;
        }
        try {
            const files = await this.fetchPluginFileList();
            if (!files || files.length === 0) {
                this._onlinePluginCache = [];
                this._onlinePluginCacheTime = Date.now();
                return [];
            }
            const results = [];
            for (const file of files) {
                try {
                    if (file.endsWith('.mlpack')) {
                        const r = await fetch('plugins/' + encodeURIComponent(file) + '?v=' + Date.now());
                        const arrayBuffer = await r.arrayBuffer();
                        const zip = await JSZip.loadAsync(arrayBuffer);
                        const manifestFile = zip.file('manifest.json');
                        if (manifestFile) {
                            const content = await manifestFile.async('text');
                            const pd = JSON.parse(content);
                            if (pd && pd.id) {
                                pd._filename = file;
                                results.push(pd);
                            }
                        }
                    } else {
                        const r = await fetch('plugins/' + encodeURIComponent(file));
                        const pd = await r.json();
                        if (pd && pd.id) {
                            pd._filename = file;
                            results.push(pd);
                        }
                    }
                } catch (e) {
                    console.warn('解析插件失败:', file, e);
                }
            }
            this._onlinePluginCache = results;
            this._onlinePluginCacheTime = Date.now();
            return results;
        } catch (e) {
            console.error('获取在线插件列表失败:', e);
            return null;
        }
    }

    
    async fetchPluginFileList() {
        
        try {
            const resp = await fetch('plugins/', { cache: 'no-store' });
            if (resp.ok) {
                const html = await resp.text();
                const regex = /href="([^"]+\.(ctpark|mlpack))"/gi;
                const files = [];
                let match;
                while ((match = regex.exec(html)) !== null) {
                    let name = decodeURIComponent(match[1]);
                    name = name.split('/').pop();
                    if (name && (name.endsWith('.ctpark') || name.endsWith('.mlpack')) && !name.startsWith('_')) {
                        files.push(name);
                    }
                }
                if (files.length > 0) {
                    return files;
                }
            }
        } catch (e) {
            console.warn('目录列表不可用，尝试 plugins.json:', e);
        }
        
        try {
            const resp = await fetch('plugins/plugins.json', { cache: 'no-store' });
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data)) {
                    return data.filter(f => f && (f.endsWith('.ctpark') || f.endsWith('.mlpack')) && !f.startsWith('_'));
                }
            }
        } catch (e) {
            console.warn('plugins.json 也不可用:', e);
        }
        return null;
    }

    /**
     * 扫描 plugins/miniprograms/ 目录获取小程序插件文件列表
     */
    async fetchMiniprogramFileList() {
        // 尝试目录列表
        try {
            const resp = await fetch('plugins/miniprograms/', { cache: 'no-store' });
            if (resp.ok) {
                const html = await resp.text();
                const regex = /href="([^"]+\.(ctpark|mlpack))"/gi;
                const files = [];
                let match;
                while ((match = regex.exec(html)) !== null) {
                    let name = decodeURIComponent(match[1]);
                    name = name.split('/').pop();
                    if (name && (name.endsWith('.ctpark') || name.endsWith('.mlpack')) && !name.startsWith('_')) {
                        files.push(name);
                    }
                }
                if (files.length > 0) return files;
            }
        } catch (e) {
            console.warn('小程序目录列表不可用，尝试 plugins.json:', e);
        }

        // 尝试 plugins.json
        try {
            const resp = await fetch('plugins/miniprograms/plugins.json', { cache: 'no-store' });
            if (resp.ok) {
                const data = await resp.json();
                if (Array.isArray(data)) {
                    return data.filter(f => f && (f.endsWith('.ctpark') || f.endsWith('.mlpack')) && !f.startsWith('_'));
                }
            }
        } catch (e) {
            console.warn('miniprograms/plugins.json 不可用:', e);
        }
        return null;
    }

    /* 小程序插件数据 */
    async fetchMiniprogramPlugins() {
        const now = Date.now();
        // 缓存 30 秒
        if (this._miniprogramCache && now - this._miniprogramCacheTime < 30000) {
            return this._miniprogramCache;
        }

        const files = await this.fetchMiniprogramFileList();
        if (!files || files.length === 0) {
            this._miniprogramCache = [];
            this._miniprogramCacheTime = now;
            return [];
        }

        const results = [];
        for (const file of files) {
            try {
                if (file.endsWith('.mlpack')) {
                    // mlpack 由 installMiniprogram 单独处理
                    // 这里只收集文件名，不解析内容
                    results.push({ _filename: file, _pendingMlpack: true });
                } else {
                    const resp = await fetch('plugins/miniprograms/' + encodeURIComponent(file), { cache: 'no-store' });
                    if (!resp.ok) continue;
                    const text = await resp.text();
                    const pluginData = JSON.parse(text);
                    if (pluginData) {
                        pluginData._filename = file;
                        pluginData._source = 'miniprograms';
                        results.push(pluginData);
                    }
                }
            } catch (e) {
                console.warn(`解析小程序插件 ${file} 失败:`, e);
            }
        }

        this._miniprogramCache = results;
        this._miniprogramCacheTime = now;
        return results;
    }

    /* 安装小程序插件 */
    async installMiniprogram(filename) {
        try {
            const url = 'plugins/miniprograms/' + encodeURIComponent(filename);
            let pluginData;

            if (filename.endsWith('.mlpack')) {
                // mlpack 是 ZIP 格式，用 ArrayBuffer 读取
                const resp = await fetch(url, { cache: 'no-store' });
                if (!resp.ok) throw new Error('下载失败: ' + resp.status);
                const arrayBuffer = await resp.arrayBuffer();
                pluginData = await this.parseMlpackPlugin(arrayBuffer);
            } else {
                const resp = await fetch(url, { cache: 'no-store' });
                if (!resp.ok) throw new Error('下载失败: ' + resp.status);
                const text = await resp.text();
                pluginData = JSON.parse(text);
            }

            if (!pluginData || !pluginData.id) throw new Error('无效的插件格式');

            // 检查是否已安装相同版本的小程序插件，避免重复 applyPlugin
            const existing = this.plugins.get(pluginData.id);
            if (existing && existing.version === pluginData.version && existing._source === 'miniprograms') {
                // 已安装且版本相同，仅更新配置，跳过 applyPlugin
                if (pluginData.ui) {
                    if (!existing.ui) existing.ui = {};
                    Object.assign(existing.ui, pluginData.ui);
                }
                if (pluginData.css) existing.css = pluginData.css;
                if (pluginData.js) existing.js = pluginData.js;
                console.log('[小程序] 插件已安装，跳过重复加载:', pluginData.id);
                return existing;
            }

            // 标记来源为小程序插件
            pluginData._source = 'miniprograms';
            pluginData._filename = filename;

            this.plugins.set(pluginData.id, pluginData);
            await this.preparePluginAssets(pluginData);
            await this.verifyAndApplyPlugin(pluginData);

            // 清除小程序缓存
            this._miniprogramCache = null;

            return pluginData;
        } catch (e) {
            console.error('安装小程序插件失败:', e);
            this.API.showToast(`安装小程序失败: ${e.message}`, 'error');
            return null;
        }
    }

    /* 加载 miniprograms 目录下的插件 */
    async autoLoadMiniprograms() {
        const miniPlugins = await this.fetchMiniprogramPlugins();
        if (!miniPlugins || miniPlugins.length === 0) return;

        // 记录已通过 mlpack 安装的插件 ID
        const installedMlpackIds = new Set();

        for (const mp of miniPlugins) {
            try {
                if (mp._pendingMlpack) {
                    // mlpack 需安装后才能拿到插件 id
                    console.log('[小程序] 自动加载 mlpack:', mp._filename);
                    
                    // 先安装 mlpack
                    const result = await this.installMiniprogram(mp._filename);
                    if (result && result.id) {
                        installedMlpackIds.add(result.id);
                        
                        // 安装后检查：从 CTPACK 条目中查找同 ID 条目并保留 mobileMode
                        for (const other of miniPlugins) {
                            if (other._pendingMlpack) continue;
                            if (other.id === result.id && other.ui && other.ui.mobileMode) {
                                if (result.ui && !result.ui.mobileMode) {
                                    result.ui.mobileMode = other.ui.mobileMode;
                                    console.log('[小程序] 恢复 mobileMode:', other.ui.mobileMode);
                                }
                            }
                        }
                    }
                    continue;
                }
                
                if (!mp.id) continue;
                
                // 如果插件已通过 MLPACK 安装，跳过 CTPACK 重装，仅更新配置
                if (installedMlpackIds.has(mp.id)) {
                    const existing = this.plugins.get(mp.id);
                    if (existing) {
                        // 应用 CTPACK 的配置
                        if (mp.ui && mp.ui.mobileMode) {
                            if (!existing.ui) existing.ui = {};
                            existing.ui.mobileMode = mp.ui.mobileMode;
                        }
                        if (mp._source) existing._source = mp._source;
                        console.log('[小程序] 已通过 MLPACK 安装，应用 CTPACK 配置:', mp.id);
                    }
                    continue;
                }
                
                const existing = this.plugins.get(mp.id);
                if (!existing) {
                    // 尚未加载，安装
                    console.log('[小程序] 自动加载:', mp.id, mp.name);
                    await this.installMiniprogram(mp._filename);
                } else if (mp.version !== existing.version) {
                    // 版本不同，更新
                    console.log('[小程序] 更新插件:', mp.id, existing.version, '->', mp.version);
                    await this.installMiniprogram(mp._filename);
                } else if (existing._source !== 'miniprograms') {
                    // 来源不是小程序，补记来源标记
                    existing._source = 'miniprograms';
                }
            } catch (e) {
                console.error('[小程序] 加载失败:', mp._filename, e);
            }
        }
    }


    async refreshOnlinePlugins() {
        this._onlinePluginCache = null;
        this._onlinePluginCacheTime = 0;
        return this.fetchOnlinePlugins();
    }

    
    async renderOnlinePlugins(filter = '') {
        const list = document.getElementById('pluginCenterList');
        if (!list) return;

        list.innerHTML = `
            <div class="plugin-online-loading">
                <div class="plugin-online-spinner"></div>
                <span>加载在线插件中...</span>
            </div>
        `;

        // 复用市场元数据（分类/作者/下载数），与插件市场 UI 同步
        const plugins = await this.fetchMarketPlugins();
        if (plugins === null) {
            list.innerHTML = `
                <div class="plugin-online-empty">
                    <i class="fas fa-exclamation-triangle"></i>
                    <div>加载失败，请点击刷新重试</div>
                </div>
            `;
            return;
        }

        const kw = (filter || '').trim().toLowerCase();
        const filtered = kw
            ? plugins.filter(p =>
                (p.name || '').toLowerCase().includes(kw) ||
                (p.pluginId || '').toLowerCase().includes(kw) ||
                (p.description || '').toLowerCase().includes(kw) ||
                (p.author || '').toLowerCase().includes(kw)
            )
            : plugins;

        if (filtered.length === 0) {
            list.innerHTML = `
                <div class="plugin-online-empty">
                    <i class="fas fa-box-open"></i>
                    <div>${kw ? '未匹配到插件' : '暂无可用的在线插件'}</div>
                </div>
            `;
            return;
        }

        const html = filtered.map(p => {
            const installed = p.pluginId && this.plugins.has(p.pluginId);
            const name = p.name || p.pluginId || p.filename;
            const version = p.version || '';
            const desc = p.description || '';
            const cat = this.getMarketCatInfo(p.category);
            const author = p.author || '未知作者';
            const downloads = p.downloads || 0;
            const sizeText = p.size ? this.formatFileSize(p.size) : '';
            const timeText = p.uploadTime ? this.formatTimeAgo(p.uploadTime) : '';

            const pluginIcon = (p.ui && p.ui.icon) || '';
            const isIconUrl = pluginIcon && (pluginIcon.startsWith('http://') || pluginIcon.startsWith('https://') || pluginIcon.startsWith('data:') || pluginIcon.startsWith('blob:'));
            const iconHtml = isIconUrl ? `<img src="${this.escapeHtml(pluginIcon)}" style="width:24px;height:24px;border-radius:4px;" />` : `<i class="${pluginIcon || 'fas fa-puzzle-piece'}"></i>`;

            return `
                <div class="plugin-card" data-plugin-file="${this.escapeHtml(p.filename)}" data-plugin-id="${this.escapeHtml(p.pluginId)}">
                    <div class="plugin-card-header">
                        <div class="plugin-card-icon">${iconHtml}</div>
                        <div class="plugin-card-info">
                            <div class="plugin-card-name">${this.escapeHtml(name)}<span class="plugin-market-card-cat"><i class="${cat.icon}"></i>${cat.label}</span></div>
                            <div class="plugin-card-meta">${version ? 'v' + this.escapeHtml(version) : '未知版本'} · <i class="fas fa-user"></i>${this.escapeHtml(author)} · <i class="fas fa-download"></i>${downloads}</div>
                        </div>
                        <button class="plugin-card-install ${installed ? 'installed' : ''}" 
                                data-install-plugin="${this.escapeHtml(p.filename)}"
                                ${installed ? 'disabled' : ''}>
                            ${installed ? '已安装' : '安装'}
                        </button>
                    </div>
                    ${desc ? `<div class="plugin-card-desc">${this.escapeHtml(desc)}</div>` : ''}
                    ${(sizeText || timeText) ? `<div class="plugin-card-meta plugin-card-stats-line">${sizeText ? `<span><i class="fas fa-file-archive"></i>${this.escapeHtml(sizeText)}</span>` : ''}${timeText ? `<span><i class="fas fa-clock"></i>${this.escapeHtml(timeText)}</span>` : ''}</div>` : ''}
                </div>
            `;
        }).join('');

        list.innerHTML = html;

        
        list.querySelectorAll('[data-install-plugin]').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (btn.classList.contains('installed')) return;
                const filename = btn.dataset.installPlugin;
                btn.disabled = true;
                btn.textContent = '安装中...';
                const ok = await this.installOnlinePlugin(filename);
                if (ok) {
                    btn.classList.add('installed');
                    btn.textContent = '已安装';
                    if (this.API && this.API.showToast) {
                        this.API.showToast('插件安装成功', 'success');
                    }
                } else {
                    btn.disabled = false;
                    btn.textContent = '安装';
                }
            });
        });
    }

    
    async installOnlinePlugin(filename) {
        try {
            // 加时间戳参数防止命中缓存
            const resp = await fetch('plugins/' + encodeURIComponent(filename) + '?v=' + Date.now());
            let pluginData;

            if (filename.endsWith('.mlpack')) {
                const arrayBuffer = await resp.arrayBuffer();
                pluginData = await this.parseMlpackPlugin(arrayBuffer);
            } else {
                const text = await resp.text();
                try {
                    pluginData = JSON.parse(text);
                } catch (e) {
                    console.error('插件 JSON 解析失败:', filename, e);
                    if (this.API && this.API.showToast) this.API.showToast('插件文件格式错误', 'error');
                    return false;
                }
            }

            if (!pluginData.id) {
                if (this.API && this.API.showToast) this.API.showToast('插件缺少 id 字段', 'error');
                return false;
            }
            if (this.plugins.has(pluginData.id)) {
                this.removePlugin(pluginData.id);
            }
            this.plugins.set(pluginData.id, pluginData);
            const settings = this.getPluginSettings(pluginData.id);
            // 主题类插件安装后默认关闭，需在插件中心手动开启
            if (pluginData.category !== 'theme' && pluginData.type !== 'theme') {
                settings.enabled = true;
            }
            this.savePluginSettings();
            await this.verifyAndApplyPlugin(pluginData);
            this.savePluginsData();
            return true;
        } catch (e) {
            console.error('安装在线插件失败:', filename, e);
            if (this.API && this.API.showToast) this.API.showToast('安装失败: ' + e.message, 'error');
            return false;
        }
    }

    
    switchPluginCenterTab(tab) {
        this.pluginCenterTab = tab;

        document.querySelectorAll('.plugin-center-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.tab === tab);
        });

        const kw = document.getElementById('pluginCenterSearch')?.value || '';
        if (tab === 'installed') {
            this.renderPluginCenter(kw);
        } else if (tab === 'miniprogram') {
            this.renderMiniprogramCenter(kw);
        } else {
            this.renderOnlinePlugins(kw);
        }
    }

    /* 插件中心的小程序页 */
    async renderMiniprogramCenter(filter = '') {
        const list = document.getElementById('pluginCenterList');
        if (!list) return;

        list.innerHTML = `
            <div class="plugin-online-loading">
                <div class="plugin-online-spinner"></div>
                <span>加载小程序中...</span>
            </div>
        `;

        // 清空缓存重新拉取最新列表
        this._miniprogramCache = null;
        this._miniprogramCacheTime = 0;
        await this.autoLoadMiniprograms();

        const miniPlugins = Array.from(this.plugins.values()).filter(p => {
            return p.type === 'miniprogram' ||
                   p._source === 'miniprograms';
        });

        const kw = (filter || '').trim().toLowerCase();
        const filtered = kw
            ? miniPlugins.filter(p => {
                const name = (p.name || '').toLowerCase();
                const id = (p.id || '').toLowerCase();
                const desc = (p.description || '').toLowerCase();
                return name.includes(kw) || id.includes(kw) || desc.includes(kw);
            })
            : miniPlugins;

        if (filtered.length === 0) {
            list.innerHTML = kw
                ? '<div class="plugin-center-empty">未找到相关小程序</div>'
                : '<div class="plugin-center-empty">暂无小程序，请将 .ctpark 或 .mlpack 文件放到 plugins/miniprograms/ 目录</div>';
            return;
        }

        list.innerHTML = filtered.map(p => {
            const icon = p.ui && p.ui.icon ? p.ui.icon : 'fas fa-mobile-alt';
            const isIconUrl = icon && (icon.startsWith('http') || icon.startsWith('data:') || icon.startsWith('blob:'));
            const iconHtml = isIconUrl
                ? `<img src="${this.escapeHtml(icon)}" style="width:24px;height:24px;border-radius:4px;" />`
                : `<i class="${icon}"></i>`;
            const version = p.version || '';
            const desc = p.description || '';
            const typeLabel = p.type === 'miniprogram' ? '纯小程序' : '多端适配';
            const typeColor = p.type === 'miniprogram' ? '#fb7299' : 'var(--primary-color, #4caf50)';
            return `
                <div class="plugin-card" data-plugin-id="${p.id}" style="cursor:pointer">
                    <div class="plugin-card-header">
                        <div class="plugin-card-icon">${iconHtml}</div>
                        <div class="plugin-card-info">
                            <div class="plugin-card-name">${this.escapeHtml(p.name || p.id)}</div>
                            <div class="plugin-card-meta">v${this.escapeHtml(version)} · <span style="color:${typeColor}">${typeLabel}</span></div>
                        </div>
                    </div>
                    ${desc ? `<div class="plugin-card-desc">${this.escapeHtml(desc)}</div>` : ''}
                </div>
            `;
        }).join('');

        // 点击卡片打开
        list.querySelectorAll('.plugin-card').forEach(card => {
            card.addEventListener('click', () => {
                const pid = card.dataset.pluginId;
                const pluginData = this.plugins.get(pid);
                if (pluginData) {
                    this.closePluginCenter();
                    this.handlePluginClick(pluginData);
                }
            });
        });
    }

    escapeHtml(str) {
        if (str == null) return '';
        return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    /* 命令面板（Ctrl+K） */

    // 命令面板挂载点标签
    static paletteMountLabels = {
        'toolbar': '工具栏', 'sidebar': '侧边栏', 'floating': '悬浮',
        'panel': '面板', 'input-toolbar': '输入栏', 'modal': '弹窗'
    };

    // 内置快捷操作命令
    getBuiltinCommands() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const cmds = [
            {
                id: 'builtin-toggle-theme',
                label: isDark ? '切换到亮色主题' : '切换到暗色主题',
                icon: isDark ? 'fas fa-sun' : 'fas fa-moon',
                category: '外观',
                shortcut: '',
                action: () => {
                    if (window.UIManager) window.UIManager.applyTheme(isDark ? 'light' : 'dark');
                }
            },
            {
                id: 'builtin-open-forum',
                label: '打开论坛',
                icon: 'fas fa-comments',
                category: '导航',
                shortcut: '',
                action: () => {
                    if (window.ForumManager && typeof window.ForumManager.enter === 'function') {
                        window.ForumManager.enter();
                        if (window.ForumManager && typeof window.ForumManager.goHome === 'function') {
                            window.ForumManager.goHome();
                        }
                    }
                }
            },
            {
                id: 'builtin-switch-general',
                label: '切换到默认聊天室',
                icon: 'fas fa-door-open',
                category: '导航',
                shortcut: '',
                action: () => {
                    if (window.ChatManager && typeof window.ChatManager.switchRoom === 'function') {
                        window.ChatManager.switchRoom('general');
                    }
                }
            },
            {
                id: 'builtin-open-miniprogram',
                label: '打开小程序',
                icon: 'fas fa-mobile-alt',
                category: '导航',
                shortcut: '',
                action: () => { this.openMiniprogramDrawer(); }
            },
            {
                id: 'builtin-open-plugin-center',
                label: '打开插件中心',
                icon: 'fas fa-puzzle-piece',
                category: '导航',
                shortcut: '',
                action: () => { this.openPluginCenter(); }
            },
            {
                id: 'builtin-toggle-music',
                label: '播放 / 暂停音乐',
                icon: 'fas fa-music',
                category: '媒体',
                shortcut: '',
                action: () => {
                    if (window.SettingsManager && typeof window.SettingsManager.toggleMusic === 'function') {
                        window.SettingsManager.toggleMusic();
                    }
                }
            },
            {
                id: 'builtin-open-settings',
                label: '打开设置面板',
                icon: 'fas fa-cog',
                category: '系统',
                shortcut: '',
                action: () => {
                    if (window.UIManager && typeof window.UIManager.openSettingsPanel === 'function') {
                        window.UIManager.openSettingsPanel();
                    }
                }
            },
            {
                id: 'builtin-clear-messages',
                label: '清空当前房间聊天记录',
                icon: 'fas fa-broom',
                category: '系统',
                shortcut: '',
                action: () => {
                    if (window.ChatManager && typeof window.ChatManager.clearCurrentRoomMessages === 'function') {
                        if (confirm('确定要清空当前房间的聊天记录吗？')) {
                            window.ChatManager.clearCurrentRoomMessages();
                            this.API.showToast('已清空聊天记录', 'success');
                        }
                    }
                }
            },
            {
                id: 'builtin-logout',
                label: '退出登录',
                icon: 'fas fa-sign-out-alt',
                category: '系统',
                shortcut: '',
                action: () => {
                    if (window.App && typeof window.App.confirmLogout === 'function') {
                        window.App.confirmLogout();
                    } else if (window.App && typeof window.App.logout === 'function') {
                        window.App.logout();
                    }
                }
            }
        ];
        return cmds.map(c => ({ ...c, mount: 'builtin', ownerPlugin: '系统', _type: 'builtin' }));
    }

    // 最近使用记录
    getRecentCommands() {
        try {
            return JSON.parse(localStorage.getItem('commandPaletteRecent') || '[]');
        } catch { return []; }
    }

    recordRecentCommand(id) {
        if (!id) return;
        let recent = this.getRecentCommands();
        recent = recent.filter(r => r !== id);
        recent.unshift(id);
        if (recent.length > 8) recent = recent.slice(0, 8);
        localStorage.setItem('commandPaletteRecent', JSON.stringify(recent));
    }

    // 统一执行命令（内置 / 插件）
    executeCommand(item) {
        this.closeCommandPalette();
        this.recordRecentCommand(item.id);
        if (item._type === 'builtin') {
            if (typeof item.action === 'function') {
                try { item.action(); } catch (err) { console.error('命令执行失败:', err); }
            }
        } else {
            this.handleEntryClick(item);
        }
    }

    openCommandPalette() {
        const palette = document.getElementById('commandPalette');
        if (!palette) return;
        palette.classList.add('open');
        const input = document.getElementById('commandPaletteInput');
        if (input) {
            input.value = '';
            setTimeout(() => input.focus(), 50);
        }
        this.searchEntries('');
    }

    closeCommandPalette() {
        const palette = document.getElementById('commandPalette');
        if (palette) palette.classList.remove('open');
    }

    searchEntries(query) {
        const resultsEl = document.getElementById('commandPaletteResults');
        const emptyEl = document.getElementById('commandPaletteEmpty');
        const countEl = document.getElementById('commandPaletteCount');
        if (!resultsEl) return;

        const kw = (query || '').trim().toLowerCase();

        // 合并内置命令与插件条目
        const builtinCmds = this.getBuiltinCommands();
        let pluginEntries = this.getEntries().filter(e => e.mount !== 'context-menu');
        pluginEntries = pluginEntries.map(e => ({ ...e, _type: 'plugin' }));

        let allItems = [...builtinCmds, ...pluginEntries];

        // 关键词筛选
        if (kw) {
            allItems = allItems.filter(item =>
                (item.label || '').toLowerCase().includes(kw) ||
                (item.category || '').toLowerCase().includes(kw) ||
                (item.ownerPlugin || '').toLowerCase().includes(kw)
            );
        }

        // 分组：最近使用（仅无搜索词时）/ 快捷操作 / 各插件
        const groups = [];
        const mountLabels = PluginManager.paletteMountLabels;

        if (!kw) {
            const recentIds = this.getRecentCommands();
            const recentItems = recentIds
                .map(id => allItems.find(item => item.id === id))
                .filter(Boolean);
            if (recentItems.length > 0) {
                groups.push({ title: '最近使用', items: recentItems });
            }
        }

        const builtinItems = allItems.filter(item => item._type === 'builtin');
        if (builtinItems.length > 0) {
            groups.push({ title: '快捷操作', items: builtinItems });
        }

        const pluginItems = allItems.filter(item => item._type === 'plugin');
        const pluginGroupMap = {};
        pluginItems.forEach(item => {
            const owner = item.ownerPlugin || '其他';
            if (!pluginGroupMap[owner]) pluginGroupMap[owner] = [];
            pluginGroupMap[owner].push(item);
        });
        Object.keys(pluginGroupMap).sort().forEach(owner => {
            groups.push({ title: owner, items: pluginGroupMap[owner] });
        });

        // 扁平化用于 active 索引
        const flatItems = [];
        groups.forEach(g => g.items.forEach(item => flatItems.push(item)));

        this.commandPaletteItems = flatItems;
        this.commandPaletteActiveIndex = 0;

        // 更新计数
        if (countEl) {
            countEl.textContent = `共 ${flatItems.length} 个结果`;
        }

        if (flatItems.length === 0) {
            resultsEl.innerHTML = '';
            if (emptyEl) emptyEl.classList.add('show');
            return;
        }
        if (emptyEl) emptyEl.classList.remove('show');

        // 渲染分组
        let html = '';
        let globalIdx = 0;
        groups.forEach(g => {
            html += `<li class="command-palette-group-title">${this.escapeHtml(g.title)}</li>`;
            g.items.forEach(item => {
                const isActive = globalIdx === 0;
                const shortcutHtml = item.shortcut
                    ? `<kbd class="command-palette-item-shortcut">${this.escapeHtml(item.shortcut)}</kbd>`
                    : '';
                const mountLabel = item._type === 'builtin'
                    ? (item.category || '快捷')
                    : (mountLabels[item.mount] || item.mount);
                const iconHtml = item.icon
                    ? (item.icon.startsWith('http') || item.icon.startsWith('data:') || item.icon.startsWith('blob:')
                        ? `<img src="${this.escapeHtml(item.icon)}" style="width:16px;height:16px;" />`
                        : `<i class="${item.icon}"></i>`)
                    : '<i class="fas fa-puzzle-piece"></i>';
                html += `
                    <li class="command-palette-item${isActive ? ' active' : ''}" data-index="${globalIdx}">
                        <div class="command-palette-item-icon">${iconHtml}</div>
                        <div class="command-palette-item-text">
                            <div class="command-palette-item-label">${this.escapeHtml(item.label)}</div>
                            <div class="command-palette-item-meta">${this.escapeHtml(item.category || item.ownerPlugin)}</div>
                        </div>
                        ${shortcutHtml}
                        <span class="command-palette-item-mount">${mountLabel}</span>
                    </li>`;
                globalIdx++;
            });
        });
        resultsEl.innerHTML = html;

        // 绑定事件
        resultsEl.querySelectorAll('.command-palette-item').forEach(li => {
            li.addEventListener('click', () => {
                const idx = parseInt(li.dataset.index, 10);
                const item = this.commandPaletteItems[idx];
                if (item) this.executeCommand(item);
            });
            li.addEventListener('mouseenter', () => {
                const idx = parseInt(li.dataset.index, 10);
                this.setActivePaletteItem(idx);
            });
        });
    }

    setActivePaletteItem(idx) {
        const items = document.querySelectorAll('.command-palette-item');
        if (items.length === 0) return;
        if (idx < 0) idx = items.length - 1;
        if (idx >= items.length) idx = 0;
        this.commandPaletteActiveIndex = idx;
        items.forEach((el, i) => el.classList.toggle('active', i === idx));
        const active = items[idx];
        if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest' });
    }

    executeActivePaletteItem() {
        const item = this.commandPaletteItems[this.commandPaletteActiveIndex];
        if (item) this.executeCommand(item);
    }

    /* 消息右键菜单扩展 */

    renderContextMenuItems() {
        const container = document.getElementById('pluginContextMenuItems');
        if (!container) return;
        container.innerHTML = '';
        const items = this.getEntries({ mount: 'context-menu' });
        if (items.length === 0) return;
        items.forEach(entry => {
            const el = document.createElement('div');
            el.className = 'plugin-context-menu-item';
            el.dataset.entryId = entry.id;
            el.innerHTML = `${entry.icon ? `<i class="${entry.icon}"></i>` : ''}<span>${this.escapeHtml(entry.label)}</span>`;
            el.addEventListener('click', (e) => {
                e.stopPropagation();
                this.handleEntryClick(entry);
                const menu = document.getElementById('messageContextMenu');
                if (menu) menu.style.display = 'none';
            });
            container.appendChild(el);
        });
    }

    /* UI 事件绑定 */

    bindEntryUI() {

        const centerBtn = document.getElementById('pluginCenterBtn');
        if (centerBtn) centerBtn.addEventListener('click', () => {
            // 收回侧边栏
            if (window.UIManager && typeof window.UIManager.closeSidebar === 'function') {
                window.UIManager.closeSidebar();
            }
            // 通过路由打开插件中心，推入历史记录支持返回手势
            if (window.App && typeof window.App.navigateTo === 'function') {
                window.App.navigateTo('plugins');
            } else {
                this.openPluginCenter();
            }
        });
        const closeBtn = document.getElementById('closePluginCenter');
        if (closeBtn) closeBtn.addEventListener('click', () => {
            // 通过路由返回（移除 #plugins 条目）
            if (window.location.hash === '#plugins' && window.history.length > 1) {
                window.history.back();
            } else {
                this.closePluginCenter();
            }
        });

        // 插件市场
        const openMarketBtn = document.getElementById('openPluginMarketBtn');
        if (openMarketBtn) openMarketBtn.addEventListener('click', () => this.openPluginMarket());
        const closeMarketBtn = document.getElementById('closePluginMarket');
        if (closeMarketBtn) closeMarketBtn.addEventListener('click', () => this.closePluginMarket());
        const marketOverlay = document.getElementById('pluginMarketOverlay');
        if (marketOverlay) marketOverlay.addEventListener('click', () => this.closePluginMarket());

        const marketUploadBtn = document.getElementById('pluginMarketUploadBtn');
        if (marketUploadBtn) marketUploadBtn.addEventListener('click', () => this.openMarketUpload());
        const aiDocBtn = document.getElementById('pluginMarketAiDocBtn');
        if (aiDocBtn) aiDocBtn.addEventListener('click', () => this.openAiDocTutorial());
        const closeAiDocBtn = document.getElementById('closePluginMarketAiDoc');
        if (closeAiDocBtn) closeAiDocBtn.addEventListener('click', () => this.closeAiDocTutorial());
        const aiDocOverlay = document.getElementById('pluginMarketAiDocOverlay');
        if (aiDocOverlay) aiDocOverlay.addEventListener('click', () => this.closeAiDocTutorial());
        const aiDocCopyBtn = document.getElementById('pluginMarketAiDocCopyBtn');
        if (aiDocCopyBtn) aiDocCopyBtn.addEventListener('click', () => this.copyAiDocPrompt());
        const marketRefresh = document.getElementById('pluginMarketRefresh');
        if (marketRefresh) marketRefresh.addEventListener('click', () => {
            this.refreshOnlinePlugins();
            this.renderMarketList(
                document.getElementById('pluginMarketSearch')?.value || '',
                this._marketActiveCat || 'all'
            );
        });
        const marketSearch = document.getElementById('pluginMarketSearch');
        if (marketSearch) marketSearch.addEventListener('input', (e) => {
            this.renderMarketList(e.target.value, this._marketActiveCat || 'all');
        });

        // 上传弹窗
        const closeMarketUploadBtn = document.getElementById('closePluginMarketUpload');
        if (closeMarketUploadBtn) closeMarketUploadBtn.addEventListener('click', () => this.closeMarketUpload());
        const marketUploadOverlay = document.getElementById('pluginMarketUploadOverlay');
        if (marketUploadOverlay) marketUploadOverlay.addEventListener('click', () => this.closeMarketUpload());
        const marketTypeSelect = document.getElementById('pluginMarketTypeSelect');
        if (marketTypeSelect) {
            marketTypeSelect.querySelectorAll('.plugin-market-type-option').forEach(btn => {
                btn.addEventListener('click', () => {
                    this._marketUploadType = btn.dataset.type;
                    this.renderMarketTypeSelect();
                });
            });
        }
        const marketFileInput = document.getElementById('pluginMarketFileInput');
        if (marketFileInput) marketFileInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            const nameEl = document.getElementById('pluginMarketFileName');
            const pickEl = document.getElementById('pluginMarketFileInput').closest('.plugin-market-file-pick');
            if (file && nameEl) nameEl.textContent = file.name;
            if (pickEl) pickEl.classList.toggle('has-file', !!file);
        });
        const marketUploadSubmit = document.getElementById('pluginMarketUploadSubmit');
        if (marketUploadSubmit) marketUploadSubmit.addEventListener('click', () => this.submitMarketUpload());

        
        document.querySelectorAll('.plugin-center-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                this.switchPluginCenterTab(tab.dataset.tab);
            });
        });

        
        const search = document.getElementById('pluginCenterSearch');
        if (search) search.addEventListener('input', (e) => {
            const kw = e.target.value;
            if (this.pluginCenterTab === 'installed') {
                this.renderPluginCenter(kw);
            } else if (this.pluginCenterTab === 'miniprogram') {
                this.renderMiniprogramCenter(kw);
            } else {
                this.renderOnlinePlugins(kw);
            }
        });


        const refreshBtn = document.getElementById('pluginCenterRefresh');
        if (refreshBtn) refreshBtn.addEventListener('click', () => {
            if (this.pluginCenterTab === 'online') {
                this.refreshOnlinePlugins();
                this.renderOnlinePlugins(document.getElementById('pluginCenterSearch')?.value || '');
            } else if (this.pluginCenterTab === 'miniprogram') {
                this._miniprogramCache = null;
                this._miniprogramCacheTime = 0;
                this.renderMiniprogramCenter(document.getElementById('pluginCenterSearch')?.value || '');
            } else {
                this.renderPluginCenter(document.getElementById('pluginCenterSearch')?.value || '');
            }
        });

        
        const upload = document.getElementById('pluginCenterUploadInput');
        if (upload) {
            upload.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    const event = new CustomEvent('plugin:upload', { detail: { file } });
                    document.dispatchEvent(event);
                    e.target.value = '';
                }
            });
        }

        
        const cmdBtn = document.getElementById('openCommandPaletteBtn');
        if (cmdBtn) cmdBtn.addEventListener('click', () => this.openCommandPalette());
        const cmdInput = document.getElementById('commandPaletteInput');
        if (cmdInput) {
            cmdInput.addEventListener('input', (e) => this.searchEntries(e.target.value));
            cmdInput.addEventListener('keydown', (e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); this.setActivePaletteItem(this.commandPaletteActiveIndex + 1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); this.setActivePaletteItem(this.commandPaletteActiveIndex - 1); }
                else if (e.key === 'Enter') { e.preventDefault(); this.executeActivePaletteItem(); }
                else if (e.key === 'Escape') { e.preventDefault(); this.closeCommandPalette(); }
            });
        }
        const palette = document.getElementById('commandPalette');
        if (palette) {
            const overlay = palette.querySelector('.command-palette-overlay');
            if (overlay) overlay.addEventListener('click', () => this.closeCommandPalette());
        }

        
        document.addEventListener('keydown', (e) => {
            if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
                e.preventDefault();
                const pal = document.getElementById('commandPalette');
                if (pal && pal.classList.contains('open')) this.closeCommandPalette();
                else this.openCommandPalette();
            } else if (e.key === 'Escape') {
                this.closeCommandPalette();
                // 通过路由返回（如果当前在 #plugins）
                if (window.location.hash === '#plugins' && window.history.length > 1) {
                    window.history.back();
                } else {
                    this.closePluginCenter();
                }
            }
        });

        
        document.addEventListener('contextmenu', (e) => {
            const messageEl = e.target.closest && e.target.closest('.message');
            if (messageEl) {
                const messageId = messageEl.dataset.messageId;
                let message = null;
                if (messageId && window.ChatManager && typeof ChatManager.getMessageById === 'function') {
                    try { message = ChatManager.getMessageById(messageId); } catch (_) {}
                }
                this.currentMessageContext = { element: messageEl, messageId, message };
            } else {
                this.currentMessageContext = null;
            }
        }, true);

        
        const menu = document.getElementById('messageContextMenu');
        if (menu) {
            const observer = new MutationObserver(() => {
                if (menu.style.display === 'block' || menu.style.display === '') {
                    this.renderContextMenuItems();
                }
            });
            observer.observe(menu, { attributes: true, attributeFilter: ['style'] });
        }

        
        let resizeTimer = null;
        window.addEventListener('resize', () => {
            if (resizeTimer) clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => this.clampFloatingPositions(), 200);
        });

        
        this.bindRoomPluginUI();
    }

    bindRoomPluginUI() {
        this._roomPlugins = [];
        this._currentRoomPluginId = null;

        const roomPluginModal = document.getElementById('roomPluginModal');
        const roomPluginList = document.getElementById('roomPluginList');
        const roomPluginSelect = document.getElementById('roomPluginSelect');
        const addRoomPluginBtn = document.getElementById('addRoomPluginBtn');
        const saveRoomPluginBtn = document.getElementById('saveRoomPluginBtn');
        const cancelRoomPluginBtn = document.getElementById('cancelRoomPluginBtn');
        const roomPluginCount = document.getElementById('roomPluginCount');

        if (!roomPluginModal) return;

        const closeModal = () => {
            roomPluginModal.style.display = 'none';
            this._roomPlugins = [];
            this._currentRoomPluginId = null;
        };

        const closeBtn = roomPluginModal.querySelector('.close');
        if (closeBtn) {
            closeBtn.addEventListener('click', closeModal);
        }
        roomPluginModal.addEventListener('click', (e) => {
            if (e.target === roomPluginModal) closeModal();
        });

        if (cancelRoomPluginBtn) {
            cancelRoomPluginBtn.addEventListener('click', closeModal);
        }

        const renderRoomPluginList = () => {
            if (!roomPluginList) return;

            if (this._roomPlugins.length === 0) {
                roomPluginList.innerHTML = `
                    <div style="text-align:center;padding:30px;color:var(--text-muted,#aaa);font-size:13px;">
                        还没有添加任何插件
                    </div>
                `;
            } else {
                roomPluginList.innerHTML = this._roomPlugins.map(p => `
                    <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;margin-bottom:4px;background:rgba(0,0,0,.03);">
                        <div style="width:32px;height:32px;border-radius:6px;background:var(--primary-color);color:#fff;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                            <i class="${p.ui && p.ui.icon ? p.ui.icon : 'fas fa-puzzle-piece'}" style="font-size:14px;"></i>
                        </div>
                        <div style="flex:1;min-width:0;">
                            <div style="font-weight:600;font-size:13px;">${this.escapeHtml(p.name || p.id)}</div>
                            <div style="font-size:11px;color:var(--text-muted,#888);">v${this.escapeHtml(p.version || '1.0.0')}</div>
                        </div>
                        <button class="rp-remove-btn" data-id="${p.id}" style="border:none;background:rgba(220,53,69,.1);color:#dc3545;border-radius:6px;padding:4px 8px;cursor:pointer;font-size:12px;">
                            <i class="fas fa-times"></i> 移除
                        </button>
                    </div>
                `).join('');

                roomPluginList.querySelectorAll('.rp-remove-btn').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.getAttribute('data-id');
                        this._roomPlugins = this._roomPlugins.filter(p => p.id !== id);
                        renderRoomPluginList();
                    });
                });
            }

            if (roomPluginCount) {
                roomPluginCount.textContent = this._roomPlugins.length;
            }
        };

        const refreshPluginSelect = () => {
            if (!roomPluginSelect) return;

            const currentIds = new Set(this._roomPlugins.map(p => p.id));
            const available = [];

            this.plugins.forEach((plugin, id) => {
                if (!currentIds.has(id)) {
                    available.push(plugin);
                }
            });

            roomPluginSelect.innerHTML = '<option value="">选择已安装的插件...</option>';
            available.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.id;
                opt.textContent = (p.name || p.id) + ' (v' + (p.version || '1.0.0') + ')';
                roomPluginSelect.appendChild(opt);
            });
        };

        const openRoomPluginModal = (roomId) => {
            this._currentRoomPluginId = roomId;
            this._roomPlugins = [];
            roomPluginModal.style.display = 'flex';

            if (window.WebSocketManager) {
                window.WebSocketManager.once('room_plugins', (data) => {
                    if (data && data.roomId === roomId && data.plugins) {
                        this._roomPlugins = [...data.plugins];
                        renderRoomPluginList();
                        refreshPluginSelect();
                    }
                });

                window.WebSocketManager.send({
                    type: 'get_room_plugins',
                    data: { roomId: roomId }
                });
            }

            renderRoomPluginList();
            refreshPluginSelect();
        };

        if (addRoomPluginBtn) {
            addRoomPluginBtn.addEventListener('click', () => {
                const pluginId = roomPluginSelect.value;
                if (!pluginId) return;

                const plugin = this.plugins.get(pluginId);
                if (!plugin) return;

                if (this._roomPlugins.length >= 20) {
                    if (this.API.showToast) {
                        this.API.showToast('最多添加 20 个房间插件', 'error');
                    }
                    return;
                }

                this._roomPlugins.push({
                    id: plugin.id,
                    name: plugin.name,
                    version: plugin.version,
                    description: plugin.description,
                    css: plugin.css,
                    js: plugin.js,
                    ui: plugin.ui,
                    permissions: plugin.permissions,
                    author: plugin.author
                });

                renderRoomPluginList();
                refreshPluginSelect();
                roomPluginSelect.value = '';
            });
        }

        if (saveRoomPluginBtn) {
            saveRoomPluginBtn.addEventListener('click', () => {
                if (!this._currentRoomPluginId) return;

                if (window.WebSocketManager) {
                    window.WebSocketManager.once('set_room_plugins_result', (data) => {
                        if (data && data.success) {
                            if (this.API.showToast) {
                                this.API.showToast('房间插件设置已保存', 'success');
                            }
                            closeModal();
                        } else {
                            if (this.API.showToast) {
                                this.API.showToast(data.message || '保存失败', 'error');
                            }
                        }
                    });

                    window.WebSocketManager.send({
                        type: 'set_room_plugins',
                        data: {
                            roomId: this._currentRoomPluginId,
                            plugins: this._roomPlugins
                        }
                    });
                }
            });
        }

        
        const roomPluginSettingsBtn = document.getElementById('roomPluginSettings');
        if (roomPluginSettingsBtn) {
            roomPluginSettingsBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const contextMenu = document.getElementById('roomContextMenu');
                if (contextMenu) {
                    contextMenu.style.display = 'none';
                }

                const selectedRoomId = window.selectedRoomId
                    || (window.ChatManager && window.ChatManager.currentRoom)
                    || (window.WebSocketManager && window.WebSocketManager.currentRoom);

                if (!selectedRoomId) {
                    if (this.API.showToast) {
                        this.API.showToast('未选择房间', 'error');
                    }
                    return;
                }

                openRoomPluginModal(selectedRoomId);
            });
        }

        
        window.openRoomPluginModal = openRoomPluginModal;

        
        const roomPluginUploadInput = document.getElementById('roomPluginUploadInput');
        const roomPluginUploadBtn = document.getElementById('roomPluginUploadBtn');
        if (roomPluginUploadBtn && roomPluginUploadInput) {
            roomPluginUploadBtn.addEventListener('click', () => {
                roomPluginUploadInput.click();
            });
        }
        if (roomPluginUploadInput) {
            roomPluginUploadInput.addEventListener('change', async (e) => {
                const file = e.target.files[0];
                if (!file) return;
                e.target.value = '';

                if (this._roomPlugins.length >= 20) {
                    if (this.API.showToast) {
                        this.API.showToast('最多添加 20 个房间插件', 'error');
                    }
                    return;
                }

                try {
                    let pluginData;
                    if (file.name.endsWith('.mlpack')) {
                        const arrayBuffer = await file.arrayBuffer();
                        pluginData = await this.parseMlpackPlugin(arrayBuffer);
                    } else if (file.name.endsWith('.ctpark')) {
                        const text = await file.text();
                        pluginData = JSON.parse(text);
                    } else {
                        this.API.showToast('请上传 .ctpark 或 .mlpack 文件', 'error');
                        return;
                    }

                    if (!pluginData || !pluginData.id) {
                        this.API.showToast('插件文件格式错误', 'error');
                        return;
                    }

                    if (this._roomPlugins.some(p => p.id === pluginData.id)) {
                        this.API.showToast('该插件已在列表中', 'warning');
                        return;
                    }

                    this._roomPlugins.push({
                        id: pluginData.id,
                        name: pluginData.name,
                        version: pluginData.version,
                        description: pluginData.description,
                        css: pluginData.css || '',
                        js: pluginData.js || '',
                        cssFile: pluginData.cssFile || '',
                        jsFile: pluginData.jsFile || '',
                        ui: pluginData.ui || null,
                        permissions: pluginData.permissions || [],
                        author: pluginData.author || ''
                    });

                    renderRoomPluginList();
                    refreshPluginSelect();
                    this.API.showToast(`已添加插件: ${pluginData.name || pluginData.id}`, 'success');
                } catch (err) {
                    console.error('上传房间插件失败:', err);
                    this.API.showToast('插件文件解析失败: ' + err.message, 'error');
                }
            });
        }
    }

    registerPlugin(pluginId, plugin) {
        console.warn(`registerPlugin 已废弃，请使用新的插件格式`, pluginId);
    }

    API = {
        showToast: (message, type = 'info') => {
            const toast = document.createElement('div');
            toast.className = `toast toast-${type}`;
            toast.textContent = message;
            document.body.appendChild(toast);
            setTimeout(() => toast.remove(), 3000);
        },

        showModal: (title, content) => {
            const modal = document.createElement('div');
            modal.className = 'modal plugin-modal';
            modal.innerHTML = `
                <div class="modal-content">
                    <div class="modal-header">
                        <h2>${title}</h2>
                        <span class="close">&times;</span>
                    </div>
                    <div class="modal-body">${content}</div>
                </div>
            `;
            document.body.appendChild(modal);
            modal.style.display = 'block';
            modal.querySelector('.close').addEventListener('click', () => modal.remove());
            modal.addEventListener('click', (e) => {
                if (e.target === modal) modal.remove();
            });
            return modal;
        },

        sendMessage: (message, type = 'text') => {
            
            if (window.ChatManager && typeof window.ChatManager.sendMessage === 'function') {
                window.ChatManager.sendMessage(message, type);
            } else if (window.App && typeof window.App.sendMessage === 'function') {
                window.App.sendMessage(message, type);
            } else {
                console.warn('[PluginManager] sendMessage: 未找到可用的发送消息函数');
            }
        },

        getCurrentUser: () => {
            if (window.UserManager) {
                return window.UserManager.getCurrentUser();
            }
            return null;
        },

        
        getCurrentRoomType: () => {
            if (window.ForumManager && window.ForumManager.active) return 'forum';
            return 'chat';
        },

        
        getCurrentRoomId: () => {
            if (window.ForumManager && window.ForumManager.active) return 'forum';
            if (window.ChatManager && window.ChatManager.currentRoom) return window.ChatManager.currentRoom;
            return null;
        },

        
        isForumMode: () => {
            return !!(window.ForumManager && window.ForumManager.active);
        },

        
        getForumState: () => {
            if (!window.ForumManager || !window.ForumManager.active) return null;
            return {
                view: window.ForumManager.currentView,
                boardId: window.ForumManager.currentBoardId,
                threadId: window.ForumManager.currentThreadId
            };
        },

        registerHook: (hookName, handler) => {
            this.hooks[hookName] = this.hooks[hookName] || [];
            this.hooks[hookName].push({ pluginId: 'dynamic', handler });
        },

        on: (eventName, callback) => {
            document.addEventListener(`plugin:${eventName}`, callback);
        },

        emit: (eventName, data) => {
            const event = new CustomEvent(`plugin:${eventName}`, { detail: data });
            document.dispatchEvent(event);
        }
    };
}

window.PluginManager = new PluginManager();
