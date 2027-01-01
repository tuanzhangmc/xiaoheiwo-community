/*!
 * 小黑窝社区 · 老设备内核拦截（legacy-guard）
 *
 * 用途：站点自有 JS 大量使用 ES6 语法（class / let / const / 箭头函数）、Promise、
 *       async/await、fetch、Object.assign，自有样式表有 2700+ 处 CSS 变量 var(--*)，
 *       插件加载器（js/plugin-loader.js）更是全量 ES6 —— iOS 6、Android 5 等老内核
 *       既无法执行插件加载器与聊天主程序，样式也会整片崩塌。
 *
 * 策略（2026-12-26 调整，从「一律拦截」改为「分级降级」；2026-12-27 再次收缩）：
 *   1. 绝大多数页面 → 放行！
 *      legacy-bootstrap.js 已在前面注入 polyfill 与 legacy.css，
 *      补齐 fetch/Promise/CSS 变量后，老设备可以正常浏览文字与图片。
 *      页面自身的 ES6 业务脚本已全部改为「现代版 + .es5.js 双版本加载」，
 *      老设备不再请求任何 ES6 文件，parse error 归零。
 *   2. 三处重功能页面（聊天室+论坛 / Live2D / 罗小黑互动）→ 仍跳提示页，
 *      但提示文案为「本页面需要较新浏览器」，并给出静态页入口，不再是全站封杀。
 *   3. 逃生阀：URL 带 lgskip=1 时任何页面都放行。
 *
 * 约束：本文件必须完全使用 ES5 语法（var / function / 字符串拼接），
 *       因为它会在 iOS 6 这类内核上被解析执行；不得使用箭头函数、let/const、
 *       模板字符串、Promise、class、default 参数等任何 ES6+ 写法。
 *
 * 部署：本文件是「真源」，各页面 <head> 顶部的内联副本由工具
 *       （仓库外 C:\Apache24\tmp\lg-*.sh）批量生成。改规则后重新批量注入。
 */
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

    /* 需要较新浏览器的页面（2026-12-27 大幅收缩）。
     * 除下列三处外，主站所有页面都已支持老设备：
     *   ① 聊天室 + 论坛（/xiaoheiwo/chat/，含插件中心、embed、SSO 回调）
     *   ② Live2D / Live2D Toy（Pixi + mediapipe，WebGL + WASM，跑不动）
     *   ③ 罗小黑互动游戏（老 Canvas 游戏 + ES6 语法）
     * 其余页面（首页 / 角色 / 故事 / 系列 / 账号 / 管理后台 / 音乐 / 影视 / 第三方参考…）
     * 均已改为「现代走原现代文件、老设备走 Babel 转出的 .es5.js 产物」双版本加载。 */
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

    /* 1) 是否老内核 —— legacy-bootstrap.js 已提前判定并注入补齐脚本
     *    这里只做 UA 兜底（能力层面交给 bootstrap 处理） */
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
