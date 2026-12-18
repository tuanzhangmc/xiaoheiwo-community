class LXHPlayer {
    constructor(container, options = {}) {
        this.container = typeof container === 'string' ? document.querySelector(container) : container;
        if (!this.container) {
            console.error('LXHPlayer: Container not found');
            return;
        }
        
        this.options = {
            src: options.src || '',
            poster: options.poster || '',
            autoplay: options.autoplay || false,
            loop: options.loop || false,
            initialVolume: options.initialVolume ?? 1,
            initialRate: options.initialRate || 1,
            preload: options.preload || 'metadata',
            bufferTarget: options.bufferTarget || 10,
            ...options
        };
        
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
    
    init() {
        this.container.classList.add('lxh-player');
        this.container.innerHTML = `
            <video 
                ${this.options.poster ? `poster="${this.options.poster}"` : ''} 
                ${this.options.autoplay ? 'autoplay' : ''} 
                ${this.options.loop ? 'loop' : ''}
                preload="${this.options.preload}">
                <source src="${this.options.src}" type="video/mp4">
                您的浏览器不支持HTML5视频播放
            </video>
            <div class="loading-spinner"></div>
            <div class="center-play">
                <svg viewBox="0 0 24  24"><path d="M8 5v14l11-7z"/></svg>
            </div>
            <div class="buffer-info" id="bufferInfo">缓冲: 0s</div>
            <div class="network-status" id="networkStatus">
                <span class="status-dot"></span>
                <span class="status-text">检测中...</span>
            </div>
            <div class="player-controls">
                <div class="progress-bar">
                    <div class="progress-buffered" id="progressBuffered"></div>
                    <div class="progress-filled"></div>
                    <div class="progress-handle"></div>
                </div>
                <div class="controls-row">
                    <button class="control-btn play-btn" title="播放/暂停">
                        <svg class="play-icon" viewBox="0 0 24  24"><path d="M8 5v14l11-7z"/></svg>
                        <svg class="pause-icon" viewBox="0 0 24  24" style="display:none"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                    </button>
                    <div class="time-display">
                        <span class="current">0:00</span>
                        <span class="separator">/</span>
                        <span class="duration">0:00</span>
                    </div>
                    <div class="volume-control">
                        <button class="control-btn mute-btn" title="静音">
                            <svg class="volume-icon" viewBox="0 0 24  24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
                            <svg class="mute-icon" viewBox="0 0 24  24" style="display:none"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>
                        </button>
                        <div class="volume-slider">
                            <input type="range" min="0" max="1" step="0.1" value="1">
                        </div>
                    </div>
                    <div class="spacer"></div>
                    <div class="speed-menu">
                        <button class="speed-btn" title="播放速度">1x</button>
                        <div class="speed-options">
                            <button data-speed="0.5">0.5x</button>
                            <button data-speed="0.75">0.75x</button>
                            <button data-speed="1" class="active">1x</button>
                            <button data-speed="1.25">1.25x</button>
                            <button data-speed="1.5">1.5x</button>
                            <button data-speed="2">2x</button>
                        </div>
                    </div>
                    <button class="control-btn download-btn" title="下载视频">
                        <svg viewBox="0 0 24  24"><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                    </button>
                    <button class="control-btn fullscreen-btn" title="全屏">
                        <svg viewBox="0 0 24  24"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>
                    </button>
                </div>
            </div>
        `;
        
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
    
    initNetworkDetection() {
        if (navigator.connection) {
            const updateStatus = () => {
                const conn = navigator.connection;
                const effectiveType = conn.effectiveType || '4g';
                const downlink = conn.downlink || 10;
                
                this.updateNetworkStatus(effectiveType, downlink);
                this.updateAdaptiveBuffer(downlink);
            };
            
            updateStatus();
            
            if (navigator.connection.addEventListener) {
                navigator.connection.addEventListener('change', updateStatus);
            }
        } else {
            this.updateNetworkStatus('4g', 10);
        }
    }
    
    updateNetworkStatus(effectiveType, downlink) {
        let status, text;
        
        if (downlink >= 5) {
            status = 'good';
            text = `${effectiveType.toUpperCase()} · ${downlink}Mbps`;
        } else if (downlink >= 1) {
            status = 'medium';
            text = `${effectiveType.toUpperCase()} · ${downlink}Mbps`;
        } else if (downlink > 0) {
            status = 'poor';
            text = `${effectiveType.toUpperCase()} · ${downlink}Mbps`;
        } else {
            status = 'offline';
            text = '离线';
        }
        
        this.networkStatus = status;
        this.networkStatusEl.className = `network-status ${status}`;
        this.networkStatusText.textContent = text;
    }
    
    updateAdaptiveBuffer(downlink) {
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
    
    bindEvents() {
        this.video.addEventListener('click', () => this.togglePlay());
        this.video.addEventListener('play', () => this.onPlay());
        this.video.addEventListener('pause', () => this.onPause());
        this.video.addEventListener('timeupdate', () => this.onTimeUpdate());
        this.video.addEventListener('loadedmetadata', () => this.onLoadedMetadata());
        this.video.addEventListener('waiting', () => this.onWaiting());
        this.video.addEventListener('playing', () => this.onPlaying());
        this.video.addEventListener('canplay', () => this.onPlaying());
        this.video.addEventListener('canplaythrough', () => this.onCanPlayThrough());
        this.video.addEventListener('volumechange', () => this.onVolumeChange());
        this.video.addEventListener('ended', () => this.onEnded());
        this.video.addEventListener('progress', () => this.onProgress());
        this.video.addEventListener('stalled', () => this.onStalled());
        this.video.addEventListener('suspend', () => this.onSuspend());
        this.video.addEventListener('error', () => this.onError());
        
        this.playBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.togglePlay();
        });
        
        this.centerPlay.addEventListener('click', (e) => {
            e.stopPropagation();
            this.play();
        });
        
        this.initProgressDrag();
        
        this.muteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleMute();
        });
        
        this.volumeSlider.addEventListener('input', (e) => {
            this.updateVolume(parseFloat(e.target.value));
        });
        
        this.speedBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.speedMenu.classList.toggle('active');
        });
        
        this.speedOptions.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const speed = parseFloat(btn.dataset.speed);
                this.setPlaybackRate(speed);
                this.speedMenu.classList.remove('active');
            });
        });
        
        document.addEventListener('click', (e) => {
            if (!this.speedMenu.contains(e.target)) {
                this.speedMenu.classList.remove('active');
            }
        });
        
        this.downloadBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.downloadVideo();
        });
        
        this.fullscreenBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            this.toggleFullscreen();
        });
        
        document.addEventListener('keydown', (e) => {
            if (!this.isContainerFocused()) return;
            
            switch(e.key) {
                case ' ':
                    e.preventDefault();
                    this.togglePlay();
                    break;
                case 'ArrowLeft':
                    e.preventDefault();
                    this.seekBy(-5);
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    this.seekBy(5);
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    this.updateVolume(Math.min(1, this.volume + 0.1));
                    break;
                case 'ArrowDown':
                    e.preventDefault();
                    this.updateVolume(Math.max(0, this.volume - 0.1));
                    break;
                case 'm':
                case 'M':
                    this.toggleMute();
                    break;
                case 'f':
                case 'F':
                    this.toggleFullscreen();
                    break;
            }
        });
        
        this.container.addEventListener('dblclick', () => {
            this.toggleFullscreen();
        });
    }
    
    isContainerFocused() {
        return this.container.contains(document.activeElement) || 
               document.activeElement === document.body;
    }
    
    play() {
        const p = this.video.play();
        p.catch(err => {
            console.log('Playback failed:', err);
            if (err.name === 'NotAllowedError') {
                this.showCenterPlay();
            }
        });
        return p;
    }
    
    pause() {
        this.video.pause();
    }
    
    togglePlay() {
        if (this.isPlaying) {
            this.pause();
        } else {
            this.play();
        }
    }
    
    showCenterPlay() {
        this.centerPlay.style.opacity = '1';
    }
    
    onPlay() {
        this.isPlaying = true;
        this.container.classList.add('playing');
        this.container.classList.remove('paused');
        this.playIcon.style.display = 'none';
        this.pauseIcon.style.display = 'block';
    }
    
    onPause() {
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
    
    onTimeUpdate() {
        this.currentTime = this.video.currentTime;
        
        if (this.isDragging) {
            this.currentTimeEl.textContent = this.formatTime(this.currentTime);
            return;
        }
        
        if (this.duration > 0 && !isNaN(this.duration)) {
            const progress = (this.currentTime / this.duration) * 100;
            this.progressFilled.style.width = progress + '%';
            this.progressHandle.style.left = progress + '%';
            this.progressHandle.style.opacity = '1';
        }
        this.currentTimeEl.textContent = this.formatTime(this.currentTime);
        
        this.updateBufferInfo();
    }
    
    updateBufferInfo() {
        try {
            if (this.video.buffered.length > 0) {
                const bufferedEnd = this.video.buffered.end(this.video.buffered.length - 1);
                const bufferedAhead = bufferedEnd - this.currentTime;
                this.bufferedEnd = bufferedEnd;
                
                this.bufferInfo.textContent = `缓冲: ${Math.max(0, bufferedAhead).toFixed(1)}s`;
                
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
                this._bufferHideTimer = setTimeout(() => {
                    if (this.container) {
                        this.container.classList.remove('show-buffer');
                    }
                }, 2000);
            }
        } catch (e) {
        }
    }
    
    onProgress() {
        try {
            if (this.video.buffered.length > 0 && this.duration > 0) {
                const bufferedEnd = this.video.buffered.end(this.video.buffered.length - 1);
                const bufferedPercent = (bufferedEnd / this.duration) * 100;
                this.progressBuffered.style.width = Math.min(100, bufferedPercent) + '%';
            }
        } catch (e) {
        }
    }
    
    onLoadedMetadata() {
        this.duration = this.video.duration;
        if (!isNaN(this.duration) && this.duration > 0) {
            this.durationEl.textContent = this.formatTime(this.duration);
        }
    }
    
    onWaiting() {
        if (!this.isPlaying) return;
        this.isLoading = true;
        if (this.loadingTimer) {
            clearTimeout(this.loadingTimer);
        }
        this.loadingTimer = setTimeout(() => {
            if (this.isLoading && this.isPlaying) {
                this.container.classList.add('loading');
            }
        }, 800);
    }
    
    onPlaying() {
        this.isLoading = false;
        if (this.loadingTimer) {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        this.container.classList.remove('loading');
    }
    
    onCanPlay() {
        this.isLoading = false;
        if (this.loadingTimer) {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        this.container.classList.remove('loading');
    }
    
    onCanPlayThrough() {
        this.isLoading = false;
        if (this.loadingTimer) {
            clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        this.container.classList.remove('loading');
    }
    
    onStalled() {
        if (!this.isPlaying) return;
        if (this.loadingTimer) {
            clearTimeout(this.loadingTimer);
        }
        this.loadingTimer = setTimeout(() => {
            if (this.isPlaying) {
                this.container.classList.add('loading');
                this.networkStatusEl.className = 'network-status poor';
                this.networkStatusText.textContent = '加载缓慢...';
            }
        }, 1000);
    }
    
    onSuspend() {
    }
    
    onError() {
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
    
    onVolumeChange() {
        this.volume = this.video.volume;
        this.isMuted = this.video.muted;
        this.volumeSlider.value = this.isMuted ? 0 : this.volume;
        this.volumeIcon.style.display = this.isMuted || this.volume === 0 ? 'none' : 'block';
        this.muteIcon.style.display = this.isMuted || this.volume === 0 ? 'block' : 'none';
    }
    
    onEnded() {
        if (this.options.loop) {
            this.video.currentTime = 0;
            this.play();
        }
    }
    
    seekTo(e) {
        const rect = this.progressBar.getBoundingClientRect();
        const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const newTime = percent * this.duration;
        this.video.currentTime = newTime;
    }
    
    seekBy(seconds) {
        const newTime = Math.max(0, Math.min(this.duration, this.video.currentTime + seconds));
        this.video.currentTime = newTime;
    }
    
    updateVolume(vol) {
        this.volume = Math.max(0, Math.min(1, vol));
        this.video.volume = this.volume;
        this.video.muted = this.volume === 0;
    }
    
    toggleMute() {
        this.video.muted = !this.video.muted;
        if (!this.video.muted && this.volume === 0) {
            this.updateVolume(0.5);
        }
    }
    
    setPlaybackRate(rate) {
        this.playbackRate = rate;
        this.video.playbackRate = rate;
        this.speedBtn.textContent = rate + 'x';
        this.speedOptions.querySelectorAll('button').forEach(btn => {
            btn.classList.toggle('active', parseFloat(btn.dataset.speed) === rate);
        });
    }
    
    toggleFullscreen() {
        if (document.fullscreenElement) {
            document.exitFullscreen();
            this.container.classList.remove('fullscreen');
        } else {
            // 捕获拒绝：requestFullscreen 返回 Promise，失败时避免未处理的 rejection
            const p = this.container.requestFullscreen();
            if (p && typeof p.catch === 'function') {
                p.catch(err => console.error('全屏请求被拒绝:', err));
            }
            this.container.classList.add('fullscreen');
        }
    }
    
    formatTime(seconds) {
        if (!seconds || isNaN(seconds)) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
    
    setSrc(src) {
        this.options.src = src;
        this.clearHls();
        const hlsUrl = this.resolveHls(src);
        if (hlsUrl) {
            this.loadHls(hlsUrl);
        } else {
            this.video.src = src;
            this.video.load();
        }
        this.progressBuffered.style.width = '0%';
    }

    resolveHls(src) {
        const map = window.LXH_HLS_MAP;
        if (!map || !src) return '';
        let key = src.split('?')[0].split('#')[0];
        try { key = decodeURIComponent(key); } catch (e) {}
        if (map[key]) return map[key];
        for (const k in map) {
            if (key.endsWith(k)) return map[k];
        }
        return '';
    }

    clearHls() {
        if (this.hls) {
            try { this.hls.destroy(); } catch (e) {}
            this.hls = null;
        }
        this.hlsActive = false;
    }

    loadHls(hlsUrl) {
        const video = this.video;
        const Hls = window.Hls;
        const canNative = !!video.canPlayType('application/vnd.apple.mpegurl');
        Array.prototype.forEach.call(video.querySelectorAll('source'), s => s.remove());
        video.removeAttribute('src');

        if (Hls && Hls.isSupported() && !canNative) {
            const wasPlaying = !video.paused;
            const hls = new Hls({
                maxBufferLength: 30,
                maxMaxBufferLength: 60,
                backBufferLength: 30,
                enableWorker: true
            });
            this.hls = hls;
            this.hlsActive = true;
            hls.on(Hls.Events.ERROR, (evt, data) => {
                if (!data || !data.fatal) return;
                console.warn('[LXHPlayer] HLS 播放失败，回退 MP4:', data.type, data.details);
                this.clearHls();
                video.src = this.options.src;
                video.load();
                if (wasPlaying) video.play().catch(() => {});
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
    
    setPoster(poster) {
        this.options.poster = poster;
        this.video.poster = poster;
    }
    
    initProgressDrag() {
        let isDragging = false;
        let lastPercent = 0;
        
        const getPercentFromX = (clientX) => {
            const rect = this.progressBar.getBoundingClientRect();
            return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        };
        
        const updateUI = (percent) => {
            if (this.duration > 0 && !isNaN(this.duration)) {
                this.progressFilled.style.width = (percent * 100) + '%';
                this.progressHandle.style.left = (percent * 100) + '%';
                this.currentTimeEl.textContent = this.formatTime(percent * this.duration);
            }
        };
        
        this.progressBar.addEventListener('mousedown', (e) => {
            isDragging = true;
            this.isDragging = true;
            this.container.classList.add('dragging');
            lastPercent = getPercentFromX(e.clientX);
            updateUI(lastPercent);
            
            const onMove = (moveEvent) => {
                if (!isDragging) return;
                moveEvent.preventDefault();
                lastPercent = getPercentFromX(moveEvent.clientX);
                updateUI(lastPercent);
            };
            
            const onUp = () => {
                if (!isDragging) return;
                isDragging = false;
                this.isDragging = false;
                this.container.classList.remove('dragging');
                document.removeEventListener('mousemove', onMove);
                document.removeEventListener('mouseup', onUp);
                
                if (this.duration > 0 && !isNaN(this.duration)) {
                    this.video.currentTime = lastPercent * this.duration;
                }
            };
            
            document.addEventListener('mousemove', onMove);
            document.addEventListener('mouseup', onUp);
        });
        
        this.progressBar.addEventListener('touchstart', (e) => {
            isDragging = true;
            this.isDragging = true;
            this.container.classList.add('dragging');
            const touch = e.touches[0];
            lastPercent = getPercentFromX(touch.clientX);
            updateUI(lastPercent);
            
            const onMove = (moveEvent) => {
                if (!isDragging) return;
                moveEvent.preventDefault();
                const touchMove = moveEvent.touches[0];
                lastPercent = getPercentFromX(touchMove.clientX);
                updateUI(lastPercent);
            };
            
            const onEnd = () => {
                if (!isDragging) return;
                isDragging = false;
                this.isDragging = false;
                this.container.classList.remove('dragging');
                document.removeEventListener('touchmove', onMove);
                document.removeEventListener('touchend', onEnd);
                
                if (this.duration > 0 && !isNaN(this.duration)) {
                    this.video.currentTime = lastPercent * this.duration;
                }
            };
            
            document.addEventListener('touchmove', onMove, { passive: false });
            document.addEventListener('touchend', onEnd);
        });
        
        this.progressBar.addEventListener('click', (e) => {
            const percent = getPercentFromX(e.clientX);
            if (this.duration > 0 && !isNaN(this.duration)) {
                this.video.currentTime = percent * this.duration;
            }
        });
    }
    
    downloadVideo() {
        if (!this.options.src) {
            console.warn('没有可下载的视频');
            return;
        }
        
        const videoUrl = this.options.src;
        const videoName = decodeURIComponent(videoUrl.split('/').pop().split('?')[0]) || 'video.mp4';
        
        const showDownloadToast = (message, isError = false) => {
            const existing = document.getElementById('lxhDownloadToast');
            if (existing) existing.remove();
            
            const toast = document.createElement('div');
            toast.id = 'lxhDownloadToast';
            toast.style.cssText = `
                position: fixed; bottom: 80px; left: 50%;
                transform: translateX(-50%);
                background: ${isError ? '#ef4444' : '#22c55e'};
                color: white; padding: 10px 20px; border-radius: 8px;
                font-size: 14px; font-weight: 500;
                z-index: 9999; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
                transition: opacity 0.3s;
            `;
            toast.textContent = message;
            document.body.appendChild(toast);
            setTimeout(() => {
                toast.style.opacity = '0';
                setTimeout(() => toast.remove(), 300);
            }, 2500);
        };
        
        fetch(videoUrl, { mode: 'cors' })
            .then(response => {
                if (!response.ok) throw new Error('网络请求失败');
                return response.blob();
            })
            .then(blob => {
                const blobUrl = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = blobUrl;
                a.download = videoName;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                showDownloadToast('下载已开始');
            })
            .catch(() => {
                const a = document.createElement('a');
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
    
    destroy() {
        this.video.pause();
        this.clearHls();
        this.video.src = '';
        this.container.innerHTML = '';
    }
}

// HLS 分片映射：/video/hls-map.json 由服务器切片脚本生成
// 形如 { "/video/罗小黑战记TV版/1.mp4": "/video/hls/罗小黑战记TV版__1/index.m3u8" }
(function loadHlsMap() {
    const MAP_URL = '/video/hls-map.json';
    const load = () => {
        fetch(MAP_URL, { cache: 'no-cache' })
            .then(res => (res.ok ? res.json() : {}))
            .then(map => { window.LXH_HLS_MAP = map || {}; })
            .catch(() => { window.LXH_HLS_MAP = window.LXH_HLS_MAP || {}; });
    };
    load();
    window.LXH_HLS_MAP_RELOAD = load;
})();

window.LXHPlayer = LXHPlayer;
