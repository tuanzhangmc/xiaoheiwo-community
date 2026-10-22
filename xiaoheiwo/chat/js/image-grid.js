/* image-grid.js - 论坛图片九宫格组件（移动端朋友圈样式）
 * 1 张：大图模式（≤280px，高度随比例）；2-4 张：2 列正方形；5-9 张：3 列正方形
 * 自带全屏预览：左右滑动 / 方向键切换、Esc 或点遮罩关闭，无第三方依赖
 *
 * 用法：
 *   const html = ImageGrid.render(urls);   // urls: string[] 或 {url}[]，返回 HTML 字符串
 *   box.innerHTML = html;
 *   ImageGrid.bind(box);                   // 事件委托，后续动态插入的图片同样生效
 *   ImageGrid.open(urls, index);           // 直接打开预览（可选）
 */

(function (global) {
    'use strict';

    var NS = 'ig';

    // 默认缩略图还原：把常见缩略图地址还原成原图，供大图模式与预览使用
    // 支持形态：/img/a_140x140.jpg、/img/140x140_a.jpg、/img/a.jpg?thumb=140x140
    // 后端规则不同时，通过 render/bind 的 opts.resolveFull 传入自定义函数覆盖
    function defaultResolveFull(url) {
        if (!url) return url;
        return url
            .replace(/[?&]thumb=\d+x\d+[^&]*/g, '')
            .replace(/_\d+x\d+(?=\.\w+$)/, '')
            .replace(/\/\d+x\d+_/g, '/');
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    function normalize(item) {
        if (typeof item === 'string') return { url: item };
        return { url: item.url || item.src || '' };
    }

    // 核心渲染：按图片数量切换布局 class，返回 HTML 字符串
    function render(images, opts) {
        opts = opts || {};
        var resolveFull = opts.resolveFull || defaultResolveFull;
        var list = (images || []).map(normalize);
        var n = list.length;
        if (!n) return '';

        var sizeCls = n === 1 ? NS + '-1' : (n <= 4 ? NS + '-2' : NS + '-3');
        var items = list.map(function (it, i) {
            // 单图模式直接渲染原图，避免 140x140 缩略图放大到 280px 发糊
            var src = n === 1 ? resolveFull(it.url) : it.url;
            return '<a class="' + NS + '-item" data-index="' + i + '" href="#" role="button" aria-label="查看大图">' +
                '<img src="' + escapeHtml(src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' +
                '</a>';
        });
        return '<div class="' + NS + '-grid ' + sizeCls + '">' + items.join('') + '</div>';
    }

    // ---------- 全屏预览 ----------

    var viewer = null;   // DOM 单例，懒创建
    var vList = [];      // 当前预览的原图地址列表
    var vIndex = 0;
    var startX = 0;
    var startY = 0;

    function buildViewer() {
        var el = document.createElement('div');
        el.className = NS + '-viewer';
        el.innerHTML =
            '<div class="' + NS + '-viewer-stage">' +
                '<img class="' + NS + '-viewer-img" alt="">' +
            '</div>' +
            '<button class="' + NS + '-viewer-btn ' + NS + '-viewer-prev" aria-label="上一张">&#8249;</button>' +
            '<button class="' + NS + '-viewer-btn ' + NS + '-viewer-next" aria-label="下一张">&#8250;</button>' +
            '<button class="' + NS + '-viewer-close" aria-label="关闭">&#10005;</button>' +
            '<div class="' + NS + '-viewer-count"></div>';

        var img = el.querySelector('.' + NS + '-viewer-img');
        var count = el.querySelector('.' + NS + '-viewer-count');

        function show(i) {
            vIndex = (i + vList.length) % vList.length;
            img.style.opacity = '0';
            img.src = vList[vIndex];
            count.textContent = (vIndex + 1) + ' / ' + vList.length;
            img.onload = function () { img.style.opacity = '1'; };
        }

        function close() {
            el.classList.remove(NS + '-open');
            document.body.style.overflow = '';
            img.onload = null;
        }

        // 点遮罩空白处关闭
        el.addEventListener('click', function (e) {
            if (e.target === el || e.target.classList.contains(NS + '-viewer-stage')) close();
        });
        el.querySelector('.' + NS + '-viewer-close').addEventListener('click', close);
        el.querySelector('.' + NS + '-viewer-prev').addEventListener('click', function () { show(vIndex - 1); });
        el.querySelector('.' + NS + '-viewer-next').addEventListener('click', function () { show(vIndex + 1); });

        // 左右滑动切换：位移超 40px 且横向为主才触发
        var stage = el.querySelector('.' + NS + '-viewer-stage');
        stage.addEventListener('touchstart', function (e) {
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        }, { passive: true });
        stage.addEventListener('touchend', function (e) {
            var dx = e.changedTouches[0].clientX - startX;
            var dy = e.changedTouches[0].clientY - startY;
            if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                show(vIndex + (dx < 0 ? 1 : -1));
            }
        }, { passive: true });

        // 键盘：左右切换，Esc 关闭
        document.addEventListener('keydown', function (e) {
            if (!el.classList.contains(NS + '-open')) return;
            if (e.key === 'ArrowLeft') show(vIndex - 1);
            else if (e.key === 'ArrowRight') show(vIndex + 1);
            else if (e.key === 'Escape') close();
        });

        el._show = show;
        el._close = close;
        return el;
    }

    function open(list, index) {
        if (!viewer) viewer = buildViewer();
        vList = list.slice();
        viewer._show(index || 0);
        document.body.appendChild(viewer);
        void viewer.offsetHeight;   // 强制重排，让过渡动画生效
        viewer.classList.add(NS + '-open');
        document.body.style.overflow = 'hidden';
    }

    // 事件委托：容器内点击 .ig-item 收集同组图片后打开预览
    function bind(container, opts) {
        opts = opts || {};
        var resolveFull = opts.resolveFull || defaultResolveFull;
        container = container || document;
        container.addEventListener('click', function (e) {
            var item = e.target.closest ? e.target.closest('.' + NS + '-item') : null;
            if (!item) return;
            e.preventDefault();
            var grid = item.closest('.' + NS + '-grid');
            var imgs = grid.querySelectorAll('.' + NS + '-item img');
            var list = [];
            for (var i = 0; i < imgs.length; i++) {
                list.push(resolveFull(imgs[i].getAttribute('src')));
            }
            open(list, parseInt(item.getAttribute('data-index'), 10) || 0);
        });
    }

    global.ImageGrid = { render: render, bind: bind, open: open };
})(window);

