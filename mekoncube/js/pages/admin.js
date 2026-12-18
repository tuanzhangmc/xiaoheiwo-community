let _token = localStorage.getItem('admin_token');
const META = {
  banners:    { name: 'Banner 轮播', fields: ['title', 'image', 'link', 'sort', 'status'] },
  projects:   { name: '项目',        fields: ['category_id', 'name', 'slug', 'summary', 'cover', 'tags', 'status', 'year', 'links', 'screenshots', 'featured', 'sort'] },
  devlogs:    { name: '开发日志',    fields: ['title', 'category', 'summary', 'content', 'status'] },
  links:      { name: '外链',        fields: ['label', 'url', 'icon', 'sort', 'status'] },
  project_categories: { name: '项目分类', fields: ['name', 'slug', 'sort'] },
  site_info:  { name: '站点信息',    fields: ['key', 'value'] },
};

async function AdminApp(root) {
  if (!_token) return renderLogin(root);
  const me = await api.me();
  if (me.code !== 0) { _token = null; localStorage.removeItem('admin_token'); return renderLogin(root); }

  root.innerHTML = `
    <div class="admin-shell">
      <aside class="admin-side">
        <div class="brand">墨核立方 <small>管理后台</small></div>
        <a data-tab="banners" data-link="#/admin/banners">${ICONS.refresh} Banner</a>
        <a data-tab="projects" data-link="#/admin/projects">${ICONS.box} 项目</a>
        <a data-tab="devlogs" data-link="#/admin/devlogs">${ICONS.note} 日志</a>
        <a data-tab="links" data-link="#/admin/links">${ICONS.link} 外链</a>
        <a data-tab="project_categories" data-link="#/admin/project_categories">${ICONS.tag} 分类</a>
        <a data-tab="site_info" data-link="#/admin/site_info">${ICONS.settings} 站点信息</a>
        <div class="spacer"></div>
        <a data-tab="password" data-link="#/admin/password">${ICONS.key} 修改密码</a>
        <a id="logout-btn">${ICONS.logout} 退出登录</a>
        <a data-link="#/" style="color:var(--ink-3)">${ICONS.home} 返回官网</a>
      </aside>
      <main class="admin-main" id="admin-main">
        <div class="spinner"></div>
      </main>
    </div>
  `;

  const tab = (location.hash.split('/')[2] || 'banners');
  root.querySelectorAll('.admin-side a[data-tab]').forEach(a => {
    a.classList.toggle('on', a.dataset.tab === tab);
  });

  document.getElementById('logout-btn').onclick = async () => {
    await api.logout();
    _token = null; localStorage.removeItem('admin_token');
    location.hash = '#/admin'; renderAdmin();
  };

  const main = document.getElementById('admin-main');
  const seg = location.hash.split('/')[2];
  switch (seg) {
    case 'projects':           return renderCrud(main, 'projects', { markdown: ['description'] });
    case 'devlogs':            return renderCrud(main, 'devlogs', { markdown: ['content'] });
    case 'banners':            return renderCrud(main, 'banners');
    case 'links':              return renderCrud(main, 'links');
    case 'project_categories': return renderCrud(main, 'project_categories');
    case 'site_info':          return renderCrud(main, 'site_info');
    case 'password':           return renderPassword(main);
    default:                   return renderCrud(main, 'banners');
  }
}

