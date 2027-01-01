function _regenerator() { /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */ var r, e, o = "function" == typeof Symbol ? Symbol : {}, n = o.iterator || "@@iterator", a = o.toStringTag || "@@toStringTag"; function i(o, n, a, i) { var u = n && n.prototype instanceof Generator ? n : Generator, f = Object.create(u.prototype); return _regeneratorDefine2(f, "_invoke", function (t, o, n) { var a, i, u, f = 0, p = n || [], y = !1, G = { p: 0, n: 0, v: r, a: l, f: l.bind(r, 4), d: function d(t, e) { return a = t, i = 0, u = r, G.n = e, c; } }; function l(t, o) { for (i = t, u = o, e = 0; !y && f && !n && e < p.length; e++) { var n, a = p[e], l = G.p, F = a[2]; t > 3 ? (n = F === o) && (u = a[(i = a[4]) ? 5 : (i = 3, 3)], a[4] = a[5] = r) : a[0] <= l && ((n = t < 2 && l < a[1]) ? (i = 0, G.v = o, G.n = a[1]) : l < F && (n = t < 3 || a[0] > o || o > F) && (a[4] = t, a[5] = o, G.n = F, i = 0)); } if (n || t > 1) return c; throw y = !0, o; } return function (n, p, F) { if (f > 1) throw TypeError("Generator is already running"); for (y && 1 === p && l(p, F), i = p, u = F; (e = i < 2 ? r : u) || !y;) { a || (i ? (i > 1 && (G.n = i < 3 ? -1 : u), l(i, u)) : G.v = u); try { if (f = 2, a) { if (i || (n = "next"), e = a[n]) { if (!(e = e.call(a, u))) throw TypeError("iterator result is not an object"); if (!e.done) return e; u = e.value, i < 2 && (i = 0); } else 1 === i && (e = a["return"]) && e.call(a), i < 2 && (u = TypeError("The iterator does not provide a '" + n + "' method"), i = 1); a = r; } else if ((e = (y = G.n < 0) ? u : t.call(o, G)) !== c) break; } catch (t) { a = r, i = 1, u = t; } finally { f = 1; } } return { value: e, done: y }; }; }(o, a, i), !0), f; } var c = {}; function Generator() {} function GeneratorFunction() {} function GeneratorFunctionPrototype() {} e = Object.getPrototypeOf; var u = [][n] ? e(e([][n]())) : (_regeneratorDefine2(e = {}, n, function () { return this; }), e), f = GeneratorFunctionPrototype.prototype = Generator.prototype = Object.create(u); function p(r) { return Object.setPrototypeOf ? Object.setPrototypeOf(r, GeneratorFunctionPrototype) : (r.__proto__ = GeneratorFunctionPrototype, _regeneratorDefine2(r, a, "GeneratorFunction")), r.prototype = Object.create(f), r; } return GeneratorFunction.prototype = GeneratorFunctionPrototype, _regeneratorDefine2(f, "constructor", GeneratorFunctionPrototype), _regeneratorDefine2(GeneratorFunctionPrototype, "constructor", GeneratorFunction), GeneratorFunction.displayName = "GeneratorFunction", _regeneratorDefine2(GeneratorFunctionPrototype, a, "GeneratorFunction"), _regeneratorDefine2(f), _regeneratorDefine2(f, a, "Generator"), _regeneratorDefine2(f, n, function () { return this; }), _regeneratorDefine2(f, "toString", function () { return "[object Generator]"; }), (_regenerator = function _regenerator() { return { w: i, m: p }; })(); }
function _regeneratorDefine2(e, r, n, t) { var i = Object.defineProperty; try { i({}, "", {}); } catch (e) { i = 0; } _regeneratorDefine2 = function _regeneratorDefine(e, r, n, t) { function o(r, n) { _regeneratorDefine2(e, r, function (e) { return this._invoke(r, n, e); }); } r ? i ? i(e, r, { value: n, enumerable: !t, configurable: !t, writable: !t }) : e[r] = n : (o("next", 0), o("throw", 1), o("return", 2)); }, _regeneratorDefine2(e, r, n, t); }
function asyncGeneratorStep(n, t, e, r, o, a, c) { try { var i = n[a](c), u = i.value; } catch (n) { return void e(n); } i.done ? t(u) : Promise.resolve(u).then(r, o); }
function _asyncToGenerator(n) { return function () { var t = this, e = arguments; return new Promise(function (r, o) { var a = n.apply(t, e); function _next(n) { asyncGeneratorStep(a, r, o, _next, _throw, "next", n); } function _throw(n) { asyncGeneratorStep(a, r, o, _next, _throw, "throw", n); } _next(void 0); }); }; }
/* 影视站列表页 · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/film/index.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/film/index-page.js */

