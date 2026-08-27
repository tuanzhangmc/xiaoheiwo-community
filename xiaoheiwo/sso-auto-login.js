/* 妖灵社区SSO */
(function() {
    'use strict';

    const SSO_API = '/api/yaoLing/user';
    const SSO_FLAG_KEY = 'yaoling_sso_logged_in';
    const SSO_USER_KEY = 'yaoling_sso_user';

    // 页面是否登录
    function isChatLoggedIn() {
        try {
            const u = localStorage.getItem('lxh_chat_user_info');
            return u && JSON.parse(u) && JSON.parse(u).id;
        } catch { return false; }
    }

    // 是否SSO登录
    function isSsoAlreadyDone() {
        try {
            const flag = sessionStorage.getItem(SSO_FLAG_KEY);
            return flag === '1';
        } catch { return false; }
    }

    function markSsoDone() {
        try { sessionStorage.setItem(SSO_FLAG_KEY, '1'); } catch {}
    }

    // 通行证用户
    let lastPassToken = null;

    async function getPassUser() {
        try {
            console.log('[SSO] fetch /api/yaoLing/user ...');
            const res = await fetch(SSO_API, { credentials: 'include' });
            console.log('[SSO] API响应状态:', res.status);
            const data = await res.json();
            console.log('[SSO] API响应数据:', data);
            if (data && data.success && data.user) {
                if (data.token) lastPassToken = data.token;
                return data.user;
            }
        } catch (e) {
            console.warn('[SSO] 获取通行证信息失败:', e.message);
        }
        return null;
    }

    let ssoLoginPending = false;

    // 聊天室SSO登录（带重试）
    function chatSsoLogin(passUser, retryCount) {
        retryCount = retryCount || 0;
        return new Promise((resolve) => {
            window.__SSO_DEBUG = window.__SSO_DEBUG || [];
            window.__SSO_DEBUG.push('chatSsoLogin start (retry ' + retryCount + ')');

            if (ssoLoginPending) {
                window.__SSO_DEBUG.push('已有SSO登录流程在途，跳过本次调用');
                resolve(false);
                return;
            }

            if (typeof WebSocketManager === 'undefined') {
                window.__SSO_DEBUG.push('WebSocketManager undefined');
                resolve(false);
                return;
            }

            window.__SSO_DEBUG.push('WS status: ' + WebSocketManager.status);

            const doSsoLogin = () => {
                window.__SSO_DEBUG.push('doSsoLogin called, WS status: ' + WebSocketManager.status);
                if (!WebSocketManager.isConnected()) {
                    window.__SSO_DEBUG.push('WS not connected in doSsoLogin, will retry');
                    if (retryCount < 3) {
                        setTimeout(() => {
                            chatSsoLogin(passUser, retryCount + 1).then(resolve);
                        }, 2000);
                    } else {
                        resolve(false);
                    }
                    return;
                }

                if (ssoLoginPending) {
                    window.__SSO_DEBUG.push('已有SSO登录流程在途，跳过本次 doSsoLogin');
                    resolve(false);
                    return;
                }
                ssoLoginPending = true;

                let resolved = false;
                const finish = (ok) => {
                    if (resolved) return;
                    resolved = true;
                    ssoLoginPending = false;
                    resolve(ok);
                };

                try {
                    const message = {
                        type: 'sso_login',
                        data: {
                            passId: passUser.id,
                            username: passUser.username,
                            nickname: passUser.nickname,
                            passToken: lastPassToken || '',
                            timestamp: Date.now()
                        }
                    };
                    window.__SSO_DEBUG.push('Sending sso_login');
                    WebSocketManager.send(message);
                    window.__SSO_DEBUG.push('sso_login sent');
                } catch (e) {
                    window.__SSO_DEBUG.push('Send error: ' + e.message);
                    finish(false);
                    return;
                }

                // 监听登录结果
                const handler = (data) => {
                    if (resolved) return;
                    window.__SSO_DEBUG.push('loginResult received: ' + JSON.stringify(data));
                    if (data && data.success) {
                        const currentUser = {
                            id: data.user.id,
                            username: data.user.username,
                            password: '',
                            nickname: data.user.nickname,
                            avatar: data.user.avatar,
                            signature: data.user.signature || '',
                            email: data.user.email || '',
                            status: 'online',
                            joinedAt: data.user.joinedAt,
                            lastActive: Date.now(),
                            isAdmin: data.user.isAdmin || false,
                            isSuperAdmin: data.user.isSuperAdmin || false,
                            isSso: true
                        };

                        try {
                            if (typeof Storage !== 'undefined') {
                                Storage.saveUserInfo(currentUser);
                                window.__SSO_DEBUG.push('User saved to Storage');
                            }
                        } catch (e) {
                            window.__SSO_DEBUG.push('Storage error: ' + e.message);
                        }

                        try {
                            if (typeof UserManager !== 'undefined') {
                                UserManager.currentUser = currentUser;
                                window.__SSO_DEBUG.push('UserManager.currentUser set');
                            }
                        } catch (e) {
                            window.__SSO_DEBUG.push('UserManager error: ' + e.message);
                        }

                        // 刷新UI（进入后台按钮等依赖权限字段）
                        try {
                            if (typeof UIManager !== 'undefined' && typeof UIManager.updateUserInfo === 'function') {
                                UIManager.updateUserInfo();
                                window.__SSO_DEBUG.push('UIManager.updateUserInfo called');
                            }
                        } catch (e) {
                            window.__SSO_DEBUG.push('UIManager error: ' + e.message);
                        }

                        showSsoBadge(data.user.nickname);
                        finish(true);
                    } else {
                        window.__SSO_DEBUG.push('SSO login failed: ' + (data && data.message));
                        finish(false);
                    }
                };

                WebSocketManager.once('loginResult', handler);

                // 超时重试：先清除在途标志与旧监听器状态，再进入下一轮流程
                setTimeout(() => {
                    if (resolved) return;
                    window.__SSO_DEBUG.push('Timeout (3s), retryCount: ' + retryCount);
                    resolved = true;
                    ssoLoginPending = false;
                    if (retryCount < 3) {
                        setTimeout(() => {
                            chatSsoLogin(passUser, retryCount + 1).then(resolve);
                        }, 1000);
                    } else {
                        resolve(false);
                    }
                }, 3000);
            };

            if (WebSocketManager.isConnected()) {
                doSsoLogin();
            } else {
                window.__SSO_DEBUG.push('WS not connected, waiting for open...');
                // 等待连接，最多等3秒
                let openHandled = false;
                const onOpen = () => {
                    if (openHandled) return;
                    openHandled = true;
                    clearTimeout(waitTimer);
                    doSsoLogin();
                };
                // 用 on 而非 once：超时重试时可手动移除，避免叠加多个 open 监听
                WebSocketManager.on('open', onOpen);
                var waitTimer = setTimeout(() => {
                    window.__SSO_DEBUG.push('WS wait timeout, retrying...');
                    if (openHandled) return;
                    openHandled = true;
                    WebSocketManager.off('open', onOpen);
                    if (retryCount < 3) {
                        chatSsoLogin(passUser, retryCount + 1).then(resolve);
                    } else {
                        resolve(false);
                    }
                }, 3000);
            }
        });
    }

    // SSO登录标识
    function showSsoBadge(nickname) {
        let badge = document.getElementById('sso-badge');
        if (!badge) {
            if (!document.getElementById('sso-badge-style')) {
                const style = document.createElement('style');
                style.id = 'sso-badge-style';
                style.textContent = [
                    '@keyframes sso-pulse{0%,100%{opacity:1}50%{opacity:0.4}}',
                    '#sso-badge{position:fixed;top:12px;right:16px;z-index:9998;cursor:pointer;',
                    'font-size:12px;letter-spacing:0.05em;user-select:none;',
                    'transition:width 0.3s ease,padding 0.3s ease,background 0.3s ease;',
                    'overflow:hidden;white-space:nowrap;display:flex;align-items:center;',
                    'height:24px;border-radius:12px;padding:0 7px;',
                    'background:rgba(76,175,80,0.12);border:1px solid rgba(76,175,80,0.3);',
                    'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}',
                    '#sso-badge:hover{padding:0 14px;height:28px;border-radius:14px;',
                    'background:rgba(76,175,80,0.18);border-color:rgba(76,175,80,0.5);}',
                    '#sso-badge .sso-dot{width:8px;height:8px;border-radius:50%;background:#4CAF50;',
                    'flex-shrink:0;animation:sso-pulse 2s ease-in-out infinite;}',
                    '#sso-badge .sso-text{max-width:0;opacity:0;overflow:hidden;',
                    'transition:max-width 0.3s ease,opacity 0.3s ease,margin 0.3s ease;margin-left:0;}',
                    '#sso-badge:hover .sso-text{max-width:200px;opacity:1;margin-left:6px;}',
                    '#sso-badge .sso-close{max-width:0;opacity:0;overflow:hidden;',
                    'transition:max-width 0.3s ease,opacity 0.3s ease;margin-left:0;',
                    'flex-shrink:0;font-size:14px;line-height:1;color:#4CAF50;}',
                    '#sso-badge:hover .sso-close{max-width:20px;opacity:0.6;margin-left:8px;}',
                    '#sso-badge .sso-close:hover{opacity:1;}'
                ].join('');
                document.head.appendChild(style);
            }

            badge = document.createElement('div');
            badge.id = 'sso-badge';
            badge.title = '点击返回妖灵社区';
            document.body.appendChild(badge);

            badge.addEventListener('click', function(e) {
                if (e.target.classList && e.target.classList.contains('sso-close')) {
                    e.stopPropagation();
                    badge.classList.add('sso-collapsed');
                    badge.innerHTML = '<span class="sso-dot"></span>';
                    badge.title = '社区账号已登录 · 点击展开';
                    badge.onclick = function(e) {
                        badge.classList.remove('sso-collapsed');
                        badge.innerHTML = '<span class="sso-dot"></span><span class="sso-text">社区账号 · ' + (badge.dataset.nick || '已登录') + '</span><span class="sso-close">×</span>';
                        badge.onclick = function() { window.location.href = '/index.html'; };
                    };
                } else {
                    window.location.href = '/index.html';
                }
            });
        }
        badge.dataset.nick = nickname || '已登录';
        if (!badge.classList.contains('sso-collapsed')) {
            badge.innerHTML = '<span class="sso-dot"></span><span class="sso-text">社区账号 · ' + (nickname || '已登录') + '</span><span class="sso-close">×</span>';
        }
    }

    // 主流程
    async function init() {
        console.log('[SSO] 初始化SSO自动登录检测...');

        // SSO登录
        if (isSsoAlreadyDone()) {
            console.log('[SSO] 本次会话已SSO登录过，显示标识并刷新权限');
            const cached = localStorage.getItem(SSO_USER_KEY);
            if (cached) {
                try {
                    const u = JSON.parse(cached);
                    showSsoBadge(u.nickname);
                } catch {}
            }
        }

        // 聊天登录
        if (isChatLoggedIn()) {
            let localUser = null;
            try { localUser = JSON.parse(localStorage.getItem('lxh_chat_user_info')); } catch {}
            if (!localUser || !localUser.isSso) {
                console.log('[SSO] 聊天室已登录（非SSO用户），跳过SSO');
                return;
            }
            console.log('[SSO] 聊天室已登录（SSO用户），重新SSO刷新服务器权限');
        }

        // 通行证用户
        console.log('[SSO] 正在获取通行证用户信息...');
        const passUser = await getPassUser();
        if (!passUser) {
            console.log('[SSO] 未检测到通行证登录，跳过');
            return; // 未登录通行证，不做任何操作
        }
        console.log('[SSO] 通行证用户:', passUser.username, 'ID:', passUser.id);

        try { localStorage.setItem(SSO_USER_KEY, JSON.stringify(passUser)); } catch {}

        // 聊天室SSO登录
        console.log('[SSO] 开始聊天室WebSocket SSO登录...');
        const ok = await chatSsoLogin(passUser);
        if (ok) {
            markSsoDone();
            console.log('[SSO] SSO登录完成');
        } else {
            console.warn('[SSO] SSO登录失败');
        }
    }

    // 延迟启动，等待页面其他脚本加载和WebSocket稳定
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            setTimeout(init, 2000);
        });
    } else {
        setTimeout(init, 2000);
    }

    // 暴露全局方法
    window.YaoLingSSO = {
        login: init,
        getUser: getPassUser,
        showBadge: showSsoBadge
    };
})();
