const API_BASE = (window.APP_CONFIG && window.APP_CONFIG.apiBase) || '';

async function request(path, opts = {}) {
  const headers = opts.headers || {};
  const token = localStorage.getItem('admin_token');
  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json';

  let res = await fetch(API_BASE + path, { ...opts, headers });
  if (res.status === 401 && path.startsWith('/api/admin')) {
    localStorage.removeItem('admin_token');
  }
  // 后端未启动时 Apache 会返回 HTML，这里 try/catch 后返回空 data
  // 调用方必须使用 ?. / ?? 兜底，不再依赖 request() 保证 data 非 null
  let json;
  try {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) throw new Error('非 JSON 响应');
    json = await res.json();
  } catch { json = { code: 1, message: '响应解析失败', data: null }; }
  return json;
}

const api = {
  // 公开
  siteInfo:   () => request('/api/site-info'),
  banners:    () => request('/api/banners'),
  categories: () => request('/api/categories'),
  projects:   (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('/api/projects' + (q ? '?' + q : ''));
  },
  featured:   () => request('/api/projects/featured'),
  project:    (slug) => request('/api/projects/' + slug),
  devlogs:    (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('/api/devlogs' + (q ? '?' + q : ''));
  },
  latestLogs: (limit = 5) => request('/api/devlogs/latest?limit=' + limit),
  links:      () => request('/api/links'),

  // 后台
  login:    (username, password) =>
    request('/api/admin/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  logout:   () => request('/api/admin/logout', { method: 'POST' }),
  me:       () => request('/api/admin/me'),
  config:   () => request('/api/admin/config'),

  list:   (table, params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request('/api/admin/' + table + (q ? '?' + q : ''));
  },
  get:    (table, id) => request('/api/admin/' + table + '/' + id),
  create: (table, data) => request('/api/admin/' + table, { method: 'POST', body: JSON.stringify(data) }),
  update: (table, id, data) => request('/api/admin/' + table + '/' + id, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (table, id) => request('/api/admin/' + table + '/' + id, { method: 'DELETE' }),
  changePassword: (oldPassword, newPassword) =>
    request('/api/admin/admins/password', { method: 'PUT', body: JSON.stringify({ oldPassword, newPassword }) }),

  upload: (file) => {
    const fd = new FormData();
    fd.append('file', file);
    return request('/api/admin/upload', { method: 'POST', body: fd });
  },
};

const utils = {
  el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (v !== false && v != null) node.setAttribute(k, v);
    }
    children.flat().forEach(c => {
      if (c == null || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  },

  esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, m => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]
    ));
  },

  statusLabel(s) {
    return { online: '已上线', dev: '开发中', stopped: '已停服' }[s] || s || '已上线';
  },

  formatDate(str) {
    if (!str) return '';
    const d = new Date(str.replace(' ', 'T') + 'Z');
    if (isNaN(d)) return str;
    const yy = d.getFullYear(), mm = String(d.getMonth() + 1).padStart(2, '0'),
          dd = String(d.getDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  },

  // 极简 Markdown → HTML（标题/段落/列表/代码/加粗/链接/分隔线）
  md(src) {
    if (!src) return '';
    const lines = String(src).replace(/\r/g, '').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.trim()) { i++; continue; }
      if (/^#{1,6}\s/.test(ln)) {
        const lv = ln.match(/^#+/)[0].length;
        out.push(`<h${lv}>${inline(ln.replace(/^#+\s*/, ''))}</h${lv}>`); i++;
      } else if (/^[-*]\s+/.test(ln)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
          items.push(`<li>${inline(lines[i].replace(/^[-*]\s+/, ''))}</li>`); i++;
        }
        out.push('<ul>' + items.join('') + '</ul>');
      } else if (/^1\.\s+/.test(ln)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${inline(lines[i].replace(/^\d+\.\s+/, ''))}</li>`); i++;
        }
        out.push('<ol>' + items.join('') + '</ol>');
      } else if (/^```/.test(ln)) {
        const code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
        i++;
        out.push('<pre><code>' + this.esc(code.join('\n')) + '</code></pre>');
      } else if (/^---+$/.test(ln)) { out.push('<hr>'); i++; }
      else {
        const buf = [ln];
        i++;
        while (i < lines.length && lines[i].trim() && !/^#{1,6}\s|^[-*]\s|^\d+\.\s|^```|^---+$/.test(lines[i])) {
          buf.push(lines[i]); i++;
        }
        out.push('<p>' + inline(buf.join(' ')) + '</p>');
      }
    }
    return out.join('\n');

    function inline(s) {
      return utils.esc(s)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }
  },

  toast(msg, isErr) {
    let t = document.querySelector('.toast');
    if (!t) {
      t = utils.el('div', { class: 'toast' });
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2400);
  },
};

