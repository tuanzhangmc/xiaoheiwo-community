function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function _createForOfIteratorHelper(e, t) { var _n = "undefined" != typeof Symbol && e[Symbol.iterator] || e["@@iterator"]; if (!_n) { if (Array.isArray(e) || (_n = _unsupportedIterableToArray(e)) || t && e && "number" == typeof e.length) { _n && (e = _n); var o = 0, F = function F() {}; return { s: F, n: function n() { return o >= e.length ? { done: !0 } : { done: !1, value: e[o++] }; }, e: function e(r) { throw r; }, f: F }; } throw new TypeError("Invalid attempt to iterate non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); } var a, i, u = !0; return { s: function s() { _n = _n.call(e); }, n: function n() { u = !0; var r = _n.next(); return r.done ? { done: !0 } : { value: r.value, done: u = !1 }; }, e: function e(r) { a = !0, i = r; }, f: function f() { try { if (!u) { var r = _n["return"]; if (null != r && (r = r.call(_n), Object(r) !== r)) throw TypeError("iterator result is not an object"); } } finally { if (a) throw i; } } }; }
function _unsupportedIterableToArray(t, e) { if (t) { if ("string" == typeof t) return _arrayLikeToArray(t, e); var o = {}.toString.call(t).slice(8, -1); return "Object" === o && t.constructor && (o = t.constructor.name), "Map" === o || "Set" === o ? Array.from(t) : "Arguments" === o || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(o) ? _arrayLikeToArray(t, e) : void 0; } }
function _arrayLikeToArray(r, a) { (null == a || a > r.length) && (a = r.length); for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e]; return n; }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 音乐播放器 - 交互逻辑 */

(function () {
  'use strict';

  // DOM 元素
  var audio = document.getElementById('audio');
  var btnPlay = document.getElementById('btnPlay');
  var btnPrev = document.getElementById('btnPrev');
  var btnNext = document.getElementById('btnNext');
  var btnShuffle = document.getElementById('btnShuffle');
  var btnRepeat = document.getElementById('btnRepeat');
  var iconPlay = document.getElementById('iconPlay');
  var iconPause = document.getElementById('iconPause');
  var progressBar = document.getElementById('progressBar');
  var progressFill = document.getElementById('progressFill');
  var progressHandle = document.getElementById('progressHandle');
  var timeCurrent = document.getElementById('timeCurrent');
  var timeTotal = document.getElementById('timeTotal');
  var lyricsList = document.getElementById('lyricsList');
  var lyricsReflectionList = document.querySelector('#lyricsReflection .lyrics-list');
  var record = document.getElementById('record');
  var uploadToggle = document.getElementById('uploadToggle');
  var uploadContent = document.getElementById('uploadContent');
  var blurSlider = document.getElementById('blurSlider');
  var blurValue = document.getElementById('blurValue');
  var reflectSource = document.getElementById('reflectSource');
  var reflectionStage = document.getElementById('reflectionStage');
  var waterTurbulence = document.querySelector('#waterRipple feTurbulence');
  var waterDisplacement = document.querySelector('#waterRipple feDisplacementMap');

  // 状态
  var lyrics = []; // 解析后的歌词数组
  var lrcMeta = {}; // LRC 元数据（ti/ar/al）
  var currentLyricIndex = -1;
  var isPlaying = false;
  var isShuffle = false;
  var isRepeat = false;
  var isDragging = false;
  var reflectionClone = null;
  var currentIndex = -1; // 当前播放的队列下标（-1 表示播放自定义上传音频）
  var currentSong = null; // 当前队列歌曲对象

  // 默认歌单
  var defaultPlaylist = {
    name: '罗小黑音乐',
    cover: 'music/bg.jpg',
    songs: [{
      title: '不再流浪',
      artist: '周深',
      src: 'music/不再流浪-周深.mp3',
      lrc: 'music/不再流浪-周深.lrc'
    }, {
      title: '嘘',
      artist: '艾索',
      src: 'music/嘘-艾索.mp3',
      lrc: 'music/嘘-艾索.lrc'
    }, {
      title: '嘘',
      artist: '艾索 (Pro)',
      src: 'music/嘘-艾索pro.mp3',
      lrc: 'music/嘘-艾索pro.lrc'
    }, {
      title: '宝贝别哭',
      artist: '艾索',
      src: 'music/宝贝别哭-艾索.mp3',
      lrc: 'music/宝贝别哭-艾索.lrc'
    }, {
      title: '晚安喵',
      artist: '艾索',
      src: 'music/晚安喵-艾索.mp3',
      lrc: 'music/晚安喵-艾索.lrc'
    }, {
      title: '嘿咻狂想曲',
      artist: '',
      src: 'music/嘿咻狂想曲.mp3'
    }, {
      title: '有你为家',
      artist: '醉雪',
      src: 'music/有你为家（《罗小黑战记》无限&amp;小黑原创同人曲）-醉雪.mp3',
      lrc: 'music/有你为家（《罗小黑战记》无限&amp;小黑原创同人曲）-醉雪.lrc'
    }, {
      title: '走过世界每个角落',
      artist: '周笔畅',
      src: 'music/走过世界每个角落-周笔畅.mp3',
      lrc: 'music/走过世界每个角落-周笔畅.lrc'
    }, {
      title: 'Unity',
      artist: '',
      src: 'music/unity.mp3'
    }, {
      title: '梦游',
      artist: '罗小黑战记',
      src: 'music/梦游-罗小黑战记.m4a',
      lrc: 'music/梦游-罗小黑战记.lrc',
      cover: 'music/梦游-罗小黑战记-封面.jpg'
    }]
  };

  // 无歌词文件时使用的占位歌词
  function makeFallbackLrc(song) {
    var t = song && song.title ? song.title : '未命名歌曲';
    var a = song && song.artist ? song.artist : '未知艺术家';
    return "[ti:".concat(t, "]\n[ar:").concat(a, "]\n\n[00:00.00]\u6682\u65E0\u6B4C\u8BCD\uFF0C\u8BF7\u6B23\u8D4F\u97F3\u4E50");
  }

  // 默认 LRC 歌词（占位示例，可通过上传 LRC 替换）
  var defaultLrc = "[ti:\u672A\u547D\u540D\u6B4C\u66F2]\n[ar:\u672A\u77E5\u827A\u672F\u5BB6]\n[al:Unknown]\n[by:Yuanbao]\n\n[00:00.00]\u6B22\u8FCE\u4F7F\u7528\u97F3\u4E50\u64AD\u653E\u5668\n[00:05.00]\u8BF7\u4E0A\u4F20 MP3 \u548C LRC \u6587\u4EF6\u5F00\u59CB\u4F53\u9A8C\n[00:10.00]";

  // Web Audio API（用于驱动水波纹强度）
  var audioCtx = null;
  var analyser = null;
  var sourceNode = null;
  var visualizerRunning = false;
  var smoothedEnergy = 0;

  // 水波纹动画
  var rippleFrameId = null;
  var rippleTime = 0;
  var lastSyncTime = 0;
  function initAudioVisualizer() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      sourceNode = audioCtx.createMediaElementSource(audio);
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
    } catch (e) {
      console.warn('Web Audio API 不可用:', e);
    }
  }
  function getAudioEnergy() {
    if (!analyser) return 0;
    var n = analyser.frequencyBinCount;
    var data = new Uint8Array(n);
    analyser.getByteFrequencyData(data);
    var sum = 0;
    for (var i = 0; i < n; i++) sum += data[i];
    return sum / n / 255;
  }

  // 水面倒影：克隆控制栏并实时同步状态
  function positionReflection() {
    if (!reflectSource || !reflectionStage) return;
    // 移动端 CSS 已接管 fixed 定位，JS 不再覆盖，避免错位
    if (window.innerWidth <= 900) {
      reflectionStage.style.top = '';
      reflectionStage.style.bottom = '';
      reflectionStage.style.height = '';
      reflectionStage.style.left = '';
      reflectionStage.style.width = '';
      return;
    }
    var rect = reflectSource.getBoundingClientRect();
    // 舞台可能居中偏移，需要换算成相对 .scene 的坐标
    var sceneEl = document.querySelector('.scene');
    var sceneRect = sceneEl ? sceneEl.getBoundingClientRect() : {
      top: 0
    };
    // 倒影从控制栏正下方开始，一直延伸到视口最底部（水面吸附底部）
    reflectionStage.style.top = rect.bottom - sceneRect.top + 'px';
    reflectionStage.style.bottom = 'auto';
    reflectionStage.style.height = Math.max(0, window.innerHeight - rect.bottom) + 'px';
  }
  function initReflection() {
    if (!reflectSource || !reflectionStage) return;
    reflectionStage.innerHTML = '';
    reflectionClone = reflectSource.cloneNode(true);
    reflectionClone.removeAttribute('id');
    reflectionClone.style.pointerEvents = 'none';
    reflectionStage.appendChild(reflectionClone);
    positionReflection();
    syncReflectionState();
  }
  function syncReflectionState() {
    if (!reflectionClone) return;
    var cloneFill = reflectionClone.querySelector('#progressFill');
    var cloneHandle = reflectionClone.querySelector('#progressHandle');
    if (cloneFill) cloneFill.style.width = progressFill.style.width;
    if (cloneHandle) cloneHandle.style.left = progressHandle.style.left;
    var clonePlay = reflectionClone.querySelector('#iconPlay');
    var clonePause = reflectionClone.querySelector('#iconPause');
    if (clonePlay) clonePlay.style.display = iconPlay.style.display;
    if (clonePause) clonePause.style.display = iconPause.style.display;
  }
  function startRippleAnimation() {
    if (rippleFrameId) return;
    var lastTime = performance.now();
    function loop(now) {
      var dt = (now - lastTime) / 1000;
      lastTime = now;
      rippleTime += dt;

      // 读取音频能量（无音频播放时水面保持平缓）
      var energy = 0;
      if (visualizerRunning && analyser) {
        energy = getAudioEnergy();
        smoothedEnergy += (energy - smoothedEnergy) * 0.15;
      } else {
        smoothedEnergy += (0 - smoothedEnergy) * 0.05;
      }
      var e = smoothedEnergy;

      // 更新 SVG 水波纹滤镜参数 - 细密横向水纹
      if (waterTurbulence && waterDisplacement) {
        var baseX = 0.045 + e * 0.035;
        var baseY = 0.003 + e * 0.004;
        waterTurbulence.setAttribute('baseFrequency', "".concat(baseX.toFixed(5), " ").concat(baseY.toFixed(5)));
        waterTurbulence.setAttribute('seed', Math.floor(rippleTime * 16 + e * 40));
        waterDisplacement.setAttribute('scale', (5 + e * 22).toFixed(1));
      }

      // 每 100ms 同步一次倒影状态
      if (now - lastSyncTime > 100) {
        syncReflectionState();
        lastSyncTime = now;
      }
      rippleFrameId = requestAnimationFrame(loop);
    }
    rippleFrameId = requestAnimationFrame(loop);
  }
  function stopRippleAnimation() {
    if (rippleFrameId) {
      cancelAnimationFrame(rippleFrameId);
      rippleFrameId = null;
    }
  }
  function startVisualizer() {
    if (!audioCtx) initAudioVisualizer();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    visualizerRunning = true;
  }
  function stopVisualizer() {
    visualizerRunning = false;
  }

  // 从后台歌单（playlist.json）加载；失败时保留内置默认歌单
  function loadRemotePlaylist() {
    return _loadRemotePlaylist.apply(this, arguments);
  }
  function _loadRemotePlaylist() {
    _loadRemotePlaylist = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
      var res, data, _t;
      return _regenerator().w(function (_context) {
        while (1) switch (_context.p = _context.n) {
          case 0:
            _context.p = 0;
            _context.n = 1;
            return fetch('playlist.json?t=' + Date.now(), {
              cache: 'no-store'
            });
          case 1:
            res = _context.v;
            if (res.ok) {
              _context.n = 2;
              break;
            }
            return _context.a(2);
          case 2:
            _context.n = 3;
            return res.json();
          case 3:
            data = _context.v;
            if (data && Array.isArray(data.songs) && data.songs.length) {
              defaultPlaylist = {
                name: data.name || defaultPlaylist.name,
                cover: data.cover || defaultPlaylist.cover,
                songs: data.songs
              };
            }
            _context.n = 5;
            break;
          case 4:
            _context.p = 4;
            _t = _context.v;
            console.warn('加载后台歌单失败，使用内置歌单:', _t);
          case 5:
            return _context.a(2);
        }
      }, _callee, null, [[0, 4]]);
    }));
    return _loadRemotePlaylist.apply(this, arguments);
  } // 访问统计：每个浏览器会话上报一次
  function trackVisit() {
    try {
      if (sessionStorage.getItem('mp_visit_logged')) return;
      sessionStorage.setItem('mp_visit_logged', '1');
      fetch('/api/yaoLing/music/visit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: '{}',
        keepalive: true
      })["catch"](function () {/* 统计失败不影响播放 */});
    } catch (e) {/* 隐私模式下 sessionStorage 可能不可用 */}
  }
  function init() {
    return _init.apply(this, arguments);
  }
  function _init() {
    _init = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2() {
      return _regenerator().w(function (_context2) {
        while (1) switch (_context2.n) {
          case 0:
            _context2.n = 1;
            return loadRemotePlaylist();
          case 1:
            trackVisit();
            renderPlaylist();
            // 默认加载歌单第一首（不自动播放，等待用户点击）
            if (defaultPlaylist.songs.length) {
              loadSong(0, {
                autoplay: false
              });
            } else {
              parseAndLoadLyrics(defaultLrc);
            }
            setupEventListeners();
            initBiliSearch();
            audio.volume = 0.8;
            initReflection();
            startRippleAnimation();
          case 2:
            return _context2.a(2);
        }
      }, _callee2);
    }));
    return _init.apply(this, arguments);
  } // LRC 解析
  function parseLrc(lrcText) {
    var lines = lrcText.split('\n');
    var result = [];
    var meta = {}; // ti/ar/al 等元数据
    var timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/;
    var metaRegex = /^\[(ti|ar|al|by|offset):(.*)\]$/i;
    var _iterator = _createForOfIteratorHelper(lines),
      _step;
    try {
      for (_iterator.s(); !(_step = _iterator.n()).done;) {
        var line = _step.value;
        var trimmed = line.trim();
        if (!trimmed) continue;
        var metaMatch = trimmed.match(metaRegex);
        if (metaMatch) {
          meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
          continue;
        }
        var timeMatches = trimmed.match(/\[\d{2}:\d{2}\.\d{2,3}\]/g);
        if (timeMatches) {
          var text = trimmed.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
          var _iterator2 = _createForOfIteratorHelper(timeMatches),
            _step2;
          try {
            for (_iterator2.s(); !(_step2 = _iterator2.n()).done;) {
              var tag = _step2.value;
              var m = tag.match(timeRegex);
              if (m) {
                var mins = parseInt(m[1], 10);
                var secs = parseInt(m[2], 10);
                var ms = parseInt(m[3].padEnd(3, '0'), 10);
                var time = mins * 60 + secs + ms / 1000;
                result.push({
                  time: time,
                  text: text
                });
              }
            }
          } catch (err) {
            _iterator2.e(err);
          } finally {
            _iterator2.f();
          }
        }
      }
    } catch (err) {
      _iterator.e(err);
    } finally {
      _iterator.f();
    }
    result.sort(function (a, b) {
      return a.time - b.time;
    });
    // 保存元数据供歌曲信息展示
    lrcMeta = meta;
    return result;
  }

  // 更新歌曲信息（歌名/歌手）
  function updateTrackInfo() {
    var titleEl = document.getElementById('trackTitle');
    var artistEl = document.getElementById('trackArtist');
    if (!titleEl) return;
    // 歌单歌曲优先使用列表数据，其次使用 LRC 元数据（上传场景）
    var title = currentSong && currentSong.title || lrcMeta.ti || '';
    var artist = currentSong && currentSong.artist || lrcMeta.ar || '';
    if (title) titleEl.textContent = title;
    if (artist) artistEl.textContent = artist;
  }

  // 歌单：渲染列表
  function renderPlaylist() {
    var list = document.getElementById('playlistList');
    if (!list) return;
    list.innerHTML = '';
    defaultPlaylist.songs.forEach(function (song, i) {
      var li = document.createElement('li');
      li.className = 'playlist-item';
      li.dataset.index = i;
      li.innerHTML = "\n                <span class=\"pl-index\">".concat(i + 1, "</span>\n                <span class=\"pl-playing\"><span></span><span></span><span></span></span>\n                <div class=\"pl-info\">\n                    <div class=\"pl-title\"></div>\n                    <div class=\"pl-artist\"></div>\n                </div>");
      li.querySelector('.pl-title').textContent = song.title;
      li.querySelector('.pl-artist').textContent = song.artist || '未知艺术家';
      li.addEventListener('click', function () {
        loadSong(i, {
          autoplay: true
        });
      });
      list.appendChild(li);
    });
    var countEl = document.getElementById('playlistCount');
    if (countEl) countEl.textContent = defaultPlaylist.songs.length + ' 首';
  }

  // 歌单：高亮当前歌曲并滚动到可视区
  function highlightPlaylist() {
    var items = document.querySelectorAll('#playlistList .playlist-item');
    items.forEach(function (item, i) {
      item.classList.toggle('active', i === currentIndex);
    });
    var list = document.getElementById('playlistList');
    var active = document.querySelector('#playlistList .playlist-item.active');
    if (list && active) {
      var top = active.offsetTop;
      var bottom = top + active.offsetHeight;
      if (top < list.scrollTop) {
        list.scrollTop = top - 8;
      } else if (bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = bottom - list.clientHeight + 8;
      }
    }
  }

  // 歌单：加载并播放指定歌曲
  function loadSong(index) {
    var _ref = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {},
      _ref$autoplay = _ref.autoplay,
      autoplay = _ref$autoplay === void 0 ? false : _ref$autoplay;
    var song = defaultPlaylist.songs[index];
    if (!song) return;
    currentIndex = index;
    currentSong = song;

    // 唱片盒默认使用歌单封面 bg.jpg；单曲带 cover 时优先用单曲封面
    var sleeveImg = document.getElementById('sleeveImg');
    if (sleeveImg) {
      sleeveImg.src = song.cover || defaultPlaylist.cover;
      sleeveImg.style.display = '';
      document.getElementById('sleevePlaceholder').style.display = 'none';
    }
    audio.src = encodeURI(song.src);

    // 歌词：优先加载同名 .lrc，失败或无歌词文件时使用占位
    if (song.lrc) {
      fetch(encodeURI(song.lrc)).then(function (r) {
        if (!r.ok) throw new Error('lrc not found');
        return r.text();
      }).then(function (text) {
        return parseAndLoadLyrics(text);
      })["catch"](function () {
        return parseAndLoadLyrics(makeFallbackLrc(song));
      });
    } else {
      parseAndLoadLyrics(makeFallbackLrc(song));
    }
    updateTrackInfo();
    highlightPlaylist();
    if (autoplay) {
      audio.play().then(function () {
        setPlayingState(true);
        startVisualizer();
      })["catch"](function () {/* 用户未交互时可能被浏览器拦截，忽略 */});
    }
  }

  // 歌单：随机下一首（shuffle 模式）
  function randomIndex() {
    if (defaultPlaylist.songs.length <= 1) return 0;
    var idx;
    do {
      idx = Math.floor(Math.random() * defaultPlaylist.songs.length);
    } while (idx === currentIndex);
    return idx;
  }

  // 歌单：下一首 / 上一首
  function nextSong() {
    var autoplay = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : true;
    if (!defaultPlaylist.songs.length) return;
    var next = currentIndex + 1;
    if (isShuffle) next = randomIndex();
    if (next >= defaultPlaylist.songs.length) next = 0;
    if (next < 0) next = 0; // 播放自定义音频时回到队列第一首
    loadSong(next, {
      autoplay: autoplay
    });
  }
  function prevSong() {
    if (!defaultPlaylist.songs.length) return;
    var prev = currentIndex - 1;
    if (isShuffle) prev = randomIndex();
    if (prev < 0) prev = defaultPlaylist.songs.length - 1;
    loadSong(prev, {
      autoplay: true
    });
  }

  // 歌单：面板开关（控制栏"歌单"按钮，点击面板外关闭）
  function setupPlaylistToggle() {
    var toggle = document.getElementById('btnPlaylist');
    var content = document.getElementById('playlistContent');
    if (!toggle || !content) return;
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var opening = content.style.display === 'none';
      content.style.display = opening ? '' : 'none';
      toggle.classList.toggle('active', opening);
    });
    document.addEventListener('click', function (e) {
      var panel = document.getElementById('playlistPanel');
      if (panel && !panel.contains(e.target) && content.style.display !== 'none') {
        content.style.display = 'none';
        toggle.classList.remove('active');
      }
    });
  }

  // 加载歌词到 DOM
  function loadLyricsToDOM(lyricsData) {
    lyricsList.innerHTML = '';
    for (var i = 0; i < 3; i++) {
      var li = document.createElement('li');
      li.className = 'placeholder';
      li.innerHTML = '&nbsp;';
      lyricsList.appendChild(li);
    }
    lyricsData.forEach(function (item, index) {
      var li = document.createElement('li');
      li.dataset.index = index;
      li.dataset.time = item.time;
      li.textContent = item.text || '';
      li.addEventListener('click', function () {
        if (audio.duration) {
          audio.currentTime = item.time;
          updateLyricHighlight(item.time);
        }
      });
      lyricsList.appendChild(li);
    });
    for (var _i = 0; _i < 3; _i++) {
      var _li = document.createElement('li');
      _li.className = 'placeholder';
      _li.innerHTML = '&nbsp;';
      lyricsList.appendChild(_li);
    }
    syncLyricsReflection(0);
  }

  // 同步歌词倒影（内容 + 高亮 + 滚动）
  function syncLyricsReflection(scrollOffset) {
    if (!lyricsReflectionList) return;

    // 镜像歌词内容与源一致
    lyricsReflectionList.innerHTML = lyricsList.innerHTML;

    // 同步高亮状态
    var srcLis = lyricsList.querySelectorAll('li:not(.placeholder)');
    var mirrorLis = lyricsReflectionList.querySelectorAll('li:not(.placeholder)');
    mirrorLis.forEach(function (li) {
      return li.classList.remove('active', 'passed');
    });
    srcLis.forEach(function (li, i) {
      if (!mirrorLis[i]) return;
      if (li.classList.contains('active')) mirrorLis[i].classList.add('active');
      if (li.classList.contains('passed')) mirrorLis[i].classList.add('passed');
    });

    // 同步滚动：镜像在翻转坐标系中与源保持对称
    var mirrorH = lyricsReflectionList.getBoundingClientRect().height || 0;
    lyricsReflectionList.style.transform = "translateY(-".concat(mirrorH + (scrollOffset || 0), "px)");
  }

  // 解析并加载歌词
  function parseAndLoadLyrics(lrcText) {
    lyrics = parseLrc(lrcText);
    loadLyricsToDOM(lyrics);
    updateTrackInfo();
    currentLyricIndex = -1;
    // 移动端：歌词玻璃板 overflow 裁切，需立即把首行歌词滚动到可视区，避免歌词区域空白
    if (window.innerWidth <= 900) updateLyricHighlight(0);
  }

  // 更新歌词高亮
  function updateLyricHighlight(currentTime) {
    if (!lyrics.length) return;
    var newIndex = -1;
    for (var i = 0; i < lyrics.length; i++) {
      if (currentTime >= lyrics[i].time) {
        newIndex = i;
      } else {
        break;
      }
    }
    if (newIndex !== currentLyricIndex) {
      var allLi = lyricsList.querySelectorAll('li:not(.placeholder)');
      allLi.forEach(function (li) {
        return li.classList.remove('active', 'passed');
      });
      currentLyricIndex = newIndex;
      if (currentLyricIndex >= 0) {
        for (var _i2 = 0; _i2 <= currentLyricIndex; _i2++) {
          var li = allLi[_i2];
          if (li) {
            if (_i2 === currentLyricIndex) li.classList.add('active');else li.classList.add('passed');
          }
        }
        var activeLi = allLi[currentLyricIndex];
        if (activeLi) {
          var containerEl = document.querySelector('.lyrics-container');
          var containerHeight = containerEl ? containerEl.clientHeight : 380;
          var liHeight = activeLi.offsetHeight || 53;
          var scrollOffset = activeLi.offsetTop - containerHeight / 2 + liHeight / 2;
          lyricsList.style.transform = "translateY(-".concat(scrollOffset, "px)");
          syncLyricsReflection(scrollOffset);
        }
      }
    }
  }

  // 播放 / 暂停
  function togglePlay() {
    if (audio.paused) {
      audio.play().then(function () {
        setPlayingState(true);
        startVisualizer();
      })["catch"](function (err) {
        console.warn('播放失败:', err);
      });
    } else {
      audio.pause();
      setPlayingState(false);
      stopVisualizer();
    }
  }
  function setPlayingState(playing) {
    isPlaying = playing;
    if (playing) {
      iconPlay.style.display = 'none';
      iconPause.style.display = '';
      record.classList.add('spinning');
    } else {
      iconPlay.style.display = '';
      iconPause.style.display = 'none';
      record.classList.remove('spinning');
    }
  }

  // 进度条更新
  function updateProgress() {
    if (!audio.duration || isNaN(audio.duration)) return;
    var pct = audio.currentTime / audio.duration * 100;
    progressFill.style.width = pct + '%';
    progressHandle.style.left = pct + '%';
    timeCurrent.textContent = formatTime(audio.currentTime);
  }
  function seekTo(e) {
    if (!audio.duration) return;
    var rect = progressBar.getBoundingClientRect();
    var pct = (e.clientX - rect.left) / rect.width;
    var targetTime = pct * audio.duration;
    audio.currentTime = Math.max(0, Math.min(targetTime, audio.duration));
    updateProgress();
    updateLyricHighlight(audio.currentTime);
  }

  // 时间格式化
  function formatTime(seconds) {
    if (isNaN(seconds)) return '0:00';
    var m = Math.floor(seconds / 60);
    var s = Math.floor(seconds % 60);
    return "".concat(m, ":").concat(s.toString().padStart(2, '0'));
  }
  var biliPage = 1;
  var biliKeyword = '';
  var biliLoading = false;
  var biliPlaying = false;
  function formatBiliPlay(n) {
    n = Number(n) || 0;
    if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
    if (n >= 10000) return (n / 10000).toFixed(1) + '万';
    return String(n);
  }
  function setBiliTip(text, isError) {
    var tip = document.getElementById('biliTip');
    if (!tip) return;
    tip.textContent = text;
    tip.classList.toggle('error', !!isError);
  }
  function renderBiliResults(items, append) {
    var list = document.getElementById('biliResults');
    if (!list) return;
    if (!append) list.innerHTML = '';
    items.forEach(function (item) {
      var li = document.createElement('li');
      li.className = 'bili-item';
      li.innerHTML = '<img alt="" loading="lazy" referrerpolicy="no-referrer">' + '<div class="bi-info"><div class="bi-title"></div><div class="bi-meta"></div></div>';
      var img = li.querySelector('img');
      if (item.pic) {
        img.src = item.pic;
      } else {
        img.style.display = 'none';
      }
      li.querySelector('.bi-title').textContent = item.title;
      li.querySelector('.bi-meta').textContent = (item.author || '未知UP') + (item.duration ? ' · ' + item.duration : '') + (item.play ? ' · ' + formatBiliPlay(item.play) + '播放' : '');
      li.addEventListener('click', function () {
        return playBiliItem(item, li);
      });
      list.appendChild(li);
    });
  }
  function searchBili(_x) {
    return _searchBili.apply(this, arguments);
  }
  function _searchBili() {
    _searchBili = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee3(reset) {
      var input, keyword, moreBtn, res, data, _t2;
      return _regenerator().w(function (_context3) {
        while (1) switch (_context3.p = _context3.n) {
          case 0:
            input = document.getElementById('biliKeyword');
            keyword = input ? input.value.trim() : '';
            if (keyword) {
              _context3.n = 1;
              break;
            }
            setBiliTip('请输入要搜索的歌名或 UP 主', true);
            return _context3.a(2);
          case 1:
            if (!biliLoading) {
              _context3.n = 2;
              break;
            }
            return _context3.a(2);
          case 2:
            if (reset || keyword !== biliKeyword) {
              biliKeyword = keyword;
              biliPage = 1;
            }
            biliLoading = true;
            moreBtn = document.getElementById('biliMore');
            if (moreBtn) moreBtn.disabled = true;
            setBiliTip(biliPage === 1 ? '搜索中…' : '加载中…');
            _context3.p = 3;
            _context3.n = 4;
            return fetch('/api/yaoLing/bili/search?keyword=' + encodeURIComponent(keyword) + '&page=' + biliPage);
          case 4:
            res = _context3.v;
            _context3.n = 5;
            return res.json();
          case 5:
            data = _context3.v;
            if (data.success) {
              _context3.n = 6;
              break;
            }
            setBiliTip(data.error || '搜索失败', true);
            return _context3.a(2);
          case 6:
            renderBiliResults(data.items || [], biliPage > 1);
            setBiliTip(data.items && data.items.length ? '点击任意结果即可在线播放' : '没有找到相关音乐');
            if (moreBtn) moreBtn.style.display = data.hasMore ? '' : 'none';
            _context3.n = 8;
            break;
          case 7:
            _context3.p = 7;
            _t2 = _context3.v;
            setBiliTip('网络请求失败，请稍后再试', true);
          case 8:
            _context3.p = 8;
            biliLoading = false;
            if (moreBtn) moreBtn.disabled = false;
            return _context3.f(8);
          case 9:
            return _context3.a(2);
        }
      }, _callee3, null, [[3, 7, 8, 9]]);
    }));
    return _searchBili.apply(this, arguments);
  }
  function playBiliItem(_x2, _x3) {
    return _playBiliItem.apply(this, arguments);
  }
  function _playBiliItem() {
    _playBiliItem = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee4(item, li) {
      var token, res, data, _t3;
      return _regenerator().w(function (_context4) {
        while (1) switch (_context4.p = _context4.n) {
          case 0:
            if (!biliPlaying) {
              _context4.n = 1;
              break;
            }
            return _context4.a(2);
          case 1:
            biliPlaying = true;
            if (li) li.classList.add('loading');
            setBiliTip('正在解析音频…');
            _context4.p = 2;
            token = biliToken();
            _context4.n = 3;
            return fetch('/api/yaoLing/bili/audio?bvid=' + encodeURIComponent(item.bvid) + (token ? '&token=' + encodeURIComponent(token) : ''));
          case 3:
            res = _context4.v;
            _context4.n = 4;
            return res.json();
          case 4:
            data = _context4.v;
            if (data.success) {
              _context4.n = 5;
              break;
            }
            setBiliTip(data.error || '解析失败', true);
            return _context4.a(2);
          case 5:
            playBiliTrack(data);
            if (data.needBind) {
              setBiliTip('B站登录已过期，字幕歌词暂不可用，请到通行证重新扫码绑定', true);
            } else {
              setBiliTip((data.lrc ? '正在播放（字幕歌词）：' : '正在播放：') + (data.title || item.title));
            }
            _context4.n = 7;
            break;
          case 6:
            _context4.p = 6;
            _t3 = _context4.v;
            setBiliTip('解析音频失败，请稍后再试', true);
          case 7:
            _context4.p = 7;
            biliPlaying = false;
            if (li) li.classList.remove('loading');
            return _context4.f(7);
          case 8:
            return _context4.a(2);
        }
      }, _callee4, null, [[2, 6, 7, 8]]);
    }));
    return _playBiliItem.apply(this, arguments);
  }
  function playBiliTrack(data) {
    // 在线播放不属于本地歌单，取消列表高亮
    currentIndex = -1;
    currentSong = {
      title: data.title,
      artist: data.author || 'B站'
    };
    var sleeveImg = document.getElementById('sleeveImg');
    if (sleeveImg) {
      sleeveImg.src = data.pic || defaultPlaylist.cover;
      sleeveImg.style.display = '';
      var placeholder = document.getElementById('sleevePlaceholder');
      if (placeholder) placeholder.style.display = 'none';
    }
    audio.src = data.url;
    if (data.lrc) {
      parseAndLoadLyrics(data.lrc);
    } else {
      parseAndLoadLyrics(makeFallbackLrc(currentSong));
    }
    updateTrackInfo();
    highlightPlaylist();
    audio.play().then(function () {
      setPlayingState(true);
      startVisualizer();
    })["catch"](function () {/* 浏览器可能拦截自动播放 */});
  }

  // ===== B站登录态（优先复用通行证绑定的身份，其次扫码登录） =====
  var BILI_TOKEN_KEY = 'biliLoginToken';
  var BILI_ACCOUNT_URL = '/xiaoheiwo/account.html#biliBindSection';
  var biliLoginPoller = null;
  var biliPassport = null; // 通行证绑定状态：{bound, invalid, uname, mid}

  function biliToken() {
    return localStorage.getItem(BILI_TOKEN_KEY) || '';
  }
  function setBiliUserState(loggedIn, uname, fromPassport, hint) {
    var label = document.getElementById('biliUserState');
    var btn = document.getElementById('biliLoginBtn');
    if (label) {
      if (fromPassport) {
        label.textContent = '通行证已绑定：' + (uname || 'B站用户');
      } else if (hint) {
        label.textContent = hint;
      } else {
        label.textContent = loggedIn ? '已登录：' + (uname || 'B站用户') : '未登录，字幕歌词不可用';
      }
      label.title = fromPassport ? '正在复用通行证绑定的 B 站身份，点击右侧按钮可管理绑定' : hint || '';
      label.classList.toggle('logged', !!loggedIn);
    }
    if (btn) btn.textContent = fromPassport ? '通行证管理' : loggedIn ? '退出登录' : '扫码登录';
  }
  function stopBiliLoginPoll() {
    if (biliLoginPoller) {
      clearInterval(biliLoginPoller);
      biliLoginPoller = null;
    }
  }
  function closeBiliLogin() {
    stopBiliLoginPoll();
    var modal = document.getElementById('biliLoginModal');
    if (modal) modal.style.display = 'none';
  }
  function refreshBiliLogin() {
    return _refreshBiliLogin.apply(this, arguments);
  }
  function _refreshBiliLogin() {
    _refreshBiliLogin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee5() {
      var r, b, token, res, data, _t4, _t5;
      return _regenerator().w(function (_context5) {
        while (1) switch (_context5.p = _context5.n) {
          case 0:
            // 先看通行证是否绑定了 B 站：绑定有效时直接复用，无需在播放器里扫码
            biliPassport = null;
            _context5.p = 1;
            _context5.n = 2;
            return fetch('/api/yaoLing/bili/bind/status');
          case 2:
            r = _context5.v;
            _context5.n = 3;
            return r.json();
          case 3:
            b = _context5.v;
            if (b && b.success && b.bound) biliPassport = b;
            _context5.n = 5;
            break;
          case 4:
            _context5.p = 4;
            _t4 = _context5.v;
          case 5:
            if (!(biliPassport && !biliPassport.invalid)) {
              _context5.n = 6;
              break;
            }
            setBiliUserState(true, biliPassport.uname, true);
            return _context5.a(2);
          case 6:
            if (biliPassport && biliPassport.invalid) {
              setBiliUserState(false, '', false, '通行证 B 站登录已过期，请重新扫码');
            }
            token = biliToken();
            if (token) {
              _context5.n = 7;
              break;
            }
            if (!biliPassport) setBiliUserState(false);
            return _context5.a(2);
          case 7:
            _context5.p = 7;
            _context5.n = 8;
            return fetch('/api/yaoLing/bili/login/status?token=' + encodeURIComponent(token));
          case 8:
            res = _context5.v;
            _context5.n = 9;
            return res.json();
          case 9:
            data = _context5.v;
            if (data.loggedIn) {
              _context5.n = 10;
              break;
            }
            localStorage.removeItem(BILI_TOKEN_KEY);
            if (!biliPassport) setBiliUserState(false);
            return _context5.a(2);
          case 10:
            setBiliUserState(true, data.uname);
            _context5.n = 12;
            break;
          case 11:
            _context5.p = 11;
            _t5 = _context5.v;
            if (!biliPassport) setBiliUserState(false);
          case 12:
            return _context5.a(2);
        }
      }, _callee5, null, [[7, 11], [1, 4]]);
    }));
    return _refreshBiliLogin.apply(this, arguments);
  }
  function openBiliLogin() {
    return _openBiliLogin.apply(this, arguments);
  }
  function _openBiliLogin() {
    _openBiliLogin = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee7() {
      var token, modal, wrap, tip, res, data, _token, _t7;
      return _regenerator().w(function (_context7) {
        while (1) switch (_context7.p = _context7.n) {
          case 0:
            if (!(biliPassport && !biliPassport.invalid)) {
              _context7.n = 1;
              break;
            }
            window.open(BILI_ACCOUNT_URL, '_blank', 'noopener');
            return _context7.a(2);
          case 1:
            if (!biliToken()) {
              _context7.n = 2;
              break;
            }
            token = biliToken();
            localStorage.removeItem(BILI_TOKEN_KEY);
            setBiliUserState(false);
            fetch('/api/yaoLing/bili/login/logout?token=' + encodeURIComponent(token))["catch"](function () {});
            return _context7.a(2);
          case 2:
            modal = document.getElementById('biliLoginModal');
            wrap = document.getElementById('biliQrWrap');
            tip = document.getElementById('biliLoginTip');
            if (!(!modal || !wrap || !tip)) {
              _context7.n = 3;
              break;
            }
            return _context7.a(2);
          case 3:
            modal.style.display = 'flex';
            wrap.innerHTML = '';
            tip.textContent = '正在获取二维码…';
            tip.classList.remove('error');
            stopBiliLoginPoll();
            _context7.p = 4;
            _context7.n = 5;
            return fetch('/api/yaoLing/bili/login/qr');
          case 5:
            res = _context7.v;
            _context7.n = 6;
            return res.json();
          case 6:
            data = _context7.v;
            if (data.success) {
              _context7.n = 7;
              break;
            }
            tip.textContent = data.error || '获取二维码失败';
            tip.classList.add('error');
            return _context7.a(2);
          case 7:
            wrap.innerHTML = data.qr;
            tip.textContent = '请使用 B 站手机客户端扫码';
            _token = data.token;
            biliLoginPoller = setInterval(/*#__PURE__*/_asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee6() {
              var pr, pd, _t6;
              return _regenerator().w(function (_context6) {
                while (1) switch (_context6.p = _context6.n) {
                  case 0:
                    _context6.p = 0;
                    _context6.n = 1;
                    return fetch('/api/yaoLing/bili/login/poll?token=' + encodeURIComponent(_token));
                  case 1:
                    pr = _context6.v;
                    _context6.n = 2;
                    return pr.json();
                  case 2:
                    pd = _context6.v;
                    if (pd.success) {
                      _context6.n = 3;
                      break;
                    }
                    tip.textContent = pd.error || '登录失败';
                    tip.classList.add('error');
                    stopBiliLoginPoll();
                    return _context6.a(2);
                  case 3:
                    if (!(pd.status === 'scanned')) {
                      _context6.n = 4;
                      break;
                    }
                    tip.textContent = '已扫码，请在手机上确认';
                    return _context6.a(2);
                  case 4:
                    if (!(pd.status === 'expired')) {
                      _context6.n = 5;
                      break;
                    }
                    tip.textContent = '二维码已失效，请重新打开';
                    tip.classList.add('error');
                    stopBiliLoginPoll();
                    return _context6.a(2);
                  case 5:
                    if (pd.loggedIn && pd.status === 'success') {
                      localStorage.setItem(BILI_TOKEN_KEY, _token);
                      setBiliUserState(true, pd.uname);
                      stopBiliLoginPoll();
                      closeBiliLogin();
                      setBiliTip('已登录 B 站，播放时会显示字幕歌词');
                    }
                    _context6.n = 7;
                    break;
                  case 6:
                    _context6.p = 6;
                    _t6 = _context6.v;
                  case 7:
                    return _context6.a(2);
                }
              }, _callee6, null, [[0, 6]]);
            })), 2500);
            _context7.n = 9;
            break;
          case 8:
            _context7.p = 8;
            _t7 = _context7.v;
            tip.textContent = '获取二维码失败，请稍后再试';
            tip.classList.add('error');
          case 9:
            return _context7.a(2);
        }
      }, _callee7, null, [[4, 8]]);
    }));
    return _openBiliLogin.apply(this, arguments);
  }
  function initBiliSearch() {
    var panel = document.getElementById('biliPanel');
    var toggle = document.getElementById('biliToggle');
    var content = document.getElementById('biliContent');
    var btn = document.getElementById('biliSearchBtn');
    var input = document.getElementById('biliKeyword');
    var more = document.getElementById('biliMore');
    if (!panel || !toggle || !content) return;
    toggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var opening = content.style.display === 'none';
      content.style.display = opening ? '' : 'none';
      toggle.classList.toggle('active', opening);
    });
    document.addEventListener('click', function (e) {
      if (!panel.contains(e.target) && content.style.display !== 'none') {
        content.style.display = 'none';
        toggle.classList.remove('active');
      }
    });
    if (btn) btn.addEventListener('click', function () {
      return searchBili(true);
    });
    if (input) {
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          searchBili(true);
        }
      });
    }
    if (more) {
      more.addEventListener('click', function () {
        biliPage += 1;
        searchBili(false);
      });
    }
    var loginBtn = document.getElementById('biliLoginBtn');
    if (loginBtn) {
      loginBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        openBiliLogin();
      });
    }
    var loginClose = document.getElementById('biliLoginClose');
    if (loginClose) loginClose.addEventListener('click', closeBiliLogin);
    var loginModal = document.getElementById('biliLoginModal');
    if (loginModal) {
      loginModal.addEventListener('click', function (e) {
        if (e.target === loginModal) closeBiliLogin();
      });
    }
    refreshBiliLogin();
  }

  // 事件监听
  function setupEventListeners() {
    btnPlay.addEventListener('click', togglePlay);
    btnPrev.addEventListener('click', function () {
      // 播放超过 3 秒时先回到开头，否则切换上一首
      if (audio.currentTime > 3 && currentIndex >= 0 && !isShuffle) {
        audio.currentTime = 0;
        updateProgress();
        updateLyricHighlight(0);
      } else {
        prevSong();
      }
    });
    btnNext.addEventListener('click', function () {
      nextSong(true);
    });
    btnShuffle.addEventListener('click', function () {
      isShuffle = !isShuffle;
      btnShuffle.classList.toggle('active', isShuffle);
    });
    btnRepeat.addEventListener('click', function () {
      isRepeat = !isRepeat;
      btnRepeat.classList.toggle('active', isRepeat);
      audio.loop = isRepeat;
    });
    audio.addEventListener('timeupdate', function () {
      if (!isDragging) updateProgress();
      updateLyricHighlight(audio.currentTime);
    });
    audio.addEventListener('loadedmetadata', function () {
      timeTotal.textContent = formatTime(audio.duration);
    });
    audio.addEventListener('ended', function () {
      setPlayingState(false);
      stopVisualizer();
      // 歌单模式下自动播放下一首（单曲循环由 audio.loop 处理，不触发 ended）
      if (defaultPlaylist.songs.length && currentIndex >= 0) {
        nextSong(true);
      } else {
        audio.currentTime = 0;
        updateProgress();
        updateLyricHighlight(0);
      }
    });
    audio.addEventListener('play', function () {
      startVisualizer();
    });
    progressBar.addEventListener('click', seekTo);
    progressBar.addEventListener('mousedown', function (e) {
      isDragging = true;
      seekTo(e);
    });
    document.addEventListener('mousemove', function (e) {
      if (isDragging) seekTo(e);
    });
    document.addEventListener('mouseup', function () {
      isDragging = false;
    });
    uploadToggle.addEventListener('click', function () {
      uploadContent.style.display = uploadContent.style.display === 'none' ? '' : 'none';
    });
    setupFileUploads();
    setupPlaylistToggle();
    blurSlider.addEventListener('input', function () {
      var val = blurSlider.value;
      document.documentElement.style.setProperty('--blur-radius', val + 'px');
      blurValue.textContent = val + 'px';
    });
    document.addEventListener('keydown', function (e) {
      if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
      switch (e.key) {
        case ' ':
        case 'Spacebar':
          e.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          audio.currentTime = Math.max(0, audio.currentTime - 5);
          updateLyricHighlight(audio.currentTime);
          break;
        case 'ArrowRight':
          audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
          updateLyricHighlight(audio.currentTime);
          break;
      }
    });
    var resizeTimer;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        positionReflection();
      }, 150);
    });
  }

  // 文件上传处理

  function syncsafeToInt(view, offset) {
    return (view.getUint8(offset) & 0x7F) << 21 | (view.getUint8(offset + 1) & 0x7F) << 14 | (view.getUint8(offset + 2) & 0x7F) << 7 | view.getUint8(offset + 3) & 0x7F;
  }
  function parseApic(view, start, size) {
    var end = start + size;
    if (end > view.byteLength) return null;
    var encoding = view.getUint8(start);
    var pos = start + 1;
    var mime = '';
    while (pos < end && view.getUint8(pos) !== 0) {
      mime += String.fromCharCode(view.getUint8(pos));
      pos++;
    }
    pos++;
    if (pos >= end) return null;
    pos++;
    if (encoding === 1 || encoding === 2) {
      if (pos + 2 <= end && (view.getUint16(pos) === 0xFFFE || view.getUint16(pos) === 0xFEFF)) {
        pos += 2;
      }
      while (pos + 1 < end) {
        if (view.getUint8(pos) === 0 && view.getUint8(pos + 1) === 0) {
          pos += 2;
          break;
        }
        pos++;
      }
    } else {
      while (pos < end && view.getUint8(pos) !== 0) pos++;
      pos++;
    }
    if (pos >= end) return null;
    var data = new Uint8Array(view.buffer, view.byteOffset + pos, end - pos);
    return URL.createObjectURL(new Blob([data], {
      type: mime || 'image/jpeg'
    }));
  }
  function extractEmbeddedCover(file) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var buf = reader.result;
          var view = new DataView(buf);
          if (buf.byteLength < 10 || view.getUint8(0) !== 0x49 || view.getUint8(1) !== 0x44 || view.getUint8(2) !== 0x33) {
            resolve(null);
            return;
          }
          var version = view.getUint8(3);
          var tagSize = syncsafeToInt(view, 6);
          var end = Math.min(10 + tagSize, buf.byteLength);
          var offset = 10;
          if (view.getUint8(5) & 0x40) {
            var extSize = version === 4 ? syncsafeToInt(view, offset) : view.getUint32(offset);
            offset += 4 + extSize;
          }
          while (offset + 10 <= end) {
            var frameId = String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
            if (!/^[A-Z0-9]{4}$/.test(frameId)) break;
            var frameSize = version === 4 ? syncsafeToInt(view, offset + 4) : view.getUint32(offset + 4);
            var frameStart = offset + 10;
            if (frameId === 'APIC') {
              var coverUrl = parseApic(view, frameStart, frameSize);
              if (coverUrl) {
                resolve(coverUrl);
                return;
              }
            }
            offset = frameStart + frameSize;
          }
          resolve(null);
        } catch (e) {
          console.warn('解析内嵌封面失败:', e);
          resolve(null);
        }
      };
      reader.onerror = function () {
        return resolve(null);
      };
      reader.readAsArrayBuffer(file.slice(0, 8 * 1024 * 1024));
    });
  }
  function setupFileUploads() {
    document.getElementById('fileAudio').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) {
        // 切换到自定义音频：脱离歌单队列，取消列表高亮
        currentIndex = -1;
        currentSong = null;
        highlightPlaylist();
        // 先用文件名填充歌名，加载 LRC 后若有 ti 元数据会被覆盖
        var baseName = file.name.replace(/\.[^.]+$/, '');
        var titleEl = document.getElementById('trackTitle');
        if (titleEl) titleEl.textContent = baseName;
        var url = URL.createObjectURL(file);
        audio.src = url;
        extractEmbeddedCover(file).then(function (coverUrl) {
          var sleeveImg = document.getElementById('sleeveImg');
          // 有内嵌封面用内嵌封面，否则使用默认唱片盒 sleeve.png
          sleeveImg.src = coverUrl || 'assets/sleeve.png';
          sleeveImg.style.display = '';
          document.getElementById('sleevePlaceholder').style.display = 'none';
        });
      }
    });
    document.getElementById('fileLrc').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) {
        var reader = new FileReader();
        reader.onload = function (event) {
          parseAndLoadLyrics(event.target.result);
        };
        reader.readAsText(file, 'UTF-8');
      }
    });
    document.getElementById('fileSleeve').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) {
        var url = URL.createObjectURL(file);
        var sleeveImg = document.getElementById('sleeveImg');
        sleeveImg.src = url;
        sleeveImg.style.display = '';
        document.getElementById('sleevePlaceholder').style.display = 'none';
      }
    });
    document.getElementById('fileBg').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (file) {
        var url = URL.createObjectURL(file);
        var bgImage = document.querySelector('.bg-image');
        bgImage.style.backgroundImage = "url(".concat(url, ")");
        bgImage.classList.add('has-custom-bg');
      }
    });
  }
  init();
})();