/* 登录页（参考 HMCL JFXD */
async function renderLogin(root) {
  // 后端 /api/admin/config 已公开，登录前可拉
  const cfg = (await api.config().catch(() => ({ data: null }))).data ?? {};

  root.innerHTML = `
    <div class="auth-wrap">
      <div class="auth-shell">
        <div class="auth-head">
          <div class="auth-brand">
            <img src="assets/logo.jpg" alt="墨核立方">
          </div>
          <h1>墨核立方 · 管理后台</h1>
          <p class="sub">登录后管理项目、日志、外链与站点配置</p>
        </div>

        <div class="auth-body">
          <form id="login-form" novalidate>
            <div class="field-group">
              <input id="f-username" name="username" type="text"
                     autocomplete="username" required placeholder="账号"
                     aria-label="账号">
              <label for="f-username">账号</label>
            </div>
            <div class="field-group">
              <input id="f-password" name="password" type="password"
                     autocomplete="current-password" required placeholder="密码"
                     aria-label="密码">
              <label for="f-password">密码</label>
              <button type="button" class="pw-toggle" id="pw-toggle" aria-label="显示密码" tabindex="-1">
                ${ICONS.eyeOff}
              </button>
            </div>

            <div id="login-hint" class="loading-hint" style="display:none"></div>

            <div id="login-err" class="loading-err" style="display:none">
              ${ICONS.alert}
              <span class="loading-err__text"></span>
            </div>

            <button type="submit" class="loading-btn" id="loading-btn" disabled>
              <span class="loading-btn__fill"></span>
              <span class="loading-btn__content">登 录</span>
            </button>
          </form>

          ${cfg.githubEnabled ? `
            <div class="auth-divider"><span>或通过第三方登录</span></div>
            <button class="gh-btn" id="gh-login">
              ${ICONS.github}
              <span>使用 GitHub 登录</span>
            </button>
          ` : ''}
        </div>

        <div class="auth-actions">
          <a class="auth-link" data-link="#/">${ICONS.home} 返回首页</a>
        </div>

        <div class="auth-foot">© 墨核立方 · 独立开发者 · MEKON CUBE</div>
      </div>
    </div>
  `;

  if (cfg.githubEnabled) {
    document.getElementById('gh-login').onclick = () => {
      window.location.href = '/api/admin/github';
    };
  }

  // 密码可见切换（HMCL JFXPasswordField 的可见切换增强版）
  const pwInput = document.getElementById('f-password');
  const pwToggle = document.getElementById('pw-toggle');
  pwToggle.onclick = () => {
    const show = pwInput.type === 'password';
    pwInput.type = show ? 'text' : 'password';
    pwToggle.innerHTML = show ? ICONS.eye : ICONS.eyeOff;
    pwToggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  };

  // 客户端 RequiredValidator 等价：空值立即反馈，避免无谓提交
  const inputs = root.querySelectorAll('#login-form input');
  const btn = document.getElementById('loading-btn');
  const errBox = document.getElementById('login-err');
  const errText = errBox.querySelector('.loading-err__text');
  const hintBox = document.getElementById('login-hint');

  function validate() {
    const u = document.getElementById('f-username').value.trim();
    const p = pwInput.value;
    btn.disabled = !u || !p;
    errBox.style.display = 'none';
  }
  inputs.forEach(i => {
    i.addEventListener('input', validate);
    i.addEventListener('blur', validate);
  });
  validate();

  // HintPane 工具（HMCL HintPane INFO/WARNING/ERROR 复刻）
  function showHint(msg, type = 'info') {
    if (!msg) { hintBox.style.display = 'none'; return; }
    hintBox.style.display = 'flex';
    hintBox.className = 'loading-hint ' + type;
    hintBox.innerHTML = msg;
  }
  function showError(msg) {
    if (!msg) { errBox.style.display = 'none'; return; }
    errBox.style.display = 'flex';
    errText.textContent = msg;
    // 失败后抖动一次强调
    errBox.classList.remove('shake'); void errBox.offsetWidth; errBox.classList.add('shake');
  }

  // 提交（等价 HMCL ClassicAccountLoginDialog#onAccept）
  document.getElementById('login-form').onsubmit = async e => {
    e.preventDefault();
    const username = document.getElementById('f-username').value.trim();
    const password = pwInput.value;

    if (!username || !password) { showError('请填写账号和密码'); return; }

    showHint('');
    showError('');
    btn.classList.add('is-loading');
    btn.classList.remove('is-success');

    try {
      const res = await api.login(username, password);
      if (res.code === 0 && res.data && res.data.token) {
        btn.classList.add('is-success');
        _token = res.data.token;
        localStorage.setItem('admin_token', _token);
        // 通过 hash 路由回到 admin 主页，让 AdminApp 走正常渲染
        setTimeout(() => { location.hash = '#/admin/banners'; }, 300);
      } else {
        btn.classList.remove('is-loading');
        showError(res.message || '账号或密码错误');
      }
    } catch {
      btn.classList.remove('is-loading');
      showError('网络错误，请稍后重试');
    }
  };

  // Esc 返回官网（HMCL onEscPressed 模式）
  const onKey = e => {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', onKey);
      if (location.hash.startsWith('#/admin')) location.hash = '#/';
    }
  };
  document.addEventListener('keydown', onKey);
  root._loginKeyHandler = onKey;

  // 自动聚焦账号
  document.getElementById('f-username').focus();
}

