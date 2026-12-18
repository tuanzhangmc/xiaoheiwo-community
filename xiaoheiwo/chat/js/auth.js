/* 双 Token 认证：Access 存内存，Refresh 存 HttpOnly Cookie（Web）/ localStorage（Toy） */
window.AuthManager = {
    accessToken: null,
    expiresAt: 0,
    refreshing: null,

    isToy() {
        return /Toy|bilibili/i.test(navigator.userAgent || '') || !!window.toy || location.pathname.indexOf('chat-toy') >= 0;
    },

    getDeviceId() {
        try {
            let id = localStorage.getItem('xhw_device_id');
            if (!id) {
                id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
                localStorage.setItem('xhw_device_id', id);
            }
            return id;
        } catch (e) { return 'web'; }
    },

    getUserId() {
        try {
            if (this.accessToken && this.accessToken.indexOf('.') > 0) {
                const body = this.accessToken.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
                const payload = JSON.parse(decodeURIComponent(escape(atob(body))));
                if (payload.uid) return payload.uid;
            }
        } catch (e) { /* 继续读本地缓存 */ }
        try {
            const u = JSON.parse(localStorage.getItem('lxh_chat_user_info') || 'null');
            return u && u.id;
        } catch (e) { return null; }
    },

    setAccess(data) {
        if (!data || !data.accessToken) return;
        this.accessToken = data.accessToken;
        this.expiresAt = Date.now() + (Number(data.expiresIn) || 7200) * 1000;
    },

    async initFromLoginResult(data) {
        if (!data || !data.success) return;
        this.setAccess(data);
        const deviceId = data.deviceId || this.getDeviceId();
        if (this.isToy()) {
            if (data.refreshToken) {
                try { localStorage.setItem('xhw_refresh_token', data.refreshToken); } catch (e) {}
            }
        } else if (data.refreshToken) {
            try {
                await AuthManager._nativeFetch('/api/auth/session', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ userId: data.user && data.user.id, deviceId, refreshToken: data.refreshToken }),
                    credentials: 'same-origin'
                });
            } catch (e) { /* ignore */ }
        }
    },

    authHeader() {
        return this.accessToken ? { 'Authorization': 'Bearer ' + this.accessToken } : {};
    },

    async refresh() {
        if (this.refreshing) return this.refreshing;
        this.refreshing = (async () => {
            const body = { userId: this.getUserId(), deviceId: this.getDeviceId() };
            if (this.isToy()) {
                try { body.refreshToken = localStorage.getItem('xhw_refresh_token'); } catch (e) {}
            }
            const res = await AuthManager._nativeFetch('/api/auth/refresh', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                credentials: 'same-origin'
            });
            if (!res.ok) throw new Error('refresh failed: ' + res.status);
            const data = await res.json();
            if (!data || !data.success) throw new Error('refresh rejected');
            this.setAccess(data);
            return data.accessToken;
        })().finally(() => { this.refreshing = null; });
        return this.refreshing;
    },

    async logout() {
        try {
            await AuthManager._nativeFetch('/api/auth/logout', {
                method: 'POST',
                headers: Object.assign({ 'Content-Type': 'application/json' }, this.authHeader()),
                body: JSON.stringify({ userId: this.getUserId(), deviceId: this.getDeviceId() }),
                credentials: 'same-origin'
            });
        } catch (e) { /* ignore */ }
        this.accessToken = null;
        this.expiresAt = 0;
        try { localStorage.removeItem('xhw_refresh_token'); } catch (e) {}
    }
};

// 全局 fetch 拦截器：自动携带 Access Token；收到 401 时刷新后重放原请求
(function () {
    const nativeFetch = window.fetch.bind(window);
    window.fetch = async function (input, init) {
        const isApi = typeof input === 'string' && input.indexOf('/api/') === 0;
        const isAuthApi = typeof input === 'string' && input.indexOf('/api/auth/') === 0;
        AuthManager._nativeFetch = nativeFetch;
        const doFetch = (token) => {
            const options = Object.assign({}, init || {});
            let headers;
            try { headers = new Headers(options.headers || (input && input.headers) || {}); }
            catch (e) { headers = new Headers(); }
            if (token && !headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
            options.headers = headers;
            if (isApi) options.credentials = 'same-origin';
            return nativeFetch(input, options);
        };
        let res = await doFetch(AuthManager.accessToken);
        if (res.status === 401 && isApi && !isAuthApi) {
            try {
                await AuthManager.refresh();
                res = await doFetch(AuthManager.accessToken);
            } catch (e) { /* 刷新失败保持原 401 */ }
        }
        return res;
    };
})();
