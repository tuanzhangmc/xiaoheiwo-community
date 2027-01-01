function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function _callSpread(a, e, l) { return a.apply(e, l); }
function _toConsumableArray(t) { var m = _iterableToArray(t); return m === t ? _arrayLikeToArray(t) : m || _unsupportedIterableToArray(t) || _nonIterableSpread(); }
function _nonIterableSpread() { throw new TypeError("Invalid attempt to spread non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method."); }
function _unsupportedIterableToArray(t, e) { if (t) { if ("string" == typeof t) return _arrayLikeToArray(t, e); var o = {}.toString.call(t).slice(8, -1); return "Object" === o && t.constructor && (o = t.constructor.name), "Map" === o || "Set" === o ? Array.from(t) : "Arguments" === o || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(o) ? _arrayLikeToArray(t, e) : void 0; } }
function _iterableToArray(r) { var e = "undefined" != typeof Symbol && r[Symbol.iterator] || r["@@iterator"]; if (Array.isArray(r) && (null == e || e === ("undefined" != typeof Symbol && [][Symbol.iterator]) || e === []["@@iterator"])) return r; if (null != e) { for (var t, o = [], a = e.call(r); !(t = a.next()).done;) o.push(t.value); return o; } }
function _arrayLikeToArray(r, a) { (null == a || a > r.length) && (a = r.length); for (var e = 0, n = Array(a); e < a; e++) n[e] = r[e]; return n; }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 音乐管理后台 · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/music-player/admin.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/music-player/admin-page.js */