async function renderCrud(main, table, opts = {}) {
  const meta = META[table];
  const cols = meta.fields.slice(0, 5);

  // 站点信息表不适合用行首勾选 + 批量删除
  const supportBatch = table !== 'site_info';

  main.innerHTML = `
    <header>
      <h1>${meta.name}管理</h1>
      <button class="btn primary" id="btn-new">${ICONS.plus} 新建</button>
    </header>

    <div class="admin-toolbar card">
      <div class="search-wrap">
        ${ICONS.search}
        <input id="search-input" placeholder="搜索${meta.name}…" autocomplete="off">
      </div>
      <div class="right">
        <span class="count" id="result-count">…</span>
        <button class="btn" id="btn-batch-del" disabled>${ICONS.trash} 批量删除</button>
        <button class="btn" id="btn-refresh">${ICONS.refresh}</button>
      </div>
    </div>

    <div class="card" style="padding:0;overflow:auto">
      <table class="tbl" style="min-width:640px">
        <thead><tr id="tbl-head"></tr></thead>
        <tbody id="tbl-body"><tr><td colspan="99"><div class="spinner"></div></td></tr></tbody>
      </table>
    </div>

    <div id="pager"></div>
    <div id="form-pane" style="display:none;margin-top:22px"></div>
  `;

  const state = {
    page: 1, size: 10,
    q: '', sort: cols[0], order: 'asc',
    selected: new Set(),
  };

  document.getElementById('btn-new').onclick = () => showForm({}, true);
  document.getElementById('btn-refresh').onclick = () => refresh();

  let searchTimer;
  document.getElementById('search-input').oninput = (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = e.target.value.trim();
      state.page = 1;
      refresh();
    }, 300);
  };

  document.getElementById('btn-batch-del').onclick = async () => {
    const ids = [...state.selected];
    if (!ids.length) return;
    if (!confirm(`确认删除 ${ids.length} 条记录？此操作不可撤销`)) return;
    let ok = 0;
    for (const id of ids) {
      const res = await api.remove(table, id);
      if (res.code === 0) ok++;
    }
    state.selected.clear();
    utils.toast(`已删除 ${ok}/${ids.length} 条`);
    refresh();
  };

  await refresh();

  async function refresh() {
    const { data } = await api.list(table);
    const raw = data?.list ?? [];

    // 客户端筛选 + 排序 + 分页（后端若支持 q/sort 参数亦兼容）
    let list = raw;
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter(r => cols.some(c => {
        const v = r[c];
        if (v == null) return false;
        return String(v).toLowerCase().includes(q);
      }));
    }
    if (state.sort) {
      const s = state.sort, ord = state.order;
      list = [...list].sort((a, b) => {
        let x = a[s], y = b[s];
        if (typeof x === 'object') x = JSON.stringify(x);
        if (typeof y === 'object') y = JSON.stringify(y);
        if (x == null) x = '';
        if (y == null) y = '';
        const r = x > y ? 1 : x < y ? -1 : 0;
        return ord === 'asc' ? r : -r;
      });
    }

    const total = list.length;
    const pages = Math.max(1, Math.ceil(total / state.size));
    if (state.page > pages) state.page = pages;
    const start = (state.page - 1) * state.size;
    const pageList = list.slice(start, start + state.size);

    // 表头（渲染一次）
    const head = document.getElementById('tbl-head');
    if (!head.dataset.rendered) {
      head.innerHTML = `
        <th style="width:44px" id="th-check">
          ${supportBatch ? `<input type="checkbox" id="select-all">` : ''}
        </th>
        ${cols.map(c => `
          <th data-col="${c}" class="${c === state.sort ? 'sorted' : ''}">
            <span class="th-label">${labelOf(c)}</span>
            <span class="th-icon" data-thicon="${c}">${sortIconHTML(c)}</span>
          </th>
        `).join('')}
        <th style="width:120px;text-align:right">操作</th>
      `;
      head.dataset.rendered = '1';
      head.querySelectorAll('th[data-col]').forEach(th => {
        th.onclick = () => {
          const col = th.dataset.col;
          if (state.sort === col) state.order = state.order === 'asc' ? 'desc' : 'asc';
          else { state.sort = col; state.order = 'asc'; }
          refresh();
        };
      });
    } else {
      // 更新表头排序标记
      head.querySelectorAll('th[data-col]').forEach(th => {
        const col = th.dataset.col;
        th.classList.toggle('sorted', col === state.sort);
        const ic = th.querySelector('[data-thicon]');
        if (ic) ic.innerHTML = sortIconHTML(col);
      });
    }

    // 结果计数
    document.getElementById('result-count').textContent =
      `${start + 1}-${Math.min(start + state.size, total)} / 共 ${total} 条`;

    const body = document.getElementById('tbl-body');
    if (!pageList.length) {
      body.innerHTML = `<tr><td colspan="99">${emptyState({
        icon: 'empty',
        title: raw.length ? '无匹配结果' : '暂无数据',
        desc: raw.length ? '试试调整搜索关键词' : `点击右上角「新建」添加第一条记录`,
        compact: true,
      })}</td></tr>`;
    } else {
      body.innerHTML = pageList.map(row => {
        const checked = state.selected.has(row.id) ? ' checked' : '';
        return `
          <tr data-id="${row.id}">
            <td class="row-check">${supportBatch ? `<input type="checkbox" data-check="${row.id}"${checked}>` : ''}</td>
            ${cols.map(c => `<td>${cellFmt(c, row[c])}</td>`).join('')}
            <td>
              <div class="row-actions">
                <button class="icon-btn" data-act="edit" data-id="${row.id}">${ICONS.edit}</button>
                <button class="icon-btn danger" data-act="del" data-id="${row.id}">${ICONS.trash}</button>
              </div>
            </td>
          </tr>`;
      }).join('');
    }

    // 行操作
    body.querySelectorAll('button[data-act]').forEach(b => {
      b.onclick = async () => {
        const id = b.dataset.id, act = b.dataset.act;
        if (act === 'edit') {
          const { data: row } = await api.get(table, id);
          showForm(row, false);
        } else {
          const row = pageList.find(r => r.id == id);
          const label = row ? (row.title || row.name || row.label || row.key || `ID ${id}`) : `ID ${id}`;
          if (!confirm(`确认删除「${label}」？此操作不可撤销`)) return;
          const res = await api.remove(table, id);
          if (res.code === 0) {
            state.selected.delete(id);
            utils.toast('已删除');
            refresh();
          } else {
            utils.toast(res.message || '删除失败', true);
          }
        }
      };
    });

    // 行首 checkbox
    body.querySelectorAll('input[data-check]').forEach(cb => {
      cb.onchange = () => {
        const id = cb.dataset.check;
        if (cb.checked) state.selected.add(id); else state.selected.delete(id);
        syncCheckState();
      };
    });

    // 全选
    const all = document.getElementById('select-all');
    if (all) {
      all.checked = pageList.length > 0 && pageList.every(r => state.selected.has(r.id));
      all.indeterminate = pageList.some(r => state.selected.has(r.id)) && !all.checked;
      all.onchange = () => {
        if (all.checked) pageList.forEach(r => state.selected.add(r.id));
        else pageList.forEach(r => state.selected.delete(r.id));
        // 就地更新，不重拉数据
        body.querySelectorAll('input[data-check]').forEach(cb => {
          cb.checked = all.checked;
        });
        syncCheckState();
      };
    }

    syncCheckState();
    renderPager(total);
  }

  function sortIconHTML(col) {
    if (col !== state.sort) return ICONS.sortIdle;
    return state.order === 'asc' ? ICONS.sortAsc : ICONS.sortDesc;
  }

  function syncCheckState() {
    const btn = document.getElementById('btn-batch-del');
    if (!btn) return;
    const n = state.selected.size;
    btn.disabled = n === 0;
    btn.classList.toggle('btn-danger-on', n > 0);
    btn.innerHTML = `${ICONS.trash} 批量删除${n ? ' (' + n + ')' : ''}`;
  }

  function renderPager(total) {
    const el = document.getElementById('pager');
    if (total <= state.size) { el.innerHTML = ''; return; }
    const pages = Math.ceil(total / state.size);
    const p = state.page;

    // 页码列表（前后各留 1 页，超出用省略）
    const nums = [];
    for (let i = 1; i <= pages; i++) {
      if (i === 1 || i === pages || Math.abs(i - p) <= 1) nums.push(i);
      else if (nums[nums.length - 1] !== '…') nums.push('…');
    }

    el.innerHTML = `
      <button class="page-btn" data-page="prev" ${p <= 1 ? 'disabled' : ''}>${ICONS.chevronL}</button>
      ${nums.map(n => n === '…'
        ? `<span class="page-ellipsis">…</span>`
        : `<button class="page-btn ${n === p ? 'active' : ''}" data-page="${n}">${n}</button>`
      ).join('')}
      <button class="page-btn" data-page="next" ${p >= pages ? 'disabled' : ''}>${ICONS.chevronR}</button>
    `;
    el.querySelectorAll('.page-btn').forEach(b => {
      b.onclick = () => {
        const v = b.dataset.page;
        if (v === 'prev') state.page = Math.max(1, p - 1);
        else if (v === 'next') state.page = Math.min(pages, p + 1);
        else state.page = +v;
        refresh();
      };
    });
  }

  async function showForm(row, isNew) {
    const pane = document.getElementById('form-pane');
    pane.style.display = 'block';
    pane.scrollIntoView({ behavior: 'smooth' });

    let categoryOptions = '';
    if (table === 'projects') {
      const { data: cats } = await api.categories();
      categoryOptions = (cats || []).map(c => `<option value="${c.id}" ${c.id == row.category_id ? 'selected' : ''}>${utils.esc(c.name)}</option>`).join('');
    }

    pane.innerHTML = `
      <div class="card pane">
        <h2>${isNew ? '新建' : '编辑'} ${meta.name}</h2>
        ${meta.fields.map(f => fieldHTML(f, row[f], { table, categoryOptions })).join('')}
        <div class="form-actions">
          <button class="btn" id="btn-cancel">取消</button>
          <button class="btn primary" id="btn-save">${isNew ? '创建' : '保存'}</button>
        </div>
      </div>
    `;

    bindUpload(pane);

    pane.querySelector('#btn-cancel').onclick = () => { pane.style.display = 'none'; };
    pane.querySelector('#btn-save').onclick = async () => {
      const data = {};
      let ok = true;
      meta.fields.forEach(f => {
        const el = pane.querySelector(`[name="${f}"]`);
        if (!el) return;
        if (el.required && !el.value.trim()) { el.style.borderColor = '#dc2626'; ok = false; return; }
        el.style.borderColor = '';
        data[f] = el.value;
      });
      if (!ok) { utils.toast('请填写必填项', true); return; }

      // 类型转换
      ['category_id', 'sort', 'year', 'status', 'featured'].forEach(k => {
        if (data[k] === undefined) return;
        if (['status', 'featured'].includes(k)) data[k] = data[k] === '1' || data[k] === 'true' ? 1 : (data[k] === '0' || data[k] === 'false' ? 0 : data[k]);
        else if (data[k] !== '' && !isNaN(data[k])) data[k] = +data[k];
      });

      const res = isNew ? await api.create(table, data) : await api.update(table, row.id, data);
      if (res.code === 0) { utils.toast(isNew ? '创建成功' : '保存成功'); pane.style.display = 'none'; refresh(); }
      else utils.toast(res.message || '保存失败', true);
    };
  }
}

