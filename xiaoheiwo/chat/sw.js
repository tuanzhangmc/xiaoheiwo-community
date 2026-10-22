/* 小黑窝聊天室 PWA Service Worker */
const CACHE_NAME = 'xiaoheiwo-chat-v2';
const PRECACHE = [
    '/',
    '/index.html',
    '/manifest.json',
    '/css/style.css',
    '/css/responsive.css',
    '/css/forum.css',
    '/js/app.js',
    '/js/chat.js',
    '/js/websocket.js',
    '/js/user.js',
    '/js/ui.js',
    '/js/settings.js'
];

self.addEventListener('install', (e) => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(PRECACHE))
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

