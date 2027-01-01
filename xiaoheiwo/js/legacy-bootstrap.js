/*!
 * 小黑窝社区 · 老设备适配引导（legacy-bootstrap）
 *
 * 职责：
 *   1) 在任何页面脚本之前运行，检测是否老内核（iOS 6 / Android 5 等）
 *   2) 老内核 → 注入 legacy-polyfill.js（补齐 fetch/Promise/Object.assign 等）
 *      + 注入 legacy.css（CSS 变量/布局/动画兜底）
 *   3) 老内核 → 给 <html> 加 class="legacy-device"，供各页面按需禁用重功能
 *   4) 现代设备 → 什么都不做（零开销）
 *
 * 本文件必须完全使用 ES5 语法（var / function），因为它要在 iOS 6 上被解析执行。
 * 它放在 legacy-guard 之前执行 —— 先补齐能力，再由 guard 决定「放行」还是「提示」。
 */
(function () {
    'use strict';

    var doc = document;
    var w = window;

    /* ---------- 1) 判定是否老内核 ---------- */
    var legacy = false;
    var ua = navigator.userAgent || '';

    // 能力探测：缺任一项即视为老内核
    function lacks(obj, key) {
        return !obj || typeof obj[key] === 'undefined';
    }

    var noCssVar = false;
    try {
        var probe = doc.createElement('div');
        probe.style.setProperty('--lg-p', '1');
        noCssVar = probe.style.getPropertyValue('--lg-p') !== '1';
    } catch (e) {
        noCssVar = true;
    }

    // Safari 6 / Chrome 37 的共同短板：fetch 与 Promise 缺失、CSS 变量不支持
    if (lacks(w, 'fetch') || lacks(w, 'Promise') || noCssVar) {
        legacy = true;
    }

    // UA 兜底：iOS ≤ 8 / Android ≤ 6 等即使能力齐备也要走降级
    var m = ua.match(/(?:iPhone|iPad|iPod)[^)]*OS (\d+)[_.]/) || ua.match(/CPU OS (\d+)[_.]/);
    if (m && parseInt(m[1], 10) <= 8) {
        legacy = true;
    }
    if (!legacy) {
        var am = ua.match(/Android (\d+)/);
        if (am && parseInt(am[1], 10) <= 6) {
            legacy = true;
        }
    }
    if (!legacy && /Windows Phone|IEMobile|Opera Mini/i.test(ua)) {
        legacy = true;
    }

    w.__legacyDevice = legacy;
    w.__legacyHasCssVar = !noCssVar;

    /* ---------- 2) 公共脚本加载器（现代/老设备都要用，必须定义在 legacy 分支之前） ----------
     * 站点公共脚本（script.js / pass-auth.js / sso-auto-login.js）是 ES6 源码，
     * iOS 6 Safari 遇到 const/let/箭头函数等语法会「整块放弃执行」，
     * 页面内容、公告、音乐、登录全部失效 —— 这是无法用 polyfill 解决的。
     * 因此用 Babel 转出语义等价的 ES5 产物（js/*.es5.js）：
     *   老设备 → 只加载 ES5 产物（连 ES6 版本都不请求，避免 SyntaxError）；
     *   现代设备 → 照旧加载原现代文件。
     *
     * 用法（写在原 script 标签的位置，保持执行顺序不变）：
     *   window.__lxhScript && window.__lxhScript(
     *       '/xiaoheiwo/script.js?v=20261219d',
     *       '/xiaoheiwo/js/script.es5.js?v=20261227a');
     *
     * 第三个参数 deferOnLegacy=true 时：老设备把该脚本推迟到 window.onload 之后再插入，
     * 不再阻塞首屏解析（登录态相关脚本不急用），现代设备忽略该参数、照旧同步加载。
     *
     * 注意：必须用 document.write 同步插入，动态 appendChild 的脚本是异步获取的，
     * 可能晚于页面后续 inline 脚本执行，导致顺序错乱。 */
    w.__lxhScript = function (modern, legacyUrl, deferOnLegacy) {
        if (legacy && deferOnLegacy) {
            var attach = function () {
                var s = doc.createElement('script');
                s.src = legacyUrl;
                s.async = false;
                (doc.getElementsByTagName('head')[0] || doc.documentElement).appendChild(s);
            };
            try {
                if (doc.readyState === 'complete') {
                    attach();
                } else {
                    w.addEventListener('load', attach, false);
                }
            } catch (e4) {
                /* 忽略 */
            }
            return;
        }
        var url = legacy ? legacyUrl : modern;
        try {
            doc.write('<scr' + 'ipt src="' + url + '"><\/scr' + 'ipt>');
        } catch (e3) {
            /* 忽略 */
        }
    };

    if (!legacy) {
        return;
    }

    /* ---------- 3) 打标记，供 CSS 与页面脚本判断 ---------- */
    var root = doc.documentElement;
    root.className = root.className ? (root.className + ' legacy-device') : 'legacy-device';

    /* ---------- 4) 注入能力补齐 + 样式兜底 ---------- */
    function addCss(href) {
        var l = doc.createElement('link');
        l.rel = 'stylesheet';
        l.href = href;
        (doc.getElementsByTagName('head')[0] || doc.documentElement).appendChild(l);
    }

    // 样式表立即注入（不阻塞等待）
    addCss('/xiaoheiwo/css/legacy.css?v=20261227c');

    /* 能力补齐脚本：
     *   动态插入的 <script src> 是异步加载的，可能晚于页面业务脚本执行 →
     *   那时 fetch 还没补上，角色页的 fetch() 又会报错。
     *   因此：解析期（readyState === 'loading'）用 document.write 同步插入，
     *   它会阻塞后续解析直到脚本加载并执行完，保证能力先于业务脚本就绪。 */
    if (!w.__legacyPolyfilled) {
        var POLYFILL_SRC = '/xiaoheiwo/js/legacy-polyfill.js?v=20261226f';
        if (doc.readyState === 'loading') {
            doc.write('<script src="' + POLYFILL_SRC + '"><\/script>');
        } else {
            var s = doc.createElement('script');
            s.src = POLYFILL_SRC;
            s.async = false;
            (doc.getElementsByTagName('head')[0] || doc.documentElement).appendChild(s);
        }
    }

    /* ---------- 5) 老设备：首屏关键兜底 + 纯 CSS 交互平替 + 资源瘦身 ---------- */
    /* 5.1 首屏关键样式内联。
     *   legacy.css 是异步注入的外链，网络慢或被拦时老设备就没有任何兜底样式，
     *   页面会按现代样式塌掉（汉堡菜单 .active 用 display:flex，iOS 6 不认 → 点了没反应）。
     *   这里把「能不能用」的关键规则直接内联进 <head>，随 HTML 一起到达。
     *   同时掐掉首屏两个流量/渲染大户：
     *     - 88KB 背景大图 background.jpg → 改纯色
     *     - 125KB 自定义字体 woff2（iOS 6 不认 font-display:swap，
     *       字体没到位前文字不显示，最长白屏 3 秒） */
    var KEY_CSS = [
        'html.legacy-device body{background-image:none!important;}',
        'html.legacy-device body:not(.dark-theme):not(.dark-page){background-color:#e9e7e0!important;}',
        'html.legacy-device body.dark-page{background-color:#0e1116!important;color:#d8dde3;}',
        "html.legacy-device *{font-family:'PingFang SC','Microsoft YaHei','Heiti SC',Arial,sans-serif!important;}",
        'html.legacy-device .lg-toggle{position:absolute;left:-9999px;top:0;width:1px;height:1px;opacity:0;}',
        'html.legacy-device .lg-label{position:fixed;display:block;z-index:3000;}',
        'html.legacy-device .lg-settings-label{z-index:20005;}',
        'html.legacy-device .lg-settings-close{position:absolute;top:12px;right:10px;display:block;width:30px;height:30px;line-height:30px;text-align:center;font-size:20px;color:#6b7b6b;z-index:20006;}',
        'html.legacy-device .lg-nav-toggle:checked~.nav-menu{display:block!important;}',
        'html.legacy-device .lg-set-toggle:checked~.settings-panel{opacity:1!important;visibility:visible!important;-webkit-transform:translateY(0)!important;transform:translateY(0)!important;}',
        'html.legacy-device .settings-panel .close-btn{visibility:hidden!important;}',
        'html.legacy-device .lg-nav-toggle:checked~.hamburger span:nth-child(1){-webkit-transform:translateY(8px) rotate(45deg);transform:translateY(8px) rotate(45deg);}',
        'html.legacy-device .lg-nav-toggle:checked~.hamburger span:nth-child(2){opacity:0;}',
        'html.legacy-device .lg-nav-toggle:checked~.hamburger span:nth-child(3){-webkit-transform:translateY(-8px) rotate(-45deg);transform:translateY(-8px) rotate(-45deg);}',
        /* 2012 风格皮肤的关键规则（外链 legacy.css 未加载时也生效） */
        'html.legacy-device .navbar{background:#3f6b36!important;background-image:-webkit-linear-gradient(top,#4c7f41,#3a6331)!important;border:0;border-bottom:3px solid #2c4d26;border-radius:0;box-shadow:0 2px 4px rgba(0,0,0,.25);}',
        'html.legacy-device .nav-container .nav-menu{background:#33592b;border-top:1px solid #2c4d26;border-bottom:1px solid #2c4d26;border-radius:0;box-shadow:none;}',
        'html.legacy-device .nav-container .nav-menu li a{border-radius:0;border-left:4px solid #33592b;color:#e2f0da;font-weight:bold;}',
        'html.legacy-device .nav-container .nav-menu li a:hover,html.legacy-device .nav-container .nav-menu li a.active{background:#4c7f41;color:#fff;border-left-color:#a8d18f;}',
        'html.legacy-device .logo{color:#fff;}',
        'html.legacy-device .btn{border:1px solid #3d6b35;border-radius:4px;font-weight:bold;box-shadow:0 1px 2px rgba(0,0,0,.18);text-shadow:0 -1px 0 rgba(0,0,0,.22);}',
        'html.legacy-device .container,html.legacy-device .card,html.legacy-device .content{background:#fff!important;background-image:none!important;border:1px solid #d4d0c8;border-radius:4px;box-shadow:0 1px 3px rgba(0,0,0,.07);}',
        'html.legacy-device .page-title,html.legacy-device .rh-section-title{border-bottom:2px solid #c3d9b8;letter-spacing:2px;}',
        'html.legacy-device .page-title::after,html.legacy-device .rh-section-title::after{display:none;}',
        /* 音乐播放器：540KB 背景大图在老设备上直接不下载（省首屏流量），
           控制条改成左右各留 8px 的整宽直角面板 —— 现代版靠 transform:translateX(-50%)
           居中，iOS 6 只认 -webkit-transform，这条失效后控制条会跑到视口外面。 */
        'html.legacy-device body.dark-player .bg-image{background-image:none!important;background-color:#141a22!important;}',
        'html.legacy-device body.dark-player .reflect-source{position:fixed!important;left:8px!important;right:8px!important;bottom:8px!important;width:auto!important;max-width:none!important;-webkit-transform:none!important;transform:none!important;}',
        'html.legacy-device body.dark-player .controls-bar{display:block!important;font-size:16px!important;border-radius:4px!important;}',
        'html.legacy-device body.dark-player .controls-row{display:block!important;text-align:center;}',
        'html.legacy-device body.dark-player .lyrics-list{-webkit-transform:none!important;transform:none!important;width:auto!important;height:auto!important;}',
        /* 文档区长代码块：老设备强制换行，避免顶破 320px 视口 */
        'html.legacy-device .code-block{white-space:pre-wrap!important;word-break:break-all!important;max-width:100%!important;}',
        'html.legacy-device .api-item code,html.legacy-device .docs-step code{display:inline!important;word-break:break-all!important;white-space:normal!important;}',
        /* 9 项功能缺陷的首屏关键兜底：白底白字/0×0 按钮（外链 legacy.css 未到位时也生效） */
        'html.legacy-device .game-card{display:block!important;background:#fff!important;border:1px solid #9d9689!important;}',
        'html.legacy-device .game-card-title{color:#2f5c28!important;}',
        'html.legacy-device .page-header h1{color:#2f5c28!important;}',
        'html.legacy-device .pa-login-btn{display:block!important;width:100%!important;height:auto!important;padding:12px 16px!important;background:#5a9150!important;color:#fff!important;}',
        'html.legacy-device .sponsor-btn{display:inline-block!important;background:#5a9150!important;color:#fff!important;}',
        'html.legacy-device .dev-modal-content{display:block!important;height:78%!important;overflow:hidden!important;}',
        'html.legacy-device .dev-modal-body{display:block!important;position:absolute!important;top:54px!important;left:0!important;right:0!important;bottom:0!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch!important;}'
    ].join('');
    try {
        if (doc.readyState === 'loading') {
            doc.write('<style>' + KEY_CSS + '<\/style>');
        } else {
            var keyStyle = doc.createElement('style');
            keyStyle.type = 'text/css';
            keyStyle.appendChild(doc.createTextNode(KEY_CSS));
            (doc.getElementsByTagName('head')[0] || doc.documentElement).appendChild(keyStyle);
        }
    } catch (e7) {
        /* 忽略 */
    }

    /* 5.2 音频断流：老设备不下载那首 930KB 的背景音乐。
     *   首页 <audio> 的 <source src> 在页面解析时就会触发下载，所以页面里已改成 data-src；
     *   这里再全局拦一道 HTMLMediaElement.src 的赋值（script.js 的 bgMusic.src = bgmList[i]），
     *   一律换成 2KB 静音文件。老设备设置面板里的音乐项已隐藏，不会出现「点了没声音」。 */
    try {
        var mediaProto = w.HTMLMediaElement ? w.HTMLMediaElement.prototype : null;
        var mediaDesc = mediaProto ? Object.getOwnPropertyDescriptor(mediaProto, 'src') : null;
        if (mediaProto && mediaDesc && mediaDesc.set && !mediaProto.__lxhSrcPatched) {
            Object.defineProperty(mediaProto, 'src', {
                configurable: true,
                enumerable: mediaDesc.enumerable,
                get: function () {
                    return mediaDesc.get ? mediaDesc.get.call(this) : this.getAttribute('src');
                },
                set: function () {
                    mediaDesc.set.call(this, '/xiaoheiwo/music/bgm-silent.mp3?v=20261226a');
                }
            });
            mediaProto.__lxhSrcPatched = true;
        }
    } catch (e8) {
        /* 忽略 */
    }

    /* 5.3 纯 CSS 交互平替：汉堡菜单与设置面板改由 checkbox 驱动，完全不依赖 JS 事件绑定。
     *   iOS 6 原生支持 <input type=checkbox> + :checked + <label for>，
     *   所以哪怕 script.es5.js 因任何原因没跑起来，菜单和设置面板照样能开。
     *   label 覆盖在原按钮上（位置用 getBoundingClientRect 实测），点击 label 即切换 checkbox。 */
    function placeLabel(label, target) {
        if (!label || !target) return;
        var r = target.getBoundingClientRect();
        if (!r || r.width <= 0 || r.height <= 0) return;
        label.style.left = Math.round(r.left) + 'px';
        label.style.top = Math.round(r.top) + 'px';
        label.style.width = Math.round(r.width) + 'px';
        label.style.height = Math.round(r.height) + 'px';
    }

    function setupLegacyUI() {
        var nav = doc.querySelector('.nav-container');
        var menu = nav ? nav.querySelector('.nav-menu') : null;
        var burger = doc.querySelector('.hamburger');
        if (menu && menu.parentNode && !doc.getElementById('lg-nav-toggle')) {
            var cb = doc.createElement('input');
            cb.type = 'checkbox';
            cb.id = 'lg-nav-toggle';
            cb.className = 'lg-toggle lg-nav-toggle';
            var lb = doc.createElement('label');
            lb.className = 'lg-label lg-nav-label';
            lb.setAttribute('for', 'lg-nav-toggle');
            menu.parentNode.insertBefore(cb, menu);
            menu.parentNode.insertBefore(lb, menu);
        }

        var panel = doc.getElementById('settingsPanel');
        var sbtn = doc.getElementById('settingsBtn');
        if (panel && sbtn && sbtn.parentNode === panel.parentNode && !doc.getElementById('lg-set-toggle')) {
            var cb2 = doc.createElement('input');
            cb2.type = 'checkbox';
            cb2.id = 'lg-set-toggle';
            cb2.className = 'lg-toggle lg-set-toggle';
            var lb2 = doc.createElement('label');
            lb2.className = 'lg-label lg-settings-label';
            lb2.setAttribute('for', 'lg-set-toggle');
            sbtn.parentNode.insertBefore(cb2, sbtn);
            sbtn.parentNode.insertBefore(lb2, sbtn);
        }

        /* 设置面板的关闭按钮：老设备面板由 CSS 驱动开合，原 onclick 只会加/去 .active，
           去不掉勾选状态 → 面板关不掉。这里用 label 顶替，点它即取消勾选。
           label 直接放进面板里用 absolute 定位 —— 面板展开前是 translateY(100%)，
           此时量不到它在视口内的位置，用 JS 测量会定位到屏幕外。 */
        var closeBtn = panel ? panel.querySelector('.close-btn') : null;
        if (panel && !doc.getElementById('lg-set-close')) {
            var lb3 = doc.createElement('label');
            lb3.id = 'lg-set-close';
            lb3.className = 'lg-label lg-settings-close';
            lb3.setAttribute('for', 'lg-set-toggle');
            lb3.appendChild(doc.createTextNode('×'));
            panel.appendChild(lb3);
        }

        function placeAll() {
            placeLabel(doc.querySelector('.lg-nav-label'), burger);
            placeLabel(doc.querySelector('.lg-settings-label'), sbtn);
        }
        placeAll();
        w.setTimeout(placeAll, 200);
        w.setTimeout(placeAll, 1000);
        w.addEventListener('resize', placeAll, false);
        w.addEventListener('orientationchange', placeAll, false);
        /* 面板开合后布局会变，重新对一次 label 位置 */
        try {
            var navCb = doc.getElementById('lg-nav-toggle');
            var setCb = doc.getElementById('lg-set-toggle');
            if (navCb) navCb.addEventListener('change', placeAll, false);
            if (setCb) setCb.addEventListener('change', placeAll, false);
        } catch (e9) {
            /* 忽略 */
        }

        /* 老设备不播背景音乐（音源已换成 2KB 静音文件），把音乐相关的设置整块隐藏，
           免得出现「点了没声音」 */
        try {
            var items = doc.querySelectorAll('.settings-content .setting-item');
            for (var k = 0; k < items.length; k++) {
                var it = items[k];
                if (it.querySelector('.music-control') || it.querySelector('.bgm-list')) {
                    it.className = it.className ? (it.className + ' lg-hide-music') : 'lg-hide-music';
                }
            }
        } catch (e10) {
            /* 忽略 */
        }
    }

    function bootLegacyUI() {
        setupLegacyUI();
        try {
            var bgm = doc.getElementById('bgMusic');
            if (bgm) {
                bgm.removeAttribute('autoplay');
                bgm.autoplay = false;
                bgm.setAttribute('preload', 'none');
                try { bgm.pause(); } catch (e5) {}
                var srcs = bgm.getElementsByTagName('source');
                for (var i = 0; i < srcs.length; i++) {
                    srcs[i].removeAttribute('src');
                }
                bgm.setAttribute('src', '/xiaoheiwo/music/bgm-silent.mp3?v=20261226a');
            }
        } catch (e6) {
            /* 忽略 */
        }
    }

    if (doc.readyState === 'loading') {
        doc.addEventListener('DOMContentLoaded', bootLegacyUI, false);
    } else {
        bootLegacyUI();
    }

})();
