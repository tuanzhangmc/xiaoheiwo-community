(function () {
    'use strict';

    var SKIP_KEY = 'lgskip=1';
    var MISS = [];
    var UA = (navigator.userAgent || '') + '';

    // 提示页地址：同源优先（站点部署在域名根目录）；若当前 host 不是本站域名
    // （例如某些页面被单独托管），回落到正式站点的绝对地址，避免跳到 404
    var origin = location.origin;
    if (!origin) {
        origin = (location.protocol || 'https:') + '//' + (location.host || '');
    }
    var host = location.host || '';
    var SUPPORT_URL;
    if (host && host.indexOf('xiaoheiwo.cn') < 0 && host !== 'localhost' && host !== '127.0.0.1' && host.indexOf('127.0.0.1:') !== 0) {
        SUPPORT_URL = 'https://xiaoheiwo.cn/xiaoheiwo/unsupported.html';
    } else {
        SUPPORT_URL = origin + '/xiaoheiwo/unsupported.html';
    }

    /* 需要较新浏览器的页面（2026- */
    var HEAVY_PAGES = [
        /\/xiaoheiwo\/chat\//,        // 聊天室 SPA + 论坛（含插件中心、embed、SSO 回调）
        /\/xiaoheiwo\/luo-lv2d/,      // Live2D / Live2D Toy（Pixi/mediapipe，WebGL + WASM）
        /\/xiaoheiwo\/luoxiaohe-game-song-happy\// // 罗小黑互动游戏：ES6 语法 + Canvas
    ];

    function miss(name) {
        MISS.push(name);
    }
    function hasWin(key) {
        return typeof window[key] !== 'undefined';
    }
    function hasObj(obj, key) {
        return !!(obj && typeof obj[key] !== 'undefined');
    }

    /* 0) 逃生阀：用户在提示页点了「仍要继续访问」，带 lgskip=1 回到原页不再拦截 */
    var search = location.search || '';
    var hash = location.hash || '';
    if (search.indexOf(SKIP_KEY) >= 0 || hash.indexOf(SKIP_KEY) >= 0) {
        window.__legacyGuardSkipped = true;
        return;
    }

    /* 是否老内核 —— legacy- */
    var isLegacy = !!window.__legacyDevice;

    /* 2) UA 兜底：即使能力检测侥幸通过，这些系统也明确跑不动本站 */
    var osLabel = '';
    // 注意顺序：Windows Phone 的 UA 里含 "Android 4.0"，必须先判 WP，否则会被误标成 Android 4
    if (/Windows Phone|IEMobile/i.test(UA)) {
        osLabel = 'Windows Phone';
    }
    if (!osLabel && /Opera Mini/i.test(UA)) {
        osLabel = 'Opera Mini';
    }
    if (!osLabel) {
        var am = UA.match(/Android (\d+)/);
        if (am && parseInt(am[1], 10) <= 5) {
            osLabel = 'Android ' + am[1];
        }
    }
    if (!osLabel) {
        var m = UA.match(/(?:iPhone|iPad|iPod)[^)]*OS (\d+)[_.]/) || UA.match(/CPU OS (\d+)[_.]/);
        if (m && parseInt(m[1], 10) <= 6) {
            osLabel = 'iOS ' + m[1];
        }
    }
    if (!isLegacy && !osLabel) {
        window.__legacyGuardOK = true;
        return;
    }

    /* 3) 静态内容页 → 放行（polyfill + legacy.css 已让它们可用） */
    var pathname = location.pathname || '';
    var isHeavy = false;
    for (var i = 0; i < HEAVY_PAGES.length; i++) {
        if (HEAVY_PAGES[i].test(pathname)) {
            isHeavy = true;
            break;
        }
    }

    if (!isHeavy) {
        window.__legacyGuardOK = true;
        window.__legacyAllowed = true;
        return;
    }

    /* 4) 重功能页面 → 提示（并说明是页面级限制，不是全站不支持） */
    if (hasWin('Promise')) {
        miss('Promise');
    }
    if (hasWin('fetch')) {
        miss('fetch');
    }
    if (hasObj(Object, 'assign')) {
        miss('Object.assign');
    }
    if (!hasWin('addEventListener')) {
        miss('addEventListener');
    }
    if (!hasObj(document.documentElement, 'classList')) {
        miss('classList');
    }
    if (!hasWin('WebGLRenderingContext')) {
        miss('WebGL');
    }

    var query = 'os=' + encodeURIComponent(osLabel || '未知系统') +
        '&miss=' + encodeURIComponent(MISS.join(' / ') || '未知') +
        '&ua=' + encodeURIComponent(UA.slice(0, 220)) +
        '&scope=page' +
        '&from=' + encodeURIComponent(location.href.slice(0, 500));
    var target = SUPPORT_URL + '?' + query;
    try {
        location.replace(target);
    } catch (e3) {
        location.href = target;
    }
})();
