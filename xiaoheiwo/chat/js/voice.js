const VoiceManager = {
    
    mediaRecorder: null,
    
    
    audioChunks: [],
    
    
    isRecording: false,
    
    
    recordingStartTime: null,
    
    
    recordingTimer: null,
    
    
    init() {
        this.setupEventListeners();
    },
    
    
    setupEventListeners() {
        
        const voiceBtn = document.getElementById('voiceBtn');
        if (voiceBtn) {
            voiceBtn.addEventListener('mousedown', () => this.startRecording());
            voiceBtn.addEventListener('mouseup', () => this.stopRecording());
            voiceBtn.addEventListener('mouseleave', () => this.stopRecording());
            
            
            voiceBtn.addEventListener('touchstart', (e) => {
                e.preventDefault();
                this.startRecording();
            });
            voiceBtn.addEventListener('touchend', (e) => {
                e.preventDefault();
                this.stopRecording();
            });
        }
        
        
        const cancelRecordingBtn = document.getElementById('cancelRecordingBtn');
        if (cancelRecordingBtn) {
            cancelRecordingBtn.addEventListener('click', () => this.cancelRecording());
        }
        
        
        const stopRecordingBtn = document.getElementById('stopRecordingBtn');
        if (stopRecordingBtn) {
            stopRecordingBtn.addEventListener('click', () => this.stopRecording());
        }
    },
    
    
    async startRecording() {
        if (this.isRecording) return;
        
        try {
            
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            
            
            this.mediaRecorder = new MediaRecorder(stream);
            this.audioChunks = [];
            
            
            this.mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    this.audioChunks.push(event.data);
                }
            };
            
            
            this.mediaRecorder.onstop = () => {
                
                stream.getTracks().forEach(track => track.stop());
            };
            
            
            this.mediaRecorder.start();
            this.isRecording = true;
            this.recordingStartTime = Date.now();
            
            
            this.showRecordingPanel();
            
            
            this.startRecordingTimer();
            
        } catch (error) {
            console.error('获取麦克风权限失败:', error);
            alert('无法访问麦克风，请检查权限设置');
        }
    },
    
    
    stopRecording() {
        if (!this.isRecording || !this.mediaRecorder) return;
        
        
        this.mediaRecorder.stop();
        this.isRecording = false;
        
        
        this.stopRecordingTimer();
        
        
        this.hideRecordingPanel();
        
        
        this.processRecording();
    },
    
    
    cancelRecording() {
        if (this.isRecording && this.mediaRecorder) {
            this.mediaRecorder.stop();
        }
        
        this.isRecording = false;
        this.audioChunks = [];
        this.stopRecordingTimer();
        this.hideRecordingPanel();
    },
    
    
    showRecordingPanel() {
        const recordingPanel = document.getElementById('voiceRecordingPanel');
        if (recordingPanel) {
            recordingPanel.classList.add('show');
        }
    },
    
    
    hideRecordingPanel() {
        const recordingPanel = document.getElementById('voiceRecordingPanel');
        if (recordingPanel) {
            recordingPanel.classList.remove('show');
        }
    },
    
    
    startRecordingTimer() {
        
        this.stopRecordingTimer();
        
        const updateTimer = () => {
            if (!this.recordingStartTime) return;
            
            const now = Date.now();
            const elapsed = Math.floor((now - this.recordingStartTime) / 1000);
            const minutes = Math.floor(elapsed / 60).toString().padStart(2, '0');
            const seconds = (elapsed % 60).toString().padStart(2, '0');
            
            const recordingTimeElement = document.getElementById('recordingTime');
            if (recordingTimeElement) {
                recordingTimeElement.textContent = `${minutes}:${seconds}`;
            }
        };
        
        
        updateTimer();
        
        
        this.recordingTimer = setInterval(updateTimer, 1000);
    },
    
    
    stopRecordingTimer() {
        if (this.recordingTimer) {
            clearInterval(this.recordingTimer);
            this.recordingTimer = null;
        }
        
        
        const recordingTimeElement = document.getElementById('recordingTime');
        if (recordingTimeElement) {
            recordingTimeElement.textContent = '00:00';
        }
    },
    
    
    processRecording() {
        if (this.audioChunks.length === 0) return;
        
        
        const audioBlob = new Blob(this.audioChunks, { type: 'audio/webm' });
        
        
        const reader = new FileReader();
        reader.onload = (event) => {
            const audioDataUrl = event.target.result;
            
            
            if (ChatManager && typeof ChatManager.sendMessage === 'function') {
                ChatManager.sendMessage(audioDataUrl, 'voice');
            }
        };
        reader.readAsDataURL(audioBlob);
        
        
        this.audioChunks = [];
    },
    
    
    playVoiceMessage(audioDataUrl, playBtn) {
        
        if (this.currentAudio) {
            this.currentAudio.pause();
            this.currentAudio.currentTime = 0;
        }
        
        
        this.currentAudio = new Audio(audioDataUrl);
        
        
        const originalIcon = playBtn.innerHTML;
        playBtn.innerHTML = '<i class="fas fa-pause"></i>';
        playBtn.disabled = true;
        
        this.currentAudio.onended = () => {
            playBtn.innerHTML = originalIcon;
            playBtn.disabled = false;
        };
        
        this.currentAudio.onerror = () => {
            console.error('播放音频失败');
            playBtn.innerHTML = originalIcon;
            playBtn.disabled = false;
        };
        
        
        this.currentAudio.play().catch(error => {
            console.error('播放音频失败:', error);
            playBtn.innerHTML = originalIcon;
            playBtn.disabled = false;
        });
    },
    
    
    createVoiceMessageHTML(message) {
        return `
            <div class="voice-message ${message.isOwn ? 'is-own' : ''}">
                <div class="voice-player">
                    <button class="voice-play-btn" onclick="VoiceManager.playVoiceMessage('${message.content}', this)">
                        <i class="fas fa-play"></i>
                    </button>
                    <div class="voice-waveform">
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                        <div class="wave-bar"></div>
                    </div>
                    <div class="voice-duration">${this.formatDuration(message.duration || 0)}</div>
                </div>
            </div>
        `;
    },
    
    
    formatDuration(seconds) {
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }
};

document.addEventListener('DOMContentLoaded', () => {
    VoiceManager.init();
});

if (typeof module !== 'undefined' && module.exports) {
    module.exports = VoiceManager;
} else {
    window.VoiceManager = VoiceManager;
}
