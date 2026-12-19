/* 恶搞页面覆盖（funnyboon）：后台开启后覆盖当前页；找到带 funnyboon 标记的破绽并点击即可返回原页面 */
(function () {
    'use strict';

    var pathKey = location.pathname || '/';
    var bypassKey = 'funnyboon_ok:' + pathKey;
    var docEl = document.documentElement;
    var overlay = null;
    var revealed = false;
    var restored = false;
    var loadTimer = null;
    var originalTitle = '';
    var titleChanged = false;
    var prankActive = false;
    var pageMediaTimer = null;
    var origMediaPlay = null;

    // 破绽选择器：恶搞 HTML 里带 funnyboon 属性 / data-funnyboon / id=funnyboon / class=funnyboon 的元素
    var BOON_SELECTOR = '[funnyboon],[data-funnyboon],#funnyboon,.funnyboon';

    function isBypassed() {
        try { return sessionStorage.getItem(bypassKey) === '1'; } catch (e) { return false; }
    }

    function revealOriginal() {
        if (revealed) return;
        revealed = true;
        try { docEl.style.visibility = ''; } catch (e) {}
    }

    // 暂停原页面上所有正在播放的音频/视频（恶搞页覆盖期间原页面不要有音乐）
    function stopPageMedia() {
        try {
            var list = document.querySelectorAll('audio, video');
            for (var i = 0; i < list.length; i++) {
                try {
                    if (!list[i].paused) list[i].pause();
                } catch (e) {}
            }
        } catch (e) {}
    }

    function startBlockMedia() {
        prankActive = true;
        stopPageMedia();
        if (!pageMediaTimer) pageMediaTimer = setInterval(stopPageMedia, 500);
    }

    function stopBlockMedia() {
        prankActive = false;
        if (pageMediaTimer) { clearInterval(pageMediaTimer); pageMediaTimer = null; }
        stopPageMedia();
    }

    // 覆盖期间拦截一切音频/视频播放（含页面脚本稍后自动播放的背景音乐）
    function patchMediaPlay() {
        try {
            if (origMediaPlay || !window.HTMLMediaElement) return;
            origMediaPlay = window.HTMLMediaElement.prototype.play;
            window.HTMLMediaElement.prototype.play = function () {
                if (prankActive) {
                    try { this.pause(); } catch (e) {}
                    return Promise.resolve();
                }
                return origMediaPlay.apply(this, arguments);
            };
        } catch (e) {}
    }

    function cleanupOverlay() {
        if (overlay && overlay.parentNode) {
            try { overlay.parentNode.removeChild(overlay); } catch (e) {}
        }
        overlay = null;
        if (loadTimer) { clearTimeout(loadTimer); loadTimer = null; }
        try { docEl.style.overflow = ''; } catch (e) {}
        try { if (document.body) document.body.style.overflow = ''; } catch (e) {}
        if (titleChanged) {
            titleChanged = false;
            try { document.title = originalTitle; } catch (e) {}
        }
        stopBlockMedia();
    }

    // 返回原页面：收起覆盖层，并记住本页已找到过破绽（本次会话不再覆盖该页）
    function restore() {
        if (restored) return;
        restored = true;
        cleanupOverlay();
        revealOriginal();
        try { sessionStorage.setItem(bypassKey, '1'); } catch (e) {}
        window.funnyboon = { active: false, restore: restore };
    }

    // 对外的破绽接口：恶搞页脚本可调用 window.funnyboon.restore() 返回
    window.funnyboon = { active: false, restore: restore };

    function wireBoons(win) {
        if (!win) return;
        try {
            var api = win.funnyboon;
            if (!api || typeof api !== 'object') {
                win.funnyboon = { active: true, restore: restore };
            } else {
                api.active = true;
                api.restore = restore;
            }
        } catch (e) {}
        var doc;
        try { doc = win.document; } catch (e) { return; }
        if (!doc) return;
        // 事件委托：支持恶搞页里动态插入的破绽
        doc.addEventListener('click', function (e) {
            var t = e.target;
            var hit = t && t.closest ? t.closest(BOON_SELECTOR) : null;
            if (!hit) return;
            e.preventDefault();
            e.stopPropagation();
            restore();
        }, true);
    }

    function mountOverlay(htmlUrl, version) {
        if (restored || overlay) return;
        if (isBypassed()) { revealOriginal(); return; }
        // 脚本在 <head> 里执行时 <title> 可能还没解析到，这里在真正覆盖时再记录原标题
        if (!titleChanged) {
            originalTitle = document.title || '';
            if (!originalTitle) {
                var tEl = document.querySelector('title');
                if (tEl) originalTitle = tEl.textContent || '';
            }
            titleChanged = true;
            try { document.title = 'error503'; } catch (e) {}
        }
        startBlockMedia();
        overlay = document.createElement('iframe');
        overlay.id = 'funnyboonFrame';
        overlay.setAttribute('title', '');
        overlay.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483646;background:#fff;display:block;';
        overlay.src = htmlUrl + (htmlUrl.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(String(version || 0)) + '&t=' + Date.now();
        var loaded = false;
        overlay.addEventListener('load', function () {
            if (loaded) return;
            loaded = true;
            if (loadTimer) { clearTimeout(loadTimer); loadTimer = null; }
            try { wireBoons(overlay.contentWindow); } catch (e) {}
            revealOriginal();
        });
        overlay.addEventListener('error', function () {
            cleanupOverlay();
            revealOriginal();
        });
        loadTimer = setTimeout(function () {
            if (!loaded && overlay) { cleanupOverlay(); revealOriginal(); }
        }, 5000);
        var mount = function () {
            if (!overlay) return;
            (document.body || docEl).appendChild(overlay);
            try { docEl.style.overflow = 'hidden'; } catch (e) {}
        };
        if (document.body) mount();
        else document.addEventListener('DOMContentLoaded', mount);
    }

    function checkPrank() {
        if (restored || overlay || isBypassed()) return;
        try {
            fetch('/api/yaoLing/prank/check?path=' + encodeURIComponent(pathKey), {
                method: 'GET',
                cache: 'no-store',
                credentials: 'omit'
            }).then(function (r) { return r.json(); }).then(function (d) {
                if (restored || overlay) return;
                if (d && d.active && d.htmlUrl) {
                    mountOverlay(d.htmlUrl, d.version);
                } else {
                    revealOriginal();
                }
            }).catch(function () { revealOriginal(); });
        } catch (e) { revealOriginal(); }
    }

    if (isBypassed()) return;

    patchMediaPlay();

    // 先藏住原页面，避免原内容闪现；接口异常/超时时兜底恢复
    try { docEl.style.visibility = 'hidden'; } catch (e) {}
    setTimeout(revealOriginal, 2500);

    checkPrank();
    // 切回标签页 / 页面重新可见时再检查一次：后台刚开启也能立即覆盖已打开的页面
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') checkPrank();
    });
})();
