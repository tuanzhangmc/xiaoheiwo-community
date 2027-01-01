function createStars() {
  var starsContainer = document.getElementById('stars');
  if (!starsContainer) return;
  var numberOfStars = 100;
  for (var i = 0; i < numberOfStars; i++) {
    var star = document.createElement('div');
    star.className = 'star';
    star.style.left = Math.random() * 100 + '%';
    star.style.top = Math.random() * 100 + '%';
    star.style.animationDelay = Math.random() * 2 + 's';
    star.style.animationDuration = Math.random() * 2 + 1 + 's';
    starsContainer.appendChild(star);
  }
}
var bgMusic = null;
var isPlaying = false;
var currentBGM = 1;
var currentTheme = 'light';
var customMusicUrl = null;
var audioContext = null;
var analyser = null;
var visualizerCanvas = null;
var visualizerCtx = null;
var animationId = null;
var bgmList = ['/xiaoheiwo/music/bgm1.mp3', '/xiaoheiwo/music/bgm2.mp3', '/xiaoheiwo/music/bgm3.mp3', '/xiaoheiwo/music/bgm4.mp3', '/xiaoheiwo/music/bgm5.mp3', '/xiaoheiwo/music/bgm6.mp3', '/xiaoheiwo/music/bgm7.mp3', '/xiaoheiwo/music/bgm8.mp3', '/xiaoheiwo/music/bgm9.mp3', '/xiaoheiwo/music/bgm10.mp3'];
function initMusic() {
  bgMusic = document.getElementById('bgMusic');
  if (!bgMusic) return;
  var savedBGM = localStorage.getItem('currentBGM');
  var savedTheme = localStorage.getItem('currentTheme');
  var savedPlaying = localStorage.getItem('isPlaying');
  var savedTime = localStorage.getItem('musicTime');
  var savedCustomName = localStorage.getItem('customMusicName');
  if (savedBGM) {
    // 校验范围：localStorage 中可能残留旧版本越界值，直接用于 bgmList[currentBGM-1] 会得到 undefined
    var parsedBGM = parseInt(savedBGM, 10);
    if (!isNaN(parsedBGM) && parsedBGM >= 0 && parsedBGM <= bgmList.length) {
      currentBGM = parsedBGM;
    }
  }
  if (savedTheme) {
    currentTheme = savedTheme;
    applyTheme(currentTheme);
  }
  if (currentBGM === 0) {
    var customMusicName = document.getElementById('customMusicName');
    if (customMusicName && savedCustomName) {
      customMusicName.textContent = savedCustomName;
    }
  } else {
    bgMusic.src = bgmList[currentBGM - 1];
  }
  bgMusic.volume = 0.3;
  var pendingTime = savedTime ? parseFloat(savedTime) : 0;
  function seekToSavedTime() {
    if (!pendingTime || !isFinite(pendingTime) || pendingTime < 0.3) return;
    var duration = bgMusic.duration;
    if (isFinite(duration) && pendingTime >= duration - 1.5) return;
    try {
      bgMusic.currentTime = pendingTime;
    } catch (e) {}
  }
  function startSavedPlayback() {
    if (savedPlaying !== 'true') return;
    var playPromise = bgMusic.play();
    if (playPromise !== undefined) {
      playPromise.then(function () {
        isPlaying = true;
        updateSettingsMusicBtn();
        updatePlayButton();
      })["catch"](function () {
        isPlaying = false;
        updateSettingsMusicBtn();
        updatePlayButton();
      });
    }
  }
  updateBGMUI();
  updateThemeUI();
  initVisualizer();
  updateMusicTitle();
  updatePlayButton();
  if (bgMusic.readyState >= 1) {
    seekToSavedTime();
    startSavedPlayback();
  } else {
    bgMusic.addEventListener('loadedmetadata', function () {
      seekToSavedTime();
      startSavedPlayback();
    }, {
      once: true
    });
  }
  if (savedPlaying !== 'true') {
    isPlaying = false;
    updateSettingsMusicBtn();
  }
  setInterval(function () {
    if (isPlaying && bgMusic) {
      localStorage.setItem('musicTime', bgMusic.currentTime);
      updateMusicTime();
    }
    updateTimeDisplay();
  }, 1000);
  updateTimeDisplay();
}
function updateTimeDisplay() {
  var clockTimeEl = document.getElementById('clockTime');
  if (!clockTimeEl) return;
  var now = new Date();
  var hours = now.getHours().toString().padStart(2, '0');
  var minutes = now.getMinutes().toString().padStart(2, '0');
  var seconds = now.getSeconds().toString().padStart(2, '0');
  clockTimeEl.textContent = "".concat(hours, ":").concat(minutes, ":").concat(seconds);
}
function formatMusicTime(seconds) {
  var mins = Math.floor(seconds / 60);
  var secs = Math.floor(seconds % 60);
  return "".concat(mins.toString().padStart(2, '0'), ":").concat(secs.toString().padStart(2, '0'));
}
function updateMusicTime() {
  if (!bgMusic) return;
  var musicCurrentTimeEl = document.getElementById('musicCurrentTime');
  var musicTotalTimeEl = document.getElementById('musicTotalTime');
  if (musicCurrentTimeEl) {
    musicCurrentTimeEl.textContent = formatMusicTime(bgMusic.currentTime);
  }
  if (musicTotalTimeEl && !isNaN(bgMusic.duration)) {
    musicTotalTimeEl.textContent = formatMusicTime(bgMusic.duration);
  }
}
function toggleMusic() {
  if (!bgMusic) return;
  var playBtn = document.getElementById('playBtn');
  if (playBtn) {
    playBtn.classList.remove('clicked');
    void playBtn.offsetWidth;
    playBtn.classList.add('clicked');
    setTimeout(function () {
      return playBtn.classList.remove('clicked');
    }, 300);
  }
  if (!bgMusic.paused) {
    bgMusic.pause();
    isPlaying = false;
    localStorage.setItem('isPlaying', 'false');
    localStorage.setItem('musicUserPaused', 'true');
    stopVisualizer();
    updateSettingsMusicBtn();
    updatePlayButton();
  } else {
    isPlaying = true;
    localStorage.setItem('isPlaying', 'true');
    localStorage.setItem('musicUserPaused', 'false');
    bgMusic.play()["catch"](function () {
      isPlaying = false;
      localStorage.setItem('isPlaying', 'false');
      updateSettingsMusicBtn();
      updatePlayButton();
    });
    updateSettingsMusicBtn();
    updatePlayButton();
  }
}
function updatePlayButton() {
  var playBtn = document.getElementById('playBtn');
  if (!playBtn) return;
  if (isPlaying) {
    playBtn.innerHTML = "\n            <svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                <rect x=\"6\" y=\"4\" width=\"4\" height=\"16\"></rect>\n                <rect x=\"14\" y=\"4\" width=\"4\" height=\"16\"></rect>\n            </svg>\n        ";
  } else {
    playBtn.innerHTML = "\n            <svg width=\"18\" height=\"18\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                <polygon points=\"5 3 19 12 5 21 5 3\"></polygon>\n            </svg>\n        ";
  }
}
function updateMusicTitle() {
  var titleEl = document.getElementById('musicTitle');
  if (!titleEl) return;
  if (currentBGM === 0) {
    var customName = localStorage.getItem('customMusicName');
    titleEl.textContent = customName || '自定义音乐';
  } else {
    titleEl.textContent = "\u97F3\u4E50 ".concat(currentBGM);
  }
}
function updateSettingsMusicBtn() {
  var settingsMusicBtn = document.getElementById('settingsMusicBtn');
  if (!settingsMusicBtn) return;
  if (isPlaying) {
    settingsMusicBtn.innerHTML = "\n            <svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                <rect x=\"6\" y=\"4\" width=\"4\" height=\"16\"></rect>\n                <rect x=\"14\" y=\"4\" width=\"4\" height=\"16\"></rect>\n            </svg>\n            \u6682\u505C\n        ";
  } else {
    settingsMusicBtn.innerHTML = "\n            <svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\">\n                <polygon points=\"5 3 19 12 5 21 5 3\"></polygon>\n            </svg>\n            \u64AD\u653E\n        ";
  }
}
function switchBGM(bgmNumber) {
  if (bgmNumber < 1 || bgmNumber > bgmList.length) return;
  currentBGM = bgmNumber;
  localStorage.setItem('currentBGM', currentBGM);
  if (bgMusic) {
    var wasPlaying = isPlaying;
    bgMusic.src = bgmList[currentBGM - 1];
    if (wasPlaying) {
      bgMusic.play().then(function () {
        isPlaying = true;
        updateMusicTitle();
        updateSettingsMusicBtn();
        updatePlayButton();
      })["catch"](function () {
        isPlaying = false;
        updateMusicTitle();
        updateSettingsMusicBtn();
        updatePlayButton();
      });
    }
  }
  updateBGMUI();
  updateMusicTitle();
  updateMusicTime();
}
function updateBGMUI() {
  var bgmItems = document.querySelectorAll('.bgm-item');
  bgmItems.forEach(function (item) {
    item.classList.remove('active');
    if (parseInt(item.dataset.bgm) === currentBGM) {
      item.classList.add('active');
    }
  });
}
function handleCustomMusic(input) {
  var file = input.files[0];
  if (!file) return;
  if (customMusicUrl) {
    URL.revokeObjectURL(customMusicUrl);
  }
  customMusicUrl = URL.createObjectURL(file);
  var customMusicName = document.getElementById('customMusicName');
  if (customMusicName) {
    customMusicName.textContent = file.name;
  }
  localStorage.setItem('customMusicName', file.name);
  currentBGM = 0;
  localStorage.setItem('currentBGM', '0');
  if (bgMusic) {
    var wasPlaying = isPlaying;
    bgMusic.src = customMusicUrl;
    if (wasPlaying) {
      bgMusic.play().then(function () {
        isPlaying = true;
        updateSettingsMusicBtn();
        updatePlayButton();
      })["catch"](function () {
        isPlaying = false;
        updateSettingsMusicBtn();
        updatePlayButton();
      });
    }
  }
  updateBGMUI();
  updateMusicTitle();
  updateMusicTime();
}
function initVisualizer() {
  visualizerCanvas = document.getElementById('visualizer');
  if (!visualizerCanvas) return;
  visualizerCtx = visualizerCanvas.getContext('2d');
  visualizerCanvas.width = 50;
  visualizerCanvas.height = 50;
}
function startVisualizer() {
  if (!bgMusic || !visualizerCanvas) return;
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioContext.state === 'suspended') {
    audioContext.resume();
  }
  if (!analyser) {
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 64;
    var source = audioContext.createMediaElementSource(bgMusic);
    source.connect(analyser);
    analyser.connect(audioContext.destination);
  }
  visualizerCanvas.classList.add('active');
  drawVisualizer();
}
function stopVisualizer() {
  if (animationId) {
    cancelAnimationFrame(animationId);
    animationId = null;
  }
  if (visualizerCanvas) {
    visualizerCanvas.classList.remove('active');
    visualizerCtx.clearRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);
  }
}
function drawVisualizer() {
  if (!analyser || !visualizerCtx || !isPlaying) return;
  var bufferLength = analyser.frequencyBinCount;
  var dataArray = new Uint8Array(bufferLength);
  analyser.getByteFrequencyData(dataArray);
  var centerX = visualizerCanvas.width / 2;
  var centerY = visualizerCanvas.height / 2;
  var baseRadius = 10;
  var maxRadius = 22;
  visualizerCtx.clearRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);
  var barCount = 24;
  var step = Math.floor(bufferLength / barCount);
  for (var i = 0; i < barCount; i++) {
    var dataIndex = i * step;
    var value = dataArray[dataIndex] / 255;
    var barHeight = value * (maxRadius - baseRadius);
    var angle = i / barCount * Math.PI * 2 - Math.PI / 2;
    var innerX = centerX + Math.cos(angle) * baseRadius;
    var innerY = centerY + Math.sin(angle) * baseRadius;
    var outerX = centerX + Math.cos(angle) * (baseRadius + barHeight);
    var outerY = centerY + Math.sin(angle) * (baseRadius + barHeight);
    var gradient = visualizerCtx.createLinearGradient(innerX, innerY, outerX, outerY);
    if (currentTheme === 'dark') {
      gradient.addColorStop(0, 'rgba(122, 184, 122, 0.3)');
      gradient.addColorStop(1, 'rgba(122, 184, 122, 0.9)');
    } else {
      gradient.addColorStop(0, 'rgba(90, 143, 90, 0.3)');
      gradient.addColorStop(1, 'rgba(90, 143, 90, 0.9)');
    }
    visualizerCtx.strokeStyle = gradient;
    visualizerCtx.lineWidth = 3;
    visualizerCtx.lineCap = 'round';
    visualizerCtx.beginPath();
    visualizerCtx.moveTo(innerX, innerY);
    visualizerCtx.lineTo(outerX, outerY);
    visualizerCtx.stroke();
  }
  visualizerCtx.beginPath();
  visualizerCtx.arc(centerX, centerY, baseRadius - 2, 0, Math.PI * 2);
  if (currentTheme === 'dark') {
    visualizerCtx.fillStyle = 'rgba(122, 184, 122, 0.6)';
  } else {
    visualizerCtx.fillStyle = 'rgba(90, 143, 90, 0.6)';
  }
  visualizerCtx.fill();
  animationId = requestAnimationFrame(drawVisualizer);
}
function switchTheme(theme) {
  currentTheme = theme;
  localStorage.setItem('currentTheme', currentTheme);
  applyTheme(theme);
  updateThemeUI();
}
function applyTheme(theme) {
  if (theme === 'dark') {
    document.body.classList.add('dark-theme');
  } else {
    document.body.classList.remove('dark-theme');
  }
}
function updateThemeUI() {
  var themeBtns = document.querySelectorAll('.theme-btn');
  themeBtns.forEach(function (btn) {
    btn.classList.remove('active');
    if (btn.dataset.theme === currentTheme) {
      btn.classList.add('active');
    }
  });
}
function toggleSettings() {
  var settingsPanel = document.getElementById('settingsPanel');
  var settingsBtn = document.getElementById('settingsBtn');
  if (settingsPanel) {
    settingsPanel.classList.toggle('active');
    settingsBtn.classList.toggle('active');
    updateSettingsMusicBtn();
  }
}
function playMusicOnClick(e) {
  // 点中控制按钮时跳过，避免与 toggleMusic 冲突
  var t = e && e.target;
  if (t && t.closest && t.closest('.control-btn')) return;
  if (localStorage.getItem('musicUserPaused') === 'true') return;
  if (!isPlaying && bgMusic) {
    bgMusic.play().then(function () {
      isPlaying = true;
      updateMusicTitle();
      updateSettingsMusicBtn();
      updatePlayButton();
    })["catch"](function () {});
  }
}
document.addEventListener('DOMContentLoaded', function () {
  createStars();
  initMusic();
  document.addEventListener('click', playMusicOnClick, {
    once: false
  });
  function persistMusicState() {
    if (!bgMusic) return;
    localStorage.setItem('musicTime', bgMusic.currentTime);
    localStorage.setItem('isPlaying', isPlaying ? 'true' : 'false');
  }
  window.addEventListener('pagehide', persistMusicState);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') persistMusicState();
  });
  var hamburger = document.querySelector('.hamburger');
  var navMenu = document.querySelector('.nav-menu');
  if (hamburger) {
    hamburger.addEventListener('click', function () {
      navMenu.classList.toggle('active');
      hamburger.classList.toggle('active');
    });
  }
  var container = document.querySelector('.container');
  // 角色档案页容器很高且带弹窗，倾斜动画会让弹窗错位，这里禁用
  var noTilt = document.body.getAttribute('data-page') === 'characters';
  if (container && !noTilt) {
    var clamp01 = function clamp01(v) {
      return Math.max(-0.5, Math.min(0.5, v));
    };
    document.addEventListener('mousemove', function (e) {
      // 旋转绕元素中心轴进行，中心点不随 transform 变化；用中心 + 未变换的布局尺寸计算，
      // 避免 getBoundingClientRect 被旋转后的画面反过来影响坐标，导致越转越猛
      var r = container.getBoundingClientRect();
      var w = container.offsetWidth || 1;
      var h = container.offsetHeight || 1;
      var px = e.clientX - (r.left + r.width / 2 - w / 2);
      var py = e.clientY - (r.top + r.height / 2 - h / 2);
      if (px < 0 || px > w || py < 0 || py > h) {
        container.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg)';
        return;
      }
      var x = clamp01(px / w - 0.5);
      var y = clamp01(py / h - 0.5);
      container.style.transform = "perspective(1000px) rotateY(".concat(x * 5, "deg) rotateX(").concat(-y * 5, "deg)");
    });
    container.addEventListener('mouseleave', function () {
      this.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg)';
    });
  }
  var navLinks = document.querySelectorAll('.nav-menu li a');
  navLinks.forEach(function (link) {
    link.addEventListener('click', function () {
      navMenu.classList.remove('active');
      hamburger.classList.remove('active');
    });
  });
  document.addEventListener('click', function (e) {
    var settingsPanel = document.getElementById('settingsPanel');
    var settingsBtn = document.getElementById('settingsBtn');
    if (settingsPanel && settingsBtn && !settingsPanel.contains(e.target) && !settingsBtn.contains(e.target) && settingsPanel.classList.contains('active')) {
      toggleSettings();
    }
  });
  window.addEventListener('beforeunload', function () {
    if (bgMusic) {
      localStorage.setItem('musicTime', bgMusic.currentTime);
      localStorage.setItem('isPlaying', isPlaying ? 'true' : 'false');
    }
  });
  initDraggable();
});
function initDraggable() {
  var player = document.getElementById('musicPlayer');
  if (!player) return;

  // 用 Pointer Events 统一鼠标/触摸，拖动期间只改 transform，避免手机端掉帧
  var isDragging = false;
  var activePointerId = null;
  var startX = 0,
    startY = 0;
  var initialLeft = 0,
    initialTop = 0;
  var finalLeft = 0,
    finalTop = 0;
  var clamp = function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
  };
  player.addEventListener('pointerdown', function (e) {
    if (e.target.closest('.control-btn')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    isDragging = true;
    activePointerId = e.pointerId;
    var rect = player.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    initialLeft = rect.left;
    initialTop = rect.top;
    finalLeft = initialLeft;
    finalTop = initialTop;

    // 先把当前位置固定成 left/top，后续位移全部交给 GPU 合成
    player.style.left = initialLeft + 'px';
    player.style.top = initialTop + 'px';
    player.style.bottom = 'auto';
    player.style.transform = 'translate3d(0, 0, 0)';
    player.classList.add('dragging');
    try {
      player.setPointerCapture(e.pointerId);
    } catch (err) {}
    e.preventDefault();
  });
  var onPointerMove = function onPointerMove(e) {
    if (!isDragging || e.pointerId !== activePointerId) return;
    var deltaX = e.clientX - startX;
    var deltaY = e.clientY - startY;
    var maxLeft = window.innerWidth - player.offsetWidth;
    var maxTop = window.innerHeight - player.offsetHeight;
    finalLeft = clamp(initialLeft + deltaX, 0, Math.max(0, maxLeft));
    finalTop = clamp(initialTop + deltaY, 0, Math.max(0, maxTop));
    player.style.transform = "translate3d(".concat(finalLeft - initialLeft, "px, ").concat(finalTop - initialTop, "px, 0)");
  };
  var endDrag = function endDrag(e) {
    if (!isDragging) return;
    if (e && e.pointerId !== activePointerId) return;
    isDragging = false;

    // 松手后把位移落到 left/top，恢复常规定位
    player.style.left = finalLeft + 'px';
    player.style.top = finalTop + 'px';
    player.style.transform = 'none';
    player.classList.remove('dragging');
    try {
      player.releasePointerCapture(activePointerId);
    } catch (err) {}
    activePointerId = null;
  };
  player.addEventListener('pointermove', onPointerMove);
  player.addEventListener('pointerup', endDrag);
  player.addEventListener('pointercancel', endDrag);
  player.addEventListener('lostpointercapture', endDrag);
}

// ===== 全站公告弹窗：后台发布后，任何页面实时弹窗同步 =====
(function loadAnnounce() {
  if (window.__LXH_ANNOUNCE_LOADED__) return;
  var self = document.currentScript;
  var base = '/xiaoheiwo/';
  if (self && self.src) {
    var m = self.src.match(/^(.*\/)script\.js(\?.*)?$/);
    if (m) base = m[1];
  }
  var s = document.createElement('script');
  s.src = base + 'announce.js?v=20261212a';
  s.async = true;
  (document.head || document.documentElement).appendChild(s);
})();