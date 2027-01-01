function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 账号中心（登录/注册/资料） · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/account.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/js/account-page.js */

var API = {
  register: '/api/yaoLing/register',
  login: '/api/yaoLing/login',
  logout: '/api/yaoLing/logout',
  verify: '/api/yaoLing/verify',
  user: '/api/yaoLing/user',
  sites: '/api/yaoLing/sites',
  sendCode: '/api/yaoLing/sendCode',
  avatarUpload: '/api/yaoLing/avatar/upload',
  updateNickname: '/api/yaoLing/profile/nickname',
  updatePassword: '/api/yaoLing/profile/password',
  updateEmail: '/api/yaoLing/profile/email',
  sendResetCode: '/api/yaoLing/password/sendResetCode',
  resetPassword: '/api/yaoLing/password/reset',
  siteSubmit: '/api/yaoLing/sites/submit',
  siteList: '/api/yaoLing/sites/list',
  docs: '/api/yaoLing/docs',
  biliBindQr: '/api/yaoLing/bili/bind/qr',
  biliBindPoll: '/api/yaoLing/bili/bind/poll',
  biliBindStatus: '/api/yaoLing/bili/bind/status',
  biliBindUnbind: '/api/yaoLing/bili/bind/unbind',
  mcMine: '/api/yaoLing/mc/mine',
  mcSkin: '/api/yaoLing/mc/skin',
  mcUnbind: '/api/yaoLing/mc/unbind'
};
var biliBindTimer = null;
var biliBindToken = '';
var currentUser = null;
var authCodeCountdown = 0;
var authCodeTimer = null;
var bindCodeCountdown = 0;
var bindCodeTimer = null;
function apiCall(_x, _x2) {
  return _apiCall.apply(this, arguments);
}
function _apiCall() {
  _apiCall = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2(url, options) {
    var opts, res, _t;
    return _regenerator().w(function (_context2) {
      while (1) switch (_context2.p = _context2.n) {
        case 0:
          opts = options || {};
          if (opts.body && _typeof(opts.body) === 'object') {
            opts.headers = Object.assign({
              'Content-Type': 'application/json'
            }, opts.headers || {});
            opts.body = JSON.stringify(opts.body);
          }
          _context2.p = 1;
          _context2.n = 2;
          return fetch(url, opts);
        case 2:
          res = _context2.v;
          _context2.n = 3;
          return res.json();
        case 3:
          return _context2.a(2, _context2.v);
        case 4:
          _context2.p = 4;
          _t = _context2.v;
          return _context2.a(2, {
            success: false,
            error: '网络请求失败'
          });
      }
    }, _callee2, null, [[1, 4]]);
  }));
  return _apiCall.apply(this, arguments);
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
function showToast(msg, type) {
  var toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = 'toast show' + (type ? ' ' + type : '');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(function () {
    toast.className = 'toast';
  }, 3000);
}
function maskEmail(email) {
  if (!email) return '未绑定';
  var parts = String(email).split('@');
  if (parts.length < 2) return email;
  var name = parts[0];
  if (name.length <= 2) return name.charAt(0) + '****@' + parts[1];
  return name.slice(0, 2) + '****' + name.slice(-1) + '@' + parts[1];
}
function avatarHtml(user) {
  if (user.avatar) {
    return '<img src="' + escapeHtml(user.avatar) + '" alt="头像" onerror="this.remove()">';
  }
  return escapeHtml((user.nickname || user.username || '?').charAt(0).toUpperCase());
}
function initPage() {
  return _initPage.apply(this, arguments);
}
function _initPage() {
  _initPage = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee3() {
    var res;
    return _regenerator().w(function (_context3) {
      while (1) switch (_context3.n) {
        case 0:
          _context3.n = 1;
          return apiCall(API.user);
        case 1:
          res = _context3.v;
          if (res && res.success && res.user) {
            currentUser = res.user;
          }
          renderUser();
          loadSites();
          loadDocs();
          if (currentUser) loadBiliBind();
          if (currentUser) loadMcBind();
        case 2:
          return _context3.a(2);
      }
    }, _callee3);
  }));
  return _initPage.apply(this, arguments);
}
function renderUser() {
  var guest = document.getElementById('guestPanel');
  var panel = document.getElementById('userPanel');
  if (currentUser) {
    guest.style.display = 'none';
    panel.style.display = 'block';
    var avatarEl = document.getElementById('passAvatar');
    avatarEl.innerHTML = avatarHtml(currentUser);
    document.getElementById('passName').textContent = currentUser.nickname || currentUser.username;
    document.getElementById('passId').textContent = currentUser.id || '-';
    document.getElementById('passEmail').textContent = maskEmail(currentUser.email || '');
    document.getElementById('passLoginCount').textContent = currentUser.loginCount || 0;
    document.getElementById('passAdminLink').style.display = currentUser.isAdmin ? '' : 'none';
    var biliSection = document.getElementById('biliBindSection');
    if (biliSection) biliSection.style.display = '';
    var mcSection = document.getElementById('mcBindSection');
    if (mcSection) mcSection.style.display = '';
  } else {
    guest.style.display = 'block';
    panel.style.display = 'none';
    var _biliSection = document.getElementById('biliBindSection');
    if (_biliSection) _biliSection.style.display = 'none';
    var _mcSection = document.getElementById('mcBindSection');
    if (_mcSection) _mcSection.style.display = 'none';
  }
  renderNavUser();
}
function renderNavUser() {
  var area = document.getElementById('userArea');
  if (currentUser) {
    area.innerHTML = '<div class="user-info" style="display:flex;align-items:center;gap:10px;">' + '<span style="color:var(--primary-dark);font-weight:500;cursor:pointer;" onclick="openProfile()">' + escapeHtml(currentUser.nickname || currentUser.username) + '</span>' + '<button class="btn btn-secondary" style="padding:6px 14px;font-size:0.82rem;" onclick="logoutPass()">退出</button>' + '</div>';
  } else {
    area.innerHTML = '<button class="btn btn-primary" style="padding:8px 20px;font-size:0.9rem;" onclick="openAuth(\'login\')">登录</button>';
  }
}
function openAuth(tab) {
  document.getElementById('authModal').style.display = 'flex';
  switchAuthTab(tab || 'login');
}
function closeAuth() {
  document.getElementById('authModal').style.display = 'none';
}
function switchAuthTab(tab) {
  document.querySelectorAll('#authModal .auth-tab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.tab === tab);
  });
  document.querySelectorAll('#authModal .auth-form').forEach(function (f) {
    return f.classList.remove('active');
  });
  var form = document.getElementById(tab + 'Form');
  if (form) form.classList.add('active');
}
function startCodeCountdown(btn) {
  authCodeCountdown = 60;
  btn.disabled = true;
  clearInterval(authCodeTimer);
  btn.textContent = authCodeCountdown + 's 后重发';
  authCodeTimer = setInterval(function () {
    authCodeCountdown--;
    if (authCodeCountdown <= 0) {
      clearInterval(authCodeTimer);
      btn.disabled = false;
      btn.textContent = '发送验证码';
    } else {
      btn.textContent = authCodeCountdown + 's 后重发';
    }
  }, 1000);
}
function sendAuthCode() {
  return _sendAuthCode.apply(this, arguments);
}
function _sendAuthCode() {
  _sendAuthCode = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee4() {
    var email, btn, res;
    return _regenerator().w(function (_context4) {
      while (1) switch (_context4.n) {
        case 0:
          email = document.getElementById('regEmail').value.trim();
          if (!(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            _context4.n = 1;
            break;
          }
          showToast('请输入有效的邮箱地址', 'error');
          return _context4.a(2);
        case 1:
          if (!(authCodeCountdown > 0)) {
            _context4.n = 2;
            break;
          }
          return _context4.a(2);
        case 2:
          btn = document.getElementById('regCodeBtn');
          showToast('正在发送验证码...', 'info');
          _context4.n = 3;
          return apiCall(API.sendCode, {
            method: 'POST',
            body: {
              email: email
            }
          });
        case 3:
          res = _context4.v;
          if (res && res.success) {
            showToast('验证码已发送，请查收邮箱', 'success');
            startCodeCountdown(btn);
          } else {
            showToast(res && res.error || '验证码发送失败', 'error');
          }
        case 4:
          return _context4.a(2);
      }
    }, _callee4);
  }));
  return _sendAuthCode.apply(this, arguments);
}
function submitLogin(_x3) {
  return _submitLogin.apply(this, arguments);
}
function _submitLogin() {
  _submitLogin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee5(e) {
    var username, password, res;
    return _regenerator().w(function (_context5) {
      while (1) switch (_context5.n) {
        case 0:
          e.preventDefault();
          username = document.getElementById('loginUsername').value.trim();
          password = document.getElementById('loginPassword').value;
          if (!(!username || !password)) {
            _context5.n = 1;
            break;
          }
          showToast('请输入账号和密码', 'error');
          return _context5.a(2);
        case 1:
          showToast('正在登录...', 'info');
          _context5.n = 2;
          return apiCall(API.login, {
            method: 'POST',
            body: {
              username: username,
              password: password
            }
          });
        case 2:
          res = _context5.v;
          if (res && res.success) {
            currentUser = res.user;
            document.getElementById('loginPassword').value = '';
            closeAuth();
            renderUser();
            loadSites();
            loadMcBind();
            showToast('登录成功，欢迎回来！', 'success');
          } else {
            showToast(res && res.error || '登录失败', 'error');
          }
        case 3:
          return _context5.a(2);
      }
    }, _callee5);
  }));
  return _submitLogin.apply(this, arguments);
}
function submitRegister(_x4) {
  return _submitRegister.apply(this, arguments);
}
function _submitRegister() {
  _submitRegister = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee6(e) {
    var username, nickname, password, password2, email, code, res;
    return _regenerator().w(function (_context6) {
      while (1) switch (_context6.n) {
        case 0:
          e.preventDefault();
          username = document.getElementById('regUsername').value.trim();
          nickname = document.getElementById('regNickname').value.trim();
          password = document.getElementById('regPassword').value;
          password2 = document.getElementById('regPassword2').value;
          email = document.getElementById('regEmail').value.trim();
          code = document.getElementById('regCode').value.trim();
          if (!(!username || username.length < 2)) {
            _context6.n = 1;
            break;
          }
          showToast('账号至少 2 个字符', 'error');
          return _context6.a(2);
        case 1:
          if (nickname) {
            _context6.n = 2;
            break;
          }
          showToast('请输入昵称', 'error');
          return _context6.a(2);
        case 2:
          if (!(!password || password.length < 6)) {
            _context6.n = 3;
            break;
          }
          showToast('密码至少 6 位', 'error');
          return _context6.a(2);
        case 3:
          if (!(password !== password2)) {
            _context6.n = 4;
            break;
          }
          showToast('两次密码不一致', 'error');
          return _context6.a(2);
        case 4:
          if (!(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            _context6.n = 5;
            break;
          }
          showToast('请输入有效邮箱', 'error');
          return _context6.a(2);
        case 5:
          if (code) {
            _context6.n = 6;
            break;
          }
          showToast('请输入邮箱验证码', 'error');
          return _context6.a(2);
        case 6:
          showToast('正在提交注册...', 'info');
          _context6.n = 7;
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
          res = _context6.v;
          if (res && res.success) {
            showToast('注册成功，请登录', 'success');
            switchAuthTab('login');
            document.getElementById('loginUsername').value = username;
          } else {
            showToast(res && res.error || '注册失败', 'error');
          }
        case 8:
          return _context6.a(2);
      }
    }, _callee6);
  }));
  return _submitRegister.apply(this, arguments);
}
function sendResetCode() {
  return _sendResetCode.apply(this, arguments);
}
function _sendResetCode() {
  _sendResetCode = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee7() {
    var username, res;
    return _regenerator().w(function (_context7) {
      while (1) switch (_context7.n) {
        case 0:
          username = document.getElementById('resetUsername').value.trim();
          if (username) {
            _context7.n = 1;
            break;
          }
          showToast('请输入通行证账号', 'error');
          return _context7.a(2);
        case 1:
          showToast('正在发送验证码...', 'info');
          _context7.n = 2;
          return apiCall(API.sendResetCode, {
            method: 'POST',
            body: {
              username: username
            }
          });
        case 2:
          res = _context7.v;
          if (res && res.success) {
            document.getElementById('resetStep1').style.display = 'none';
            document.getElementById('resetStep2').style.display = 'block';
            showToast('验证码已发送到绑定邮箱', 'success');
          } else {
            showToast(res && res.error || '验证码发送失败', 'error');
          }
        case 3:
          return _context7.a(2);
      }
    }, _callee7);
  }));
  return _sendResetCode.apply(this, arguments);
}
function submitResetPassword(_x5) {
  return _submitResetPassword.apply(this, arguments);
}
function _submitResetPassword() {
  _submitResetPassword = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee8(e) {
    var username, code, pwd, pwd2, res;
    return _regenerator().w(function (_context8) {
      while (1) switch (_context8.n) {
        case 0:
          e.preventDefault();
          username = document.getElementById('resetUsername').value.trim();
          code = document.getElementById('resetCode').value.trim();
          pwd = document.getElementById('resetNewPwd').value;
          pwd2 = document.getElementById('resetNewPwd2').value;
          if (code) {
            _context8.n = 1;
            break;
          }
          showToast('请输入验证码', 'error');
          return _context8.a(2);
        case 1:
          if (!(!pwd || pwd.length < 6)) {
            _context8.n = 2;
            break;
          }
          showToast('新密码至少 6 位', 'error');
          return _context8.a(2);
        case 2:
          if (!(pwd !== pwd2)) {
            _context8.n = 3;
            break;
          }
          showToast('两次输入的新密码不一致', 'error');
          return _context8.a(2);
        case 3:
          showToast('正在重置密码...', 'info');
          _context8.n = 4;
          return apiCall(API.resetPassword, {
            method: 'POST',
            body: {
              username: username,
              code: code,
              newPassword: pwd
            }
          });
        case 4:
          res = _context8.v;
          if (res && res.success) {
            closeAuth();
            switchAuthTab('login');
            document.getElementById('loginUsername').value = username;
            document.getElementById('loginPassword').value = '';
            showToast('密码已重置，请用新密码登录', 'success');
          } else {
            showToast(res && res.error || '密码重置失败', 'error');
          }
        case 5:
          return _context8.a(2);
      }
    }, _callee8);
  }));
  return _submitResetPassword.apply(this, arguments);
}
function logoutPass() {
  return _logoutPass.apply(this, arguments);
}
function _logoutPass() {
  _logoutPass = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee9() {
    return _regenerator().w(function (_context9) {
      while (1) switch (_context9.n) {
        case 0:
          _context9.n = 1;
          return apiCall(API.logout, {
            method: 'POST'
          });
        case 1:
          currentUser = null;
          renderUser();
          showToast('已退出登录', 'success');
        case 2:
          return _context9.a(2);
      }
    }, _callee9);
  }));
  return _logoutPass.apply(this, arguments);
}
function triggerAvatarUpload() {
  var input = document.getElementById('avatarFileInput');
  if (!input) return;
  input.value = '';
  input.click();
}
function onAvatarFileChange(e) {
  var file = e.target.files && e.target.files[0];
  if (file) uploadAvatar(file);
}
function uploadAvatar(_x6) {
  return _uploadAvatar.apply(this, arguments);
}
function _uploadAvatar() {
  _uploadAvatar = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee1(file) {
    var reader;
    return _regenerator().w(function (_context1) {
      while (1) switch (_context1.n) {
        case 0:
          if (currentUser) {
            _context1.n = 1;
            break;
          }
          showToast('请先登录', 'error');
          return _context1.a(2);
        case 1:
          if (/^image\//.test(file.type)) {
            _context1.n = 2;
            break;
          }
          showToast('请选择图片文件', 'error');
          return _context1.a(2);
        case 2:
          if (!(file.size > 2 * 1024 * 1024)) {
            _context1.n = 3;
            break;
          }
          showToast('图片不能超过 2MB', 'error');
          return _context1.a(2);
        case 3:
          reader = new FileReader();
          reader.onload = /*#__PURE__*/function () {
            var _ref = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee0(ev) {
              var res;
              return _regenerator().w(function (_context0) {
                while (1) switch (_context0.n) {
                  case 0:
                    showToast('正在上传头像...', 'info');
                    _context0.n = 1;
                    return apiCall(API.avatarUpload, {
                      method: 'POST',
                      body: {
                        image: ev.target.result
                      }
                    });
                  case 1:
                    res = _context0.v;
                    if (res && res.success) {
                      currentUser.avatar = res.avatar + '?t=' + Date.now();
                      renderUser();
                      showToast('头像已更新', 'success');
                    } else {
                      showToast(res && res.error || '头像上传失败', 'error');
                    }
                  case 2:
                    return _context0.a(2);
                }
              }, _callee0);
            }));
            return function (_x0) {
              return _ref.apply(this, arguments);
            };
          }();
          reader.readAsDataURL(file);
        case 4:
          return _context1.a(2);
      }
    }, _callee1);
  }));
  return _uploadAvatar.apply(this, arguments);
}
function openProfile() {
  if (!currentUser) {
    showToast('请先登录', 'error');
    return;
  }
  document.getElementById('pfNickname').value = currentUser.nickname || currentUser.username;
  document.getElementById('pfEmail').value = '';
  document.getElementById('pfEmailCode').value = '';
  document.getElementById('pfEmailPwd').value = '';
  document.getElementById('pfOldPwd').value = '';
  document.getElementById('pfNewPwd').value = '';
  document.getElementById('pfNewPwd2').value = '';
  document.getElementById('profileModal').style.display = 'flex';
}
function closeProfile() {
  document.getElementById('profileModal').style.display = 'none';
}
function saveNickname() {
  return _saveNickname.apply(this, arguments);
}
function _saveNickname() {
  _saveNickname = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee10() {
    var nickname, res;
    return _regenerator().w(function (_context10) {
      while (1) switch (_context10.n) {
        case 0:
          nickname = document.getElementById('pfNickname').value.trim();
          if (nickname) {
            _context10.n = 1;
            break;
          }
          showToast('昵称不能为空', 'error');
          return _context10.a(2);
        case 1:
          if (!(nickname.length > 20)) {
            _context10.n = 2;
            break;
          }
          showToast('昵称不能超过 20 个字符', 'error');
          return _context10.a(2);
        case 2:
          _context10.n = 3;
          return apiCall(API.updateNickname, {
            method: 'PUT',
            body: {
              nickname: nickname
            }
          });
        case 3:
          res = _context10.v;
          if (res && res.success) {
            currentUser = res.user || Object.assign(currentUser, {
              nickname: nickname
            });
            renderUser();
            showToast('昵称已更新', 'success');
          } else {
            showToast(res && res.error || '修改失败', 'error');
          }
        case 4:
          return _context10.a(2);
      }
    }, _callee10);
  }));
  return _saveNickname.apply(this, arguments);
}
function sendBindCode() {
  return _sendBindCode.apply(this, arguments);
}
function _sendBindCode() {
  _sendBindCode = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee11() {
    var email, btn, res;
    return _regenerator().w(function (_context11) {
      while (1) switch (_context11.n) {
        case 0:
          email = document.getElementById('pfEmail').value.trim();
          if (!(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
            _context11.n = 1;
            break;
          }
          showToast('请输入有效的新邮箱', 'error');
          return _context11.a(2);
        case 1:
          if (!(bindCodeCountdown > 0)) {
            _context11.n = 2;
            break;
          }
          return _context11.a(2);
        case 2:
          btn = document.getElementById('pfEmailCodeBtn');
          _context11.n = 3;
          return apiCall(API.sendCode, {
            method: 'POST',
            body: {
              email: email,
              scenario: 'bind'
            }
          });
        case 3:
          res = _context11.v;
          if (res && res.success) {
            showToast('验证码已发送到新邮箱', 'success');
            bindCodeCountdown = 60;
            btn.disabled = true;
            clearInterval(bindCodeTimer);
            btn.textContent = bindCodeCountdown + 's 后重发';
            bindCodeTimer = setInterval(function () {
              bindCodeCountdown--;
              if (bindCodeCountdown <= 0) {
                clearInterval(bindCodeTimer);
                btn.disabled = false;
                btn.textContent = '发送验证码';
              } else {
                btn.textContent = bindCodeCountdown + 's 后重发';
              }
            }, 1000);
          } else {
            showToast(res && res.error || '验证码发送失败', 'error');
          }
        case 4:
          return _context11.a(2);
      }
    }, _callee11);
  }));
  return _sendBindCode.apply(this, arguments);
}
function saveEmail() {
  return _saveEmail.apply(this, arguments);
}
function _saveEmail() {
  _saveEmail = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee12() {
    var newEmail, code, password, res;
    return _regenerator().w(function (_context12) {
      while (1) switch (_context12.n) {
        case 0:
          newEmail = document.getElementById('pfEmail').value.trim();
          code = document.getElementById('pfEmailCode').value.trim();
          password = document.getElementById('pfEmailPwd').value;
          if (!(!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))) {
            _context12.n = 1;
            break;
          }
          showToast('请输入有效的新邮箱', 'error');
          return _context12.a(2);
        case 1:
          if (code) {
            _context12.n = 2;
            break;
          }
          showToast('请输入验证码', 'error');
          return _context12.a(2);
        case 2:
          if (password) {
            _context12.n = 3;
            break;
          }
          showToast('请输入当前密码', 'error');
          return _context12.a(2);
        case 3:
          _context12.n = 4;
          return apiCall(API.updateEmail, {
            method: 'PUT',
            body: {
              newEmail: newEmail,
              code: code,
              password: password
            }
          });
        case 4:
          res = _context12.v;
          if (res && res.success) {
            currentUser.email = newEmail;
            renderUser();
            showToast('邮箱已更新', 'success');
          } else {
            showToast(res && res.error || '邮箱更新失败', 'error');
          }
        case 5:
          return _context12.a(2);
      }
    }, _callee12);
  }));
  return _saveEmail.apply(this, arguments);
}
function savePassword() {
  return _savePassword.apply(this, arguments);
}
function _savePassword() {
  _savePassword = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee13() {
    var oldPassword, newPassword, newPassword2, res;
    return _regenerator().w(function (_context13) {
      while (1) switch (_context13.n) {
        case 0:
          oldPassword = document.getElementById('pfOldPwd').value;
          newPassword = document.getElementById('pfNewPwd').value;
          newPassword2 = document.getElementById('pfNewPwd2').value;
          if (oldPassword) {
            _context13.n = 1;
            break;
          }
          showToast('请输入当前密码', 'error');
          return _context13.a(2);
        case 1:
          if (!(!newPassword || newPassword.length < 6)) {
            _context13.n = 2;
            break;
          }
          showToast('新密码至少 6 位', 'error');
          return _context13.a(2);
        case 2:
          if (!(newPassword !== newPassword2)) {
            _context13.n = 3;
            break;
          }
          showToast('两次输入的新密码不一致', 'error');
          return _context13.a(2);
        case 3:
          _context13.n = 4;
          return apiCall(API.updatePassword, {
            method: 'PUT',
            body: {
              oldPassword: oldPassword,
              newPassword: newPassword
            }
          });
        case 4:
          res = _context13.v;
          if (res && res.success) {
            currentUser = null;
            closeProfile();
            renderUser();
            showToast('密码已修改，请重新登录', 'success');
          } else {
            showToast(res && res.error || '修改失败', 'error');
          }
        case 5:
          return _context13.a(2);
      }
    }, _callee13);
  }));
  return _savePassword.apply(this, arguments);
}
function loadBiliBind() {
  return _loadBiliBind.apply(this, arguments);
}
function _loadBiliBind() {
  _loadBiliBind = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee14() {
    var res;
    return _regenerator().w(function (_context14) {
      while (1) switch (_context14.n) {
        case 0:
          if (currentUser) {
            _context14.n = 1;
            break;
          }
          return _context14.a(2);
        case 1:
          _context14.n = 2;
          return apiCall(API.biliBindStatus);
        case 2:
          res = _context14.v;
          if (!(!res || !res.success)) {
            _context14.n = 3;
            break;
          }
          return _context14.a(2);
        case 3:
          renderBiliBind(res);
        case 4:
          return _context14.a(2);
      }
    }, _callee14);
  }));
  return _loadBiliBind.apply(this, arguments);
}
function renderBiliBind(res) {
  var avatarEl = document.getElementById('biliBindAvatar');
  var nameEl = document.getElementById('biliBindName');
  var stateEl = document.getElementById('biliBindState');
  var updatedEl = document.getElementById('biliBindUpdated');
  var bindBtn = document.getElementById('biliBindBtn');
  var unbindBtn = document.getElementById('biliUnbindBtn');
  if (!avatarEl) return;
  if (!res.bound) {
    avatarEl.innerHTML = 'B';
    nameEl.textContent = '未绑定 B 站';
    stateEl.textContent = '未绑定（使用默认登录）';
    stateEl.style.color = '';
    updatedEl.textContent = '-';
    bindBtn.textContent = '绑定 B 站';
    unbindBtn.style.display = 'none';
    return;
  }
  avatarEl.innerHTML = res.face ? '<img src="' + escapeHtml(res.face) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">' : 'B';
  nameEl.textContent = (res.uname || 'B 站用户') + (res.mid ? '（UID ' + res.mid + '）' : '');
  stateEl.textContent = res.invalid ? '登录已过期，请重新扫码' : '已绑定，可复用 B 站登录';
  stateEl.style.color = res.invalid ? '#c0392b' : '';
  updatedEl.textContent = res.updatedAt ? new Date(res.updatedAt).toLocaleString('zh-CN') : '-';
  bindBtn.textContent = res.invalid ? '重新扫码绑定' : '更换绑定账号';
  unbindBtn.style.display = '';
}
function openBiliBind() {
  return _openBiliBind.apply(this, arguments);
}
function _openBiliBind() {
  _openBiliBind = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee15() {
    var box, tip, res;
    return _regenerator().w(function (_context15) {
      while (1) switch (_context15.n) {
        case 0:
          if (currentUser) {
            _context15.n = 1;
            break;
          }
          showToast('请先登录通行证', 'error');
          return _context15.a(2);
        case 1:
          document.getElementById('biliBindModal').style.display = 'flex';
          box = document.getElementById('biliQrBox');
          tip = document.getElementById('biliBindTip');
          box.innerHTML = '<p style="color:var(--text-light);">正在生成二维码…</p>';
          tip.className = 'form-tip';
          tip.textContent = '请使用 B 站手机客户端扫码登录';
          _context15.n = 2;
          return apiCall(API.biliBindQr);
        case 2:
          res = _context15.v;
          if (!(!res || !res.success)) {
            _context15.n = 3;
            break;
          }
          box.innerHTML = '';
          tip.className = 'form-tip error';
          tip.textContent = res && res.error || '二维码生成失败，请稍后重试';
          return _context15.a(2);
        case 3:
          biliBindToken = res.token;
          box.innerHTML = res.qr;
          startBiliBindPoll();
        case 4:
          return _context15.a(2);
      }
    }, _callee15);
  }));
  return _openBiliBind.apply(this, arguments);
}
function startBiliBindPoll() {
  stopBiliBindPoll();
  var _tick = /*#__PURE__*/function () {
    var _tick2 = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
      var res, tip;
      return _regenerator().w(function (_context) {
        while (1) switch (_context.n) {
          case 0:
            if (biliBindToken) {
              _context.n = 1;
              break;
            }
            return _context.a(2);
          case 1:
            _context.n = 2;
            return apiCall(API.biliBindPoll + '?token=' + encodeURIComponent(biliBindToken));
          case 2:
            res = _context.v;
            tip = document.getElementById('biliBindTip');
            if (!(res && res.success && res.status === 'success')) {
              _context.n = 3;
              break;
            }
            stopBiliBindPoll();
            biliBindToken = '';
            tip.className = 'form-tip success';
            tip.textContent = '绑定成功：' + (res.uname || 'B 站用户');
            showToast('B 站绑定成功', 'success');
            loadBiliBind();
            setTimeout(closeBiliBind, 1200);
            return _context.a(2);
          case 3:
            if (!(res && res.expired)) {
              _context.n = 4;
              break;
            }
            stopBiliBindPoll();
            biliBindToken = '';
            tip.className = 'form-tip error';
            tip.textContent = '二维码已过期，请关闭后重新打开';
            return _context.a(2);
          case 4:
            if (res && res.status === 'scanned') {
              tip.className = 'form-tip';
              tip.textContent = '已扫码，请在手机端确认登录';
            } else if (!res || !res.success) {
              tip.className = 'form-tip error';
              tip.textContent = res && res.error || '轮询绑定状态失败';
            }
            biliBindTimer = setTimeout(_tick, 2000);
          case 5:
            return _context.a(2);
        }
      }, _callee);
    }));
    function tick() {
      return _tick2.apply(this, arguments);
    }
    return tick;
  }();
  biliBindTimer = setTimeout(_tick, 1500);
}
function stopBiliBindPoll() {
  if (biliBindTimer) clearTimeout(biliBindTimer);
  biliBindTimer = null;
}
function closeBiliBind() {
  stopBiliBindPoll();
  biliBindToken = '';
  document.getElementById('biliBindModal').style.display = 'none';
  document.getElementById('biliQrBox').innerHTML = '';
}
function unbindBili() {
  return _unbindBili.apply(this, arguments);
}
function _unbindBili() {
  _unbindBili = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee16() {
    var res;
    return _regenerator().w(function (_context16) {
      while (1) switch (_context16.n) {
        case 0:
          if (currentUser) {
            _context16.n = 1;
            break;
          }
          return _context16.a(2);
        case 1:
          if (confirm('确定解除 B 站绑定吗？解除后站内应用将不再复用该 B 站登录。')) {
            _context16.n = 2;
            break;
          }
          return _context16.a(2);
        case 2:
          _context16.n = 3;
          return apiCall(API.biliBindUnbind, {
            method: 'POST'
          });
        case 3:
          res = _context16.v;
          if (res && res.success) {
            showToast('已解除 B 站绑定', 'success');
            loadBiliBind();
          } else {
            showToast(res && res.error || '解除绑定失败', 'error');
          }
        case 4:
          return _context16.a(2);
      }
    }, _callee16);
  }));
  return _unbindBili.apply(this, arguments);
}
function loadMcBind() {
  return _loadMcBind.apply(this, arguments);
}
function _loadMcBind() {
  _loadMcBind = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee17() {
    var res;
    return _regenerator().w(function (_context17) {
      while (1) switch (_context17.n) {
        case 0:
          if (currentUser) {
            _context17.n = 1;
            break;
          }
          return _context17.a(2);
        case 1:
          _context17.n = 2;
          return apiCall(API.mcMine);
        case 2:
          res = _context17.v;
          if (!(!res || !res.success)) {
            _context17.n = 3;
            break;
          }
          return _context17.a(2);
        case 3:
          renderMcBind(res);
        case 4:
          return _context17.a(2);
      }
    }, _callee17);
  }));
  return _loadMcBind.apply(this, arguments);
}
/* MC 皮肤头像：加载正版皮肤后裁切显示头部，失败则退回首字母 */
function setMcSkin(uuid, name) {
  var head = document.getElementById('mcSkinHead');
  var hat = document.getElementById('mcSkinHat');
  var letter = document.getElementById('mcSkinLetter');
  head.style.display = 'none';
  hat.style.display = 'none';
  head.removeAttribute('src');
  hat.removeAttribute('src');
  letter.style.display = '';
  if (!uuid && !name) return;
  var src = API.mcSkin + '?uuid=' + encodeURIComponent(uuid || '') + '&name=' + encodeURIComponent(name || '');
  head.onload = function () {
    letter.style.display = 'none';
    head.style.display = '';
    // 64x32 老皮肤没有帽子层，避免取到错误区域
    if (this.naturalHeight >= 64) {
      hat.src = src;
      hat.style.display = '';
    }
  };
  head.onerror = function () {
    head.style.display = 'none';
    hat.style.display = 'none';
    letter.style.display = '';
  };
  head.src = src;
}
function renderMcBind(res) {
  var nameEl = document.getElementById('mcBindName');
  if (!nameEl) return;
  var letterEl = document.getElementById('mcSkinLetter');
  var stateEl = document.getElementById('mcBindState');
  var boundAtEl = document.getElementById('mcBindBoundAt');
  var lastLoginEl = document.getElementById('mcBindLastLogin');
  var unbindBtn = document.getElementById('mcUnbindBtn');
  if (!res.bound) {
    setMcSkin('');
    letterEl.textContent = 'M';
    nameEl.textContent = '未绑定 Minecraft 账号';
    stateEl.textContent = '未绑定';
    boundAtEl.textContent = '-';
    lastLoginEl.textContent = '-';
    unbindBtn.style.display = 'none';
    return;
  }
  setMcSkin(res.mcUuid, res.mcName);
  letterEl.textContent = String(res.mcName || 'M').charAt(0).toUpperCase();
  nameEl.textContent = res.mcName || '已绑定';
  stateEl.textContent = '已绑定';
  boundAtEl.textContent = res.boundAt ? new Date(res.boundAt).toLocaleString('zh-CN') : '-';
  lastLoginEl.textContent = res.lastLoginAt ? new Date(res.lastLoginAt).toLocaleString('zh-CN') : '尚未登录';
  unbindBtn.style.display = '';
}
function unbindMc() {
  return _unbindMc.apply(this, arguments);
}
function _unbindMc() {
  _unbindMc = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee18() {
    var res;
    return _regenerator().w(function (_context18) {
      while (1) switch (_context18.n) {
        case 0:
          if (currentUser) {
            _context18.n = 1;
            break;
          }
          return _context18.a(2);
        case 1:
          if (confirm('确定解除 Minecraft 账号绑定吗？解除后需在服务器内重新输入 /bd 绑定。')) {
            _context18.n = 2;
            break;
          }
          return _context18.a(2);
        case 2:
          _context18.n = 3;
          return apiCall(API.mcUnbind, {
            method: 'POST'
          });
        case 3:
          res = _context18.v;
          if (res && res.success) {
            showToast('已解除 Minecraft 绑定', 'success');
            loadMcBind();
          } else {
            showToast(res && res.error || '解除绑定失败', 'error');
          }
        case 4:
          return _context18.a(2);
      }
    }, _callee18);
  }));
  return _unbindMc.apply(this, arguments);
}
function loadSites() {
  return _loadSites.apply(this, arguments);
}
function _loadSites() {
  _loadSites = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee19() {
    var grid, res, settled, cards;
    return _regenerator().w(function (_context19) {
      while (1) switch (_context19.n) {
        case 0:
          grid = document.getElementById('siteGrid');
          _context19.n = 1;
          return apiCall(API.sites);
        case 1:
          res = _context19.v;
          settled = res && res.success && res.settledSites ? res.settledSites : [];
          cards = [];
          settled.forEach(function (s) {
            var letter = (s.name || '?').charAt(0);
            var origin = '';
            try {
              origin = new URL(s.url).origin;
            } catch (e) {
              origin = '';
            }
            // 后台填了 logo 就用填的，失效或没填则自动抓取该站 favicon
            var autoSrc = origin ? '/api/yaoLing/site/favicon?url=' + encodeURIComponent(origin) : '';
            var firstSrc = s.avatar || autoSrc;
            var secondSrc = s.avatar ? autoSrc : '';
            var icon = firstSrc ? '<img src="' + escapeHtml(firstSrc) + '" alt="" data-fallback="' + escapeHtml(secondSrc) + '" onerror="siteIconFallback(this)">' : '';
            cards.push('<div class="site-card" onclick="enterSettleSite(\'' + encodeURIComponent(s.url) + '\', \'' + escapeHtml(s.name).replace(/'/g, '&#39;') + '\')">' + '<div class="site-icon' + (icon ? '' : ' fallback') + '" data-letter="' + escapeHtml(letter) + '">' + icon + '</div>' + '<div class="site-card-main">' + '<div class="site-card-head"><h3>' + escapeHtml(s.name) + '</h3>' + '<span class="site-badge' + (s.ssoCompatible ? '' : ' direct') + '">' + (s.ssoCompatible ? 'SSO 通道' : '普通直连') + '</span></div>' + '<p>' + escapeHtml(s.description || '暂无介绍') + '</p>' + '<span class="site-card-url">' + escapeHtml(String(s.url).replace(/^https?:\/\//, '')) + '</span></div></div>');
          });
          grid.innerHTML = cards.join('');
        case 2:
          return _context19.a(2);
      }
    }, _callee19);
  }));
  return _loadSites.apply(this, arguments);
}
function siteIconFallback(img) {
  var fb = img.getAttribute('data-fallback');
  if (fb) {
    img.removeAttribute('data-fallback');
    img.src = fb;
    return;
  }
  var box = img.parentNode;
  if (!box) return;
  box.classList.add('fallback');
  img.remove();
}
function enterSettleSite(_x7, _x8) {
  return _enterSettleSite.apply(this, arguments);
}
function _enterSettleSite() {
  _enterSettleSite = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee20(encodedUrl, name) {
    var url, res, sep;
    return _regenerator().w(function (_context20) {
      while (1) switch (_context20.n) {
        case 0:
          url = decodeURIComponent(encodedUrl);
          if (currentUser) {
            _context20.n = 1;
            break;
          }
          showToast('请先登录通行证', 'error');
          openAuth('login');
          return _context20.a(2);
        case 1:
          showToast('正在建立 SSO 通道...', 'info');
          _context20.n = 2;
          return apiCall(API.verify, {
            method: 'POST',
            body: {
              site: name
            }
          });
        case 2:
          res = _context20.v;
          if (res && res.success && res.siteToken) {
            sep = url.indexOf('?') === -1 ? '?' : '&';
            setTimeout(function () {
              window.open(url + sep + 'yaoling_sso=' + encodeURIComponent(res.siteToken), '_blank', 'noopener');
            }, 400);
          } else {
            setTimeout(function () {
              window.open(url, '_blank', 'noopener');
            }, 400);
          }
        case 3:
          return _context20.a(2);
      }
    }, _callee20);
  }));
  return _enterSettleSite.apply(this, arguments);
}
function submitSettle(_x9) {
  return _submitSettle.apply(this, arguments);
}
function _submitSettle() {
  _submitSettle = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee21(e) {
    var name, url, description, avatar, ssoCompatible, tip, res;
    return _regenerator().w(function (_context21) {
      while (1) switch (_context21.n) {
        case 0:
          e.preventDefault();
          name = document.getElementById('settleName').value.trim();
          url = document.getElementById('settleUrl').value.trim();
          description = document.getElementById('settleDesc').value.trim();
          avatar = document.getElementById('settleAvatar').value.trim();
          ssoCompatible = document.getElementById('settleSso').checked;
          tip = document.getElementById('settleTip');
          if (!(!name || !url)) {
            _context21.n = 1;
            break;
          }
          tip.textContent = '站点名称和网址为必填项';
          tip.className = 'form-tip error';
          return _context21.a(2);
        case 1:
          if (/^https?:\/\/.+/.test(url)) {
            _context21.n = 2;
            break;
          }
          tip.textContent = '请输入有效网址（以 http:// 或 https:// 开头）';
          tip.className = 'form-tip error';
          return _context21.a(2);
        case 2:
          showToast('正在提交申请...', 'info');
          _context21.n = 3;
          return apiCall(API.siteSubmit, {
            method: 'POST',
            body: {
              url: url,
              name: name,
              description: description,
              avatar: avatar,
              ssoCompatible: ssoCompatible
            }
          });
        case 3:
          res = _context21.v;
          if (res && res.success) {
            tip.textContent = '申请已提交，等待管理员审核';
            tip.className = 'form-tip success';
            document.getElementById('settleForm').reset();
            loadSites();
          } else {
            tip.textContent = res && res.error || '提交失败';
            tip.className = 'form-tip error';
          }
        case 4:
          return _context21.a(2);
      }
    }, _callee21);
  }));
  return _submitSettle.apply(this, arguments);
}
function loadDocs() {
  return _loadDocs.apply(this, arguments);
}
function _loadDocs() {
  _loadDocs = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee22() {
    var list, res, apis;
    return _regenerator().w(function (_context22) {
      while (1) switch (_context22.n) {
        case 0:
          list = document.getElementById('docsApiList');
          _context22.n = 1;
          return apiCall(API.docs);
        case 1:
          res = _context22.v;
          if (res && res.success && res.docs && res.docs.apis) {
            apis = res.docs.apis;
            list.innerHTML = Object.keys(apis).map(function (k) {
              return '<div class="api-item"><code>' + escapeHtml(k) + '</code><span>' + escapeHtml(apis[k]) + '</span></div>';
            }).join('');
          } else {
            list.innerHTML = '<div class="api-item">文档加载失败，请稍后再试</div>';
          }
        case 2:
          return _context22.a(2);
      }
    }, _callee22);
  }));
  return _loadDocs.apply(this, arguments);
}
(function () {
  var menu = document.getElementById('navMenu');
  var btn = document.getElementById('hamburger');
  if (!menu || !btn) return;
  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    menu.classList.toggle('open');
  });
  menu.addEventListener('click', function (e) {
    if (e.target.closest('a')) menu.classList.remove('open');
  });
  document.addEventListener('click', function (e) {
    if (!menu.contains(e.target) && e.target !== btn) menu.classList.remove('open');
  });
})();
document.addEventListener('DOMContentLoaded', initPage);