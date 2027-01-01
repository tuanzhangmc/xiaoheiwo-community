/* 小黑窝通行证 · 合作站点 */
(function (global) {
    'use strict';

    var DEFAULT_API = 'https://xiaoheiwo.cn';
    var TOKEN_KEY = 'yaoling_sso_site_token';
    var USER_KEY = 'yaoling_sso_user';

    var cfg = {
        apiBase: DEFAULT_API,
        site: '',
        pollInterval: 60000,
        onLogin: null,
        onLogout: null,
        onProfile: null
    };

    var state = {
        user: null,
        token: '',
        pollTimer: null
    };

    function api(path) { return cfg.apiBase.replace(/\/+$/, '') + path; }

    function store(key, value) {
        try {
            if (value === null) global.localStorage.removeItem(key);
            else global.localStorage.setItem(key, value);
        } catch (e) { }
    }

    function load(key) {
        try { return global.localStorage.getItem(key) || ''; } catch (e) { return ''; }
    }

    /* 老浏览器没有 fetch 时退回 XHR */
    function request(url, options, done) {
        var opts = options || {};
        var body = opts.body ? JSON.stringify(opts.body) : null;
        if (global.fetch) {
            var init = {
                method: opts.method || 'GET',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' }
            };
            if (body) init.body = body;
            global.fetch(url, init).then(function (res) {
                return res.json();
            }).then(function (data) {
                done(null, data);
            })['catch'](function (err) {
                done(err);
            });
            return;
        }
        var xhr = new XMLHttpRequest();
        xhr.open(opts.method || 'GET', url, true);
        xhr.withCredentials = true;
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.onreadystatechange = function () {
            if (xhr.readyState !== 4) return;
            var data = null;
            try { data = JSON.parse(xhr.responseText); } catch (e) { }
            done(xhr.status >= 200 && xhr.status < 300 ? null : new Error('http ' + xhr.status), data);
        };
        xhr.send(body);
    }

    function param(name) {
        var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(global.location.search || '');
        return m ? decodeURIComponent(m[1]) : '';
    }

    function saveUser(user) {
        state.user = user || null;
        if (user) store(USER_KEY, JSON.stringify(user));
        else store(USER_KEY, null);
    }

    function fire(name, arg) {
        var fn = cfg[name];
        if (typeof fn !== 'function') return;
        try { fn(arg); } catch (e) { }
    }

    /* 用 sso_ticket 换站点令牌 + 用户资料（票据一次性，用完即失效） */
    function consumeTicket(ticket, done) {
        request(api('/api/yaoLing/verify'), {
            method: 'POST',
            body: { ticket: ticket, site: cfg.site }
        }, function (err, data) {
            if (err || !data || !data.success) {
                done(err || new Error((data && data.error) || '票据换取失败'));
                return;
            }
            state.token = data.siteToken || '';
            store(TOKEN_KEY, state.token);
            var user = {
                id: data.userId,
                username: data.username,
                nickname: data.nickname,
                avatar: data.avatar
            };
            saveUser(user);
            done(null, user);
        });
    }

    /* 从地址栏清掉票据参数，避免刷新时重复使用 */
    function cleanUrl() {
        try {
            if (!global.history || !global.history.replaceState) return;
            var q = (global.location.search || '')
                .replace(/([?&])(sso_ticket|sso_site)=[^&#]*/g, '$1')
                .replace(/[?&]+$/, '');
            global.history.replaceState({}, '', global.location.pathname + q + (global.location.hash || ''));
        } catch (e) { }
    }

    function login(redirect) {
        var target = redirect || global.location.href.split('#')[0];
        var url = api('/api/yaoLing/sso/launch')
            + '?site=' + encodeURIComponent(cfg.site)
            + '&redirect=' + encodeURIComponent(target);
        global.location.href = url;
    }

    /* 站点令牌有效期 30 分钟，可重复拉取（不消费令牌） */
    function me(done) {
        var token = state.token || load(TOKEN_KEY);
        if (!token) { if (done) done(new Error('没有站点令牌')); return; }
        request(api('/api/yaoLing/sso/me?siteToken=' + encodeURIComponent(token)), { method: 'GET' }, function (err, data) {
            if (err || !data || !data.success) { if (done) done(err || new Error('拉取失败')); return; }
            saveUser(data.user);
            if (done) done(null, data.user);
        });
    }

    /* 轮询通行证登录态：由已登录变为未登录 → onLogout（单点退出） */
    function watchLogout() {
        if (state.pollTimer) global.clearInterval(state.pollTimer);
        var lastLoggedIn = true;
        function tick() {
            request(api('/api/yaoLing/sso/status'), { method: 'GET' }, function (err, data) {
                if (err || !data || data.success !== true) return;
                if (data.loggedIn && data.user) {
                    lastLoggedIn = true;
                    var prev = state.user;
                    saveUser(data.user);
                    if (prev && (prev.nickname !== data.user.nickname || prev.avatar !== data.user.avatar)) {
                        fire('onProfile', data.user);
                    }
                } else if (lastLoggedIn) {
                    lastLoggedIn = false;
                    state.token = '';
                    store(TOKEN_KEY, null);
                    saveUser(null);
                    fire('onLogout');
                }
            });
        }
        tick();
        state.pollTimer = global.setInterval(tick, cfg.pollInterval);
        return function stop() {
            if (state.pollTimer) global.clearInterval(state.pollTimer);
            state.pollTimer = null;
        };
    }

    function init(options) {
        var opts = options || {};
        for (var k in opts) {
            if (Object.prototype.hasOwnProperty.call(opts, k)) cfg[k] = opts[k];
        }
        if (!cfg.site) throw new Error('YaolingSSO.init 缺少 site');

        var ticket = param('sso_ticket');
        if (ticket) {
            consumeTicket(ticket, function (err, user) {
                cleanUrl();
                if (err) { fire('onLogout'); return; }
                fire('onLogin', user);
                watchLogout();
            });
            return;
        }

        // 本地有缓存身份时先回调一次，随后用 status 校正真实登录态
        var cached = load(USER_KEY);
        if (cached) {
            try { state.user = JSON.parse(cached); } catch (e) { }
            if (state.user) fire('onLogin', state.user);
        }
        request(api('/api/yaoLing/sso/status'), { method: 'GET' }, function (err, data) {
            if (!err && data && data.success === true && data.loggedIn === false) {
                state.token = '';
                store(TOKEN_KEY, null);
                saveUser(null);
                fire('onLogout');
                return;
            }
            watchLogout();
        });
    }

    global.YaolingSSO = {
        init: init,
        login: login,
        me: me,
        watchLogout: watchLogout,
        user: function () { return state.user; },
        token: function () { return state.token || load(TOKEN_KEY); }
    };
})(window);
