function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
function _regeneratorValues(e) { if (null != e) { var t = e["function" == typeof Symbol && Symbol.iterator || "@@iterator"], r = 0; if (t) return t.call(e); if ("function" == typeof e.next) return e; if (!isNaN(e.length)) return { next: function next() { return e && r >= e.length && (e = void 0), { value: e && e[r++], done: !e }; } }; } throw new TypeError(_typeof(e) + " is not iterable"); }
function _createForOfIteratorHelper(e, t) { var _n = "undefined" != typeof Symbol && e[Symbol.iterator] || e["@@iterator"]; if (!_n) { if (Array.isArray(e) || (_n = _unsupportedIterableToArray(e)) || t && e && "number" == typeof e.length) { _n && (e = _n); var o = 0, F = function F() {}; return { s: F, n: function n() { return o >= e.length ? { done: !0 } : { done: !1, value: e[o++] }; }, e: function e(r) { throw r; }, f: F }; } throw new TypeError("Invalid attempt to iterate non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); } var a, i, u = !0; return { s: function s() { _n = _n.call(e); }, n: function n() { u = !0; var r = _n.next(); return r.done ? { done: !0 } : { value: r.value, done: u = !1 }; }, e: function e(r) { a = !0, i = r; }, f: function f() { try { if (!u) { var r = _n["return"]; if (null != r && (r = r.call(_n), Object(r) !== r)) throw TypeError("iterator result is not an object"); } } finally { if (a) throw i; } } }; }
function _unsupportedIterableToArray(t, e) { if (t) { if ("string" == typeof t) return _arrayLikeToArray(t, e); var o = {}.toString.call(t).slice(8, -1); return "Object" === o && t.constructor && (o = t.constructor.name), "Map" === o || "Set" === o ? Array.from(t) : "Arguments" === o || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(o) ? _arrayLikeToArray(t, e) : void 0; } }
function _arrayLikeToArray(r, a) { (null == a || a > r.length) && (a = r.length); for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e]; return n; }
function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 管理后台 · 页面主脚本（现代版 */

var API = {
  adminCheck: '/api/yaoLing/admin/check',
  adminSites: '/api/yaoLing/admin/sites',
  adminUsers: '/api/yaoLing/admin/users',
  siteContent: '/api/yaoLing/site/content',
  siteContentSave: '/api/yaoLing/admin/site/content',
  siteUpload: '/api/yaoLing/admin/site/upload',
  announceList: '/api/yaoLing/announcements',
  announceCreate: '/api/yaoLing/admin/announcements',
  announceDelete: '/api/yaoLing/admin/announcements/',
  announceUpload: '/api/yaoLing/admin/announcement/upload',
  qqGroups: '/api/yaoLing/qq-groups',
  qqGroupsSave: '/api/yaoLing/admin/qq-groups',
  prankStatus: '/api/yaoLing/prank/status',
  prankUpload: '/api/yaoLing/admin/prank/upload',
  prankApply: '/api/yaoLing/admin/prank/apply',
  prankDisable: '/api/yaoLing/admin/prank/disable'
};
var currentUser = null;
var sitesData = [];
var usersData = [];
var usersShown = 40;
var userSearch = '';
var editingSiteId = null;
var deletingSiteId = null;
var pwdTargetUser = null;
var deletingUser = null;
function showToast(msg, isError) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  setTimeout(function () {
    return t.className = 'toast' + (isError ? ' error' : '');
  }, 2500);
}
function showNetError(e) {
  var detail = '未知错误';
  if (e && e.name) detail = e.name + ': ' + (e.message || '');else if (e) detail = String(e);
  console.error('[Admin] 请求失败:', e);
  showToast('网络错误 ' + detail, true);
}
function parseJson(_x) {
  return _parseJson.apply(this, arguments);
}
function _parseJson() {
  _parseJson = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee3(res) {
    var txt, _t3;
    return _regenerator().w(function (_context3) {
      while (1) switch (_context3.p = _context3.n) {
        case 0:
          _context3.n = 1;
          return res.text();
        case 1:
          txt = _context3.v;
          _context3.p = 2;
          return _context3.a(2, JSON.parse(txt));
        case 3:
          _context3.p = 3;
          _t3 = _context3.v;
          return _context3.a(2, {
            success: false,
            error: '响应解析失败(' + res.status + '): ' + txt.replace(/\s+/g, ' ').slice(0, 80)
          });
      }
    }, _callee3, null, [[2, 3]]);
  }));
  return _parseJson.apply(this, arguments);
}
function formatDate(ts) {
  if (!ts) return '-';
  var d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/[&<>"']/g, function (c) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c];
  });
}
function checkAdmin() {
  return _checkAdmin.apply(this, arguments);
}
function _checkAdmin() {
  _checkAdmin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee4() {
    var res, data, _t4;
    return _regenerator().w(function (_context4) {
      while (1) switch (_context4.p = _context4.n) {
        case 0:
          _context4.p = 0;
          _context4.n = 1;
          return fetch(API.adminCheck, {
            credentials: 'include'
          });
        case 1:
          res = _context4.v;
          _context4.n = 2;
          return parseJson(res);
        case 2:
          data = _context4.v;
          if (!(data.success && data.isAdmin)) {
            _context4.n = 3;
            break;
          }
          currentUser = data.user;
          document.getElementById('adminUserInfo').innerHTML = escapeHtml(currentUser.nickname || currentUser.username) + ' <span class="badge-admin">管理员</span>';
          document.getElementById('denyWrap').style.display = 'none';
          document.getElementById('adminWrap').style.display = 'block';
          loadSites();
          loadUsers();
          loadSiteContent();
          loadAnnouncements();
          loadQQGroups();
          loadPrankStatus();
          return _context4.a(2, true);
        case 3:
          _context4.n = 5;
          break;
        case 4:
          _context4.p = 4;
          _t4 = _context4.v;
          console.error(_t4);
        case 5:
          document.getElementById('denyWrap').style.display = 'flex';
          return _context4.a(2, false);
      }
    }, _callee4, null, [[0, 4]]);
  }));
  return _checkAdmin.apply(this, arguments);
}
function loadSites() {
  return _loadSites.apply(this, arguments);
}
function _loadSites() {
  _loadSites = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee5() {
    var res, data, _t5;
    return _regenerator().w(function (_context5) {
      while (1) switch (_context5.p = _context5.n) {
        case 0:
          _context5.p = 0;
          _context5.n = 1;
          return fetch(API.adminSites, {
            credentials: 'include'
          });
        case 1:
          res = _context5.v;
          _context5.n = 2;
          return parseJson(res);
        case 2:
          data = _context5.v;
          if (data.success) {
            sitesData = data.sites || [];
            renderSites();
          } else {
            showToast('加载失败', true);
          }
          _context5.n = 4;
          break;
        case 3:
          _context5.p = 3;
          _t5 = _context5.v;
          showNetError(_t5);
        case 4:
          return _context5.a(2);
      }
    }, _callee5, null, [[0, 3]]);
  }));
  return _loadSites.apply(this, arguments);
}
function renderSites() {
  var body = document.getElementById('sitesBody');
  document.getElementById('siteCount').textContent = '共 ' + sitesData.length + ' 个站点';
  if (!sitesData.length) {
    body.innerHTML = '<tr><td colspan="7" class="empty-state">暂无合作站点</td></tr>';
    return;
  }
  body.innerHTML = sitesData.map(function (s) {
    var avatar = s.avatar ? '<img class="site-avatar" src="' + escapeHtml(s.avatar) + '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\'"><span class="site-avatar-fallback" style="display:none">' + escapeHtml((s.name || '?').charAt(0)) + '</span>' : '<span class="site-avatar-fallback">' + escapeHtml((s.name || '?').charAt(0)) + '</span>';
    var typeTag = (s.ssoCompatible ? '<span class="tag tag-sso">SSO通道</span>' : '<span class="tag tag-direct">普通直连</span>') + (s.identityLogin ? ' <span class="tag tag-sso">站点登录</span>' : '');
    var statusTag = s.approved ? '<span class="tag tag-approved">已通过</span>' : '<span class="tag tag-pending">待审核</span>';
    return '<tr>' + '<td data-label="站点">' + avatar + ' <span class="site-name">' + escapeHtml(s.name) + '</span></td>' + '<td data-label="网址"><div class="site-url" title="' + escapeHtml(s.url) + '">' + escapeHtml(s.url) + '</div></td>' + '<td data-label="类型">' + typeTag + '</td>' + '<td data-label="状态">' + statusTag + '</td>' + '<td data-label="提交者" class="col-submitter">' + escapeHtml(s.submitter || '-') + '</td>' + '<td data-label="提交时间" class="col-time">' + formatDate(s.submittedAt) + '</td>' + '<td data-label="操作"><div class="row-actions">' + '<button class="btn-action btn-edit" onclick="openEdit(\'' + s.id + '\')">编辑</button>' + '<button class="btn-action btn-delete" onclick="openDelete(\'' + s.id + '\')">删除</button>' + '</div></td>' + '</tr>';
  }).join('');
}
function openEdit(siteId) {
  var s = sitesData.find(function (x) {
    return x.id === siteId;
  });
  if (!s) return;
  editingSiteId = siteId;
  document.getElementById('editName').value = s.name || '';
  document.getElementById('editUrl').value = s.url || '';
  document.getElementById('editDesc').value = s.description || '';
  document.getElementById('editAvatar').value = s.avatar || '';
  setSwitch('switchSso', !!s.ssoCompatible, 'switchSsoLabel', s.ssoCompatible ? 'SSO通道' : '普通直连');
  setSwitch('switchApproved', !!s.approved, 'switchApprovedLabel', s.approved ? '已通过' : '待审核');
  setSwitch('switchIdentity', !!s.identityLogin, 'switchIdentityLabel', s.identityLogin ? '已开通' : '未开通');
  document.getElementById('editIdentityPrefix').value = s.identityPrefix || '';
  document.getElementById('editIdentityVerifyUrl').value = s.identityVerifyUrl || '';
  document.getElementById('editIdentitySecret').value = s.identitySecret || '';
  document.getElementById('identityFields').style.display = s.identityLogin ? 'block' : 'none';
  document.getElementById('editModal').classList.add('active');
}
function openDelete(siteId) {
  var s = sitesData.find(function (x) {
    return x.id === siteId;
  });
  if (!s) return;
  deletingSiteId = siteId;
  document.getElementById('deleteName').textContent = s.name;
  document.getElementById('deleteModal').classList.add('active');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('active');
  editingSiteId = null;
  deletingSiteId = null;
  pwdTargetUser = null;
  deletingUser = null;
}
function toggleSwitch(id) {
  var sw = document.getElementById(id);
  sw.classList.toggle('on');
  updateSwitchLabel(id);
}
function setSwitch(id, on, labelId, labelText) {
  var sw = document.getElementById(id);
  if (on) sw.classList.add('on');else sw.classList.remove('on');
  document.getElementById(labelId).textContent = labelText;
}
function updateSwitchLabel(id) {
  if (id === 'switchSso') {
    var on = document.getElementById(id).classList.contains('on');
    document.getElementById('switchSsoLabel').textContent = on ? 'SSO通道' : '普通直连';
  } else if (id === 'switchApproved') {
    var _on = document.getElementById(id).classList.contains('on');
    document.getElementById('switchApprovedLabel').textContent = _on ? '已通过' : '待审核';
  } else if (id === 'switchIdentity') {
    var _on2 = document.getElementById(id).classList.contains('on');
    document.getElementById('switchIdentityLabel').textContent = _on2 ? '已开通' : '未开通';
    document.getElementById('identityFields').style.display = _on2 ? 'block' : 'none';
  }
}

