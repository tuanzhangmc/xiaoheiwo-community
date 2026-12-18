/* Gitmkc 代码托管 · 前端脚本（GitHub 风格完整功能：代码/分支/Issues/PR/Release/设置/在线编辑） */
(function () {
  'use strict';
  const API = '/gitmkc/git/api';
  let me = { user: null, owner: null };
  let gRepo = null; // 当前仓库详情（meta.repo），供各处做写权限/关注判定
  // 动态 kind → 文案
  const KIND_LABEL = {
    issue_open: '新建反馈',
    issue_close: '关闭反馈',
    issue_cmt: '评论',
    pr_open: '发起合并申请',
    pr_merge: '已合并申请',
    pr_close: '关闭了合并申请',
    pr_cmt: '评论',
    release_new: '发布了新版本',
    push: '推送提交'
  };

  async function api(path, opts) {
    const res = await fetch(API + path, opts || {});
    let data = null;
    try { data = await res.json(); } catch (e) {}
    if (!res.ok) throw new Error((data && data.error) || '请求失败 (' + res.status + ')');
    return data;
  }
  function esc(s) { return GMK.esc(s); }
  function fmt(ms) { return GMK.fmtTime(ms); }
  function fmtSize(n) {
    n = n || 0;
    if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }
  // 开源协议 key → 简短名称
  const LICENSE_NAMES = {
    'mit': 'MIT License',
    'apache-2.0': 'Apache-2.0',
    'gpl-3.0': 'GPL-3.0',
    'bsd-3-clause': 'BSD-3-Clause',
    'mpl-2.0': 'MPL-2.0',
    'none': ''
  };
  function go(path) {
    history.pushState({}, '', '/gitmkc/git/' + String(path).replace(/^\//, ''));
    render();
  }
  // 仓库写权限：新接口返回 canWrite 时直接用它，老数据回退到“本人是作者”
  function canW(owner, rr) {
    const repo = rr || gRepo;
    if (!repo) return false;
    return repo.canWrite !== undefined ? !!repo.canWrite : !!(me.user && me.owner === owner);
  }
  window.addEventListener('popstate', render);

  async function render() {
    await GMK.renderNav('git');
    try { const d = await api('/me'); me = d; } catch (e) { me = { user: null, owner: null }; }
    const app = document.getElementById('app');
    app.innerHTML = '<div class="git-loading">加载中…</div>';
    const seg = location.pathname.replace(/^\/gitmkc\/git\/?/, '').split('/').filter(Boolean);
    try {
      if (!seg.length) { await renderHome(app); return; }
      if (seg[0] === 'new') { await renderNewRepo(app); return; }
      if (seg[0] === 'notifs') { await renderNotifs(app); return; }
      if (!seg[1]) { app.innerHTML = '<div class="g-empty"><p>仓库地址无效</p></div>'; return; }
      await renderRepo(app, seg[0], seg[1], seg[2] || '', seg.slice(3));
    } catch (e) {
      app.innerHTML = '<div class="g-empty"><p>' + esc(e.message) + '</p><p><a href="/gitmkc/git/">返回代码托管</a></p></div>';
    }
  }

  async function renderHome(app) {
    const [repos, mineRepos] = await Promise.all([
      api('/repos'),
      me.user ? api('/myrepos').catch(() => ({ repos: [] })) : Promise.resolve({ repos: [] })
    ]);
    app.innerHTML =
      '<div class="git-hero">' +
      '<div class="git-hero-row">' +
      '<div><h1>代码托管</h1><p>托管你的作品源码 · 分支 · 反馈 · 合并申请 · 版本发布，与 GitHub 一致的开源工作流。</p></div>' +
      (me.user ? '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button class="g-btn g-btn-primary" id="new-repo-btn">＋ 新建仓库</button>' +
        '<button class="g-btn g-btn-sm" id="notif-btn">我的动态</button>' +
        '</div>' : '') +
      '</div></div>' +
      '<div class="git-layout">' +
      '<div class="git-main">' +
      '<h2 class="git-sec-title">全部仓库</h2><div id="repo-grid" class="git-grid"></div>' +
      (me.user ? '<h2 class="git-sec-title" style="margin-top:26px">我的仓库</h2><div id="my-grid" class="git-grid"></div>' : '') +
      '</div>' +
      '<aside class="git-side"><div class="git-card" id="token-card"></div></aside>' +
      '</div>';

    const grid = document.getElementById('repo-grid');
    if (!repos.repos.length) grid.innerHTML = '<div class="g-empty"><p>还没有公开仓库。发布作品时勾选「创建代码仓库」，或点击右上角新建。</p></div>';
    repos.repos.forEach(r => grid.appendChild(repoCard(r)));

    const my = document.getElementById('my-grid');
    if (my) {
      if (!mineRepos.repos.length) my.innerHTML = '<div class="g-empty"><p>你还没有仓库。</p></div>';
      else mineRepos.repos.forEach(r => my.appendChild(repoCard(r)));
    }

    const nb = document.getElementById('new-repo-btn');
    if (nb) nb.onclick = () => openNewRepoModal();
    const ntf = document.getElementById('notif-btn');
    if (ntf) ntf.onclick = () => go('notifs');

    renderTokenCard(document.getElementById('token-card'));
  }

  function repoCard(r) {
    const card = document.createElement('a');
    card.className = 'git-repo-card';
    card.href = '/gitmkc/git/' + r.owner + '/' + r.repo + '/';
    const isFork = r.forkOf ? ' <span class="git-repo-forked">复制自 ' + esc(r.forkOf.owner + '/' + r.forkOf.repo) + '</span>' : '';
    card.innerHTML =
      '<div class="git-repo-top">' +
      '<div class="git-repo-name">' + esc(r.title || r.repo) + '</div>' +
      '<span class="git-repo-branch">' + esc(r.branch || 'main') + '</span>' +
      '</div>' +
      '<div class="git-repo-desc">' + esc(r.description || '暂无描述') + isFork + '</div>' +
      '<div class="git-repo-meta">' +
      '<span><span class="git-repo-owner" data-owner="' + esc(r.owner) + '" style="cursor:pointer;color:var(--g-green-bright);" title="个人主页">' + esc(r.owner) + '</span>/' + esc(r.repo) + ' · ' + (r.visibility === 'private' ? '🔒 私有' : '公开') + '</span>' +
      '<span class="git-repo-right">★ ' + (r.stars || 0) + ' · ⑂ ' + (r.forks || 0) + ' · ' + (r.commitCount || 0) + ' 提交' + '</span>' +
      '</div>';
    const own = card.querySelector('.git-repo-owner');
    if (own) {
      own.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        window.location.href = '/gitmkc/user.html?u=' + encodeURIComponent(own.dataset.owner);
      });
    }
    return card;
  }

  async function renderNotifs(app) {
    if (!me.user) {
      app.innerHTML = '<div class="g-empty"><p>登录后查看关注的仓库动态。</p><button class="g-btn g-btn-primary g-btn-sm" onclick="GMK.login()">登录</button></div>';
      return;
    }
    app.innerHTML =
      '<div class="git-page-head"><h1>我的动态</h1><p>你关注的仓库里最近发生的变化。</p></div>' +
      '<div class="git-notif-list" id="notif-list"></div>';
    const box = document.getElementById('notif-list');
    let d;
    try {
      d = await api('/notifs');
    } catch (e) {
      box.innerHTML = '<div class="g-empty"><p>' + esc(e.message) + '</p></div>';
      return;
    }
    const items = (d && d.items) || [];
    if (!items.length) {
      box.innerHTML = '<div class="g-empty"><p>还没有动态。去仓库页点「关注」，仓库有新动态会汇总到这里。</p></div>';
      return;
    }
    items.forEach(it => {
      const row = document.createElement('div');
      row.className = 'git-notif-item';
      const label = KIND_LABEL[it.kind] || it.kind || '更新';
      const body = document.createElement('div');
      body.className = 'git-notif-main';
      body.innerHTML =
        (it.who ? '<span class="git-notif-who">' + esc(it.who) + '</span> ' : '') +
        '<span class="git-notif-kind">' + esc(label) + '</span>' +
        (it.repo ? ' <a class="git-notif-repo" href="/gitmkc/git/' + esc(it.repo) + '/">' + esc(it.repo) + '</a>' : '') +
        (it.text ? '<span class="git-notif-text"> ' + esc(it.text) + '</span>' : '');
      row.appendChild(body);
      const when = document.createElement('span');
      when.className = 'git-notif-when';
      when.textContent = fmt(it.at);
      row.appendChild(when);
      box.appendChild(row);
    });
  }

  function openNewRepoModal() {
    const overlay = document.createElement('div');
    overlay.className = 'gmk-modal';
    overlay.innerHTML =
      '<div class="gmk-modal-box">' +
      '<div class="gmk-modal-head"><b>新建仓库</b><button class="gmk-modal-x">✕</button></div>' +
      '<div class="gmk-modal-body">' +
      '<div class="g-form-group"><label class="g-form-label">仓库名</label>' +
      '<input class="g-input" id="nr-name" placeholder="my-project" maxlength="64">' +
      '<div class="g-form-hint">将创建在你的账号 ' + esc(me.owner || '') + ' 名下，仅允许小写字母、数字、-、_。</div></div>' +
      '<div class="g-form-group"><label class="g-form-label">描述（可选）</label>' +
      '<input class="g-input" id="nr-desc" maxlength="200" placeholder="一句话描述这个项目"></div>' +
      '<div class="g-form-group"><label class="g-form-label">可见性</label>' +
      '<label class="g-radio"><input type="radio" name="nr-vis" value="public" checked> 公开 · 所有人可见</label><br>' +
      '<label class="g-radio"><input type="radio" name="nr-vis" value="private"> 私有 · 仅自己可见</label></div>' +
      '<div class="g-form-group"><label class="g-check"><input type="checkbox" id="nr-readme" checked> 用 README 初始化仓库</label></div>' +
      '</div>' +
      '<div class="gmk-modal-foot"><button class="g-btn g-btn-primary" id="nr-ok">创建仓库</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('.gmk-modal-x').onclick = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    document.getElementById('nr-ok').onclick = async () => {
      const name = document.getElementById('nr-name').value.trim();
      if (!name) { GMK.toast('请输入仓库名', 'error'); return; }
      const btn = document.getElementById('nr-ok');
      btn.disabled = true; btn.textContent = '创建中…';
      try {
        const d = await api('/repos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name,
            description: document.getElementById('nr-desc').value.trim(),
            visibility: document.querySelector('input[name="nr-vis"]:checked').value,
            initReadme: document.getElementById('nr-readme').checked ? 1 : 0
          })
        });
        GMK.toast('仓库已创建');
        overlay.remove();
        go(d.owner + '/' + d.repo + '/');
      } catch (e) {
        GMK.toast(e.message, 'error');
        btn.disabled = false; btn.textContent = '创建仓库';
      }
    };
  }

  async function renderNewRepo(app) {
    app.innerHTML =
      '<div class="git-page-head"><h1>新建仓库</h1><p>仓库将创建在你的账号名下。</p></div>' +
      '<div class="g-form-card">' +
      '<div class="g-form-group"><label class="g-form-label">仓库名</label>' +
      '<input class="g-input" id="nr-name" placeholder="my-project" maxlength="64">' +
      '<div class="g-form-hint">仅允许小写字母、数字、-、_。</div></div>' +
      '<div class="g-form-group"><label class="g-form-label">描述（可选）</label>' +
      '<input class="g-input" id="nr-desc" maxlength="200"></div>' +
      '<div class="g-form-group"><label class="g-form-label">可见性</label>' +
      '<label class="g-radio"><input type="radio" name="nr-vis" value="public" checked> 公开</label>　' +
      '<label class="g-radio"><input type="radio" name="nr-vis" value="private"> 私有</label></div>' +
      '<div class="g-form-group"><label class="g-check"><input type="checkbox" id="nr-readme" checked> 用 README 初始化</label></div>' +
      '<button class="g-btn g-btn-primary" id="nr-ok">创建仓库</button>' +
      '</div>';
    document.getElementById('nr-ok').onclick = async () => {
      const name = document.getElementById('nr-name').value.trim();
      if (!name) { GMK.toast('请输入仓库名', 'error'); return; }
      try {
        const d = await api('/repos', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name,
            description: document.getElementById('nr-desc').value.trim(),
            visibility: document.querySelector('input[name="nr-vis"]:checked').value,
            initReadme: document.getElementById('nr-readme').checked ? 1 : 0
          })
        });
        GMK.toast('仓库已创建');
        go(d.owner + '/' + d.repo + '/');
      } catch (e) { GMK.toast(e.message, 'error'); }
    };
  }

  async function renderTokenCard(card) {
    card.innerHTML = '<h3 class="git-card-title">Git 推送令牌</h3>';
    if (!me.user) {
      card.innerHTML += '<p class="git-token-empty">登录后可生成令牌，用它往自己的作品仓库推送代码。</p>' +
        '<button class="g-btn g-btn-primary g-btn-sm" onclick="GMK.login()">登录后获取</button>';
      return;
    }
    card.innerHTML =
      '<button class="g-btn g-btn-primary g-btn-sm" id="mk-token">生成新令牌</button>' +
      '<div class="git-token-list" id="token-list"></div>' +
      '<div class="git-token-help">在本地项目里推送：<br>' +
      '<code>git remote add origin ' + esc(location.origin) + '/gitmkc/git/' + esc(me.owner) + '/&lt;仓库名&gt;.git</code><br>' +
      '<code>git push -u origin main</code><br>' +
      '<span class="git-token-note">提示输入账号密码时：账号随意，密码填令牌。</span></div>';

    async function refresh() {
      const list = document.getElementById('token-list');
      let d;
      try { d = await api('/git/tokens'); } catch (e) { return; }
      list.innerHTML = '';
      if (!d.tokens.length) { list.innerHTML = '<p class="git-token-empty">还没有令牌。</p>'; return; }
      d.tokens.forEach(t => {
        const row = document.createElement('div');
        row.className = 'git-token-row';
        row.innerHTML = '<div class="git-token-meta"><b>' + esc(t.name) + '</b>' +
          '<code class="git-token-val">' + esc(t.token) + '</code></div>' +
          '<button class="g-btn g-btn-ghost g-btn-sm git-token-del" data-tk="' + esc(t.token) + '">删除</button>';
        row.querySelector('.git-token-del').onclick = async () => {
          try { await api('/git/tokens/' + t.token, { method: 'DELETE' }); refresh(); } catch (e) { GMK.toast(e.message, 'error'); }
        };
        list.appendChild(row);
      });
    }
    document.getElementById('mk-token').onclick = () => openTokenModal(refresh);
    refresh();
  }

  function openTokenModal(after) {
    const overlay = document.createElement('div');
    overlay.className = 'gmk-modal';
    overlay.innerHTML =
      '<div class="gmk-modal-box">' +
      '<div class="gmk-modal-head"><b>生成 Git 推送令牌</b><button class="gmk-modal-x">✕</button></div>' +
      '<div class="gmk-modal-body">' +
      '<div class="g-form-group"><label class="g-form-label">令牌名称</label>' +
      '<input class="g-input" id="tk-name" placeholder="如：我的电脑" maxlength="64">' +
      '<div class="g-form-hint">用于区分令牌用途，比如「我的电脑」「公司笔记本」。</div></div>' +
      '</div>' +
      '<div class="gmk-modal-foot"><button class="g-btn g-btn-primary" id="tk-ok">生成令牌</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('.gmk-modal-x').onclick = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    const nameInput = document.getElementById('tk-name');
    nameInput.focus();
    const okBtn = document.getElementById('tk-ok');
    const doCreate = async () => {
      const name = nameInput.value.trim();
      if (!name) { GMK.toast('请输入令牌名称', 'error'); return; }
      okBtn.disabled = true; okBtn.textContent = '生成中…';
      try {
        const d = await api('/git/tokens?name=' + encodeURIComponent(name), { method: 'POST' });
        showTokenModal(overlay, d.token, after);
      } catch (e) {
        GMK.toast(e.message, 'error');
        okBtn.disabled = false; okBtn.textContent = '生成令牌';
      }
    };
    okBtn.onclick = doCreate;
    nameInput.addEventListener('keydown', e => { if (e.key === 'Enter') doCreate(); });
  }

  /* 令牌生成成功：展示一次 + 复制按钮 */
  function showTokenModal(overlay, token, after) {
    overlay.querySelector('.gmk-modal-body').innerHTML =
      '<div class="g-form-group"><label class="g-form-label">令牌已生成（仅显示一次）</label>' +
      '<code class="git-token-new" id="tk-new-val">' + esc(token) + '</code>' +
      '<div class="g-form-hint">请立即复制并妥善保存，关闭后无法再次查看。</div></div>';
    overlay.querySelector('.gmk-modal-head b').textContent = '保存你的令牌';
    const foot = overlay.querySelector('.gmk-modal-foot');
    foot.innerHTML =
      '<button class="g-btn g-btn-primary" id="tk-copy">复制令牌</button>' +
      '<button class="g-btn g-btn-ghost" id="tk-done">我已保存</button>';
    const copyBtn = document.getElementById('tk-copy');
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(token);
        copyBtn.textContent = '已复制 ✓';
        GMK.toast('令牌已复制到剪贴板');
      } catch (e) {
        const val = document.getElementById('tk-new-val');
        const range = document.createRange();
        range.selectNodeContents(val);
        const sel = window.getSelection();
        sel.removeAllRanges(); sel.addRange(range);
        GMK.toast('请手动复制选中的令牌', 'error');
      }
    };
    document.getElementById('tk-done').onclick = () => {
      overlay.remove();
      if (after) after();
    };
    const closeX = overlay.querySelector('.gmk-modal-x');
    closeX.onclick = () => { overlay.remove(); if (after) after(); };
    overlay.onclick = null;
    overlay.addEventListener('click', e => { if (e.target === overlay) { overlay.remove(); if (after) after(); } });
  }

  async function renderRepo(app, owner, repo, sub, rest) {
    const meta = await api('/repos/' + owner + '/' + repo + '/meta');
    const r = meta.repo;
    gRepo = r; // 供各子页做 canWrite 判定
    const cloneUrl = location.origin + '/gitmkc/git/' + owner + '/' + repo + '.git';
    const title = r.work ? r.work.title : repo;

    app.innerHTML =
      '<div class="git-repo-head">' +
      '<div class="git-repo-title-row">' +
      '<h1 class="git-repo-title">' + esc(title) + '</h1>' +
      '<div class="git-repo-badges">' +
      '<span class="git-badge">' + (r.visibility === 'private' ? '🔒 私有' : '公开') + '</span>' +
      (LICENSE_NAMES[r.license] ? '<a class="git-badge git-badge-license" href="/gitmkc/git/' + esc(owner + '/' + repo) + '/blob/main/LICENSE" target="_blank">' + esc(LICENSE_NAMES[r.license]) + '</a>' : '') +
      (r.forkOf ? '<span class="git-badge git-badge-fork">复制自 ' + esc(r.forkOf.owner + '/' + r.forkOf.repo) + '</span>' : '') +
      '</div>' +
      '</div>' +
      '<div class="git-repo-path">' + esc(owner + '/' + repo) + '</div>' +
      (r.description ? '<div class="git-repo-desc">' + esc(r.description) + '</div>' : '') +
      '<div class="git-repo-stats">' +
      '<span>★ ' + r.stars + '</span> <span>⑂ ' + r.forks + '</span> <span>' + (r.commitCount || 0) + ' 次提交</span> ' +
      '<span id="watch-stat">关注者 ' + (r.watchers || 0) + '</span> ' +
      (r.lastCommit ? '<span>· 最近 ' + esc(r.lastCommit.date) + '</span>' : '') +
      '</div>' +
      '<div class="git-repo-actions">' +
      (me.user ? '<button class="g-btn g-btn-sm" id="star-btn">' + (r.starred ? '★ 已收藏' : '☆ 收藏') + '</button>' +
        '<button class="g-btn g-btn-sm" id="watch-btn">' + (r.watched ? '已关注' : '关注') + '</button>' : '') +
      (me.user && me.owner !== owner ? '<button class="g-btn g-btn-sm" id="fork-btn">⑂ 复制</button>' : '') +
      '<button class="g-btn g-btn-sm" id="zip-btn">⬇ 下载 ZIP</button>' +
      '</div>' +
      '<div class="git-clone-box"><code id="clone-url">' + esc(cloneUrl) + '</code>' +
      '<button class="g-btn g-btn-sm git-copy" data-t="' + esc(cloneUrl) + '">复制地址</button></div>' +
      '</div>' +
      '<div class="git-tabs">' +
      '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/') + '">代码</button>' +
      '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/issues') + '">反馈 <span class="git-tab-count">' + r.issuesOpen + '</span></button>' +
      '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/pulls') + '">合并申请 <span class="git-tab-count">' + r.prsOpen + '</span></button>' +
      '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/releases') + '">版本发布</button>' +
      '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/compare') + '">对比分支</button>' +
      (canW(owner, r) ? '<button class="git-tab" data-go="' + esc(owner + '/' + repo + '/settings') + '">设置</button>' : '') +
      '</div>' +
      '<div id="git-sub"></div>';

    app.querySelector('.git-copy').onclick = e => {
      const t = e.currentTarget.getAttribute('data-t');
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => GMK.toast('已复制 Git 地址'));
      else GMK.toast(t);
    };
    const starBtn = document.getElementById('star-btn');
    if (starBtn) {
      starBtn.onclick = async () => {
        if (!me.user) { GMK.login(); return; }
        try {
          const act = r.starred ? '/unstar' : '/star';
          const d = await api('/repos/' + owner + '/' + repo + act, { method: 'POST' });
          r.starred = d.starred; r.stars = d.stars;
          starBtn.textContent = d.starred ? '★ 已收藏' : '☆ 收藏';
          const sp = app.querySelector('.git-repo-stats span');
          if (sp) sp.textContent = '★ ' + d.stars;
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
    const watchBtn = document.getElementById('watch-btn');
    if (watchBtn) {
      watchBtn.onclick = async () => {
        try {
          const act = r.watched ? '/unwatch' : '/watch';
          const d = await api('/repos/' + owner + '/' + repo + act, { method: 'POST' });
          r.watched = d.watched; r.watchers = d.watchers;
          watchBtn.textContent = d.watched ? '已关注' : '关注';
          const sp = document.getElementById('watch-stat');
          if (sp) sp.textContent = '关注者 ' + (d.watchers || 0);
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
    const forkBtn = document.getElementById('fork-btn');
    if (forkBtn) {
      forkBtn.onclick = async () => {
        try {
          const d = await api('/repos/' + owner + '/' + repo + '/fork', { method: 'POST' });
          GMK.toast('已复制到我的账号 ' + d.owner);
          go(d.owner + '/' + d.repo + '/');
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
    document.getElementById('zip-btn').onclick = () => {
      window.open('/gitmkc/git/api/repos/' + owner + '/' + repo + '/archive?ref=' + encodeURIComponent(codeState.ref || r.branch || 'HEAD'), '_blank');
    };
    const activeMap = { '': '代码', issues: '反馈', pulls: '合并申请', releases: '版本发布', compare: '对比分支', settings: '设置' };
    app.querySelectorAll('.git-tab').forEach(tb => {
      const active = tb.textContent.trim().split(' ')[0];
      if ((activeMap[sub] || '代码') === active) tb.classList.add('active');
      tb.onclick = () => go(tb.getAttribute('data-go'));
    });

    const subEl = document.getElementById('git-sub');
    if (!sub) await renderCode(subEl, owner, repo, r);
    else if (sub === 'issues') {
      if (rest[0] === 'new') await renderNewIssue(subEl, owner, repo);
      else if (/^\d+$/.test(rest[0] || '')) await renderIssueDetail(subEl, owner, repo, rest[0]);
      else await renderIssues(subEl, owner, repo);
    } else if (sub === 'pulls') {
      if (rest[0] === 'new') await renderNewPull(subEl, owner, repo, r);
      else if (/^\d+$/.test(rest[0] || '')) await renderPullDetail(subEl, owner, repo, rest[0]);
      else await renderPulls(subEl, owner, repo);
    } else if (sub === 'releases') {
      if (rest[0] === 'new') await renderNewRelease(subEl, owner, repo, r);
      else await renderReleases(subEl, owner, repo);
    } else if (sub === 'compare') {
      await renderCompare(subEl, owner, repo, r);
    } else if (sub === 'settings') {
      await renderSettings(subEl, owner, repo, r);
    }
  }

  let codeState = { owner: '', repo: '', ref: '', path: '' };

  async function renderCode(mount, owner, repo, r) {
    codeState = { owner: owner, repo: repo, ref: r.branch || 'main', path: '' };
    mount.innerHTML =
      '<div class="git-codebar">' +
      '<select class="g-select git-ref-select" id="git-ref"></select>' +
      '<span class="git-path" id="git-path">/</span>' +
      '<div class="git-codebar-right" id="git-codebar-right">' +
      (canW(owner, r) ? '<button class="g-btn g-btn-sm" id="new-file-btn">＋ 新建文件</button><button class="g-btn g-btn-sm" id="up-file-btn">上传文件</button>' : '') +
      '<input class="g-input git-search-input" id="git-search" placeholder="搜索代码…" maxlength="80">' +
      '</div>' +
      '</div>' +
      '<div class="git-search-pane" id="git-search-pane" style="display:none"></div>' +
      '<div class="git-browser">' +
      '<div class="git-tree-pane"><div id="git-tree"></div></div>' +
      '<div class="git-file-pane"><div id="git-file"></div></div>' +
      '</div>' +
      '<div id="git-readme"></div>';

    const sel = document.getElementById('git-ref');
    const groups = [];
    if (r.branches && r.branches.length) groups.push(['分支', r.branches.map(b => b.name)]);
    if (r.tags && r.tags.length) groups.push(['标签', r.tags.map(t => t.name)]);
    if (!groups.length) groups.push(['分支', [r.branch || 'main']]);
    groups.forEach(g => {
      const og = document.createElement('optgroup');
      og.label = g[0];
      g[1].forEach(n => {
        const op = document.createElement('option');
        op.value = n; op.textContent = n;
        if (n === codeState.ref) op.selected = true;
        og.appendChild(op);
      });
      sel.appendChild(og);
    });
    sel.onchange = () => { codeState.ref = sel.value; reloadCode(); };

    const nf = document.getElementById('new-file-btn');
    if (nf) nf.onclick = () => openEditorModal(owner, repo, null);
    const uf = document.getElementById('up-file-btn');
    if (uf) uf.onclick = () => openUploadModal(owner, repo, r);

    const si = document.getElementById('git-search');
    let st;
    si.oninput = () => {
      clearTimeout(st);
      st = setTimeout(() => {
        const q = si.value.trim();
        if (!q) { document.getElementById('git-search-pane').style.display = 'none'; return; }
        doSearch(q);
      }, 400);
    };
    si.onkeydown = e => { if (e.key === 'Enter') { clearTimeout(st); doSearch(si.value.trim()); } };

    function reloadCode() {
      const tree = document.getElementById('git-tree');
      const readme = document.getElementById('git-readme');
      tree.innerHTML = '<div class="git-loading">加载中…</div>';
      document.getElementById('git-file').innerHTML = '';
      readme.innerHTML = '';
      loadTree(owner, repo, '', tree, true);
      if (r.readme) loadFile(owner, repo, r.readme, true);
    }
    reloadCode();
  }

  async function loadTree(owner, repo, dir, mount, isRoot) {
    let entries;
    try {
      const d = await api('/repos/' + owner + '/' + repo + '/tree?path=' + encodeURIComponent(dir) + '&ref=' + encodeURIComponent(codeState.ref || 'HEAD'));
      entries = d.entries;
    } catch (e) {
      mount.innerHTML = '<div class="git-empty-tip">' + esc(e.message) + '</div>';
      return;
    }
    if (!entries.length) { mount.innerHTML = '<div class="git-empty-tip">空目录</div>'; return; }
    const ul = document.createElement('ul');
    ul.className = 'git-tree';
    if (dir) {
      const up = document.createElement('li');
      up.className = 'git-tree-item git-tree-up';
      up.innerHTML = '<span>⬆ ' + esc(dir.split('/').slice(0, -1).join('/') || '.') + '</span>';
      up.onclick = () => {
        const upDir = dir.split('/').slice(0, -1).join('/');
        mount.innerHTML = '<div class="git-loading">…</div>';
        loadTree(owner, repo, upDir, mount, !upDir);
      };
      ul.appendChild(up);
    }
    entries.forEach(en => {
      const li = document.createElement('li');
      li.className = 'git-tree-item';
      const path = dir ? dir + '/' + en.name : en.name;
      if (en.type === 'tree') {
        li.innerHTML = '<span class="git-tree-folder">📁 ' + esc(en.name) + '</span>';
        li.onclick = () => { loadTree(owner, repo, path, mount, false); };
      } else {
        li.innerHTML = '<span class="git-tree-file">📄 ' + esc(en.name) + '</span>';
        li.onclick = () => loadFile(owner, repo, path, false);
      }
      ul.appendChild(li);
    });
    mount.innerHTML = '';
    mount.appendChild(ul);
    // 根目录存在 index.html 时，代码工具行加「预览」入口；不存在则移除旧按钮
    if (isRoot) {
      const bar = document.getElementById('git-codebar-right');
      const hasIdx = entries.some(en => en.type !== 'tree' && en.name === 'index.html');
      if (!hasIdx) {
        const old = document.getElementById('pv-btn');
        if (old && old.parentNode) old.parentNode.removeChild(old);
      } else if (bar && !document.getElementById('pv-btn')) {
        const pb = document.createElement('button');
        pb.className = 'g-btn g-btn-sm git-pv-btn';
        pb.id = 'pv-btn';
        pb.textContent = '预览';
        pb.onclick = () => window.open('/gitmkc/git/p/' + codeState.owner + '/' + codeState.repo + '/' + encodeURIComponent(codeState.ref || 'main') + '/index.html', '_blank');
        bar.appendChild(pb);
      }
    }
  }

  // markdown 渲染器是否可用（markdown.js 暴露 GMK.md.render）
  function mdOk() { return !!(window.GMK && GMK.md && typeof GMK.md.render === 'function'); }

  // 代码纯文本视图：默认逐行带行号；超大文件退化为整块 pre，避免卡顿
  function appendCodeView(pane, content) {
    content = content || '';
    if (content.length > 1024 * 1024 || content.split('\n').length > 20000) {
      const pre = document.createElement('pre');
      pre.className = 'git-code';
      pre.textContent = content;
      pane.appendChild(pre);
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'git-code git-cm-wrap';
    const lines = content.replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    const frag = document.createDocumentFragment();
    lines.forEach((ln, i) => {
      const row = document.createElement('div');
      row.className = 'git-cm-line';
      const num = document.createElement('span');
      num.className = 'git-cm-num';
      num.textContent = i + 1;
      num.style.cssText = 'display:inline-block;min-width:42px;text-align:right;padding-right:14px;color:var(--g-text-faint);user-select:none;';
      const code = document.createElement('code');
      code.innerHTML = esc(ln);
      row.appendChild(num);
      row.appendChild(code);
      frag.appendChild(row);
    });
    wrap.appendChild(frag);
    pane.appendChild(wrap);
  }

  async function loadFile(owner, repo, path, isReadme) {
    const pane = isReadme ? document.getElementById('git-readme') : document.getElementById('git-file');
    if (!pane) return;
    if (isReadme) {
      pane.innerHTML = '<div class="git-readme-title">项目说明</div><div class="git-loading">…</div>';
    } else {
      pane.innerHTML = '<div class="git-loading">…</div>';
    }
    let d;
    try {
      d = await api('/repos/' + owner + '/' + repo + '/file?path=' + encodeURIComponent(path) + '&ref=' + encodeURIComponent(codeState.ref || 'HEAD'));
    } catch (e) {
      pane.innerHTML = isReadme ? '' : '<div class="git-empty-tip">' + esc(e.message) + '</div>';
      return;
    }
    // 名字像 README 的文件（无论是否带扩展名）都要优先走 markdown 渲染
    const isReadmeName = /(^|\/)readme(\.[^/]*)?$/i.test(path);
    if (isReadme) {
      if (d.encoding === 'base64') { pane.innerHTML = ''; return; }
      if (mdOk()) {
        pane.innerHTML = '<div class="git-readme-title">项目说明</div><div class="git-markdown">' + GMK.md.render(d.content) + '</div>';
      } else {
        pane.innerHTML = '<div class="git-readme-title">项目说明</div>';
        appendCodeView(pane, d.content);
      }
      return;
    }
    const crumb = document.createElement('div');
    crumb.className = 'git-breadcrumb';
    let acc = '';
    const parts = path.split('/');
    crumb.innerHTML = '<span class="git-crumb-home">' + esc(owner + '/' + repo) + '</span>' +
      parts.map(p => { acc = acc ? acc + '/' + p : p; return ' / <span class="git-crumb">' + esc(p) + '</span>'; }).join('');
    pane.innerHTML = '';
    pane.appendChild(crumb);
    if (d.encoding === 'base64') {
      pane.innerHTML += '<div class="git-file-info">二进制文件 · ' + fmtSize(d.size) + '</div>';
      return;
    }
    if (mdOk() && /\.(md|markdown|txt|rst)$/i.test(path)) {
      pane.innerHTML += '<div class="git-markdown git-file-md">' + GMK.md.render(d.content) + '</div>';
    } else {
      appendCodeView(pane, d.content);
      if (d.truncated) pane.innerHTML += '<div class="git-file-info">文件过大，仅显示前 500KB</div>';
      // 无扩展名 README 这类纯文本，在代码视图下方补渲染一张 markdown 卡片
      if (isReadmeName && mdOk()) {
        pane.innerHTML += '<div class="git-markdown git-file-md git-readme-card">' + GMK.md.render(d.content) + '</div>';
      }
    }
    const info = await api('/repos/' + owner + '/' + repo + '/meta').catch(() => null);
    const ri = info && info.repo;
    if (ri && (ri.canWrite || (ri.canWrite === undefined && ri.mine))) {
      const bar = document.createElement('div');
      bar.className = 'git-file-actions';
      bar.innerHTML =
        '<button class="g-btn g-btn-sm" id="edit-file-btn">✏ 编辑</button>' +
        '<button class="g-btn g-btn-sm" id="del-file-btn">🗑 删除</button>';
      pane.appendChild(bar);
      document.getElementById('edit-file-btn').onclick = () => openEditorModal(owner, repo, { path: path, content: d.content });
      document.getElementById('del-file-btn').onclick = async () => {
        if (!confirm('确定删除文件 ' + path + ' 并提交吗？')) return;
        const msg = prompt('提交信息', '删除文件 ' + path);
        if (msg === null) return;
        try {
          await api('/repos/' + owner + '/' + repo + '/file', {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: path, message: msg, branch: codeState.ref })
          });
          GMK.toast('已删除并提交');
          loadTree(owner, repo, path.split('/').slice(0, -1).join('/'), document.getElementById('git-tree'), false);
          pane.innerHTML = '';
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
  }

  async function doSearch(q) {
    const pane = document.getElementById('git-search-pane');
    if (!pane) return;
    pane.style.display = '';
    pane.innerHTML = '<div class="git-loading">搜索中…</div>';
    let d;
    try {
      d = await api('/repos/' + codeState.owner + '/' + codeState.repo + '/search?q=' + encodeURIComponent(q) + '&ref=' + encodeURIComponent(codeState.ref || 'HEAD'));
    } catch (e) { pane.innerHTML = '<div class="git-empty-tip">' + esc(e.message) + '</div>'; return; }
    if (!d.results.length) { pane.innerHTML = '<div class="git-empty-tip">没有匹配 "' + esc(q) + '" 的结果</div>'; return; }
    const list = document.createElement('div');
    list.className = 'git-search-list';
    d.results.slice(0, 60).forEach(res => {
      const row = document.createElement('div');
      row.className = 'git-search-item';
      row.innerHTML = '<span class="git-search-file">' + esc(res.file) + '</span>' +
        (res.line ? '<span class="git-search-line">:' + res.line + '</span>' : '') +
        '<span class="git-search-text">' + esc(res.text) + '</span>';
      row.onclick = () => loadFile(codeState.owner, codeState.repo, res.file, false);
      list.appendChild(row);
    });
    pane.innerHTML = '';
    pane.appendChild(list);
  }

  function openUploadModal(owner, repo, r) {
    if (gRepo && gRepo.canWrite === false) { GMK.toast('当前账号对该仓库没有写权限', 'error'); return; }
    const brs = (r.branches || []).map(b => b.name);
    if (!brs.length) brs.push(codeState.ref || 'main');
    const overlay = document.createElement('div');
    overlay.className = 'gmk-modal';
    overlay.innerHTML =
      '<div class="gmk-modal-box gmk-modal-wide">' +
      '<div class="gmk-modal-head"><b>上传文件</b><button class="gmk-modal-x">✕</button></div>' +
      '<div class="gmk-modal-body">' +
      '<div class="g-form-group"><label class="g-form-label">选择或拖入多个文件，将一起提交到仓库</label>' +
      '<div id="up-drop" style="border:1px dashed var(--g-border);background:var(--g-card);border-radius:10px;padding:24px 10px;text-align:center;color:var(--g-text-dim);cursor:pointer;">' +
      '<div style="font-size:28px;line-height:1;">⤓</div><div style="margin-top:6px;">把文件拖到这里</div>' +
      '<button class="g-btn g-btn-sm" type="button" id="up-pick" style="margin-top:10px;">选择文件</button></div>' +
      '<input type="file" id="up-in" multiple style="display:none"></div>' +
      '<div id="up-list"></div>' +
      (brs.length > 1 ? '<div class="g-form-group" style="margin-top:10px;"><label class="g-form-label">提交到分支</label><select class="g-select" id="up-branch"></select></div>' : '') +
      '<div class="g-form-group"><label class="g-form-label">提交说明</label><input class="g-input" id="up-msg" maxlength="200" placeholder="例如：上传首页素材"></div>' +
      '</div>' +
      '<div class="gmk-modal-foot"><button class="g-btn" id="up-x">取消</button><button class="g-btn g-btn-primary" id="up-ok">上传并提交</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    const brSel = document.getElementById('up-branch');
    if (brSel) {
      brs.forEach(b => {
        const o = document.createElement('option');
        o.value = b; o.textContent = b;
        if (b === codeState.ref) o.selected = true;
        brSel.appendChild(o);
      });
    }
    const listEl = document.getElementById('up-list');
    const msgEl = document.getElementById('up-msg');
    const okBtn = document.getElementById('up-ok');
    const ups = [];
    function hz(n) {
      if (n < 1024) return n + ' B';
      if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
      return (n / 1048576).toFixed(1) + ' MB';
    }
    function redraw() {
      if (!ups.length) { listEl.innerHTML = ''; return; }
      listEl.innerHTML = ups.map((f, i) =>
        '<div style="display:flex;gap:8px;align-items:center;margin-top:8px;">' +
        '<span style="flex:none;color:var(--g-text-dim);font-size:12px;">' + (i + 1) + '</span>' +
        '<input class="g-input" data-i="' + i + '" value="' + esc(f.path) + '" style="flex:1;min-width:0;" spellcheck="false">' +
        '<span style="flex:none;color:var(--g-text-faint);font-size:12px;">' + hz(f.size) + '</span>' +
        '<button class="g-btn g-btn-sm" data-i="' + i + '" data-del="1">✕</button></div>').join('');
      listEl.querySelectorAll('input[data-i]').forEach(inp => {
        inp.oninput = () => { const j = +inp.dataset.i; if (ups[j]) ups[j].path = inp.value; };
      });
      listEl.querySelectorAll('[data-del]').forEach(b => {
        b.onclick = () => { ups.splice(+b.dataset.i, 1); redraw(); };
      });
    }
    function pushFiles(fl) {
      if (!fl) return;
      for (const f of fl) {
        const rd = new FileReader();
        rd.onload = () => {
          const m = /^data:[^;]*;base64,(.*)$/s.exec(rd.result || '');
          if (!m) return;
          const nm = (f.name || '').replace(/\\/g, '/').split('/').pop();
          ups.push({ path: nm, b64: m[1], size: f.size || 0 });
          redraw();
        };
        rd.readAsDataURL(f);
      }
    }
    const drop = document.getElementById('up-drop');
    drop.onclick = () => document.getElementById('up-in').click();
    document.getElementById('up-pick').onclick = e => { e.stopPropagation(); document.getElementById('up-in').click(); };
    const upIn = document.getElementById('up-in');
    upIn.onchange = () => { pushFiles(upIn.files); upIn.value = ''; };
    drop.ondragover = e => { e.preventDefault(); drop.style.borderColor = 'var(--g-green)'; };
    drop.ondragleave = () => { drop.style.borderColor = ''; };
    drop.ondrop = e => { e.preventDefault(); drop.style.borderColor = ''; pushFiles(e.dataTransfer.files); };
    overlay.querySelector('.gmk-modal-x').onclick = () => overlay.remove();
    document.getElementById('up-x').onclick = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    okBtn.onclick = async () => {
      const files = [];
      const seen = {};
      for (const u of ups) {
        const p = (u.path || '').trim().replace(/\\/g, '/').replace(/^\/+/, '');
        if (!p || p.split('/').some(s => s === '..' || s === '.git') || seen[p]) continue;
        seen[p] = 1;
        files.push({ path: p, b64: u.b64 });
      }
      if (!files.length) { GMK.toast('请先添加要上传的文件', 'error'); return; }
      okBtn.disabled = true; okBtn.textContent = '提交中…';
      try {
        await api('/repos/' + owner + '/' + repo + '/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branch: brSel ? brSel.value : (codeState.ref || 'main'),
            message: msgEl.value.trim() || ('上传 ' + files.length + ' 个文件'),
            files: files
          })
        });
        GMK.toast('已上传 ' + files.length + ' 个文件并提交');
        overlay.remove();
        const cur = codeState.path || '';
        const tree = document.getElementById('git-tree');
        if (tree) loadTree(owner, repo, cur, tree, cur === '');
      } catch (e) {
        GMK.toast(e.message, 'error');
        okBtn.disabled = false; okBtn.textContent = '上传并提交';
      }
    };
  }

  function openEditorModal(owner, repo, existing) {
    if (gRepo && gRepo.canWrite === false) { GMK.toast('当前账号对该仓库没有写权限', 'error'); return; }
    const overlay = document.createElement('div');
    overlay.className = 'gmk-modal';
    const isNew = !existing;
    overlay.innerHTML =
      '<div class="gmk-modal-box gmk-modal-wide">' +
      '<div class="gmk-modal-head"><b>' + (isNew ? '新建文件' : '编辑文件') + '</b><button class="gmk-modal-x">✕</button></div>' +
      '<div class="gmk-modal-body">' +
      '<div class="g-form-group"><label class="g-form-label">文件路径</label>' +
      '<input class="g-input" id="ed-path" value="' + esc(existing ? existing.path : '') + '" placeholder="src/index.js">' +
      '<div class="g-form-hint">' + esc(owner + '/' + repo) + ' · 分支 ' + esc(codeState.ref) + '</div></div>' +
      '<div class="g-form-group"><label class="g-form-label">内容</label>' +
      '<textarea class="g-textarea git-editor" id="ed-content" spellcheck="false">' + esc(existing ? existing.content : '') + '</textarea></div>' +
      '<div class="g-form-group"><label class="g-form-label">提交信息</label>' +
      '<input class="g-input" id="ed-msg" value="' + esc(isNew ? '' : '更新 ' + existing.path) + '" maxlength="200"></div>' +
      '</div>' +
      '<div class="gmk-modal-foot"><button class="g-btn g-btn-primary" id="ed-ok">提交变更</button></div>' +
      '</div>';
    document.body.appendChild(overlay);
    overlay.querySelector('.gmk-modal-x').onclick = () => overlay.remove();
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    if (isNew) {
      document.getElementById('ed-path').addEventListener('input', () => {
        const p = document.getElementById('ed-path').value.trim();
        if (!document.getElementById('ed-msg').dataset.touched) {
          document.getElementById('ed-msg').value = p ? '新建文件 ' + p : '';
        }
      });
      document.getElementById('ed-msg').addEventListener('input', () => { document.getElementById('ed-msg').dataset.touched = '1'; });
    }
    document.getElementById('ed-ok').onclick = async () => {
      const path = document.getElementById('ed-path').value.trim().replace(/^\/+/, '');
      const content = document.getElementById('ed-content').value;
      const message = document.getElementById('ed-msg').value.trim() || ('更新文件 ' + path);
      if (!path) { GMK.toast('请输入文件路径', 'error'); return; }
      const btn = document.getElementById('ed-ok');
      btn.disabled = true; btn.textContent = '提交中…';
      try {
        await api('/repos/' + owner + '/' + repo + '/file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: path, content: content, message: message, branch: codeState.ref })
        });
        GMK.toast('已提交');
        overlay.remove();
        loadFile(owner, repo, path, false);
        loadTree(owner, repo, path.split('/').slice(0, -1).join('/'), document.getElementById('git-tree'), false);
      } catch (e) {
        GMK.toast(e.message, 'error');
        btn.disabled = false; btn.textContent = '提交变更';
      }
    };
  }

  async function renderIssues(mount, owner, repo) {
    const state = (location.search.match(/state=(\w+)/) || [])[1] || 'open';
    const d = await api('/repos/' + owner + '/' + repo + '/issues?state=' + state + '&size=50');
    mount.innerHTML =
      '<div class="git-list-head">' +
      '<div class="g-tabs">' +
      '<button class="g-tab' + (state === 'open' ? ' active' : '') + '" data-s="open">开放</button>' +
      '<button class="g-tab' + (state === 'closed' ? ' active' : '') + '" data-s="closed">已关闭</button>' +
      '</div>' +
      (me.user ? '<button class="g-btn g-btn-primary g-btn-sm" id="new-issue-btn">＋ 新建反馈</button>' : '') +
      '</div>' +
      '<div id="issue-list"></div>';
    mount.querySelectorAll('[data-s]').forEach(b => {
      b.onclick = () => {
        history.pushState({}, '', '/gitmkc/git/' + owner + '/' + repo + '/issues?state=' + b.getAttribute('data-s'));
        renderIssues(mount, owner, repo);
      };
    });
    const nb = document.getElementById('new-issue-btn');
    if (nb) nb.onclick = () => go(owner + '/' + repo + '/issues/new');
    const list = document.getElementById('issue-list');
    if (!d.issues.length) { list.innerHTML = '<div class="g-empty"><p>没有' + (state === 'open' ? '开放的' : '已关闭的') + ' 反馈</p></div>'; return; }
    d.issues.forEach(it => list.appendChild(issueItem(it, owner, repo, false)));
  }

  function issueItem(it, owner, repo, isPr) {
    const row = document.createElement('div');
    row.className = 'git-item';
    row.innerHTML =
      '<span class="git-state git-state-' + it.state + '">' + (it.state === 'merged' ? '✓' : '●') + ' ' +
      (it.state === 'open' ? '开放' : (it.state === 'merged' ? '已合并' : '已关闭')) + '</span>' +
      '<div class="git-item-body">' +
      '<a class="git-item-title" href="/gitmkc/git/' + owner + '/' + repo + '/' + (isPr ? 'pulls' : 'issues') + '/' + it.number + '">' + esc(it.title) + '</a>' +
      '<div class="git-item-meta">#' + it.number + ' · ' + esc(it.authorName || it.author) + ' 创建于 ' + fmt(it.createdAt) +
      (it.comments && it.comments.length ? ' · 💬 ' + it.comments.length : '') + '</div>' +
      '</div>';
    return row;
  }

  async function renderNewIssue(mount, owner, repo) {
    if (!me.user) { mount.innerHTML = '<div class="g-empty"><p>请先登录</p><button class="g-btn g-btn-primary g-btn-sm" onclick="GMK.login()">登录</button></div>'; return; }
    mount.innerHTML =
      '<div class="git-page-head"><h1>新建反馈</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
      '<div class="g-form-card">' +
      '<div class="g-form-group"><label class="g-form-label">标题</label><input class="g-input" id="ni-title" maxlength="200"></div>' +
      '<div class="g-form-group"><label class="g-form-label">内容（支持 Markdown）</label><textarea class="g-textarea git-editor" id="ni-body"></textarea></div>' +
      '<button class="g-btn g-btn-primary" id="ni-ok">提交反馈</button>' +
      '</div>';
    document.getElementById('ni-ok').onclick = async () => {
      const title = document.getElementById('ni-title').value.trim();
      if (!title) { GMK.toast('请输入标题', 'error'); return; }
      try {
        const d = await api('/repos/' + owner + '/' + repo + '/issues', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title, body: document.getElementById('ni-body').value })
        });
        GMK.toast('已创建 #' + d.number);
        go(owner + '/' + repo + '/issues/' + d.number);
      } catch (e) { GMK.toast(e.message, 'error'); }
    };
  }

  async function renderIssueDetail(mount, owner, repo, num) {
    const d = await api('/repos/' + owner + '/' + repo + '/issues/' + num);
    const it = d.issue;
    // 仓库可写（作者/协作者/管理员）即可关闭重开与删除，服务端另有兜底
    const canManage = d.mine || !!(gRepo && gRepo.canWrite);
    mount.innerHTML =
      '<div class="git-detail-head">' +
      '<h1 class="git-detail-title">' + esc(it.title) + ' <span class="git-detail-num">#' + it.number + '</span></h1>' +
      '<div class="git-detail-meta"><span class="git-state git-state-' + it.state + '">' + (it.state === 'open' ? '● 开放' : '● 已关闭') + '</span>' +
      ' ' + esc(it.authorName || it.author) + ' 创建于 ' + fmt(it.createdAt) + '</div>' +
      '<div class="git-detail-actions">' +
      (me.user ? '<button class="g-btn g-btn-sm" id="comment-btn">💬 评论</button>' : '') +
      (canManage ? '<button class="g-btn g-btn-sm" id="state-btn">' + (it.state === 'open' ? '关闭' : '重新打开') + '</button>' : '') +
      (canManage ? '<button class="g-btn g-btn-ghost g-btn-sm" id="del-btn">删除</button>' : '') +
      '</div></div>' +
      '<div class="git-comment git-comment-main">' +
      '<div class="git-comment-author">' + esc(it.authorName || it.author) + ' · ' + fmt(it.createdAt) + '</div>' +
      '<div class="git-markdown">' + (it.body ? GMK.md.render(it.body) : '<span class="git-text-dim">（无内容）</span>') + '</div>' +
      '</div>' +
      '<div id="issue-comments"></div>' +
      '<div id="issue-reply" style="display:none" class="git-reply-box">' +
      '<textarea class="g-textarea" id="reply-body" placeholder="写评论…"></textarea>' +
      '<div><button class="g-btn g-btn-primary g-btn-sm" id="reply-ok">发表评论</button></div>' +
      '</div>';

    const cbox = document.getElementById('issue-comments');
    if (it.comments && it.comments.length) {
      it.comments.forEach(c => {
        const box = document.createElement('div');
        box.className = 'git-comment';
        box.innerHTML = '<div class="git-comment-author">' + esc(c.authorName || c.author) + ' · ' + fmt(c.createdAt) + '</div>' +
          '<div class="git-markdown">' + GMK.md.render(c.body) + '</div>';
        cbox.appendChild(box);
      });
    }
    if (canManage) {
      document.getElementById('state-btn').onclick = async () => {
        try {
          await api('/repos/' + owner + '/' + repo + '/issues/' + num, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: it.state === 'open' ? 'closed' : 'open' })
          });
          renderIssueDetail(mount, owner, repo, num);
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
      document.getElementById('del-btn').onclick = async () => {
        if (!confirm('确定删除反馈 #' + num + ' 吗？')) return;
        try {
          await api('/repos/' + owner + '/' + repo + '/issues/' + num, { method: 'DELETE' });
          GMK.toast('已删除');
          go(owner + '/' + repo + '/issues');
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
    if (me.user) {
      document.getElementById('comment-btn').onclick = () => {
        const r = document.getElementById('issue-reply');
        r.style.display = r.style.display === 'none' ? '' : 'none';
      };
      document.getElementById('reply-ok').onclick = async () => {
        const body = document.getElementById('reply-body').value.trim();
        if (!body) { GMK.toast('评论不能为空', 'error'); return; }
        try {
          await api('/repos/' + owner + '/' + repo + '/issues/' + num + '/comments', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: body })
          });
          renderIssueDetail(mount, owner, repo, num);
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
  }
  async function renderPulls(mount, owner, repo) {
    const state = (location.search.match(/state=(\w+)/) || [])[1] || 'open';
    const d = await api('/repos/' + owner + '/' + repo + '/pulls?state=' + state + '&size=50');
    mount.innerHTML =
      '<div class="git-list-head">' +
      '<div class="g-tabs">' +
      '<button class="g-tab' + (state === 'open' ? ' active' : '') + '" data-s="open">开放</button>' +
      '<button class="g-tab' + (state === 'closed' ? ' active' : '') + '" data-s="closed">已关闭</button>' +
      '<button class="g-tab' + (state === 'merged' ? ' active' : '') + '" data-s="merged">已合并</button>' +
      '</div>' +
      (me.user ? '<button class="g-btn g-btn-primary g-btn-sm" id="new-pr-btn">＋ 发起合并申请</button>' : '') +
      '</div>' +
      '<div id="pr-list"></div>';
    mount.querySelectorAll('[data-s]').forEach(b => {
      b.onclick = () => {
        history.pushState({}, '', '/gitmkc/git/' + owner + '/' + repo + '/pulls?state=' + b.getAttribute('data-s'));
        renderPulls(mount, owner, repo);
      };
    });
    const nb = document.getElementById('new-pr-btn');
    if (nb) nb.onclick = () => go(owner + '/' + repo + '/pulls/new');
    const list = document.getElementById('pr-list');
    if (!d.pulls.length) { list.innerHTML = '<div class="g-empty"><p>没有' + (state === 'open' ? '开放的' : (state === 'merged' ? '已合并的' : '已关闭的')) + '合并申请</p></div>'; return; }
    d.pulls.forEach(p => list.appendChild(issueItem(p, owner, repo, true)));
  }

  async function renderNewPull(mount, owner, repo, r) {
    if (!me.user) { mount.innerHTML = '<div class="g-empty"><p>请先登录</p><button class="g-btn g-btn-primary g-btn-sm" onclick="GMK.login()">登录</button></div>'; return; }
    let forks = [];
    try {
      const my = await api('/myrepos');
      forks = my.repos.filter(x => x.forkOf && x.forkOf.owner === owner && x.forkOf.repo === repo);
    } catch (e) {}
    const headOptions = [];
    headOptions.push({ owner: owner, repo: repo, label: owner + ':' + repo + '（本仓库）' });
    forks.forEach(f => headOptions.push({ owner: me.owner, repo: repo, label: me.owner + ':' + repo + '（我的副本）' }));

    mount.innerHTML =
      '<div class="git-page-head"><h1>发起合并申请</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
      '<div class="g-form-card">' +
      '<div class="g-form-group"><label class="g-form-label">来源分支</label>' +
      '<div class="g-form-row"><select class="g-select" id="np-head-repo"></select>' +
      '<select class="g-select" id="np-head-branch"></select></div></div>' +
      '<div class="g-form-group"><label class="g-form-label">目标分支</label>' +
      '<select class="g-select" id="np-base"></select></div>' +
      '<div class="g-form-group"><label class="g-form-label">标题</label><input class="g-input" id="np-title" maxlength="200"></div>' +
      '<div class="g-form-group"><label class="g-form-label">内容（支持 Markdown）</label><textarea class="g-textarea git-editor" id="np-body"></textarea></div>' +
      '<button class="g-btn g-btn-primary" id="np-ok">创建合并申请</button>' +
      '</div>';

    const hr = document.getElementById('np-head-repo');
    headOptions.forEach((o, i) => {
      const op = document.createElement('option');
      op.value = o.owner + '|' + o.repo; op.textContent = o.label;
      if (i === 0) op.selected = true;
      hr.appendChild(op);
    });
    const bb = document.getElementById('np-base');
    (r.branches || []).forEach(b => {
      const op = document.createElement('option');
      op.value = b.name; op.textContent = b.name;
      if (b.name === (r.branch || 'main')) op.selected = true;
      bb.appendChild(op);
    });
    async function fillHead() {
      const parts = hr.value.split('|');
      const ho = parts[0], hrep = parts[1];
      const hb = document.getElementById('np-head-branch');
      hb.innerHTML = '<option value="">加载中…</option>';
      try {
        const d = await api('/repos/' + ho + '/' + hrep + '/branches');
        hb.innerHTML = '';
        d.branches.forEach(b => {
          const op = document.createElement('option');
          op.value = b.name; op.textContent = b.name;
          hb.appendChild(op);
        });
      } catch (e) { hb.innerHTML = '<option value="">无分支</option>'; }
    }
    hr.onchange = fillHead;
    fillHead();

    document.getElementById('np-ok').onclick = async () => {
      const parts = hr.value.split('|');
      const ho = parts[0], hrep = parts[1];
      const hb = document.getElementById('np-head-branch').value;
      const base = bb.value;
      const title = document.getElementById('np-title').value.trim();
      if (!title) { GMK.toast('请输入标题', 'error'); return; }
      if (!hb) { GMK.toast('请选择来源分支', 'error'); return; }
      try {
        const d = await api('/repos/' + owner + '/' + repo + '/pulls', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: title, body: document.getElementById('np-body').value, base: base, headOwner: ho, headRepo: hrep, headBranch: hb })
        });
        GMK.toast('已创建 #' + d.number);
        go(owner + '/' + repo + '/pulls/' + d.number);
      } catch (e) { GMK.toast(e.message, 'error'); }
    };
  }

  async function renderPullDetail(mount, owner, repo, num) {
    const d = await api('/repos/' + owner + '/' + repo + '/pulls/' + num);
    const p = d.pull;
    // 仓库可写（作者/协作者/管理员）即可合并与关闭，服务端另有兜底
    const canManage = d.mine || !!(gRepo && gRepo.canWrite);
    mount.innerHTML =
      '<div class="git-detail-head">' +
      '<h1 class="git-detail-title">' + esc(p.title) + ' <span class="git-detail-num">#' + p.number + '</span></h1>' +
      '<div class="git-detail-meta"><span class="git-state git-state-' + p.state + '">' +
      (p.state === 'open' ? '● 开放' : (p.state === 'merged' ? '✓ 已合并' : '● 已关闭')) + '</span>' +
      ' ' + esc(p.authorName || p.author) + ' 想合并 <b>' + esc(p.headOwner + ':' + p.headBranch) + '</b> 到 <b>' + esc(p.base) + '</b>' +
      (p.state === 'merged' && p.mergedBy ? ' · 由 ' + esc(p.mergedBy) + ' 合并' : '') + '</div>' +
      '<div class="git-detail-actions">' +
      (p.state === 'open' ? '<span class="git-mergeable git-mergeable-' + (p.mergeable ? 'ok' : 'no') + '">' + (p.mergeable ? '✓ 可以自动合并' : esc(p.error || '✗ 存在合并冲突')) + '</span>' : '') +
      (canManage && p.state === 'open' ? '<button class="g-btn g-btn-primary g-btn-sm" id="merge-btn">合并</button>' : '') +
      (canManage && p.state === 'open' ? '<button class="g-btn g-btn-sm" id="close-pr-btn">关闭</button>' : '') +
      '</div></div>' +
      '<div class="git-comment git-comment-main">' +
      '<div class="git-comment-author">' + esc(p.authorName || p.author) + ' · ' + fmt(p.createdAt) + '</div>' +
      '<div class="git-markdown">' + (p.body ? GMK.md.render(p.body) : '<span class="git-text-dim">（无内容）</span>') + '</div>' +
      '</div>' +
      '<div id="pr-comments"></div>' +
      '<div id="pr-reply" style="display:none" class="git-reply-box">' +
      '<textarea class="g-textarea" id="pr-reply-body" placeholder="评论这个合并申请…"></textarea>' +
      '<div><button class="g-btn g-btn-primary g-btn-sm" id="pr-reply-ok">发表评论</button></div>' +
      '</div>' +
      '<div class="git-diff-box"><div class="git-diff-title">文件变更</div>' +
      '<pre class="git-diff" id="pr-diff"></pre></div>';

    const cbox = document.getElementById('pr-comments');
    if (p.comments && p.comments.length) {
      p.comments.forEach(c => {
        const box = document.createElement('div');
        box.className = 'git-comment';
        box.innerHTML = '<div class="git-comment-author">' + esc(c.authorName || c.author) + ' · ' + fmt(c.createdAt) + '</div>' +
          '<div class="git-markdown">' + GMK.md.render(c.body) + '</div>';
        cbox.appendChild(box);
      });
    }
    document.getElementById('pr-diff').innerHTML = renderDiff(p.diff || '');

    if (canManage && p.state === 'open') {
      document.getElementById('close-pr-btn').onclick = async () => {
        try {
          await api('/repos/' + owner + '/' + repo + '/pulls/' + num, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: 'closed' })
          });
          renderPullDetail(mount, owner, repo, num);
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
      const mb = document.getElementById('merge-btn');
      mb.onclick = async () => {
        if (!confirm('确定合并 #' + num + ' 到 ' + p.base + ' 分支吗？')) return;
        mb.disabled = true; mb.textContent = '合并中…';
        try {
          await api('/repos/' + owner + '/' + repo + '/pulls/' + num + '/merge', { method: 'POST' });
          GMK.toast('已合并');
          renderPullDetail(mount, owner, repo, num);
        } catch (e) {
          GMK.toast(e.message, 'error');
          mb.disabled = false; mb.textContent = '合并';
        }
      };
    }
    if (me.user) {
      const cb = document.createElement('button');
      cb.className = 'g-btn g-btn-sm';
      cb.textContent = '💬 评论';
      cb.onclick = () => { const r = document.getElementById('pr-reply'); r.style.display = r.style.display === 'none' ? '' : 'none'; };
      mount.querySelector('.git-detail-actions').appendChild(cb);
      document.getElementById('pr-reply-ok').onclick = async () => {
        const body = document.getElementById('pr-reply-body').value.trim();
        if (!body) { GMK.toast('评论不能为空', 'error'); return; }
        try {
          await api('/repos/' + owner + '/' + repo + '/pulls/' + num + '/comments', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: body })
          });
          renderPullDetail(mount, owner, repo, num);
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }
  }

  async function renderReleases(mount, owner, repo) {
    const d = await api('/repos/' + owner + '/' + repo + '/releases');
    mount.innerHTML =
      '<div class="git-list-head">' +
      '<h2 class="git-sec-title" style="margin:0">版本发布</h2>' +
      (canW(owner) ? '<button class="g-btn g-btn-primary g-btn-sm" id="new-rel-btn">＋ 发布新版本</button>' : '') +
      '</div>' +
      '<div id="rel-list"></div>';
    const nb = document.getElementById('new-rel-btn');
    if (nb) nb.onclick = () => go(owner + '/' + repo + '/releases/new');
    const list = document.getElementById('rel-list');
    if (!d.releases.length) {
      list.innerHTML = '<div class="g-empty"><p>还没有版本发布。点击「发布新版本」为代码打标签。</p></div>';
      return;
    }
    d.releases.forEach(rel => {
      const box = document.createElement('div');
      box.className = 'git-release-item';
      box.innerHTML =
        '<div class="git-release-tag">🏷 ' + esc(rel.tag) + '</div>' +
        '<div class="git-release-name">' + esc(rel.name || rel.tag) + '</div>' +
        '<div class="git-release-meta">' + esc(rel.authorName || rel.author) + ' 发布于 ' + fmt(rel.createdAt) + '</div>' +
        '<div class="git-markdown git-release-body">' + (rel.body ? GMK.md.render(rel.body) : '') + '</div>' +
        (rel.assets && rel.assets.length ? '<div class="git-release-assets">' +
          rel.assets.map(a => '<a class="git-asset" href="/gitmkc/git/api/repos/' + owner + '/' + repo + '/releases/' + rel.id + '/assets/' + encodeURIComponent(a.name) + '" download>📦 ' + esc(a.name) + ' (' + fmtSize(a.size) + ')</a>').join('') +
          '</div>' : '') +
        (canW(owner) ? '<div class="git-release-actions"><button class="g-btn g-btn-ghost g-btn-sm git-rel-del" data-id="' + rel.id + '">删除</button></div>' : '');
      const del = box.querySelector('.git-rel-del');
      if (del) {
        del.onclick = async () => {
          if (!confirm('确定删除版本 ' + rel.tag + ' 吗？')) return;
          try {
            await api('/repos/' + owner + '/' + repo + '/releases/' + rel.id, { method: 'DELETE' });
            GMK.toast('已删除');
            renderReleases(mount, owner, repo);
          } catch (e) { GMK.toast(e.message, 'error'); }
        };
      }
      list.appendChild(box);
    });
  }

  async function renderNewRelease(mount, owner, repo, r) {
    // canWrite 已升级时按它判定，老数据回退到作者判定
    if (!canW(owner, r)) { mount.innerHTML = '<div class="g-empty"><p>没有仓库写权限，无法发布新版本。</p></div>'; return; }
    const rel = await api('/repos/' + owner + '/' + repo + '/releases');
    mount.innerHTML =
      '<div class="git-page-head"><h1>发布新版本</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
      '<div class="g-form-card">' +
      '<div class="g-form-group"><label class="g-form-label">标签名</label>' +
      '<input class="g-input" id="nr-tag" list="rel-tags" placeholder="v1.0.0">' +
      '<datalist id="rel-tags">' + (rel.tags || []).map(t => '<option value="' + esc(t.name) + '">').join('') + '</datalist>' +
      '<div class="g-form-hint">若标签不存在，将自动从目标分支创建。</div></div>' +
      '<div class="g-form-group"><label class="g-form-label">目标分支</label>' +
      '<select class="g-select" id="nr-target">' + (r.branches || []).map(b => '<option value="' + esc(b.name) + '">' + esc(b.name) + '</option>').join('') + '</select></div>' +
      '<div class="g-form-group"><label class="g-form-label">标题</label><input class="g-input" id="nr-name" maxlength="200"></div>' +
      '<div class="g-form-group"><label class="g-form-label">发布说明（支持 Markdown）</label><textarea class="g-textarea git-editor" id="nr-body"></textarea></div>' +
      '<div class="g-form-group"><label class="g-form-label">附件</label>' +
      '<input type="file" id="nr-file" multiple>' +
      '<div class="git-asset-pending" id="nr-assets"></div></div>' +
      '<button class="g-btn g-btn-primary" id="nr-ok">发布新版本</button>' +
      '</div>';

    const pending = [];
    const fileInput = document.getElementById('nr-file');
    const assetsBox = document.getElementById('nr-assets');
    fileInput.addEventListener('change', () => {
      Array.from(fileInput.files).forEach(f => {
        const reader = new FileReader();
        reader.onload = () => {
          pending.push({ name: f.name, data: String(reader.result).split(',')[1] });
          assetsBox.innerHTML = pending.map(a => '<span class="git-asset-pending-item">📦 ' + esc(a.name) + '</span>').join('');
        };
        reader.readAsDataURL(f);
      });
      fileInput.value = '';
    });

    document.getElementById('nr-ok').onclick = async () => {
      const tag = document.getElementById('nr-tag').value.trim();
      if (!tag) { GMK.toast('请输入标签名', 'error'); return; }
      const btn = document.getElementById('nr-ok');
      btn.disabled = true; btn.textContent = '发布中…';
      try {
        await api('/repos/' + owner + '/' + repo + '/releases', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag: tag,
            target: document.getElementById('nr-target').value,
            name: document.getElementById('nr-name').value.trim(),
            body: document.getElementById('nr-body').value,
            assets: pending
          })
        });
        GMK.toast('已发布 ' + tag);
        go(owner + '/' + repo + '/releases');
      } catch (e) {
        GMK.toast(e.message, 'error');
        btn.disabled = false; btn.textContent = '发布新版本';
      }
    };
  }

  async function renderCompare(mount, owner, repo, r) {
    const names = (r.branches || []).map(b => b.name);
    const cur = r.branch || 'main';
    if (names.length < 2) {
      mount.innerHTML =
        '<div class="git-page-head"><h1>对比分支</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
        '<div class="g-empty"><p>该仓库目前只有一个分支，没有可对比的对象。</p></div>';
      return;
    }
    const defB = names.find(n => n !== cur) || names[0];
    const opts = n => names.map(b => '<option value="' + esc(b) + '"' + (b === n ? ' selected' : '') + '>' + esc(b) + '</option>').join('');
    mount.innerHTML =
      '<div class="git-page-head"><h1>对比分支</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
      '<div class="git-compare-box g-form-card">' +
      '<div class="g-form-row" style="align-items:flex-end;gap:12px;flex-wrap:wrap">' +
      '<div><div class="g-form-label">基准分支</div>' +
      '<select class="g-select" id="cmp-a" style="min-width:170px">' + opts(cur) + '</select></div>' +
      '<div><div class="g-form-label">对比分支</div>' +
      '<select class="g-select" id="cmp-b" style="min-width:170px">' + opts(defB) + '</select></div>' +
      '<button class="g-btn g-btn-primary" id="cmp-go">改动对比</button>' +
      '</div></div>' +
      '<div id="cmp-result"></div>';

    document.getElementById('cmp-go').onclick = async () => {
      const a = document.getElementById('cmp-a').value;
      const b = document.getElementById('cmp-b').value;
      if (!a || !b) { GMK.toast('请选择两个分支', 'error'); return; }
      if (a === b) { GMK.toast('请选择两个不同的分支进行对比', 'error'); return; }
      const btn = document.getElementById('cmp-go');
      const box = document.getElementById('cmp-result');
      btn.disabled = true; btn.textContent = '对比中…';
      try {
        const d = await api('/repos/' + owner + '/' + repo + '/compare?a=' + encodeURIComponent(a) + '&b=' + encodeURIComponent(b));
        box.innerHTML =
          '<div class="git-diff-box" style="margin-top:18px">' +
          '<div class="git-diff-title">对比结果</div>' +
          '<div class="git-cmp-summary" style="padding:10px 14px;font-size:13px;background:var(--g-card);border:1px solid var(--g-border);border-bottom:none;border-radius:12px 12px 0 0">' +
          '分支 <b>' + esc(d.a || a) + '</b> 领先 <b>' + esc(d.b || b) + '</b> ' + (d.count || 0) + ' 次提交</div>' +
          '<pre class="git-diff">' + renderDiff(d.diff || '') + '</pre>' +
          '</div>';
      } catch (e) {
        GMK.toast(e.message, 'error');
        box.innerHTML = '';
      }
      btn.disabled = false; btn.textContent = '改动对比';
    };
  }

  async function renderSettings(mount, owner, repo, r) {
    if (!me.user || !canW(owner, r)) { mount.innerHTML = '<div class="g-empty"><p>没有仓库写权限，无法访问设置。</p></div>'; return; }
    const isOwner = !!me.user && me.owner === owner;
    mount.innerHTML =
      '<div class="git-page-head"><h1>仓库设置</h1><p>' + esc(owner + '/' + repo) + '</p></div>' +
      (isOwner ?
        '<div class="g-form-card">' +
        '<h3 class="git-card-title">基本信息</h3>' +
        '<div class="g-form-group"><label class="g-form-label">描述</label>' +
        '<input class="g-input" id="st-desc" maxlength="500" value="' + esc(r.description || '') + '"></div>' +
        '<div class="g-form-group"><label class="g-form-label">可见性</label>' +
        '<label class="g-radio"><input type="radio" name="st-vis" value="public"' + (r.visibility !== 'private' ? ' checked' : '') + '> 公开</label>　' +
        '<label class="g-radio"><input type="radio" name="st-vis" value="private"' + (r.visibility === 'private' ? ' checked' : '') + '> 私有</label></div>' +
        '<div class="g-form-group"><label class="g-form-label">默认分支</label>' +
        '<select class="g-select" id="st-branch">' + (r.branches || []).map(b => '<option value="' + esc(b.name) + '"' + (b.name === (r.branch || 'main') ? ' selected' : '') + '>' + esc(b.name) + '</option>').join('') + '</select></div>' +
        '<button class="g-btn g-btn-primary" id="st-ok">保存设置</button>' +
        '</div>' : '') +
      (isOwner ? '' : '<p class="git-form-hint">你是该仓库的协作者：可管理协作者，基本信息和删除仓库仅仓库作者可见。</p>') +
      '<div class="g-form-card git-cfg-box">' +
      '<h3 class="git-card-title">协作者</h3>' +
      '<p class="git-form-hint">协作者可以推送代码并管理反馈 / 合并申请 / 版本发布。</p>' +
      '<div id="collab-list"></div>' +
      '<div class="g-form-row" style="margin-top:10px">' +
      '<input class="g-input" id="collab-add" placeholder="用户名" maxlength="64" style="flex:1;min-width:150px">' +
      '<button class="g-btn g-btn-primary g-btn-sm" id="collab-add-btn">添加</button>' +
      '</div></div>' +
      (isOwner ?
        '<div class="g-form-card git-cfg-box">' +
        '<h3 class="git-card-title">自动通知(Webhook)</h3>' +
        '<p class="git-form-hint">仓库发生推送、反馈、合并申请等事件时，会以 JSON POST 通知到以下地址。</p>' +
        '<div id="web-list"></div>' +
        '<div class="g-form-row" style="margin-top:10px">' +
        '<input class="g-input" id="web-add" placeholder="https://example.com/hook" maxlength="500" style="flex:1;min-width:150px">' +
        '<button class="g-btn g-btn-primary g-btn-sm" id="web-add-btn">添加</button>' +
        '</div></div>' +
        '<div class="g-form-card git-danger">' +
        '<h3 class="git-card-title">危险区</h3>' +
        '<p class="git-form-hint">删除仓库将同时移除所有提交、反馈、合并申请与版本发布，且不可恢复。</p>' +
        '<button class="g-btn g-btn-danger" id="st-del">删除该仓库</button>' +
        '</div>' : '');

    if (isOwner) {
      document.getElementById('st-ok').onclick = async () => {
        try {
          await api('/repos/' + owner + '/' + repo + '/settings', {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              description: document.getElementById('st-desc').value.trim(),
              visibility: document.querySelector('input[name="st-vis"]:checked').value,
              defaultBranch: document.getElementById('st-branch').value
            })
          });
          GMK.toast('设置已保存');
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
      document.getElementById('st-del').onclick = async () => {
        if (!confirm('确定删除 ' + owner + '/' + repo + ' 吗？此操作不可恢复！')) return;
        const typed = prompt('再次输入仓库名 ' + repo + ' 以确认删除：');
        if (typed !== repo) { GMK.toast('仓库名不匹配，已取消', 'error'); return; }
        try {
          await api('/repos/' + owner + '/' + repo + '/delete', { method: 'DELETE' });
          GMK.toast('仓库已删除');
          go('');
        } catch (e) { GMK.toast(e.message, 'error'); }
      };
    }

    // 协作者管理：列出 / 添加 / 移除（操作后本地同步并刷新列表）
    function renderCollabList() {
      const box = document.getElementById('collab-list');
      if (!box) return;
      const cs = r.collaborators || [];
      if (!cs.length) { box.innerHTML = '<p class="git-form-hint">还没有协作者。输入用户名添加。</p>'; return; }
      box.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px">' +
        cs.map(u => '<span class="git-mini-tag" style="display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 14px;border:1px solid var(--g-border);border-radius:999px;font-size:12.5px">' + esc(u) +
          '<button class="g-btn g-btn-ghost g-btn-sm git-mini-rm" data-u="' + esc(u) + '">移除</button></span>').join('') +
        '</div>';
      box.querySelectorAll('.git-mini-rm').forEach(b => {
        b.onclick = async () => {
          const u = b.getAttribute('data-u');
          try {
            await api('/repos/' + owner + '/' + repo + '/settings/collab', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'rm', login: u })
            });
            r.collaborators = (r.collaborators || []).filter(x => x !== u);
            renderCollabList();
            GMK.toast('已移除协作者 ' + u);
          } catch (e) { GMK.toast(e.message, 'error'); }
        };
      });
    }
    renderCollabList();
    const collabInput = document.getElementById('collab-add');
    const collabBtn = document.getElementById('collab-add-btn');
    if (collabInput && collabBtn) {
      const doAddCollab = async () => {
        const u = collabInput.value.trim();
        if (!u) { GMK.toast('请输入用户名', 'error'); return; }
        collabBtn.disabled = true;
        try {
          await api('/repos/' + owner + '/' + repo + '/settings/collab', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'add', login: u })
          });
          r.collaborators = r.collaborators || [];
          if (r.collaborators.indexOf(u) === -1) r.collaborators.push(u);
          collabInput.value = '';
          renderCollabList();
          GMK.toast('已添加协作者 ' + u);
        } catch (e) { GMK.toast(e.message, 'error'); }
        collabBtn.disabled = false;
      };
      collabBtn.onclick = doAddCollab;
      collabInput.addEventListener('keydown', e => { if (e.key === 'Enter') doAddCollab(); });
    }

    // Webhook：仅作者可见，列出 / 添加 / 删除 https 地址
    if (isOwner) {
      const webUrls = Array.isArray(r.webhooks) ? r.webhooks.slice() : [];
      function renderWebList() {
        const box = document.getElementById('web-list');
        if (!box) return;
        if (!webUrls.length) { box.innerHTML = '<p class="git-form-hint">还没有自动通知(Webhook)。添加一个 https:// 开头的地址即可接收仓库事件。</p>'; return; }
        box.innerHTML = webUrls.map(url =>
          '<div class="git-web-row" style="display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:6px">' +
          '<code class="git-web-url" style="word-break:break-all;font-size:12px;color:var(--g-text-dim)">' + esc(url) + '</code>' +
          '<button class="g-btn g-btn-ghost g-btn-sm git-web-rm" data-u="' + esc(url) + '" style="flex:none">删除</button>' +
          '</div>').join('');
        box.querySelectorAll('.git-web-rm').forEach(b => {
          b.onclick = async () => {
            const u = b.getAttribute('data-u');
            try {
              await api('/repos/' + owner + '/' + repo + '/settings/webhook', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'rm', url: u })
              });
              const idx = webUrls.indexOf(u);
              if (idx > -1) webUrls.splice(idx, 1);
              renderWebList();
              GMK.toast('已删除自动通知(Webhook)');
            } catch (e) { GMK.toast(e.message, 'error'); }
          };
        });
      }
      renderWebList();
      const webInput = document.getElementById('web-add');
      const webBtn = document.getElementById('web-add-btn');
      const doAddWeb = async () => {
        const v = webInput.value.trim();
        if (!/^https:\/\//i.test(v)) { GMK.toast('请输入 https:// 开头的完整 URL', 'error'); return; }
        webBtn.disabled = true;
        try {
          await api('/repos/' + owner + '/' + repo + '/settings/webhook', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'add', url: v })
          });
          if (webUrls.indexOf(v) === -1) webUrls.push(v);
          webInput.value = '';
          renderWebList();
          GMK.toast('已添加自动通知(Webhook)');
        } catch (e) { GMK.toast(e.message, 'error'); }
        webBtn.disabled = false;
      };
      webBtn.onclick = doAddWeb;
      webInput.addEventListener('keydown', e => { if (e.key === 'Enter') doAddWeb(); });
    }
  }

  function renderDiff(text) {
    if (!text) return '<div class="git-empty-tip">（无文件变更）</div>';
    const lines = text.split('\n');
    const out = [];
    for (const line of lines) {
      if (/^diff --git/.test(line)) {
        out.push('<div class="git-diff-file">' + esc(line) + '</div>');
      } else if (/^@@/.test(line)) {
        out.push('<div class="git-diff-hunk">' + esc(line) + '</div>');
      } else if (/^\+/.test(line)) {
        out.push('<div class="git-diff-add">' + esc(line) + '</div>');
      } else if (/^-/.test(line)) {
        out.push('<div class="git-diff-del">' + esc(line) + '</div>');
      } else if (/^(index |new file|deleted file|rename |similarity )/.test(line)) {
        out.push('<div class="git-diff-meta">' + esc(line) + '</div>');
      } else {
        out.push('<div class="git-diff-ctx">' + esc(line) + '</div>');
      }
    }
    return out.join('');
  }

  render();
})();
