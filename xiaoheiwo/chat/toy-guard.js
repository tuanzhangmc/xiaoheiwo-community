/* Toy 合规守卫 + 安全区适配 */
(function () {
    var W = window;

    // iOS 要 viewport-fit=cover，env 安全区才不是 0
    function ensureViewportFit() {
        var vp = document.querySelector('meta[name="viewport"]');
        if (!vp) return;
        var vpc = vp.getAttribute('content') || '';
        if (vpc.indexOf('viewport-fit') < 0) vp.setAttribute('content', vpc + ', viewport-fit=cover');
    }

    var style = document.createElement('style');
    // 全屏页面不止聊天室：论坛、私聊、后台、设置抽屉、插件中心都是 position:fixed 的整屏容器，
    // 只给 .app 让位的话，切到这些页面顶部又会被摄像头/刘海压住，所以统一收缩。
    var FULLSCREEN = '.app,.forum-app,.private-chat-page,.admin-panel,.settings-panel,.plugin-center-panel';
    style.textContent = 'html{--toy-safe-top:0px;--toy-safe-bottom:0px}'
        + FULLSCREEN + '{margin-top:var(--toy-safe-top) !important;'
        + 'margin-bottom:var(--toy-safe-bottom) !important;'
        + 'height:calc(100dvh - var(--toy-safe-top) - var(--toy-safe-bottom)) !important;'
        + 'box-sizing:border-box}'
        + '.modal,#toyAuthGate{padding-top:calc(12px + var(--toy-safe-top));'
        + 'padding-bottom:calc(12px + var(--toy-safe-bottom))}'
        // 悬浮插件按钮：抬到底部互动条以上
        + '#pluginFloatingContainer{bottom:calc(12px + var(--toy-safe-bottom)) !important}';
    (document.head || document.documentElement).appendChild(style);

    // 读取 env(safe-area-inset-*)：用一个隐藏探针元素取实际计算值
    function envInset(side) {
        if (!document.body) return 0;
        var probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;'
            + 'pointer-events:none;padding-' + side + ':env(safe-area-inset-' + side + ')';
        document.body.appendChild(probe);
        var v = parseFloat(getComputedStyle(probe).getPropertyValue('padding-' + side)) || 0;
        if (probe.parentNode) probe.parentNode.removeChild(probe);
        return v;
    }

    // 部分 B站 客户端 webview 不透传安全区，env 和 SDK 都返回 0，
    // 这时按机型给一个保守兜底，避免顶部导航被刘海/挖孔摄像头压住。
    function fallbackTopInset() {
        if (window.innerHeight < window.innerWidth) return 0; // 横屏不兜底
        var ua = navigator.userAgent || '';
        if (/iPhone|iPad|iPod/.test(ua)) return 44;
        if (/Android/.test(ua)) return 24;
        return 0;
    }

    function applySafeArea(state) {
        var sdkTop = state && state.safeArea ? Number(state.safeArea.top) || 0 : 0;
        var sdkBottom = state && state.safeArea ? Number(state.safeArea.bottom) || 0 : 0;
        // SDK 安全区与系统安全区取最大值：摄像头/刘海、状态栏、B站胶囊都能避开
        var top = Math.max(sdkTop, envInset('top'));
        var bottom = Math.max(sdkBottom, envInset('bottom'));
        if (top <= 0) top = fallbackTopInset();
        var root = document.documentElement;
        root.style.setProperty('--toy-safe-top', top + 'px');
        root.style.setProperty('--toy-safe-bottom', bottom + 'px');
    }

    var offContainer = null;
    var tries = 0;
    function bindSafeArea() {
        // 先用系统安全区（刘海/挖孔摄像头、Home 指示条）兜底，SDK 数据到了再取更大值
        ensureViewportFit();
        applySafeArea(null);
        var toy = W.toy;
        if (!toy || typeof toy.getContainerState !== 'function') {
            if (++tries < 20) setTimeout(bindSafeArea, 300);
            return;
        }
        try {
            toy.getContainerState().then(applySafeArea).catch(function () {});
        } catch (e) {}
        try {
            if (typeof toy.onContainerChange === 'function') {
                offContainer = toy.onContainerChange(applySafeArea);
            }
        } catch (e) {}
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindSafeArea);
    } else {
        bindSafeArea();
    }
    function refreshSafeArea() {
        applySafeArea(null);
        try {
            if (W.toy && typeof W.toy.getContainerState === 'function') {
                W.toy.getContainerState().then(applySafeArea).catch(function () {});
            }
        } catch (e) {}
    }
    W.addEventListener('resize', refreshSafeArea);
    W.addEventListener('orientationchange', function () { setTimeout(refreshSafeArea, 300); });
    if (W.visualViewport) {
        W.visualViewport.addEventListener('resize', refreshSafeArea);
    }

    /* ---------- 合规：站外跳转与外部 iframe ---------- */
    function toast(msg) {
        try {
            if (W.UIManager && typeof W.UIManager.showToast === 'function') {
                W.UIManager.showToast(msg, 'info');
                return;
            }
        } catch (e) {}
        if (!document.body) return;
        var d = document.createElement('div');
        d.textContent = msg;
        d.style.cssText = 'position:fixed;left:50%;bottom:14%;transform:translateX(-50%);z-index:99999;'
            + 'padding:10px 16px;border-radius:10px;background:rgba(0,0,0,.85);color:#fff;'
            + 'font-size:14px;max-width:80%;text-align:center;pointer-events:none';
        document.body.appendChild(d);
        setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 2200);
    }

    function isExternal(u) {
        if (!u) return false;
        try {
            return new URL(u, location.href).origin !== location.origin;
        } catch (e) {
            return /^(https?:)?\/\//i.test(String(u));
        }
    }

    function toyNavigate(u) {
        try {
            if (W.toy && typeof W.toy.navigate === 'function') {
                W.toy.navigate({ url: u });
                return true;
            }
        } catch (e) {}
        return false;
    }

    W.open = function (u) {
        if (!u) return null;
        if (isExternal(u) && !toyNavigate(String(u))) toast('Toy 版不支持跳转站外页面');
        return null;
    };

    document.addEventListener('click', function (e) {
        var t = e.target;
        var a = t && t.closest ? t.closest('a[href]') : null;
        if (!a) return;
        var href = a.getAttribute('href') || '';
        if (!isExternal(href)) return;
        e.preventDefault();
        e.stopPropagation();
        if (!toyNavigate(a.href || href)) toast('Toy 版不支持跳转站外页面');
    }, true);

    var rawAppend = Element.prototype.appendChild;
    Element.prototype.appendChild = function (node) {
        if (node && node.tagName === 'IFRAME') {
            var src = node.getAttribute('src') || node.src || '';
            if (src) {
                toast('Toy 版已禁用外部页面嵌入');
                try { node.setAttribute('src', 'about:blank'); } catch (e) {}
                return node;
            }
        }
        return rawAppend.call(this, node);
    };

    document.addEventListener('DOMContentLoaded', function () {
        var list = document.querySelectorAll('iframe');
        for (var i = 0; i < list.length; i++) {
            try { list[i].setAttribute('src', 'about:blank'); } catch (e) {}
        }
    });
})();
