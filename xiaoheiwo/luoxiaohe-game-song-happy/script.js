// 环境判断（移动端、微信）
const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth <= 768;
const isWeixin = /MicroMessenger/i.test(navigator.userAgent);

// 页面元素
const yesButton = document.getElementById("yes");
const noButton = document.getElementById("no");
const questionText = document.getElementById("question");
const typewriterText = document.getElementById("typewriterText");
const mainImage = document.getElementById("mainImage");
const container = document.querySelector('.container');
const body = document.body;
const overlay = document.getElementById('overlay');
const hamburgerBtn = document.getElementById('hamburgerBtn');
const functionMenu = document.getElementById('functionMenu');

// 屏蔽右键菜单
document.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    return false;
});

// 汉堡菜单开关
hamburgerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.toggle('active');
    functionMenu.classList.toggle('show');
    document.getElementById('weatherPanel').classList.remove('show');
});

// 点击空白处收起菜单
document.addEventListener('click', (e) => {
    if (!e.target.closest('.hamburger-btn') && !e.target.closest('.function-menu') && !e.target.closest('.weather-panel')) {
        hamburgerBtn.classList.remove('active');
        functionMenu.classList.remove('show');
        document.getElementById('weatherPanel').classList.remove('show');
    }
});

// 背景音乐与可视化
let backgroundMusic;
let isMusicPlaying = false;
let audioInitialized = false;
let audioContext;
let analyser;
let dataArray;
let audioSource;

function createAudio() {
    const audio = new Audio('sounds/1.mp3');
    audio.loop = true;
    audio.volume = 0.2;
    audio.preload = 'auto';
    return audio;
}

function initAudioContext() {
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (!analyser) {
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 64;
        const bufferLength = analyser.frequencyBinCount;
        dataArray = new Uint8Array(bufferLength);
    }
}

function connectAudioToAnalyser() {
    if (backgroundMusic && audioContext && analyser) {
        if (audioSource) {
            audioSource.disconnect();
        }
        audioSource = audioContext.createMediaElementSource(backgroundMusic);
        audioSource.connect(analyser);
        analyser.connect(audioContext.destination);
    }
}

async function tryPlayAudio(force = false) {
    if (!backgroundMusic) {
        backgroundMusic = createAudio();
    }
    if (isMusicPlaying && !force) return true;
    try {
        initAudioContext();
        connectAudioToAnalyser();
        await backgroundMusic.play();
        isMusicPlaying = true;
        audioInitialized = true;
        updateMusicIcon();
        startVisualizer();
        return true;
    } catch (error) {
        return false;
    }
}

function updateMusicIcon() {
    const icon = document.querySelector('#musicToggle i');
    if (icon) {
        icon.className = isMusicPlaying ? 'fas fa-music' : 'fas fa-volume-mute';
    }
}

// 首次交互才启动音乐（浏览器自动播放限制）
document.addEventListener('click', async (e) => {
    // 点按钮不算，其余交互才触发
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
    
    if (!audioInitialized && !isMusicPlaying) {
        await tryPlayAudio();
    }
}, { once: false });

// 打字机效果
let typewriterQueue = [];
let isTyping = false;

function typeWriter(text, speed = 100) {
    return new Promise((resolve) => {
        typewriterQueue.push({ text, speed, resolve });
        if (!isTyping) {
            processTypeQueue();
        }
    });
}

function processTypeQueue() {
    if (typewriterQueue.length === 0) {
        isTyping = false;
        return;
    }
    isTyping = true;
    const { text, speed, resolve } = typewriterQueue.shift();
    typewriterText.textContent = '';
    let i = 0;
    const typeInterval = setInterval(() => {
        if (i < text.length) {
            typewriterText.textContent += text.charAt(i);
            i++;
        } else {
            clearInterval(typeInterval);
            resolve();
            processTypeQueue();
        }
    }, speed);
}

setTimeout(() => {
    typeWriter("我们可以做朋友吗？(◍•ᴗ•◍)♡", 80);
}, 1000);

let clickCount = 0;

const noTexts = [
    "那...陪我看云朵飘好不好？",
    "我带了爆米花哦~要尝尝吗？",
    "我们去吃肯德基吧！go go go~",
    "摸摸我的头就不难过啦~",
    "呜...真的不要理我吗QAQ",
    "我会讲超好听的睡前故事哦~",
    "我唱歌给你听呀～",
    "一起吃披萨吗？我请客～",
    "阿嚏～是你在想我吗？好开心",
    "嗯~还不行吗？哼不理你了！"
];

const expressionImages = [
    "image/1.png", "image/2.png", "image/3.png", "image/4.png",
    "image/5.png", "image/6.png", "image/8.png", "image/9.png",
    "image/10.png", "image/11.png", "image/12.png"
];

