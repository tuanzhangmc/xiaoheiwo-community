/*!
 * 小黑窝社区 · 老设备能力补齐（legacy-polyfill）
 *
 * 目标：让 iOS 6.1.3（Safari 6）、Android 5（Chrome 37）等老内核能正常浏览本站的
 *       「静态内容页」（首页 / 角色档案 / 关于 / 故事 / 系列等），重在保功能与流畅性。
 *
 * 补齐范围（Safari 6 / Chrome 37 确认缺失、且 polyfill 后行为一致的能力）：
 *   - fetch            → XMLHttpRequest 实现（含 Response.json / .text / .ok / .status）
 *   - Promise          → 极简 A+ 风格实现（支持 then/catch/all/race/resolve/reject）
 *   - Object.assign
 *   - Array.from
 *   - Array.prototype.includes / indexOf 之外的现代查找
 *   - String.prototype.includes / startsWith / endsWith / repeat / trimStart
 *   - Object.entries / Object.values
 *   - Number.isNaN / isFinite
 *   - Math.trunc
 *   - NodeList.prototype.forEach / HTMLCollection.prototype.forEach（Safari 10 才支持）
 *   - Element.matches（webkit 前缀已带，此处补标准名）
 *   - Element.closest（Safari 9 才支持；站点全局点击处理依赖它，缺失会抛 TypeError）
 *   - requestAnimationFrame（老 Safari 有 vendor 前缀版本）
 *   - CSS.escape（用属性转义实现）
 *
 * 不补齐（语法级无法 polyfill）：
 *   - ES6 语法本身（let/const/箭头函数/class/模板字符串/async-await）
 *     → 聊天室主程序与插件加载器是全量 ES6，老设备不加载它们（见 legacy-guard 的分流逻辑）
 *   - CSS 变量 / flex / grid / WebP / WOFF2 → 由 legacy.css 与图片兜底方案处理
 *
 * 约束：本文件必须完全使用 ES5 语法（var / function / 字符串拼接），
 *       因为它会在 iOS 6 这类内核上被解析执行。
 */
