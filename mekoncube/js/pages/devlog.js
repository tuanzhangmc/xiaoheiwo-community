const LOG_NAMES = { new: '新项目', update: '版本更新', note: '开发笔记', life: '碎碎念' };

async function DevlogPage(root, segs) {
  if (segs[1]) return DevlogDetailPage(root, segs);
  root.innerHTML = `
    <section>
      <div class="wrap">
        <div class="sec-head">
          <div><h2>开发日志</h2><p>从想法到上线的全过程记录</p></div>
          <div class="chips" id="log-cats">
            <button class="chip on" data-cat="">全部</button>
            <button class="chip" data-cat="new">${ICONS.rocket} 新项目</button>
            <button class="chip" data-cat="update">${ICONS.tool} 更新</button>
            <button class="chip" data-cat="note">${ICONS.note} 笔记</button>
            <button class="chip" data-cat="life">${ICONS.bubble} 碎碎念</button>
          </div>
        </div>
        <div class="log-list" id="log-list"><div class="spinner"></div></div>
      </div>
    </section>
  `;
  let category = '';
  fetchLogs();
  document.getElementById('log-cats').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    document.querySelectorAll('#log-cats .chip').forEach(x => x.classList.remove('on'));
    b.classList.add('on'); category = b.dataset.cat; fetchLogs();
  };

  async function fetchLogs() {
    const host = document.getElementById('log-list');
    const params = { size: 30 };
    if (category) params.category = category;
    const { data } = await api.devlogs(params);
    if (!data?.list?.length) {
      host.innerHTML = emptyState({
        icon: (category && catIcon(category)) ? category : 'note',
        title: '还没有日志',
        desc: '记录你的开发过程，从想法到上线都可以写在这里',
      });
      return;
    }
    host.innerHTML = data.list.map(l => {
      const ic = catIcon(l.category) || '';
      return `
      <a class="card log-item fade-in" data-link="#/devlog/${l.id}">
        <div class="log-dot">${ic}</div>
        <div>
          <h4>${utils.esc(l.title)}</h4>
          <div class="meta">${utils.formatDate(l.created_at)} · ${LOG_NAMES[l.category] || '笔记'}</div>
          <p>${utils.esc(l.summary || '')}</p>
        </div>
      </a>`;
    }).join('');
  }
}

async function DevlogDetailPage(root, segs) {
  root.innerHTML = `<section><div class="wrap"><div class="spinner"></div></div></section>`;
  const { data, code } = await api.request('/api/devlogs/' + segs[1]);
  if (code !== 0 || !data) {
    root.innerHTML = `<section><div class="wrap"><div class="empty">
      <div class="empty-icon">${ICONS.empty}</div>
      <b>日志不存在</b>
      <p>可能已被删除，或链接有误</p>
      <a class="more" data-link="#/devlog" style="margin-top:8px">返回日志列表 ${ICONS.external}</a>
    </div></div></section>`;
    return;
  }
  const catIc = catIcon(data.category) || ICONS.note;
  root.innerHTML = `
    <section>
      <div class="wrap" style="max-width:820px">
        <a class="more" data-link="#/devlog" style="display:inline-flex;align-items:center;gap:4px;margin-bottom:18px">返回日志列表 ${ICONS.external}</a>
        <article class="card" style="padding:38px 44px">
          <div class="detail-meta" style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
            <span class="log-dot" style="width:32px;height:32px;border-radius:10px;display:grid;place-items:center">${catIc}</span>
            <span style="font-size:13px;color:var(--ink-3)">${LOG_NAMES[data.category] || '笔记'} · ${utils.formatDate(data.created_at)}</span>
          </div>
          <h1 style="font-size:26px;letter-spacing:-.02em">${utils.esc(data.title)}</h1>
          <div class="md" style="margin-top:20px">${utils.md(data.content)}</div>
        </article>
      </div>
    </section>
  `;
}

window.DevlogPage = DevlogPage;
