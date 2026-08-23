(function() {
    'use strict';

    var LS_KEY = 'fan_user_info';
    var CHAT_LS_KEY = 'lxh_chat_user_info';
    var AUTH_EVENT = 'fan:auth:changed';
    var DEFAULT_AVATARS = [
        '../chat/assets/images/avatar1.jpg',
        '../chat/assets/images/avatar2.jpg',
        '../chat/assets/images/avatar3.png',
        '../chat/assets/images/avatar4.png'
    ];

    function getDefaultAvatar(id) {
        var idx = 0;
        if (id) {
            if (typeof id === 'number') idx = Math.abs(id) % 4;
            else idx = Math.abs(hashStr(String(id))) % 4;
        }
        return DEFAULT_AVATARS[idx];
    }

    function hashStr(s) {
        var h = 0;
        for (var i = 0; i < s.length; i++) {
            h = ((h << 5) - h) + s.charCodeAt(i);
            h |= 0;
        }
        return h;
    }

    function normalizeUser(u) {
        if (!u || typeof u !== 'object') return null;
        var id = u.id || u.userId || u.uid;
        if (!id) return null;
        var nickname = u.nickname || u.nick || u.username || '用户' + id;
        var username = u.username || u.user || nickname;
        var avatar = u.avatar || u.avatarUrl || u.headImg || getDefaultAvatar(id);
        var signature = u.signature || u.bio || u.sign || '';
        var isAdmin = !!u.isAdmin || u.role === 'admin' || u.role === 1;
        return {
            id: id,
            username: String(username),
            nickname: String(nickname),
            avatar: String(avatar),
            signature: String(signature),
            isAdmin: isAdmin
        };
    }

    function getUser() {
        try {
            var raw = localStorage.getItem(LS_KEY);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            return normalizeUser(obj);
        } catch (e) {
            return null;
        }
    }

    function saveUser(user) {
        var normalized = normalizeUser(user);
        if (!normalized) return false;
        try {
            localStorage.setItem(LS_KEY, JSON.stringify(normalized));
            emitAuthChanged();
            return true;
        } catch (e) {
            return false;
        }
    }

    function logout() {
        try { localStorage.removeItem(LS_KEY); } catch (e) {}
        emitAuthChanged();
        try { location.reload(); } catch (e) {}
    }

    function emitAuthChanged() {
        try {
            var evt;
            if (typeof CustomEvent === 'function') {
                evt = new CustomEvent(AUTH_EVENT, { detail: getUser() });
            } else {
                evt = document.createEvent('CustomEvent');
                evt.initCustomEvent(AUTH_EVENT, false, false, getUser());
            }
            window.dispatchEvent(evt);
        } catch (e) {}
    }

    function requireLogin(onOk) {
        var u = getUser();
        if (u) {
            if (typeof onOk === 'function') onOk(u);
            return;
        }
        openModal('login', function(user) {
            if (typeof onOk === 'function') onOk(user);
        });
    }

    var modalRoot = null;
    var modalMode = 'login';
    var modalLoginSuccessCb = null;

    function buildModalDom() {
        var mask = document.createElement('div');
        mask.className = 'fan-modal-mask';
        mask.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.5);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;z-index:9999;padding:20px;';

        var box = document.createElement('div');
        box.className = 'fan-modal-box';
        box.style.cssText = 'background:var(--fan-card-bg,#fff);border-radius:var(--fan-radius-lg,12px);box-shadow:0 20px 60px rgba(0,0,0,.18);max-width:380px;width:100%;padding:24px;animation:fanAuthPop .18s cubic-bezier(.4,0,.2,1);';

        var title = document.createElement('div');
        title.style.cssText = 'font-size:18px;font-weight:700;color:var(--fan-fg-highlighted,#2c3338);margin-bottom:4px;text-align:center;';
        title.textContent = '欢迎';

        var subtitle = document.createElement('div');
        subtitle.style.cssText = 'font-size:13px;color:var(--fan-text-muted,#8a8f99);text-align:center;margin-bottom:20px;';
        subtitle.textContent = '登录后即可创作和保存作品';

        var tabs = document.createElement('div');
        tabs.className = 'fan-modal-tabs';
        tabs.style.cssText = 'display:flex;gap:0;border-bottom:1px solid var(--fan-divider,rgba(0,0,0,.08));margin-bottom:20px;';

        function makeTab(label, mode) {
            var tab = document.createElement('div');
            tab.className = 'fan-modal-tab' + (modalMode === mode ? ' active' : '');
            tab.textContent = label;
            tab.dataset.mode = mode;
            tab.style.cssText = 'flex:1;padding:10px 0;text-align:center;font-size:14px;font-weight:600;color:var(--fan-text-muted,#8a8f99);cursor:pointer;transition:all .15s;border-bottom:2px solid transparent;';
            if (modalMode === mode) {
                tab.style.color = 'var(--fan-accent,#4CAF50)';
                tab.style.borderBottomColor = 'var(--fan-accent,#4CAF50)';
            }
            tab.addEventListener('click', function() {
                switchTab(mode);
            });
            return tab;
        }

        tabs.appendChild(makeTab('登录', 'login'));
        tabs.appendChild(makeTab('注册', 'register'));

        var errorEl = document.createElement('div');
        errorEl.className = 'fan-modal-error';
        errorEl.style.cssText = 'display:none;padding:8px 12px;margin-bottom:14px;background:rgba(236,65,55,.08);color:#ec4137;border-radius:var(--fan-radius-md,8px);font-size:13px;font-weight:500;';

        var formWrap = document.createElement('div');

        var closeBtn = document.createElement('button');
        closeBtn.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
        closeBtn.style.cssText = 'position:absolute;top:12px;right:12px;width:30px;height:30px;border:none;background:var(--fan-hover-bg,rgba(0,0,0,.035));border-radius:var(--fan-radius-md,8px);cursor:pointer;color:var(--fan-text-muted,#8a8f99);display:flex;align-items:center;justify-content:center;transition:all .15s;';
        closeBtn.title = '关闭';
        closeBtn.addEventListener('click', function() { closeModal(); });
        closeBtn.addEventListener('mouseenter', function() {
            this.style.background = 'rgba(236,65,55,.1)';
            this.style.color = '#ec4137';
        });
        closeBtn.addEventListener('mouseleave', function() {
            this.style.background = 'var(--fan-hover-bg,rgba(0,0,0,.035))';
            this.style.color = 'var(--fan-text-muted,#8a8f99)';
        });

        box.style.position = 'relative';
        box.appendChild(closeBtn);
        box.appendChild(title);
        box.appendChild(subtitle);
        box.appendChild(tabs);
        box.appendChild(errorEl);
        box.appendChild(formWrap);

        mask.appendChild(box);

        mask.addEventListener('click', function(e) {
            if (e.target === mask) closeModal();
        });

        function switchTab(mode) {
            modalMode = mode;
            var children = tabs.querySelectorAll('.fan-modal-tab');
            children.forEach(function(t) {
                var isActive = t.dataset.mode === mode;
                t.classList.toggle('active', isActive);
                t.style.color = isActive ? 'var(--fan-accent,#4CAF50)' : 'var(--fan-text-muted,#8a8f99)';
                t.style.borderBottomColor = isActive ? 'var(--fan-accent,#4CAF50)' : 'transparent';
            });
            renderForm();
        }

        function showError(msg) {
            errorEl.textContent = msg || '';
            errorEl.style.display = msg ? 'block' : 'none';
        }

        function renderForm() {
            formWrap.innerHTML = '';
            showError('');

            var fields = [];

            if (modalMode === 'register') {
                fields.push({ key: 'nickname', label: '昵称', type: 'text', placeholder: '请输入昵称' });
                fields.push({ key: 'username', label: '用户名', type: 'text', placeholder: '登录时使用' });
                fields.push({ key: 'password', label: '密码', type: 'password', placeholder: '至少6位' });
            } else {
                fields.push({ key: 'username', label: '用户名', type: 'text', placeholder: '请输入用户名' });
                fields.push({ key: 'password', label: '密码', type: 'password', placeholder: '请输入密码' });
            }

            var values = {};

            fields.forEach(function(f) {
                var wrap = document.createElement('div');
                wrap.className = 'fan-field';
                wrap.style.cssText = 'margin-bottom:14px;';

                var lbl = document.createElement('label');
                lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;color:var(--fan-fg,#5c6370);margin-bottom:6px;';
                lbl.textContent = f.label;

                var input = document.createElement('input');
                input.className = 'fan-input';
                input.type = f.type;
                input.placeholder = f.placeholder || '';
                input.style.cssText = 'width:100%;padding:10px 14px;border:1px solid var(--fan-input-border,rgba(0,0,0,.1));border-radius:var(--fan-radius-md,8px);font-size:14px;color:var(--fan-fg-highlighted,#2c3338);background:var(--fan-bg-color,#f7f8fa);outline:none;transition:all .15s;box-sizing:border-box;font-family:inherit;';
                input.addEventListener('focus', function() {
                    this.style.borderColor = 'var(--fan-accent,#4CAF50)';
                    this.style.boxShadow = '0 0 0 3px var(--fan-accented-bg,rgba(76,175,80,.12))';
                    this.style.background = 'var(--fan-card-bg,#fff)';
                });
                input.addEventListener('blur', function() {
                    this.style.borderColor = 'var(--fan-input-border,rgba(0,0,0,.1))';
                    this.style.boxShadow = 'none';
                    this.style.background = 'var(--fan-bg-color,#f7f8fa)';
                });
                input.addEventListener('input', function() {
                    values[f.key] = this.value;
                    if (errorEl.style.display === 'block') showError('');
                });

                wrap.appendChild(lbl);
                wrap.appendChild(input);
                formWrap.appendChild(wrap);
            });

            var submitBtn = document.createElement('button');
            submitBtn.className = 'fan-modal-submit';
            submitBtn.style.cssText = 'width:100%;padding:11px;margin-top:6px;background:linear-gradient(90deg,var(--fan-accent,#4CAF50),var(--fan-accent-light,#66bb6a));color:#fff;border:none;border-radius:var(--fan-radius-md,8px);font-size:15px;font-weight:700;cursor:pointer;transition:all .15s;box-shadow:0 2px 8px rgba(76,175,80,.25);font-family:inherit;';
            submitBtn.textContent = modalMode === 'login' ? '登录' : '注册并登录';
            submitBtn.addEventListener('mouseenter', function() {
                this.style.filter = 'brightness(1.06)';
                this.style.transform = 'translateY(-1px)';
                this.style.boxShadow = '0 4px 14px rgba(76,175,80,.35)';
            });
            submitBtn.addEventListener('mouseleave', function() {
                this.style.filter = '';
                this.style.transform = '';
                this.style.boxShadow = '0 2px 8px rgba(76,175,80,.25)';
            });

            submitBtn.addEventListener('click', function() {
                handleSubmit(values, submitBtn);
            });

            fields.forEach(function(f, idx) {
                var inputEl = formWrap.querySelectorAll('input')[idx];
                if (inputEl) {
                    inputEl.addEventListener('keydown', function(e) {
                        if (e.key === 'Enter') {
                            // 提交中忽略 Enter,防止重复提交
                            if (submitBtn.disabled) return;
                            values[f.key] = this.value;
                            handleSubmit(values, submitBtn);
                        }
                    });
                }
            });

            formWrap.appendChild(submitBtn);

            setTimeout(function() {
                var firstInput = formWrap.querySelector('input');
                if (firstInput) firstInput.focus();
            }, 50);
        }

        function handleSubmit(values, btn) {
            showError('');
            for (var k in values) {
                if (!values[k] || !String(values[k]).trim()) {
                    var labelMap = { username: '用户名', password: '密码', nickname: '昵称' };
                    showError('请输入' + (labelMap[k] || k));
                    return;
                }
            }
            if (modalMode === 'register' && values.password && values.password.length < 6) {
                showError('密码至少需要6位');
                return;
            }

            btn.disabled = true;
            btn.style.opacity = '0.7';
            btn.style.cursor = 'not-allowed';
            var originalText = btn.textContent;
            btn.textContent = '处理中...';

            var url = modalMode === 'login' ? '/api/fan/auth/login' : '/api/fan/auth/register';
            var body = JSON.stringify({
                username: String(values.username).trim(),
                password: String(values.password),
                nickname: values.nickname ? String(values.nickname).trim() : undefined
            });

            fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: body
            })
            .then(function(r) {
                try { return r.json(); } catch (e) { return { success: false, message: '服务器响应异常' }; }
            })
            .then(function(result) {
                btn.disabled = false;
                btn.style.opacity = '';
                btn.style.cursor = '';
                btn.textContent = originalText;

                if (!result) {
                    showError('服务器无响应');
                    return;
                }

                if (result.success && result.user) {
                    var saved = saveUser(result.user);
                    if (saved) {
                        var cb = modalLoginSuccessCb;
                        modalLoginSuccessCb = null;
                        closeModal();
                        if (typeof cb === 'function') {
                            try { cb(getUser()); } catch (e) {}
                        }
                        try { showToastMsg('登录成功', 'success'); } catch (e) {}
                    } else {
                        showError('登录状态保存失败');
                    }
                } else {
                    var err = result.error || result.message || (modalMode === 'login' ? '登录失败' : '注册失败');
                    showError(err);
                }
            })
            .catch(function() {
                btn.disabled = false;
                btn.style.opacity = '';
                btn.style.cursor = '';
                btn.textContent = originalText;
                showError('网络错误，请稍后重试');
            });
        }

        modalRoot = {
            mask: mask,
            tabs: tabs,
            renderForm: renderForm
        };

        document.body.appendChild(mask);
        renderForm();
    }

    function showToastMsg(msg, type) {
        var toast = document.createElement('div');
        toast.className = 'toast' + (type ? ' ' + type : ' info');
        toast.textContent = msg;
        document.body.appendChild(toast);
        setTimeout(function() {
            if (toast.parentNode) toast.parentNode.removeChild(toast);
        }, 2500);
    }

    function openModal(mode, onSuccess) {
        modalMode = (mode === 'register') ? 'register' : 'login';
        modalLoginSuccessCb = onSuccess || null;
        if (modalRoot && modalRoot.mask && modalRoot.mask.parentNode) {
            modalRoot.mask.style.display = 'flex';
            var children = modalRoot.tabs.querySelectorAll('.fan-modal-tab');
            children.forEach(function(t) {
                var isActive = t.dataset.mode === modalMode;
                t.classList.toggle('active', isActive);
                t.style.color = isActive ? 'var(--fan-accent,#4CAF50)' : 'var(--fan-text-muted,#8a8f99)';
                t.style.borderBottomColor = isActive ? 'var(--fan-accent,#4CAF50)' : 'transparent';
            });
            modalRoot.renderForm();
        } else {
            buildModalDom();
        }
    }

    function closeModal() {
        modalLoginSuccessCb = null;
        if (modalRoot && modalRoot.mask) {
            modalRoot.mask.style.display = 'none';
        }
    }

    function initHeader(rootEl) {
        if (!rootEl) return;
        rootEl.style.cssText = 'width:auto;height:auto;margin-right:12px;display:flex;align-items:center;';
        renderHeader(rootEl);
        window.addEventListener(AUTH_EVENT, function() {
            renderHeader(rootEl);
        });
    }

    function renderHeader(rootEl) {
        rootEl.innerHTML = '';
        var user = getUser();

        if (!user) {
            var loginBtn = document.createElement('button');
            loginBtn.className = 'fan-auth-btn';
            loginBtn.textContent = '登录';
            loginBtn.style.cssText = 'padding:7px 14px;border:1px solid var(--fan-divider,rgba(0,0,0,.08));background:var(--fan-btn-bg,#f2f3f5);color:var(--fan-fg-highlighted,#2c3338);border-radius:var(--fan-radius-md,8px);font-size:13px;font-weight:600;cursor:pointer;transition:all .15s;font-family:inherit;';
            loginBtn.addEventListener('mouseenter', function() {
                this.style.background = 'var(--fan-btn-hover-bg,#e5e7eb)';
            });
            loginBtn.addEventListener('mouseleave', function() {
                this.style.background = 'var(--fan-btn-bg,#f2f3f5)';
            });
            loginBtn.addEventListener('click', function() { openModal('login'); });

            var regBtn = document.createElement('button');
            regBtn.className = 'fan-auth-btn primary';
            regBtn.textContent = '注册';
            regBtn.style.cssText = 'padding:7px 14px;border:none;background:linear-gradient(90deg,var(--fan-accent,#4CAF50),var(--fan-accent-light,#66bb6a));color:#fff;border-radius:var(--fan-radius-md,8px);font-size:13px;font-weight:600;cursor:pointer;transition:all .15s;box-shadow:0 2px 6px rgba(76,175,80,.22);font-family:inherit;margin-left:6px;';
            regBtn.addEventListener('mouseenter', function() {
                this.style.filter = 'brightness(1.06)';
                this.style.transform = 'translateY(-1px)';
            });
            regBtn.addEventListener('mouseleave', function() {
                this.style.filter = '';
                this.style.transform = '';
            });
            regBtn.addEventListener('click', function() { openModal('register'); });

            rootEl.appendChild(loginBtn);
            rootEl.appendChild(regBtn);
        } else {
            var chip = document.createElement('div');
            chip.className = 'fan-user-chip';
            chip.style.cssText = 'display:flex;align-items:center;gap:10px;padding:4px 4px 4px 12px;background:var(--fan-card-bg,#fff);border:1px solid var(--fan-divider,rgba(0,0,0,.08));border-radius:999px;box-shadow:var(--fan-shadow-sm,0 1px 3px rgba(0,0,0,.04));';

            var avatar = document.createElement('img');
            avatar.src = user.avatar || getDefaultAvatar(user.id);
            avatar.alt = user.nickname;
            // 头像缺失时回落默认头像
            avatar.onerror = function() {
                if (this.getAttribute('data-fallback')) { this.style.display = 'none'; return; }
                this.setAttribute('data-fallback', '1');
                this.src = getDefaultAvatar(user.id);
            };
            avatar.style.cssText = 'width:32px;height:32px;border-radius:50%;object-fit:cover;border:2px solid var(--fan-accented-bg,rgba(76,175,80,.12));flex-shrink:0;';

            var nickWrap = document.createElement('div');
            nickWrap.style.cssText = 'display:flex;align-items:center;gap:10px;';

            var nickLink = document.createElement('a');
            nickLink.href = 'user.html?id=' + encodeURIComponent(user.id);
            nickLink.style.cssText = 'display:flex;align-items:center;gap:10px;text-decoration:none;';

            var nickSpan = document.createElement('span');
            nickSpan.style.cssText = 'font-size:13px;font-weight:600;color:var(--fan-fg-highlighted,#2c3338);white-space:nowrap;';
            nickSpan.textContent = user.nickname;

            var homeTag = document.createElement('span');
            homeTag.style.cssText = 'font-size:11px;padding:2px 8px;background:var(--fan-accented-bg,rgba(76,175,80,.12));color:var(--fan-accent-dark,#43a047);border-radius:999px;font-weight:600;white-space:nowrap;';
            homeTag.textContent = '我的主页';

            nickLink.appendChild(nickSpan);
            nickLink.appendChild(homeTag);

            var logoutBtn = document.createElement('button');
            logoutBtn.className = 'fan-logout-btn';
            logoutBtn.title = '退出登录';
            logoutBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>';
            logoutBtn.style.cssText = 'width:32px;height:32px;border:none;background:transparent;border-radius:50%;cursor:pointer;color:var(--fan-text-muted,#8a8f99);display:flex;align-items:center;justify-content:center;transition:all .15s;';
            logoutBtn.addEventListener('mouseenter', function() {
                this.style.background = 'rgba(236,65,55,.1)';
                this.style.color = '#ec4137';
            });
            logoutBtn.addEventListener('mouseleave', function() {
                this.style.background = 'transparent';
                this.style.color = 'var(--fan-text-muted,#8a8f99)';
            });
            logoutBtn.addEventListener('click', function() {
                if (confirm('确定要退出登录吗？')) {
                    logout();
                }
            });

            nickWrap.appendChild(nickLink);
            nickWrap.appendChild(logoutBtn);
            chip.appendChild(avatar);
            chip.appendChild(nickWrap);
            rootEl.appendChild(chip);
        }
    }

    function trySyncFromChatroom() {
        try {
            var current = localStorage.getItem(LS_KEY);
            if (current) return;
            var chatRaw = localStorage.getItem(CHAT_LS_KEY);
            if (!chatRaw) {
                var ssoRaw = localStorage.getItem('yaoling_sso_user');
                if (ssoRaw) {
                    try {
                        var ssoUser = JSON.parse(ssoRaw);
                        if (ssoUser && ssoUser.id) {
                            var id = ssoUser.id;
                            var nickname = ssoUser.nickname || ssoUser.username;
                            var avatar = ssoUser.avatar || '';
                            if (id && nickname) {
                                fetch('/api/fan/auth/me?userId=' + encodeURIComponent(id))
                                    .then(function(r) { try { return r.json(); } catch (e) { return null; } })
                                    .then(function(result) {
                                        if (result && result.success && result.user) {
                                            saveUser(result.user);
                                        } else {
                                            saveUser({
                                                id: id,
                                                username: ssoUser.username || id,
                                                nickname: nickname,
                                                avatar: avatar,
                                                signature: ssoUser.signature || '妖灵社区通行证用户',
                                                isAdmin: ssoUser.isAdmin || false
                                            });
                                        }
                                    })
                                    .catch(function() {
                                        saveUser({
                                            id: id,
                                            username: ssoUser.username || id,
                                            nickname: nickname,
                                            avatar: avatar,
                                            signature: '妖灵社区通行证用户',
                                            isAdmin: false
                                        });
                                    });
                            }
                        }
                    } catch (e) {}
                }
                return;
            }
            var chatUser;
            try { chatUser = JSON.parse(chatRaw); } catch (e) { return; }
            if (!chatUser || typeof chatUser !== 'object') return;
            var id = chatUser.id || chatUser.userId || chatUser.uid;
            var nickname = chatUser.nickname || chatUser.nick;
            if (!id) return;
            if (!nickname) return;

            fetch('/api/fan/auth/me?userId=' + encodeURIComponent(id))
                .then(function(r) {
                    try { return r.json(); } catch (e) { return null; }
                })
                .then(function(result) {
                    if (!result) return;
                    var userObj = null;
                    if (result.success && result.user) {
                        userObj = result.user;
                    } else if (result.id || result.userId) {
                        userObj = result;
                    }
                    if (userObj) {
                        saveUser(userObj);
                    }
                })
                .catch(function() {});
        } catch (e) {}
    }

    function injectModalAnim() {
        try {
            if (document.getElementById('fan-auth-style-inline')) return;
            var st = document.createElement('style');
            st.id = 'fan-auth-style-inline';
            st.textContent = '@keyframes fanAuthPop{from{transform:scale(.92);opacity:0}to{transform:scale(1);opacity:1}}';
            document.head.appendChild(st);
        } catch (e) {}
    }

    injectModalAnim();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', trySyncFromChatroom);
    } else {
        trySyncFromChatroom();
    }

    window.FanAuth = {
        getUser: getUser,
        saveUser: saveUser,
        logout: logout,
        requireLogin: requireLogin,
        openModal: openModal,
        closeModal: closeModal,
        initHeader: initHeader,
        _normalize: normalizeUser,
        _syncFromChatroom: trySyncFromChatroom
    };
})();