function labelOf(f) {
  return ({
    title:'标题', image:'图片', link:'跳转链接', sort:'排序', status:'状态', name:'名称', slug:'标识',
    summary:'简介', cover:'封面', tags:'标签', year:'年份', links:'外链(JSON)', screenshots:'截图(JSON)',
    description:'正文', category:'分类', content:'内容', label:'名称', url:'链接', icon:'图标', key:'键', value:'值',
    category_id:'项目分类', featured:'首页推荐',
  })[f] || f;
}

function cellFmt(f, v) {
  if (v == null) return '';
  if (f === 'status') return `<span class="badge ${v}">${utils.statusLabel(v)}</span>`;
  if (f === 'category_id') {
    const c = (store.categories || []).find(x => x.id == v); return c ? utils.esc(c.name) : v;
  }
  if (f === 'featured') return v
    ? `<span class="flag flag-on">${ICONS.check}<span>推荐</span></span>`
    : `<span class="flag flag-off"><span>未推荐</span></span>`;
  if (typeof v === 'object') return utils.esc(JSON.stringify(v));
  const s = String(v);
  return s.length > 60 ? utils.esc(s.slice(0, 60)) + '…' : utils.esc(s);
}

function fieldHTML(f, val, ctx) {
  const v = val == null ? '' : (typeof val === 'object' ? JSON.stringify(val, null, 2) : val);
  const required = ['title', 'name', 'label', 'key', 'url', 'link', 'image', 'cover'].includes(f);
  const lb = labelOf(f);
  if (f === 'category_id') {
    return `<div class="field"><label>${lb}</label><select name="${f}"><option value="">— 选择分类 —</option>${ctx.categoryOptions}</select></div>`;
  }
  if (f === 'status' && ['projects', 'devlogs'].includes(ctx.table)) {
    const map = ctx.table === 'projects'
      ? { online: '已上线', dev: '开发中', stopped: '已停服' }
      : { new: '新项目', update: '更新', note: '笔记', life: '碎碎念' };
    return `<div class="field"><label>${lb}</label><select name="${f}">${Object.entries(map).map(([k, n]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  }
  if (f === 'featured' || f === 'status' && ctx.table === 'banners') {
    return `<div class="field"><label>${lb}</label><select name="${f}"><option value="1" ${v == 1 ? 'selected' : ''}>显示 / 是</option><option value="0" ${v == 0 ? 'selected' : ''}>隐藏 / 否</option></select></div>`;
  }
  if (f === 'description' || f === 'content' || f === 'summary') {
    return `<div class="field">
      <label>${lb} ${f === 'description' || f === 'content' ? '<span style="color:var(--ink-3);font-weight:400">（支持 Markdown）</span>' : ''}</label>
      <textarea name="${f}" ${required ? 'required' : ''}>${utils.esc(v)}</textarea>
    </div>`;
  }
  if (f === 'links' || f === 'screenshots' || f === 'value' && ctx.table === 'site_info') {
    return `<div class="field">
      <label>${lb}</label>
      <textarea name="${f}" rows="4" placeholder="${f === 'links' ? '[{"label":"线上地址","url":"https://..."}]' : '["url1","url2"]'}">${utils.esc(v)}</textarea>
    </div>`;
  }
  if (f === 'image' || f === 'cover') {
    return `<div class="field">
      <label>${lb}</label>
      <input name="${f}" value="${utils.esc(v)}" ${required ? 'required' : ''} placeholder="图片 URL 或上传后自动填入">
      <div class="upload-zone" data-target="${f}" style="margin-top:8px">${ICONS.upload} 点击或拖拽上传图片</div>
      ${v ? `<img class="img-preview" src="${utils.esc(v)}">` : ''}
    </div>`;
  }
  if (f === 'tags') {
    return `<div class="field"><label>${lb} <span style="color:var(--ink-3);font-weight:400">（逗号分隔）</span></label><input name="${f}" value="${utils.esc(v)}" placeholder="Vue,Node.js,MySQL"></div>`;
  }
  return `<div class="field"><label>${lb}</label><input name="${f}" value="${utils.esc(v)}" ${required ? 'required' : ''}></div>`;
}

function bindUpload(pane) {
  pane.querySelectorAll('.upload-zone').forEach(zone => {
    const target = pane.querySelector(`input[name="${zone.dataset.target}"]`);
    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.style.display = 'none';
    zone.appendChild(fileInput);
    zone.onclick = () => fileInput.click();
    zone.ondragover = e => { e.preventDefault(); zone.style.borderColor = 'var(--green)'; };
    zone.ondragleave = () => zone.style.borderColor = '';
    zone.ondrop = e => { e.preventDefault(); zone.style.borderColor = ''; handle(e.dataTransfer.files[0]); };
    fileInput.onchange = () => handle(fileInput.files[0]);

    async function handle(file) {
      if (!file) return;
      const res = await api.upload(file);
      if (res.code === 0) {
        target.value = res.data.url;
        zone.innerHTML = `${ICONS.check} ${utils.esc(file.name)} 上传成功`;
        target.dispatchEvent(new Event('change'));
      } else utils.toast(res.message || '上传失败', true);
    }
  });
}

function renderPassword(main) {
  main.innerHTML = `
    <header><h1>修改密码</h1></header>
    <div class="card pane" style="max-width:480px">
      <h2>设置新密码</h2>
      <form id="pwd-form">
        <div class="field"><label>当前密码</label><input name="oldPassword" type="password" required></div>
        <div class="field"><label>新密码</label><input name="newPassword" type="password" required minlength="6"></div>
        <p class="hint">新密码至少 6 位</p>
        <div class="form-actions">
          <button type="submit" class="btn primary">更新密码</button>
        </div>
      </form>
    </div>
  `;
  document.getElementById('pwd-form').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const res = await api.changePassword(fd.get('oldPassword'), fd.get('newPassword'));
    if (res.code === 0) { utils.toast('密码已更新'); e.target.reset(); }
    else utils.toast(res.message || '更新失败', true);
  };
}

function renderAdmin() {
  const app = document.getElementById('app');
  AdminApp(app);
}

window.AdminApp = AdminApp;