// 成就系统
const achievements = {
    firstMeet: { id: 'firstMeet', name: '初次见面', desc: '第一次访问页面', icon: 'handshake', unlocked: false },
    oldFriend: { id: 'oldFriend', name: '老朋友', desc: '访问超过10次', icon: 'smile', unlocked: false },
    persistent: { id: 'persistent', name: '坚持不懈', desc: '被拒绝5次以上', icon: 'meh', unlocked: false },
    heartless: { id: 'heartless', name: '铁石心肠', desc: '被拒绝10次以上', icon: 'sad-tear', unlocked: false },
    fishingPro: { id: 'fishingPro', name: '钓鱼达人', desc: '钓鱼得分超过10分', icon: 'fish', unlocked: false },
    fishingMaster: { id: 'fishingMaster', name: '钓鱼大师', desc: '钓鱼得分超过20分', icon: 'fish', unlocked: false },
    nightOwl: { id: 'nightOwl', name: '夜猫子', desc: '切换到夜间模式', icon: 'moon', unlocked: false },
    socialButterfly: { id: 'socialButterfly', name: '社交达人', desc: '分享页面', icon: 'share-alt', unlocked: false },
    collector: { id: 'collector', name: '成就收藏家', desc: '解锁5个成就', icon: 'trophy', unlocked: false },
    master: { id: 'master', name: '罗小黑大师', desc: '解锁所有成就', icon: 'crown', unlocked: false },
    dexterous: { id: 'dexterous', name: '心灵手巧', desc: '画出心形手势', icon: 'heart', unlocked: false },
    speedster: { id: 'speedster', name: '手速达人', desc: '10秒内点击小黑10次', icon: 'bolt', unlocked: false }
};

let gameStats = {
    visits: 0,
    rejects: 0,
    fishHighScore: 0,
    unlockedAchievements: [],
    lastVisit: null
};

function loadGameData() {
    const saved = localStorage.getItem('luoxiaohei_data');
    if (saved) {
        const data = JSON.parse(saved);
        gameStats = { ...gameStats, ...data };
        if (data.unlockedAchievements) {
            data.unlockedAchievements.forEach(id => {
                if (achievements[id]) achievements[id].unlocked = true;
            });
        }
        return true;
    }
    return false;
}

function saveGameData() {
    gameStats.unlockedAchievements = Object.keys(achievements).filter(k => achievements[k].unlocked);
    localStorage.setItem('luoxiaohei_data', JSON.stringify(gameStats));
}

function unlockAchievement(achievementId) {
    const ach = achievements[achievementId];
    if (!ach || ach.unlocked) return;
    ach.unlocked = true;
    gameStats.unlockedAchievements.push(achievementId);
    saveGameData();
    
    const popup = document.getElementById('achievementPopup');
    document.getElementById('achievementText').textContent = ach.name;
    popup.querySelector('.achievement-icon').textContent = ach.icon;
    popup.classList.add('show');
    setTimeout(() => popup.classList.remove('show'), 3000);
    
    if (gameStats.unlockedAchievements.length >= 5) {
        setTimeout(() => unlockAchievement('collector'), 3500);
    }
    const totalAchievements = Object.keys(achievements).length;
    if (gameStats.unlockedAchievements.length >= totalAchievements - 1 && achievementId !== 'master') {
        setTimeout(() => unlockAchievement('master'), 4000);
    }
}

const hasData = loadGameData();
gameStats.visits++;
gameStats.lastVisit = new Date().toISOString();
saveGameData();

if (gameStats.visits === 1) {
    setTimeout(() => unlockAchievement('firstMeet'), 2000);
} else if (gameStats.visits >= 10) {
    unlockAchievement('oldFriend');
}

if (hasData && gameStats.visits > 1) {
    setTimeout(() => {
        document.getElementById('statVisits').textContent = gameStats.visits;
        document.getElementById('statRejects').textContent = gameStats.rejects;
        document.getElementById('statFish').textContent = gameStats.fishHighScore;
        document.getElementById('statAchievements').textContent = gameStats.unlockedAchievements.length;
        document.getElementById('welcomeBack').classList.add('show');
        overlay.classList.add('show');
    }, 1500);
}

function closeWelcome() {
    document.getElementById('welcomeBack').classList.remove('show');
    overlay.classList.remove('show');
}

// 天气切换
let currentWeather = 'sakura';

document.getElementById('weatherToggle').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('weatherPanel').classList.toggle('show');
});

document.querySelectorAll('.weather-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const weather = btn.dataset.weather;
        setWeather(weather);
        document.querySelectorAll('.weather-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById('weatherPanel').classList.remove('show');
    });
});