/* 老设备（iOS 6 / Android 5 等）不加载 1MB 级的大封面图：
   影视站每个封面是 700KB~1.1MB 的 PNG，一页 6 张就是 4MB，
   老设备首屏根本扛不住 —— 统一换成 14KB 的 /video/mr.png 占位图。
   现代设备（window.__legacyDevice 为 false）行为完全不变。 */
var legacyPoster = window.__legacyDevice ? '/video/mr.png' : '';
var searchInput = document.getElementById('searchInput');
var videoTitle = document.getElementById('videoTitle');
var videoList = document.getElementById('videoList');
var videoCount = document.getElementById('videoCount');
var errorAlert = document.getElementById('errorAlert');
var errorMsg = document.getElementById('errorMsg');
var videoPlayer = null;
var lxhPlayer = null;
var videoFormats = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv', '.flv', '.wmv', '.m4v', '.3gp'];
var excludedFolders = ['video', 'videos', '电影', '影视', 'movies', 'films'];
var serverBaseUrl = '/video/';
var serverVideos = [];
var series = [];
var singleVideos = [];
document.addEventListener('DOMContentLoaded', function () {
  console.log('开始加载视频列表...');
  lxhPlayer = new LXHPlayer('#videoPlayer', {
    src: '',
    poster: ''
  });
  videoPlayer = lxhPlayer.video;
  loadServerVideos();
  searchInput.addEventListener('input', function (e) {
    var keyword = e.target.value.trim().toLowerCase();
    if (serverVideos.length === 0) return;
    var filteredVideos = keyword ? serverVideos.filter(function (v) {
      return v.name.toLowerCase().includes(keyword);
    }) : serverVideos;
    renderVideoList(filteredVideos);
  });
});
function loadServerVideos() {
  return _loadServerVideos.apply(this, arguments);
}
function _loadServerVideos() {
  _loadServerVideos = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee() {
    var serverUrl, videoFiles, testResponse, text, parsedServerVideos, luoxiaoheiTVVideos, _t;
    return _regenerator().w(function (_context) {
      while (1) switch (_context.p = _context.n) {
        case 0:
          serverUrl = serverBaseUrl;
          console.log('开始扫描服务器视频，URL:', serverUrl);
          videoFiles = [];
          _context.p = 1;
          _context.n = 2;
          return fetch(serverUrl);
        case 2:
          testResponse = _context.v;
          console.log('测试目录访问状态:', testResponse.status, testResponse.statusText);
          if (!testResponse.ok) {
            _context.n = 4;
            break;
          }
          _context.n = 3;
          return testResponse.text();
        case 3:
          text = _context.v;
          console.log('目录内容长度:', text.length, '字符');

          // 注意：这里故意用独立命名，避免与全局 serverVideos 混淆
          //（此解析结果仅用于拼接 videoFiles，全局 serverVideos 由 processVideoData 填充）
          parsedServerVideos = parseVideosFromHtml(text);
          console.log('解析到的服务器视频文件:', parsedServerVideos);
          videoFiles = videoFiles.concat(parsedServerVideos);
        case 4:
          _context.n = 6;
          break;
        case 5:
          _context.p = 5;
          _t = _context.v;
          console.error('扫描服务器失败:', _t);
        case 6:
          // 罗小黑战记TV
          luoxiaoheiTVVideos = addLuoXiaoHeiTVVideos();
          videoFiles = videoFiles.concat(luoxiaoheiTVVideos);
          console.log('添加罗小黑TV版后:', videoFiles);
          if (!(videoFiles.length > 0)) {
            _context.n = 8;
            break;
          }
          _context.n = 7;
          return processVideoData(videoFiles, serverUrl);
        case 7:
          videoCount.textContent = "".concat(serverVideos.length, " \u4E2A\u89C6\u9891");
          renderVideoList(serverVideos);
          errorAlert.classList.remove('show');
          _context.n = 9;
          break;
        case 8:
          console.error('没有找到任何视频');
          errorMsg.textContent = '未找到视频文件';
          errorAlert.classList.add('show');
          videoList.innerHTML = '<div class="empty-state"><p>未找到视频文件</p></div>';
          videoCount.textContent = '0 个视频';
        case 9:
          return _context.a(2);
      }
    }, _callee, null, [[1, 5]]);
  }));
  return _loadServerVideos.apply(this, arguments);
} // 罗小黑战记TV
function addLuoXiaoHeiTVVideos() {
  var tvVideos = [];
  var basePath = '罗小黑战记TV版/';
  for (var i = 1; i <= 46; i++) {
    tvVideos.push({
      name: "\u7F57\u5C0F\u9ED1\u6218\u8BB0TV\u7248\u7B2C".concat(i, "\u96C6.mp4"),
      url: serverBaseUrl + basePath + i + '.mp4',
      path: basePath + i + '.mp4'
    });
  }
  return tvVideos;
}
function parseVideosFromHtml(html) {
  var videos = [];
  var parser = new DOMParser();
  var doc = parser.parseFromString(html, 'text/html');
  var links = doc.querySelectorAll('a');
  links.forEach(function (link) {
    var href = link.getAttribute('href');
    var text = link.textContent;
    if (href && !href.includes('?')) {
      var videoExts = ['.mp4', '.avi', '.mkv', '.mov', '.flv', '.wmv', '.m4v', '.webm'];
      var isVideo = videoExts.some(function (ext) {
        return href.toLowerCase().endsWith(ext) || text.toLowerCase().endsWith(ext);
      });
      if (isVideo) {
        videos.push({
          name: text || href,
          url: serverBaseUrl + href,
          path: href
        });
      }
    }
  });
  return videos;
}
function processVideoData(_x, _x2) {
  return _processVideoData.apply(this, arguments);
}
function _processVideoData() {
  _processVideoData = _asyncToGenerator(/*#__PURE__*/_regenerator().m(function _callee2(videoFiles, serverUrl) {
    var seriesMap;
    return _regenerator().w(function (_context2) {
      while (1) switch (_context2.n) {
        case 0:
          serverVideos = [];
          series = [];
          singleVideos = [];
          seriesMap = new Map();
          videoFiles.forEach(function (file) {
            serverVideos.push(file);

            // 带目录前缀的视为系列内文件
            var pathParts = file.path.split('/');
            if (pathParts.length > 1) {
              var seriesName = pathParts[0];

              // 排除指定文件夹（如系统目录）
              if (!excludedFolders.some(function (folder) {
                return seriesName.toLowerCase() === folder.toLowerCase();
              })) {
                if (!seriesMap.has(seriesName)) {
                  seriesMap.set(seriesName, []);
                }
                seriesMap.get(seriesName).push(file);
                return;
              }
            }
            singleVideos.push(file);
          });
          seriesMap.forEach(function (videos, name) {
            videos.sort(function (a, b) {
              return a.name.localeCompare(b.name, undefined, {
                numeric: true,
                sensitivity: 'base'
              });
            });
            series.push({
              name: name,
              videos: videos,
              episodeCount: videos.length
            });
          });
          series.sort(function (a, b) {
            return a.name.localeCompare(b.name);
          });
          singleVideos.sort(function (a, b) {
            return a.name.localeCompare(b.name, undefined, {
              numeric: true,
              sensitivity: 'base'
            });
          });
        case 1:
          return _context2.a(2);
      }
    }, _callee2);
  }));
  return _processVideoData.apply(this, arguments);
}
function renderVideoList(videoArray) {
  if (!videoArray) videoArray = serverVideos;
  if (videoArray.length === 0) {
    videoList.innerHTML = "\n                    <div class=\"empty-state\">\n                        <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                            <circle cx=\"12\" cy=\"12\" r=\"10\"></circle>\n                            <line x1=\"12\" y1=\"8\" x2=\"12\" y2=\"12\"></line>\n                            <line x1=\"12\" y1=\"16\" x2=\"12.01\" y2=\"16\"></line>\n                        </svg>\n                        <p>\u672A\u627E\u5230\u5339\u914D\u7684\u89C6\u9891</p>\n                    </div>\n                ";
    return;
  }

  // 基于传入数组构建，不污染全局 serverVideos
  var localSeries = [];
  var localSingle = [];
  var seriesMap = new Map();
  videoArray.forEach(function (file) {
    var pathParts = file.path ? file.path.split('/') : [];
    if (pathParts.length > 1) {
      var seriesName = pathParts[0];
      if (!excludedFolders.some(function (folder) {
        return seriesName.toLowerCase() === folder.toLowerCase();
      })) {
        if (!seriesMap.has(seriesName)) seriesMap.set(seriesName, []);
        seriesMap.get(seriesName).push(file);
        return;
      }
    }
    localSingle.push(file);
  });
  seriesMap.forEach(function (videos, name) {
    videos.sort(function (a, b) {
      return a.name.localeCompare(b.name, undefined, {
        numeric: true,
        sensitivity: 'base'
      });
    });
    localSeries.push({
      name: name,
      videos: videos,
      episodeCount: videos.length
    });
  });
  localSeries.sort(function (a, b) {
    return a.name.localeCompare(b.name);
  });
  localSingle.sort(function (a, b) {
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  });
  if (localSeries.length > 0) {
    var seriesHTML = localSeries.map(function (seriesItem, seriesIndex) {
      var isLuoXiaoHeiTV = seriesItem.name.includes('罗小黑战记TV版');
      var seriesDataAttr = isLuoXiaoHeiTV ? ' data-series="luoxiaohei-tv"' : '';
      return "\n                        <div class=\"series-item\"".concat(seriesDataAttr, " onclick=\"toggleSeries(").concat(seriesIndex, ")\">\n                            <div class=\"series-header\">\n                                <h3>").concat(seriesItem.name, " (").concat(seriesItem.episodeCount, "\u96C6)</h3>\n                                <svg class=\"expand-icon\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                                    <polyline points=\"6 9 12 15 18 9\"></polyline>\n                                </svg>\n                            </div>\n                            <div class=\"series-episodes\" id=\"series-").concat(seriesIndex, "\">\n                                ").concat(seriesItem.videos.map(function (video, videoIndex) {
        var format = video.name.split('.').pop().toUpperCase();
        var nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
        var coverPath = "/video/".concat(nameWithoutExt, ".png");
        var globalIndex = serverVideos.indexOf(video);
        var episodeNumber = '';
        if (isLuoXiaoHeiTV) {
          var match = video.name.match(/第(\d+)集/);
          if (match) {
            episodeNumber = match[1];
          }
        }
        return "\n                                        <div class=\"video-item\" data-index=\"".concat(globalIndex, "\" onclick=\"playVideo(").concat(globalIndex, ")\">\n                                            <div class=\"video-item-info\">\n                                                <div class=\"video-item-title\">").concat(isLuoXiaoHeiTV ? episodeNumber : video.name, "</div>\n                                                ").concat(!isLuoXiaoHeiTV ? "<span class=\"video-item-format\">".concat(format, "</span>") : '', "\n                                            </div>\n                                        </div>\n                                    ");
      }).join(''), "\n                            </div>\n                        </div>\n                    ");
    }).join('');
    var singleHTML = '';
    if (localSingle.length > 0) {
      singleHTML = localSingle.map(function (video, index) {
        var format = video.name.split('.').pop().toUpperCase();
        var nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
        var coverPath = "/video/".concat(nameWithoutExt, ".png");
        var globalIndex = serverVideos.indexOf(video);
        return "\n                            <div class=\"video-item\" data-index=\"".concat(globalIndex, "\" onclick=\"playVideo(").concat(globalIndex, ")\">\n                                <div class=\"video-item-cover\">\n                                    <img src=\"").concat(legacyPoster || coverPath, "\" alt=\"").concat(video.name, "\" onerror=\"this.src='/video/mr.png'\">\n                                    <div class=\"video-item-overlay\">\n                                        <svg viewBox=\"0 0 24 24\" fill=\"currentColor\">\n                                            <polygon points=\"5 3 19 12 5 21 5 3\"></polygon>\n                                        </svg>\n                                    </div>\n                                </div>\n                                <div class=\"video-item-info\">\n                                    <div class=\"video-item-title\">").concat(video.name, "</div>\n                                    <span class=\"video-item-format\">").concat(format, "</span>\n                                </div>\n                            </div>\n                        ");
      }).join('');
    }
    videoList.innerHTML = seriesHTML + singleHTML;
  } else {
    videoList.innerHTML = videoArray.map(function (video, index) {
      var format = video.name.split('.').pop().toUpperCase();
      var nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
      var coverPath = "/video/".concat(nameWithoutExt, ".png");
      return "\n                        <div class=\"video-item\" data-index=\"".concat(index, "\" onclick=\"playVideo(").concat(index, ")\">\n                            <div class=\"video-item-cover\">\n                                <img src=\"").concat(legacyPoster || coverPath, "\" alt=\"").concat(video.name, "\" onerror=\"this.src='/video/mr.png'\">\n                                <div class=\"video-item-overlay\">\n                                    <svg viewBox=\"0 0 24 24\" fill=\"currentColor\">\n                                        <polygon points=\"5 3 19 12 5 21 5 3\"></polygon>\n                                    </svg>\n                                </div>\n                            </div>\n                            <div class=\"video-item-info\">\n                                <div class=\"video-item-title\">").concat(video.name, "</div>\n                                <span class=\"video-item-format\">").concat(format, "</span>\n                            </div>\n                        </div>\n                    ");
    }).join('');
  }
}
function toggleSeries(seriesIndex) {
  var seriesElement = document.getElementById("series-".concat(seriesIndex));
  var expandIcon = seriesElement.parentElement.querySelector('.expand-icon');
  if (seriesElement.style.display === 'none') {
    seriesElement.style.display = 'grid';
    expandIcon.style.transform = 'rotate(180deg)';
  } else {
    seriesElement.style.display = 'none';
    expandIcon.style.transform = 'rotate(0deg)';
  }
}
function playVideo(index) {
  var video = serverVideos[index];
  var posterLoader = new Image();
  var nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
  var coverPath = "/video/".concat(nameWithoutExt, ".png");
  var poster = '';
  if (!video.name.includes('罗小黑战记TV版')) {
    posterLoader.src = legacyPoster || coverPath;
    posterLoader.onload = function () {
      poster = coverPath;
      lxhPlayer.setPoster(poster);
      lxhPlayer.setSrc(video.url);
      videoTitle.textContent = video.name;
      lxhPlayer.play()["catch"](function (err) {
        if (err.name === 'NotAllowedError') {
          errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
        } else {
          errorMsg.textContent = "\u64AD\u653E\u5931\u8D25\uFF1A".concat(err.message);
        }
        errorAlert.classList.add('show');
      });
    };
    posterLoader.onerror = function () {
      poster = '/video/mr.png';
      lxhPlayer.setPoster(poster);
      lxhPlayer.setSrc(video.url);
      videoTitle.textContent = video.name;
      lxhPlayer.play()["catch"](function (err) {
        if (err.name === 'NotAllowedError') {
          errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
        } else {
          errorMsg.textContent = "\u64AD\u653E\u5931\u8D25\uFF1A".concat(err.message);
        }
        errorAlert.classList.add('show');
      });
    };
  } else {
    lxhPlayer.setPoster('');
    lxhPlayer.setSrc(video.url);
    videoTitle.textContent = video.name;
    lxhPlayer.play()["catch"](function (err) {
      if (err.name === 'NotAllowedError') {
        errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
      } else {
        errorMsg.textContent = "\u64AD\u653E\u5931\u8D25\uFF1A".concat(err.message);
      }
      errorAlert.classList.add('show');
    });
  }
  document.querySelectorAll('.video-item').forEach(function (item) {
    item.classList.remove('active');
  });
  document.querySelector(".video-item[data-index=\"".concat(index, "\"]")).classList.add('active');
}