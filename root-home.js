/* 根首页交互：轻量滚动淡入 */
(function () {
    'use strict';

    var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function initReveal() {
        var targets = document.querySelectorAll('.rh-reveal');
        var i;
        // 降级分支：老内核（iOS 6 / Android 5）没有 IntersectionObserver，
        // 直接全部点亮。注意不能对 NodeList 用 forEach —— Safari 10 才支持。
        if (reduced || !('IntersectionObserver' in window)) {
            for (i = 0; i < targets.length; i++) {
                targets[i].classList.add('is-in');
            }
            return;
        }
        var io = new IntersectionObserver(function (entries) {
            for (var j = 0; j < entries.length; j++) {
                if (entries[j].isIntersecting) {
                    entries[j].target.classList.add('is-in');
                    io.unobserve(entries[j].target);
                }
            }
        }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' });
        for (i = 0; i < targets.length; i++) {
            io.observe(targets[i]);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initReveal);
    } else {
        initReveal();
    }
})();
