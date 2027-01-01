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
var bgmList = ['music/bgm1.mp3', 'music/bgm2.mp3', 'music/bgm3.mp3', 'music/bgm4.mp3', 'music/bgm5.mp3', 'music/bgm6.mp3', 'music/bgm7.mp3', 'music/bgm8.mp3'];
function initMusic() {
  bgMusic = document.getElementById('bgMusic');
  if (!bgMusic) return;
  var savedBGM = localStorage.getItem('currentBGM');
  var savedTheme = localStorage.getItem('currentTheme');
  var savedPlaying = localStorage.getItem('isPlaying');
  var savedTime = localStorage.getItem('musicTime');
  if (savedBGM) {
    currentBGM = parseInt(savedBGM);
  }
  if (savedTheme) {
    currentTheme = savedTheme;
    applyTheme(currentTheme);
  }
  bgMusic.src = bgmList[currentBGM - 1];
  bgMusic.volume = 0.3;
  if (savedTime) {
    bgMusic.currentTime = parseFloat(savedTime);
  }
  updateBGMUI();
  updateThemeUI();
  if (savedPlaying === 'true') {
    var playPromise = bgMusic.play();
    if (playPromise !== undefined) {
      playPromise.then(function () {
        isPlaying = true;
        updateSettingsMusicBtn();
      })["catch"](function () {
        isPlaying = false;
        updateSettingsMusicBtn();
      });
    }
  } else {
    isPlaying = false;
    updateSettingsMusicBtn();
  }
  setInterval(function () {
    if (isPlaying && bgMusic) {
      localStorage.setItem('musicTime', bgMusic.currentTime);
    }
  }, 1000);
}
function toggleMusic() {
  if (!bgMusic) return;
  if (isPlaying) {
    bgMusic.pause();
    isPlaying = false;
    localStorage.setItem('isPlaying', 'false');
  } else {
    bgMusic.play();
    isPlaying = true;
    localStorage.setItem('isPlaying', 'true');
  }
  updateSettingsMusicBtn();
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
  if (bgmNumber < 1 || bgmNumber > 8) return;
  currentBGM = bgmNumber;
  localStorage.setItem('currentBGM', currentBGM);
  if (bgMusic) {
    var wasPlaying = isPlaying;
    bgMusic.src = bgmList[currentBGM - 1];
    if (wasPlaying) {
      bgMusic.play().then(function () {
        isPlaying = true;
        updateMusicButton();
        updateSettingsMusicBtn();
      })["catch"](function () {});
    }
  }
  updateBGMUI();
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
function playMusicOnClick() {
  if (!isPlaying && bgMusic) {
    bgMusic.play().then(function () {
      isPlaying = true;
      updateMusicButton();
      updateSettingsMusicBtn();
    })["catch"](function () {});
  }
}
document.addEventListener('DOMContentLoaded', function () {
  createStars();
  initMusic();
  document.addEventListener('click', playMusicOnClick, {
    once: false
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
  if (container) {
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
});