/* 统一 SVG 图标系统 */
const SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';
const SVG_CLOSE = '</svg>';

const ICONS = {
  cube:      SVG_OPEN + '<path d="M12 2.5 3 7.5v9L12 21.5l9-5v-9z"/><path d="M3 7.5l9 5 9-5M12 12.5V21.5"/>' + SVG_CLOSE,
  rocket:    SVG_OPEN + '<path d="M14 5c3.5 0 5.5 2 5.5 5.5C19.5 15 12 21 12 21s-6-6-6-6c0-4 3-10 8-10z"/><circle cx="15" cy="9" r="1.6"/><path d="M7.5 13.5 3 21l4.5-1.5"/>' + SVG_CLOSE,
  tool:      SVG_OPEN + '<path d="M14.5 5.5a3.5 3.5 0 0 1 4.6 4.7L7 22.3l-4-4 12.1-12.1a3.5 3.5 0 0 1 3.5 4z"/><circle cx="16" cy="8" r="1.4"/>' + SVG_CLOSE,
  note:      SVG_OPEN + '<path d="M5 3.5h11l3.5 3.5v13.5H5z"/><path d="M16 3.5V7h3.5"/><path d="M8 12h8M8 16h5"/>' + SVG_CLOSE,
  bubble:    SVG_OPEN + '<path d="M4 5.5h16v10H9l-5 4z"/><path d="M8 10h8M8 13h5"/>' + SVG_CLOSE,
  link:      SVG_OPEN + '<path d="M9.5 14.5a4.5 4.5 0 0 0 6.4 0l3.1-3.1a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5"/><path d="M14.5 9.5a4.5 4.5 0 0 0-6.4 0l-3.1 3.1a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5"/>' + SVG_CLOSE,
  code:      SVG_OPEN + '<polyline points="8 8 3 12 8 16"/><polyline points="16 8 21 12 16 16"/>' + SVG_CLOSE,
  mail:      SVG_OPEN + '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3 7.5 9 6 9-6"/>' + SVG_CLOSE,
  github:    '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.72.5.1.68-.22.68-.49 0-.24-.01-.88-.01-1.73-2.78.62-3.37-1.36-3.37-1.36-.45-1.18-1.11-1.49-1.11-1.49-.91-.63.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.55-1.14-4.55-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.7 0 0 .84-.27 2.75 1.05a9.4 9.4 0 0 1 5 0c1.91-1.32 2.75-1.05 2.75-1.05.55 1.4.2 2.44.1 2.7.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.48-.01 2.81 0 .27.18.6.69.49A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2z"/></svg>',
  external:  SVG_OPEN + '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>' + SVG_CLOSE,
  empty:     SVG_OPEN + '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>' + SVG_CLOSE,
  image:     SVG_OPEN + '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 18 5-5 3 3 4-4 4 4"/>' + SVG_CLOSE,
  cubeBox:   SVG_OPEN + '<path d="M4 6.5 12 3l8 3.5v11L12 21l-8-3.5z"/><path d="M4 6.5 12 10l8-3.5M12 10v11"/>' + SVG_CLOSE,
  refresh:   SVG_OPEN + '<path d="M20 11a8 8 0 0 0-14-5.3L3 8"/><path d="M3 4v4h4"/><path d="M4 13a8 8 0 0 0 14 5.3L21 16"/><path d="M21 20v-4h-4"/>' + SVG_CLOSE,
  box:       SVG_OPEN + '<path d="M4 7.5 12 3l8 4.5v9L12 21l-8-4.5z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>' + SVG_CLOSE,
  tag:       SVG_OPEN + '<path d="M3.5 3.5h8L21 12l-8.5 8.5L3.5 12z"/><circle cx="8" cy="8" r="1.4"/>' + SVG_CLOSE,
  settings:  SVG_OPEN + '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>' + SVG_CLOSE,
  key:       SVG_OPEN + '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M14 9l3 3"/>' + SVG_CLOSE,
  logout:    SVG_OPEN + '<path d="M9 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H9"/><path d="M3 12h11"/><path d="m8 8 4 4-4 4"/>' + SVG_CLOSE,
  home:      SVG_OPEN + '<path d="M4 11 12 4l8 7v9H4z"/><path d="M9.5 20v-6h5v6"/>' + SVG_CLOSE,
  plus:      SVG_OPEN + '<path d="M12 5v14M5 12h14"/>' + SVG_CLOSE,
  edit:      SVG_OPEN + '<path d="m4 20 4-1 11-11-3-3L5 16z"/><path d="m14 6 3 3"/>' + SVG_CLOSE,
  trash:     SVG_OPEN + '<path d="M4 7h16"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>' + SVG_CLOSE,
  upload:    SVG_OPEN + '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 20h16"/>' + SVG_CLOSE,
  check:     SVG_OPEN + '<polyline points="4 12 10 18 20 6"/>' + SVG_CLOSE,
  info:      SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01"/><path d="M11 12h1v5h1"/>' + SVG_CLOSE,
  search:    SVG_OPEN + '<circle cx="11" cy="11" r="7"/><line x1="16.5" y1="16.5" x2="21" y2="21"/>' + SVG_CLOSE,
  menu:      SVG_OPEN + '<path d="M4 7h16M4 12h16M4 17h16"/>' + SVG_CLOSE,
  chevronL:  SVG_OPEN + '<polyline points="15 6 9 12 15 18"/>' + SVG_CLOSE,
  chevronR:  SVG_OPEN + '<polyline points="9 6 15 12 9 18"/>' + SVG_CLOSE,
  sortAsc:   SVG_OPEN + '<path d="M8 9l4-4 4 4"/><path d="M12 5v13"/>' + SVG_CLOSE,
  sortDesc:  SVG_OPEN + '<path d="M8 15l4 4 4-4"/><path d="M12 5v13"/>' + SVG_CLOSE,
  sortIdle:  SVG_OPEN + '<path d="M8 10l4-4 4 4" stroke-opacity=".35"/><path d="M8 14l4 4 4-4" stroke-opacity=".35"/>' + SVG_CLOSE,
  eye:       SVG_OPEN + '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>' + SVG_CLOSE,
  eyeOff:    SVG_OPEN + '<path d="M3 3l18 18"/><path d="M10.6 5.1A10.9 10.9 0 0 1 12 5c6.5 0 10 7 10 7a18.6 18.6 0 0 1-3.2 3.9"/><path d="M6.1 6.1A18 18 0 0 0 2 12s3.5 7 10 7a10.9 10.9 0 0 0 4-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>' + SVG_CLOSE,
  alert:     SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M12 8v5"/><path d="M12 16h.01"/>' + SVG_CLOSE,
};

