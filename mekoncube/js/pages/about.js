async function AboutPage(root) {
  const { data: info } = await api.siteInfo();
  store.site = info || {};

  root.innerHTML = `
    <section>
      <div class="wrap">
        <div class="about-grid">
          <div class="card" style="padding:34px">
            <h2 style="font-size:24px;margin-bottom:6px">${utils.esc(info.site_name || '关于')}</h2>
            <p style="color:var(--ink-3);font-size:14px;margin-bottom:22px">${utils.esc(info.slogan || '')}</p>
            <div class="md">${utils.md(info.bio || '')}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:18px">
            <div class="card" style="padding:26px">
              <h3 style="font-size:16px;margin-bottom:4px">联系方式</h3>
              <p style="color:var(--ink-3);font-size:13px">有合作或想聊聊，欢迎联系</p>
              <div class="contact-list">
                ${info.email ? `
                  <a class="contact-item" href="mailto:${utils.esc(info.email)}">
                    <span class="ic">${ICONS.mail}</span>
                    <span class="txt"><b>邮箱</b><span>${utils.esc(info.email)}</span></span>
                  </a>` : ''}
                ${info.github ? `
                  <a class="contact-item" href="${utils.esc(info.github)}" target="_blank" rel="noopener">
                    <span class="ic">${ICONS.github}</span>
                    <span class="txt"><b>GitHub</b><span>${utils.esc(info.github.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</span></span>
                    <span class="go">${ICONS.external}</span>
                  </a>` : ''}
              </div>
            </div>
            <div class="card" style="padding:26px">
              <h3 style="font-size:16px;margin-bottom:12px">技能栈</h3>
              <div class="skill-tags" id="skill-tags"></div>
            </div>
          </div>
        </div>
      </div>
    </section>

    <section style="padding-top:0">
      <div class="wrap">
        <div class="sec-head"><div><h2>链接聚合</h2><p>所有平台与项目入口</p></div></div>
        <div class="link-grid" id="about-links"></div>
      </div>
    </section>
  `;

  // 从所有项目标签聚合技能栈
  const { data: projRes } = await api.projects({ size: 100 });
  const tagCount = {};
  (projRes?.list ?? []).forEach(p => (p.tags || '').split(',').forEach(t => {
    t = t.trim(); if (!t) return; tagCount[t] = (tagCount[t] || 0) + 1;
  }));
  const top = Object.entries(tagCount).sort((a, b) => b[1] - a[1]).slice(0, 12);
  document.getElementById('skill-tags').innerHTML = top.length
    ? top.map(([t, n]) => `<span>${utils.esc(t)} <b>×${n}</b></span>`).join('')
    : emptyState({ icon: 'code', title: '暂无技能标签', desc: '创建项目并添加标签后自动聚合', compact: true });

  loadLinks('#about-links');
}

async function LinksPage(root) {
  const { data } = await api.links();
  root.innerHTML = `
    <section>
      <div class="wrap">
        <div class="sec-head"><div><h2>链接聚合</h2><p>一页直达所有平台与项目</p></div></div>
        <div class="link-grid" id="links-grid"></div>
      </div>
    </section>
  `;
  const host = document.getElementById('links-grid');
  const links = data ?? [];
  host.innerHTML = links.length
    ? links.map(l => `
      <a class="card link-card" href="${utils.esc(l.url)}" target="_blank" rel="noopener">
        <div class="ic">${linkIcon(l.icon)}</div>
        <b>${utils.esc(l.label)}</b>
        <span>${utils.esc(l.url)}</span>
      </a>
    `).join('')
    : emptyState({ icon: 'link', title: '暂无链接', desc: '登录后即可在后台添加平台与项目入口' });
}

window.AboutPage = AboutPage;
window.LinksPage = LinksPage;