function setWeather(weather) {
    currentWeather = weather;
    body.classList.remove('snow-mode', 'autumn-mode', 'star-mode');
    if (weather === 'snow') body.classList.add('snow-mode');
    else if (weather === 'autumn') body.classList.add('autumn-mode');
    else if (weather === 'star') body.classList.add('star-mode');
    initParticles();
}

// 粒子背景
const canvas = document.getElementById('particle-canvas');
const ctx = canvas.getContext('2d');
let particles = [];
let animationId;
let isVisible = true;

function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
}

class Particle {
    constructor() {
        this.reset();
    }
    
    reset() {
        this.x = Math.random() * canvas.width;
        this.y = -10;
        this.size = Math.random() * (isMobile ? 10 : 15) + 5;
        this.speedY = Math.random() * (isMobile ? 1 : 1.5) + 0.5;
        this.speedX = Math.random() * 2 - 1;
        this.rotation = Math.random() * 360;
        this.rotationSpeed = Math.random() * 2 - 1;
        this.opacity = Math.random() * 0.5 + 0.3;
        
        if (currentWeather === 'snow') {
            this.color = '#ffffff';
            this.size = Math.random() * 5 + 3;
        } else if (currentWeather === 'autumn') {
            const colors = ['#ff8c00', '#ff6347', '#daa520', '#cd853f', '#d2691e'];
            this.color = colors[Math.floor(Math.random() * colors.length)];
            this.rotationSpeed = Math.random() * 4 - 2;
        } else if (currentWeather === 'star') {
            this.color = '#ffffff';
            this.size = Math.random() * 3 + 1;
            this.speedY = Math.random() * 0.3 + 0.1;
            this.y = Math.random() * canvas.height;
            this.twinkle = Math.random() * Math.PI;
        } else {
            const colors = ['#ffb6c1', '#ffc0cb', '#ff69b4', '#ffb7c5', '#f8c8dc'];
            this.color = colors[Math.floor(Math.random() * colors.length)];
        }
    }
    
    update() {
        if (currentWeather === 'star') {
            this.twinkle += 0.05;
            this.opacity = 0.3 + Math.sin(this.twinkle) * 0.4;
        } else {
            this.y += this.speedY;
            this.x += this.speedX + Math.sin(this.y * 0.01) * 0.5;
            this.rotation += this.rotationSpeed;
            if (this.y > canvas.height + 10) this.reset();
        }
    }
    
    draw() {
        ctx.save();
        ctx.translate(this.x, this.y);
        ctx.rotate(this.rotation * Math.PI / 180);
        ctx.globalAlpha = this.opacity;
        ctx.fillStyle = this.color;
        
        if (currentWeather === 'snow') {
            ctx.beginPath();
            ctx.arc(0, 0, this.size, 0, Math.PI * 2);
            ctx.fill();
        } else if (currentWeather === 'autumn') {
            ctx.beginPath();
            ctx.ellipse(0, 0, this.size, this.size * 0.6, 0, 0, Math.PI * 2);
            ctx.fill();
        } else if (currentWeather === 'star') {
            ctx.beginPath();
            ctx.arc(0, 0, this.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = this.color;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(-this.size * 2, 0);
            ctx.lineTo(this.size * 2, 0);
            ctx.moveTo(0, -this.size * 2);
            ctx.lineTo(0, this.size * 2);
            ctx.stroke();
        } else {
            if (isMobile) {
                ctx.beginPath();
                ctx.arc(0, 0, this.size * 0.6, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                for (let i = 0; i < 5; i++) {
                    const angle = (i * 72 - 90) * Math.PI / 180;
                    const x = Math.cos(angle) * this.size;
                    const y = Math.sin(angle) * this.size;
                    if (i === 0) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                    const innerAngle = ((i * 72 + 36) - 90) * Math.PI / 180;
                    const innerX = Math.cos(innerAngle) * (this.size * 0.4);
                    const innerY = Math.sin(innerAngle) * (this.size * 0.4);
                    ctx.lineTo(innerX, innerY);
                }
                ctx.closePath();
                ctx.fill();
            }
        }
        ctx.restore();
    }
}

function initParticles() {
    resizeCanvas();
    particles = [];
    const particleCount = isMobile ? 15 : (currentWeather === 'star' ? 50 : 40);
    for (let i = 0; i < particleCount; i++) {
        const p = new Particle();
        if (currentWeather !== 'star') p.y = Math.random() * canvas.height;
        particles.push(p);
    }
}

function animateParticles() {
    if (!isVisible) {
        animationId = requestAnimationFrame(animateParticles);
        return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles.forEach(p => {
        p.update();
        p.draw();
    });
    animationId = requestAnimationFrame(animateParticles);
}

document.addEventListener('visibilitychange', () => {
    isVisible = !document.hidden;
});

initParticles();
animateParticles();

// 鼠标跟随尾巴
const tails = [];
for (let i = 0; i < (isMobile ? 3 : 5); i++) {
    const tail = document.createElement('div');
    tail.className = 'cat-tail';
    tail.style.opacity = 1 - (i * 0.2);
    document.body.appendChild(tail);
    tails.push({ element: tail, x: 0, y: 0 });
}

let pointerX = window.innerWidth / 2;
let pointerY = window.innerHeight / 2;

document.addEventListener('mousemove', (e) => {
    pointerX = e.clientX;
    pointerY = e.clientY;
}, { passive: true });

document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 0) {
        pointerX = e.touches[0].clientX;
        pointerY = e.touches[0].clientY;
    }
}, { passive: true });

