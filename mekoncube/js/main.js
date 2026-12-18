/* ============================================================
   墨核立方 Gitmkc · 官网主入口
   ============================================================ */
function boot() {
  const app = document.getElementById('app');
  app.innerHTML = `<div class="wrap"><div class="spinner"></div></div>`;

  const ROUTES = [
    { match: segs => segs.length === 0 || segs[0] === '',         handler: (r) => HomePage(r) },
    { match: segs => segs[0] === 'projects' && !segs[1],          handler: (r) => ProjectsPage(r) },
    { match: segs => segs[0] === 'projects' && segs[1],           handler: (r, s) => ProjectDetailPage(r, s) },
    { match: segs => segs[0] === 'devlog',                        handler: (r, s) => DevlogPage(r, s) },
    { match: segs => segs[0] === 'about',                         handler: (r) => AboutPage(r) },
    { match: segs => segs[0] === 'links',                         handler: (r) => LinksPage(r) },
    { match: segs => segs[0] === 'admin',                         handler: (r) => AdminApp(r) },
    { match: () => true,                                          handler: (r) => HomePage(r) },
  ];

  router(ROUTES);
  initNav();
  initSiteInfo();
}

async function initSiteInfo() {
  try {
    const { data } = await api.siteInfo();
    store.site = data || {};
    document.title = (data.site_name || '墨核立方') + ' · 个人开发者官网';
  } catch {}
}

function initNav() {
  const nav = document.querySelector('.nav-links');
  const links = nav.querySelectorAll('a[data-link]');
  const sync = () => {
    const hash = location.hash || '#/';
    links.forEach(a => a.classList.toggle('active', a.dataset.link === hash ||
      (hash.startsWith(a.dataset.link.replace(/#\/?$/, '')) && a.dataset.link !== '#/' && a.dataset.link !== '#/projects' && !a.dataset.link.startsWith('#/admin'))));
    nav.classList.remove('open');
  };
  window.addEventListener('hashchange', sync);
  sync();
  document.querySelector('.nav-toggle').onclick = () => nav.classList.toggle('open');
}

document.addEventListener('DOMContentLoaded', boot);
