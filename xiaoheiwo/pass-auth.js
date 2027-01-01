/* 小黑窝 · 统一通行证登录层 */
(function () {
    'use strict';

    const API = {
        login: '/api/yaoLing/login',
        logout: '/api/yaoLing/logout',
        user: '/api/yaoLing/user',
        register: '/api/yaoLing/register',
        sendCode: '/api/yaoLing/sendCode',
        sendResetCode: '/api/yaoLing/password/sendResetCode',
        resetPassword: '/api/yaoLing/password/reset',
        siteLogin: '/api/yaoLing/siteLogin',
        identitySites: '/api/yaoLing/identity-sites'
    };

    let passUser = null;
    let identitySites = [];
    let initialized = false;
    let codeTimer = null;
    let codeCountdown = 0;

    function apiCall(url, options) {
        const opts = options || {};
        if (opts.body && typeof opts.body === 'object') {
            opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
            opts.body = JSON.stringify(opts.body);
        }
        opts.credentials = 'include';
        return fetch(url, opts).then(r => r.json()).catch(() => ({ success: false, error: '网络请求失败' }));
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function ensureStyle() {
        if (document.getElementById('paStyle')) return;
        const style = document.createElement('style');
        style.id = 'paStyle';
        style.textContent = `
            .pa-user-area { display: flex; align-items: center; gap: 12px; }
            .pa-user-name {
                display: inline-flex; align-items: center; gap: 8px;
                color: var(--primary-dark, #3d6b3d); font-weight: 500;
                cursor: pointer; font-size: 0.95rem;
            }
            .pa-user-name .pa-avatar {
                width: 30px; height: 30px; border-radius: 50%; object-fit: cover;
                border: 2px solid rgba(90, 143, 90, 0.35);
            }
            .pa-user-name .pa-avatar-letter {
                width: 30px; height: 30px; border-radius: 50%;
                display: inline-flex; align-items: center; justify-content: center;
                background: linear-gradient(135deg, #7ab87a, #5a8f5a); color: #fff;
                font-size: 0.85rem; font-weight: 600;
            }
            .pa-login-btn {
                display: inline-flex; align-items: center; justify-content: center;
                padding: 7px 18px; border-radius: 999px;
                background: #fff; color: var(--primary-dark, #3d6b3d);
                border: 1.5px solid var(--primary-color, #5a8f5a);
                font-size: 0.88rem; font-weight: 600; line-height: 1.1; text-decoration: none;
                box-shadow: 0 2px 8px rgba(61, 107, 61, 0.12);
                cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent;
                transition:
                    transform 160ms cubic-bezier(0.23, 1, 0.32, 1),
                    background-color 160ms ease,
                    border-color 160ms ease,
                    box-shadow 160ms ease;
            }
            .pa-login-btn:active { transform: scale(0.96); }
            body.dark-theme .pa-login-btn {
                background: rgba(30, 38, 30, 0.9); color: #cfe6cf;
                border-color: rgba(122, 184, 122, 0.7);
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
            }
            @media (hover: hover) and (pointer: fine) {
                .pa-login-btn:hover {
                    background: rgba(90, 143, 90, 0.12);
                    border-color: var(--primary-dark, #3d6b3d);
                    transform: translateY(-1px);
                }
                .pa-login-btn:hover:active { transform: scale(0.96); }
                body.dark-theme .pa-login-btn:hover {
                    background: rgba(122, 184, 122, 0.18);
                    border-color: #a5d3a5;
                }
            }
            @media (prefers-reduced-motion: reduce) {
                .pa-login-btn { transition: background-color 120ms ease, border-color 120ms ease; }
                .pa-login-btn:hover, .pa-login-btn:active { transform: none; }
            }
            .pa-toast {
                position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%) translateY(16px);
                background: rgba(58, 58, 58, 0.92); color: #fff; padding: 11px 22px;
                border-radius: 10px; font-size: 0.9rem; opacity: 0; pointer-events: none;
                transition: all 0.28s ease; z-index: 100000; max-width: 86vw; text-align: center;
            }
            .pa-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
            .pa-toast.success { background: rgba(61, 107, 61, 0.95); }
            .pa-toast.error { background: rgba(176, 58, 46, 0.95); }
            #paModal .modal-content { max-height: 86vh; overflow-y: auto; }
            /* 深色模式：通行证弹窗 */
            body.dark-theme #paModal .modal-content {
                background: #202620; color: #e8e8e8;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
            }
            body.dark-theme #paModal .modal-header { border-bottom-color: rgba(122, 184, 122, 0.25); }
            body.dark-theme #paModal .modal-header h2 { color: #cfe6cf; }
            body.dark-theme #paModal .modal-header .close { color: #b9c9b5; }
            body.dark-theme #paModal .auth-tabs { background: rgba(255, 255, 255, 0.06); }
            body.dark-theme #paModal .auth-tab { color: #b9c9b5; }
            body.dark-theme #paModal .auth-tab.active {
                background: rgba(122, 184, 122, 0.22); color: #e9f3e6; box-shadow: none;
            }
            body.dark-theme #paModal .form-group label { color: #c2d3bd; }
            body.dark-theme #paModal .form-group input,
            body.dark-theme #paModal .form-group textarea,
            body.dark-theme #paModal .form-group select {
                background: rgba(255, 255, 255, 0.07);
                border-color: rgba(122, 184, 122, 0.28);
                color: #e9f3e6;
            }
            body.dark-theme #paModal .form-group input::placeholder { color: rgba(233, 243, 230, 0.42); }
            body.dark-theme #paModal .btn-primary { background: #4f8a4f; color: #fff; }
            body.dark-theme #paModal .btn-secondary {
                background: rgba(255, 255, 255, 0.08); color: #cfe6cf;
                border: 1px solid rgba(122, 184, 122, 0.28);
            }
            body.dark-theme #paModal .profile-block { border-bottom-color: rgba(122, 184, 122, 0.2); }
        `;
        document.head.appendChild(style);
    }

    function ensureToast() {
        if (document.getElementById('paToast')) return;
        const t = document.createElement('div');
        t.id = 'paToast';
        t.className = 'pa-toast';
        document.body.appendChild(t);
    }

    function toast(msg, type) {
        ensureToast();
        const t = document.getElementById('paToast');
        t.textContent = msg;
        t.className = 'pa-toast show' + (type ? ' ' + type : '');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => { t.className = 'pa-toast'; }, 2800);
    }

    function ensureUserArea() {
        let area = document.querySelector('.user-area') || document.getElementById('userArea');
        if (area) {
            area.classList.add('pa-user-area');
            return area;
        }
        const navContainer = document.querySelector('.nav-container') || document.querySelector('.navbar');
        if (!navContainer) return null;
        area = document.createElement('div');
        area.className = 'user-area pa-user-area';
        area.id = 'paUserArea';
        const hamburger = navContainer.querySelector('.hamburger');
        if (hamburger) navContainer.insertBefore(area, hamburger);
        else navContainer.appendChild(area);
        return area;
    }

    const mqMobileNav = window.matchMedia('(max-width: 768px)');

    // 手机端把登录按钮/用户卡片收进汉堡菜单，桌面端放回顶栏
    function placeUserArea() {
        const area = document.querySelector('.pa-user-area');
        const menu = document.querySelector('.nav-menu');
        const navContainer = document.querySelector('.nav-container');
        if (!area || !menu || !navContainer) return;

        if (mqMobileNav.matches) {
            let item = menu.querySelector('.nav-user-item');
            if (!item) {
                item = document.createElement('li');
                item.className = 'nav-user-item';
                menu.appendChild(item);
            }
            if (area.parentNode !== item) item.appendChild(area);
        } else {
            if (area.parentNode !== navContainer) {
                const hamburger = navContainer.querySelector('.hamburger');
                if (hamburger) navContainer.insertBefore(area, hamburger);
                else navContainer.appendChild(area);
            }
            const item = menu.querySelector('.nav-user-item');
            if (item) item.remove();
        }
    }

    function renderUserArea() {
        const area = ensureUserArea();
        if (!area) return;
        if (passUser) {
            const name = passUser.nickname || passUser.username;
            const avatarHtml = passUser.avatar
                ? '<img class="pa-avatar" src="' + escapeHtml(passUser.avatar) + '" alt="" onerror="this.style.display=\'none\'">'
                : '<span class="pa-avatar-letter">' + escapeHtml(String(name).charAt(0).toUpperCase()) + '</span>';
            area.innerHTML = '<span class="pa-user-name" onclick="PassAuth.openProfile()">'
                + avatarHtml + '<span>' + escapeHtml(name) + '</span></span>'
                + '<button class="btn btn-secondary" style="padding:6px 14px;font-size:0.82rem;" onclick="PassAuth.logout()">退出</button>';
        } else {
            area.innerHTML = '<button class="pa-login-btn" onclick="PassAuth.open(\'login\')">登录</button>';
        }
        placeUserArea();
    }

    function modalHtml() {
        return ''
            + '<div id="paModal" class="modal" style="display:none;">'
            + '  <div class="modal-content">'
            + '    <div class="modal-header"><h2>小黑窝通行证</h2><span class="close" onclick="PassAuth.close()">&times;</span></div>'
            + '    <div class="modal-body">'
            + '      <div class="auth-tabs">'
            + '        <button class="auth-tab active" data-pa-tab="login" onclick="PassAuth.tab(\'login\')">登录</button>'
            + '        <button class="auth-tab" data-pa-tab="register" onclick="PassAuth.tab(\'register\')">注册</button>'
            + '        <button class="auth-tab" data-pa-tab="forgot" onclick="PassAuth.tab(\'forgot\')">找回密码</button>'
            + '        <button class="auth-tab" data-pa-tab="site" id="paSiteTabBtn" style="display:none;" onclick="PassAuth.tab(\'site\')">站点账号</button>'
            + '      </div>'
            + '      <form id="paLoginForm" class="auth-form active" onsubmit="PassAuth.submitLogin(event)">'
            + '        <div class="form-group"><label>账号</label><input type="text" id="paLoginUsername" placeholder="通行证账号"></div>'
            + '        <div class="form-group"><label>密码</label><input type="password" id="paLoginPassword" placeholder="密码"></div>'
            + '        <button type="submit" class="btn btn-primary">登录</button>'
            + '      </form>'
            + '      <form id="paRegisterForm" class="auth-form" onsubmit="PassAuth.submitRegister(event)">'
            + '        <div class="form-group"><label>账号</label><input type="text" id="paRegUsername" placeholder="2 个字符以上"></div>'
            + '        <div class="form-group"><label>昵称</label><input type="text" id="paRegNickname" placeholder="显示名称"></div>'
            + '        <div class="form-group"><label>密码</label><input type="password" id="paRegPassword" placeholder="至少 6 位"></div>'
            + '        <div class="form-group"><label>确认密码</label><input type="password" id="paRegPassword2" placeholder="再输入一次"></div>'
            + '        <div class="form-group"><label>邮箱</label><input type="email" id="paRegEmail" placeholder="用于找回密码"></div>'
            + '        <div class="form-group"><label>邮箱验证码</label>'
            + '          <div class="code-input-row"><input type="text" id="paRegCode" placeholder="6 位验证码" maxlength="6">'
            + '          <button type="button" class="btn btn-secondary code-btn" id="paRegCodeBtn" onclick="PassAuth.sendCode()">发送验证码</button></div>'
            + '        </div>'
            + '        <button type="submit" class="btn btn-primary">注册通行证</button>'
            + '      </form>'
            + '      <form id="paForgotForm" class="auth-form" onsubmit="PassAuth.submitReset(event)">'
            + '        <div id="paResetStep1">'
            + '          <div class="form-group"><label>通行证账号</label><input type="text" id="paResetUsername" placeholder="输入账号获取验证码"></div>'
            + '          <button type="button" class="btn btn-primary" onclick="PassAuth.sendResetCode()">发送验证码到绑定邮箱</button>'
            + '        </div>'
            + '        <div id="paResetStep2" style="display:none;">'
            + '          <div class="form-group"><label>邮箱验证码</label><input type="text" id="paResetCode" placeholder="6 位验证码" maxlength="6"></div>'
            + '          <div class="form-group"><label>新密码</label><input type="password" id="paResetPwd" placeholder="至少 6 位"></div>'
            + '          <div class="form-group"><label>确认新密码</label><input type="password" id="paResetPwd2" placeholder="再输入一次"></div>'
            + '          <button type="submit" class="btn btn-primary">重置密码</button>'
            + '        </div>'
            + '      </form>'
            + '      <form id="paSiteForm" class="auth-form" onsubmit="PassAuth.submitSiteLogin(event)">'
            + '        <div class="form-group"><label>站点</label><select id="paSiteSelect"></select></div>'
            + '        <div class="form-group"><label>站点账号</label><input type="text" id="paSiteUsername" placeholder="该站点的用户名"></div>'
            + '        <div class="form-group"><label>站点密码</label><input type="password" id="paSitePassword" placeholder="该站点的密码"></div>'
            + '        <p class="pa-site-note" style="margin:-2px 0 12px;font-size:0.76rem;line-height:1.7;opacity:0.72;">密码只用于向该站点校验身份，小黑窝不会保存。首次登录会为你创建一个带站点前缀的独立账号。</p>'
            + '        <button type="submit" class="btn btn-primary">用站点账号登录</button>'
            + '      </form>'
            + '      <p class="pa-policy-note" style="margin-top:14px;font-size:0.78rem;line-height:1.7;opacity:0.72;text-align:center;">登录或注册即表示你已阅读并同意 <a href="/xiaoheiwo/pages/privacy.html" target="_blank" style="color:inherit;text-decoration:underline;">《隐私政策》</a> 与 <a href="/xiaoheiwo/pages/terms.html" target="_blank" style="color:inherit;text-decoration:underline;">《服务条款》</a></p>'
            + '    </div>'
            + '  </div>'
            + '</div>';
    }

    function ensureModal() {
        if (document.getElementById('paModal')) return;
        const wrap = document.createElement('div');
        wrap.innerHTML = modalHtml();
        document.body.appendChild(wrap.firstElementChild);
    }

    // 反向 SSO：可用的站点账号登录来源
    async function loadIdentitySites() {
        const res = await apiCall(API.identitySites);
        identitySites = (res && res.success && Array.isArray(res.sites)) ? res.sites : [];
        const btn = document.getElementById('paSiteTabBtn');
        if (btn) btn.style.display = identitySites.length ? '' : 'none';
        const sel = document.getElementById('paSiteSelect');
        if (sel) {
            sel.innerHTML = identitySites.map(s => '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.name) + '</option>').join('');
        }
        return identitySites;
    }

    async function submitSiteLogin(e) {
        e.preventDefault();
        const sel = document.getElementById('paSiteSelect');
        const siteId = sel ? sel.value : '';
        const username = document.getElementById('paSiteUsername').value.trim();
        const password = document.getElementById('paSitePassword').value;
        if (!siteId) { toast('暂无可用的站点账号登录', 'error'); return; }
        if (!username || !password) { toast('请输入站点账号和密码', 'error'); return; }
        toast('正在向站点校验身份...');
        const res = await apiCall(API.siteLogin, { method: 'POST', body: { siteId, username, password } });
        if (res && res.success) {
            passUser = res.user;
            document.getElementById('paSitePassword').value = '';
            close();
            renderUserArea();
            toast('登录成功，欢迎回来！', 'success');
            window.dispatchEvent(new CustomEvent('pass:login', { detail: passUser }));
        } else {
            toast((res && res.error) || '站点账号登录失败', 'error');
        }
    }

    function open(tab) {
        ensureModal();
        document.getElementById('paModal').style.display = 'flex';
        setTab(tab || 'login');
    }
    function close() {
        const m = document.getElementById('paModal');
        if (m) m.style.display = 'none';
    }
    function setTab(tab) {
        document.querySelectorAll('#paModal .auth-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.paTab === tab);
        });
        document.querySelectorAll('#paModal .auth-form').forEach(f => f.classList.remove('active'));
        const form = document.getElementById('pa' + tab.charAt(0).toUpperCase() + tab.slice(1) + 'Form');
        if (form) form.classList.add('active');
    }

    function startCountdown() {
        codeCountdown = 60;
        const btn = document.getElementById('paRegCodeBtn');
        if (!btn) return;
        btn.disabled = true;
        btn.textContent = codeCountdown + 's 后重发';
        clearInterval(codeTimer);
        codeTimer = setInterval(() => {
            codeCountdown--;
            if (codeCountdown <= 0) {
                clearInterval(codeTimer);
                btn.disabled = false;
                btn.textContent = '发送验证码';
            } else {
                btn.textContent = codeCountdown + 's 后重发';
            }
        }, 1000);
    }

    async function submitLogin(e) {
        e.preventDefault();
        const username = document.getElementById('paLoginUsername').value.trim();
        const password = document.getElementById('paLoginPassword').value;
        if (!username || !password) { toast('请输入账号和密码', 'error'); return; }
        toast('正在登录...');
        const res = await apiCall(API.login, { method: 'POST', body: { username, password } });
        if (res && res.success) {
            passUser = res.user;
            document.getElementById('paLoginPassword').value = '';
            close();
            renderUserArea();
            toast('登录成功，欢迎回来！', 'success');
            window.dispatchEvent(new CustomEvent('pass:login', { detail: passUser }));
        } else {
            toast((res && res.error) || '登录失败', 'error');
        }
    }

    async function sendCode() {
        const email = document.getElementById('paRegEmail').value.trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('请输入有效的邮箱', 'error'); return; }
        if (codeCountdown > 0) return;
        toast('正在发送验证码...');
        const res = await apiCall(API.sendCode, { method: 'POST', body: { email } });
        if (res && res.success) {
            toast('验证码已发送，请查收邮箱', 'success');
            startCountdown();
        } else {
            toast((res && res.error) || '验证码发送失败', 'error');
        }
    }

    async function submitRegister(e) {
        e.preventDefault();
        const username = document.getElementById('paRegUsername').value.trim();
        const nickname = document.getElementById('paRegNickname').value.trim();
        const password = document.getElementById('paRegPassword').value;
        const password2 = document.getElementById('paRegPassword2').value;
        const email = document.getElementById('paRegEmail').value.trim();
        const code = document.getElementById('paRegCode').value.trim();
        if (!username || username.length < 2) { toast('账号至少 2 个字符', 'error'); return; }
        if (!nickname) { toast('请输入昵称', 'error'); return; }
        if (!password || password.length < 6) { toast('密码至少 6 位', 'error'); return; }
        if (password !== password2) { toast('两次密码不一致', 'error'); return; }
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('请输入有效邮箱', 'error'); return; }
        if (!code) { toast('请输入邮箱验证码', 'error'); return; }
        toast('正在提交注册...');
        const res = await apiCall(API.register, { method: 'POST', body: { username, nickname, password, email, code } });
        if (res && res.success) {
            toast('注册成功，请登录', 'success');
            setTab('login');
            document.getElementById('paLoginUsername').value = username;
        } else {
            toast((res && res.error) || '注册失败', 'error');
        }
    }

    async function sendResetCode() {
        const username = document.getElementById('paResetUsername').value.trim();
        if (!username) { toast('请输入通行证账号', 'error'); return; }
        toast('正在发送验证码...');
        const res = await apiCall(API.sendResetCode, { method: 'POST', body: { username } });
        if (res && res.success) {
            document.getElementById('paResetStep1').style.display = 'none';
            document.getElementById('paResetStep2').style.display = 'block';
            toast('验证码已发送到绑定邮箱', 'success');
        } else {
            toast((res && res.error) || '验证码发送失败', 'error');
        }
    }

    async function submitReset(e) {
        e.preventDefault();
        const username = document.getElementById('paResetUsername').value.trim();
        const code = document.getElementById('paResetCode').value.trim();
        const pwd = document.getElementById('paResetPwd').value;
        const pwd2 = document.getElementById('paResetPwd2').value;
        if (!code) { toast('请输入验证码', 'error'); return; }
        if (!pwd || pwd.length < 6) { toast('新密码至少 6 位', 'error'); return; }
        if (pwd !== pwd2) { toast('两次输入的新密码不一致', 'error'); return; }
        const res = await apiCall(API.resetPassword, { method: 'POST', body: { username, code, newPassword: pwd } });
        if (res && res.success) {
            close();
            setTab('login');
            document.getElementById('paLoginUsername').value = username;
            toast('密码已重置，请用新密码登录', 'success');
        } else {
            toast((res && res.error) || '密码重置失败', 'error');
        }
    }

    async function logout() {
        await apiCall(API.logout, { method: 'POST' });
        passUser = null;
        renderUserArea();
        toast('已退出登录', 'success');
        window.dispatchEvent(new CustomEvent('pass:logout'));
    }

    function openProfile() {
        window.location.href = '/xiaoheiwo/account.html#pass';
    }

    async function refresh() {
        const res = await apiCall(API.user);
        passUser = (res && res.success && res.user) ? res.user : null;
        renderUserArea();
        return passUser;
    }

    function init() {
        if (initialized) return;
        initialized = true;
        ensureStyle();
        ensureToast();
        ensureModal();
        ensureUserArea();
        loadIdentitySites();
        refresh();
        if (mqMobileNav.addEventListener) mqMobileNav.addEventListener('change', placeUserArea);
        else if (mqMobileNav.addListener) mqMobileNav.addListener(placeUserArea);

        // 菜单内点击登录/退出/昵称后收起汉堡菜单
        document.addEventListener('click', function (e) {
            if (!e.target.closest || !e.target.closest('.nav-user-item')) return;
            const menu = document.querySelector('.nav-menu.active');
            const hamburger = document.querySelector('.hamburger.active');
            if (menu) menu.classList.remove('active');
            if (hamburger) hamburger.classList.remove('active');
        });
    }

    // 站点流量埋点：同一会话同一页面只上报一次
    function reportPageView() {
        try {
            var path = location.pathname || '/';
            var key = 'xhw_pv_' + path;
            try {
                if (window.sessionStorage) {
                    if (sessionStorage.getItem(key)) return;
                    sessionStorage.setItem(key, '1');
                }
            } catch (e) { }
            fetch('/api/yaoLing/analytics/hit', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: path })
            }).catch(function () { });
        } catch (e) { }
    }

    window.PassAuth = {
        open: open,
        close: close,
        tab: setTab,
        submitLogin: submitLogin,
        submitRegister: submitRegister,
        sendCode: sendCode,
        sendResetCode: sendResetCode,
        submitReset: submitReset,
        submitSiteLogin: submitSiteLogin,
        loadIdentitySites: loadIdentitySites,
        logout: logout,
        openProfile: openProfile,
        refresh: refresh,
        getUser: function () { return passUser; }
    };
    // 兼容旧页面的调用名
    window.showLoginModal = function () { open('login'); };
    window.paOpenLogin = function () { open('login'); };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { init(); reportPageView(); });
    } else {
        init();
        reportPageView();
    }
})();