function animateTails() {
    tails.forEach((tail) => {
        const ease = isMobile ? 0.1 : 0.15;
        tail.x += (pointerX - tail.x) * ease;
        tail.y += (pointerY - tail.y) * ease;
        tail.element.style.left = tail.x + 'px';
        tail.element.style.top = tail.y + 'px';
    });
    requestAnimationFrame(animateTails);
}
animateTails();

// 点击特效
const clickEmojis = ['💖', '✨', '🌸', '⭐', '🎀', '💕', '🐾', '🍀'];

function createClickEffect(x, y) {
    const effect = document.createElement('div');
    effect.className = 'click-effect';
    effect.textContent = clickEmojis[Math.floor(Math.random() * clickEmojis.length)];
    effect.style.left = x + 'px';
    effect.style.top = y + 'px';
    document.body.appendChild(effect);
    setTimeout(() => effect.remove(), 1000);
    createHeart(x, y);
}

document.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
    createClickEffect(e.clientX, e.clientY);
});

// 钓鱼小游戏
let fishScore = 0;
let fishGameActive = false;
let fishSpawnInterval;
let fishMoveInterval;
let activeFish = [];

document.getElementById('fishingBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    openFishingGame();
});

function openFishingGame() {
    fishScore = 0;
    fishGameActive = true;
    activeFish = [];
    document.getElementById('modalFishScore').textContent = '0';
    document.getElementById('fishingGameModal').classList.add('show');
    overlay.classList.add('show');
    document.getElementById('fishArea').innerHTML = '';
    
    spawnFish();
    fishSpawnInterval = setInterval(spawnFish, 2000);
    fishMoveInterval = setInterval(moveAllFish, 50);
}

function spawnFish() {
    if (!fishGameActive) return;
    if (activeFish.length >= 15) return;
    
    const fishArea = document.getElementById('fishArea');
    const fish = document.createElement('div');
    fish.className = 'fish';
    fish.textContent = ['🐟', '🐠', '🐡','🥮',][Math.floor(Math.random() * 4)];
    
    const maxX = fishArea.offsetWidth - 60;
    const maxY = fishArea.offsetHeight - 60;
    let x = Math.random() * maxX;
    let y = Math.random() * maxY;
    
    fish.style.left = x + 'px';
    fish.style.top = y + 'px';
    
    const speedX = (Math.random() - 0.5) * 4;
    const speedY = (Math.random() - 0.5) * 4;
    
    fish.dataset.speedX = speedX;
    fish.dataset.speedY = speedY;
    fish.dataset.x = x;
    fish.dataset.y = y;
    
    fish.addEventListener('click', (e) => {
        e.stopPropagation();
        catchFish(fish);
    });
    
    fishArea.appendChild(fish);
    activeFish.push(fish);
}

function moveAllFish() {
    if (!fishGameActive) return;
    
    const fishArea = document.getElementById('fishArea');
    const maxX = fishArea.offsetWidth - 50;
    const maxY = fishArea.offsetHeight - 50;
    
    activeFish.forEach((fish, index) => {
        if (!fish.parentNode) {
            activeFish.splice(index, 1);
            return;
        }
        
        let x = parseFloat(fish.dataset.x);
        let y = parseFloat(fish.dataset.y);
        let speedX = parseFloat(fish.dataset.speedX);
        let speedY = parseFloat(fish.dataset.speedY);
        
        x += speedX;
        y += speedY;
        
        if (x <= 0 || x >= maxX) {
            speedX = -speedX;
            fish.dataset.speedX = speedX;
        }
        if (y <= 0 || y >= maxY) {
            speedY = -speedY;
            fish.dataset.speedY = speedY;
        }
        
        x = Math.max(0, Math.min(maxX, x));
        y = Math.max(0, Math.min(maxY, y));
        
        fish.dataset.x = x;
        fish.dataset.y = y;
        fish.style.left = x + 'px';
        fish.style.top = y + 'px';
        fish.style.transform = speedX > 0 ? 'scaleX(1)' : 'scaleX(-1)';
    });
}

