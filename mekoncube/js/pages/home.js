/* ============================================================
   首页：Banner 轮播 + 项目展示 + 最新日志 + 外链
   ============================================================ */
function HomePage(root) {
  root.innerHTML = `
    <div class="banner" id="banner">
      <div class="banner-track" id="banner-track"></div>
      <div class="banner-dots" id="banner-dots"></div>
    </div>

    <section>
      <div class="wrap">
        <div class="sec-head">
          <div>
            <h2>项目矩阵</h2>
            <p>正在持续构建的产品与实验</p>
          </div>
          <a class="more" data-link="#/projects">查看全部 ${ICONS.external}</a>
        </div>
        <div class="proj-grid" id="home-projects"></div>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="sec-head">
          <div>
            <h2>开发日志</h2>
            <p>记录开发过程与新项目动态</p>
          </div>
          <a class="more" data-link="#/devlog">查看全部 ${ICONS.external}</a>
        </div>
        <div class="log-list" id="home-logs"></div>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="sec-head">
          <div><h2>快速入口</h2><p>直达各平台与项目</p></div>
        </div>
        <div class="link-grid" id="home-links"></div>
      </div>
    </section>
  `;

  loadBanners();
  loadHomeProjects();
  loadHomeLogs();
  loadLinks('#home-links');
}

async function loadBanners() {
  const host = document.getElementById('banner-track');
  const dotsHost = document.getElementById('banner-dots');
  const banner = document.getElementById('banner');
  const { data } = await api.banners();
  if (!data?.length) { banner.style.display = 'none'; return; }

  host.innerHTML = data.map(b => `
    <div class="banner-slide">
      <div class="txt">
        <span class="tag"><span class="dot"></span>精选</span>
        <h1>${utils.esc(b.title)}</h1>
        <a class="go" href="${utils.esc(b.link)}">查看详情 ${ICONS.external}</a>
      </div>
      <div class="art">
        <img src="${utils.esc(b.image)}" alt="${utils.esc(b.title)}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'img-fallback',innerHTML:${JSON.stringify(ICONS.image)}}))">
      </div>
    </div>
  `).join('');

  dotsHost.innerHTML = data.map((_, i) =>
    `<button class="${i === 0 ? 'on' : ''}" data-i="${i}"></button>`).join('');

  let idx = 0;
  const total = data.length;
  let timer = null;
  const go = (i) => {
    idx = (i + total) % total;
    host.style.transform = `translateX(-${idx * 100}%)`;
    dotsHost.querySelectorAll('button').forEach((b, j) => b.classList.toggle('on', j === idx));
  };
  dotsHost.querySelectorAll('button').forEach(b => b.onclick = () => { go(+b.dataset.i); restart(); });
  const restart = () => { if (total > 1) { clearInterval(timer); timer = setInterval(() => go(idx + 1), 5000); } };
  banner.onmouseenter = () => clearInterval(timer);
  banner.onmouseleave = restart;
  restart();
}

async function loadHomeProjects() {
  const host = document.getElementById('home-projects');
  const { data } = await api.projects({ size: 6, sort: 'featured' });
  const list = data?.list ?? [];
  host.innerHTML = list.length
    ? list.map(projCard).join('')
    : emptyState({ icon: 'cube', title: '还没有项目', desc: '登录后即可在后台创建第一个项目' });
}

async function loadHomeLogs() {
  const host = document.getElementById('home-logs');
  const { data } = await api.latestLogs(4);
  if (!data?.length) { host.innerHTML = emptyState({ icon: 'note', title: '还没有日志' }); return; }
  host.innerHTML = data.map(l => {
    const ic = catIcon(l.category) || '';
    return `
    <div class="card log-item fade-in">
      <div class="log-dot">${ic}</div>
      <div>
        <h4><a data-link="#/devlog/${l.id}">${utils.esc(l.title)}</a></h4>
        <div class="meta">${utils.formatDate(l.created_at)} · ${catName(l.category)}</div>
        <p>${utils.esc(l.summary)}</p>
      </div>
    </div>`;
  }).join('');
}

async function loadLinks(hostSel) {
  const host = document.querySelector(hostSel);
  const { data } = await api.links();
  if (!data?.length) {
    host.innerHTML = emptyState({ icon: 'link', title: '还没有链接' });
    return;
  }
  host.innerHTML = data.map(l => {
    // icon 字段支持两种格式：SVG key（"github" / "link" / ...）或原始 SVG 字符串；均无则默认 link
    const ic = linkIcon(l.icon);
    return `
    <a class="card link-card" href="${utils.esc(l.url)}" target="_blank" rel="noopener">
      <div class="ic">${ic}</div>
      <b>${utils.esc(l.label)}</b>
    </a>`;
  }).join('');
}

/** 判断 icon 字段：SVG 片段（以 < 开头）原样用；命中 ICONS 键名取对应；否则默认 link */
function linkIcon(v) {
  if (!v) return ICONS.link;
  const s = String(v).trim();
  if (s.charAt(0) === '<') return s; // 已是 SVG
  return ICONS[s] || ICONS.link;
}

function projCard(p) {
  return `
    <article class="card proj-card fade-in" data-link="#/projects/${p.slug}">
      <div class="proj-cover">
        <span class="badge ${p.status}">${utils.statusLabel(p.status)}</span>
        <img src="${utils.esc(p.cover)}" alt="${utils.esc(p.name)}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'proj-fallback',innerHTML:${JSON.stringify(ICONS.cubeBox)}}))">
      </div>
      <div class="proj-body">
        <h3>${utils.esc(p.name)}</h3>
        <p>${utils.esc(p.summary)}</p>
        <div class="proj-tags">${(p.tags || '').split(',').filter(Boolean).slice(0, 4)
          .map(t => `<span>${utils.esc(t.trim())}</span>`).join('')}</div>
      </div>
    </article>
  `;
}

function catName(c) {
  return { new: '新项目', update: '版本更新', note: '开发笔记', life: '碎碎念' }[c] || '开发笔记';
}

window.HomePage = HomePage;
window.loadLinks = loadLinks;
window.linkIcon = linkIcon;
window.projCard = projCard;
window.catName = catName;
