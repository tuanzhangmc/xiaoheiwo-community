/* 管理后台 · 页面主脚本（现代版 */

const API = {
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
  prankDisable: '/api/yaoLing/admin/prank/disable',
};
let currentUser = null;
let sitesData = [];
let usersData = [];
let usersShown = 40;
let userSearch = '';
let editingSiteId = null;
let deletingSiteId = null;
let pwdTargetUser = null;
let deletingUser = null;

function showToast(msg, isError) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast show' + (isError ? ' error' : '');
  setTimeout(() => t.className = 'toast' + (isError ? ' error' : ''), 2500);
}

function showNetError(e) {
  let detail = '未知错误';
  if (e && e.name) detail = e.name + ': ' + (e.message || '');
  else if (e) detail = String(e);
  console.error('[Admin] 请求失败:', e);
  showToast('网络错误 ' + detail, true);
}

async function parseJson(res) {
  const txt = await res.text();
  try { return JSON.parse(txt); }
  catch (e) { return { success: false, error: '响应解析失败(' + res.status + '): ' + txt.replace(/\s+/g, ' ').slice(0, 80) }; }
}

function formatDate(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function checkAdmin() {
  try {
    const res = await fetch(API.adminCheck, { credentials: 'include' });
    const data = await parseJson(res);
    if (data.success && data.isAdmin) {
      currentUser = data.user;
      document.getElementById('adminUserInfo').innerHTML =
        escapeHtml(currentUser.nickname || currentUser.username) +
        ' <span class="badge-admin">管理员</span>';
      document.getElementById('denyWrap').style.display = 'none';
      document.getElementById('adminWrap').style.display = 'block';
      loadSites();
      loadUsers();
      loadSiteContent();
      loadAnnouncements();
      loadQQGroups();
      loadPrankStatus();
      return true;
    }
  } catch (e) { console.error(e); }
  document.getElementById('denyWrap').style.display = 'flex';
  return false;
}

async function loadSites() {
  try {
    const res = await fetch(API.adminSites, { credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      sitesData = data.sites || [];
      renderSites();
    } else {
      showToast('加载失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
}

function renderSites() {
  const body = document.getElementById('sitesBody');
  document.getElementById('siteCount').textContent = '共 ' + sitesData.length + ' 个站点';
  if (!sitesData.length) {
    body.innerHTML = '<tr><td colspan="7" class="empty-state">暂无合作站点</td></tr>';
    return;
  }
  body.innerHTML = sitesData.map(s => {
    const avatar = s.avatar
      ? '<img class="site-avatar" src="' + escapeHtml(s.avatar) + '" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\'"><span class="site-avatar-fallback" style="display:none">' + escapeHtml((s.name || '?').charAt(0)) + '</span>'
      : '<span class="site-avatar-fallback">' + escapeHtml((s.name || '?').charAt(0)) + '</span>';
    const typeTag = (s.ssoCompatible
      ? '<span class="tag tag-sso">SSO通道</span>'
      : '<span class="tag tag-direct">普通直连</span>')
      + (s.identityLogin ? ' <span class="tag tag-sso">站点登录</span>' : '');
    const statusTag = s.approved
      ? '<span class="tag tag-approved">已通过</span>'
      : '<span class="tag tag-pending">待审核</span>';
    return '<tr>' +
      '<td data-label="站点">' + avatar + ' <span class="site-name">' + escapeHtml(s.name) + '</span></td>' +
      '<td data-label="网址"><div class="site-url" title="' + escapeHtml(s.url) + '">' + escapeHtml(s.url) + '</div></td>' +
      '<td data-label="类型">' + typeTag + '</td>' +
      '<td data-label="状态">' + statusTag + '</td>' +
      '<td data-label="提交者" class="col-submitter">' + escapeHtml(s.submitter || '-') + '</td>' +
      '<td data-label="提交时间" class="col-time">' + formatDate(s.submittedAt) + '</td>' +
      '<td data-label="操作"><div class="row-actions">' +
        '<button class="btn-action btn-edit" onclick="openEdit(\'' + s.id + '\')">编辑</button>' +
        '<button class="btn-action btn-delete" onclick="openDelete(\'' + s.id + '\')">删除</button>' +
      '</div></td>' +
    '</tr>';
  }).join('');
}

function openEdit(siteId) {
  const s = sitesData.find(x => x.id === siteId);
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
  const s = sitesData.find(x => x.id === siteId);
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
  const sw = document.getElementById(id);
  sw.classList.toggle('on');
  updateSwitchLabel(id);
}

function setSwitch(id, on, labelId, labelText) {
  const sw = document.getElementById(id);
  if (on) sw.classList.add('on'); else sw.classList.remove('on');
  document.getElementById(labelId).textContent = labelText;
}

function updateSwitchLabel(id) {
  if (id === 'switchSso') {
    const on = document.getElementById(id).classList.contains('on');
    document.getElementById('switchSsoLabel').textContent = on ? 'SSO通道' : '普通直连';
  } else if (id === 'switchApproved') {
    const on = document.getElementById(id).classList.contains('on');
    document.getElementById('switchApprovedLabel').textContent = on ? '已通过' : '待审核';
  } else if (id === 'switchIdentity') {
    const on = document.getElementById(id).classList.contains('on');
    document.getElementById('switchIdentityLabel').textContent = on ? '已开通' : '未开通';
    document.getElementById('identityFields').style.display = on ? 'block' : 'none';
  }
}

// 随机生成共享密钥（浏览器 CSPRNG）
function genIdentitySecret() {
  const bytes = new Uint8Array(24);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  document.getElementById('editIdentitySecret').value = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function saveSite() {
  if (!editingSiteId) return;
  const name = document.getElementById('editName').value.trim();
  const url = document.getElementById('editUrl').value.trim();
  if (!name || !url) { showToast('名称和网址为必填项', true); return; }
  if (!/^https?:\/\/.+/.test(url)) { showToast('请输入有效的网址', true); return; }

  const identityLogin = document.getElementById('switchIdentity').classList.contains('on');
  const identityPrefix = document.getElementById('editIdentityPrefix').value.trim().toLowerCase();
  const identityVerifyUrl = document.getElementById('editIdentityVerifyUrl').value.trim();
  const identitySecret = document.getElementById('editIdentitySecret').value.trim();
  if (identityLogin) {
    if (!/^[a-z0-9_]{2,12}$/.test(identityPrefix)) { showToast('账号前缀只能用 2-12 位小写字母、数字或下划线', true); return; }
    if (!/^https?:\/\/.+/.test(identityVerifyUrl)) { showToast('请填写有效的站点校验接口地址', true); return; }
    if (!identitySecret) { showToast('请生成或填写共享密钥', true); return; }
  }

  const body = {
    name,
    url,
    description: document.getElementById('editDesc').value.trim(),
    avatar: document.getElementById('editAvatar').value.trim(),
    ssoCompatible: document.getElementById('switchSso').classList.contains('on'),
    approved: document.getElementById('switchApproved').classList.contains('on'),
    identityLogin,
    identityPrefix,
    identityVerifyUrl,
    identitySecret
  };

  const btn = document.getElementById('saveBtn');
  btn.disabled = true;
  btn.textContent = '保存中...';
  try {
    const res = await fetch(API.adminSites + '/' + editingSiteId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('保存成功');
      closeModal('editModal');
      loadSites();
    } else {
      showToast(data.error || '保存失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
  btn.disabled = false;
  btn.textContent = '保存修改';
}

/* 用户管理 */
async function loadUsers() {
  try {
    const res = await fetch(API.adminUsers, { credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      usersData = data.users || [];
      usersShown = 40;
      renderUsers();
    } else {
      showToast('加载失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
}

function setUserSearch(value) {
  userSearch = String(value || '').trim().toLowerCase();
  usersShown = 40;
  renderUsers();
}

function clearUserSearch() {
  const input = document.getElementById('userSearchInput');
  if (input) input.value = '';
  setUserSearch('');
}

function renderUsers() {
  const body = document.getElementById('usersBody');
  const q = userSearch;
  const matched = [];
  usersData.forEach((u, i) => {
    if (!q) { matched.push({ u, i }); return; }
    const haystack = [u.username, u.nickname, u.email, u.id].map(v => String(v || '').toLowerCase());
    if (haystack.some(v => v.includes(q))) matched.push({ u, i });
  });

  document.getElementById('userCount').textContent = q
    ? '匹配 ' + matched.length + ' / 共 ' + usersData.length
    : '共 ' + usersData.length + ' 个账号';

  if (!usersData.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-state">暂无用户</td></tr>';
    return;
  }
  if (!matched.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-state">没有匹配的账号</td></tr>';
    return;
  }
  const me = currentUser ? currentUser.username : '';
  body.innerHTML = matched.slice(0, usersShown).map(({ u, i }) => {
    const isMe = u.username === me;
    const letter = escapeHtml((u.nickname || u.username || '?').charAt(0));
    const avatar = u.avatar
      ? '<img class="user-avatar" src="' + escapeHtml(u.avatar) + '" alt="" width="32" height="32" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\'"><span class="user-avatar-fallback" style="display:none">' + letter + '</span>'
      : '<span class="user-avatar-fallback">' + letter + '</span>';
    const statusTags = (u.isAdmin ? '<span class="tag tag-admin">管理员</span>' : '') +
      (u.banned ? '<span class="tag tag-banned">已封禁</span>' : '<span class="tag tag-active">正常</span>');
    const banBtn = u.banned
      ? '<button class="btn-action btn-unban" onclick="changeUserBan(' + i + ', false)">解封</button>'
      : '<button class="btn-action btn-delete' + (isMe ? ' btn-disabled' : '') + '" onclick="changeUserBan(' + i + ', true)"' + (isMe ? ' title="不能封禁自己"' : '') + '>封禁</button>';
    const roleBtn = u.isAdmin
      ? '<button class="btn-action btn-role' + (isMe ? ' btn-disabled' : '') + '" onclick="toggleUserAdmin(' + i + ')"' + (isMe ? ' title="不能修改自己"' : '') + '>取消管理</button>'
      : '<button class="btn-action btn-role" onclick="toggleUserAdmin(' + i + ')">设管理员</button>';
    return '<tr>' +
      '<td data-label="用户">' + avatar + ' <span class="user-nick">' + escapeHtml(u.nickname || '-') + '</span><br><span class="user-username">@' + escapeHtml(u.username) + '</span></td>' +
      '<td data-label="状态">' + statusTags + '</td>' +
      '<td data-label="注册时间">' + formatDate(u.createdAt) + '</td>' +
      '<td data-label="登录次数">' + (u.loginCount || 0) + '</td>' +
      '<td data-label="最近登录">' + formatDate(u.lastLoginAt) + '</td>' +
      '<td data-label="操作"><div class="row-actions">' + banBtn + roleBtn +
        '<button class="btn-action btn-edit" onclick="openUserPwd(' + i + ')">改密码</button>' +
        '<button class="btn-action btn-delete' + (isMe ? ' btn-disabled' : '') + '" onclick="openUserDelete(' + i + ')"' + (isMe ? ' title="不能删除自己"' : '') + '>删除</button>' +
      '</div></td>' +
    '</tr>';
  }).join('');
  if (usersShown < matched.length) {
    body.innerHTML += '<tr><td colspan="6" class="load-more-cell"><button class="btn-load-more" onclick="showMoreUsers()">加载更多账号（' + usersShown + ' / ' + matched.length + '）</button></td></tr>';
  }
}

function showMoreUsers() {
  usersShown += 40;
  renderUsers();
}

function getU(i) { return usersData[i]; }

async function changeUserBan(i, ban) {
  const u = getU(i);
  if (!u) return;
  try {
    const res = await fetch(API.adminUsers + '/' + encodeURIComponent(u.username) + (ban ? '/ban' : '/unban'), {
      method: 'PUT',
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast(data.message || '操作成功');
      loadUsers();
    } else {
      showToast(data.error || '操作失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
}

async function toggleUserAdmin(i) {
  const u = getU(i);
  if (!u) return;
  try {
    const res = await fetch(API.adminUsers + '/' + encodeURIComponent(u.username) + '/admin', {
      method: 'PUT',
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast(data.message || '操作成功');
      loadUsers();
    } else {
      showToast(data.error || '操作失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
}

function openUserPwd(i) {
  const u = getU(i);
  if (!u) return;
  pwdTargetUser = u;
  document.getElementById('pwdTargetName').textContent = (u.nickname || u.username) + ' (@' + u.username + ')';
  document.getElementById('pwdNew').value = '';
  document.getElementById('pwdNew2').value = '';
  document.getElementById('pwdModal').classList.add('active');
}

async function saveUserPwd() {
  if (!pwdTargetUser) return;
  const p1 = document.getElementById('pwdNew').value;
  const p2 = document.getElementById('pwdNew2').value;
  if (!p1 || p1.length < 6) { showToast('密码至少6位', true); return; }
  if (p1 !== p2) { showToast('两次输入的密码不一致', true); return; }
  const btn = document.getElementById('pwdSaveBtn');
  btn.disabled = true;
  btn.textContent = '修改中...';
  try {
    const res = await fetch(API.adminUsers + '/' + encodeURIComponent(pwdTargetUser.username) + '/password', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: p1 }),
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('密码已重置');
      closeModal('pwdModal');
    } else {
      showToast(data.error || '修改失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
  btn.disabled = false;
  btn.textContent = '确定修改';
}

function openUserDelete(i) {
  const u = getU(i);
  if (!u) return;
  deletingUser = u;
  document.getElementById('userDeleteName').textContent = (u.nickname || u.username) + ' (@' + u.username + ')';
  document.getElementById('userDeleteModal').classList.add('active');
}

async function addUser() {
  const username = document.getElementById('newUsername').value.trim();
  const nickname = document.getElementById('newNickname').value.trim();
  const password = document.getElementById('newPassword').value;
  if (!username || username.length < 2) { showToast('账号至少2个字符', true); return; }
  if (!nickname) { showToast('请输入昵称', true); return; }
  if (!password || password.length < 6) { showToast('密码至少6位', true); return; }
  const btn = document.getElementById('addUserBtn');
  btn.disabled = true;
  btn.textContent = '添加中...';
  try {
    const res = await fetch(API.adminUsers, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, nickname, password }),
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('账号已添加');
      document.getElementById('newUsername').value = '';
      document.getElementById('newNickname').value = '';
      document.getElementById('newPassword').value = '';
      loadUsers();
    } else {
      showToast(data.error || '添加失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
  btn.disabled = false;
  btn.textContent = '添加账号';
}

document.getElementById('confirmDeleteBtn').addEventListener('click', async function() {
  if (!deletingSiteId) return;
  this.disabled = true;
  this.textContent = '删除中...';
  try {
    const res = await fetch(API.adminSites + '/' + deletingSiteId, {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('已删除');
      closeModal('deleteModal');
      loadSites();
    } else {
      showToast(data.error || '删除失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
  this.disabled = false;
  this.textContent = '确认删除';
});

document.getElementById('userConfirmDeleteBtn').addEventListener('click', async function() {
  if (!deletingUser) return;
  this.disabled = true;
  this.textContent = '删除中...';
  try {
    const res = await fetch(API.adminUsers + '/' + encodeURIComponent(deletingUser.username), {
      method: 'DELETE',
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('账号已删除');
      closeModal('userDeleteModal');
      loadUsers();
    } else {
      showToast(data.error || '删除失败', true);
    }
  } catch (e) {
    showNetError(e);
  }
  this.disabled = false;
  this.textContent = '确认删除';
});

document.querySelectorAll('.modal-overlay').forEach(m => {
  m.addEventListener('click', function(e) {
    if (e.target === this) {
      this.classList.remove('active');
      editingSiteId = null;
      deletingSiteId = null;
      pwdTargetUser = null;
      deletingUser = null;
    }
  });
});

let siteContentEditor = null;
let activeContentTab = 'home';

function scEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function scGet(path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), siteContentEditor);
}

function scSet(path, value) {
  const keys = path.split('.');
  let obj = siteContentEditor;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (obj[k] == null) obj[k] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    obj = obj[k];
  }
  obj[keys[keys.length - 1]] = value;
  markContentDirty();
}

function markContentDirty() {
  const el = document.getElementById('contentSaveState');
  if (el) el.textContent = '有未保存修改';
}

function edField(label, path, value, type, rows) {
  const v = scEsc(value);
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

async function loadSiteContent() {
  try {
    const res = await fetch(API.siteContent, { credentials: 'include', cache: 'no-store' });
    const data = await parseJson(res);
    if (data.success) {
      siteContentEditor = data.content || {};
      document.getElementById('contentStatus').textContent = '可编辑';
      renderContentEditor();
    } else {
      document.getElementById('contentEditor').innerHTML = '<div class="empty-state">内容加载失败</div>';
    }
  } catch (e) {
    showNetError(e);
    document.getElementById('contentEditor').innerHTML = '<div class="empty-state">内容加载失败</div>';
  }
}

function switchContentTab(tab) {
  activeContentTab = tab;
  document.querySelectorAll('.content-tab').forEach(b => b.classList.toggle('active', b.dataset.contentTab === tab));
  renderContentEditor();
}

function renderContentEditor() {
  const box = document.getElementById('contentEditor');
  if (!siteContentEditor) { box.innerHTML = '<div class="empty-state">加载中...</div>'; return; }
  let html = '';
  if (activeContentTab === 'home') html = editorHome();
  else if (activeContentTab === 'about') html = editorAbout();
  else if (activeContentTab === 'characters') html = editorCharacters();
  else if (activeContentTab === 'resources') html = editorResources();
  else if (activeContentTab === 'series') html = editorSeries();
  box.innerHTML = html;
  const state = document.getElementById('contentSaveState');
  if (state && !state.textContent) state.textContent = '';
}

function editorHome() {
  const h = siteContentEditor.home || (siteContentEditor.home = {});
  return edItem('首页文本', ''
    + edField('主标题', 'home.title', h.title)
    + edField('副标题', 'home.subtitle', h.subtitle)
    + '<div class="ed-hint">介绍文字支持简单 HTML，例如 &lt;strong&gt;木头&lt;/strong&gt;。</div>'
    + edField('介绍正文', 'home.descriptionHtml', h.descriptionHtml, 'textarea', 6), true);
}

function editorAbout() {
  const a = siteContentEditor.about || (siteContentEditor.about = {});
  const site = a.site || (a.site = {});
  const au = a.author || (a.author = {});
  let html = '';

  let phtml = (site.paragraphs || []).map((p, i) => '<div class="ed-field"><label>段落 ' + (i + 1) + '</label>'
    + '<textarea class="ed-textarea" rows="3" oninput="scSet(\'about.site.paragraphs.' + i + '\', this.value)">' + scEsc(p) + '</textarea>'
    + '<div class="ed-actions">' + scBtn('删除本段', 'scRemove(\'about.site.paragraphs\',' + i + ')', 'warn') + '</div></div>').join('');
  html += edItem('关于本网站', edField('标题', 'about.site.title', site.title) + '<div class="ed-hint">段落支持简单 HTML。</div>' + phtml
    + '<div class="ed-actions">' + scBtn('+ 添加段落', 'scAdd(\'about.site.paragraphs\',\'\')', 'primary') + '</div>');

  let cardHtml = (au.cards || []).map((c, i) => {
    const base = 'about.author.cards.' + i + '.';
    if (c.type === 'team') {
      return edItem('团队卡片 · ' + (c.title || ''), edField('标题', base + 'title', c.title));
    }
    return edItem('卡片 · ' + (c.title || ''), ''
      + edField('标题', base + 'title', c.title)
      + edField('显示文字（支持 HTML）', base + 'textHtml', c.textHtml, 'textarea', 3)
      + edField('点击复制的值（留空则不复制）', base + 'copyValue', c.copyValue)
      + edField('链接地址（可选）', base + 'href', c.href)
      + edField('链接打开方式（如 _blank）', base + 'target', c.target)
      + '<div class="ed-actions">' + scBtn('删除卡片', 'scRemove(\'about.author.cards\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += edItem('作者信息卡片', ''
    + edField('区块标题', 'about.author.title', au.title)
    + edField('作者介绍', 'about.author.intro', au.intro)
    + '<div class="ed-hint">团队卡片由下方「开发团队与贡献者」自动生成。</div>'
    + cardHtml
    + '<div class="ed-actions">' + scBtn('+ 添加普通卡片', 'scAddCard()', 'primary') + '</div>');

  let teamHtml = (au.team || []).map((p, i) => {
    const base = 'about.author.team.' + i + '.';
    return edItem((p.name || '未命名') + ' · ' + (p.group || ''), ''
      + '<div class="ed-row">' + edField('分组', base + 'group', p.group) + edField('姓名', base + 'name', p.name) + '</div>'
      + '<div class="ed-row">' + edField('职位 / 身份', base + 'role', p.role) + edField('B站 / 链接', base + 'link', p.link) + '</div>'
      + edField('贡献说明', base + 'desc', p.desc)
      + '<div class="ed-actions">' + scBtn('删除此人', 'scRemove(\'about.author.team\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += edItem('开发团队与贡献者（' + (au.team || []).length + ' 人）', teamHtml
    + '<div class="ed-actions">' + scBtn('+ 添加人员', 'scAddTeam()', 'primary') + '</div>');

  html += edItem('兴趣标签与赞赏按钮', ''
    + '<div class="ed-field"><label>兴趣标签（用英文逗号分隔）</label><input class="ed-input" value="' + scEsc((au.interests || []).join(',')) + '" oninput="scSetInterests(this.value)"></div>'
    + edField('赞赏按钮文字', 'about.author.sponsorButton', au.sponsorButton));

  let blockHtml = (au.sponsorBlocks || []).map((b, i) => {
    const base = 'about.author.sponsorBlocks.' + i + '.';
    let inner = '<div class="ed-row"><div class="ed-field"><label>类型</label><select class="ed-input" onchange="scSet(\'' + base + 'type\', this.value);renderContentEditor()">'
      + '<option value="text"' + (b.type !== 'image' ? ' selected' : '') + '>文字</option>'
      + '<option value="image"' + (b.type === 'image' ? ' selected' : '') + '>图片</option></select></div>';
    if (b.type === 'image') {
      inner += '<div class="ed-field"><label>图片地址</label><div class="ed-upload-row">'
        + '<input class="ed-input" value="' + scEsc(b.src) + '" oninput="scSet(\'' + base + 'src\', this.value)">'
        + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUpload(this,\'' + base + 'src\')"></label>'
        + (b.src ? '<img class="ed-thumb" src="' + scEsc(b.src) + '" alt="">' : '') + '</div></div>'
        + edField('图片说明（alt）', base + 'alt', b.alt);
    } else {
      inner += '<div class="ed-field"><label>文字样式</label><select class="ed-input" onchange="scSet(\'' + base + 'className\', this.value)">'
        + ['cute-text', 'email-text', 'sponsor-disclaimer', ''].map(v => '<option value="' + v + '"' + ((b.className || '') === v ? ' selected' : '') + '>' + (v || '普通文字') + '</option>').join('')
        + '</select></div>'
        + edField('文字内容（支持 HTML）', base + 'html', b.html, 'textarea', 3);
    }
    inner += '<div class="ed-actions">' + scBtn('上移', 'scMove(\'about.author.sponsorBlocks\',' + i + ',-1)')
      + scBtn('下移', 'scMove(\'about.author.sponsorBlocks\',' + i + ',1)')
      + scBtn('删除', 'scRemove(\'about.author.sponsorBlocks\',' + i + ')', 'warn') + '</div>';
    return edItem((b.type === 'image' ? '图片' : '文字') + ' · ' + (b.html ? b.html.replace(/<[^>]+>/g, '').slice(0, 16) : ''), inner);
  }).join('');
  html += edItem('赞赏作者文案（' + (au.sponsorBlocks || []).length + ' 块）', blockHtml
    + '<div class="ed-actions">' + scBtn('+ 文字块', 'scAddSponsorBlock(\'text\')', 'primary')
    + scBtn('+ 图片块', 'scAddSponsorBlock(\'image\')', 'primary') + '</div>');
  return html;
}

function editorCharacters() {
  const d = siteContentEditor.characters || (siteContentEditor.characters = {});
  let html = edItem('页面标题与数据', ''
    + edField('标题', 'characters.title', d.title)
    + '<div class="ed-field"><label>角色档案数据</label>'
    + '<div class="ed-actions">' + scBtn('载入完整角色档案（194 位）', 'scLoadArchiveChars()', 'warn') + '</div>'
    + '<p class="ed-hint">页面默认读取 /xiaoheiwo/data/characters-archive.json 的 194 位档案。这里保存后页面会改用后台数据（条目数不少于完整档案时才生效）；点上面的按钮可把完整档案载入到编辑器再修改。</p>'
    + '</div>');
  html += (d.items || []).map((it, i) => {
    const base = 'characters.items.' + i + '.';
    return edItem((it.name || '未命名角色') + (it.race ? ' · ' + it.race : ''), ''
      + '<div class="ed-field"><label>头像</label><div class="ed-upload-row">'
      + '<input class="ed-input" value="' + scEsc(it.avatar) + '" oninput="scSet(\'' + base + 'avatar\', this.value)">'
      + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUpload(this,\'' + base + 'avatar\')"></label>'
      + (it.avatar ? '<img class="ed-thumb" src="' + scEsc(it.avatar) + '" alt="">' : '') + '</div></div>'
      + '<div class="ed-row">' + edField('名字', base + 'name', it.name) + edField('别称', base + 'alias', it.alias) + '</div>'
      + '<div class="ed-row">' + edField('种族', base + 'race', it.race) + edField('年龄', base + 'age', it.age) + '</div>'
      + '<div class="ed-row">' + edField('身高', base + 'height', it.height) + edField('配音', base + 'cv', it.cv) + '</div>'
      + '<div class="ed-field"><label>登场作品（英文逗号分隔，如：TV 动画,电影 1）</label><input class="ed-input" value="' + scEsc((it.works || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'works\', this.value)"></div>'
      + '<div class="ed-field"><label>分区（英文逗号分隔：tv, 电影1, 电影2, 蓝溪镇）</label><input class="ed-input" value="' + scEsc((it.cat || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'cat\', this.value)"></div>'
      + '<div class="ed-field"><label>能力标签（英文逗号分隔）</label><input class="ed-input" value="' + scEsc((it.abilities || []).join(',')) + '" oninput="scSetCharList(' + i + ', \'abilities\', this.value)"></div>'
      + edField('角色简介', base + 'desc', it.desc, 'textarea', 4)
      + edField('设定手记', base + 'note', it.note, 'textarea', 3)
      + edField('资料来源', base + 'credit', it.credit)
      + '<div class="ed-field"><label>立绘（点缩略图可删除，可传多张）</label>'
      + '<div class="ed-upload-row" style="flex-wrap:wrap;gap:8px;margin-bottom:8px;">'
      + (it.images || []).map((u, ii) => '<img class="ed-thumb" src="' + scEsc(u) + '" alt="" title="点击删除" style="cursor:pointer" onclick="scRemoveCharImage(' + i + ',' + ii + ')">').join('')
      + '<label class="ed-btn">+ 上传立绘<input type="file" accept="image/*" style="display:none" onchange="scUploadCharImage(this,' + i + ')"></label>'
      + '</div>'
      + '<input class="ed-input" value="' + scEsc((it.images || []).join(',')) + '" placeholder="也可手动填写文件名或图片地址，英文逗号分隔" oninput="scSetCharList(' + i + ', \'images\', this.value)"></div>'
      + '<div class="ed-actions">' + scBtn('删除角色', 'scRemove(\'characters.items\',' + i + ')', 'warn') + '</div>');
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加角色', 'scAddCharacter()', 'primary') + '</div>';
  return html;
}

function resourceSrc(u) {
  const v = String(u == null ? '' : u);
  if (!v) return '';
  return (/^(https?:)?\/\//.test(v) || v.charAt(0) === '/') ? v : '/xiaoheiwo/images/resources/' + v;
}

function editorResources() {
  const d = siteContentEditor.resources || (siteContentEditor.resources = {});
  let html = edItem('页面标题与说明', ''
    + edField('标题', 'resources.title', d.title)
    + edField('简介', 'resources.intro', d.intro, 'textarea', 3)
    + edField('版权声明', 'resources.declare', d.declare, 'textarea', 3)
    + '<div class="ed-actions">' + scBtn('载入内置资源（62 张）', 'scLoadArchiveResources()', 'warn') + '</div>'
    + '<p class="ed-hint">页面默认读取 /xiaoheiwo/data/resources.json。点上面按钮可把内置的 62 张海报与立绘载入编辑器，改完保存后页面改用后台数据。</p>', true);
  html += (d.groups || []).map((g, gi) => {
    const base = 'resources.groups.' + gi + '.';
    let inner = '<div class="ed-row">' + edField('分区 ID（英文，勿重复）', base + 'id', g.id) + edField('分区名称', base + 'title', g.title) + '</div>';
    inner += edField('分区说明', base + 'desc', g.desc);
    inner += (g.items || []).map((it, ii) => {
      const ib = base + 'items.' + ii + '.';
      return edItem((ii + 1) + '. ' + (it.title || '未命名图片'), ''
        + '<div class="ed-field"><label>图片路径</label><div class="ed-upload-row">'
        + '<input class="ed-input" value="' + scEsc(it.src) + '" oninput="scSet(\'' + ib + 'src\', this.value)">'
        + '<label class="ed-btn">上传<input type="file" accept="image/*" style="display:none" onchange="scUploadResource(this,' + gi + ',' + ii + ')"></label>'
        + (it.src ? '<img class="ed-thumb" src="' + scEsc(resourceSrc(it.src)) + '" alt="">' : '') + '</div></div>'
        + edField('图片标题', ib + 'title', it.title)
        + '<div class="ed-row">' + edField('宽（px）', ib + 'w', it.w) + edField('高（px）', ib + 'h', it.h) + '</div>'
        + '<div class="ed-field"><label>标签（英文逗号分隔）</label><input class="ed-input" value="' + scEsc((it.tags || []).join(',')) + '" oninput="scSetResourceTags(' + gi + ',' + ii + ', this.value)"></div>'
        + '<div class="ed-actions">' + scBtn('上移', 'scMove(\'resources.groups.' + gi + '.items\',' + ii + ',-1)')
        + scBtn('下移', 'scMove(\'resources.groups.' + gi + '.items\',' + ii + ',1)')
        + scBtn('删除', 'scRemove(\'resources.groups.' + gi + '.items\',' + ii + ')', 'warn') + '</div>');
    }).join('');
    inner += '<div class="ed-actions">' + scBtn('+ 添加图片', 'scAddResourceItem(' + gi + ')', 'primary')
      + scBtn('删除分区', 'scRemove(\'resources.groups\',' + gi + ')', 'warn') + '</div>';
    return edItem('分区 · ' + (g.title || '') + '（' + (g.items || []).length + ' 张）', inner);
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加分区', 'scAddResourceGroup()', 'primary') + '</div>';
  return html;
}

function editorSeries() {
  const d = siteContentEditor.series || (siteContentEditor.series = {});
  let html = edItem('页面标题', edField('标题', 'series.title', d.title));
  html += (d.sections || []).map((sec, si) => {
    const base = 'series.sections.' + si + '.';
    let inner = edField('分组标题', base + 'title', sec.title);
    inner += (sec.items || []).map((it, ii) => {
      const ib = base + 'items.' + ii + '.';
      let card = '<div class="ed-row">' + edField('作品标题', ib + 'title', it.title) + edField('年份 / 徽标', ib + 'badge', it.badge) + '</div>';
      card += edField('作品简介（支持 HTML）', ib + 'descriptionHtml', it.descriptionHtml, 'textarea', 4);
      card += '<div class="ed-hint">资料项</div>' + (it.info || []).map((info, k) =>
        '<div class="ed-subitem"><div class="ed-row">'
        + '<div class="ed-field"><label>名称</label><input class="ed-input" value="' + scEsc(info.label) + '" oninput="scSet(\'' + ib + 'info.' + k + '.label\', this.value)"></div>'
        + '<div class="ed-field"><label>内容</label><input class="ed-input" value="' + scEsc(info.value) + '" oninput="scSet(\'' + ib + 'info.' + k + '.value\', this.value)"></div></div>'
        + '<div class="ed-actions">' + scBtn('删除资料项', 'scRemove(\'series.sections.' + si + '.items.' + ii + '.info\',' + k + ')', 'warn') + '</div></div>').join('')
        + '<div class="ed-actions">' + scBtn('+ 添加资料项', 'scAddSeriesInfo(' + si + ',' + ii + ')') + '</div>';
      card += '<div class="ed-hint">亮点</div>' + (it.highlights || []).map((h, k) =>
        '<div class="ed-subitem"><div class="ed-field"><label>亮点文字</label><input class="ed-input" value="' + scEsc(h.text) + '" oninput="scSet(\'' + ib + 'highlights.' + k + '.text\', this.value)"></div>'
        + '<div class="ed-actions">' + scBtn('删除亮点', 'scRemove(\'series.sections.' + si + '.items.' + ii + '.highlights\',' + k + ')', 'warn') + '</div></div>').join('')
        + '<div class="ed-actions">' + scBtn('+ 添加亮点', 'scAddSeriesHighlight(' + si + ',' + ii + ')') + '</div>';
      card += '<div class="ed-actions">' + scBtn('删除作品', 'scRemove(\'series.sections.' + si + '.items\',' + ii + ')', 'warn') + '</div>';
      return edItem((it.title || '未命名作品'), card);
    }).join('');
    inner += '<div class="ed-actions">' + scBtn('+ 添加作品', 'scAddSeriesItem(' + si + ')', 'primary')
      + scBtn('删除分组', 'scRemove(\'series.sections\',' + si + ')', 'warn') + '</div>';
    return edItem('分组 · ' + (sec.title || ''), inner);
  }).join('');
  html += '<div class="ed-actions">' + scBtn('+ 添加分组', 'scAddSeriesSection()', 'primary') + '</div>';
  return html;
}

function scRemove(path, index) {
  const arr = scGet(path);
  if (!Array.isArray(arr)) return;
  arr.splice(index, 1);
  markContentDirty();
  renderContentEditor();
}

function scMove(path, index, delta) {
  const arr = scGet(path);
  if (!Array.isArray(arr)) return;
  const to = index + delta;
  if (to < 0 || to >= arr.length) return;
  const tmp = arr[index]; arr[index] = arr[to]; arr[to] = tmp;
  markContentDirty();
  renderContentEditor();
}

function scAdd(path, value) {
  let arr = scGet(path);
  if (!Array.isArray(arr)) { scSet(path, []); arr = scGet(path); }
  arr.push(value);
  markContentDirty();
  renderContentEditor();
}

function scAddCard() {
  const a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.cards = a.author.cards || [];
  a.author.cards.push({ type: 'card', title: '新卡片', textHtml: '', copyValue: '', href: '', target: '', iconSvg: '' });
  markContentDirty(); renderContentEditor();
}

function scAddTeam() {
  const a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.team = a.author.team || [];
  a.author.team.push({ group: '贡献者（排名不分先后）', name: '新成员', role: '', desc: '', link: '' });
  markContentDirty(); renderContentEditor();
}

function scAddSponsorBlock(type) {
  const a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.sponsorBlocks = a.author.sponsorBlocks || [];
  if (type === 'image') a.author.sponsorBlocks.push({ type: 'image', src: '', alt: '' });
  else a.author.sponsorBlocks.push({ type: 'text', className: 'cute-text', html: '' });
  markContentDirty(); renderContentEditor();
}

function scSetInterests(value) {
  const a = siteContentEditor.about = siteContentEditor.about || {};
  a.author = a.author || {};
  a.author.interests = String(value).split(',').map(s => s.trim()).filter(Boolean);
  markContentDirty();
}

function scSetAbilities(index, value) {
  scSetCharList(index, 'abilities', value);
}

function scSetCharList(index, key, value) {
  const arr = scGet('characters.items');
  if (!arr || !arr[index]) return;
  arr[index][key] = String(value).split(',').map(s => s.trim()).filter(Boolean);
  markContentDirty();
}

async function scLoadArchiveChars() {
  if (!confirm('用完整的 194 位角色档案覆盖当前编辑器里的角色列表？保存后才会生效。')) return;
  try {
    const res = await fetch('/xiaoheiwo/data/characters-archive.json', { cache: 'no-store' });
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) { showToast('内置档案读取失败', true); return; }
    const d = siteContentEditor.characters = siteContentEditor.characters || {};
    d.items = list;
    markContentDirty(); renderContentEditor();
    showToast('已载入 ' + list.length + ' 位角色，记得点保存');
  } catch (e) { showNetError(e); }
}

function scAddCharacter() {
  const d = siteContentEditor.characters = siteContentEditor.characters || {};
  d.items = d.items || [];
  d.items.push({
    name: '新角色', alias: '', race: '', age: '', height: '', cv: '',
    works: [], cat: [], abilities: [], desc: '', note: '', credit: '', avatar: '', images: []
  });
  markContentDirty(); renderContentEditor();
}

function scAddResourceGroup() {
  const d = siteContentEditor.resources = siteContentEditor.resources || {};
  d.groups = d.groups || [];
  d.groups.push({ id: 'group' + (d.groups.length + 1), title: '新分区', desc: '', items: [] });
  markContentDirty(); renderContentEditor();
}

function scAddResourceItem(gi) {
  const g = scGet('resources.groups.' + gi);
  if (!g) return;
  g.items = g.items || [];
  g.items.push({ src: '', thumb: '', title: '新图片', w: 0, h: 0, tags: [] });
  markContentDirty(); renderContentEditor();
}

function scSetResourceTags(gi, ii, value) {
  const it = scGet('resources.groups.' + gi + '.items.' + ii);
  if (!it) return;
  it.tags = String(value).split(',').map(s => s.trim()).filter(Boolean);
  markContentDirty();
}

async function scLoadArchiveResources() {
  if (!confirm('用内置的 62 张海报与立绘覆盖编辑器里的资源列表？保存后才会生效。')) return;
  try {
    const res = await fetch('/xiaoheiwo/data/resources.json', { cache: 'no-store' });
    const json = await res.json();
    if (!json || !Array.isArray(json.groups) || !json.groups.length) { showToast('内置资源读取失败', true); return; }
    const d = siteContentEditor.resources = siteContentEditor.resources || {};
    d.title = json.title;
    d.intro = json.intro;
    d.declare = json.declare;
    d.groups = json.groups;
    markContentDirty(); renderContentEditor();
    showToast('已载入内置资源，记得点保存');
  } catch (e) { showNetError(e); }
}

async function scUploadResource(input, gi, ii) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (!/^image\//.test(file.type)) { showToast('请选择图片文件', true); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('图片不能超过 5MB', true); return; }
  const reader = new FileReader();
  reader.onload = async ev => {
    showToast('正在上传图片...');
    try {
      const res = await fetch(API.siteUpload, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: ev.target.result }),
        credentials: 'include'
      });
      const data = await parseJson(res);
      if (data.success && data.url) {
        const it = scGet('resources.groups.' + gi + '.items.' + ii);
        if (!it) return;
        it.src = data.url;
        it.thumb = data.url;
        markContentDirty(); renderContentEditor();
        showToast('图片已上传，记得保存页面内容');
      } else {
        showToast(data.error || '上传失败', true);
      }
    } catch (e) { showNetError(e); }
  };
  reader.readAsDataURL(file);
}

function scAddSeriesSection() {
  const d = siteContentEditor.series = siteContentEditor.series || {};
  d.sections = d.sections || [];
  d.sections.push({ title: '新分组', iconSvg: '', items: [] });
  markContentDirty(); renderContentEditor();
}

function scAddSeriesItem(si) {
  const sec = scGet('series.sections.' + si);
  if (!sec) return;
  sec.items = sec.items || [];
  sec.items.push({ title: '新作品', badge: '', info: [], descriptionHtml: '', highlights: [] });
  markContentDirty(); renderContentEditor();
}

function scAddSeriesInfo(si, ii) {
  const it = scGet('series.sections.' + si + '.items.' + ii);
  if (!it) return;
  it.info = it.info || [];
  it.info.push({ label: '名称', value: '' });
  markContentDirty(); renderContentEditor();
}

function scAddSeriesHighlight(si, ii) {
  const it = scGet('series.sections.' + si + '.items.' + ii);
  if (!it) return;
  it.highlights = it.highlights || [];
  it.highlights.push({ iconSvg: '', text: '' });
  markContentDirty(); renderContentEditor();
}

async function scUploadCharImage(input, index) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (!/^image\//.test(file.type)) { showToast('请选择图片文件', true); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('图片不能超过 5MB', true); return; }
  const reader = new FileReader();
  reader.onload = async ev => {
    showToast('正在上传立绘...');
    try {
      const res = await fetch(API.siteUpload, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: ev.target.result }),
        credentials: 'include'
      });
      const data = await parseJson(res);
      if (data.success && data.url) {
        const arr = scGet('characters.items');
        if (!arr || !arr[index]) return;
        arr[index].images = arr[index].images || [];
        arr[index].images.push(data.url);
        markContentDirty(); renderContentEditor();
        showToast('立绘已上传，记得保存页面内容');
      } else {
        showToast(data.error || '上传失败', true);
      }
    } catch (e) { showNetError(e); }
  };
  reader.readAsDataURL(file);
}

function scRemoveCharImage(index, imgIndex) {
  const arr = scGet('characters.items');
  if (!arr || !arr[index] || !arr[index].images) return;
  arr[index].images.splice(imgIndex, 1);
  markContentDirty(); renderContentEditor();
}

async function scUpload(input, path) {
  const file = input.files && input.files[0];
  if (!file) return;
  if (!/^image\//.test(file.type)) { showToast('请选择图片文件', true); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('图片不能超过 5MB', true); return; }
  const reader = new FileReader();
  reader.onload = async ev => {
    markContentDirty();
    showToast('正在上传图片...');
    try {
      const res = await fetch(API.siteUpload, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: ev.target.result }),
        credentials: 'include'
      });
      const data = await parseJson(res);
      if (data.success && data.url) {
        scSet(path, data.url);
        renderContentEditor();
        showToast('图片已上传，记得保存页面内容');
      } else {
        showToast(data.error || '上传失败', true);
      }
    } catch (e) { showNetError(e); }
  };
  reader.readAsDataURL(file);
}

async function saveSiteContent() {
  if (!siteContentEditor) return;
  const btn = document.getElementById('contentSaveBtn');
  btn.disabled = true;
  btn.textContent = '保存中...';
  try {
    const res = await fetch(API.siteContentSave, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: siteContentEditor }),
      credentials: 'include'
    });
    const data = await parseJson(res);
    if (data.success) {
      showToast('页面内容已保存');
      document.getElementById('contentSaveState').textContent = '已保存';
    } else {
      showToast(data.error || '保存失败', true);
    }
  } catch (e) { showNetError(e); }
  btn.disabled = false;
  btn.textContent = '保存页面内容';
}

let announceData = [];
let annImages = [];

function formatAnnTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

async function loadAnnouncements() {
  try {
    const res = await fetch(API.announceList + '?t=' + Date.now(), { cache: 'no-store', credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      announceData = data.announcements || [];
      renderAnnouncements();
    } else {
      showToast(data.error || '公告加载失败', true);
    }
  } catch (e) { showNetError(e); }
}

function renderAnnouncements() {
  const wrap = document.getElementById('annHistory');
  const countEl = document.getElementById('announceCount');
  if (countEl) countEl.textContent = '共 ' + announceData.length + ' 条';
  if (!announceData.length) {
    wrap.innerHTML = '<div class="empty-state">还没有发布过公告</div>';
    return;
  }
  wrap.innerHTML = announceData.map(a => {
    const imgs = (a.images || []).map(u => '<img src="' + escapeHtml(u) + '" alt="">').join('');
    return '<div class="ann-item">' +
      '<div class="ann-item-main">' +
        (a.title ? '<div class="ann-item-title">' + escapeHtml(a.title) + '</div>' : '') +
        (a.content ? '<div class="ann-item-text">' + escapeHtml(a.content) + '</div>' : '') +
        (imgs ? '<div class="ann-item-imgs">' + imgs + '</div>' : '') +
        '<div class="ann-item-meta">' + escapeHtml(a.author || '') + ' · ' + formatAnnTime(a.createdAt) + '</div>' +
      '</div>' +
      '<button class="btn-action btn-delete" onclick="deleteAnnouncement(\'' + a.id + '\')">删除</button>' +
    '</div>';
  }).join('');
}

function renderAnnImages() {
  const box = document.getElementById('annImgs');
  if (!box) return;
  box.innerHTML = annImages.map((u, i) =>
    '<div class="ann-img"><img src="' + escapeHtml(u) + '" alt="">' +
    '<button type="button" title="移除" onclick="removeAnnImage(' + i + ')">×</button></div>'
  ).join('');
}

function removeAnnImage(i) {
  annImages.splice(i, 1);
  renderAnnImages();
}

async function uploadAnnImage(input) {
  const files = Array.prototype.slice.call(input.files || []);
  input.value = '';
  for (const file of files) {
    if (annImages.length >= 9) { showToast('最多 9 张图片', true); break; }
    if (!/^image\//.test(file.type)) { showToast('请选择图片文件', true); continue; }
    if (file.size > 5 * 1024 * 1024) { showToast('单张图片不能超过 5MB', true); continue; }
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    showToast('正在上传图片...');
    try {
      const res = await fetch(API.announceUpload, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ image: dataUrl })
      });
      const data = await parseJson(res);
      if (data.success && data.url) {
        annImages.push(data.url);
        renderAnnImages();
      } else {
        showToast(data.error || '图片上传失败', true);
      }
    } catch (e) { showNetError(e); }
  }
}

async function publishAnnouncement() {
  const title = document.getElementById('annTitle').value.trim();
  const content = document.getElementById('annContent').value.trim();
  if (!title && !content && !annImages.length) {
    showToast('请填写公告内容或上传图片', true);
    return;
  }
  const btn = document.getElementById('annPublishBtn');
  btn.disabled = true;
  btn.textContent = '发布中...';
  try {
    const res = await fetch(API.announceCreate, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ title, content, images: annImages })
    });
    const data = await parseJson(res);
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
  } catch (e) { showNetError(e); }
  btn.disabled = false;
  btn.textContent = '发布公告';
}

async function deleteAnnouncement(id) {
  if (!confirm('确定删除这条公告？删除后用户不会再看到它')) return;
  try {
    const res = await fetch(API.announceDelete + encodeURIComponent(id), { method: 'DELETE', credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      showToast('公告已删除');
      loadAnnouncements();
    } else {
      showToast(data.error || '删除失败', true);
    }
  } catch (e) { showNetError(e); }
}

let qqGroups = [];
let qqAvatar = '';
let qqEditingNumber = '';

function renderQQAvatar() {
  const box = document.getElementById('qqAvatarBox');
  if (!box) return;
  box.innerHTML = qqAvatar
    ? '<div class="ann-img"><img src="' + escapeHtml(qqAvatar) + '" alt="">' +
      '<button type="button" title="移除" onclick="removeQQAvatar()">×</button></div>'
    : '';
}

function removeQQAvatar() {
  qqAvatar = '';
  renderQQAvatar();
}

async function loadQQGroups() {
  try {
    const res = await fetch(API.qqGroups + '?t=' + Date.now(), { cache: 'no-store', credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      qqGroups = data.groups || [];
      renderQQGroups();
    } else {
      showToast(data.error || '群名片加载失败', true);
    }
  } catch (e) { showNetError(e); }
}

function renderQQGroups() {
  const wrap = document.getElementById('qqGroupList');
  const countEl = document.getElementById('qqGroupCount');
  if (countEl) countEl.textContent = '共 ' + qqGroups.length + ' 个';
  if (!wrap) return;
  if (!qqGroups.length) {
    wrap.innerHTML = '<div class="empty-state">还没有登记群名片</div>';
    return;
  }
  wrap.innerHTML = qqGroups.map(g => {
    const avatar = g.avatar
      ? '<img class="qq-item-avatar" src="' + escapeHtml(g.avatar) + '" alt="">'
      : '<span class="qq-item-avatar"></span>';
    const tags = (g.tags || []).map(t => '<span class="qq-item-tag">' + escapeHtml(t) + '</span>').join('');
    const state = (g.enabled !== false ? '生效中' : '已停用') + (g.verified !== false ? ' · 认证' : '') +
      (g.shareUrl ? ' · 已配分享链接' : '');
    return '<div class="ann-item">' +
      avatar +
      '<div class="ann-item-main">' +
        '<div class="ann-item-title">' + escapeHtml(g.name || ('QQ群 ' + g.number)) +
          '<span style="color:#22A06B;font-weight:400;font-size:0.8rem;margin-left:8px;">QQ ' + escapeHtml(g.number) + '</span></div>' +
        (g.desc ? '<div class="ann-item-text">' + escapeHtml(g.desc) + '</div>' : '') +
        (tags ? '<div class="qq-item-tags">' + tags + '</div>' : '') +
        '<div class="qq-item-state">' + escapeHtml(state) + '</div>' +
      '</div>' +
      '<button class="btn-action" onclick="editQQGroup(\'' + escapeHtml(g.number) + '\')">编辑</button>' +
      '<button class="btn-action btn-delete" onclick="deleteQQGroup(\'' + escapeHtml(g.number) + '\')">删除</button>' +
    '</div>';
  }).join('');
}

function editQQGroup(number) {
  const g = qqGroups.find(x => String(x.number) === String(number));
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

async function uploadQQAvatar(input) {
  const file = (input.files || [])[0];
  input.value = '';
  if (!file) return;
  if (!/^image\//.test(file.type)) { showToast('请选择图片文件', true); return; }
  if (file.size > 5 * 1024 * 1024) { showToast('图片不能超过 5MB', true); return; }
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  showToast('正在上传头像...');
  try {
    const res = await fetch(API.siteUpload, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ image: dataUrl })
    });
    const data = await parseJson(res);
    if (data.success && data.url) {
      qqAvatar = data.url;
      renderQQAvatar();
      showToast('头像已上传');
    } else {
      showToast(data.error || '头像上传失败', true);
    }
  } catch (e) { showNetError(e); }
}

async function persistQQGroups(list, okMsg) {
  const res = await fetch(API.qqGroupsSave, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ groups: list })
  });
  const data = await parseJson(res);
  if (!data.success) {
    showToast(data.error || '保存失败', true);
    return false;
  }
  qqGroups = data.groups || list;
  renderQQGroups();
  if (okMsg) showToast(okMsg);
  return true;
}

async function saveQQGroup() {
  const number = document.getElementById('qqNumber').value.replace(/\D/g, '');
  if (!/^\d{5,12}$/.test(number)) { showToast('群号需为 5-12 位数字', true); return; }
  const name = document.getElementById('qqName').value.trim();
  const tags = document.getElementById('qqTags').value.split(/[,，\s]+/).filter(Boolean).slice(0, 4);
  const desc = document.getElementById('qqDesc').value.trim();
  const shareUrl = document.getElementById('qqShareUrl').value.trim();
  const verified = document.getElementById('qqVerified').checked;
  const enabled = document.getElementById('qqEnabled').checked;
  if (shareUrl && !/^https?:\/\//i.test(shareUrl)) { showToast('分享链接需以 http(s):// 开头', true); return; }

  const btn = document.getElementById('qqSaveBtn');
  btn.disabled = true;
  btn.textContent = '保存中...';
  const item = {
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
  const list = qqGroups.slice();
  const idx = list.findIndex(g => String(g.number) === String(qqEditingNumber || number));
  if (idx >= 0) {
    item.createdAt = list[idx].createdAt || item.createdAt;
    list[idx] = item;
  } else {
    if (list.some(g => String(g.number) === number)) {
      showToast('该群号已登记，请直接编辑', true);
      btn.disabled = false;
      btn.textContent = '保存群名片';
      return;
    }
    list.push(item);
  }
  const ok = await persistQQGroups(list, '群名片已保存，聊天室/论坛立即生效');
  btn.disabled = false;
  btn.textContent = '保存群名片';
  if (ok) resetQQForm();
}

async function deleteQQGroup(number) {
  const g = qqGroups.find(x => String(x.number) === String(number));
  if (!confirm('确定删除群名片「' + ((g && g.name) || number) + '」？删除后正文里的该群号不再显示卡片')) return;
  const list = qqGroups.filter(x => String(x.number) !== String(number));
  const ok = await persistQQGroups(list, '群名片已删除');
  if (ok && String(qqEditingNumber) === String(number)) resetQQForm();
}

/* ===== 恶搞页面（funnyboon）===== */
let prankFileContent = '';
let prankFileName = '';

function onPrankFileChange(input) {
  const file = input.files && input.files[0];
  const info = document.getElementById('prankFileInfo');
  prankFileContent = '';
  prankFileName = '';
  if (!file) { if (info) info.textContent = ''; return; }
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
  const reader = new FileReader();
  reader.onload = function (ev) {
    prankFileContent = String(ev.target.result || '');
    prankFileName = file.name;
    if (info) info.textContent = '已选择：' + file.name + '（' + (file.size / 1024).toFixed(1) + ' KB）';
  };
  reader.onerror = function () { showToast('读取文件失败', true); };
  reader.readAsText(file, 'utf-8');
}

function renderPrankStatus(data) {
  const badge = document.getElementById('prankStatusBadge');
  const stateText = document.getElementById('prankStateText');
  const cfg = (data && data.config) || {};
  if (cfg.enabled) {
    const levelNames = { 1: '主站', 2: '主站 + 除聊天室/论坛外的分站', 3: '小黑窝域名下所有页面' };
    if (badge) badge.textContent = '运行中 · 级别 ' + (cfg.level || 1);
    if (stateText) {
      stateText.textContent = '当前已启用：' + (levelNames[cfg.level] || ('级别 ' + cfg.level)) +
        ' · ' + (cfg.originalName || '恶搞页') +
        (cfg.updatedAt ? ' · ' + new Date(cfg.updatedAt).toLocaleString() : '');
    }
    const sel = document.getElementById('prankLevel');
    if (sel && cfg.level) sel.value = String(cfg.level);
  } else {
    if (badge) badge.textContent = cfg.hasHtml ? '已停止（已上传 HTML）' : '未启用';
    if (stateText) {
      stateText.textContent = cfg.hasHtml
        ? '当前未启用；已上传：' + (cfg.originalName || '恶搞页') + '，选择级别后可再次应用'
        : '当前未启用，请上传恶搞 HTML';
    }
  }
  const disableBtn = document.getElementById('prankDisableBtn');
  if (disableBtn) disableBtn.disabled = !cfg.enabled;
}

async function loadPrankStatus() {
  try {
    const res = await fetch(API.prankStatus, { credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) renderPrankStatus(data);
    else showToast(data.error || '恶搞状态加载失败', true);
  } catch (e) { showNetError(e); }
}

async function uploadAndApplyPrank() {
  if (!prankFileContent) { showToast('请先选择要上传的 HTML 文件', true); return; }
  const level = parseInt(document.getElementById('prankLevel').value, 10) || 1;
  const btn = document.getElementById('prankApplyBtn');
  btn.disabled = true;
  btn.textContent = '上传中...';
  try {
    const upRes = await fetch(API.prankUpload, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ html: prankFileContent, filename: prankFileName })
    });
    const upData = await parseJson(upRes);
    if (!upData.success) { showToast(upData.error || '上传失败', true); return; }
    btn.textContent = '应用中...';
    const apRes = await fetch(API.prankApply, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ level: level })
    });
    const apData = await parseJson(apRes);
    if (!apData.success) { showToast(apData.error || '应用失败', true); return; }
    showToast('已应用，页面立即生效');
    loadPrankStatus();
  } catch (e) {
    showNetError(e);
  } finally {
    btn.disabled = false;
    btn.textContent = '上传并应用';
  }
}

async function disablePrank() {
  if (!confirm('确定停止恶搞？所有页面将立刻恢复正常')) return;
  const btn = document.getElementById('prankDisableBtn');
  btn.disabled = true;
  try {
    const res = await fetch(API.prankDisable, { method: 'POST', credentials: 'include' });
    const data = await parseJson(res);
    if (data.success) {
      showToast(data.message || '已停止恶搞');
      loadPrankStatus();
    } else {
      showToast(data.error || '停止失败', true);
      btn.disabled = false;
    }
  } catch (e) { showNetError(e); btn.disabled = false; }
}

checkAdmin();