function catchFish(fish) {
    if (fish.classList.contains('caught')) return;
    
    fish.classList.add('caught');
    fishScore++;
    document.getElementById('modalFishScore').textContent = fishScore;
    
    const scoreEffect = document.createElement('div');
    scoreEffect.className = 'fish-emoji';
    scoreEffect.textContent = '+1';
    scoreEffect.style.left = fish.style.left;
    scoreEffect.style.top = fish.style.top;
    document.getElementById('fishArea').appendChild(scoreEffect);
    setTimeout(() => scoreEffect.remove(), 1000);
    
    setTimeout(() => {
        fish.remove();
        const index = activeFish.indexOf(fish);
        if (index > -1) activeFish.splice(index, 1);
    }, 500);
}

function endFishingGame() {
    fishGameActive = false;
    clearInterval(fishSpawnInterval);
    clearInterval(fishMoveInterval);
    
    document.getElementById('fishingGameModal').classList.remove('show');
    overlay.classList.remove('show');
    
    if (fishScore > gameStats.fishHighScore) {
        gameStats.fishHighScore = fishScore;
        saveGameData();
    }
    
    if (fishScore >= 10) unlockAchievement('fishingPro');
    if (fishScore >= 20) unlockAchievement('fishingMaster');
    
    // 自定义弹窗
    showCustomAlert(`钓鱼结束！你钓到了 ${fishScore} 条鱼！${fishScore > 0 ? '太棒了！' : '下次加油！'} 🎉`);
}

// 自定义弹窗
function showCustomAlert(message) {
    const alertDiv = document.createElement('div');
    alertDiv.style.cssText = `
        position: fixed;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%) scale(0);
        background: white;
        padding: 30px;
        border-radius: 20px;
        box-shadow: 0 20px 60px rgba(0,0,0,0.3);
        z-index: 10000;
        text-align: center;
        max-width: 300px;
        transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    `;
    alertDiv.innerHTML = `
        <div style="font-size: 3rem; margin-bottom: 15px;">🎉</div>
        <p style="color: #e85c8e; font-size: 1.1rem; margin-bottom: 20px; line-height: 1.5;">${message}</p>
        <button onclick="this.parentElement.remove(); document.getElementById('overlay').classList.remove('show');" 
            style="background: linear-gradient(135deg, #ff9bb3, #ff69b4); color: white; border: none; padding: 10px 30px; border-radius: 20px; cursor: pointer; font-size: 1rem;">确定</button>
    `;
    document.body.appendChild(alertDiv);
    overlay.classList.add('show');
    setTimeout(() => {
        alertDiv.style.transform = 'translate(-50%, -50%) scale(1)';
    }, 10);
}

// 分享面板
document.getElementById('shareBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    
    const sharePanel = document.getElementById('sharePanel');
    const qrcodeDiv = document.getElementById('qrcode');
    qrcodeDiv.innerHTML = '';
    
    const shareUrl = window.location.href;
    new QRCode(qrcodeDiv, {
        text: shareUrl,
        width: 128,
        height: 128,
        colorDark: "#e85c8e",
        colorLight: "#ffffff",
        correctLevel: QRCode.CorrectLevel.M
    });
    
    document.getElementById('shareUrl').textContent = shareUrl;
    overlay.classList.add('show');
    sharePanel.classList.add('show');
    unlockAchievement('socialButterfly');
});

function closeSharePanel() {
    document.getElementById('sharePanel').classList.remove('show');
    overlay.classList.remove('show');
}

function copyShareLink() {
    navigator.clipboard.writeText(window.location.href).then(() => {
        const btn = document.getElementById('copyLinkBtn');
        btn.innerHTML = '<i class="fas fa-check"></i> 已复制';
        btn.classList.add('copied');
        setTimeout(() => {
            btn.innerHTML = '<i class="fas fa-link"></i> 复制链接';
            btn.classList.remove('copied');
        }, 2000);
    });
}

// 赞助面板
document.getElementById('sponsorBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    document.getElementById('sponsorModal').classList.add('show');
});

// 点弹窗外关闭
document.getElementById('sponsorModal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('sponsorModal')) {
        document.getElementById('sponsorModal').classList.remove('show');
    }
});

// 海报下载
const posterImages = ['HB/1.png', 'HB/2.png', 'HB/3.png', 'HB/4.png', 'HB/5.png'];
let currentPosterIndex = -1;

document.getElementById('posterBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    
    overlay.classList.add('show');
    document.getElementById('posterPanel').classList.add('show');
    refreshPoster();
});

function closePosterPanel() {
    document.getElementById('posterPanel').classList.remove('show');
    overlay.classList.remove('show');
}

