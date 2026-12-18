/* 小黑窝公告弹窗组件 */
(function () {
  'use strict';
  if (window.__LXH_ANNOUNCE_LOADED__) return;
  window.__LXH_ANNOUNCE_LOADED__ = true;

  var LIST_API = '/api/yaoLing/announcements';
  var POLL_API = '/api/yaoLing/announcements/poll';
  var SEEN_KEY = 'lxh_announce_seen_v1';
  var MAX_FIRST_SHOW = 3;      // 首次进入最多补弹的历史公告条数
  var RETRY_DELAY = 3000;

  var state = {
    version: 0,
    queue: [],
    showing: null,
    seen: readSeen(),
    booted: false
  };

  function readSeen() {
    try {
      var arr = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function markSeen(id) {
    if (!id || state.seen.indexOf(id) >= 0) return;
    state.seen.push(id);
    if (state.seen.length > 300) state.seen = state.seen.slice(-300);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(state.seen)); } catch (e) {}
  }

  function isSeen(id) { return state.seen.indexOf(id) >= 0; }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function formatTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  var CSS = [
    '.lxh-announce-mask{position:fixed;inset:0;z-index:20000;display:flex;align-items:center;justify-content:center;',
    'padding:16px;background:rgba(20,24,20,.45);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);',
    'animation:lxhAnnFade .22s ease-out;overflow:auto}',
    '@keyframes lxhAnnFade{from{opacity:0}to{opacity:1}}',
    '@keyframes lxhAnnIn{from{opacity:0;transform:translateY(14px) scale(.97)}to{opacity:1;transform:none}}',
    '.lxh-announce-card{position:relative;width:100%;max-width:560px;max-height:86vh;display:flex;flex-direction:column;',
    'background:#fff;color:#1f2a1f;border-radius:18px;overflow:hidden;',
    'box-shadow:0 24px 80px rgba(0,0,0,.26);animation:lxhAnnIn .26s cubic-bezier(.22,.65,.3,1);',
    'font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}',
    '.lxh-announce-top{height:6px;flex:0 0 6px;background:linear-gradient(90deg,#5a8f5a,#8bc48b)}',
    '.lxh-announce-head{display:flex;align-items:center;gap:8px;padding:14px 18px 0}',
    '.lxh-announce-badge{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;',
    'background:rgba(90,143,90,.12);color:#4b7a4b;font-size:12px;font-weight:700;letter-spacing:.5px}',
    '.lxh-announce-idx{margin-left:auto;font-size:12px;color:#8a9a8a}',
    '.lxh-announce-x{width:28px;height:28px;border:0;border-radius:50%;background:rgba(0,0,0,.05);color:#6b7b6b;',
    'font-size:18px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .2s}',
    '.lxh-announce-x:hover{background:rgba(0,0,0,.1)}',
    '.lxh-announce-title{margin:10px 18px 0;font-size:19px;line-height:1.4;font-weight:700;word-break:break-word}',
    '.lxh-announce-body{margin:10px 18px 0;font-size:15px;line-height:1.8;color:#3c4a3c;white-space:pre-wrap;',
    'word-break:break-word;overflow-y:auto;-webkit-overflow-scrolling:touch}',
    '.lxh-announce-imgs{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 18px 0;overflow-y:auto}',
    '.lxh-announce-imgs.one{grid-template-columns:1fr}',
    '.lxh-announce-imgs img{width:100%;height:auto;max-height:42vh;object-fit:contain;border-radius:10px;',
    'background:rgba(0,0,0,.04);cursor:zoom-in;display:block}',
    '.lxh-announce-foot{display:flex;align-items:center;gap:12px;padding:16px 18px 18px;margin-top:auto}',
    '.lxh-announce-time{font-size:12px;color:#93a293}',
    '.lxh-announce-ok{margin-left:auto;min-width:120px;height:42px;padding:0 22px;border:0;border-radius:11px;',
    'background:linear-gradient(135deg,#5a8f5a,#79b079);color:#fff;font-size:15px;font-weight:600;cursor:pointer;',
    'box-shadow:0 6px 16px rgba(90,143,90,.28);transition:transform .16s,box-shadow .16s}',
    '.lxh-announce-ok:hover{transform:translateY(-1px);box-shadow:0 9px 22px rgba(90,143,90,.34)}',
    '.lxh-announce-ok:active{transform:translateY(0)}',
    'body.dark-theme .lxh-announce-card{background:#20261f;color:#e6efe6}',
    'body.dark-theme .lxh-announce-body{color:#c3d1c3}',
    'body.dark-theme .lxh-announce-badge{background:rgba(139,196,139,.16);color:#a8d3a8}',
    'body.dark-theme .lxh-announce-x{background:rgba(255,255,255,.1);color:#b9c7b9}',
    'body.dark-theme .lxh-announce-time{color:#7d8c7d}',
    'body.dark-theme .lxh-announce-imgs img{background:rgba(255,255,255,.06)}',
    '@media (max-width:520px){',
    '.lxh-announce-card{max-width:none;border-radius:16px;max-height:88vh}',
    '.lxh-announce-title{font-size:17px;margin:8px 15px 0}',
    '.lxh-announce-body{margin:8px 15px 0;font-size:14.5px}',
    '.lxh-announce-imgs{margin:12px 15px 0}',
    '.lxh-announce-head{padding:12px 15px 0}',
    '.lxh-announce-foot{padding:14px 15px 16px}',
    '.lxh-announce-ok{min-width:0;flex:1;height:44px}',
    '}',
    'body.lxh-announce-lock{overflow:hidden}'
  ].join('');

  function injectStyle() {
    if (document.getElementById('lxhAnnounceStyle')) return;
    var style = document.createElement('style');
    style.id = 'lxhAnnounceStyle';
    style.textContent = CSS;
    (document.head || document.documentElement).appendChild(style);
  }

  var maskEl = null;

  function buildCard(item, restCount) {
    var titleHtml = item.title ? '<h3 class="lxh-announce-title">' + escapeHtml(item.title) + '</h3>' : '';
    var bodyHtml = item.content ? '<div class="lxh-announce-body">' + escapeHtml(item.content) + '</div>' : '';
    var imgs = Array.isArray(item.images) ? item.images : [];
    var imgHtml = '';
    if (imgs.length) {
      imgHtml = '<div class="lxh-announce-imgs' + (imgs.length === 1 ? ' one' : '') + '">' +
        imgs.map(function (u) {
          return '<a href="' + escapeHtml(u) + '" target="_blank" rel="noopener">' +
            '<img src="' + escapeHtml(u) + '" alt="公告图片" loading="lazy"></a>';
        }).join('') + '</div>';
    }
    var idxHtml = restCount > 0 ? '<span class="lxh-announce-idx">还有 ' + restCount + ' 条</span>' : '';
    var card = document.createElement('div');
    card.className = 'lxh-announce-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.innerHTML =
      '<div class="lxh-announce-top"></div>' +
      '<div class="lxh-announce-head">' +
        '<span class="lxh-announce-badge">公告</span>' + idxHtml +
        '<button class="lxh-announce-x" type="button" aria-label="关闭">×</button>' +
      '</div>' +
      titleHtml + bodyHtml + imgHtml +
      '<div class="lxh-announce-foot">' +
        '<span class="lxh-announce-time">' + escapeHtml(formatTime(item.createdAt)) +
        (item.author ? ' · ' + escapeHtml(item.author) : '') + '</span>' +
        '<button class="lxh-announce-ok" type="button">' + (restCount > 0 ? '下一条' : '我知道了') + '</button>' +
      '</div>';
    return card;
  }

  function closeCurrent() {
    if (!maskEl) return;
    var item = state.showing;
    if (item) markSeen(item.id);
    if (maskEl.parentNode) maskEl.parentNode.removeChild(maskEl);
    maskEl = null;
    state.showing = null;
    if (!state.queue.length) document.body.classList.remove('lxh-announce-lock');
    showNext();
  }

  function showNext() {
    if (maskEl || !state.queue.length) return;
    var item = state.queue.shift();
    state.showing = item;
    var card = buildCard(item, state.queue.length);

    var mask = document.createElement('div');
    mask.className = 'lxh-announce-mask';
    mask.appendChild(card);
    document.body.appendChild(mask);
    document.body.classList.add('lxh-announce-lock');
    maskEl = mask;

    card.querySelector('.lxh-announce-x').addEventListener('click', closeCurrent);
    card.querySelector('.lxh-announce-ok').addEventListener('click', closeCurrent);
    mask.addEventListener('click', function (e) {
      if (e.target === mask) closeCurrent();
    });
    document.addEventListener('keydown', function onEsc(e) {
      if (e.key === 'Escape' && maskEl === mask) {
        closeCurrent();
        document.removeEventListener('keydown', onEsc);
      }
    });
  }

  function enqueue(items) {
    if (!items || !items.length) return;
    items.forEach(function (item) { state.queue.push(item); });
    showNext();
  }

  function fetchList() {
    return fetch(LIST_API + '?t=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  function boot() {
    if (state.booted) return;
    state.booted = true;
    injectStyle();
    fetchList().then(function (data) {
      if (!data || !data.success) { retryBoot(); return; }
      state.version = data.version || 0;
      var all = data.announcements || [];
      var unread = all.filter(function (a) { return a && a.id && !isSeen(a.id); });
      // 首次进入不刷屏：只补弹最近几条，其余静默标记已读
      if (unread.length > MAX_FIRST_SHOW) {
        unread.slice(MAX_FIRST_SHOW).forEach(function (a) { markSeen(a.id); });
        unread = unread.slice(0, MAX_FIRST_SHOW);
      }
      unread.reverse();      // 从旧到新依次弹
      enqueue(unread);
      poll();
    });
  }

  function retryBoot() {
    state.booted = false;
    setTimeout(boot, 5000);
  }

  function poll() {
    var url = POLL_API + '?version=' + encodeURIComponent(state.version) + '&t=' + Date.now();
    fetch(url, { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.success) return sleep(RETRY_DELAY).then(poll);
        state.version = data.version || state.version;
        var all = data.announcements || [];
        var queuedIds = state.queue.map(function (a) { return a.id; });
        var fresh = all.filter(function (a) {
          if (!a || !a.id || isSeen(a.id)) return false;
          if (queuedIds.indexOf(a.id) >= 0) return false;
          if (state.showing && state.showing.id === a.id) return false;
          return true;
        });
        if (fresh.length) {
          fresh.reverse();
          enqueue(fresh);
        }
        poll();
      })
      .catch(function () { sleep(RETRY_DELAY).then(poll); });
  }

  function start() {
    if (document.body) boot();
    else document.addEventListener('DOMContentLoaded', boot);
  }

  // 允许后台/其他脚本手动刷新公告
  window.LXHAnnounce = { refresh: function () { fetchList().then(function (d) { if (d && d.success) { state.version = d.version; } }); } };

  start();
})();
