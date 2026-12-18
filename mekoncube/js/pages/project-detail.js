async function ProjectDetailPage(root, segs) {
  const slug = segs[1];
  root.innerHTML = `<section><div class="wrap"><div class="spinner"></div></div></section>`;
  const { data, code } = await api.project(slug);
  if (code !== 0 || !data) {
    root.innerHTML = `<section><div class="wrap"><div class="empty">
      <div class="empty-icon">${ICONS.cube}</div>
      <b>项目不存在或已删除</b>
      <p>可能链接有误，或该项目已被移除</p>
      <a class="more" data-link="#/projects" style="margin-top:8px">返回项目列表 ${ICONS.external}</a>
    </div></div></section>`;
    return;
  }
  const p = data;
  const links = Array.isArray(p.links) ? p.links : (parseJSON(p.links) || []);
  const screenshots = Array.isArray(p.screenshots) ? p.screenshots : (parseJSON(p.screenshots) || []);
  const tags = (p.tags || '').split(',').map(t => t.trim()).filter(Boolean);

  root.innerHTML = `
    <section>
      <div class="wrap">
        <a class="more" data-link="#/projects" style="display:inline-flex;align-items:center;gap:4px;margin-bottom:18px">返回项目列表 ${ICONS.external}</a>
        <article class="card detail-hero">
          <div style="display:flex;gap:28px;align-items:flex-start;flex-wrap:wrap">
            <div class="proj-cover" style="width:130px;height:130px;border-radius:16px;flex-shrink:0;border:1px solid var(--line)">
              <img src="${utils.esc(p.cover)}" alt="${utils.esc(p.name)}" style="width:78px;height:78px" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'proj-fallback',innerHTML:${JSON.stringify(ICONS.cubeBox)}}))">
            </div>
            <div style="flex:1;min-width:240px">
              <div class="detail-meta" style="margin-bottom:10px">
                <span class="badge ${p.status}">${utils.statusLabel(p.status)}</span>
                ${p.year ? `<span style="font-size:13px;color:var(--ink-3)">${utils.esc(String(p.year))}</span>` : ''}
              </div>
              <h1>${utils.esc(p.name)}</h1>
              <p style="color:var(--ink-2);margin-top:8px">${utils.esc(p.summary)}</p>
              ${tags.length ? `<div class="proj-tags" style="margin-top:14px">${tags.map(t => `<span>${utils.esc(t)}</span>`).join('')}</div>` : ''}
              ${links.length ? `<div class="detail-links">${links.map(l => `<a class="btn primary" href="${utils.esc(l.url)}" target="_blank" rel="noopener">${ICONS.external} ${utils.esc(l.label)}</a>`).join('')}</div>` : ''}
            </div>
          </div>
        </article>

        ${screenshots.length ? `
        <div class="card" style="margin-top:24px;padding:14px">
          <div class="screens" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">
            ${screenshots.map(s => `<img src="${utils.esc(s)}" style="border-radius:10px;border:1px solid var(--line);width:100%" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'img-fallback',innerHTML:${JSON.stringify(ICONS.image)}}))">`).join('')}
          </div>
        </div>` : ''}

        ${p.description ? `
        <article class="card" style="margin-top:24px;padding:34px 40px">
          <div class="md">${utils.md(p.description)}</div>
        </article>` : ''}
      </div>
    </section>
  `;
}

function parseJSON(v) {
  if (!v) return null;
  try { return JSON.parse(v); } catch { return null; }
}

window.ProjectDetailPage = ProjectDetailPage;