(function () {
  'use strict';

  var CHECK_API = '/api/yaoLing/admin/check';
  var STATS_API = '/api/yaoLing/admin/music/stats';
  var PLAYLIST_API = '/api/yaoLing/admin/music/playlist';
  var UPLOAD_API = '/api/yaoLing/admin/music/upload';
  var PLAYLIST_URL = '/xiaoheiwo/music-player/playlist.json';
  var playlist = {
    name: '罗小黑音乐',
    cover: 'music/bg.jpg',
    songs: []
  };
  var dirty = false;
  var $ = function $(id) {
    return document.getElementById(id);
  };
  function setStatus(el, text, type) {
    el.textContent = text || '';
    el.className = 'status' + (type ? ' ' + type : '');
  }
  function init() {
    return _init.apply(this, arguments);
  }
  function _init() {
    _init = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
      var res, data, _t;
      return _regenerator().w(function (_context) {
        while (1) switch (_context.p = _context.n) {
          case 0:
            _context.p = 0;
            _context.n = 1;
            return fetch(CHECK_API, {
              credentials: 'same-origin'
            });
          case 1:
            res = _context.v;
            _context.n = 2;
            return res.json();
          case 2:
            data = _context.v;
            if (!(!data || !data.isAdmin)) {
              _context.n = 3;
              break;
            }
            return _context.a(2, showDeny());
          case 3:
            $('whoami').textContent = '你好，' + (data.user.nickname || data.user.username);
            $('app').classList.remove('hidden');
            loadStats();
            loadPlaylist();
            bindEvents();
            _context.n = 5;
            break;
          case 4:
            _context.p = 4;
            _t = _context.v;
            showDeny();
          case 5:
            return _context.a(2);
        }
      }, _callee, null, [[0, 4]]);
    }));
    return _init.apply(this, arguments);
  }
  function showDeny() {
    $('denyBox').classList.remove('hidden');
    $('app').classList.add('hidden');
  }
  function loadStats() {
    return _loadStats.apply(this, arguments);
  }
  function _loadStats() {
    _loadStats = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2() {
      var res, data, _t2;
      return _regenerator().w(function (_context2) {
        while (1) switch (_context2.p = _context2.n) {
          case 0:
            _context2.p = 0;
            _context2.n = 1;
            return fetch(STATS_API, {
              credentials: 'same-origin',
              cache: 'no-store'
            });
          case 1:
            res = _context2.v;
            _context2.n = 2;
            return res.json();
          case 2:
            data = _context2.v;
            if (!(!data || !data.success)) {
              _context2.n = 3;
              break;
            }
            return _context2.a(2);
          case 3:
            $('statTotal').textContent = data.total;
            $('statToday').textContent = data.today;
            $('statWeek').textContent = data.weekTotal;
            renderChart(data.days || []);
            _context2.n = 5;
            break;
          case 4:
            _context2.p = 4;
            _t2 = _context2.v;
            console.error('读取统计失败', _t2);
          case 5:
            return _context2.a(2);
        }
      }, _callee2, null, [[0, 4]]);
    }));
    return _loadStats.apply(this, arguments);
  }
  function renderChart(days) {
    var chart = $('visitChart');
    chart.innerHTML = '';
    var last = days.slice(-7);
    if (!last.length) {
      chart.innerHTML = '<div class="chart-empty">暂无访问数据</div>';
      return;
    }
    var max = _callSpread(Math.max, Math, [1].concat(_toConsumableArray(last.map(function (d) {
      return d.count;
    }))));
    last.forEach(function (d) {
      var col = document.createElement('div');
      col.className = 'col';
      var num = document.createElement('div');
      num.className = 'num';
      num.textContent = d.count;
      var bar = document.createElement('div');
      bar.className = 'bar';
      bar.style.height = Math.max(3, Math.round(d.count / max * 100)) + '%';
      bar.title = d.date + '：' + d.count + ' 次';
      var date = document.createElement('div');
      date.className = 'date';
      date.textContent = d.date.slice(5);
      col.appendChild(num);
      col.appendChild(bar);
      col.appendChild(date);
      chart.appendChild(col);
    });
  }
  function loadPlaylist() {
    return _loadPlaylist.apply(this, arguments);
  }
  function _loadPlaylist() {
    _loadPlaylist = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee3() {
      var res, data, _t3;
      return _regenerator().w(function (_context3) {
        while (1) switch (_context3.p = _context3.n) {
          case 0:
            _context3.p = 0;
            _context3.n = 1;
            return fetch(PLAYLIST_URL + '?t=' + Date.now(), {
              cache: 'no-store'
            });
          case 1:
            res = _context3.v;
            if (res.ok) {
              _context3.n = 2;
              break;
            }
            throw new Error('HTTP ' + res.status);
          case 2:
            _context3.n = 3;
            return res.json();
          case 3:
            data = _context3.v;
            playlist = {
              name: data.name || '罗小黑音乐',
              cover: data.cover || 'music/bg.jpg',
              songs: Array.isArray(data.songs) ? data.songs : []
            };
            $('playlistName').value = playlist.name;
            dirty = false;
            renderSongs();
            setStatus($('saveStatus'), '');
            _context3.n = 5;
            break;
          case 4:
            _context3.p = 4;
            _t3 = _context3.v;
            setStatus($('saveStatus'), '读取歌单失败：' + _t3.message, 'err');
          case 5:
            return _context3.a(2);
        }
      }, _callee3, null, [[0, 4]]);
    }));
    return _loadPlaylist.apply(this, arguments);
  }
  function renderSongs() {
    var body = $('songBody');
    body.innerHTML = '';
    $('songCount').textContent = playlist.songs.length + ' 首';
    if (!playlist.songs.length) {
      var tr = document.createElement('tr');
      var td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'empty';
      td.textContent = '歌单还没有歌曲，请在下方添加音乐';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }
    playlist.songs.forEach(function (song, i) {
      var tr = document.createElement('tr');
      var tdIdx = document.createElement('td');
      tdIdx.className = 'idx';
      tdIdx.textContent = i + 1;
      var tdTitle = document.createElement('td');
      tdTitle.className = 'title';
      var inputTitle = document.createElement('input');
      inputTitle.type = 'text';
      inputTitle.value = song.title || '';
      inputTitle.maxLength = 120;
      inputTitle.addEventListener('input', function () {
        song.title = inputTitle.value;
        markDirty();
      });
      tdTitle.appendChild(inputTitle);
      var tdArtist = document.createElement('td');
      tdArtist.className = 'artist';
      var inputArtist = document.createElement('input');
      inputArtist.type = 'text';
      inputArtist.value = song.artist || '';
      inputArtist.maxLength = 120;
      inputArtist.addEventListener('input', function () {
        song.artist = inputArtist.value;
        markDirty();
      });
      tdArtist.appendChild(inputArtist);
      var tdSrc = document.createElement('td');
      var srcLine = document.createElement('div');
      srcLine.className = 'url';
      srcLine.textContent = song.lrc ? '含歌词' : '无歌词';
      var playLine = document.createElement('audio');
      playLine.controls = true;
      playLine.preload = 'none';
      playLine.style.marginTop = '4px';
      playLine.style.width = '100%';
      playLine.style.maxWidth = '320px';
      playLine.src = encodeURI(song.src);
      tdSrc.appendChild(srcLine);
      tdSrc.appendChild(playLine);
      var tdOps = document.createElement('td');
      tdOps.className = 'ops';
      var up = document.createElement('button');
      up.className = 'btn small';
      up.type = 'button';
      up.textContent = '上移';
      up.disabled = i === 0;
      up.addEventListener('click', function () {
        return moveSong(i, -1);
      });
      var down = document.createElement('button');
      down.className = 'btn small';
      down.type = 'button';
      down.textContent = '下移';
      down.disabled = i === playlist.songs.length - 1;
      down.style.marginLeft = '4px';
      down.addEventListener('click', function () {
        return moveSong(i, 1);
      });
      var del = document.createElement('button');
      del.className = 'btn small danger';
      del.type = 'button';
      del.textContent = '删除';
      del.style.marginLeft = '4px';
      del.addEventListener('click', function () {
        return removeSong(i);
      });
      tdOps.appendChild(up);
      tdOps.appendChild(down);
      tdOps.appendChild(del);
      tr.appendChild(tdIdx);
      tr.appendChild(tdTitle);
      tr.appendChild(tdArtist);
      tr.appendChild(tdSrc);
      tr.appendChild(tdOps);
      body.appendChild(tr);
    });
  }
  function markDirty() {
    dirty = true;
    setStatus($('saveStatus'), '有未保存的修改', '');
  }
  function moveSong(index, delta) {
    var target = index + delta;
    if (target < 0 || target >= playlist.songs.length) return;
    var tmp = playlist.songs[index];
    playlist.songs[index] = playlist.songs[target];
    playlist.songs[target] = tmp;
    renderSongs();
    markDirty();
  }
  function removeSong(index) {
    if (!confirm('确定删除《' + (playlist.songs[index].title || '未命名') + '》？')) return;
    playlist.songs.splice(index, 1);
    renderSongs();
    markDirty();
  }
  function savePlaylist(_x) {
    return _savePlaylist.apply(this, arguments);
  }
  function _savePlaylist() {
    _savePlaylist = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee4(extraStatusEl) {
      var statusEl, res, data, _t4;
      return _regenerator().w(function (_context4) {
        while (1) switch (_context4.p = _context4.n) {
          case 0:
            statusEl = extraStatusEl || $('saveStatus');
            $('saveBtn').disabled = true;
            setStatus(statusEl, '保存中…');
            _context4.p = 1;
            playlist.name = $('playlistName').value.trim() || '罗小黑音乐';
            _context4.n = 2;
            return fetch(PLAYLIST_API, {
              method: 'PUT',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                playlist: playlist
              })
            });
          case 2:
            res = _context4.v;
            _context4.n = 3;
            return res.json();
          case 3:
            data = _context4.v;
            if (!(!res.ok || !data.success)) {
              _context4.n = 4;
              break;
            }
            throw new Error(data.error || '保存失败');
          case 4:
            playlist = data.playlist;
            dirty = false;
            renderSongs();
            setStatus(statusEl, '已保存', 'ok');
            setTimeout(function () {
              if (!dirty) setStatus(statusEl, '');
            }, 2500);
            return _context4.a(2, true);
          case 5:
            _context4.p = 5;
            _t4 = _context4.v;
            setStatus(statusEl, _t4.message, 'err');
            return _context4.a(2, false);
          case 6:
            _context4.p = 6;
            $('saveBtn').disabled = false;
            return _context4.f(6);
          case 7:
            return _context4.a(2);
        }
      }, _callee4, null, [[1, 5, 6, 7]]);
    }));
    return _savePlaylist.apply(this, arguments);
  }
  function readFileAsDataURL(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        return resolve(reader.result);
      };
      reader.onerror = function () {
        return reject(new Error('读取文件失败'));
      };
      reader.readAsDataURL(file);
    });
  }
  function readFileAsText(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        return resolve(reader.result);
      };
      reader.onerror = function () {
        return reject(new Error('读取文件失败'));
      };
      reader.readAsText(file, 'UTF-8');
    });
  }
  function uploadFile(_x2) {
    return _uploadFile.apply(this, arguments);
  }
  function _uploadFile() {
    _uploadFile = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee5(payload) {
      var res, data;
      return _regenerator().w(function (_context5) {
        while (1) switch (_context5.n) {
          case 0:
            _context5.n = 1;
            return fetch(UPLOAD_API, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify(payload)
            });
          case 1:
            res = _context5.v;
            _context5.n = 2;
            return res.json();
          case 2:
            data = _context5.v;
            if (!(!res.ok || !data.success)) {
              _context5.n = 3;
              break;
            }
            throw new Error(data.error || '上传失败');
          case 3:
            return _context5.a(2, data.url);
        }
      }, _callee5);
    }));
    return _uploadFile.apply(this, arguments);
  }
  function addMusic() {
    return _addMusic.apply(this, arguments);
  }
  function _addMusic() {
    _addMusic = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee6() {
      var statusEl, audioInput, file, baseName, title, artist, coverFile, lrcFile, btn, audioData, src, song, coverData, text, ok, _t5, _t6, _t7;
      return _regenerator().w(function (_context6) {
        while (1) switch (_context6.p = _context6.n) {
          case 0:
            statusEl = $('uploadStatus');
            audioInput = $('audioFile');
            file = audioInput.files && audioInput.files[0];
            if (file) {
              _context6.n = 1;
              break;
            }
            return _context6.a(2, setStatus(statusEl, '请选择音频文件', 'err'));
          case 1:
            if (!(file.size > 50 * 1024 * 1024)) {
              _context6.n = 2;
              break;
            }
            return _context6.a(2, setStatus(statusEl, '音频不能超过 50MB', 'err'));
          case 2:
            baseName = file.name.replace(/\.[^.]+$/, '');
            title = $('songTitle').value.trim() || baseName;
            artist = $('songArtist').value.trim();
            coverFile = $('coverFile').files && $('coverFile').files[0];
            lrcFile = $('lrcFile').files && $('lrcFile').files[0];
            if (!(coverFile && coverFile.size > 5 * 1024 * 1024)) {
              _context6.n = 3;
              break;
            }
            return _context6.a(2, setStatus(statusEl, '封面不能超过 5MB', 'err'));
          case 3:
            if (!(lrcFile && lrcFile.size > 1024 * 1024)) {
              _context6.n = 4;
              break;
            }
            return _context6.a(2, setStatus(statusEl, '歌词文件不能超过 1MB', 'err'));
          case 4:
            btn = $('addBtn');
            btn.disabled = true;
            _context6.p = 5;
            setStatus(statusEl, '正在上传音频…');
            _context6.n = 6;
            return readFileAsDataURL(file);
          case 6:
            audioData = _context6.v;
            _context6.n = 7;
            return uploadFile({
              kind: 'audio',
              filename: file.name,
              data: audioData
            });
          case 7:
            src = _context6.v;
            song = {
              title: title,
              artist: artist,
              src: src
            };
            if (!coverFile) {
              _context6.n = 10;
              break;
            }
            setStatus(statusEl, '正在上传封面…');
            _context6.n = 8;
            return readFileAsDataURL(coverFile);
          case 8:
            coverData = _context6.v;
            _t5 = song;
            _context6.n = 9;
            return uploadFile({
              kind: 'cover',
              filename: coverFile.name,
              data: coverData
            });
          case 9:
            _t5.cover = _context6.v;
          case 10:
            if (!lrcFile) {
              _context6.n = 13;
              break;
            }
            setStatus(statusEl, '正在上传歌词…');
            _context6.n = 11;
            return readFileAsText(lrcFile);
          case 11:
            text = _context6.v;
            _t6 = song;
            _context6.n = 12;
            return uploadFile({
              kind: 'lrc',
              filename: lrcFile.name,
              text: text
            });
          case 12:
            _t6.lrc = _context6.v;
          case 13:
            playlist.songs.push(song);
            renderSongs();
            _context6.n = 14;
            return savePlaylist(statusEl);
          case 14:
            ok = _context6.v;
            if (ok) {
              setStatus(statusEl, '《' + title + '》已添加并保存', 'ok');
              audioInput.value = '';
              $('coverFile').value = '';
              $('lrcFile').value = '';
              $('songTitle').value = '';
              $('songArtist').value = '';
            }
            _context6.n = 16;
            break;
          case 15:
            _context6.p = 15;
            _t7 = _context6.v;
            setStatus(statusEl, _t7.message, 'err');
          case 16:
            _context6.p = 16;
            btn.disabled = false;
            return _context6.f(16);
          case 17:
            return _context6.a(2);
        }
      }, _callee6, null, [[5, 15, 16, 17]]);
    }));
    return _addMusic.apply(this, arguments);
  }
  function bindEvents() {
    $('saveBtn').addEventListener('click', function () {
      return savePlaylist();
    });
    $('reloadBtn').addEventListener('click', function () {
      if (dirty && !confirm('有未保存的修改，确定重新读取？')) return;
      loadPlaylist();
    });
    $('playlistName').addEventListener('input', markDirty);
    $('audioFile').addEventListener('change', function () {
      var file = $('audioFile').files && $('audioFile').files[0];
      if (file && !$('songTitle').value.trim()) {
        $('songTitle').value = file.name.replace(/\.[^.]+$/, '');
      }
    });
    $('addBtn').addEventListener('click', addMusic);
    window.addEventListener('beforeunload', function (e) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }
  init();
})();