function refreshPoster() {
    let newIndex;
    do {
        newIndex = Math.floor(Math.random() * posterImages.length);
    } while (newIndex === currentPosterIndex && posterImages.length > 1);
    
    currentPosterIndex = newIndex;
    const posterImg = document.getElementById('posterDisplay');
    posterImg.src = posterImages[currentPosterIndex];
}

function downloadPoster() {
    const link = document.createElement('a');
    link.download = `罗小黑海报_${Date.now()}.jpg`;
    link.href = posterImages[currentPosterIndex];
    link.click();
    
    const btn = event.target.closest('button');
    const originalHTML = btn.innerHTML;
    btn.innerHTML = '<i class="fas fa-check"></i> 已下载';
    setTimeout(() => {
        btn.innerHTML = originalHTML;
    }, 2000);
}

// 通用特效
function createHeart(x, y, container) {
    const heart = document.createElement('div');
    heart.className = 'heart';
    heart.style.left = `${x}px`;
    heart.style.top = `${y}px`;
    heart.style.animation = `floatHeart ${Math.random() * 3 + 2}s linear forwards`;
    heart.style.opacity = Math.random() * 0.8 + 0.2;
    const scale = Math.random() * 0.6 + 0.4;
    heart.style.transform = `rotate(45deg) scale(${scale})`;
    (container || body).appendChild(heart);
    setTimeout(() => heart.remove(), 5000);
}

// 日夜模式
let isNightMode = false;
document.getElementById('themeToggle').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    
    isNightMode = !isNightMode;
    body.classList.toggle('night-mode');
    const icon = document.querySelector('#themeToggle i');
    icon.className = isNightMode ? 'fas fa-sun' : 'fas fa-moon';
    if (isNightMode) unlockAchievement('nightOwl');
});

// 成就面板
document.getElementById('achievementBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    
    const panel = document.getElementById('achievementPanel');
    const grid = document.getElementById('achievementGrid');
    grid.innerHTML = '';
    
    Object.values(achievements).forEach(ach => {
        const item = document.createElement('div');
        item.className = `achievement-item ${ach.unlocked ? 'unlocked' : 'locked'}`;
        item.innerHTML = `
            <i class="fas fa-${ach.icon}"></i>
            <h5>${ach.name}</h5>
            <p>${ach.desc}</p>
        `;
        grid.appendChild(item);
    });
    
    overlay.classList.add('show');
    panel.classList.add('show');
});

function closeAchievementPanel() {
    document.getElementById('achievementPanel').classList.remove('show');
    overlay.classList.remove('show');
}

// 音乐开关统一在此绑定，避免重复触发

// “不要嘛”按钮
function handleNoButton(e) {
    if (e.type === 'touchstart') e.preventDefault();
    
    clickCount++;
    gameStats.rejects++;
    saveGameData();
    
    if (gameStats.rejects >= 5) unlockAchievement('persistent');
    if (gameStats.rejects >= 10) unlockAchievement('heartless');
    
    createHeart(e.clientX || e.touches[0].clientX, e.clientY || e.touches[0].clientY);
    
    const buttonRect = noButton.getBoundingClientRect();
    const maxMoveX = Math.min(150, window.innerWidth * 0.3);
    const maxMoveY = Math.min(100, window.innerHeight * 0.2);
    const xOffset = (Math.random() - 0.5) * 2 * Math.min(maxMoveX, 100 + clickCount * 15);
    const yOffset = (Math.random() - 0.5) * 2 * Math.min(maxMoveY, 60 + clickCount * 8);
    const newLeft = Math.max(10, Math.min(window.innerWidth - buttonRect.width - 10, buttonRect.left + xOffset));
    const newTop = Math.max(10, Math.min(window.innerHeight - buttonRect.height - 10, buttonRect.top + yOffset));
    
    // 弹性缓冲动画
    noButton.style.transition = 'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)';
    noButton.style.transform = `translate(${newLeft - buttonRect.left}px, ${newTop - buttonRect.top}px) rotate(${Math.random() * 6 - 3}deg)`;
    
    yesButton.style.transition = 'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)';
    yesButton.style.transform = `scale(${Math.min(1 + clickCount * 0.15, 1.8)})`;
    yesButton.style.boxShadow = `0 0 25px rgba(255, 105, 180, 0.6)`;
    
    const imgIndex = Math.min(clickCount, expressionImages.length - 1);
    mainImage.style.opacity = '0';
    setTimeout(() => {
        mainImage.src = expressionImages[imgIndex];
        mainImage.style.opacity = '1';
    }, 200);
    
    const newText = clickCount <= noTexts.length ? noTexts[imgIndex - 1] || noTexts[0] : "真的真的想和你做朋友呀~";
    noButton.innerHTML = `<i class="fas fa-times"></i> ${newText}`;
    
    if (clickCount === 2) typeWriter("我真的很可爱的哦~", 60);
    if (clickCount === 5) typeWriter("不要讨厌我好不好嘛~", 60);
    if (clickCount === 10) typeWriter("再不给我机会我要哭啦！", 60);
}

