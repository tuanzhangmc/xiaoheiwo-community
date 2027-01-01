function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
/* 小黑窝 · 统一通行证登录层 */
(function () {
  'use strict';

  var API = {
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
  var passUser = null;
  var identitySites = [];
  var initialized = false;
  var codeTimer = null;
  var codeCountdown = 0;
  function apiCall(url, options) {
    var opts = options || {};
    if (opts.body && _typeof(opts.body) === 'object') {
      opts.headers = Object.assign({
        'Content-Type': 'application/json'
      }, opts.headers || {});
      opts.body = JSON.stringify(opts.body);
    }
    opts.credentials = 'include';
    return fetch(url, opts).then(function (r) {
      return r.json();
    })["catch"](function () {
      return {
        success: false,
        error: '网络请求失败'
      };
    });
  }
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      }[c];
    });
  }
  function ensureStyle() {
    if (document.getElementById('paStyle')) return;
    var style = document.createElement('style');
    style.id = 'paStyle';
    style.textContent = "\n            .pa-user-area { display: flex; align-items: center; gap: 12px; }\n            .pa-user-name {\n                display: inline-flex; align-items: center; gap: 8px;\n                color: var(--primary-dark, #3d6b3d); font-weight: 500;\n                cursor: pointer; font-size: 0.95rem;\n            }\n            .pa-user-name .pa-avatar {\n                width: 30px; height: 30px; border-radius: 50%; object-fit: cover;\n                border: 2px solid rgba(90, 143, 90, 0.35);\n            }\n            .pa-user-name .pa-avatar-letter {\n                width: 30px; height: 30px; border-radius: 50%;\n                display: inline-flex; align-items: center; justify-content: center;\n                background: linear-gradient(135deg, #7ab87a, #5a8f5a); color: #fff;\n                font-size: 0.85rem; font-weight: 600;\n            }\n            .pa-login-btn {\n                display: inline-flex; align-items: center; justify-content: center;\n                padding: 7px 18px; border-radius: 999px;\n                background: #fff; color: var(--primary-dark, #3d6b3d);\n                border: 1.5px solid var(--primary-color, #5a8f5a);\n                font-size: 0.88rem; font-weight: 600; line-height: 1.1; text-decoration: none;\n                box-shadow: 0 2px 8px rgba(61, 107, 61, 0.12);\n                cursor: pointer; user-select: none; -webkit-tap-highlight-color: transparent;\n                transition:\n                    transform 160ms cubic-bezier(0.23, 1, 0.32, 1),\n                    background-color 160ms ease,\n                    border-color 160ms ease,\n                    box-shadow 160ms ease;\n            }\n            .pa-login-btn:active { transform: scale(0.96); }\n            body.dark-theme .pa-login-btn {\n                background: rgba(30, 38, 30, 0.9); color: #cfe6cf;\n                border-color: rgba(122, 184, 122, 0.7);\n                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);\n            }\n            @media (hover: hover) and (pointer: fine) {\n                .pa-login-btn:hover {\n                    background: rgba(90, 143, 90, 0.12);\n                    border-color: var(--primary-dark, #3d6b3d);\n                    transform: translateY(-1px);\n                }\n                .pa-login-btn:hover:active { transform: scale(0.96); }\n                body.dark-theme .pa-login-btn:hover {\n                    background: rgba(122, 184, 122, 0.18);\n                    border-color: #a5d3a5;\n                }\n            }\n            @media (prefers-reduced-motion: reduce) {\n                .pa-login-btn { transition: background-color 120ms ease, border-color 120ms ease; }\n                .pa-login-btn:hover, .pa-login-btn:active { transform: none; }\n            }\n            .pa-toast {\n                position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%) translateY(16px);\n                background: rgba(58, 58, 58, 0.92); color: #fff; padding: 11px 22px;\n                border-radius: 10px; font-size: 0.9rem; opacity: 0; pointer-events: none;\n                transition: all 0.28s ease; z-index: 100000; max-width: 86vw; text-align: center;\n            }\n            .pa-toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }\n            .pa-toast.success { background: rgba(61, 107, 61, 0.95); }\n            .pa-toast.error { background: rgba(176, 58, 46, 0.95); }\n            #paModal .modal-content { max-height: 86vh; overflow-y: auto; }\n            /* \u6DF1\u8272\u6A21\u5F0F\uFF1A\u901A\u884C\u8BC1\u5F39\u7A97 */\n            body.dark-theme #paModal .modal-content {\n                background: #202620; color: #e8e8e8;\n                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);\n            }\n            body.dark-theme #paModal .modal-header { border-bottom-color: rgba(122, 184, 122, 0.25); }\n            body.dark-theme #paModal .modal-header h2 { color: #cfe6cf; }\n            body.dark-theme #paModal .modal-header .close { color: #b9c9b5; }\n            body.dark-theme #paModal .auth-tabs { background: rgba(255, 255, 255, 0.06); }\n            body.dark-theme #paModal .auth-tab { color: #b9c9b5; }\n            body.dark-theme #paModal .auth-tab.active {\n                background: rgba(122, 184, 122, 0.22); color: #e9f3e6; box-shadow: none;\n            }\n            body.dark-theme #paModal .form-group label { color: #c2d3bd; }\n            body.dark-theme #paModal .form-group input,\n            body.dark-theme #paModal .form-group textarea,\n            body.dark-theme #paModal .form-group select {\n                background: rgba(255, 255, 255, 0.07);\n                border-color: rgba(122, 184, 122, 0.28);\n                color: #e9f3e6;\n            }\n            body.dark-theme #paModal .form-group input::placeholder { color: rgba(233, 243, 230, 0.42); }\n            body.dark-theme #paModal .btn-primary { background: #4f8a4f; color: #fff; }\n            body.dark-theme #paModal .btn-secondary {\n                background: rgba(255, 255, 255, 0.08); color: #cfe6cf;\n                border: 1px solid rgba(122, 184, 122, 0.28);\n            }\n            body.dark-theme #paModal .profile-block { border-bottom-color: rgba(122, 184, 122, 0.2); }\n        ";
    document.head.appendChild(style);
  }
  function ensureToast() {
    if (document.getElementById('paToast')) return;
    var t = document.createElement('div');
    t.id = 'paToast';
    t.className = 'pa-toast';
    document.body.appendChild(t);
  }
  function toast(msg, type) {
    ensureToast();
    var t = document.getElementById('paToast');
    t.textContent = msg;
    t.className = 'pa-toast show' + (type ? ' ' + type : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () {
      t.className = 'pa-toast';
    }, 2800);
  }
  function ensureUserArea() {
    var area = document.querySelector('.user-area') || document.getElementById('userArea');
    if (area) {
      area.classList.add('pa-user-area');
      return area;
    }
    var navContainer = document.querySelector('.nav-container') || document.querySelector('.navbar');
    if (!navContainer) return null;
    area = document.createElement('div');
    area.className = 'user-area pa-user-area';
    area.id = 'paUserArea';
    var hamburger = navContainer.querySelector('.hamburger');
    if (hamburger) navContainer.insertBefore(area, hamburger);else navContainer.appendChild(area);
    return area;
  }
  var mqMobileNav = window.matchMedia('(max-width: 768px)');

  // 手机端把登录按钮/用户卡片收进汉堡菜单，桌面端放回顶栏
  function placeUserArea() {
    var area = document.querySelector('.pa-user-area');
    var menu = document.querySelector('.nav-menu');
    var navContainer = document.querySelector('.nav-container');
    if (!area || !menu || !navContainer) return;
    if (mqMobileNav.matches) {
      var item = menu.querySelector('.nav-user-item');
      if (!item) {
        item = document.createElement('li');
        item.className = 'nav-user-item';
        menu.appendChild(item);
      }
      if (area.parentNode !== item) item.appendChild(area);
    } else {
      if (area.parentNode !== navContainer) {
        var hamburger = navContainer.querySelector('.hamburger');
        if (hamburger) navContainer.insertBefore(area, hamburger);else navContainer.appendChild(area);
      }
      var _item = menu.querySelector('.nav-user-item');
      if (_item) _item.remove();
    }
  }
  function renderUserArea() {
    var area = ensureUserArea();
    if (!area) return;
    if (passUser) {
      var name = passUser.nickname || passUser.username;
      var avatarHtml = passUser.avatar ? '<img class="pa-avatar" src="' + escapeHtml(passUser.avatar) + '" alt="" onerror="this.style.display=\'none\'">' : '<span class="pa-avatar-letter">' + escapeHtml(String(name).charAt(0).toUpperCase()) + '</span>';
      area.innerHTML = '<span class="pa-user-name" onclick="PassAuth.openProfile()">' + avatarHtml + '<span>' + escapeHtml(name) + '</span></span>' + '<button class="btn btn-secondary" style="padding:6px 14px;font-size:0.82rem;" onclick="PassAuth.logout()">退出</button>';
    } else {
      area.innerHTML = '<button class="pa-login-btn" onclick="PassAuth.open(\'login\')">登录</button>';
    }
    placeUserArea();
  }
  function modalHtml() {
    return '' + '<div id="paModal" class="modal" style="display:none;">' + '  <div class="modal-content">' + '    <div class="modal-header"><h2>小黑窝通行证</h2><span class="close" onclick="PassAuth.close()">&times;</span></div>' + '    <div class="modal-body">' + '      <div class="auth-tabs">' + '        <button class="auth-tab active" data-pa-tab="login" onclick="PassAuth.tab(\'login\')">登录</button>' + '        <button class="auth-tab" data-pa-tab="register" onclick="PassAuth.tab(\'register\')">注册</button>' + '        <button class="auth-tab" data-pa-tab="forgot" onclick="PassAuth.tab(\'forgot\')">找回密码</button>' + '        <button class="auth-tab" data-pa-tab="site" id="paSiteTabBtn" style="display:none;" onclick="PassAuth.tab(\'site\')">站点账号</button>' + '      </div>' + '      <form id="paLoginForm" class="auth-form active" onsubmit="PassAuth.submitLogin(event)">' + '        <div class="form-group"><label>账号</label><input type="text" id="paLoginUsername" placeholder="通行证账号"></div>' + '        <div class="form-group"><label>密码</label><input type="password" id="paLoginPassword" placeholder="密码"></div>' + '        <button type="submit" class="btn btn-primary">登录</button>' + '      </form>' + '      <form id="paRegisterForm" class="auth-form" onsubmit="PassAuth.submitRegister(event)">' + '        <div class="form-group"><label>账号</label><input type="text" id="paRegUsername" placeholder="2 个字符以上"></div>' + '        <div class="form-group"><label>昵称</label><input type="text" id="paRegNickname" placeholder="显示名称"></div>' + '        <div class="form-group"><label>密码</label><input type="password" id="paRegPassword" placeholder="至少 6 位"></div>' + '        <div class="form-group"><label>确认密码</label><input type="password" id="paRegPassword2" placeholder="再输入一次"></div>' + '        <div class="form-group"><label>邮箱</label><input type="email" id="paRegEmail" placeholder="用于找回密码"></div>' + '        <div class="form-group"><label>邮箱验证码</label>' + '          <div class="code-input-row"><input type="text" id="paRegCode" placeholder="6 位验证码" maxlength="6">' + '          <button type="button" class="btn btn-secondary code-btn" id="paRegCodeBtn" onclick="PassAuth.sendCode()">发送验证码</button></div>' + '        </div>' + '        <button type="submit" class="btn btn-primary">注册通行证</button>' + '      </form>' + '      <form id="paForgotForm" class="auth-form" onsubmit="PassAuth.submitReset(event)">' + '        <div id="paResetStep1">' + '          <div class="form-group"><label>通行证账号</label><input type="text" id="paResetUsername" placeholder="输入账号获取验证码"></div>' + '          <button type="button" class="btn btn-primary" onclick="PassAuth.sendResetCode()">发送验证码到绑定邮箱</button>' + '        </div>' + '        <div id="paResetStep2" style="display:none;">' + '          <div class="form-group"><label>邮箱验证码</label><input type="text" id="paResetCode" placeholder="6 位验证码" maxlength="6"></div>' + '          <div class="form-group"><label>新密码</label><input type="password" id="paResetPwd" placeholder="至少 6 位"></div>' + '          <div class="form-group"><label>确认新密码</label><input type="password" id="paResetPwd2" placeholder="再输入一次"></div>' + '          <button type="submit" class="btn btn-primary">重置密码</button>' + '        </div>' + '      </form>' + '      <form id="paSiteForm" class="auth-form" onsubmit="PassAuth.submitSiteLogin(event)">' + '        <div class="form-group"><label>站点</label><select id="paSiteSelect"></select></div>' + '        <div class="form-group"><label>站点账号</label><input type="text" id="paSiteUsername" placeholder="该站点的用户名"></div>' + '        <div class="form-group"><label>站点密码</label><input type="password" id="paSitePassword" placeholder="该站点的密码"></div>' + '        <p style="margin:-2px 0 12px;font-size:0.76rem;line-height:1.7;opacity:0.72;">密码只用于向该站点校验身份，小黑窝不会保存。首次登录会为你创建一个带站点前缀的独立账号。</p>' + '        <button type="submit" class="btn btn-primary">用站点账号登录</button>' + '      </form>' + '      <p class="pa-policy-note" style="margin-top:14px;font-size:0.78rem;line-height:1.7;opacity:0.72;text-align:center;">登录或注册即表示你已阅读并同意 <a href="/xiaoheiwo/pages/privacy.html" target="_blank" style="color:inherit;text-decoration:underline;">《隐私政策》</a> 与 <a href="/xiaoheiwo/pages/terms.html" target="_blank" style="color:inherit;text-decoration:underline;">《服务条款》</a></p>' + '    </div>' + '  </div>' + '</div>';
  }
  function ensureModal() {
    if (document.getElementById('paModal')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = modalHtml();
    document.body.appendChild(wrap.firstElementChild);
  }
  // 反向 SSO：可用的站点账号登录来源
  function loadIdentitySites() {
    return apiCall(API.identitySites).then(function (res) {
      identitySites = res && res.success && Array.isArray(res.sites) ? res.sites : [];
      var btn = document.getElementById('paSiteTabBtn');
      if (btn) btn.style.display = identitySites.length ? '' : 'none';
      var sel = document.getElementById('paSiteSelect');
      if (sel) {
        sel.innerHTML = identitySites.map(function (s) {
          return '<option value="' + escapeHtml(s.id) + '">' + escapeHtml(s.name) + '</option>';
        }).join('');
      }
      return identitySites;
    });
  }
  function submitSiteLogin(e) {
    e.preventDefault();
    var sel = document.getElementById('paSiteSelect');
    var siteId = sel ? sel.value : '';
    var username = document.getElementById('paSiteUsername').value.trim();
    var password = document.getElementById('paSitePassword').value;
    if (!siteId) { toast('暂无可用的站点账号登录', 'error'); return; }
    if (!username || !password) { toast('请输入站点账号和密码', 'error'); return; }
    toast('正在向站点校验身份...');
    apiCall(API.siteLogin, {
      method: 'POST',
      body: { siteId: siteId, username: username, password: password }
    }).then(function (res) {
      if (res && res.success) {
        passUser = res.user;
        document.getElementById('paSitePassword').value = '';
        close();
        renderUserArea();
        toast('登录成功，欢迎回来！', 'success');
        window.dispatchEvent(new CustomEvent('pass:login', { detail: passUser }));
      } else {
        toast(res && res.error || '站点账号登录失败', 'error');
      }
    });
  }
  function open(tab) {
    ensureModal();
    document.getElementById('paModal').style.display = 'flex';
    setTab(tab || 'login');
  }
  function close() {
    var m = document.getElementById('paModal');
    if (m) m.style.display = 'none';
  }
  function setTab(tab) {
    document.querySelectorAll('#paModal .auth-tab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.paTab === tab);
    });
    document.querySelectorAll('#paModal .auth-form').forEach(function (f) {
      return f.classList.remove('active');
    });
    var form = document.getElementById('pa' + tab.charAt(0).toUpperCase() + tab.slice(1) + 'Form');
    if (form) form.classList.add('active');
  }
  function startCountdown() {
    codeCountdown = 60;
    var btn = document.getElementById('paRegCodeBtn');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = codeCountdown + 's 后重发';
    clearInterval(codeTimer);
    codeTimer = setInterval(function () {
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
  function submitLogin(_x) {
    return _submitLogin.apply(this, arguments);
  }
  function _submitLogin() {
    _submitLogin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee(e) {
      var username, password, res;
      return _regenerator().w(function (_context) {
        while (1) switch (_context.n) {
          case 0:
            e.preventDefault();
            username = document.getElementById('paLoginUsername').value.trim();
            password = document.getElementById('paLoginPassword').value;
            if (!(!username || !password)) {
              _context.n = 1;
              break;
            }
            toast('请输入账号和密码', 'error');
            return _context.a(2);
          case 1:
            toast('正在登录...');
            _context.n = 2;
            return apiCall(API.login, {
              method: 'POST',
              body: {
                username: username,
                password: password
              }
            });
          case 2:
            res = _context.v;
            if (res && res.success) {
              passUser = res.user;
              document.getElementById('paLoginPassword').value = '';
              close();
              renderUserArea();
              toast('登录成功，欢迎回来！', 'success');
              window.dispatchEvent(new CustomEvent('pass:login', {
                detail: passUser
              }));
            } else {
              toast(res && res.error || '登录失败', 'error');
            }
          case 3:
            return _context.a(2);
        }
      }, _callee);
    }));
    return _submitLogin.apply(this, arguments);
  }
  function sendCode() {
    return _sendCode.apply(this, arguments);
  }
  function _sendCode() {
    _sendCode = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2() {
      var email, res;
      return _regenerator().w(function (_context2) {
        while (1) switch (_context2.n) {
          case 0:
            email = document.getElementById('paRegEmail').value.trim();
            if (!(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
              _context2.n = 1;
              break;
            }
            toast('请输入有效的邮箱', 'error');
            return _context2.a(2);
          case 1:
            if (!(codeCountdown > 0)) {
              _context2.n = 2;
              break;
            }
            return _context2.a(2);
          case 2:
            toast('正在发送验证码...');
            _context2.n = 3;
            return apiCall(API.sendCode, {
              method: 'POST',
              body: {
                email: email
              }
            });
          case 3:
            res = _context2.v;
            if (res && res.success) {
              toast('验证码已发送，请查收邮箱', 'success');
              startCountdown();
            } else {
              toast(res && res.error || '验证码发送失败', 'error');
            }
          case 4:
            return _context2.a(2);
        }
      }, _callee2);
    }));
    return _sendCode.apply(this, arguments);
  }
  function submitRegister(_x2) {
    return _submitRegister.apply(this, arguments);
  }
  function _submitRegister() {
    _submitRegister = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee3(e) {
      var username, nickname, password, password2, email, code, res;
      return _regenerator().w(function (_context3) {
        while (1) switch (_context3.n) {
          case 0:
            e.preventDefault();
            username = document.getElementById('paRegUsername').value.trim();
            nickname = document.getElementById('paRegNickname').value.trim();
            password = document.getElementById('paRegPassword').value;
            password2 = document.getElementById('paRegPassword2').value;
            email = document.getElementById('paRegEmail').value.trim();
            code = document.getElementById('paRegCode').value.trim();
            if (!(!username || username.length < 2)) {
              _context3.n = 1;
              break;
            }
            toast('账号至少 2 个字符', 'error');
            return _context3.a(2);
          case 1:
            if (nickname) {
              _context3.n = 2;
              break;
            }
            toast('请输入昵称', 'error');
            return _context3.a(2);
          case 2:
            if (!(!password || password.length < 6)) {
              _context3.n = 3;
              break;
            }
            toast('密码至少 6 位', 'error');
            return _context3.a(2);
          case 3:
            if (!(password !== password2)) {
              _context3.n = 4;
              break;
            }
            toast('两次密码不一致', 'error');
            return _context3.a(2);
          case 4:
            if (!(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
              _context3.n = 5;
              break;
            }
            toast('请输入有效邮箱', 'error');
            return _context3.a(2);
          case 5:
            if (code) {
              _context3.n = 6;
              break;
            }
            toast('请输入邮箱验证码', 'error');
            return _context3.a(2);
          case 6:
            toast('正在提交注册...');
            _context3.n = 7;
            return apiCall(API.register, {
              method: 'POST',
              body: {
                username: username,
                nickname: nickname,
                password: password,
                email: email,
                code: code
              }
            });
          case 7:
            res = _context3.v;
            if (res && res.success) {
              toast('注册成功，请登录', 'success');
              setTab('login');
              document.getElementById('paLoginUsername').value = username;
            } else {
              toast(res && res.error || '注册失败', 'error');
            }
          case 8:
            return _context3.a(2);
        }
      }, _callee3);
    }));
    return _submitRegister.apply(this, arguments);
  }
  function sendResetCode() {
    return _sendResetCode.apply(this, arguments);
  }
  function _sendResetCode() {
    _sendResetCode = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee4() {
      var username, res;
      return _regenerator().w(function (_context4) {
        while (1) switch (_context4.n) {
          case 0:
            username = document.getElementById('paResetUsername').value.trim();
            if (username) {
              _context4.n = 1;
              break;
            }
            toast('请输入通行证账号', 'error');
            return _context4.a(2);
          case 1:
            toast('正在发送验证码...');
            _context4.n = 2;
            return apiCall(API.sendResetCode, {
              method: 'POST',
              body: {
                username: username
              }
            });
          case 2:
            res = _context4.v;
            if (res && res.success) {
              document.getElementById('paResetStep1').style.display = 'none';
              document.getElementById('paResetStep2').style.display = 'block';
              toast('验证码已发送到绑定邮箱', 'success');
            } else {
              toast(res && res.error || '验证码发送失败', 'error');
            }
          case 3:
            return _context4.a(2);
        }
      }, _callee4);
    }));
    return _sendResetCode.apply(this, arguments);
  }
  function submitReset(_x3) {
    return _submitReset.apply(this, arguments);
  }
  function _submitReset() {
    _submitReset = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee5(e) {
      var username, code, pwd, pwd2, res;
      return _regenerator().w(function (_context5) {
        while (1) switch (_context5.n) {
          case 0:
            e.preventDefault();
            username = document.getElementById('paResetUsername').value.trim();
            code = document.getElementById('paResetCode').value.trim();
            pwd = document.getElementById('paResetPwd').value;
            pwd2 = document.getElementById('paResetPwd2').value;
            if (code) {
              _context5.n = 1;
              break;
            }
            toast('请输入验证码', 'error');
            return _context5.a(2);
          case 1:
            if (!(!pwd || pwd.length < 6)) {
              _context5.n = 2;
              break;
            }
            toast('新密码至少 6 位', 'error');
            return _context5.a(2);
          case 2:
            if (!(pwd !== pwd2)) {
              _context5.n = 3;
              break;
            }
            toast('两次输入的新密码不一致', 'error');
            return _context5.a(2);
          case 3:
            _context5.n = 4;
            return apiCall(API.resetPassword, {
              method: 'POST',
              body: {
                username: username,
                code: code,
                newPassword: pwd
              }
            });
          case 4:
            res = _context5.v;
            if (res && res.success) {
              close();
              setTab('login');
              document.getElementById('paLoginUsername').value = username;
              toast('密码已重置，请用新密码登录', 'success');
            } else {
              toast(res && res.error || '密码重置失败', 'error');
            }
          case 5:
            return _context5.a(2);
        }
      }, _callee5);
    }));
    return _submitReset.apply(this, arguments);
  }
  function logout() {
    return _logout.apply(this, arguments);
  }
  function _logout() {
    _logout = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee6() {
      return _regenerator().w(function (_context6) {
        while (1) switch (_context6.n) {
          case 0:
            _context6.n = 1;
            return apiCall(API.logout, {
              method: 'POST'
            });
          case 1:
            passUser = null;
            renderUserArea();
            toast('已退出登录', 'success');
            window.dispatchEvent(new CustomEvent('pass:logout'));
          case 2:
            return _context6.a(2);
        }
      }, _callee6);
    }));
    return _logout.apply(this, arguments);
  }
  function openProfile() {
    window.location.href = '/xiaoheiwo/account.html#pass';
  }
  function refresh() {
    return _refresh.apply(this, arguments);
  }
  function _refresh() {
    _refresh = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee7() {
      var res;
      return _regenerator().w(function (_context7) {
        while (1) switch (_context7.n) {
          case 0:
            _context7.n = 1;
            return apiCall(API.user);
          case 1:
            res = _context7.v;
            passUser = res && res.success && res.user ? res.user : null;
            renderUserArea();
            return _context7.a(2, passUser);
        }
      }, _callee7);
    }));
    return _refresh.apply(this, arguments);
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
    if (mqMobileNav.addEventListener) mqMobileNav.addEventListener('change', placeUserArea);else if (mqMobileNav.addListener) mqMobileNav.addListener(placeUserArea);

    // 菜单内点击登录/退出/昵称后收起汉堡菜单
    document.addEventListener('click', function (e) {
      if (!e.target.closest || !e.target.closest('.nav-user-item')) return;
      var menu = document.querySelector('.nav-menu.active');
      var hamburger = document.querySelector('.hamburger.active');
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
      } catch (e) {}
      fetch('/api/yaoLing/analytics/hit', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: path })
      })['catch'](function () {});
    } catch (e) {}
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
    getUser: function getUser() {
      return passUser;
    }
  };
  // 兼容旧页面的调用名
  window.showLoginModal = function () {
    open('login');
  };
  window.paOpenLogin = function () {
    open('login');
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      init();
      reportPageView();
    });
  } else {
    init();
    reportPageView();
  }
})();