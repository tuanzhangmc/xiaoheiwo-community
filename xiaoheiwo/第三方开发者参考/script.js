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

const bgmList = [
    'music/bgm1.mp3',
    'music/bgm2.mp3',
    'music/bgm3.mp3',
    'music/bgm4.mp3',
    'music/bgm5.mp3',
    'music/bgm6.mp3',
    'music/bgm7.mp3',
    'music/bgm8.mp3'
];

function initMusic() {
    bgMusic = document.getElementById('bgMusic');
    if (!bgMusic) return;
    
    const savedBGM = localStorage.getItem('currentBGM');
    const savedTheme = localStorage.getItem('currentTheme');
    const savedPlaying = localStorage.getItem('isPlaying');
    const savedTime = localStorage.getItem('musicTime');
    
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
        const playPromise = bgMusic.play();
        
        if (playPromise !== undefined) {
            playPromise.then(() => {
                isPlaying = true;
                updateSettingsMusicBtn();
            }).catch(() => {
                isPlaying = false;
                updateSettingsMusicBtn();
            });
        }
    } else {
        isPlaying = false;
        updateSettingsMusicBtn();
    }
    
    setInterval(() => {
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
    if (bgmNumber < 1 || bgmNumber > 8) return;
    
    currentBGM = bgmNumber;
    localStorage.setItem('currentBGM', currentBGM);
    
    if (bgMusic) {
        const wasPlaying = isPlaying;
        bgMusic.src = bgmList[currentBGM - 1];
        
        if (wasPlaying) {
            bgMusic.play().then(() => {
                isPlaying = true;
                updateMusicButton();
                updateSettingsMusicBtn();
            }).catch(() => {});
        }
    }
    
    updateBGMUI();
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

function playMusicOnClick() {
    if (!isPlaying && bgMusic) {
        bgMusic.play().then(() => {
            isPlaying = true;
            updateMusicButton();
            updateSettingsMusicBtn();
        }).catch(() => {});
    }
}

document.addEventListener('DOMContentLoaded', function() {
    createStars();
    initMusic();
    
    document.addEventListener('click', playMusicOnClick, { once: false });
    
    const hamburger = document.querySelector('.hamburger');
    const navMenu = document.querySelector('.nav-menu');
    
    if (hamburger) {
        hamburger.addEventListener('click', function() {
            navMenu.classList.toggle('active');
            hamburger.classList.toggle('active');
        });
    }

    const container = document.querySelector('.container');
    if (container) {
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
});
