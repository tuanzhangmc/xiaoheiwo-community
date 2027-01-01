function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 妖灵社区SSO */
(function () {
  'use strict';

  var SSO_API = '/api/yaoLing/user';
  var SSO_FLAG_KEY = 'yaoling_sso_logged_in';
  var SSO_USER_KEY = 'yaoling_sso_user';

  // 页面是否登录
  function isChatLoggedIn() {
    try {
      var u = localStorage.getItem('lxh_chat_user_info');
      return u && JSON.parse(u) && JSON.parse(u).id;
    } catch (_unused) {
      return false;
    }
  }

  // 是否SSO登录
  function isSsoAlreadyDone() {
    try {
      var flag = sessionStorage.getItem(SSO_FLAG_KEY);
      return flag === '1';
    } catch (_unused2) {
      return false;
    }
  }
  function markSsoDone() {
    try {
      sessionStorage.setItem(SSO_FLAG_KEY, '1');
    } catch (_unused3) {}
  }

  // 通行证用户
  var lastPassToken = null;
  function getPassUser() {
    return _getPassUser.apply(this, arguments);
  }
  function _getPassUser() {
    _getPassUser = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
      var res, data, _t;
      return _regenerator().w(function (_context) {
        while (1) switch (_context.p = _context.n) {
          case 0:
            _context.p = 0;
            console.log('[SSO] fetch /api/yaoLing/user ...');
            _context.n = 1;
            return fetch(SSO_API, {
              credentials: 'include'
            });
          case 1:
            res = _context.v;
            console.log('[SSO] API响应状态:', res.status);
            _context.n = 2;
            return res.json();
          case 2:
            data = _context.v;
            console.log('[SSO] API响应数据:', data);
            if (!(data && data.success && data.user)) {
              _context.n = 3;
              break;
            }
            if (data.token) lastPassToken = data.token;
            return _context.a(2, data.user);
          case 3:
            _context.n = 5;
            break;
          case 4:
            _context.p = 4;
            _t = _context.v;
            console.warn('[SSO] 获取通行证信息失败:', _t.message);
          case 5:
            return _context.a(2, null);
        }
      }, _callee, null, [[0, 4]]);
    }));
    return _getPassUser.apply(this, arguments);
  }
  var ssoLoginPending = false;

  // 聊天室SSO登录（带重试）
  function chatSsoLogin(passUser, retryCount) {
    retryCount = retryCount || 0;
    return new Promise(function (resolve) {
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
      var doSsoLogin = function doSsoLogin() {
        window.__SSO_DEBUG.push('doSsoLogin called, WS status: ' + WebSocketManager.status);
        if (!WebSocketManager.isConnected()) {
          window.__SSO_DEBUG.push('WS not connected in doSsoLogin, will retry');
          if (retryCount < 3) {
            setTimeout(function () {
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
        var resolved = false;
        var finish = function finish(ok) {
          if (resolved) return;
          resolved = true;
          ssoLoginPending = false;
          resolve(ok);
        };
        try {
          var message = {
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
        var handler = function handler(data) {
          if (resolved) return;
          window.__SSO_DEBUG.push('loginResult received: ' + JSON.stringify(data));
          if (data && data.success) {
            var currentUser = {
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
        setTimeout(function () {
          if (resolved) return;
          window.__SSO_DEBUG.push('Timeout (3s), retryCount: ' + retryCount);
          resolved = true;
          ssoLoginPending = false;
          if (retryCount < 3) {
            setTimeout(function () {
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
        var openHandled = false;
        var onOpen = function onOpen() {
          if (openHandled) return;
          openHandled = true;
          clearTimeout(waitTimer);
          doSsoLogin();
        };
        // 用 on 而非 once：超时重试时可手动移除，避免叠加多个 open 监听
        WebSocketManager.on('open', onOpen);
        var waitTimer = setTimeout(function () {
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
  // SSO 状态小气泡已移除：不再向页面注入任何标识元素
  function showSsoBadge() {}

  // 主流程
  function init() {
    return _init.apply(this, arguments);
  }
  function _init() {
    _init = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2() {
      var cached, u, localUser, passUser, ok;
      return _regenerator().w(function (_context2) {
        while (1) switch (_context2.n) {
          case 0:
            console.log('[SSO] 初始化SSO自动登录检测...');

            // SSO登录
            if (isSsoAlreadyDone()) {
              console.log('[SSO] 本次会话已SSO登录过，显示标识并刷新权限');
              cached = localStorage.getItem(SSO_USER_KEY);
              if (cached) {
                try {
                  u = JSON.parse(cached);
                  showSsoBadge(u.nickname);
                } catch (_unused4) {}
              }
            }

            // 聊天登录
            if (!isChatLoggedIn()) {
              _context2.n = 2;
              break;
            }
            localUser = null;
            try {
              localUser = JSON.parse(localStorage.getItem('lxh_chat_user_info'));
            } catch (_unused5) {}
            if (!(!localUser || !localUser.isSso)) {
              _context2.n = 1;
              break;
            }
            console.log('[SSO] 聊天室已登录（非SSO用户），跳过SSO');
            return _context2.a(2);
          case 1:
            console.log('[SSO] 聊天室已登录（SSO用户），重新SSO刷新服务器权限');
          case 2:
            // 通行证用户
            console.log('[SSO] 正在获取通行证用户信息...');
            _context2.n = 3;
            return getPassUser();
          case 3:
            passUser = _context2.v;
            if (passUser) {
              _context2.n = 4;
              break;
            }
            console.log('[SSO] 未检测到通行证登录，跳过');
            return _context2.a(2);
          case 4:
            console.log('[SSO] 通行证用户:', passUser.username, 'ID:', passUser.id);
            try {
              localStorage.setItem(SSO_USER_KEY, JSON.stringify(passUser));
            } catch (_unused6) {}

            // 聊天室SSO登录
            console.log('[SSO] 开始聊天室WebSocket SSO登录...');
            _context2.n = 5;
            return chatSsoLogin(passUser);
          case 5:
            ok = _context2.v;
            if (ok) {
              markSsoDone();
              console.log('[SSO] SSO登录完成');
            } else {
              console.warn('[SSO] SSO登录失败');
            }
          case 6:
            return _context2.a(2);
        }
      }, _callee2);
    }));
    return _init.apply(this, arguments);
  } // 延迟启动，等待页面其他脚本加载和WebSocket稳定
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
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