/** 按数据动态选图标；缺 key 一律返回 undefined，不 fallback 到 emoji。 */
function catIcon(c) {
  return ICONS[({ new: 'rocket', update: 'tool', note: 'note', life: 'bubble' })[c]];
}

/** 空态：icon + 主标题 + 副说明 */
function emptyState(opts = {}) {
  const icon = ICONS[opts.icon || 'empty'] || ICONS.empty;
  const cls = 'empty' + (opts.compact ? ' compact' : '');
  const html = `
    <div class="${cls}">
      <div class="empty-icon">${icon}</div>
      ${opts.title ? `<b>${utils.esc(opts.title)}</b>` : ''}
      ${opts.desc ? `<p>${utils.esc(opts.desc)}</p>` : ''}
    </div>`;
  return html;
}

window.ICONS = ICONS;
window.catIcon = catIcon;
window.emptyState = emptyState;

const store = { site: null, banners: [], categories: [], projects: [], links: [] };

function router(routes) {
  const root = document.getElementById('app');
  async function render() {
    const hash = location.hash || '#/';
    const [path, query] = hash.slice(1).split('?');
    const segs = path.split('/').filter(Boolean);
    const route = routes.find(r => r.match(segs)) || routes.find(r => r.match(['404']));
    if (!route) return;
    root.innerHTML = '';
    root.className = route.cls || '';
    await route.handler(root, segs, new URLSearchParams(query || ''));
    window.scrollTo(0, 0);
    document.querySelectorAll('[data-link]').forEach(a => {
      a.addEventListener('click', e => { e.preventDefault(); location.hash = a.dataset.link; });
    });
  }
  window.addEventListener('hashchange', render);
  render();
  return { render };
}

window.api = api;
window.utils = utils;
window.store = store;
window.router = router;
