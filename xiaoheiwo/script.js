function createStars() {
    const starsContainer = document.getElementById('stars');
    if (!starsContainer) return;
    const numberOfStars = 100;

    for (let i = 0; i < numberOfStars; i++) {
        const star = document.createElement('div');
        star.className = 'star';
        star.style.left = Math.random() * 100 + '%';
        star.style.top = Math.random() * 100 + '%';
        star.style.animationDelay = Math.random() * 2 + 's';
        star.style.animationDuration = (Math.random() * 2 + 1) + 's';
        starsContainer.appendChild(star);
    }
}

let bgMusic = null;
let isPlaying = false;
let currentBGM = 1;
let currentTheme = 'light';
let customMusicUrl = null;
let audioContext = null;
let analyser = null;
let visualizerCanvas = null;
let visualizerCtx = null;
let animationId = null;

const bgmList = [
    '/xiaoheiwo/music/bgm1.mp3',
    '/xiaoheiwo/music/bgm2.mp3',
    '/xiaoheiwo/music/bgm3.mp3',
    '/xiaoheiwo/music/bgm4.mp3',
    '/xiaoheiwo/music/bgm5.mp3',
    '/xiaoheiwo/music/bgm6.mp3',
    '/xiaoheiwo/music/bgm7.mp3',
    '/xiaoheiwo/music/bgm8.mp3',
    '/xiaoheiwo/music/bgm9.mp3',
    '/xiaoheiwo/music/bgm10.mp3'
];

