/* 小黑窝聊天室 PWA Service Worker */
const CACHE_NAME = 'xiaoheiwo-chat-v20';
// 预缓存路径必须相对于本文件所在目录（作用域 /xiaoheiwo/chat/）。
// 之前写成 "/index.html" 这类根路径会 404，导致 addAll 整体失败。
const PRECACHE = [
    './index.html',
    './manifest.json',
    './css/style.css',
    './css/responsive.css',
    './css/forum.css',
    './js/storage.js',
    './js/app.js',
    './js/chat.js',
    './js/websocket.js',
    './js/user.js',
    './js/ui.js',
    './js/settings.js'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            // 逐个缓存并忽略单个失败，避免一个资源 404 让整个安装失败
            .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => null))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

    // 页面导航走网络优先，避免 Service Worker 长期返回旧的 index.html
    if (e.request.mode === 'navigate') {
        e.respondWith(
            fetch(e.request)
                .then((res) => {
                    if (res && res.status === 200 && res.type === 'basic') {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(e.request, copy));
                    }
                    return res;
                })
                .catch(() => caches.match(e.request).then((hit) => hit || caches.match('./index.html')))
        );
        return;
    }

    // 静态资源走缓存优先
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
                .catch(() => caches.match('./index.html'));
        })
    );
});