(function () {
    'use strict';

    var w = window;
    var doc = document;

    /* 标记：本次是否真的补齐过东西（供 legacy-guard 与调试使用） */
    var patched = [];
    window.__legacyPolyfilled = patched;

    function def(obj, key, fn) {
        if (obj && typeof obj[key] === 'undefined') {
            obj[key] = fn();
            patched.push(key);
        }
    }

    /* ---------- 1. Promise（极简实现，够用即可） ---------- */
    if (typeof w.Promise === 'undefined') {
        var PENDING = 0, FULFILLED = 1, REJECTED = 2;

        /* 注意：schedule / flush / handle 必须定义在 LegacyPromise 构造函数「之外」，
         * 因为原型方法 then() 也要调用它们；若定义在构造函数内部，
         * then() 会抛 ReferenceError，且该异常会被构造函数自身的 try/catch 吞掉，
         * 结果是 promise 被静默置为 rejected —— .then 回调永不触发且无任何报错。 */
        function schedule(fn) {
            if (typeof setTimeout === 'function') {
                setTimeout(fn, 0);
            } else {
                fn();
            }
        }

        function flush(p) {
            var cbs = p._cbs;
            p._cbs = [];
            for (var i = 0; i < cbs.length; i++) {
                handle(p, cbs[i]);
            }
        }

        function handle(p, cb) {
            var cbFn = (p._state === FULFILLED) ? cb.onFulfilled : cb.onRejected;
            if (typeof cbFn !== 'function') {
                (p._state === FULFILLED ? cb.resolve : cb.reject)(p._value);
                return;
            }
            schedule(function () {
                var out;
                try {
                    out = cbFn(p._value);
                } catch (e) {
                    cb.reject(e);
                    return;
                }
                cb.resolve(out);
            });
        }

        function LegacyPromise(executor) {
            var self = this;
            self._state = PENDING;
            self._value = undefined;
            self._cbs = [];

            function settle(state, value) {
                if (self._state !== PENDING) return;
                if (state === FULFILLED && value && typeof value.then === 'function') {
                    try {
                        value.then(function (v) { settle(FULFILLED, v); }, function (e) { settle(REJECTED, e); });
                    } catch (err) {
                        settle(REJECTED, err);
                    }
                    return;
                }
                self._state = state;
                self._value = value;
                schedule(function () { flush(self); });
            }

            try {
                executor(function (v) { settle(FULFILLED, v); }, function (e) { settle(REJECTED, e); });
            } catch (err) {
                settle(REJECTED, err);
            }
        }

        LegacyPromise.prototype.then = function (onFulfilled, onRejected) {
            var self = this;
            return new LegacyPromise(function (resolve, reject) {
                var cb = { onFulfilled: onFulfilled, onRejected: onRejected, resolve: resolve, reject: reject };
                self._cbs.push(cb);
                if (self._state !== PENDING) {
                    // 已经落地：直接排一次 flush，让回调按同一套调度路径执行
                    schedule(function () { flush(self); });
                }
            });
        };
        LegacyPromise.prototype['catch'] = function (onRejected) {
            return this.then(null, onRejected);
        };
        LegacyPromise.resolve = function (v) {
            if (v instanceof LegacyPromise) return v;
            return new LegacyPromise(function (resolve) { resolve(v); });
        };
        LegacyPromise.reject = function (e) {
            return new LegacyPromise(function (_, reject) { reject(e); });
        };
        LegacyPromise.all = function (list) {
            return new LegacyPromise(function (resolve, reject) {
                var arr = list || [];
                var out = [];
                var left = arr.length;
                if (!left) { resolve(out); return; }
                for (var i = 0; i < arr.length; i++) {
                    (function (idx) {
                        LegacyPromise.resolve(arr[idx]).then(function (v) {
                            out[idx] = v;
                            left--;
                            if (!left) resolve(out);
                        }, reject);
                    })(i);
                }
            });
        };
        LegacyPromise.race = function (list) {
            return new LegacyPromise(function (resolve, reject) {
                var arr = list || [];
                for (var i = 0; i < arr.length; i++) {
                    (function (v) { LegacyPromise.resolve(v).then(resolve, reject); })(arr[i]);
                }
            });
        };

        w.Promise = LegacyPromise;
        patched.push('Promise');
    }

    /* ---------- 2. fetch（XMLHttpRequest 实现） ---------- */
    if (typeof w.fetch === 'undefined') {
        function LegacyResponse(body, status, statusText, headers) {
            this._body = body;
            this.status = status;
            this.ok = status >= 200 && status < 300;
            this.statusText = statusText || '';
            this.headers = headers || {};
            this.url = '';
            this.type = 'basic';
        }
        LegacyResponse.prototype.text = function () {
            return w.Promise.resolve(this._body === undefined || this._body === null ? '' : String(this._body));
        };
        LegacyResponse.prototype.json = function () {
            var self = this;
            return w.Promise.resolve().then(function () {
                return JSON.parse(self._body);
            });
        };
        LegacyResponse.prototype.blob = function () {
            return w.Promise.resolve(new Blob([this._body]));
        };
        LegacyResponse.prototype.arrayBuffer = function () {
            return w.Promise.resolve(this._body);
        };
        LegacyResponse.prototype.clone = function () {
            return new LegacyResponse(this._body, this.status, this.statusText, this.headers);
        };

        function parseHeaders(raw) {
            var out = {};
            if (!raw) return out;
            var parts = String(raw).split(/\r?\n/);
            for (var i = 0; i < parts.length; i++) {
                var idx = parts[i].indexOf(':');
                if (idx > 0) {
                    out[parts[i].slice(0, idx).toLowerCase().trim()] = parts[i].slice(idx + 1).trim();
                }
            }
            return out;
        }

        function legacyFetch(url, options) {
            var opts = options || {};
            return new w.Promise(function (resolve, reject) {
                var xhr = new XMLHttpRequest();
                var method = (opts.method || 'GET').toUpperCase();
                var urlStr = String(url);

                xhr.open(method, urlStr, true);
                xhr.onreadystatechange = function () {
                    if (xhr.readyState !== 4) return;
                    var status = xhr.status;
                    // 0 = 网络层失败（CORS / 断网 / 被拦截）
                    if (status === 0) {
                        reject(new TypeError('Network request failed: ' + urlStr));
                        return;
                    }
                    var resp = new LegacyResponse(xhr.responseText, status, xhr.statusText, parseHeaders(xhr.getAllResponseHeaders()));
                    resp.url = urlStr;
                    resolve(resp);
                };
                xhr.onerror = function () {
                    reject(new TypeError('Network request failed: ' + urlStr));
                };

                try {
                    if (opts.headers) {
                        for (var key in opts.headers) {
                            if (Object.prototype.hasOwnProperty.call(opts.headers, key)) {
                                xhr.setRequestHeader(key, opts.headers[key]);
                            }
                        }
                    }
                    if (opts.credentials === 'include') {
                        xhr.withCredentials = true;
                    }
                    xhr.send(opts.body === undefined ? null : opts.body);
                } catch (e) {
                    reject(e);
                }
            });
        }
        legacyFetch.headers = function () { return new LegacyResponse('', 200, 'OK', {}); };

        w.fetch = legacyFetch;
        patched.push('fetch');
    }

    /* ---------- 3. Object.assign ---------- */
    def(Object, 'assign', function () {
        return function (target) {
            if (target === null || target === undefined) {
                throw new TypeError('Cannot convert undefined or null to object');
            }
            var to = Object(target);
            for (var i = 1; i < arguments.length; i++) {
                var src = arguments[i];
                if (src === null || src === undefined) continue;
                for (var key in src) {
                    if (Object.prototype.hasOwnProperty.call(src, key)) {
                        to[key] = src[key];
                    }
                }
            }
            return to;
        };
    });

    /* ---------- 4. Array.from ---------- */
    def(Array, 'from', function () {
        return function (source, mapFn, thisArg) {
            var out = [];
            if (source === null || source === undefined) {
                throw new TypeError('Array.from requires an array-like object');
            }
            var hasLen = typeof source.length === 'number';
            for (var i = 0; hasLen && i < source.length; i++) {
                out.push(mapFn ? mapFn.call(thisArg, source[i], i) : source[i]);
            }
            if (!hasLen) {
                for (var k in source) {
                    if (Object.prototype.hasOwnProperty.call(source, k)) {
                        out.push(mapFn ? mapFn.call(thisArg, source[k], k) : source[k]);
                    }
                }
            }
            return out;
        };
    });

    /* ---------- 5. 数组/字符串的现代方法 ---------- */
    def(Array.prototype, 'includes', function () {
        return function (search, fromIndex) {
            if (this.length === 0) return false;
            var arr = Array.prototype.slice.call(this);
            return arr.indexOf(search, fromIndex || 0) !== -1;
        };
    });

    def(Array.prototype, 'find', function () {
        return function (fn, thisArg) {
            for (var i = 0; i < this.length; i++) {
                if (fn.call(thisArg, this[i], i, this)) return this[i];
            }
            return undefined;
        };
    });

    def(Array.prototype, 'findIndex', function () {
        return function (fn, thisArg) {
            for (var i = 0; i < this.length; i++) {
                if (fn.call(thisArg, this[i], i, this)) return i;
            }
            return -1;
        };
    });

    def(String.prototype, 'includes', function () {
        return function (search, start) {
            return this.indexOf(search, start || 0) !== -1;
        };
    });

    def(String.prototype, 'startsWith', function () {
        return function (search, pos) {
            return this.slice(pos || 0, (pos || 0) + search.length) === search;
        };
    });

    def(String.prototype, 'endsWith', function () {
        return function (search, len) {
            var end = (len === undefined || len === null) ? this.length : len;
            return this.slice(end - search.length, end) === search;
        };
    });

    def(String.prototype, 'repeat', function () {
        return function (count) {
            var out = '';
            for (var i = 0; i < count; i++) out += this;
            return out;
        };
    });

    def(String.prototype, 'trimStart', function () {
        return function () { return this.replace(/^\s+/, ''); };
    });

    def(String.prototype, 'trimEnd', function () {
        return function () { return this.replace(/\s+$/, ''); };
    });

    def(String.prototype, 'padStart', function () {
        return function (len, pad) {
            var s = String(this);
            var p = pad === undefined ? ' ' : String(pad);
            while (s.length < len) s = p + s;
            return s;
        };
    });

    /* ---------- 6. Object.entries / values ---------- */
    def(Object, 'entries', function () {
        return function (obj) {
            var out = [];
            if (!obj) return out;
            for (var k in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, k)) out.push([k, obj[k]]);
            }
            return out;
        };
    });

    def(Object, 'values', function () {
        return function (obj) {
            var out = [];
            if (!obj) return out;
            for (var k in obj) {
                if (Object.prototype.hasOwnProperty.call(obj, k)) out.push(obj[k]);
            }
            return out;
        };
    });

    /* ---------- 7. Number / Math ---------- */
    def(Number, 'isNaN', function () {
        return function (v) { return typeof v === 'number' && isNaN(v); };
    });

    def(Number, 'isFinite', function () {
        return function (v) { return typeof v === 'number' && isFinite(v); };
    });

    def(Math, 'trunc', function () {
        return function (v) { return v < 0 ? Math.ceil(v) : Math.floor(v); };
    });

    /* ---------- 8. NodeList / HTMLCollection 的 forEach（Safari 10 才支持） ---------- */
    function addCollectionForEach(proto) {
        if (!proto || typeof proto.forEach === 'function') return;
        proto.forEach = function (fn, thisArg) {
            for (var i = 0; i < this.length; i++) {
                fn.call(thisArg, this[i], i, this);
            }
        };
    }
    if (w.NodeList) addCollectionForEach(w.NodeList.prototype);
    if (w.HTMLCollection) addCollectionForEach(w.HTMLCollection.prototype);

    /* ---------- 9. Element.matches / Element.closest ---------- */
    if (w.Element && !w.Element.prototype.matches) {
        w.Element.prototype.matches = w.Element.prototype.msMatchesSelector ||
            w.Element.prototype.webkitMatchesSelector || function () { return false; };
    }
    /* closest：Safari 9 才支持，iOS 6 没有。
       站点 script.js 的全局点击处理用了 e.target.closest(...)，缺它会直接抛 TypeError，
       导致该点击监听器整段失效（点汉堡菜单这类全局交互会没反应）。 */
    if (w.Element && !w.Element.prototype.closest) {
        w.Element.prototype.closest = function (selector) {
            var el = this;
            var matcher = w.Element.prototype.matches;
            if (!matcher) return null;
            while (el && el.nodeType === 1) {
                try {
                    if (matcher.call(el, selector)) return el;
                } catch (e) {
                    return null;
                }
                el = el.parentElement || el.parentNode;
            }
            return null;
        };
        patched.push('Element.closest');
    }

    /* ---------- 10. requestAnimationFrame（老 Safari 用 webkit 前缀） ---------- */
    if (!w.requestAnimationFrame) {
        var raf = w.webkitRequestAnimationFrame || w.mozRequestAnimationFrame ||
            w.oRequestAnimationFrame || w.msRequestAnimationFrame;
        if (raf) {
            w.requestAnimationFrame = function (cb) { return raf.call(w, cb); };
            patched.push('requestAnimationFrame');
        }
    }
    if (!w.cancelAnimationFrame) {
        var caf = w.webkitCancelAnimationFrame || w.mozCancelAnimationFrame ||
            w.oCancelAnimationFrame || w.msCancelAnimationFrame;
        if (caf) {
            w.cancelAnimationFrame = function (id) { return caf.call(w, id); };
        }
    }

    /* ---------- 11. CSS.escape ---------- */
    if (w.CSS && !w.CSS.escape && doc.createElement) {
        w.CSS.escape = function (value) {
            if (typeof value !== 'string') return '';
            return value.replace(/[^a-zA-Z0-9_-]/g, function (ch) { return '\\' + ch; });
        };
    }

    /* ---------- 12. 老设备标记：供页面按需禁用重功能 ---------- */
    // 说明：这里只做「能力标记」，不做拦截决策；拦截/放行由 legacy-guard 统一裁决
    w.__legacyDevice = true;
    w.__legacyHasCssVar = (function () {
        try {
            var el = doc.createElement('div');
            el.style.setProperty('--lg-p', '1');
            return el.style.getPropertyValue('--lg-p') === '1';
        } catch (e) {
            return false;
        }
    })();
    w.__legacyHasEs6 = (function () {
        try {
            var markerRan = false;
            var head = doc.getElementsByTagName('head')[0] || doc.documentElement;
            var m = doc.createElement('script');
            m.setAttribute('type', 'text/javascript');
            m.text = m.textContent = 'window.__lgProbeRan=1;';
            head.appendChild(m);
            markerRan = !!w.__lgProbeRan;
            try { delete w.__lgProbeRan; } catch (e) { w.__lgProbeRan = undefined; }
            if (!markerRan) return false;
            var p = doc.createElement('script');
            p.setAttribute('type', 'text/javascript');
            p.text = p.textContent = 'window.__lgEs6 = !!(function(){class A{};let a=1;const b=2;return (a)=>a+b;})();';
            head.appendChild(p);
            var ok = !!w.__lgEs6;
            try { delete w.__lgEs6; } catch (e) { w.__lgEs6 = undefined; }
            return ok;
        } catch (e) {
            return false;
        }
    })();
})();
