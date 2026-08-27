/* 妖灵社区 · 整站 PWA Service Worker */
const CACHE_NAME = 'xiaoheiwo-site-v3';
const PRECACHE = [
    '/',
    '/index.html',
    '/pages/download.html',
    '/manifest.json',
    '/logo.png',
    '/favicon.png',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/xiaoheiwo/index.html',
    '/xiaoheiwo/styles.css'
];

/* 安装：预缓存核心页面 */
self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE))
            .then(() => self.skipWaiting())
    );
});

/* 激活：清理旧缓存 */
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

/* 请求：静态资源缓存优先，动态接口与聊天室路径一律放行 */
self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
    const p = url.pathname;
    if (p.startsWith('/api/') || p.startsWith('/yaoLing/') || p.startsWith('/xiaoheiwo/chat/') || p.startsWith('/xiaoheiwo/fan/')) return;

    e.respondWith(
        caches.match(e.request).then((hit) => {
            if (hit) return hit;
            return fetch(e.request)
                .then((res) => {
                    if (res && res.status === 200 && res.type === 'basic') {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
                    }
                    return res;
                })
                .catch(() => caches.match('/index.html'));
        })
    );
});
