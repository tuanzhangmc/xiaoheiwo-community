function _typeof(o) { "@babel/helpers - typeof"; return _typeof = "function" == typeof Symbol && "symbol" == typeof Symbol.iterator ? function (o) { return typeof o; } : function (o) { return o && "function" == typeof Symbol && o.constructor === Symbol && o !== Symbol.prototype ? "symbol" : typeof o; }, _typeof(o); }
function ownKeys(e, r) { var t = Object.keys(e); if (Object.getOwnPropertySymbols) { var o = Object.getOwnPropertySymbols(e); r && (o = o.filter(function (r) { return Object.getOwnPropertyDescriptor(e, r).enumerable; })), t.push.apply(t, o); } return t; }
function _objectSpread(r) { for (var t = 1; t < arguments.length; t++) { var o = null != arguments[t] ? arguments[t] : {}; t % 2 ? ownKeys(Object(o), !0).forEach(function (t) { _defineProperty(r, t, o[t]); }) : Object.getOwnPropertyDescriptors ? Object.defineProperties(r, Object.getOwnPropertyDescriptors(o)) : ownKeys(Object(o)).forEach(function (e) { Object.defineProperty(r, e, Object.getOwnPropertyDescriptor(o, e)); }); } return r; }
function _defineProperty(r, t, o) { return (t = _toPropertyKey(t)) in r ? Object.defineProperty(r, t, { value: o, enumerable: !0, configurable: !0, writable: !0 }) : r[t] = o, r; }
function _classCallCheck(a, o) { if (!{}.isPrototypeOf.call(o.prototype, a)) throw new TypeError("Cannot call a class as a function"); }
function _defineProperties(r, t) { for (var o = 0; o < t.length; o++) { var i = t[o]; i.enumerable = i.enumerable || !1, i.configurable = !0, "value" in i && (i.writable = !0), Object.defineProperty(r, _toPropertyKey(i.key), i); } }
function _createClass(e, r, t) { return r && _defineProperties(e.prototype, r), t && _defineProperties(e, t), Object.defineProperty(e, "prototype", { writable: !1 }), e; }
function _toPropertyKey(r) { var o = _toPrimitive(r, "string"); return "symbol" == _typeof(o) ? o : o + ""; }
function _toPrimitive(t, e) { if ("object" != _typeof(t) && "function" != typeof t || !t) return t; for (var i, o, r = _toPrimitive.call, n = "undefined" != typeof Symbol && null != (i = t[Symbol.toPrimitive]), f = n ? 1 : 2; f--;) if ((n || "function" == typeof (i = "string" === e == !f ? t.valueOf : t.toString)) && ("object" != _typeof(o = n ? r.call(i, t, e || "default") : r.call(i, t)) && "function" != typeof o || !o)) return o; throw new TypeError(n ? "@@toPrimitive must return a primitive value." : "Cannot convert object to primitive value"); }
var LXHPlayer = /*#__PURE__*/function () {
  "use strict";

  function LXHPlayer(container) {
    var _options$initialVolum;
    var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
    _classCallCheck(this, LXHPlayer);
    this.container = typeof container === 'string' ? document.querySelector(container) : container;
    if (!this.container) {
      console.error('LXHPlayer: Container not found');
      return;
    }
    this.options = _objectSpread({
      src: options.src || '',
      poster: options.poster || '',
      autoplay: options.autoplay || false,
      loop: options.loop || false,
      initialVolume: (_options$initialVolum = options.initialVolume) !== null && _options$initialVolum !== void 0 ? _options$initialVolum : 1,
      initialRate: options.initialRate || 1,
      preload: options.preload || 'metadata',
      bufferTarget: options.bufferTarget || 10
    }, options);
    this.isPlaying = false;
    this.isLoading = false;
    this.isDragging = false;
    this.currentTime = 0;
    this.duration = 0;
    this.volume = this.options.initialVolume;
    this.playbackRate = this.options.initialRate;
    this.isMuted = false;
    this.bufferedEnd = 0;
    this.networkStatus = 'unknown';
    this.bufferHealth = 100;
    this.lastBufferCheck = Date.now();
    this.adaptiveBuffer = this.options.bufferTarget;
    this.init();
  }
  return _createClass(LXHPlayer, [{
    key: "init",
    value: function init() {
      this.container.classList.add('lxh-player');
      this.container.innerHTML = "\n            <video \n                ".concat(this.options.poster ? "poster=\"".concat(this.options.poster, "\"") : '', " \n                ").concat(this.options.autoplay ? 'autoplay' : '', " \n                ").concat(this.options.loop ? 'loop' : '', "\n                preload=\"").concat(this.options.preload, "\">\n                <source src=\"").concat(this.options.src, "\" type=\"video/mp4\">\n                \u60A8\u7684\u6D4F\u89C8\u5668\u4E0D\u652F\u6301HTML5\u89C6\u9891\u64AD\u653E\n            </video>\n            <div class=\"loading-spinner\"></div>\n            <div class=\"center-play\">\n                <svg viewBox=\"0 0 24  24\"><path d=\"M8 5v14l11-7z\"/></svg>\n            </div>\n            <div class=\"buffer-info\" id=\"bufferInfo\">\u7F13\u51B2: 0s</div>\n            <div class=\"network-status\" id=\"networkStatus\">\n                <span class=\"status-dot\"></span>\n                <span class=\"status-text\">\u68C0\u6D4B\u4E2D...</span>\n            </div>\n            <div class=\"player-controls\">\n                <div class=\"progress-bar\">\n                    <div class=\"progress-buffered\" id=\"progressBuffered\"></div>\n                    <div class=\"progress-filled\"></div>\n                    <div class=\"progress-handle\"></div>\n                </div>\n                <div class=\"controls-row\">\n                    <button class=\"control-btn play-btn\" title=\"\u64AD\u653E/\u6682\u505C\">\n                        <svg class=\"play-icon\" viewBox=\"0 0 24  24\"><path d=\"M8 5v14l11-7z\"/></svg>\n                        <svg class=\"pause-icon\" viewBox=\"0 0 24  24\" style=\"display:none\"><path d=\"M6 19h4V5H6v14zm8-14v14h4V5h-4z\"/></svg>\n                    </button>\n                    <div class=\"time-display\">\n                        <span class=\"current\">0:00</span>\n                        <span class=\"separator\">/</span>\n                        <span class=\"duration\">0:00</span>\n                    </div>\n                    <div class=\"volume-control\">\n                        <button class=\"control-btn mute-btn\" title=\"\u9759\u97F3\">\n                            <svg class=\"volume-icon\" viewBox=\"0 0 24  24\"><path d=\"M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z\"/></svg>\n                            <svg class=\"mute-icon\" viewBox=\"0 0 24  24\" style=\"display:none\"><path d=\"M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z\"/></svg>\n                        </button>\n                        <div class=\"volume-slider\">\n                            <input type=\"range\" min=\"0\" max=\"1\" step=\"0.1\" value=\"1\">\n                        </div>\n                    </div>\n                    <div class=\"spacer\"></div>\n                    <div class=\"speed-menu\">\n                        <button class=\"speed-btn\" title=\"\u64AD\u653E\u901F\u5EA6\">1x</button>\n                        <div class=\"speed-options\">\n                            <button data-speed=\"0.5\">0.5x</button>\n                            <button data-speed=\"0.75\">0.75x</button>\n                            <button data-speed=\"1\" class=\"active\">1x</button>\n                            <button data-speed=\"1.25\">1.25x</button>\n                            <button data-speed=\"1.5\">1.5x</button>\n                            <button data-speed=\"2\">2x</button>\n                        </div>\n                    </div>\n                    <button class=\"control-btn download-btn\" title=\"\u4E0B\u8F7D\u89C6\u9891\">\n                        <svg viewBox=\"0 0 24  24\"><path d=\"M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z\"/></svg>\n                    </button>\n                    <button class=\"control-btn fullscreen-btn\" title=\"\u5168\u5C4F\">\n                        <svg viewBox=\"0 0 24  24\"><path d=\"M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z\"/></svg>\n                    </button>\n                </div>\n            </div>\n        ");
      this.video = this.container.querySelector('video');
      this.progressFilled = this.container.querySelector('.progress-filled');
      this.progressBuffered = this.container.querySelector('#progressBuffered');
      this.progressHandle = this.container.querySelector('.progress-handle');
      this.progressBar = this.container.querySelector('.progress-bar');
      this.playBtn = this.container.querySelector('.play-btn');
      this.playIcon = this.container.querySelector('.play-icon');
      this.pauseIcon = this.container.querySelector('.pause-icon');
      this.currentTimeEl = this.container.querySelector('.current');
      this.durationEl = this.container.querySelector('.duration');
      this.muteBtn = this.container.querySelector('.mute-btn');
      this.volumeIcon = this.container.querySelector('.volume-icon');
      this.muteIcon = this.container.querySelector('.mute-icon');
      this.volumeSlider = this.container.querySelector('.volume-slider input');
      this.speedMenu = this.container.querySelector('.speed-menu');
      this.speedBtn = this.container.querySelector('.speed-btn');
      this.speedOptions = this.container.querySelector('.speed-options');
      this.downloadBtn = this.container.querySelector('.download-btn');
      this.fullscreenBtn = this.container.querySelector('.fullscreen-btn');
      this.centerPlay = this.container.querySelector('.center-play');
      this.bufferInfo = this.container.querySelector('#bufferInfo');
      this.networkStatusEl = this.container.querySelector('#networkStatus');
      this.networkStatusText = this.networkStatusEl.querySelector('.status-text');
      this.bindEvents();
      this.updateVolume(this.volume);
      this.initNetworkDetection();
      if (this.options.autoplay) {
        this.play();
      }
    }
  }, {
    key: "initNetworkDetection",
    value: function initNetworkDetection() {
      var _this = this;
      if (navigator.connection) {
        var updateStatus = function updateStatus() {
          var conn = navigator.connection;
          var effectiveType = conn.effectiveType || '4g';
          var downlink = conn.downlink || 10;
          _this.updateNetworkStatus(effectiveType, downlink);
          _this.updateAdaptiveBuffer(downlink);
        };
        updateStatus();
        if (navigator.connection.addEventListener) {
          navigator.connection.addEventListener('change', updateStatus);
        }
      } else {
        this.updateNetworkStatus('4g', 10);
      }
    }
  }, {
    key: "updateNetworkStatus",
    value: function updateNetworkStatus(effectiveType, downlink) {
      var status, text;
      if (downlink >= 5) {
        status = 'good';
        text = "".concat(effectiveType.toUpperCase(), " \xB7 ").concat(downlink, "Mbps");
      } else if (downlink >= 1) {
        status = 'medium';
        text = "".concat(effectiveType.toUpperCase(), " \xB7 ").concat(downlink, "Mbps");
      } else if (downlink > 0) {
        status = 'poor';
        text = "".concat(effectiveType.toUpperCase(), " \xB7 ").concat(downlink, "Mbps");
      } else {
        status = 'offline';
        text = '离线';
      }
      this.networkStatus = status;
      this.networkStatusEl.className = "network-status ".concat(status);
      this.networkStatusText.textContent = text;
    }
  }, {
    key: "updateAdaptiveBuffer",
    value: function updateAdaptiveBuffer(downlink) {
      if (downlink >= 10) {
        this.adaptiveBuffer = 5;
        this.video.preload = 'auto';
      } else if (downlink >= 5) {
        this.adaptiveBuffer = 10;
        this.video.preload = 'auto';
      } else if (downlink >= 1) {
        this.adaptiveBuffer = 15;
        this.video.preload = 'metadata';
      } else {
        this.adaptiveBuffer = 20;
        this.video.preload = 'metadata';
      }
    }
  }, {
    key: "bindEvents",
    value: function bindEvents() {
      var _this2 = this;
      this.video.addEventListener('click', function () {
        return _this2.togglePlay();
      });
      this.video.addEventListener('play', function () {
        return _this2.onPlay();
      });
      this.video.addEventListener('pause', function () {
        return _this2.onPause();
      });
      this.video.addEventListener('timeupdate', function () {
        return _this2.onTimeUpdate();
      });
      this.video.addEventListener('loadedmetadata', function () {
        return _this2.onLoadedMetadata();
      });
      this.video.addEventListener('waiting', function () {
        return _this2.onWaiting();
      });
      this.video.addEventListener('playing', function () {
        return _this2.onPlaying();
      });
      this.video.addEventListener('canplay', function () {
        return _this2.onPlaying();
      });
      this.video.addEventListener('canplaythrough', function () {
        return _this2.onCanPlayThrough();
      });
      this.video.addEventListener('volumechange', function () {
        return _this2.onVolumeChange();
      });
      this.video.addEventListener('ended', function () {
        return _this2.onEnded();
      });
      this.video.addEventListener('progress', function () {
        return _this2.onProgress();
      });
      this.video.addEventListener('stalled', function () {
        return _this2.onStalled();
      });
      this.video.addEventListener('suspend', function () {
        return _this2.onSuspend();
      });
      this.video.addEventListener('error', function () {
        return _this2.onError();
      });
      this.playBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.togglePlay();
      });
      this.centerPlay.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.play();
      });
      this.initProgressDrag();
      this.muteBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.toggleMute();
      });
      this.volumeSlider.addEventListener('input', function (e) {
        _this2.updateVolume(parseFloat(e.target.value));
      });
      this.speedBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.speedMenu.classList.toggle('active');
      });
      this.speedOptions.querySelectorAll('button').forEach(function (btn) {
        btn.addEventListener('click', function (e) {
          e.stopPropagation();
          var speed = parseFloat(btn.dataset.speed);
          _this2.setPlaybackRate(speed);
          _this2.speedMenu.classList.remove('active');
        });
      });
      document.addEventListener('click', function (e) {
        if (!_this2.speedMenu.contains(e.target)) {
          _this2.speedMenu.classList.remove('active');
        }
      });
      this.downloadBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.downloadVideo();
      });
      this.fullscreenBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        _this2.toggleFullscreen();
      });
      document.addEventListener('keydown', function (e) {
        if (!_this2.isContainerFocused()) return;
        switch (e.key) {
          case ' ':
            e.preventDefault();
            _this2.togglePlay();
            break;
          case 'ArrowLeft':
            e.preventDefault();
            _this2.seekBy(-5);
            break;
          case 'ArrowRight':
            e.preventDefault();
            _this2.seekBy(5);
            break;
          case 'ArrowUp':
            e.preventDefault();
            _this2.updateVolume(Math.min(1, _this2.volume + 0.1));
            break;
          case 'ArrowDown':
            e.preventDefault();
            _this2.updateVolume(Math.max(0, _this2.volume - 0.1));
            break;
          case 'm':
          case 'M':
            _this2.toggleMute();
            break;
          case 'f':
          case 'F':
            _this2.toggleFullscreen();
            break;
        }
      });
      this.container.addEventListener('dblclick', function () {
        _this2.toggleFullscreen();
      });
    }
  }, {
    key: "isContainerFocused",
    value: function isContainerFocused() {
      return this.container.contains(document.activeElement) || document.activeElement === document.body;
    }
  }, {
    key: "play",
    value: function play() {
      var _this3 = this;
      var p = this.video.play();
      p["catch"](function (err) {
        console.log('Playback failed:', err);
        if (err.name === 'NotAllowedError') {
          _this3.showCenterPlay();
        }
      });
      return p;
    }
  }, {
    key: "pause",
    value: function pause() {
      this.video.pause();
    }
  }, {
    key: "togglePlay",
    value: function togglePlay() {
      if (this.isPlaying) {
        this.pause();
      } else {
        this.play();
      }
    }
  }, {
    key: "showCenterPlay",
    value: function showCenterPlay() {
      this.centerPlay.style.opacity = '1';
    }
  }, {
    key: "onPlay",
    value: function onPlay() {
      this.isPlaying = true;
      this.container.classList.add('playing');
      this.container.classList.remove('paused');
      this.playIcon.style.display = 'none';
      this.pauseIcon.style.display = 'block';
    }
  }, {
    key: "onPause",
    value: function onPause() {
      this.isPlaying = false;
      this.isLoading = false;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
        this.loadingTimer = null;
      }
      this.container.classList.remove('loading');
      this.container.classList.remove('playing');
      this.container.classList.add('paused');
      this.playIcon.style.display = 'block';
      this.pauseIcon.style.display = 'none';
    }
  }, {
    key: "onTimeUpdate",
    value: function onTimeUpdate() {
      this.currentTime = this.video.currentTime;
      if (this.isDragging) {
        this.currentTimeEl.textContent = this.formatTime(this.currentTime);
        return;
      }
      if (this.duration > 0 && !isNaN(this.duration)) {
        var progress = this.currentTime / this.duration * 100;
        this.progressFilled.style.width = progress + '%';
        this.progressHandle.style.left = progress + '%';
        this.progressHandle.style.opacity = '1';
      }
      this.currentTimeEl.textContent = this.formatTime(this.currentTime);
      this.updateBufferInfo();
    }
  }, {
    key: "updateBufferInfo",
    value: function updateBufferInfo() {
      var _this4 = this;
      try {
        if (this.video.buffered.length > 0) {
          var bufferedEnd = this.video.buffered.end(this.video.buffered.length - 1);
          var bufferedAhead = bufferedEnd - this.currentTime;
          this.bufferedEnd = bufferedEnd;
          this.bufferInfo.textContent = "\u7F13\u51B2: ".concat(Math.max(0, bufferedAhead).toFixed(1), "s");
          if (bufferedAhead < 3) {
            this.bufferInfo.style.color = '#ef4444';
          } else if (bufferedAhead < this.adaptiveBuffer) {
            this.bufferInfo.style.color = '#eab308';
          } else {
            this.bufferInfo.style.color = '#22c55e';
          }
          this.container.classList.add('show-buffer');

          // 定时器防堆积：progress 事件高频触发时先清除旧句柄，避免累积多个 2s 定时器
          if (this._bufferHideTimer) clearTimeout(this._bufferHideTimer);
          this._bufferHideTimer = setTimeout(function () {
            if (_this4.container) {
              _this4.container.classList.remove('show-buffer');
            }
          }, 2000);
        }
      } catch (e) {}
    }
  }, {
    key: "onProgress",
    value: function onProgress() {
      try {
        if (this.video.buffered.length > 0 && this.duration > 0) {
          var bufferedEnd = this.video.buffered.end(this.video.buffered.length - 1);
          var bufferedPercent = bufferedEnd / this.duration * 100;
          this.progressBuffered.style.width = Math.min(100, bufferedPercent) + '%';
        }
      } catch (e) {}
    }
  }, {
    key: "onLoadedMetadata",
    value: function onLoadedMetadata() {
      this.duration = this.video.duration;
      if (!isNaN(this.duration) && this.duration > 0) {
        this.durationEl.textContent = this.formatTime(this.duration);
      }
    }
  }, {
    key: "onWaiting",
    value: function onWaiting() {
      var _this5 = this;
      if (!this.isPlaying) return;
      this.isLoading = true;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
      }
      this.loadingTimer = setTimeout(function () {
        if (_this5.isLoading && _this5.isPlaying) {
          _this5.container.classList.add('loading');
        }
      }, 800);
    }
  }, {
    key: "onPlaying",
    value: function onPlaying() {
      this.isLoading = false;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
        this.loadingTimer = null;
      }
      this.container.classList.remove('loading');
    }
  }, {
    key: "onCanPlay",
    value: function onCanPlay() {
      this.isLoading = false;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
        this.loadingTimer = null;
      }
      this.container.classList.remove('loading');
    }
  }, {
    key: "onCanPlayThrough",
    value: function onCanPlayThrough() {
      this.isLoading = false;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
        this.loadingTimer = null;
      }
      this.container.classList.remove('loading');
    }
  }, {
    key: "onStalled",
    value: function onStalled() {
      var _this6 = this;
      if (!this.isPlaying) return;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
      }
      this.loadingTimer = setTimeout(function () {
        if (_this6.isPlaying) {
          _this6.container.classList.add('loading');
          _this6.networkStatusEl.className = 'network-status poor';
          _this6.networkStatusText.textContent = '加载缓慢...';
        }
      }, 1000);
    }
  }, {
    key: "onSuspend",
    value: function onSuspend() {}
  }, {
    key: "onError",
    value: function onError() {
      console.error('Video error:', this.video.error);
      this.isLoading = false;
      if (this.loadingTimer) {
        clearTimeout(this.loadingTimer);
        this.loadingTimer = null;
      }
      this.container.classList.remove('loading');
      this.bufferInfo.textContent = '播放错误';
      this.bufferInfo.style.color = '#ef4444';
      this.container.classList.add('show-buffer');
    }
  }, {
    key: "onVolumeChange",
    value: function onVolumeChange() {
      this.volume = this.video.volume;
      this.isMuted = this.video.muted;
      this.volumeSlider.value = this.isMuted ? 0 : this.volume;
      this.volumeIcon.style.display = this.isMuted || this.volume === 0 ? 'none' : 'block';
      this.muteIcon.style.display = this.isMuted || this.volume === 0 ? 'block' : 'none';
    }
  }, {
    key: "onEnded",
    value: function onEnded() {
      if (this.options.loop) {
        this.video.currentTime = 0;
        this.play();
      }
    }
  }, {
    key: "seekTo",
    value: function seekTo(e) {
      var rect = this.progressBar.getBoundingClientRect();
      var percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      var newTime = percent * this.duration;
      this.video.currentTime = newTime;
    }
  }, {
    key: "seekBy",
    value: function seekBy(seconds) {
      var newTime = Math.max(0, Math.min(this.duration, this.video.currentTime + seconds));
      this.video.currentTime = newTime;
    }
  }, {
    key: "updateVolume",
    value: function updateVolume(vol) {
      this.volume = Math.max(0, Math.min(1, vol));
      this.video.volume = this.volume;
      this.video.muted = this.volume === 0;
    }
  }, {
    key: "toggleMute",
    value: function toggleMute() {
      this.video.muted = !this.video.muted;
      if (!this.video.muted && this.volume === 0) {
        this.updateVolume(0.5);
      }
    }
  }, {
    key: "setPlaybackRate",
    value: function setPlaybackRate(rate) {
      this.playbackRate = rate;
      this.video.playbackRate = rate;
      this.speedBtn.textContent = rate + 'x';
      this.speedOptions.querySelectorAll('button').forEach(function (btn) {
        btn.classList.toggle('active', parseFloat(btn.dataset.speed) === rate);
      });
    }
  }, {
    key: "toggleFullscreen",
    value: function toggleFullscreen() {
      if (document.fullscreenElement) {
        document.exitFullscreen();
        this.container.classList.remove('fullscreen');
      } else {
        // 捕获拒绝：requestFullscreen 返回 Promise，失败时避免未处理的 rejection
        var p = this.container.requestFullscreen();
        if (p && typeof p["catch"] === 'function') {
          p["catch"](function (err) {
            return console.error('全屏请求被拒绝:', err);
          });
        }
        this.container.classList.add('fullscreen');
      }
    }
  }, {
    key: "formatTime",
    value: function formatTime(seconds) {
      if (!seconds || isNaN(seconds)) return '0:00';
      var mins = Math.floor(seconds / 60);
      var secs = Math.floor(seconds % 60);
      return "".concat(mins, ":").concat(secs.toString().padStart(2, '0'));
    }
  }, {
    key: "setSrc",
    value: function setSrc(src) {
      this.options.src = src;
      this.clearHls();
      var hlsUrl = this.resolveHls(src);
      if (hlsUrl) {
        this.loadHls(hlsUrl);
      } else {
        this.video.src = src;
        this.video.load();
      }
      this.progressBuffered.style.width = '0%';
    }
  }, {
    key: "resolveHls",
    value: function resolveHls(src) {
      var map = window.LXH_HLS_MAP;
      if (!map || !src) return '';
      var key = src.split('?')[0].split('#')[0];
      try {
        key = decodeURIComponent(key);
      } catch (e) {}
      if (map[key]) return map[key];
      for (var k in map) {
        if (key.endsWith(k)) return map[k];
      }
      return '';
    }
  }, {
    key: "clearHls",
    value: function clearHls() {
      if (this.hls) {
        try {
          this.hls.destroy();
        } catch (e) {}
        this.hls = null;
      }
      this.hlsActive = false;
    }
  }, {
    key: "loadHls",
    value: function loadHls(hlsUrl) {
      var _this7 = this;
      var video = this.video;
      var Hls = window.Hls;
      var canNative = !!video.canPlayType('application/vnd.apple.mpegurl');
      Array.prototype.forEach.call(video.querySelectorAll('source'), function (s) {
        return s.remove();
      });
      video.removeAttribute('src');
      if (Hls && Hls.isSupported() && !canNative) {
        var wasPlaying = !video.paused;
        var hls = new Hls({
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          backBufferLength: 30,
          enableWorker: true
        });
        this.hls = hls;
        this.hlsActive = true;
        hls.on(Hls.Events.ERROR, function (evt, data) {
          if (!data || !data.fatal) return;
          console.warn('[LXHPlayer] HLS 播放失败，回退 MP4:', data.type, data.details);
          _this7.clearHls();
          video.src = _this7.options.src;
          video.load();
          if (wasPlaying) video.play()["catch"](function () {});
        });
        hls.loadSource(hlsUrl);
        hls.attachMedia(video);
      } else if (canNative) {
        video.src = hlsUrl;
        this.hlsActive = true;
        video.load();
      } else {
        video.src = this.options.src;
        video.load();
      }
    }
  }, {
    key: "setPoster",
    value: function setPoster(poster) {
      this.options.poster = poster;
      this.video.poster = poster;
    }
  }, {
    key: "initProgressDrag",
    value: function initProgressDrag() {
      var _this8 = this;
      var isDragging = false;
      var lastPercent = 0;
      var getPercentFromX = function getPercentFromX(clientX) {
        var rect = _this8.progressBar.getBoundingClientRect();
        return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      };
      var updateUI = function updateUI(percent) {
        if (_this8.duration > 0 && !isNaN(_this8.duration)) {
          _this8.progressFilled.style.width = percent * 100 + '%';
          _this8.progressHandle.style.left = percent * 100 + '%';
          _this8.currentTimeEl.textContent = _this8.formatTime(percent * _this8.duration);
        }
      };
      this.progressBar.addEventListener('mousedown', function (e) {
        isDragging = true;
        _this8.isDragging = true;
        _this8.container.classList.add('dragging');
        lastPercent = getPercentFromX(e.clientX);
        updateUI(lastPercent);
        var onMove = function onMove(moveEvent) {
          if (!isDragging) return;
          moveEvent.preventDefault();
          lastPercent = getPercentFromX(moveEvent.clientX);
          updateUI(lastPercent);
        };
        var _onUp = function onUp() {
          if (!isDragging) return;
          isDragging = false;
          _this8.isDragging = false;
          _this8.container.classList.remove('dragging');
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', _onUp);
          if (_this8.duration > 0 && !isNaN(_this8.duration)) {
            _this8.video.currentTime = lastPercent * _this8.duration;
          }
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', _onUp);
      });
      this.progressBar.addEventListener('touchstart', function (e) {
        isDragging = true;
        _this8.isDragging = true;
        _this8.container.classList.add('dragging');
        var touch = e.touches[0];
        lastPercent = getPercentFromX(touch.clientX);
        updateUI(lastPercent);
        var onMove = function onMove(moveEvent) {
          if (!isDragging) return;
          moveEvent.preventDefault();
          var touchMove = moveEvent.touches[0];
          lastPercent = getPercentFromX(touchMove.clientX);
          updateUI(lastPercent);
        };
        var _onEnd = function onEnd() {
          if (!isDragging) return;
          isDragging = false;
          _this8.isDragging = false;
          _this8.container.classList.remove('dragging');
          document.removeEventListener('touchmove', onMove);
          document.removeEventListener('touchend', _onEnd);
          if (_this8.duration > 0 && !isNaN(_this8.duration)) {
            _this8.video.currentTime = lastPercent * _this8.duration;
          }
        };
        document.addEventListener('touchmove', onMove, {
          passive: false
        });
        document.addEventListener('touchend', _onEnd);
      });
      this.progressBar.addEventListener('click', function (e) {
        var percent = getPercentFromX(e.clientX);
        if (_this8.duration > 0 && !isNaN(_this8.duration)) {
          _this8.video.currentTime = percent * _this8.duration;
        }
      });
    }
  }, {
    key: "downloadVideo",
    value: function downloadVideo() {
      if (!this.options.src) {
        console.warn('没有可下载的视频');
        return;
      }
      var videoUrl = this.options.src;
      var videoName = decodeURIComponent(videoUrl.split('/').pop().split('?')[0]) || 'video.mp4';
      var showDownloadToast = function showDownloadToast(message) {
        var isError = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : false;
        var existing = document.getElementById('lxhDownloadToast');
        if (existing) existing.remove();
        var toast = document.createElement('div');
        toast.id = 'lxhDownloadToast';
        toast.style.cssText = "\n                position: fixed; bottom: 80px; left: 50%;\n                transform: translateX(-50%);\n                background: ".concat(isError ? '#ef4444' : '#22c55e', ";\n                color: white; padding: 10px 20px; border-radius: 8px;\n                font-size: 14px; font-weight: 500;\n                z-index: 9999; box-shadow: 0 4px 12px rgba(0,0,0,0.3);\n                transition: opacity 0.3s;\n            ");
        toast.textContent = message;
        document.body.appendChild(toast);
        setTimeout(function () {
          toast.style.opacity = '0';
          setTimeout(function () {
            return toast.remove();
          }, 300);
        }, 2500);
      };
      fetch(videoUrl, {
        mode: 'cors'
      }).then(function (response) {
        if (!response.ok) throw new Error('网络请求失败');
        return response.blob();
      }).then(function (blob) {
        var blobUrl = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = blobUrl;
        a.download = videoName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () {
          return URL.revokeObjectURL(blobUrl);
        }, 1000);
        showDownloadToast('下载已开始');
      })["catch"](function () {
        var a = document.createElement('a');
        a.href = videoUrl;
        a.download = videoName;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        showDownloadToast('已尝试下载，如无反应请右键视频另存为', true);
      });
    }
  }, {
    key: "destroy",
    value: function destroy() {
      this.video.pause();
      this.clearHls();
      this.video.src = '';
      this.container.innerHTML = '';
    }
  }]);
}(); // HLS 分片映射：/video/hls-map.json 由服务器切片脚本生成
// 形如 { "/video/罗小黑战记TV版/1.mp4": "/video/hls/罗小黑战记TV版__1/index.m3u8" }
(function loadHlsMap() {
  var MAP_URL = '/video/hls-map.json';
  var load = function load() {
    fetch(MAP_URL, {
      cache: 'no-cache'
    }).then(function (res) {
      return res.ok ? res.json() : {};
    }).then(function (map) {
      window.LXH_HLS_MAP = map || {};
    })["catch"](function () {
      window.LXH_HLS_MAP = window.LXH_HLS_MAP || {};
    });
  };
  load();
  window.LXH_HLS_MAP_RELOAD = load;
})();
window.LXHPlayer = LXHPlayer;