function initMusic() {
    bgMusic = document.getElementById('bgMusic');
    if (!bgMusic) return;
    
    const savedBGM = localStorage.getItem('currentBGM');
    const savedTheme = localStorage.getItem('currentTheme');
    const savedPlaying = localStorage.getItem('isPlaying');
    const savedTime = localStorage.getItem('musicTime');
    const savedCustomName = localStorage.getItem('customMusicName');
    
    if (savedBGM) {
        // 校验范围：localStorage 中可能残留旧版本越界值，直接用于 bgmList[currentBGM-1] 会得到 undefined
        const parsedBGM = parseInt(savedBGM, 10);
        if (!isNaN(parsedBGM) && parsedBGM >= 0 && parsedBGM <= bgmList.length) {
            currentBGM = parsedBGM;
        }
    }
    if (savedTheme) {
        currentTheme = savedTheme;
        applyTheme(currentTheme);
    }
    
    if (currentBGM === 0) {
        const customMusicName = document.getElementById('customMusicName');
        if (customMusicName && savedCustomName) {
            customMusicName.textContent = savedCustomName;
        }
    } else {
        bgMusic.src = bgmList[currentBGM - 1];
    }
    bgMusic.volume = 0.3;

    const pendingTime = savedTime ? parseFloat(savedTime) : 0;

    function seekToSavedTime() {
        if (!pendingTime || !isFinite(pendingTime) || pendingTime < 0.3) return;
        const duration = bgMusic.duration;
        if (isFinite(duration) && pendingTime >= duration - 1.5) return;
        try {
            bgMusic.currentTime = pendingTime;
        } catch (e) {}
    }

    function startSavedPlayback() {
        if (savedPlaying !== 'true') return;
        const playPromise = bgMusic.play();

        if (playPromise !== undefined) {
            playPromise.then(() => {
                isPlaying = true;
                updateSettingsMusicBtn();
                updatePlayButton();
            }).catch(() => {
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
        }, { once: true });
    }

    if (savedPlaying !== 'true') {
        isPlaying = false;
        updateSettingsMusicBtn();
    }
    
    setInterval(() => {
        if (isPlaying && bgMusic) {
            localStorage.setItem('musicTime', bgMusic.currentTime);
            updateMusicTime();
        }
        updateTimeDisplay();
    }, 1000);
    
    updateTimeDisplay();
}

function updateTimeDisplay() {
    const clockTimeEl = document.getElementById('clockTime');
    if (!clockTimeEl) return;
    
    const now = new Date();
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    const seconds = now.getSeconds().toString().padStart(2, '0');
    clockTimeEl.textContent = `${hours}:${minutes}:${seconds}`;
}

function formatMusicTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function updateMusicTime() {
    if (!bgMusic) return;
    
    const musicCurrentTimeEl = document.getElementById('musicCurrentTime');
    const musicTotalTimeEl = document.getElementById('musicTotalTime');
    
    if (musicCurrentTimeEl) {
        musicCurrentTimeEl.textContent = formatMusicTime(bgMusic.currentTime);
    }
    
    if (musicTotalTimeEl && !isNaN(bgMusic.duration)) {
        musicTotalTimeEl.textContent = formatMusicTime(bgMusic.duration);
    }
}

function toggleMusic() {
    if (!bgMusic) return;
    
    const playBtn = document.getElementById('playBtn');
    if (playBtn) {
        playBtn.classList.remove('clicked');
        void playBtn.offsetWidth;
        playBtn.classList.add('clicked');
        setTimeout(() => playBtn.classList.remove('clicked'), 300);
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
        bgMusic.play().catch(() => {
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
    const playBtn = document.getElementById('playBtn');
    if (!playBtn) return;
    
    if (isPlaying) {
        playBtn.innerHTML = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="6" y="4" width="4" height="16"></rect>
                <rect x="14" y="4" width="4" height="16"></rect>
            </svg>
        `;
    } else {
        playBtn.innerHTML = `
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
        `;
    }
}

function updateMusicTitle() {
    const titleEl = document.getElementById('musicTitle');
    if (!titleEl) return;
    
    if (currentBGM === 0) {
        const customName = localStorage.getItem('customMusicName');
        titleEl.textContent = customName || '自定义音乐';
    } else {
        titleEl.textContent = `音乐 ${currentBGM}`;
    }
}

function updateSettingsMusicBtn() {
    const settingsMusicBtn = document.getElementById('settingsMusicBtn');
    if (!settingsMusicBtn) return;
    
    if (isPlaying) {
        settingsMusicBtn.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <rect x="6" y="4" width="4" height="16"></rect>
                <rect x="14" y="4" width="4" height="16"></rect>
            </svg>
            暂停
        `;
    } else {
        settingsMusicBtn.innerHTML = `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polygon points="5 3 19 12 5 21 5 3"></polygon>
            </svg>
            播放
        `;
    }
}

function switchBGM(bgmNumber) {
    if (bgmNumber < 1 || bgmNumber > bgmList.length) return;
    
    currentBGM = bgmNumber;
    localStorage.setItem('currentBGM', currentBGM);
    
    if (bgMusic) {
        const wasPlaying = isPlaying;
        bgMusic.src = bgmList[currentBGM - 1];
        
        if (wasPlaying) {
            bgMusic.play().then(() => {
                isPlaying = true;
                updateMusicTitle();
                updateSettingsMusicBtn();
                updatePlayButton();
            }).catch(() => {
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
    const bgmItems = document.querySelectorAll('.bgm-item');
    bgmItems.forEach(item => {
        item.classList.remove('active');
        if (parseInt(item.dataset.bgm) === currentBGM) {
            item.classList.add('active');
        }
    });
}

function handleCustomMusic(input) {
    const file = input.files[0];
    if (!file) return;
    
    if (customMusicUrl) {
        URL.revokeObjectURL(customMusicUrl);
    }
    
    customMusicUrl = URL.createObjectURL(file);
    
    const customMusicName = document.getElementById('customMusicName');
    if (customMusicName) {
        customMusicName.textContent = file.name;
    }
    
    localStorage.setItem('customMusicName', file.name);
    
    currentBGM = 0;
    localStorage.setItem('currentBGM', '0');
    
    if (bgMusic) {
        const wasPlaying = isPlaying;
        bgMusic.src = customMusicUrl;
        
        if (wasPlaying) {
            bgMusic.play().then(() => {
                isPlaying = true;
                updateSettingsMusicBtn();
                updatePlayButton();
            }).catch(() => {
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
        
        const source = audioContext.createMediaElementSource(bgMusic);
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
    
    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);
    analyser.getByteFrequencyData(dataArray);
    
    const centerX = visualizerCanvas.width / 2;
    const centerY = visualizerCanvas.height / 2;
    const baseRadius = 10;
    const maxRadius = 22;
    
    visualizerCtx.clearRect(0, 0, visualizerCanvas.width, visualizerCanvas.height);
    
    const barCount = 24;
    const step = Math.floor(bufferLength / barCount);
    
    for (let i = 0; i < barCount; i++) {
        const dataIndex = i * step;
        const value = dataArray[dataIndex] / 255;
        const barHeight = value * (maxRadius - baseRadius);
        const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
        
        const innerX = centerX + Math.cos(angle) * baseRadius;
        const innerY = centerY + Math.sin(angle) * baseRadius;
        const outerX = centerX + Math.cos(angle) * (baseRadius + barHeight);
        const outerY = centerY + Math.sin(angle) * (baseRadius + barHeight);
        
        const gradient = visualizerCtx.createLinearGradient(innerX, innerY, outerX, outerY);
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
    const themeBtns = document.querySelectorAll('.theme-btn');
    themeBtns.forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.theme === currentTheme) {
            btn.classList.add('active');
        }
    });
}

function toggleSettings() {
    const settingsPanel = document.getElementById('settingsPanel');
    const settingsBtn = document.getElementById('settingsBtn');
    
    if (settingsPanel) {
        settingsPanel.classList.toggle('active');
        settingsBtn.classList.toggle('active');
        updateSettingsMusicBtn();
    }
}

function playMusicOnClick(e) {
    // 点中控制按钮时跳过，避免与 toggleMusic 冲突
    const t = e && e.target;
    if (t && t.closest && t.closest('.control-btn')) return;
    if (localStorage.getItem('musicUserPaused') === 'true') return;
    if (!isPlaying && bgMusic) {
        bgMusic.play().then(() => {
            isPlaying = true;
            updateMusicTitle();
            updateSettingsMusicBtn();
            updatePlayButton();
        }).catch(() => {});
    }
}

document.addEventListener('DOMContentLoaded', function() {
    createStars();
    initMusic();
    
    document.addEventListener('click', playMusicOnClick, { once: false });

    function persistMusicState() {
        if (!bgMusic) return;
        localStorage.setItem('musicTime', bgMusic.currentTime);
        localStorage.setItem('isPlaying', isPlaying ? 'true' : 'false');
    }
    window.addEventListener('pagehide', persistMusicState);
    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'hidden') persistMusicState();
    });
    
    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('.nav-menu');
    
    if (hamburger) {
        hamburger.addEventListener('click', function() {
            navMenu.classList.toggle('active');
            hamburger.classList.toggle('active');
        });
    }

    const container = document.querySelector('.container');
    // 角色档案页容器很高且带弹窗，倾斜动画会让弹窗错位，这里禁用
    const noTilt = document.body.getAttribute('data-page') === 'characters';
    if (container && !noTilt) {
        const clamp01 = function (v) { return Math.max(-0.5, Math.min(0.5, v)); };
        document.addEventListener('mousemove', function(e) {
            // 旋转绕元素中心轴进行，中心点不随 transform 变化；用中心 + 未变换的布局尺寸计算，
            // 避免 getBoundingClientRect 被旋转后的画面反过来影响坐标，导致越转越猛
            const r = container.getBoundingClientRect();
            const w = container.offsetWidth || 1;
            const h = container.offsetHeight || 1;
            const px = e.clientX - (r.left + r.width / 2 - w / 2);
            const py = e.clientY - (r.top + r.height / 2 - h / 2);
            if (px < 0 || px > w || py < 0 || py > h) {
                container.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg)';
                return;
            }
            const x = clamp01(px / w - 0.5);
            const y = clamp01(py / h - 0.5);
            container.style.transform = `perspective(1000px) rotateY(${x * 5}deg) rotateX(${-y * 5}deg)`;
        });

        container.addEventListener('mouseleave', function() {
            this.style.transform = 'perspective(1000px) rotateY(0deg) rotateX(0deg)';
        });
    }

    const navLinks = document.querySelectorAll('.nav-menu li a');
    navLinks.forEach(link => {
        link.addEventListener('click', function() {
            navMenu.classList.remove('active');
            hamburger.classList.remove('active');
        });
    });
    
    document.addEventListener('click', function(e) {
        const settingsPanel = document.getElementById('settingsPanel');
        const settingsBtn = document.getElementById('settingsBtn');
        
        if (settingsPanel && settingsBtn && 
            !settingsPanel.contains(e.target) && 
            !settingsBtn.contains(e.target) && 
            settingsPanel.classList.contains('active')) {
            toggleSettings();
        }
    });
    
    window.addEventListener('beforeunload', function() {
        if (bgMusic) {
            localStorage.setItem('musicTime', bgMusic.currentTime);
            localStorage.setItem('isPlaying', isPlaying ? 'true' : 'false');
        }
    });
    
    initDraggable();
});

function initDraggable() {
    const player = document.getElementById('musicPlayer');
    if (!player) return;

    // 用 Pointer Events 统一鼠标/触摸，拖动期间只改 transform，避免手机端掉帧
    let isDragging = false;
    let activePointerId = null;
    let startX = 0, startY = 0;
    let initialLeft = 0, initialTop = 0;
    let finalLeft = 0, finalTop = 0;

    const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

    player.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.control-btn')) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        isDragging = true;
        activePointerId = e.pointerId;
        const rect = player.getBoundingClientRect();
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

        try { player.setPointerCapture(e.pointerId); } catch (err) {}
        e.preventDefault();
    });

    const onPointerMove = (e) => {
        if (!isDragging || e.pointerId !== activePointerId) return;

        const deltaX = e.clientX - startX;
        const deltaY = e.clientY - startY;
        const maxLeft = window.innerWidth - player.offsetWidth;
        const maxTop = window.innerHeight - player.offsetHeight;

        finalLeft = clamp(initialLeft + deltaX, 0, Math.max(0, maxLeft));
        finalTop = clamp(initialTop + deltaY, 0, Math.max(0, maxTop));

        player.style.transform = `translate3d(${finalLeft - initialLeft}px, ${finalTop - initialTop}px, 0)`;
    };

    const endDrag = (e) => {
        if (!isDragging) return;
        if (e && e.pointerId !== activePointerId) return;
        isDragging = false;

        // 松手后把位移落到 left/top，恢复常规定位
        player.style.left = finalLeft + 'px';
        player.style.top = finalTop + 'px';
        player.style.transform = 'none';
        player.classList.remove('dragging');
        try { player.releasePointerCapture(activePointerId); } catch (err) {}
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
    const self = document.currentScript;
    let base = '/xiaoheiwo/';
    if (self && self.src) {
        const m = self.src.match(/^(.*\/)script\.js(\?.*)?$/);
        if (m) base = m[1];
    }
    const s = document.createElement('script');
    s.src = base + 'announce.js?v=20261212a';
    s.async = true;
    (document.head || document.documentElement).appendChild(s);
})();