noButton.addEventListener('click', handleNoButton);
noButton.addEventListener('touchstart', handleNoButton, { passive: false });

// “可以呀”按钮
yesButton.addEventListener('click', () => {
    yesButton.style.transition = 'all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)';
    yesButton.style.transform = "scale(1.3)";
    yesButton.style.boxShadow = "0 0 30px rgba(255, 105, 180, 0.8)";
    
    for (let i = 0; i < 30; i++) {
        setTimeout(() => {
            createHeart(
                Math.random() * window.innerWidth,
                Math.random() * window.innerHeight
            );
        }, i * 80);
    }
    
    setTimeout(() => {
        // 不整体替换 body，否则 overlay/functionMenu 等原 DOM 被移除后引用失效
        // （overlay 不显示，showCustomAlert 里 getElementById 返回 null 报 TypeError）
        const yesScreen = document.createElement('div');
        yesScreen.className = 'yes-screen';
        yesScreen.innerHTML = `
            <div class="text-container">
                <h1 class="yes-text" id="动态文字">我们以后就是朋友了不要离开我哦～</h1>
            </div>
            <img src="image/7.png" alt="给你花花" class="yes-image">
            <div id="copyright">©️2025 B站团长MC -- 要一直保持可爱哦~</div>
        `;
        body.appendChild(yesScreen);

        const heartInterval = setInterval(() => {
            createHeart(Math.random() * window.innerWidth, window.innerHeight + 30, yesScreen);
        }, 200);

        setTimeout(() => {
            const textEl = yesScreen.querySelector('#动态文字');
            if (textEl) textEl.style.opacity = 0;
            setTimeout(() => {
                const textEl2 = yesScreen.querySelector('#动态文字');
                if (!textEl2) return;
                textEl2.innerHTML = "接下来是超可爱彩蛋哦！✨";
                textEl2.classList.add("egg-text");
                textEl2.style.opacity = 1;

                setTimeout(() => {
                    clearInterval(heartInterval);
                    if (backgroundMusic) backgroundMusic.pause();

                    const videoContainer = document.createElement("div");
                    videoContainer.className = "video-container";
                    const video = document.createElement("video");
                    video.id = "彩蛋视频";
                    video.src = "sounds/1.mp4";
                    video.autoplay = true;
                    video.playsInline = true;

                    const controls = document.createElement("div");
                    controls.className = "video-controls";
                    controls.innerHTML = `
                        <button class="video-control-btn" id="closeVideo"><i class="fas fa-times"></i></button>
                    `;

                    videoContainer.appendChild(video);
                    videoContainer.appendChild(controls);
                    yesScreen.appendChild(videoContainer);

                    video.oncanplaythrough = () => {
                        setTimeout(() => videoContainer.classList.add("show"), 300);
                    };

                    document.getElementById('closeVideo').addEventListener('click', () => {
                        video.pause();
                        yesScreen.remove();
                        showCustomAlert("彩蛋看完啦～和你做朋友真的超开心，要常来玩哦！");
                    });

                    video.addEventListener("ended", () => {
                        setTimeout(() => {
                            yesScreen.remove();
                            showCustomAlert("彩蛋看完啦～和你做朋友真的超开心，要常来玩哦！");
                        }, 1000);
                    });
                }, 5000);
            }, 800);
        }, 5000);
    }, 1000);
});

// 点遮罩关闭全部弹层
overlay.addEventListener('click', () => {
    closeAchievementPanel();
    closeSharePanel();
    closePosterPanel();
    closeWelcome();
    endFishingGame();
});

// 画心形手势彩蛋
const gestureCanvas = document.getElementById('gesture-canvas');
const gCtx = gestureCanvas.getContext('2d');
let isDrawing = false;
let points = [];
let clickStartTime = 0;
let clickCountRapid = 0;

function resizeGestureCanvas() {
    gestureCanvas.width = window.innerWidth;
    gestureCanvas.height = window.innerHeight;
}
resizeGestureCanvas();

function startDrawing(e) {
    isDrawing = true;
    points = [];
    const pos = e.touches ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : { x: e.clientX, y: e.clientY };
    points.push(pos);
}

function draw(e) {
    if (!isDrawing) return;
    e.preventDefault();
    const pos = e.touches ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : { x: e.clientX, y: e.clientY };
    points.push(pos);
    
    gCtx.beginPath();
    gCtx.moveTo(points[points.length - 2].x, points[points.length - 2].y);
    gCtx.lineTo(pos.x, pos.y);
    gCtx.strokeStyle = 'rgba(255, 105, 180, 0.6)';
    gCtx.lineWidth = 3;
    gCtx.lineCap = 'round';
    gCtx.stroke();
}

