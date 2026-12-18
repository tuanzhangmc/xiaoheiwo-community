const SettingsManager = {
    
    defaultSettings: {
        theme: 'auto',
        notificationSound: true,
        desktopNotification: true,
        messagePreview: true,
        saveHistory: true,
        showTimestamps: true,
        autoScroll: true,
        developerMode: false,
        language: 'zh-CN',
        customColorLight: 'green',
        customColorDark: 'green',
        customColorLightHex: '',
        customColorDarkHex: '',
        bgImage: '',
        // 手机端是否显示悬浮播放器（默认隐藏，电脑端始终显示）
        showMusicPlayer: false
    },

    colorSchemes: {
        light: {
            green: { primary: '#45C08F', primaryDark: '#35A97B', primaryLight: '#8FE3C5', rgb: '69, 192, 143' },
            blue: { primary: '#2196F3', primaryDark: '#1976D2', primaryLight: '#64B5F6', rgb: '33, 150, 243' },
            purple: { primary: '#9C27B0', primaryDark: '#7B1FA2', primaryLight: '#BA68C8', rgb: '156, 39, 176' },
            orange: { primary: '#FF9800', primaryDark: '#F57C00', primaryLight: '#FFB74D', rgb: '255, 152, 0' },
            pink: { primary: '#E91E63', primaryDark: '#C2185B', primaryLight: '#F48FB1', rgb: '233, 30, 99' },
            cyan: { primary: '#00BCD4', primaryDark: '#0097A7', primaryLight: '#4DD0E1', rgb: '0, 188, 212' },
            red: { primary: '#F44336', primaryDark: '#D32F2F', primaryLight: '#EF9A9A', rgb: '244, 67, 54' },
            teal: { primary: '#009688', primaryDark: '#00796B', primaryLight: '#4DB6AC', rgb: '0, 150, 136' }
        },
        dark: {
            green: { primary: '#63D3AB', primaryDark: '#45C08F', primaryLight: '#B9EEDB', rgb: '99, 211, 171' },
            blue: { primary: '#42A5F5', primaryDark: '#1E88E5', primaryLight: '#90CAF9', rgb: '66, 165, 245' },
            purple: { primary: '#9C27B0', primaryDark: '#7B1FA2', primaryLight: '#BA68C8', rgb: '156, 39, 176' },
            orange: { primary: '#FFA726', primaryDark: '#FB8C00', primaryLight: '#FFCC80', rgb: '255, 167, 38' },
            pink: { primary: '#EC407A', primaryDark: '#D81B60', primaryLight: '#F48FB1', rgb: '236, 64, 122' },
            cyan: { primary: '#26C6DA', primaryDark: '#00ACC1', primaryLight: '#80DEEA', rgb: '38, 198, 218' },
            red: { primary: '#EF5350', primaryDark: '#E53935', primaryLight: '#EF9A9A', rgb: '239, 83, 80' },
            indigo: { primary: '#5C6BC0', primaryDark: '#3949AB', primaryLight: '#9FA8DA', rgb: '92, 107, 192' }
        }
    },

    currentSettings: null,

    bgMusic: null,
    isPlaying: false,
    currentBGM: 1,
    customMusicUrl: null,
    audioContext: null,
    analyser: null,
    visualizerCanvas: null,
    visualizerCtx: null,
    animationId: null,
    bgmList: [
        // 音乐走外链：Toy 包内没有 music 目录，相对路径会 404
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm1.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm2.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm3.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm4.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm5.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm6.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm7.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm8.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm9.mp3',
        'https://xiaoheiwo.cn/xiaoheiwo/music/bgm10.mp3'
    ],

    init() {
        
        this.loadSettings();
        
        this.initMusic();
        
        this.initCustomMusic();
        
        this.initCustomColors();
        
        this.initBgImage();
        
        this.setupEventListeners();
        
        this.initDraggable();
        
        this.initMobilePlayerToggle();
        
        this.initPlugins();
    },

    initMobilePlayerToggle() {
        const checkbox = document.getElementById('showMusicPlayerToggle');
        if (checkbox) {
            checkbox.addEventListener('change', () => {
                this.setSetting('showMusicPlayer', checkbox.checked);
                this.applyMusicPlayerVisibility();
            });
        }
        this.applyMusicPlayerVisibility();
    },

    // 手机端：按设置显示悬浮播放器（电脑端不受影响）
    applyMusicPlayerVisibility() {
        const player = document.getElementById('musicPlayer');
        if (!player) return;
        const enabled = this.currentSettings.showMusicPlayer === true;
        player.classList.toggle('mobile-visible', enabled);
        const checkbox = document.getElementById('showMusicPlayerToggle');
        if (checkbox) checkbox.checked = enabled;
        // 电脑端：清除可能残留的贴边收起状态，保证始终显示
        if (!window.matchMedia('(max-width: 768px)').matches) {
            if (player.classList.contains('side-hidden')) {
                player.classList.remove('side-hidden');
                localStorage.setItem('musicPlayerHidden', '0');
            }
        }
    },

    initCustomColors() {
        const theme = this.currentSettings.theme;
        const effectiveTheme = theme === 'auto' ? 
            (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : 
            theme;
        
        this.rebuildCustomSchemes();
        this.applyCustomColor(effectiveTheme);
        this.updateColorUI();
    },

    rebuildCustomSchemes() {
        ['light', 'dark'].forEach(theme => {
            const schemeKey = this.currentSettings[theme === 'dark' ? 'customColorDark' : 'customColorLight'];
            if (schemeKey && schemeKey.startsWith('custom_')) {
                const hexKey = theme === 'dark' ? 'customColorDarkHex' : 'customColorLightHex';
                const hex = this.currentSettings[hexKey];
                if (hex) {
                    const rgb = this.hexToRgb(hex);
                    if (rgb) {
                        this.colorSchemes[theme][schemeKey] = {
                            primary: hex,
                            primaryDark: this.darkenColor(hex, 0.2),
                            primaryLight: this.lightenColor(hex, 0.2),
                            rgb: `${rgb.r}, ${rgb.g}, ${rgb.b}`
                        };
                    }
                }
            }
        });
    },

    applyCustomColor(theme) {
        const colorKey = theme === 'dark' ? 'customColorDark' : 'customColorLight';
        const schemeKey = this.currentSettings[colorKey];
        const scheme = this.colorSchemes[theme][schemeKey];
        
        if (scheme) {
            const root = document.documentElement;
            root.style.setProperty('--primary-color', scheme.primary);
            root.style.setProperty('--primary-dark', scheme.primaryDark);
            root.style.setProperty('--primary-light', scheme.primaryLight);
            root.style.setProperty('--primary-rgb', scheme.rgb);
            root.style.setProperty('--primary', scheme.primary);
            root.style.setProperty('--primary-hover', scheme.primaryDark);
            root.style.setProperty('--primary-active', scheme.primaryDark);
            root.style.setProperty('--color-primary-rgb', scheme.rgb);
        }
    },

    setCustomColor(theme, schemeKey) {
        const colorKey = theme === 'dark' ? 'customColorDark' : 'customColorLight';
        this.setSetting(colorKey, schemeKey);
        
        const currentTheme = this.currentSettings.theme === 'auto' ? 
            (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : 
            this.currentSettings.theme;
        
        if (currentTheme === theme) {
            this.applyCustomColor(theme);
        }
        this.updateColorUI();
    },

    updateColorUI() {
        const lightScheme = this.currentSettings.customColorLight;
        const darkScheme = this.currentSettings.customColorDark;
        
        document.querySelectorAll('.color-scheme-item').forEach(item => {
            item.classList.remove('active');
            const itemTheme = item.dataset.theme;
            const itemScheme = item.dataset.scheme;
            
            if ((itemTheme === 'light' && itemScheme === lightScheme) ||
                (itemTheme === 'dark' && itemScheme === darkScheme)) {
                item.classList.add('active');
            }
        });
        
        const lightSchemeData = this.colorSchemes.light[lightScheme];
        const darkSchemeData = this.colorSchemes.dark[darkScheme];
        
        const lightColorInput = document.getElementById('customColorLight');
        const darkColorInput = document.getElementById('customColorDark');
        
        if (lightColorInput && lightSchemeData) {
            lightColorInput.value = lightSchemeData.primary;
        }
        if (darkColorInput && darkSchemeData) {
            darkColorInput.value = darkSchemeData.primary;
        }
    },

    applyThemeColor(newTheme) {
        const effectiveTheme = newTheme === 'auto' ? 
            (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : 
            newTheme;
        
        this.applyCustomColor(effectiveTheme);
    },

    loadSettings() {
        this.currentSettings = { ...this.defaultSettings, ...Storage.getSettings() };
    },

    saveSettings(settings) {
        
        this.currentSettings = { ...this.currentSettings, ...settings };
        
        Storage.saveSettings(this.currentSettings);
        
        this.emit('settingsUpdated', this.currentSettings);
    },

    getSetting(key) {
        if (key) {
            return this.currentSettings[key];
        }
        return this.currentSettings;
    },

    setSetting(key, value) {
        const settings = { [key]: value };
        this.saveSettings(settings);
    },

    resetSettings() {
        this.saveSettings(this.defaultSettings);
    },

    initMusic() {
        this.bgMusic = document.getElementById('bgMusic');
        if (!this.bgMusic) return;

        // 同源时开启 CORS 取样做频谱；Toy 内音乐是跨域外链（CDN 不带 ACAO），保持普通播放避免加载失败
        if (!window.__CHAT_API_BASE) {
            try { this.bgMusic.crossOrigin = 'anonymous'; } catch (e) {}
        }
        
        const savedBGM = localStorage.getItem('currentBGM');
        const savedPlaying = localStorage.getItem('isPlaying');
        const savedTime = localStorage.getItem('musicTime');
        
        if (savedBGM) {
            this.currentBGM = parseInt(savedBGM);
        }
        
        if (this.currentBGM === 0) {
            const customName = document.getElementById('chatCustomMusicName');
            const savedCustomName = localStorage.getItem('chatCustomMusicName');
            if (customName && savedCustomName) {
                customName.textContent = savedCustomName;
            }
        } else {
            this.bgMusic.src = this.bgmList[this.currentBGM - 1];
        }
        this.bgMusic.volume = 0.3;
        
        if (savedTime) {
            this.bgMusic.currentTime = parseFloat(savedTime);
        }
        
        this.updateBGMUI();
        this.initVisualizer();
        this.updateMusicTitle();
        this.updatePlayButton();
        
        this.bgMusic.addEventListener('error', (e) => {
            console.warn('背景音乐加载失败，尝试下一首:', e);
            this.switchToNextBGM();
        });
        
        if (savedPlaying === 'true') {
            const playPromise = this.bgMusic.play();
            if (playPromise !== undefined) {
                playPromise.then(() => {
                    this.isPlaying = true;
                    this.updateMusicButton();
                    this.updatePlayButton();
                    this.startVisualizer();
                }).catch(() => {
                    this.isPlaying = false;
                    this.updateMusicButton();
                    this.updatePlayButton();
                });
            }
        } else {
            this.isPlaying = false;
            this.updateMusicButton();
        }
        
        // 时钟定时器单例化，避免每次播放音乐都新建定时器
        if (!this._clockTimer) {
            this._clockTimer = setInterval(() => {
                if (this.isPlaying && this.bgMusic) {
                    localStorage.setItem('musicTime', this.bgMusic.currentTime);
                    this.updateMusicTime();
                }
                this.updateTimeDisplay();
            }, 1000);
        }
        
        this.updateTimeDisplay();
    },
    
    updateTimeDisplay() {
        const clockTimeEl = document.getElementById('clockTime');
        if (!clockTimeEl) return;
        
        const now = new Date();
        const hours = now.getHours().toString().padStart(2, '0');
        const minutes = now.getMinutes().toString().padStart(2, '0');
        const seconds = now.getSeconds().toString().padStart(2, '0');
        clockTimeEl.textContent = `${hours}:${minutes}:${seconds}`;
    },
    
    formatMusicTime(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    },
    
    updateMusicTime() {
        if (!this.bgMusic) return;
        
        const musicCurrentTimeEl = document.getElementById('musicCurrentTime');
        const musicTotalTimeEl = document.getElementById('musicTotalTime');
        
        if (musicCurrentTimeEl) {
            musicCurrentTimeEl.textContent = this.formatMusicTime(this.bgMusic.currentTime);
        }
        
        if (musicTotalTimeEl && !isNaN(this.bgMusic.duration)) {
            musicTotalTimeEl.textContent = this.formatMusicTime(this.bgMusic.duration);
        }
    },

    switchToNextBGM() {
        const nextBGM = this.currentBGM % this.bgmList.length + 1;
        this.switchBGM(nextBGM);
    },

    toggleMusic() {
        if (!this.bgMusic) return;
        
        const playBtn = document.getElementById('playBtn');
        if (playBtn) {
            playBtn.classList.remove('clicked');
            void playBtn.offsetWidth;
            playBtn.classList.add('clicked');
            setTimeout(() => playBtn.classList.remove('clicked'), 300);
        }
        
        if (!this.bgMusic.paused) {
            this.bgMusic.pause();
            this.isPlaying = false;
            localStorage.setItem('isPlaying', 'false');
            this.stopVisualizer();
            this.updateMusicButton();
            this.updatePlayButton();
        } else {
            this.isPlaying = true;
            localStorage.setItem('isPlaying', 'true');
            this.bgMusic.play().then(() => {
                this.startVisualizer();
            }).catch(() => {
                this.isPlaying = false;
                localStorage.setItem('isPlaying', 'false');
                this.updateMusicButton();
                this.updatePlayButton();
            });
            this.updateMusicButton();
            this.updatePlayButton();
        }
    },

    switchBGM(bgmNumber) {
        if (bgmNumber < 1 || bgmNumber > this.bgmList.length) return;
        
        this.currentBGM = bgmNumber;
        localStorage.setItem('currentBGM', this.currentBGM);
        
        if (this.bgMusic) {
            const wasPlaying = this.isPlaying;
            this.bgMusic.src = this.bgmList[this.currentBGM - 1];
            
            if (wasPlaying) {
                this.bgMusic.play().then(() => {
                    this.isPlaying = true;
                    this.updateMusicButton();
                    this.updatePlayButton();
                    this.startVisualizer();
                }).catch(() => {
                    this.isPlaying = false;
                    this.updateMusicButton();
                    this.updatePlayButton();
                });
            }
        }
        
        this.updateBGMUI();
        this.updateMusicTitle();
        this.updateMusicTime();
    },

    updateBGMUI() {
        const bgmItems = document.querySelectorAll('.bgm-item');
        bgmItems.forEach(item => {
            item.classList.remove('active');
            if (parseInt(item.dataset.bgm) === this.currentBGM) {
                item.classList.add('active');
            }
        });
    },

    initCustomMusic() {
        const customBtn = document.getElementById('chatCustomMusicBtn');
        const customInput = document.getElementById('chatCustomMusicInput');
        const customName = document.getElementById('chatCustomMusicName');
        
        if (customBtn && customInput) {
            customBtn.addEventListener('click', () => customInput.click());
            
            customInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;
                
                if (this.customMusicUrl) {
                    URL.revokeObjectURL(this.customMusicUrl);
                }
                
                this.customMusicUrl = URL.createObjectURL(file);
                
                if (customName) {
                    customName.textContent = file.name;
                }
                
                localStorage.setItem('chatCustomMusicName', file.name);
                
                this.currentBGM = 0;
                localStorage.setItem('currentBGM', '0');
                
                if (this.bgMusic) {
                    const wasPlaying = this.isPlaying;
                    this.bgMusic.src = this.customMusicUrl;
                    
                    if (wasPlaying) {
                        this.bgMusic.play().then(() => {
                            this.isPlaying = true;
                            this.updateMusicButton();
                            this.updatePlayButton();
                            this.startVisualizer();
                        }).catch(() => {
                            this.isPlaying = false;
                            this.updateMusicButton();
                            this.updatePlayButton();
                        });
                    }
                }
                
                this.updateBGMUI();
                this.updateMusicTitle();
                this.updateMusicTime();
            });
        }
        
        const savedCustomName = localStorage.getItem('chatCustomMusicName');
        if (customName && savedCustomName) {
            customName.textContent = savedCustomName;
        }
    },

    initVisualizer() {
        this.visualizerCanvas = document.getElementById('chatVisualizer');
        if (!this.visualizerCanvas) return;
        
        this.visualizerCtx = this.visualizerCanvas.getContext('2d');
        this.visualizerCanvas.width = 50;
        this.visualizerCanvas.height = 50;
    },

    startVisualizer() {
        if (!this.bgMusic || !this.visualizerCanvas) return;
        
        if (!this.audioContext) {
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
        }
        
        if (this.audioContext.state === 'suspended') {
            this.audioContext.resume();
        }
        
        if (!this.analyser) {
            this.analyser = this.audioContext.createAnalyser();
            this.analyser.fftSize = 64;
            
            const source = this.audioContext.createMediaElementSource(this.bgMusic);
            source.connect(this.analyser);
            this.analyser.connect(this.audioContext.destination);
        }
        
        this.visualizerCanvas.classList.add('active');
        this.drawVisualizer();
    },

    stopVisualizer() {
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
            this.animationId = null;
        }
        // 停止时挂起 WebAudio 上下文，释放音频图资源（再次播放时 startVisualizer 会自动 resume）
        if (this.audioContext && this.audioContext.state === 'running') {
            this.audioContext.suspend().catch(() => {});
        }
        if (this.visualizerCanvas) {
            this.visualizerCanvas.classList.remove('active');
        }
    },

    drawVisualizer() {
        if (!this.analyser || !this.visualizerCtx || !this.isPlaying) return;
        
        const bufferLength = this.analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        this.analyser.getByteFrequencyData(dataArray);
        
        const centerX = this.visualizerCanvas.width / 2;
        const centerY = this.visualizerCanvas.height / 2;
        const baseRadius = 10;
        const maxRadius = 22;
        
        this.visualizerCtx.clearRect(0, 0, this.visualizerCanvas.width, this.visualizerCanvas.height);
        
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
            
            const gradient = this.visualizerCtx.createLinearGradient(innerX, innerY, outerX, outerY);
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
            if (isDark) {
                gradient.addColorStop(0, 'rgba(122, 184, 122, 0.3)');
                gradient.addColorStop(1, 'rgba(122, 184, 122, 0.9)');
            } else {
                gradient.addColorStop(0, 'rgba(34, 197, 94, 0.3)');
                gradient.addColorStop(1, 'rgba(34, 197, 94, 0.9)');
            }
            
            this.visualizerCtx.strokeStyle = gradient;
            this.visualizerCtx.lineWidth = 3;
            this.visualizerCtx.lineCap = 'round';
            this.visualizerCtx.beginPath();
            this.visualizerCtx.moveTo(innerX, innerY);
            this.visualizerCtx.lineTo(outerX, outerY);
            this.visualizerCtx.stroke();
        }
        
        this.visualizerCtx.beginPath();
        this.visualizerCtx.arc(centerX, centerY, baseRadius - 2, 0, Math.PI * 2);
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        this.visualizerCtx.fillStyle = isDark ? 'rgba(74, 222, 128, 0.6)' : 'rgba(34, 197, 94, 0.6)';
        this.visualizerCtx.fill();
        
        this.animationId = requestAnimationFrame(() => this.drawVisualizer());
    },

    updateMusicButton() {
        const btn = document.getElementById('bgMusicToggleBtn');
        if (!btn) return;
        
        if (this.isPlaying) {
            btn.innerHTML = `<i class="fas fa-pause"></i><span>暂停</span>`;
        } else {
            btn.innerHTML = `<i class="fas fa-play"></i><span>播放</span>`;
        }
    },

    updatePlayButton() {
        const playBtn = document.getElementById('playBtn');
        if (!playBtn) return;
        
        if (this.isPlaying) {
            playBtn.innerHTML = `
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                    <rect x="7" y="4" width="4" height="16" rx="1"></rect>
                    <rect x="13" y="4" width="4" height="16" rx="1"></rect>
                </svg>
            `;
        } else {
            playBtn.innerHTML = `
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                    <polygon points="5 3 19 12 5 21 5 3"></polygon>
                </svg>
            `;
        }
    },

    updateMusicTitle() {
        const titleEl = document.getElementById('musicTitle');
        if (!titleEl) return;
        
        if (this.currentBGM === 0) {
            const customName = localStorage.getItem('chatCustomMusicName');
            titleEl.textContent = customName || '自定义音乐';
        } else {
            titleEl.textContent = `音乐 ${this.currentBGM}`;
        }
    },

    setupEventListeners() {
        
        document.addEventListener('themeChange', (event) => {
            this.setSetting('theme', event.detail.theme);
        });
        
        document.addEventListener('notificationSoundChange', (event) => {
            this.setSetting('notificationSound', event.detail.enabled);
        });
        
        document.addEventListener('desktopNotificationChange', (event) => {
            this.setSetting('desktopNotification', event.detail.enabled);
        });
        
        document.addEventListener('messagePreviewChange', (event) => {
            this.setSetting('messagePreview', event.detail.enabled);
        });
        
        document.addEventListener('saveHistoryChange', (event) => {
            this.setSetting('saveHistory', event.detail.enabled);
        });
        
        document.addEventListener('showTimestampsChange', (event) => {
            this.setSetting('showTimestamps', event.detail.enabled);
        });
        
        document.addEventListener('click', (e) => {
            if (e.target.closest('#bgMusicToggleBtn')) {
                this.toggleMusic();
            }
        });
        
        document.addEventListener('click', (e) => {
            const bgmItem = e.target.closest('.bgm-item');
            if (bgmItem) {
                const bgmNumber = parseInt(bgmItem.dataset.bgm);
                this.switchBGM(bgmNumber);
            }
        });
        
        document.addEventListener('click', (e) => {
            const colorItem = e.target.closest('.color-scheme-item');
            if (colorItem) {
                const theme = colorItem.dataset.theme;
                const scheme = colorItem.dataset.scheme;
                this.setCustomColor(theme, scheme);
            }
        });
        
        document.addEventListener('input', (e) => {
            if (e.target.id === 'customColorLight') {
                this.handleCustomColorInput('light', e.target.value);
            }
        });
        
        document.addEventListener('input', (e) => {
            if (e.target.id === 'customColorDark') {
                this.handleCustomColorInput('dark', e.target.value);
            }
        });
        
        document.addEventListener('themeChange', (event) => {
            this.applyThemeColor(event.detail.theme);
        });
    },

    handleCustomColorInput(theme, color) {
        const rgb = this.hexToRgb(color);
        if (!rgb) return;
        
        const schemeKey = `custom_${color.replace('#', '')}`;
        const scheme = {
            primary: color,
            primaryDark: this.darkenColor(color, 0.2),
            primaryLight: this.lightenColor(color, 0.2),
            rgb: `${rgb.r}, ${rgb.g}, ${rgb.b}`
        };
        
        this.colorSchemes[theme][schemeKey] = scheme;
        
        const hexKey = theme === 'dark' ? 'customColorDarkHex' : 'customColorLightHex';
        this.saveSettings({
            [hexKey]: color
        });
        
        this.setCustomColor(theme, schemeKey);
    },

    hexToRgb(hex) {
        const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        return result ? {
            r: parseInt(result[1], 16),
            g: parseInt(result[2], 16),
            b: parseInt(result[3], 16)
        } : null;
    },

    darkenColor(hex, percent) {
        const rgb = this.hexToRgb(hex);
        if (!rgb) return hex;
        
        const factor = 1 - percent;
        return `#${Math.round(rgb.r * factor).toString(16).padStart(2, '0')}${Math.round(rgb.g * factor).toString(16).padStart(2, '0')}${Math.round(rgb.b * factor).toString(16).padStart(2, '0')}`;
    },

    lightenColor(hex, percent) {
        const rgb = this.hexToRgb(hex);
        if (!rgb) return hex;
        
        const factor = 1 + percent;
        return `#${Math.min(255, Math.round(rgb.r * factor)).toString(16).padStart(2, '0')}${Math.min(255, Math.round(rgb.g * factor)).toString(16).padStart(2, '0')}${Math.min(255, Math.round(rgb.b * factor)).toString(16).padStart(2, '0')}`;
    },

    exportSettings() {
        return JSON.stringify(this.currentSettings, null, 2);
    },

    importSettings(settingsJson) {
        try {
            const settings = JSON.parse(settingsJson);
            this.saveSettings(settings);
            return true;
        } catch (error) {
            console.error('导入设置失败:', error);
            return false;
        }
    },

    getSupportedLanguages() {
        return [
            { code: 'zh-CN', name: '简体中文' },
            { code: 'en-US', name: 'English' }
        ];
    },

    getCurrentLanguage() {
        return this.currentSettings.language;
    },

    setLanguage(languageCode) {
        this.setSetting('language', languageCode);
    },

    eventListeners: new Map(),

    on(eventName, listener) {
        if (!this.eventListeners.has(eventName)) {
            this.eventListeners.set(eventName, []);
        }
        
        this.eventListeners.get(eventName).push(listener);
    },

    off(eventName, listener) {
        if (this.eventListeners.has(eventName)) {
            const listeners = this.eventListeners.get(eventName);
            const index = listeners.indexOf(listener);
            
            if (index > -1) {
                listeners.splice(index, 1);
            }
        }
    },

    emit(eventName, data) {
        if (this.eventListeners.has(eventName)) {
            const listeners = this.eventListeners.get(eventName);
            
            listeners.forEach(listener => {
                try {
                    listener(data);
                } catch (error) {
                    console.error(`事件监听器执行失败 (${eventName}):`, error);
                }
            });
        }
    },

    initDraggable() {
        const player = document.getElementById('musicPlayer');
        if (!player) return;

        // 贴边收起只在手机端生效；电脑端始终显示播放器小卡片
        const isMobile = () => window.matchMedia('(max-width: 768px)').matches;

        if (isMobile() && localStorage.getItem('musicPlayerHidden') === '1') {
            player.classList.add('side-hidden');
        }

        let isDragging = false;
        let tapMoved = false;
        let startX, startY;
        let initialLeft, initialTop;
        let finalLeft = 0, finalTop = 0;
        let collapseTimer = null;
        // 双击收起（仅手机端）：两次轻点（均未拖动）才收起，真拖动永不收起
        const cancelCollapse = () => {
            if (collapseTimer) { clearTimeout(collapseTimer); collapseTimer = null; }
        };
        const doCollapse = () => {
            cancelCollapse();
            // 收回到侧边：先结束拖动状态并落位，再切 class，否则拖动残留的
            // .dragging（transition:none）会让收回瞬间跳变、没有动画
            isDragging = false;
            player.classList.remove('dragging');
            player.style.left = finalLeft + 'px';
            player.style.top = finalTop + 'px';
            player.style.bottom = 'auto';
            player.style.transform = 'none';
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
            document.removeEventListener('pointercancel', onPointerUp);
            void player.offsetWidth;
            player.classList.add('side-hidden');
            localStorage.setItem('musicPlayerHidden', '1');
        };
        const startCollapseTimer = () => {
            if (!isMobile()) return;
            // 350ms 窗口内出现第二次轻点，收起
            if (collapseTimer) { doCollapse(); return; }
            // 否则开窗口等待第二次轻点；窗口超时则清除
            collapseTimer = setTimeout(() => { collapseTimer = null; }, 350);
        };

        const onPointerDown = (e) => {
            if (e.target.closest('.control-btn')) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;

            if (isMobile() && player.classList.contains('side-hidden')) {
                player.classList.remove('side-hidden');
                localStorage.setItem('musicPlayerHidden', '0');
                cancelCollapse();
                e.preventDefault();
                e.stopPropagation();
                return;
            }

            tapMoved = false;
            isDragging = true;
            player.classList.add('dragging');

            const rect = player.getBoundingClientRect();
            startX = e.clientX;
            startY = e.clientY;
            initialLeft = rect.left;
            initialTop = rect.top;
            finalLeft = initialLeft;
            finalTop = initialTop;

            // 固定当前位置，拖动过程只改 transform，交给 GPU 合成
            player.style.left = initialLeft + 'px';
            player.style.top = initialTop + 'px';
            player.style.bottom = 'auto';
            player.style.transform = 'translate3d(0, 0, 0)';
            try { player.setPointerCapture(e.pointerId); } catch (err) {}

            document.addEventListener('pointermove', onPointerMove, { passive: false });
            document.addEventListener('pointerup', onPointerUp);
            document.addEventListener('pointercancel', onPointerUp);

            e.preventDefault();
            e.stopPropagation();
        };

        const onPointerMove = (e) => {
            if (!isDragging) return;

            const deltaX = e.clientX - startX;
            const deltaY = e.clientY - startY;

            let newLeft = initialLeft + deltaX;
            let newTop = initialTop + deltaY;

            const maxLeft = window.innerWidth - player.offsetWidth;
            const maxTop = window.innerHeight - player.offsetHeight;

            finalLeft = Math.max(0, Math.min(newLeft, Math.max(0, maxLeft)));
            finalTop = Math.max(0, Math.min(newTop, Math.max(0, maxTop)));

            player.style.transform = `translate3d(${finalLeft - initialLeft}px, ${finalTop - initialTop}px, 0)`;

            // 一旦真的移动，就取消「双击收起」判定，保证手机端能顺畅拖动
            if (deltaX * deltaX + deltaY * deltaY > 9) {
                tapMoved = true;
                cancelCollapse();
            }

            e.preventDefault();
            e.stopPropagation();
        };

        const onPointerUp = (e) => {
            if (!isDragging) return;

            isDragging = false;
            // 松手后把位移落到 left/top，恢复常规定位
            player.style.left = finalLeft + 'px';
            player.style.top = finalTop + 'px';
            player.style.transform = 'none';
            player.classList.remove('dragging');
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
            document.removeEventListener('pointercancel', onPointerUp);

            // 没移动过的点击，才计入双击收起；真拖动永不收起
            if (isMobile() && !tapMoved) startCollapseTimer();

            e.preventDefault();
            e.stopPropagation();
        };

        player.addEventListener('pointerdown', onPointerDown, { passive: false });
    },

    initBgImage() {
        const savedBgImage = this.currentSettings.bgImage;
        
        if (savedBgImage) {
            this.applyBgImage(savedBgImage);
            this.updateBgImagePreview(savedBgImage);
            
            const bgImageName = document.getElementById('bgImageName');
            if (bgImageName) {
                const fileName = localStorage.getItem('chatBgImageName');
                bgImageName.textContent = fileName || '自定义背景';
            }
        }
        
        const uploadBtn = document.getElementById('uploadBgImageBtn');
        const resetBtn = document.getElementById('resetBgImageBtn');
        const bgInput = document.getElementById('bgImageInput');
        const bgPreview = document.getElementById('bgImagePreview');
        
        if (uploadBtn && bgInput) {
            uploadBtn.addEventListener('click', () => bgInput.click());
            
            bgInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (!file) return;
                
                const reader = new FileReader();
                if (window.ForumManager) window.ForumManager.showUploadProgress('上传背景中...');
                reader.onprogress = (e) => {
                    if (e.lengthComputable && window.ForumManager) {
                        window.ForumManager.updateUploadProgress(Math.round((e.loaded / e.total) * 100));
                    }
                };
                reader.onload = (event) => {
                    if (window.ForumManager) { window.ForumManager.updateUploadProgress(100); setTimeout(() => window.ForumManager.hideUploadProgress(), 300); }
                    const bgImageData = event.target.result;
                    this.setSetting('bgImage', bgImageData);
                    localStorage.setItem('chatBgImageName', file.name);

                    this.applyBgImage(bgImageData);
                    this.updateBgImagePreview(bgImageData);

                    const bgImageName = document.getElementById('bgImageName');
                    if (bgImageName) {
                        bgImageName.textContent = file.name;
                    }
                };
                reader.onerror = () => {
                    if (window.ForumManager) window.ForumManager.hideUploadProgress();
                };
                reader.readAsDataURL(file);
                
                e.target.value = '';
            });
        }
        
        if (resetBtn) {
            resetBtn.addEventListener('click', () => {
                this.setSetting('bgImage', '');
                localStorage.removeItem('chatBgImageName');
                
                this.removeBgImage();
                this.updateBgImagePreview('');
                
                const bgImageName = document.getElementById('bgImageName');
                if (bgImageName) {
                    bgImageName.textContent = '未设置';
                }
            });
        }
        
        if (bgPreview) {
            bgPreview.addEventListener('click', () => {
                if (bgInput) {
                    bgInput.click();
                }
            });
        }
    },
    
    applyBgImage(imageData) {
        const chatArea = document.querySelector('.chat-area');
        if (!chatArea) return;
        
        chatArea.style.backgroundImage = `url(${imageData})`;
        chatArea.style.backgroundSize = 'cover';
        chatArea.style.backgroundPosition = 'center';
        chatArea.style.backgroundRepeat = 'no-repeat';
        chatArea.style.backgroundAttachment = 'fixed';
    },
    
    removeBgImage() {
        const chatArea = document.querySelector('.chat-area');
        if (!chatArea) return;
        
        chatArea.style.backgroundImage = '';
        chatArea.style.backgroundSize = '';
        chatArea.style.backgroundPosition = '';
        chatArea.style.backgroundRepeat = '';
        chatArea.style.backgroundAttachment = '';
    },
    
    updateBgImagePreview(imageData) {
        const placeholder = document.getElementById('bgImagePlaceholder');
        const previewImg = document.getElementById('bgImagePreviewImg');
        
        if (!placeholder || !previewImg) return;
        
        if (imageData) {
            placeholder.style.display = 'none';
            previewImg.src = imageData;
            previewImg.style.display = 'block';
        } else {
            placeholder.style.display = 'flex';
            previewImg.src = '';
            previewImg.style.display = 'none';
        }
    },
    
    initPlugins() {
        const uploadInput = document.getElementById('pluginUploadInput');
        if (uploadInput) {
            uploadInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    const event = new CustomEvent('plugin:upload', { detail: { file } });
                    document.dispatchEvent(event);
                }
                e.target.value = '';
            });
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SettingsManager;
} else {
    window.SettingsManager = SettingsManager;
    window.settings = SettingsManager;
}

