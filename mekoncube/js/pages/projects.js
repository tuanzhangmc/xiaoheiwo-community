function ProjectsPage(root) {
  root.innerHTML = `
    <section>
      <div class="wrap">
        <div class="sec-head">
          <div><h2>全部项目</h2><p>所有做过、正在做的和计划中的项目</p></div>
        </div>

        <div class="filter-bar card">
          <div class="chips" id="cat-chips"></div>
          <div class="chips" id="status-chips" style="margin-left:8px">
            <button class="chip on" data-status="">全部状态</button>
            <button class="chip" data-status="online">已上线</button>
            <button class="chip" data-status="dev">开发中</button>
            <button class="chip" data-status="stopped">已停服</button>
          </div>
          <select class="sort-select" id="sort-select">
            <option value="sort">默认排序</option>
            <option value="year">按年份</option>
            <option value="name">按名称</option>
          </select>
          <div class="search">
            <input type="search" id="proj-search" placeholder="搜索项目名 / 技术栈">
          </div>
        </div>

        <div class="proj-grid" id="proj-grid">
          <div class="spinner"></div>
        </div>
        <div id="proj-empty" style="display:none"></div>
      </div>
    </section>
  `;

  let state = {
    category: '', status: '', year: '', q: '', sort: 'sort',
    page: 1, size: 12, total: 0,
  };

  loadCategories();
  fetchProjects();

  document.getElementById('sort-select').onchange = e => { state.sort = e.target.value; state.page = 1; fetchProjects(); };
  document.getElementById('proj-search').oninput = debounce(e => {
    state.q = e.target.value.trim(); state.page = 1; fetchProjects();
  }, 350);
  document.getElementById('status-chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    document.querySelectorAll('#status-chips .chip').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); state.status = b.dataset.status; state.page = 1; fetchProjects();
  };

  async function loadCategories() {
    const { data } = await api.categories();
    store.categories = data ?? [];
    const host = document.getElementById('cat-chips');
    host.innerHTML = `<button class="chip on" data-cat="">全部</button>` +
      store.categories.map(c => `<button class="chip" data-cat="${c.id}">${utils.esc(c.name)}</button>`).join('');
    host.onclick = e => {
      const b = e.target.closest('.chip'); if (!b) return;
      document.querySelectorAll('#cat-chips .chip').forEach(x => x.classList.remove('on'));
      b.classList.add('on'); state.category = b.dataset.cat; state.page = 1; fetchProjects();
    };
  }

  async function fetchProjects() {
    const host = document.getElementById('proj-grid');
    host.innerHTML = '<div class="spinner"></div>';
    document.getElementById('proj-empty').style.display = 'none';
    const params = { page: state.page, size: state.size };
    if (state.category) params.category = state.category;
    if (state.status)   params.status   = state.status;
    if (state.year)     params.year     = state.year;
    if (state.q)        params.q        = state.q;
    const { data } = await api.projects(params);
    state.total = data?.total ?? 0;
    if (!data?.list?.length) {
      host.innerHTML = '';
      document.getElementById('proj-empty').innerHTML = emptyState({ icon: 'search', title: '没有符合条件的项目', desc: '试试清空搜索条件或切换筛选分类' });
      document.getElementById('proj-empty').style.display = 'block'; return;
    }
    let list = data.list;
    if (state.sort === 'year') list = [...list].sort((a, b) => b.year - a.year);
    if (state.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh'));
    host.innerHTML = list.map(p => projCard(p)).join('') +
      renderPager(state.page, Math.ceil(state.total / state.size));
    host.querySelectorAll('.pager button').forEach(b => b.onclick = () => {
      state.page = +b.dataset.page; fetchProjects(); window.scrollTo(0, 0);
    });
  }

  function renderPager(page, pages) {
    if (pages <= 1) return '';
    let html = '<div class="pager" style="grid-column:1/-1;display:flex;gap:6px;justify-content:center;margin-top:10px">';
    for (let i = 1; i <= pages; i++) {
      html += `<button class="chip ${i === page ? 'on' : ''}" data-page="${i}">${i}</button>`;
    }
    return html + '</div>';
  }

  function debounce(fn, wait) {
    let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), wait); };
  }
}

window.ProjectsPage = ProjectsPage;