// 随机生成共享密钥（浏览器 CSPRNG）
function genIdentitySecret() {
  var bytes = new Uint8Array(24);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  var out = '';
  for (var j = 0; j < bytes.length; j++) out += bytes[j].toString(16).padStart(2, '0');
  document.getElementById('editIdentitySecret').value = out;
}
function saveSite() {
  return _saveSite.apply(this, arguments);
}
function _saveSite() {
  _saveSite = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee6() {
    var name, url, body, btn, res, data, _t6, identityLogin, identityPrefix, identityVerifyUrl, identitySecret;
    return _regenerator().w(function (_context6) {
      while (1) switch (_context6.p = _context6.n) {
        case 0:
          if (editingSiteId) {
            _context6.n = 1;
            break;
          }
          return _context6.a(2);
        case 1:
          name = document.getElementById('editName').value.trim();
          url = document.getElementById('editUrl').value.trim();
          if (!(!name || !url)) {
            _context6.n = 2;
            break;
          }
          showToast('名称和网址为必填项', true);
          return _context6.a(2);
        case 2:
          if (/^https?:\/\/.+/.test(url)) {
            _context6.n = 3;
            break;
          }
          showToast('请输入有效的网址', true);
          return _context6.a(2);
        case 3:
          identityLogin = document.getElementById('switchIdentity').classList.contains('on');
          identityPrefix = document.getElementById('editIdentityPrefix').value.trim().toLowerCase();
          identityVerifyUrl = document.getElementById('editIdentityVerifyUrl').value.trim();
          identitySecret = document.getElementById('editIdentitySecret').value.trim();
          if (identityLogin && !/^[a-z0-9_]{2,12}$/.test(identityPrefix)) {
            showToast('账号前缀只能用 2-12 位小写字母、数字或下划线', true);
            return _context6.a(2);
          }
          if (identityLogin && !/^https?:\/\/.+/.test(identityVerifyUrl)) {
            showToast('请填写有效的站点校验接口地址', true);
            return _context6.a(2);
          }
          if (identityLogin && !identitySecret) {
            showToast('请生成或填写共享密钥', true);
            return _context6.a(2);
          }
          body = {
            name: name,
            url: url,
            description: document.getElementById('editDesc').value.trim(),
            avatar: document.getElementById('editAvatar').value.trim(),
            ssoCompatible: document.getElementById('switchSso').classList.contains('on'),
            approved: document.getElementById('switchApproved').classList.contains('on'),
            identityLogin: identityLogin,
            identityPrefix: identityPrefix,
            identityVerifyUrl: identityVerifyUrl,
            identitySecret: identitySecret
          };
          btn = document.getElementById('saveBtn');
          btn.disabled = true;
          btn.textContent = '保存中...';
          _context6.p = 4;
          _context6.n = 5;
          return fetch(API.adminSites + '/' + editingSiteId, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify(body),
            credentials: 'include'
          });
        case 5:
          res = _context6.v;
          _context6.n = 6;
          return parseJson(res);
        case 6:
          data = _context6.v;
          if (data.success) {
            showToast('保存成功');
            closeModal('editModal');
            loadSites();
          } else {
            showToast(data.error || '保存失败', true);
          }
          _context6.n = 8;
          break;
        case 7:
          _context6.p = 7;
          _t6 = _context6.v;
          showNetError(_t6);
        case 8:
          btn.disabled = false;
          btn.textContent = '保存修改';
        case 9:
          return _context6.a(2);
      }
    }, _callee6, null, [[4, 7]]);
  }));
  return _saveSite.apply(this, arguments);
}
/* 用户管理 */
function loadUsers() {
  return _loadUsers.apply(this, arguments);
}
function _loadUsers() {
  _loadUsers = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee7() {
    var res, data, _t7;
    return _regenerator().w(function (_context7) {
      while (1) switch (_context7.p = _context7.n) {
        case 0:
          _context7.p = 0;
          _context7.n = 1;
          return fetch(API.adminUsers, {
            credentials: 'include'
          });
        case 1:
          res = _context7.v;
          _context7.n = 2;
          return parseJson(res);
        case 2:
          data = _context7.v;
          if (data.success) {
            usersData = data.users || [];
            usersShown = 40;
            renderUsers();
          } else {
            showToast('加载失败', true);
          }
          _context7.n = 4;
          break;
        case 3:
          _context7.p = 3;
          _t7 = _context7.v;
          showNetError(_t7);
        case 4:
          return _context7.a(2);
      }
    }, _callee7, null, [[0, 3]]);
  }));
  return _loadUsers.apply(this, arguments);
}
function setUserSearch(value) {
  userSearch = String(value || '').trim().toLowerCase();
  usersShown = 40;
  renderUsers();
}
function clearUserSearch() {
  var input = document.getElementById('userSearchInput');
  if (input) input.value = '';
  setUserSearch('');
}
function renderUsers() {
  var body = document.getElementById('usersBody');
  var q = userSearch;
  var matched = [];
  usersData.forEach(function (u, i) {
    if (!q) {
      matched.push({
        u: u,
        i: i
      });
      return;
    }
    var haystack = [u.username, u.nickname, u.email, u.id].map(function (v) {
      return String(v || '').toLowerCase();
    });
    if (haystack.some(function (v) {
      return v.includes(q);
    })) matched.push({
      u: u,
      i: i
    });
  });
  document.getElementById('userCount').textContent = q ? '匹配 ' + matched.length + ' / 共 ' + usersData.length : '共 ' + usersData.length + ' 个账号';
  if (!usersData.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-state">暂无用户</td></tr>';
    return;
  }
  if (!matched.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-state">没有匹配的账号</td></tr>';
    return;
  }
  var me = currentUser ? currentUser.username : '';
  body.innerHTML = matched.slice(0, usersShown).map(function (_ref) {
    var u = _ref.u,
      i = _ref.i;
    var isMe = u.username === me;
    var letter = escapeHtml((u.nickname || u.username || '?').charAt(0));
    var avatar = u.avatar ? '<img class="user-avatar" src="' + escapeHtml(u.avatar) + '" alt="" width="32" height="32" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\'"><span class="user-avatar-fallback" style="display:none">' + letter + '</span>' : '<span class="user-avatar-fallback">' + letter + '</span>';
    var statusTags = (u.isAdmin ? '<span class="tag tag-admin">管理员</span>' : '') + (u.banned ? '<span class="tag tag-banned">已封禁</span>' : '<span class="tag tag-active">正常</span>');
    var banBtn = u.banned ? '<button class="btn-action btn-unban" onclick="changeUserBan(' + i + ', false)">解封</button>' : '<button class="btn-action btn-delete' + (isMe ? ' btn-disabled' : '') + '" onclick="changeUserBan(' + i + ', true)"' + (isMe ? ' title="不能封禁自己"' : '') + '>封禁</button>';
    var roleBtn = u.isAdmin ? '<button class="btn-action btn-role' + (isMe ? ' btn-disabled' : '') + '" onclick="toggleUserAdmin(' + i + ')"' + (isMe ? ' title="不能修改自己"' : '') + '>取消管理</button>' : '<button class="btn-action btn-role" onclick="toggleUserAdmin(' + i + ')">设管理员</button>';
    return '<tr>' + '<td data-label="用户">' + avatar + ' <span class="user-nick">' + escapeHtml(u.nickname || '-') + '</span><br><span class="user-username">@' + escapeHtml(u.username) + '</span></td>' + '<td data-label="状态">' + statusTags + '</td>' + '<td data-label="注册时间">' + formatDate(u.createdAt) + '</td>' + '<td data-label="登录次数">' + (u.loginCount || 0) + '</td>' + '<td data-label="最近登录">' + formatDate(u.lastLoginAt) + '</td>' + '<td data-label="操作"><div class="row-actions">' + banBtn + roleBtn + '<button class="btn-action btn-edit" onclick="openUserPwd(' + i + ')">改密码</button>' + '<button class="btn-action btn-delete' + (isMe ? ' btn-disabled' : '') + '" onclick="openUserDelete(' + i + ')"' + (isMe ? ' title="不能删除自己"' : '') + '>删除</button>' + '</div></td>' + '</tr>';
  }).join('');
  if (usersShown < matched.length) {
    body.innerHTML += '<tr><td colspan="6" class="load-more-cell"><button class="btn-load-more" onclick="showMoreUsers()">加载更多账号（' + usersShown + ' / ' + matched.length + '）</button></td></tr>';
  }
}
function showMoreUsers() {
  usersShown += 40;
  renderUsers();
}
function getU(i) {
  return usersData[i];
}
function changeUserBan(_x2, _x3) {
  return _changeUserBan.apply(this, arguments);
}
function _changeUserBan() {
  _changeUserBan = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee8(i, ban) {
    var u, res, data, _t8;
    return _regenerator().w(function (_context8) {
      while (1) switch (_context8.p = _context8.n) {
        case 0:
          u = getU(i);
          if (u) {
            _context8.n = 1;
            break;
          }
          return _context8.a(2);
        case 1:
          _context8.p = 1;
          _context8.n = 2;
          return fetch(API.adminUsers + '/' + encodeURIComponent(u.username) + (ban ? '/ban' : '/unban'), {
            method: 'PUT',
            credentials: 'include'
          });
        case 2:
          res = _context8.v;
          _context8.n = 3;
          return parseJson(res);
        case 3:
          data = _context8.v;
          if (data.success) {
            showToast(data.message || '操作成功');
            loadUsers();
          } else {
            showToast(data.error || '操作失败', true);
          }
          _context8.n = 5;
          break;
        case 4:
          _context8.p = 4;
          _t8 = _context8.v;
          showNetError(_t8);
        case 5:
          return _context8.a(2);
      }
    }, _callee8, null, [[1, 4]]);
  }));
  return _changeUserBan.apply(this, arguments);
}
function toggleUserAdmin(_x4) {
  return _toggleUserAdmin.apply(this, arguments);
}
function _toggleUserAdmin() {
  _toggleUserAdmin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee9(i) {
    var u, res, data, _t9;
    return _regenerator().w(function (_context9) {
      while (1) switch (_context9.p = _context9.n) {
        case 0:
          u = getU(i);
          if (u) {
            _context9.n = 1;
            break;
          }
          return _context9.a(2);
        case 1:
          _context9.p = 1;
          _context9.n = 2;
          return fetch(API.adminUsers + '/' + encodeURIComponent(u.username) + '/admin', {
            method: 'PUT',
            credentials: 'include'
          });
        case 2:
          res = _context9.v;
          _context9.n = 3;
          return parseJson(res);
        case 3:
          data = _context9.v;
          if (data.success) {
            showToast(data.message || '操作成功');
            loadUsers();
          } else {
            showToast(data.error || '操作失败', true);
          }
          _context9.n = 5;
          break;
        case 4:
          _context9.p = 4;
          _t9 = _context9.v;
          showNetError(_t9);
        case 5:
          return _context9.a(2);
      }
    }, _callee9, null, [[1, 4]]);
  }));
  return _toggleUserAdmin.apply(this, arguments);
}
function openUserPwd(i) {
  var u = getU(i);
  if (!u) return;
  pwdTargetUser = u;
  document.getElementById('pwdTargetName').textContent = (u.nickname || u.username) + ' (@' + u.username + ')';
  document.getElementById('pwdNew').value = '';
  document.getElementById('pwdNew2').value = '';
  document.getElementById('pwdModal').classList.add('active');
}
function saveUserPwd() {
  return _saveUserPwd.apply(this, arguments);
}
function _saveUserPwd() {
  _saveUserPwd = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee0() {
    var p1, p2, btn, res, data, _t0;
    return _regenerator().w(function (_context0) {
      while (1) switch (_context0.p = _context0.n) {
        case 0:
          if (pwdTargetUser) {
            _context0.n = 1;
            break;
          }
          return _context0.a(2);
        case 1:
          p1 = document.getElementById('pwdNew').value;
          p2 = document.getElementById('pwdNew2').value;
          if (!(!p1 || p1.length < 6)) {
            _context0.n = 2;
            break;
          }
          showToast('密码至少6位', true);
          return _context0.a(2);
        case 2:
          if (!(p1 !== p2)) {
            _context0.n = 3;
            break;
          }
          showToast('两次输入的密码不一致', true);
          return _context0.a(2);
        case 3:
          btn = document.getElementById('pwdSaveBtn');
          btn.disabled = true;
          btn.textContent = '修改中...';
          _context0.p = 4;
          _context0.n = 5;
          return fetch(API.adminUsers + '/' + encodeURIComponent(pwdTargetUser.username) + '/password', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              newPassword: p1
            }),
            credentials: 'include'
          });
        case 5:
          res = _context0.v;
          _context0.n = 6;
          return parseJson(res);
        case 6:
          data = _context0.v;
          if (data.success) {
            showToast('密码已重置');
            closeModal('pwdModal');
          } else {
            showToast(data.error || '修改失败', true);
          }
          _context0.n = 8;
          break;
        case 7:
          _context0.p = 7;
          _t0 = _context0.v;
          showNetError(_t0);
        case 8:
          btn.disabled = false;
          btn.textContent = '确定修改';
        case 9:
          return _context0.a(2);
      }
    }, _callee0, null, [[4, 7]]);
  }));
  return _saveUserPwd.apply(this, arguments);
}
function openUserDelete(i) {
  var u = getU(i);
  if (!u) return;
  deletingUser = u;
  document.getElementById('userDeleteName').textContent = (u.nickname || u.username) + ' (@' + u.username + ')';
  document.getElementById('userDeleteModal').classList.add('active');
}
function addUser() {
  return _addUser.apply(this, arguments);
}
function _addUser() {
  _addUser = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee1() {
    var username, nickname, password, btn, res, data, _t1;
    return _regenerator().w(function (_context1) {
      while (1) switch (_context1.p = _context1.n) {
        case 0:
          username = document.getElementById('newUsername').value.trim();
          nickname = document.getElementById('newNickname').value.trim();
          password = document.getElementById('newPassword').value;
          if (!(!username || username.length < 2)) {
            _context1.n = 1;
            break;
          }
          showToast('账号至少2个字符', true);
          return _context1.a(2);
        case 1:
          if (nickname) {
            _context1.n = 2;
            break;
          }
          showToast('请输入昵称', true);
          return _context1.a(2);
        case 2:
          if (!(!password || password.length < 6)) {
            _context1.n = 3;
            break;
          }
          showToast('密码至少6位', true);
          return _context1.a(2);
        case 3:
          btn = document.getElementById('addUserBtn');
          btn.disabled = true;
          btn.textContent = '添加中...';
          _context1.p = 4;
          _context1.n = 5;
          return fetch(API.adminUsers, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              username: username,
              nickname: nickname,
              password: password
            }),
            credentials: 'include'
          });
        case 5:
          res = _context1.v;
          _context1.n = 6;
          return parseJson(res);
        case 6:
          data = _context1.v;
          if (data.success) {
            showToast('账号已添加');
            document.getElementById('newUsername').value = '';
            document.getElementById('newNickname').value = '';
            document.getElementById('newPassword').value = '';
            loadUsers();
          } else {
            showToast(data.error || '添加失败', true);
          }
          _context1.n = 8;
          break;
        case 7:
          _context1.p = 7;
          _t1 = _context1.v;
          showNetError(_t1);
        case 8:
          btn.disabled = false;
          btn.textContent = '添加账号';
        case 9:
          return _context1.a(2);
      }
    }, _callee1, null, [[4, 7]]);
  }));
  return _addUser.apply(this, arguments);
}
document.getElementById('confirmDeleteBtn').addEventListener('click', /*#__PURE__*/_asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
  var res, data, _t;
  return _regenerator().w(function (_context) {
    while (1) switch (_context.p = _context.n) {
      case 0:
        if (deletingSiteId) {
          _context.n = 1;
          break;
        }
        return _context.a(2);
      case 1:
        this.disabled = true;
        this.textContent = '删除中...';
        _context.p = 2;
        _context.n = 3;
        return fetch(API.adminSites + '/' + deletingSiteId, {
          method: 'DELETE',
          credentials: 'include'
        });
      case 3:
        res = _context.v;
        _context.n = 4;
        return parseJson(res);
      case 4:
        data = _context.v;
        if (data.success) {
          showToast('已删除');
          closeModal('deleteModal');
          loadSites();
        } else {
          showToast(data.error || '删除失败', true);
        }
        _context.n = 6;
        break;
      case 5:
        _context.p = 5;
        _t = _context.v;
        showNetError(_t);
      case 6:
        this.disabled = false;
        this.textContent = '确认删除';
      case 7:
        return _context.a(2);
    }
  }, _callee, this, [[2, 5]]);
})));
document.getElementById('userConfirmDeleteBtn').addEventListener('click', /*#__PURE__*/_asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2() {
  var res, data, _t2;
  return _regenerator().w(function (_context2) {
    while (1) switch (_context2.p = _context2.n) {
      case 0:
        if (deletingUser) {
          _context2.n = 1;
          break;
        }
        return _context2.a(2);
      case 1:
        this.disabled = true;
        this.textContent = '删除中...';
        _context2.p = 2;
        _context2.n = 3;
        return fetch(API.adminUsers + '/' + encodeURIComponent(deletingUser.username), {
          method: 'DELETE',
          credentials: 'include'
        });
      case 3:
        res = _context2.v;
        _context2.n = 4;
        return parseJson(res);
      case 4:
        data = _context2.v;
        if (data.success) {
          showToast('账号已删除');
          closeModal('userDeleteModal');
          loadUsers();
        } else {
          showToast(data.error || '删除失败', true);
        }
        _context2.n = 6;
        break;
      case 5:
        _context2.p = 5;
        _t2 = _context2.v;
        showNetError(_t2);
      case 6:
        this.disabled = false;
        this.textContent = '确认删除';
      case 7:
        return _context2.a(2);
    }
  }, _callee2, this, [[2, 5]]);
})));
document.querySelectorAll('.modal-overlay').forEach(function (m) {
  m.addEventListener('click', function (e) {
    if (e.target === this) {
      this.classList.remove('active');
      editingSiteId = null;
      deletingSiteId = null;
      pwdTargetUser = null;
      deletingUser = null;
    }
  });
});
var siteContentEditor = null;
var activeContentTab = 'home';
function scEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c];
  });
}
function scGet(path) {
  return path.split('.').reduce(function (o, k) {
    return o == null ? undefined : o[k];
  }, siteContentEditor);
}
function scSet(path, value) {
  var keys = path.split('.');
  var obj = siteContentEditor;
  for (var i = 0; i < keys.length - 1; i++) {
    var k = keys[i];
    if (obj[k] == null) obj[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    obj = obj[k];
  }
  obj[keys[keys.length - 1]] = value;
  markContentDirty();
}
function markContentDirty() {
  var el = document.getElementById('contentSaveState');
  if (el) el.textContent = '有未保存修改';
}
function edField(label, path, value, type, rows) {
  var v = scEsc(value);
  if (type === 'textarea') {
    return '<div class="ed-field"><label>' + label + '</label><textarea class="ed-textarea" rows="' + (rows || 4) + '" oninput="scSet(\'' + path + '\', this.value)">' + v + '</textarea></div>';
  }
  return '<div class="ed-field"><label>' + label + '</label><input class="ed-input" value="' + v + '" oninput="scSet(\'' + path + '\', this.value)"></div>';
}
function edItem(title, body, open) {
  return '<details class="ed-item"' + (open ? ' open' : '') + '><summary>' + scEsc(title) + '</summary><div class="ed-body">' + body + '</div></details>';
}
function scBtn(label, action, cls) {
  return '<button class="ed-btn ' + (cls || '') + '" onclick="' + action + '">' + label + '</button>';
}
function loadSiteContent() {
  return _loadSiteContent.apply(this, arguments);
}
function _loadSiteContent() {
  _loadSiteContent = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee10() {
    var res, data, _t10;
    return _regenerator().w(function (_context10) {
      while (1) switch (_context10.p = _context10.n) {
        case 0:
          _context10.p = 0;
          _context10.n = 1;
          return fetch(API.siteContent, {
            credentials: 'include',
            cache: 'no-store'
          });
        case 1:
          res = _context10.v;
          _context10.n = 2;
          return parseJson(res);
        case 2:
          data = _context10.v;
          if (data.success) {
            siteContentEditor = data.content || {};
            document.getElementById('contentStatus').textContent = '可编辑';
            renderContentEditor();
          } else {
            document.getElementById('contentEditor').innerHTML = '<div class="empty-state">内容加载失败</div>';
          }
          _context10.n = 4;
          break;
        case 3:
          _context10.p = 3;
          _t10 = _context10.v;
          showNetError(_t10);
          document.getElementById('contentEditor').innerHTML = '<div class="empty-state">内容加载失败</div>';
        case 4:
          return _context10.a(2);
      }
    }, _callee10, null, [[0, 3]]);
  }));
  return _loadSiteContent.apply(this, arguments);
}
function switchContentTab(tab) {
  activeContentTab = tab;
  document.querySelectorAll('.content-tab').forEach(function (b) {
    return b.classList.toggle('active', b.dataset.contentTab === tab);
  });
  renderContentEditor();
}
function renderContentEditor() {
  var box = document.getElementById('contentEditor');
  if (!siteContentEditor) {
    box.innerHTML = '<div class="empty-state">加载中...</div>';
    return;
  }
  var html = '';
  if (activeContentTab === 'home') html = editorHome();else if (activeContentTab === 'about') html = editorAbout();else if (activeContentTab === 'characters') html = editorCharacters();else if (activeContentTab === 'resources') html = editorResources();else if (activeContentTab === 'series') html = editorSeries();
  box.innerHTML = html;
  var state = document.getElementById('contentSaveState');
  if (state && !state.textContent) state.textContent = '';
}
function editorHome() {
  var h = siteContentEditor.home || (siteContentEditor.home = {});
  return edItem('首页文本', '' + edField('主标题', 'home.title', h.title) + edField('副标题', 'home.subtitle', h.subtitle) + '<div class="ed-hint">介绍文字支持简单 HTML，例如 &lt;strong&gt;木头&lt;/strong&gt;。</div>' + edField('介绍正文', 'home.descriptionHtml', h.descriptionHtml, 'textarea', 6), true);
}
function editorAbout() {
  var a = siteContentEditor.about || (siteContentEditor.about = {});
  var site = a.site || (a.site = {});
  var au = a.author || (a.author = {});
  var html = '';
  var phtml = (site.paragraphs || []).map(function (p, i) {
    return '<div class="ed-field"><label>段落 ' + (i + 1) + '</label>' + '<textarea class="ed-textarea" rows="3" oninput="scSet(\'about.site.paragraphs.' + i + '\', this.value)">' + scEsc(p) + '</textarea>' + '<div class="ed-actions">' + scBtn('删除本段', 'scRemove(\'about.site.paragraphs\',' + i + ')', 'warn') + '</div></div>';
  }).join('');
  html += edItem('关于本网站', edField('标题', 'about.site.title', site.title) + '<div class="ed-hint">段落支持简单 HTML。</div>' + phtml + '<div class="ed-actions">' + scBtn('+ 添加段落', 'scAdd(\'about.site.paragraphs\',\'\')', 'primary') + '</div>');
  var cardHtml = (au.cards || []).map(function (c, i) {
    var base = 'about.author.cards.' + i + '.';
    if (c.type === 'team') {
      return edItem('团队卡片 · ' + (c.title || ''), edField('标题', base + 'title', c.title));
    }
    return edItem('卡片 · ' + (c.title || ''), '' + edField('标题', base + 'title', c.title) + edField('显示文字（支持 HTML）', base + 'textHtml', c.textHtml, 'textarea', 3) + edField('点击复制的值（留空则不复制）', base + 'copyValue', c.copyValue) + edField('链接地址（可选）', base + 'href', c.href) + edField('链接打开方式（如 _blank）', base + 'target', c.target) + '<div class="ed-actions">' + scBtn('删除卡片', 'scRemove(\'about.author.cards\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += edItem('作者信息卡片', '' + edField('区块标题', 'about.author.title', au.title) + edField('作者介绍', 'about.author.intro', au.intro) + '<div class="ed-hint">团队卡片由下方「开发团队与贡献者」自动生成。</div>' + cardHtml + '<div class="ed-actions">' + scBtn('+ 添加普通卡片', 'scAddCard()', 'primary') + '</div>');
  var teamHtml = (au.team || []).map(function (p, i) {
    var base = 'about.author.team.' + i + '.';
    return edItem((p.name || '未命名') + ' · ' + (p.group || ''), '' + '<div class="ed-row">' + edField('分组', base + 'group', p.group) + edField('姓名', base + 'name', p.name) + '</div>' + '<div class="ed-row">' + edField('职位 / 身份', base + 'role', p.role) + edField('B站 / 链接', base + 'link', p.link) + '</div>' + edField('贡献说明', base + 'desc', p.desc) + '<div class="ed-actions">' + scBtn('删除此人', 'scRemove(\'about.author.team\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += edItem('开发团队与贡献者（' + (au.team || []).length + ' 人）', teamHtml + '<div class="ed-actions">' + scBtn('+ 添加人员', 'scAddTeam()', 'primary') + '</div>');
  html += edItem('兴趣标签与赞赏按钮', '' + '<div class="ed-field"><label>兴趣标签（用英文逗号分隔）</label><input class="ed-input" value="' + scEsc((au.interests || []).join(',')) + '" oninput="scSetInterests(this.value)"></div>' + edField('赞赏按钮文字', 'about.author.sponsorButton', au.sponsorButton));
  var blockHtml = (au.sponsorBlocks || []).map(function (b, i) {
    var base = 'about.author.sponsorBlocks.' + i + '.';
    var inner = '<div class="ed-row"><div class="ed-field"><label>类型</label><select class="ed-input" onchange="scSet(\'' + base + 'type\', this.value);renderContentEditor()">' + '<option value="text"' + (b.type !== 'image' ? ' selected' : '') + '>文字</option>' + '<option value="image"' + (b.type === 'image' ? ' selected' : '') + '>图片</option></select></div>';
    if (b.type === 'image') {
      inner += '<div class="ed-field"><label>图片地址</label><div class="ed-upload-row">' + '<input class="ed-input" value="' + scEsc(b.src) + '" oninput="scSet(\'' + base + 'src\', this.value)">' + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUpload(this,\'' + base + 'src\')"></label>' + (b.src ? '<img class="ed-thumb" src="' + scEsc(b.src) + '" alt="">' : '') + '</div></div>' + edField('图片说明（alt）', base + 'alt', b.alt);
    } else {
      inner += '<div class="ed-field"><label>文字样式</label><select class="ed-input" onchange="scSet(\'' + base + 'className\', this.value)">' + ['cute-text', 'email-text', 'sponsor-disclaimer', ''].map(function (v) {
        return '<option value="' + v + '"' + ((b.className || '') === v ? ' selected' : '') + '>' + (v || '普通文字') + '</option>';
      }).join('') + '</select></div>' + edField('文字内容（支持 HTML）', base + 'html', b.html, 'textarea', 3);
    }
    inner += '<div class="ed-actions">' + scBtn('上移', 'scMove(\'about.author.sponsorBlocks\',' + i + ',-1)') + scBtn('下移', 'scMove(\'about.author.sponsorBlocks\',' + i + ',1)') + scBtn('删除', 'scRemove(\'about.author.sponsorBlocks\',' + i + ')', 'warn') + '</div>';
    return edItem((b.type === 'image' ? '图片' : '文字') + ' · ' + (b.html ? b.html.replace(/<[^>]+>/g, '').slice(0, 16) : ''), inner);
  }).join('');
  html += edItem('赞赏作者文案（' + (au.sponsorBlocks || []).length + ' 块）', blockHtml + '<div class="ed-actions">' + scBtn('+ 文字块', 'scAddSponsorBlock(\'text\')', 'primary') + scBtn('+ 图片块', 'scAddSponsorBlock(\'image\')', 'primary') + '</div>');
  return html;
}
function editorCharacters() {
  var d = siteContentEditor.characters || (siteContentEditor.characters = {});
  var html = edItem('页面标题与数据', '' + edField('标题', 'characters.title', d.title) + '<div class="ed-field"><label>角色档案数据</label>' + '<div class="ed-actions">' + scBtn('载入完整角色档案（194 位）', 'scLoadArchiveChars()', 'warn') + '</div>' + '<p class="ed-hint">页面默认读取 /xiaoheiwo/data/characters-archive.json 的 194 位档案。这里保存后页面会改用后台数据（条目数不少于完整档案时才生效）；点上面的按钮可把完整档案载入到编辑器再修改。</p>' + '</div>');
  html += (d.items || []).map(function (it, i) {
    var base = 'characters.items.' + i + '.';
    return edItem((it.name || '未命名角色') + (it.race ? ' · ' + it.race : ''), '' + '<div class="ed-field"><label>头像</label><div class="ed-upload-row">' + '<input class="ed-input" value="' + scEsc(it.avatar) + '" oninput="scSet(\'' + base + 'avatar\', this.value)">' + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUpload(this,\'' + base + 'avatar\')"></label>' + (it.avatar ? '<img class="ed-thumb" src="' + scEsc(it.avatar) + '" alt="">' : '') + '</div></div>' + '<div class="ed-row">' + edField('名字', base + 'name', it.name) + edField('别称', base + 'alias', it.alias) + '</div>' + '<div class="ed-row">' + edField('种族', base + 'race', it.race) + edField('年龄', base + 'age', it.age) + '</div>' + '<div class="ed-row">' + edField('身高', base + 'height', it.height) + edField('配音', base + 'cv', it.cv) + '</div>' + '<div class="ed-field"><label>登场作品（英文逗号分隔，如：TV 动画,电影 1）</label><input class="ed-input" value="' + scEsc((it.works || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'works\', this.value)"></div>' + '<div class="ed-field"><label>分区（英文逗号分隔：tv, 电影1, 电影2, 蓝溪镇）</label><input class="ed-input" value="' + scEsc((it.cat || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'cat\', this.value)"></div>' + '<div class="ed-field"><label>能力标签（英文逗号分隔）</label><input class="ed-input" value="' + scEsc((it.abilities || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'abilities\', this.value)"></div>' + edField('角色简介', base + 'desc', it.desc, 'textarea', 4) + edField('设定手记', base + 'note', it.note, 'textarea', 3) + edField('资料来源', base + 'credit', it.credit) + '<div class="ed-field"><label>立绘（点缩略图可删除，可传多张）</label>' + '<div class="ed-upload-row" style="flex-wrap:wrap;gap:8px;margin-bottom:8px;">' + (it.images || []).map(function (u, ii) {
      return '<img class="ed-thumb" src="' + scEsc(u) + '" alt="" title="点击删除" style="cursor:pointer" onclick="scRemoveCharImage(' + i + ',' + ii + ')">';
    }).join('') + '<label class="ed-btn">+ 上传立绘<input type="file" accept="image/*" style="display:none" onchange="scUploadCharImage(this,' + i + ')"></label>' + '</div>' + '<input class="ed-input" value="' + scEsc((it.images || []).join(',')) + '" placeholder="也可手动填写文件名或图片地址，英文逗号分隔" oninput="scSetCharList(' + i + ', \'images\', this.value)"></div>' + '<div class="ed-actions">' + scBtn('删除角色', 'scRemove(\'characters.items\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加角色', 'scAddCharacter()', 'primary') + '</div>';
  return html;
}
function resourceSrc(u) {
  var v = String(u == null ? '' : u);
  if (!v) return '';
  return /^(https?:)?\/\//.test(v) || v.charAt(0) === '/' ? v : '/xiaoheiwo/images/resources/' + v;
}
function editorResources() {
  var d = siteContentEditor.resources || (siteContentEditor.resources = {});
  var html = edItem('页面标题与说明', '' + edField('标题', 'resources.title', d.title) + edField('简介', 'resources.intro', d.intro, 'textarea', 3) + edField('版权声明', 'resources.declare', d.declare, 'textarea', 3) + '<div class="ed-actions">' + scBtn('载入内置资源（62 张）', 'scLoadArchiveResources()', 'warn') + '</div>' + '<p class="ed-hint">页面默认读取 /xiaoheiwo/data/resources.json。点上面按钮可把内置的 62 张海报与立绘载入编辑器，改完保存后页面改用后台数据。</p>', true);
  html += (d.groups || []).map(function (g, gi) {
    var base = 'resources.groups.' + gi + '.';
    var inner = '<div class="ed-row">' + edField('分区 ID（英文，勿重复）', base + 'id', g.id) + edField('分区名称', base + 'title', g.title) + '</div>';
    inner += edField('分区说明', base + 'desc', g.desc);
    inner += (g.items || []).map(function (it, ii) {
      var ib = base + 'items.' + ii + '.';
      return edItem(ii + 1 + '. ' + (it.title || '未命名图片'), '' + '<div class="ed-field"><label>图片路径</label><div class="ed-upload-row">' + '<input class="ed-input" value="' + scEsc(it.src) + '" oninput="scSet(\'' + ib + 'src\', this.value)">' + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUploadResource(this,' + gi + ',' + ii + ')"></label>' + (it.src ? '<img class="ed-thumb" src="' + scEsc(resourceSrc(it.src)) + '" alt="">' : '') + '</div></div>' + edField('图片标题', ib + 'title', it.title) + '<div class="ed-row">' + edField('宽（px）', ib + 'w', it.w) + edField('高（px）', ib + 'h', it.h) + '</div>' + '<div class="ed-field"><label>标签（英文逗号分隔）</label><input class="ed-input" value="' + scEsc((it.tags || []).join(',')) + '" oninput="scSetResourceTags(' + gi + ',' + ii + ', this.value)"></div>' + '<div class="ed-actions">' + scBtn('上移', 'scMove(\'resources.groups.' + gi + '.items\',' + ii + ',-1)') + scBtn('下移', 'scMove(\'resources.groups.' + gi + '.items\',' + ii + ',1)') + scBtn('删除', 'scRemove(\'resources.groups.' + gi + '.items\',' + ii + ')', 'warn') + '</div>');
    }).join('');
    inner += '<div class="ed-actions">' + scBtn('+ 添加图片', 'scAddResourceItem(' + gi + ')', 'primary') + scBtn('删除分区', 'scRemove(\'resources.groups\',' + gi + ')', 'warn') + '</div>';
    return edItem('分区 · ' + (g.title || '') + '（' + (g.items || []).length + ' 张）', inner);
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加分区', 'scAddResourceGroup()', 'primary') + '</div>';
  return html;
}
function editorSeries() {
  var d = siteContentEditor.series || (siteContentEditor.series = {});
  var html = edItem('页面标题', edField('标题', 'series.title', d.title));
  html += (d.sections || []).map(function (sec, si) {
    var base = 'series.sections.' + si + '.';
    var inner = edField('分组标题', base + 'title', sec.title);
    inner += (sec.items || []).map(function (it, ii) {
      var ib = base + 'items.' + ii + '.';
      var card = '<div class="ed-row">' + edField('作品标题', ib + 'title', it.title) + edField('年份 / 徽标', ib + 'badge', it.badge) + '</div>';
      card += edField('作品简介（支持 HTML）', ib + 'descriptionHtml', it.descriptionHtml, 'textarea', 4);
      card += '<div class="ed-hint">资料项</div>' + (it.info || []).map(function (info, k) {
        return '<div class="ed-subitem"><div class="ed-row">' + '<div class="ed-field"><label>名称</label><input class="ed-input" value="' + scEsc(info.label) + '" oninput="scSet(\'' + ib + 'info.' + k + '.label\', this.value)"></div>' + '<div class="ed-field"><label>内容</label><input class="ed-input" value="' + scEsc(info.value) + '" oninput="scSet(\'' + ib + 'info.' + k + '.value\', this.value)"></div></div>' + '<div class="ed-actions">' + scBtn('删除资料项', 'scRemove(\'series.sections.' + si + '.items.' + ii + '.info\',' + k + ')', 'warn') + '</div></div>';
      }).join('') + '<div class="ed-actions">' + scBtn('+ 添加资料项', 'scAddSeriesInfo(' + si + ',' + ii + ')') + '</div>';
      card += '<div class="ed-hint">亮点</div>' + (it.highlights || []).map(function (h, k) {
        return '<div class="ed-subitem"><div class="ed-field"><label>亮点文字</label><input class="ed-input" value="' + scEsc(h.text) + '" oninput="scSet(\'' + ib + 'highlights.' + k + '.text\', this.value)"></div>' + '<div class="ed-actions">' + scBtn('删除亮点', 'scRemove(\'series.sections.' + si + '.items.' + ii + '.highlights\',' + k + ')', 'warn') + '</div></div>';
      }).join('') + '<div class="ed-actions">' + scBtn('+ 添加亮点', 'scAddSeriesHighlight(' + si + ',' + ii + ')') + '</div>';
      card += '<div class="ed-actions">' + scBtn('删除作品', 'scRemove(\'series.sections.' + si + '.items\',' + ii + ')', 'warn') + '</div>';
      return edItem(it.title || '未命名作品', card);
    }).join('');
    inner += '<div class="ed-actions">' + scBtn('+ 添加作品', 'scAddSeriesItem(' + si + ')', 'primary') + scBtn('删除分组', 'scRemove(\'series.sections\',' + si + ')', 'warn') + '</div>';
    return edItem('分组 · ' + (sec.title || ''), inner);
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加分组', 'scAddSeriesSection()', 'primary') + '</div>';
  return html;
}
function scRemove(path, index) {
  var arr = scGet(path);
  if (!Array.isArray(arr)) return;
  arr.splice(index, 1);
  markContentDirty();
  renderContentEditor();
}
function scMove(path, index, delta) {
  var arr = scGet(path);
  if (!Array.isArray(arr)) return;
  var to = index + delta;
  if (to < 0 || to >= arr.length) return;
  var tmp = arr[index];
  arr[index] = arr[to];
  arr[to] = tmp;
  markContentDirty();
  renderContentEditor();
}
function scAdd(path, value) {
  var arr = scGet(path);
  if (!Array.isArray(arr)) {
    scSet(path, []);
    arr = scGet(path);
  }
  arr.push(value);
  markContentDirty();
  renderContentEditor();
}
function scAddCard() {
  var a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.cards = a.author.cards || [];
  a.author.cards.push({
    type: 'card',
    title: '新卡片',
    textHtml: '',
    copyValue: '',
    href: '',
    target: '',
    iconSvg: ''
  });
  markContentDirty();
  renderContentEditor();
}
function scAddTeam() {
  var a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.team = a.author.team || [];
  a.author.team.push({
    group: '贡献者（排名不分先后）',
    name: '新成员',
    role: '',
    desc: '',
    link: ''
  });
  markContentDirty();
  renderContentEditor();
}
function scAddSponsorBlock(type) {
  var a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.sponsorBlocks = a.author.sponsorBlocks || [];
  if (type === 'image') a.author.sponsorBlocks.push({
    type: 'image',
    src: '',
    alt: ''
  });else a.author.sponsorBlocks.push({
    type: 'text',
    className: 'cute-text',
    html: ''
  });
  markContentDirty();
  renderContentEditor();
}
function scSetInterests(value) {
  var a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.interests = String(value).split(',').map(function (s) {
    return s.trim();
  }).filter(Boolean);
  markContentDirty();
}
function scSetAbilities(index, value) {
  scSetCharList(index, 'abilities', value);
}
function scSetCharList(index, key, value) {
  var arr = scGet('characters.items');
  if (!arr || !arr[index]) return;
  arr[index][key] = String(value).split(',').map(function (s) {
    return s.trim();
  }).filter(Boolean);
  markContentDirty();
}
function scLoadArchiveChars() {
  return _scLoadArchiveChars.apply(this, arguments);
}
function _scLoadArchiveChars() {
  _scLoadArchiveChars = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee11() {
    var res, list, d, _t11;
    return _regenerator().w(function (_context11) {
      while (1) switch (_context11.p = _context11.n) {
        case 0:
          if (confirm('用完整的 194 位角色档案覆盖当前编辑器里的角色列表？保存后才会生效。')) {
            _context11.n = 1;
            break;
          }
          return _context11.a(2);
        case 1:
          _context11.p = 1;
          _context11.n = 2;
          return fetch('/xiaoheiwo/data/characters-archive.json', {
            cache: 'no-store'
          });
        case 2:
          res = _context11.v;
          _context11.n = 3;
          return res.json();
        case 3:
          list = _context11.v;
          if (!(!Array.isArray(list) || !list.length)) {
            _context11.n = 4;
            break;
          }
          showToast('内置档案读取失败', true);
          return _context11.a(2);
        case 4:
          d = siteContentEditor.characters = siteContentEditor.characters || {};
          d.items = list;
          markContentDirty();
          renderContentEditor();
          showToast('已载入 ' + list.length + ' 位角色，记得点保存');
          _context11.n = 6;
          break;
        case 5:
          _context11.p = 5;
          _t11 = _context11.v;
          showNetError(_t11);
        case 6:
          return _context11.a(2);
      }
    }, _callee11, null, [[1, 5]]);
  }));
  return _scLoadArchiveChars.apply(this, arguments);
}
function scAddCharacter() {
  var d = siteContentEditor.characters = siteContentEditor.characters || {};
  d.items = d.items || [];
  d.items.push({
    name: '新角色',
    alias: '',
    race: '',
    age: '',
    height: '',
    cv: '',
    works: [],
    cat: [],
    abilities: [],
    desc: '',
    note: '',
    credit: '',
    avatar: '',
    images: []
  });
  markContentDirty();
  renderContentEditor();
}
function scAddResourceGroup() {
  var d = siteContentEditor.resources = siteContentEditor.resources || {};
  d.groups = d.groups || [];
  d.groups.push({
    id: 'group' + (d.groups.length + 1),
    title: '新分区',
    desc: '',
    items: []
  });
  markContentDirty();
  renderContentEditor();
}
function scAddResourceItem(gi) {
  var g = scGet('resources.groups.' + gi);
  if (!g) return;
  g.items = g.items || [];
  g.items.push({
    src: '',
    thumb: '',
    title: '新图片',
    w: 0,
    h: 0,
    tags: []
  });
  markContentDirty();
  renderContentEditor();
}
function scSetResourceTags(gi, ii, value) {
  var it = scGet('resources.groups.' + gi + '.items.' + ii);
  if (!it) return;
  it.tags = String(value).split(',').map(function (s) {
    return s.trim();
  }).filter(Boolean);
  markContentDirty();
}
function scLoadArchiveResources() {
  return _scLoadArchiveResources.apply(this, arguments);
}
function _scLoadArchiveResources() {
  _scLoadArchiveResources = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee12() {
    var res, json, d, _t12;
    return _regenerator().w(function (_context12) {
      while (1) switch (_context12.p = _context12.n) {
        case 0:
          if (confirm('用内置的 62 张海报与立绘覆盖编辑器里的资源列表？保存后才会生效。')) {
            _context12.n = 1;
            break;
          }
          return _context12.a(2);
        case 1:
          _context12.p = 1;
          _context12.n = 2;
          return fetch('/xiaoheiwo/data/resources.json', {
            cache: 'no-store'
          });
        case 2:
          res = _context12.v;
          _context12.n = 3;
          return res.json();
        case 3:
          json = _context12.v;
          if (!(!json || !Array.isArray(json.groups) || !json.groups.length)) {
            _context12.n = 4;
            break;
          }
          showToast('内置资源读取失败', true);
          return _context12.a(2);
        case 4:
          d = siteContentEditor.resources = siteContentEditor.resources || {};
          d.title = json.title;
          d.intro = json.intro;
          d.declare = json.declare;
          d.groups = json.groups;
          markContentDirty();
          renderContentEditor();
          showToast('已载入内置资源，记得点保存');
          _context12.n = 6;
          break;
        case 5:
          _context12.p = 5;
          _t12 = _context12.v;
          showNetError(_t12);
        case 6:
          return _context12.a(2);
      }
    }, _callee12, null, [[1, 5]]);
  }));
  return _scLoadArchiveResources.apply(this, arguments);
}
function scUploadResource(_x5, _x6, _x7) {
  return _scUploadResource.apply(this, arguments);
}
function _scUploadResource() {
  _scUploadResource = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee14(input, gi, ii) {
    var file, reader;
    return _regenerator().w(function (_context14) {
      while (1) switch (_context14.n) {
        case 0:
          file = input.files && input.files[0];
          if (file) {
            _context14.n = 1;
            break;
          }
          return _context14.a(2);
        case 1:
          if (/^image\//.test(file.type)) {
            _context14.n = 2;
            break;
          }
          showToast('请选择图片文件', true);
          return _context14.a(2);
        case 2:
          if (!(file.size > 5 * 1024 * 1024)) {
            _context14.n = 3;
            break;
          }
          showToast('图片不能超过 5MB', true);
          return _context14.a(2);
        case 3:
          reader = new FileReader();
          reader.onload = /*#__PURE__*/function () {
            var _ref4 = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee13(ev) {
              var res, data, it, _t13;
              return _regenerator().w(function (_context13) {
                while (1) switch (_context13.p = _context13.n) {
                  case 0:
                    showToast('正在上传图片...');
                    _context13.p = 1;
                    _context13.n = 2;
                    return fetch(API.siteUpload, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json'
                      },
                      body: JSON.stringify({
                        image: ev.target.result
                      }),
                      credentials: 'include'
                    });
                  case 2:
                    res = _context13.v;
                    _context13.n = 3;
                    return parseJson(res);
                  case 3:
                    data = _context13.v;
                    if (!(data.success && data.url)) {
                      _context13.n = 5;
                      break;
                    }
                    it = scGet('resources.groups.' + gi + '.items.' + ii);
                    if (it) {
                      _context13.n = 4;
                      break;
                    }
                    return _context13.a(2);
                  case 4:
                    it.src = data.url;
                    it.thumb = data.url;
                    markContentDirty();
                    renderContentEditor();
                    showToast('图片已上传，记得保存页面内容');
                    _context13.n = 6;
                    break;
                  case 5:
                    showToast(data.error || '上传失败', true);
                  case 6:
                    _context13.n = 8;
                    break;
                  case 7:
                    _context13.p = 7;
                    _t13 = _context13.v;
                    showNetError(_t13);
                  case 8:
                    return _context13.a(2);
                }
              }, _callee13, null, [[1, 7]]);
            }));
            return function (_x16) {
              return _ref4.apply(this, arguments);
            };
          }();
          reader.readAsDataURL(file);
        case 4:
          return _context14.a(2);
      }
    }, _callee14);
  }));
  return _scUploadResource.apply(this, arguments);
}
function scAddSeriesSection() {
  var d = siteContentEditor.series = siteContentEditor.series || {};
  d.sections = d.sections || [];
  d.sections.push({
    title: '新分组',
    iconSvg: '',
    items: []
  });
  markContentDirty();
  renderContentEditor();
}
function scAddSeriesItem(si) {
  var sec = scGet('series.sections.' + si);
  if (!sec) return;
  sec.items = sec.items || [];
  sec.items.push({
    title: '新作品',
    badge: '',
    info: [],
    descriptionHtml: '',
    highlights: []
  });
  markContentDirty();
  renderContentEditor();
}
function scAddSeriesInfo(si, ii) {
  var it = scGet('series.sections.' + si + '.items.' + ii);
  if (!it) return;
  it.info = it.info || [];
  it.info.push({
    label: '名称',
    value: ''
  });
  markContentDirty();
  renderContentEditor();
}
function scAddSeriesHighlight(si, ii) {
  var it = scGet('series.sections.' + si + '.items.' + ii);
  if (!it) return;
  it.highlights = it.highlights || [];
  it.highlights.push({
    iconSvg: '',
    text: ''
  });
  markContentDirty();
  renderContentEditor();
}
function scUploadCharImage(_x8, _x9) {
  return _scUploadCharImage.apply(this, arguments);
}
function _scUploadCharImage() {
  _scUploadCharImage = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee16(input, index) {
    var file, reader;
    return _regenerator().w(function (_context16) {
      while (1) switch (_context16.n) {
        case 0:
          file = input.files && input.files[0];
          if (file) {
            _context16.n = 1;
            break;
          }
          return _context16.a(2);
        case 1:
          if (/^image\//.test(file.type)) {
            _context16.n = 2;
            break;
          }
          showToast('请选择图片文件', true);
          return _context16.a(2);
        case 2:
          if (!(file.size > 5 * 1024 * 1024)) {
            _context16.n = 3;
            break;
          }
          showToast('图片不能超过 5MB', true);
          return _context16.a(2);
        case 3:
          reader = new FileReader();
          reader.onload = /*#__PURE__*/function () {
            var _ref5 = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee15(ev) {
              var res, data, arr, _t14;
              return _regenerator().w(function (_context15) {
                while (1) switch (_context15.p = _context15.n) {
                  case 0:
                    showToast('正在上传立绘...');
                    _context15.p = 1;
                    _context15.n = 2;
                    return fetch(API.siteUpload, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json'
                      },
                      body: JSON.stringify({
                        image: ev.target.result
                      }),
                      credentials: 'include'
                    });
                  case 2:
                    res = _context15.v;
                    _context15.n = 3;
                    return parseJson(res);
                  case 3:
                    data = _context15.v;
                    if (!(data.success && data.url)) {
                      _context15.n = 5;
                      break;
                    }
                    arr = scGet('characters.items');
                    if (!(!arr || !arr[index])) {
                      _context15.n = 4;
                      break;
                    }
                    return _context15.a(2);
                  case 4:
                    arr[index].images = arr[index].images || [];
                    arr[index].images.push(data.url);
                    markContentDirty();
                    renderContentEditor();
                    showToast('立绘已上传，记得保存页面内容');
                    _context15.n = 6;
                    break;
                  case 5:
                    showToast(data.error || '上传失败', true);
                  case 6:
                    _context15.n = 8;
                    break;
                  case 7:
                    _context15.p = 7;
                    _t14 = _context15.v;
                    showNetError(_t14);
                  case 8:
                    return _context15.a(2);
                }
              }, _callee15, null, [[1, 7]]);
            }));
            return function (_x17) {
              return _ref5.apply(this, arguments);
            };
          }();
          reader.readAsDataURL(file);
        case 4:
          return _context16.a(2);
      }
    }, _callee16);
  }));
  return _scUploadCharImage.apply(this, arguments);
}
function scRemoveCharImage(index, imgIndex) {
  var arr = scGet('characters.items');
  if (!arr || !arr[index] || !arr[index].images) return;
  arr[index].images.splice(imgIndex, 1);
  markContentDirty();
  renderContentEditor();
}
function scUpload(_x0, _x1) {
  return _scUpload.apply(this, arguments);
}
function _scUpload() {
  _scUpload = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee18(input, path) {
    var file, reader;
    return _regenerator().w(function (_context18) {
      while (1) switch (_context18.n) {
        case 0:
          file = input.files && input.files[0];
          if (file) {
            _context18.n = 1;
            break;
          }
          return _context18.a(2);
        case 1:
          if (/^image\//.test(file.type)) {
            _context18.n = 2;
            break;
          }
          showToast('请选择图片文件', true);
          return _context18.a(2);
        case 2:
          if (!(file.size > 5 * 1024 * 1024)) {
            _context18.n = 3;
            break;
          }
          showToast('图片不能超过 5MB', true);
          return _context18.a(2);
        case 3:
          reader = new FileReader();
          reader.onload = /*#__PURE__*/function () {
            var _ref6 = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee17(ev) {
              var res, data, _t15;
              return _regenerator().w(function (_context17) {
                while (1) switch (_context17.p = _context17.n) {
                  case 0:
                    markContentDirty();
                    showToast('正在上传图片...');
                    _context17.p = 1;
                    _context17.n = 2;
                    return fetch(API.siteUpload, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json'
                      },
                      body: JSON.stringify({
                        image: ev.target.result
                      }),
                      credentials: 'include'
                    });
                  case 2:
                    res = _context17.v;
                    _context17.n = 3;
                    return parseJson(res);
                  case 3:
                    data = _context17.v;
                    if (data.success && data.url) {
                      scSet(path, data.url);
                      renderContentEditor();
                      showToast('图片已上传，记得保存页面内容');
                    } else {
                      showToast(data.error || '上传失败', true);
                    }
                    _context17.n = 5;
                    break;
                  case 4:
                    _context17.p = 4;
                    _t15 = _context17.v;
                    showNetError(_t15);
                  case 5:
                    return _context17.a(2);
                }
              }, _callee17, null, [[1, 4]]);
            }));
            return function (_x18) {
              return _ref6.apply(this, arguments);
            };
          }();
          reader.readAsDataURL(file);
        case 4:
          return _context18.a(2);
      }
    }, _callee18);
  }));
  return _scUpload.apply(this, arguments);
}
function saveSiteContent() {
  return _saveSiteContent.apply(this, arguments);
}
function _saveSiteContent() {
  _saveSiteContent = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee19() {
    var btn, res, data, _t16;
    return _regenerator().w(function (_context19) {
      while (1) switch (_context19.p = _context19.n) {
        case 0:
          if (siteContentEditor) {
            _context19.n = 1;
            break;
          }
          return _context19.a(2);
        case 1:
          btn = document.getElementById('contentSaveBtn');
          btn.disabled = true;
          btn.textContent = '保存中...';
          _context19.p = 2;
          _context19.n = 3;
          return fetch(API.siteContentSave, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              content: siteContentEditor
            }),
            credentials: 'include'
          });
        case 3:
          res = _context19.v;
          _context19.n = 4;
          return parseJson(res);
        case 4:
          data = _context19.v;
          if (data.success) {
            showToast('页面内容已保存');
            document.getElementById('contentSaveState').textContent = '已保存';
          } else {
            showToast(data.error || '保存失败', true);
          }
          _context19.n = 6;
          break;
        case 5:
          _context19.p = 5;
          _t16 = _context19.v;
          showNetError(_t16);
        case 6:
          btn.disabled = false;
          btn.textContent = '保存页面内容';
        case 7:
          return _context19.a(2);
      }
    }, _callee19, null, [[2, 5]]);
  }));
  return _saveSiteContent.apply(this, arguments);
}
var announceData = [];
var annImages = [];
function formatAnnTime(ts) {
  if (!ts) return '-';
  var d = new Date(ts);
  var p = function p(n) {
    return String(n).padStart(2, '0');
  };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function loadAnnouncements() {
  return _loadAnnouncements.apply(this, arguments);
}
function _loadAnnouncements() {
  _loadAnnouncements = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee20() {
    var res, data, _t17;
    return _regenerator().w(function (_context20) {
      while (1) switch (_context20.p = _context20.n) {
        case 0:
          _context20.p = 0;
          _context20.n = 1;
          return fetch(API.announceList + '?t=' + Date.now(), {
            cache: 'no-store',
            credentials: 'include'
          });
        case 1:
          res = _context20.v;
          _context20.n = 2;
          return parseJson(res);
        case 2:
          data = _context20.v;
          if (data.success) {
            announceData = data.announcements || [];
            renderAnnouncements();
          } else {
            showToast(data.error || '公告加载失败', true);
          }
          _context20.n = 4;
          break;
        case 3:
          _context20.p = 3;
          _t17 = _context20.v;
          showNetError(_t17);
        case 4:
          return _context20.a(2);
      }
    }, _callee20, null, [[0, 3]]);
  }));
  return _loadAnnouncements.apply(this, arguments);
}
function renderAnnouncements() {
  var wrap = document.getElementById('annHistory');
  var countEl = document.getElementById('announceCount');
  if (countEl) countEl.textContent = '共 ' + announceData.length + ' 条';
  if (!announceData.length) {
    wrap.innerHTML = '<div class="empty-state">还没有发布过公告</div>';
    return;
  }
  wrap.innerHTML = announceData.map(function (a) {
    var imgs = (a.images || []).map(function (u) {
      return '<img src="' + escapeHtml(u) + '" alt="">';
    }).join('');
    return '<div class="ann-item">' + '<div class="ann-item-main">' + (a.title ? '<div class="ann-item-title">' + escapeHtml(a.title) + '</div>' : '') + (a.content ? '<div class="ann-item-text">' + escapeHtml(a.content) + '</div>' : '') + (imgs ? '<div class="ann-item-imgs">' + imgs + '</div>' : '') + '<div class="ann-item-meta">' + escapeHtml(a.author || '') + ' · ' + formatAnnTime(a.createdAt) + '</div>' + '</div>' + '<button class="btn-action btn-delete" onclick="deleteAnnouncement(\'' + a.id + '\')">删除</button>' + '</div>';
  }).join('');
}
function renderAnnImages() {
  var box = document.getElementById('annImgs');
  if (!box) return;
  box.innerHTML = annImages.map(function (u, i) {
    return '<div class="ann-img"><img src="' + escapeHtml(u) + '" alt="">' + '<button type="button" title="移除" onclick="removeAnnImage(' + i + ')">×</button></div>';
  }).join('');
}
function removeAnnImage(i) {
  annImages.splice(i, 1);
  renderAnnImages();
}
function uploadAnnImage(_x10) {
  return _uploadAnnImage.apply(this, arguments);
}
function _uploadAnnImage() {
  _uploadAnnImage = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee21(input) {
    var files, _iterator, _step, _loop, _ret, _t19;
    return _regenerator().w(function (_context22) {
      while (1) switch (_context22.p = _context22.n) {
        case 0:
          files = Array.prototype.slice.call(input.files || []);
          input.value = '';
          _iterator = _createForOfIteratorHelper(files);
          _context22.p = 1;
          _loop = /*#__PURE__*/_regenerator().m(function _loop() {
            var file, dataUrl, res, data, _t18;
            return _regenerator().w(function (_context21) {
              while (1) switch (_context21.p = _context21.n) {
                case 0:
                  file = _step.value;
                  if (!(annImages.length >= 9)) {
                    _context21.n = 1;
                    break;
                  }
                  showToast('最多 9 张图片', true);
                  return _context21.a(2, 0);
                case 1:
                  if (/^image\//.test(file.type)) {
                    _context21.n = 2;
                    break;
                  }
                  showToast('请选择图片文件', true);
                  return _context21.a(2, 1);
                case 2:
                  if (!(file.size > 5 * 1024 * 1024)) {
                    _context21.n = 3;
                    break;
                  }
                  showToast('单张图片不能超过 5MB', true);
                  return _context21.a(2, 1);
                case 3:
                  _context21.n = 4;
                  return new Promise(function (resolve, reject) {
                    var reader = new FileReader();
                    reader.onload = function () {
                      return resolve(reader.result);
                    };
                    reader.onerror = reject;
                    reader.readAsDataURL(file);
                  });
                case 4:
                  dataUrl = _context21.v;
                  showToast('正在上传图片...');
                  _context21.p = 5;
                  _context21.n = 6;
                  return fetch(API.announceUpload, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json'
                    },
                    credentials: 'include',
                    body: JSON.stringify({
                      image: dataUrl
                    })
                  });
                case 6:
                  res = _context21.v;
                  _context21.n = 7;
                  return parseJson(res);
                case 7:
                  data = _context21.v;
                  if (data.success && data.url) {
                    annImages.push(data.url);
                    renderAnnImages();
                  } else {
                    showToast(data.error || '图片上传失败', true);
                  }
                  _context21.n = 9;
                  break;
                case 8:
                  _context21.p = 8;
                  _t18 = _context21.v;
                  showNetError(_t18);
                case 9:
                  return _context21.a(2);
              }
            }, _loop, null, [[5, 8]]);
          });
          _iterator.s();
        case 2:
          if ((_step = _iterator.n()).done) {
            _context22.n = 6;
            break;
          }
          return _context22.d(_regeneratorValues(_loop()), 3);
        case 3:
          _ret = _context22.v;
          if (!(_ret === 0)) {
            _context22.n = 4;
            break;
          }
          return _context22.a(3, 6);
        case 4:
          if (!(_ret === 1)) {
            _context22.n = 5;
            break;
          }
          return _context22.a(3, 5);
        case 5:
          _context22.n = 2;
          break;
        case 6:
          _context22.n = 8;
          break;
        case 7:
          _context22.p = 7;
          _t19 = _context22.v;
          _iterator.e(_t19);
        case 8:
          _context22.p = 8;
          _iterator.f();
          return _context22.f(8);
        case 9:
          return _context22.a(2);
      }
    }, _callee21, null, [[1, 7, 8, 9]]);
  }));
  return _uploadAnnImage.apply(this, arguments);
}
function publishAnnouncement() {
  return _publishAnnouncement.apply(this, arguments);
}
function _publishAnnouncement() {
  _publishAnnouncement = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee22() {
    var title, content, btn, res, data, _t20;
    return _regenerator().w(function (_context23) {
      while (1) switch (_context23.p = _context23.n) {
        case 0:
          title = document.getElementById('annTitle').value.trim();
          content = document.getElementById('annContent').value.trim();
          if (!(!title && !content && !annImages.length)) {
            _context23.n = 1;
            break;
          }
          showToast('请填写公告内容或上传图片', true);
          return _context23.a(2);
        case 1:
          btn = document.getElementById('annPublishBtn');
          btn.disabled = true;
          btn.textContent = '发布中...';
          _context23.p = 2;
          _context23.n = 3;
          return fetch(API.announceCreate, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              title: title,
              content: content,
              images: annImages
            })
          });
        case 3:
          res = _context23.v;
          _context23.n = 4;
          return parseJson(res);
        case 4:
          data = _context23.v;
          if (data.success) {
            showToast('公告已发布，正在全站推送');
            document.getElementById('annTitle').value = '';
            document.getElementById('annContent').value = '';
            annImages = [];
            renderAnnImages();
            loadAnnouncements();
          } else {
            showToast(data.error || '发布失败', true);
          }
          _context23.n = 6;
          break;
        case 5:
          _context23.p = 5;
          _t20 = _context23.v;
          showNetError(_t20);
        case 6:
          btn.disabled = false;
          btn.textContent = '发布公告';
        case 7:
          return _context23.a(2);
      }
    }, _callee22, null, [[2, 5]]);
  }));
  return _publishAnnouncement.apply(this, arguments);
}
function deleteAnnouncement(_x11) {
  return _deleteAnnouncement.apply(this, arguments);
}
function _deleteAnnouncement() {
  _deleteAnnouncement = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee23(id) {
    var res, data, _t21;
    return _regenerator().w(function (_context24) {
      while (1) switch (_context24.p = _context24.n) {
        case 0:
          if (confirm('确定删除这条公告？删除后用户不会再看到它')) {
            _context24.n = 1;
            break;
          }
          return _context24.a(2);
        case 1:
          _context24.p = 1;
          _context24.n = 2;
          return fetch(API.announceDelete + encodeURIComponent(id), {
            method: 'DELETE',
            credentials: 'include'
          });
        case 2:
          res = _context24.v;
          _context24.n = 3;
          return parseJson(res);
        case 3:
          data = _context24.v;
          if (data.success) {
            showToast('公告已删除');
            loadAnnouncements();
          } else {
            showToast(data.error || '删除失败', true);
          }
          _context24.n = 5;
          break;
        case 4:
          _context24.p = 4;
          _t21 = _context24.v;
          showNetError(_t21);
        case 5:
          return _context24.a(2);
      }
    }, _callee23, null, [[1, 4]]);
  }));
  return _deleteAnnouncement.apply(this, arguments);
}
var qqGroups = [];
var qqAvatar = '';
var qqEditingNumber = '';
function renderQQAvatar() {
  var box = document.getElementById('qqAvatarBox');
  if (!box) return;
  box.innerHTML = qqAvatar ? '<div class="ann-img"><img src="' + escapeHtml(qqAvatar) + '" alt="">' + '<button type="button" title="移除" onclick="removeQQAvatar()">×</button></div>' : '';
}
function removeQQAvatar() {
  qqAvatar = '';
  renderQQAvatar();
}
function loadQQGroups() {
  return _loadQQGroups.apply(this, arguments);
}
function _loadQQGroups() {
  _loadQQGroups = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee24() {
    var res, data, _t22;
    return _regenerator().w(function (_context25) {
      while (1) switch (_context25.p = _context25.n) {
        case 0:
          _context25.p = 0;
          _context25.n = 1;
          return fetch(API.qqGroups + '?t=' + Date.now(), {
            cache: 'no-store',
            credentials: 'include'
          });
        case 1:
          res = _context25.v;
          _context25.n = 2;
          return parseJson(res);
        case 2:
          data = _context25.v;
          if (data.success) {
            qqGroups = data.groups || [];
            renderQQGroups();
          } else {
            showToast(data.error || '群名片加载失败', true);
          }
          _context25.n = 4;
          break;
        case 3:
          _context25.p = 3;
          _t22 = _context25.v;
          showNetError(_t22);
        case 4:
          return _context25.a(2);
      }
    }, _callee24, null, [[0, 3]]);
  }));
  return _loadQQGroups.apply(this, arguments);
}
function renderQQGroups() {
  var wrap = document.getElementById('qqGroupList');
  var countEl = document.getElementById('qqGroupCount');
  if (countEl) countEl.textContent = '共 ' + qqGroups.length + ' 个';
  if (!wrap) return;
  if (!qqGroups.length) {
    wrap.innerHTML = '<div class="empty-state">还没有登记群名片</div>';
    return;
  }
  wrap.innerHTML = qqGroups.map(function (g) {
    var avatar = g.avatar ? '<img class="qq-item-avatar" src="' + escapeHtml(g.avatar) + '" alt="">' : '<span class="qq-item-avatar"></span>';
    var tags = (g.tags || []).map(function (t) {
      return '<span class="qq-item-tag">' + escapeHtml(t) + '</span>';
    }).join('');
    var state = (g.enabled !== false ? '生效中' : '已停用') + (g.verified !== false ? ' · 认证' : '') + (g.shareUrl ? ' · 已配分享链接' : '');
    return '<div class="ann-item">' + avatar + '<div class="ann-item-main">' + '<div class="ann-item-title">' + escapeHtml(g.name || 'QQ群 ' + g.number) + '<span style="color:#22A06B;font-weight:400;font-size:0.8rem;margin-left:8px;">QQ ' + escapeHtml(g.number) + '</span></div>' + (g.desc ? '<div class="ann-item-text">' + escapeHtml(g.desc) + '</div>' : '') + (tags ? '<div class="qq-item-tags">' + tags + '</div>' : '') + '<div class="qq-item-state">' + escapeHtml(state) + '</div>' + '</div>' + '<button class="btn-action" onclick="editQQGroup(\'' + escapeHtml(g.number) + '\')">编辑</button>' + '<button class="btn-action btn-delete" onclick="deleteQQGroup(\'' + escapeHtml(g.number) + '\')">删除</button>' + '</div>';
  }).join('');
}
function editQQGroup(number) {
  var g = qqGroups.find(function (x) {
    return String(x.number) === String(number);
  });
  if (!g) return;
  qqEditingNumber = g.number;
  document.getElementById('qqGroupFormTitle').textContent = '编辑群名片：' + (g.name || g.number);
  document.getElementById('qqNumber').value = g.number;
  document.getElementById('qqName').value = g.name || '';
  document.getElementById('qqTags').value = (g.tags || []).join(', ');
  document.getElementById('qqDesc').value = g.desc || '';
  document.getElementById('qqShareUrl').value = g.shareUrl || '';
  document.getElementById('qqVerified').checked = g.verified !== false;
  document.getElementById('qqEnabled').checked = g.enabled !== false;
  qqAvatar = g.avatar || '';
  renderQQAvatar();
  document.getElementById('qqNumber').focus();
}
function resetQQForm() {
  qqEditingNumber = '';
  document.getElementById('qqGroupFormTitle').textContent = '添加群名片';
  document.getElementById('qqNumber').value = '';
  document.getElementById('qqName').value = '';
  document.getElementById('qqTags').value = '';
  document.getElementById('qqDesc').value = '';
  document.getElementById('qqShareUrl').value = '';
  document.getElementById('qqVerified').checked = true;
  document.getElementById('qqEnabled').checked = true;
  qqAvatar = '';
  renderQQAvatar();
}
function uploadQQAvatar(_x12) {
  return _uploadQQAvatar.apply(this, arguments);
}
function _uploadQQAvatar() {
  _uploadQQAvatar = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee25(input) {
    var file, dataUrl, res, data, _t23;
    return _regenerator().w(function (_context26) {
      while (1) switch (_context26.p = _context26.n) {
        case 0:
          file = (input.files || [])[0];
          input.value = '';
          if (file) {
            _context26.n = 1;
            break;
          }
          return _context26.a(2);
        case 1:
          if (/^image\//.test(file.type)) {
            _context26.n = 2;
            break;
          }
          showToast('请选择图片文件', true);
          return _context26.a(2);
        case 2:
          if (!(file.size > 5 * 1024 * 1024)) {
            _context26.n = 3;
            break;
          }
          showToast('图片不能超过 5MB', true);
          return _context26.a(2);
        case 3:
          _context26.n = 4;
          return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () {
              return resolve(reader.result);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        case 4:
          dataUrl = _context26.v;
          showToast('正在上传头像...');
          _context26.p = 5;
          _context26.n = 6;
          return fetch(API.siteUpload, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              image: dataUrl
            })
          });
        case 6:
          res = _context26.v;
          _context26.n = 7;
          return parseJson(res);
        case 7:
          data = _context26.v;
          if (data.success && data.url) {
            qqAvatar = data.url;
            renderQQAvatar();
            showToast('头像已上传');
          } else {
            showToast(data.error || '头像上传失败', true);
          }
          _context26.n = 9;
          break;
        case 8:
          _context26.p = 8;
          _t23 = _context26.v;
          showNetError(_t23);
        case 9:
          return _context26.a(2);
      }
    }, _callee25, null, [[5, 8]]);
  }));
  return _uploadQQAvatar.apply(this, arguments);
}
function persistQQGroups(_x13, _x14) {
  return _persistQQGroups.apply(this, arguments);
}
function _persistQQGroups() {
  _persistQQGroups = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee26(list, okMsg) {
    var res, data;
    return _regenerator().w(function (_context27) {
      while (1) switch (_context27.n) {
        case 0:
          _context27.n = 1;
          return fetch(API.qqGroupsSave, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              groups: list
            })
          });
        case 1:
          res = _context27.v;
          _context27.n = 2;
          return parseJson(res);
        case 2:
          data = _context27.v;
          if (data.success) {
            _context27.n = 3;
            break;
          }
          showToast(data.error || '保存失败', true);
          return _context27.a(2, false);
        case 3:
          qqGroups = data.groups || list;
          renderQQGroups();
          if (okMsg) showToast(okMsg);
          return _context27.a(2, true);
      }
    }, _callee26);
  }));
  return _persistQQGroups.apply(this, arguments);
}
function saveQQGroup() {
  return _saveQQGroup.apply(this, arguments);
}
function _saveQQGroup() {
  _saveQQGroup = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee27() {
    var number, name, tags, desc, shareUrl, verified, enabled, btn, item, list, idx, ok;
    return _regenerator().w(function (_context28) {
      while (1) switch (_context28.n) {
        case 0:
          number = document.getElementById('qqNumber').value.replace(/\D/g, '');
          if (/^\d{5,12}$/.test(number)) {
            _context28.n = 1;
            break;
          }
          showToast('群号需为 5-12 位数字', true);
          return _context28.a(2);
        case 1:
          name = document.getElementById('qqName').value.trim();
          tags = document.getElementById('qqTags').value.split(/[,，\s]+/).filter(Boolean).slice(0, 4);
          desc = document.getElementById('qqDesc').value.trim();
          shareUrl = document.getElementById('qqShareUrl').value.trim();
          verified = document.getElementById('qqVerified').checked;
          enabled = document.getElementById('qqEnabled').checked;
          if (!(shareUrl && !/^https?:\/\//i.test(shareUrl))) {
            _context28.n = 2;
            break;
          }
          showToast('分享链接需以 http(s):// 开头', true);
          return _context28.a(2);
        case 2:
          btn = document.getElementById('qqSaveBtn');
          btn.disabled = true;
          btn.textContent = '保存中...';
          item = {
            number: number,
            name: name,
            avatar: qqAvatar,
            tags: tags,
            desc: desc,
            shareUrl: shareUrl,
            verified: verified,
            enabled: enabled,
            createdAt: Date.now()
          };
          list = qqGroups.slice();
          idx = list.findIndex(function (g) {
            return String(g.number) === String(qqEditingNumber || number);
          });
          if (!(idx >= 0)) {
            _context28.n = 3;
            break;
          }
          item.createdAt = list[idx].createdAt || item.createdAt;
          list[idx] = item;
          _context28.n = 5;
          break;
        case 3:
          if (!list.some(function (g) {
            return String(g.number) === number;
          })) {
            _context28.n = 4;
            break;
          }
          showToast('该群号已登记，请直接编辑', true);
          btn.disabled = false;
          btn.textContent = '保存群名片';
          return _context28.a(2);
        case 4:
          list.push(item);
        case 5:
          _context28.n = 6;
          return persistQQGroups(list, '群名片已保存，聊天室/论坛立即生效');
        case 6:
          ok = _context28.v;
          btn.disabled = false;
          btn.textContent = '保存群名片';
          if (ok) resetQQForm();
        case 7:
          return _context28.a(2);
      }
    }, _callee27);
  }));
  return _saveQQGroup.apply(this, arguments);
}
function deleteQQGroup(_x15) {
  return _deleteQQGroup.apply(this, arguments);
}
function _deleteQQGroup() {
  _deleteQQGroup = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee28(number) {
    var g, list, ok;
    return _regenerator().w(function (_context29) {
      while (1) switch (_context29.n) {
        case 0:
          g = qqGroups.find(function (x) {
            return String(x.number) === String(number);
          });
          if (confirm('确定删除群名片「' + (g && g.name || number) + '」？删除后正文里的该群号不再显示卡片')) {
            _context29.n = 1;
            break;
          }
          return _context29.a(2);
        case 1:
          list = qqGroups.filter(function (x) {
            return String(x.number) !== String(number);
          });
          _context29.n = 2;
          return persistQQGroups(list, '群名片已删除');
        case 2:
          ok = _context29.v;
          if (ok && String(qqEditingNumber) === String(number)) resetQQForm();
        case 3:
          return _context29.a(2);
      }
    }, _callee28);
  }));
  return _deleteQQGroup.apply(this, arguments);
}
/* ===== 恶搞页面（funnyboon）===== */
var prankFileContent = '';
var prankFileName = '';
function onPrankFileChange(input) {
  var file = input.files && input.files[0];
  var info = document.getElementById('prankFileInfo');
  prankFileContent = '';
  prankFileName = '';
  if (!file) {
    if (info) info.textContent = '';
    return;
  }
  if (!/\.(html?|HTML?)$/.test(file.name)) {
    showToast('请选择 .html 或 .htm 文件', true);
    input.value = '';
    if (info) info.textContent = '';
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    showToast('HTML 文件不能超过 2MB', true);
    input.value = '';
    if (info) info.textContent = '';
    return;
  }
  var reader = new FileReader();
  reader.onload = function (ev) {
    prankFileContent = String(ev.target.result || '');
    prankFileName = file.name;
    if (info) info.textContent = '已选择：' + file.name + '（' + (file.size / 1024).toFixed(1) + ' KB）';
  };
  reader.onerror = function () {
    showToast('读取文件失败', true);
  };
  reader.readAsText(file, 'utf-8');
}
function renderPrankStatus(data) {
  var badge = document.getElementById('prankStatusBadge');
  var stateText = document.getElementById('prankStateText');
  var cfg = data && data.config || {};
  if (cfg.enabled) {
    var levelNames = {
      1: '主站',
      2: '主站 + 除聊天室/论坛外的分站',
      3: '小黑窝域名下所有页面'
    };
    if (badge) badge.textContent = '运行中 · 级别 ' + (cfg.level || 1);
    if (stateText) {
      stateText.textContent = '当前已启用：' + (levelNames[cfg.level] || '级别 ' + cfg.level) + ' · ' + (cfg.originalName || '恶搞页') + (cfg.updatedAt ? ' · ' + new Date(cfg.updatedAt).toLocaleString() : '');
    }
    var sel = document.getElementById('prankLevel');
    if (sel && cfg.level) sel.value = String(cfg.level);
  } else {
    if (badge) badge.textContent = cfg.hasHtml ? '已停止（已上传 HTML）' : '未启用';
    if (stateText) {
      stateText.textContent = cfg.hasHtml ? '当前未启用；已上传：' + (cfg.originalName || '恶搞页') + '，选择级别后可再次应用' : '当前未启用，请上传恶搞 HTML';
    }
  }
  var disableBtn = document.getElementById('prankDisableBtn');
  if (disableBtn) disableBtn.disabled = !cfg.enabled;
}
function loadPrankStatus() {
  return _loadPrankStatus.apply(this, arguments);
}
function _loadPrankStatus() {
  _loadPrankStatus = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee29() {
    var res, data, _t24;
    return _regenerator().w(function (_context30) {
      while (1) switch (_context30.p = _context30.n) {
        case 0:
          _context30.p = 0;
          _context30.n = 1;
          return fetch(API.prankStatus, {
            credentials: 'include'
          });
        case 1:
          res = _context30.v;
          _context30.n = 2;
          return parseJson(res);
        case 2:
          data = _context30.v;
          if (data.success) renderPrankStatus(data);else showToast(data.error || '恶搞状态加载失败', true);
          _context30.n = 4;
          break;
        case 3:
          _context30.p = 3;
          _t24 = _context30.v;
          showNetError(_t24);
        case 4:
          return _context30.a(2);
      }
    }, _callee29, null, [[0, 3]]);
  }));
  return _loadPrankStatus.apply(this, arguments);
}
function uploadAndApplyPrank() {
  return _uploadAndApplyPrank.apply(this, arguments);
}
function _uploadAndApplyPrank() {
  _uploadAndApplyPrank = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee30() {
    var level, btn, upRes, upData, apRes, apData, _t25;
    return _regenerator().w(function (_context31) {
      while (1) switch (_context31.p = _context31.n) {
        case 0:
          if (prankFileContent) {
            _context31.n = 1;
            break;
          }
          showToast('请先选择要上传的 HTML 文件', true);
          return _context31.a(2);
        case 1:
          level = parseInt(document.getElementById('prankLevel').value, 10) || 1;
          btn = document.getElementById('prankApplyBtn');
          btn.disabled = true;
          btn.textContent = '上传中...';
          _context31.p = 2;
          _context31.n = 3;
          return fetch(API.prankUpload, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              html: prankFileContent,
              filename: prankFileName
            })
          });
        case 3:
          upRes = _context31.v;
          _context31.n = 4;
          return parseJson(upRes);
        case 4:
          upData = _context31.v;
          if (upData.success) {
            _context31.n = 5;
            break;
          }
          showToast(upData.error || '上传失败', true);
          return _context31.a(2);
        case 5:
          btn.textContent = '应用中...';
          _context31.n = 6;
          return fetch(API.prankApply, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              level: level
            })
          });
        case 6:
          apRes = _context31.v;
          _context31.n = 7;
          return parseJson(apRes);
        case 7:
          apData = _context31.v;
          if (apData.success) {
            _context31.n = 8;
            break;
          }
          showToast(apData.error || '应用失败', true);
          return _context31.a(2);
        case 8:
          showToast('已应用，页面立即生效');
          loadPrankStatus();
          _context31.n = 10;
          break;
        case 9:
          _context31.p = 9;
          _t25 = _context31.v;
          showNetError(_t25);
        case 10:
          _context31.p = 10;
          btn.disabled = false;
          btn.textContent = '上传并应用';
          return _context31.f(10);
        case 11:
          return _context31.a(2);
      }
    }, _callee30, null, [[2, 9, 10, 11]]);
  }));
  return _uploadAndApplyPrank.apply(this, arguments);
}
function disablePrank() {
  return _disablePrank.apply(this, arguments);
}
function _disablePrank() {
  _disablePrank = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee31() {
    var btn, res, data, _t26;
    return _regenerator().w(function (_context32) {
      while (1) switch (_context32.p = _context32.n) {
        case 0:
          if (confirm('确定停止恶搞？所有页面将立刻恢复正常')) {
            _context32.n = 1;
            break;
          }
          return _context32.a(2);
        case 1:
          btn = document.getElementById('prankDisableBtn');
          btn.disabled = true;
          _context32.p = 2;
          _context32.n = 3;
          return fetch(API.prankDisable, {
            method: 'POST',
            credentials: 'include'
          });
        case 3:
          res = _context32.v;
          _context32.n = 4;
          return parseJson(res);
        case 4:
          data = _context32.v;
          if (data.success) {
            showToast(data.message || '已停止恶搞');
            loadPrankStatus();
          } else {
            showToast(data.error || '停止失败', true);
            btn.disabled = false;
          }
          _context32.n = 6;
          break;
        case 5:
          _context32.p = 5;
          _t26 = _context32.v;
          showNetError(_t26);
          btn.disabled = false;
        case 6:
          return _context32.a(2);
      }
    }, _callee31, null, [[2, 5]]);
  }));
  return _disablePrank.apply(this, arguments);
}
checkAdmin();