function endDrawing() {
    if (!isDrawing) return;
    isDrawing = false;
    
    if (detectHeartShape(points)) {
        unlockAchievement('dexterous');
        for (let i = 0; i < 20; i++) {
            setTimeout(() => {
                createHeart(
                    window.innerWidth / 2 + (Math.random() - 0.5) * 300,
                    window.innerHeight / 2 + (Math.random() - 0.5) * 300
                );
            }, i * 50);
        }
    }
    
    setTimeout(() => {
        gCtx.clearRect(0, 0, gestureCanvas.width, gestureCanvas.height);
    }, 500);
}

function detectHeartShape(points) {
    if (points.length < 20) return false;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    points.forEach(p => {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
    });
    
    const width = maxX - minX;
    const height = maxY - minY;
    if (width / height < 0.8 || width / height > 1.5) return false;
    
    const centerX = (minX + maxX) / 2;
    const topPoints = points.filter(p => p.y < minY + height * 0.3);
    const leftTop = topPoints.filter(p => p.x < centerX);
    const rightTop = topPoints.filter(p => p.x > centerX);
    
    return leftTop.length > 5 && rightTop.length > 5;
}

gestureCanvas.addEventListener('mousedown', startDrawing);
gestureCanvas.addEventListener('mousemove', draw);
gestureCanvas.addEventListener('mouseup', endDrawing);
gestureCanvas.addEventListener('touchstart', startDrawing, { passive: false });
gestureCanvas.addEventListener('touchmove', draw, { passive: false });
gestureCanvas.addEventListener('touchend', endDrawing);

// 快速连点检测
mainImage.addEventListener('click', () => {
    const now = Date.now();
    if (now - clickStartTime > 10000) {
        clickCountRapid = 0;
        clickStartTime = now;
    }
    clickCountRapid++;
    
    if (clickCountRapid >= 10 && now - clickStartTime <= 10000) {
        unlockAchievement('speedster');
        mainImage.classList.add('spinning');
        setTimeout(() => mainImage.classList.remove('spinning'), 2000);
    }
});

// 开场动画
window.addEventListener('load', () => {
    mainImage.style.transform = 'scale(0)';
    setTimeout(() => {
        mainImage.style.transition = 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)';
        mainImage.style.transform = 'scale(1)';
    }, 300);
});

// 音乐可视化
let visualizerBars = [];
let visualizerAnimationId;

function createVisualizerBars() {
    const visualizer = document.getElementById('visualizer');
    if (!visualizer) return;
    
    visualizer.innerHTML = '';
    visualizerBars = [];
    
    const barCount = 16;
    for (let i = 0; i < barCount; i++) {
        const bar = document.createElement('div');
        bar.className = 'visualizer-bar';
        visualizer.appendChild(bar);
        visualizerBars.push(bar);
    }
}

function updateVisualizer() {
    if (!analyser || !dataArray || !visualizerBars.length) return;
    
    analyser.getByteFrequencyData(dataArray);
    
    const barCount = visualizerBars.length;
    for (let i = 0; i < barCount; i++) {
        const bar = visualizerBars[i];
        const index = Math.floor((i / barCount) * dataArray.length);
        const height = Math.max(2, (dataArray[index] / 255) * 40);
        bar.style.height = `${height}px`;
    }
    
    visualizerAnimationId = requestAnimationFrame(updateVisualizer);
}

function startVisualizer() {
    const visualizer = document.getElementById('visualizer');
    if (!visualizer) return;
    
    if (visualizerBars.length === 0) {
        createVisualizerBars();
    }
    
    visualizer.classList.add('active');
    
    if (!visualizerAnimationId) {
        updateVisualizer();
    }
}

function stopVisualizer() {
    const visualizer = document.getElementById('visualizer');
    if (visualizer) {
        visualizer.classList.remove('active');
    }
    
    if (visualizerAnimationId) {
        cancelAnimationFrame(visualizerAnimationId);
        visualizerAnimationId = null;
    }
}

// 音乐开关
document.getElementById('musicToggle').addEventListener('click', async (e) => {
    e.stopPropagation();
    hamburgerBtn.classList.remove('active');
    functionMenu.classList.remove('show');
    
    if (!backgroundMusic) backgroundMusic = createAudio();
    
    if (isMusicPlaying) {
        backgroundMusic.pause();
        isMusicPlaying = false;
        stopVisualizer();
    } else {
        try {
            initAudioContext();
            connectAudioToAnalyser();
            await backgroundMusic.play();
            isMusicPlaying = true;
            audioInitialized = true;
            startVisualizer();
        } catch (err) {
            console.log('播放失败');
        }
    }
    updateMusicIcon();
});