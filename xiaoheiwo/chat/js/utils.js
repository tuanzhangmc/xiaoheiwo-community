const Utils = {
    
    formatTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const hours = date.getHours().toString().padStart(2, '0');
        const minutes = date.getMinutes().toString().padStart(2, '0');
        const time = `${hours}:${minutes}`;

        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const msgDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const diffDays = Math.round((today - msgDate) / 86400000);

        const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

        if (diffDays === 0) {
            return `${weekdays[date.getDay()]} ${time}`;
        } else if (diffDays === 1) {
            return `昨天 ${time}`;
        } else if (diffDays < 7) {
            return `${weekdays[date.getDay()]} ${time}`;
        } else {
            return `${date.getMonth() + 1}/${date.getDate()} ${time}`;
        }
    },

    formatDateTime(timestamp) {
        const date = new Date(timestamp);
        const year = date.getFullYear();
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');
        const hours = date.getHours().toString().padStart(2, '0');
        const minutes = date.getMinutes().toString().padStart(2, '0');
        return `${year}-${month}-${day} ${hours}:${minutes}`;
    },

    generateId() {
        return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    },

    debounce(func, delay) {
        let timeoutId;
        return function(...args) {
            clearTimeout(timeoutId);
            timeoutId = setTimeout(() => func.apply(this, args), delay);
        };
    },

    throttle(func, limit) {
        let inThrottle;
        return function(...args) {
            if (!inThrottle) {
                func.apply(this, args);
                inThrottle = true;
                setTimeout(() => inThrottle = false, limit);
            }
        };
    },

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    },

    // 头衔徽章 HTML（类似 QQ 的昵称旁小标签），无头衔时返回空串
    renderTitleBadge(title) {
        if (!title) return '';
        return '<span class="user-title-badge">' + this.escapeHtml(String(title)) + '</span>';
    },

    unescapeHtml(html) {
        const div = document.createElement('div');
        div.innerHTML = html;
        return div.textContent || div.innerText || '';
    },

    deepClone(obj) {
        if (obj === null || typeof obj !== 'object') {
            return obj;
        }
        if (obj instanceof Date) {
            return new Date(obj.getTime());
        }
        if (obj instanceof Array) {
            return obj.map(item => this.deepClone(item));
        }
        if (typeof obj === 'object') {
            const clonedObj = {};
            for (const key in obj) {
                if (obj.hasOwnProperty(key)) {
                    clonedObj[key] = this.deepClone(obj[key]);
                }
            }
            return clonedObj;
        }
    },

    isEmptyObject(obj) {
        return Object.keys(obj).length === 0 && obj.constructor === Object;
    },

    getRandomColor() {
        const letters = '0123456789ABCDEF';
        let color = '#';
        for (let i = 0; i < 6; i++) {
            color += letters[Math.floor(Math.random() * 16)];
        }
        return color;
    },

    isMobileDevice() {
        return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    },

    playNotificationSound() {
        try {
            // 复用单个 Audio 实例，避免每次通知都新建 Audio 元素
            if (!this._notificationAudio) {
                this._notificationAudio = new Audio('/xiaoheiwo/chat/assets/sounds/notification.mp3');
                this._notificationAudio.volume = 0.5;
            }
            const audio = this._notificationAudio;
            audio.pause();
            audio.currentTime = 0;
            audio.play().catch(() => {});
        } catch (error) {
        }
    },

    showDesktopNotification(title, body) {
        if (!('Notification' in window)) {
            return;
        }

        if (Notification.permission === 'granted') {
            new Notification(title, {
                body: body,
                icon: 'assets/icons/favicon.ico'
            });
        } else if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(permission => {
                if (permission === 'granted') {
                    new Notification(title, {
                        body: body,
                        icon: 'assets/icons/favicon.ico'
                    });
                }
            });
        }
    },

    getFileExtension(filename) {
        return filename.slice((filename.lastIndexOf('.') - 1 >>> 0) + 2);
    },

    getFileIcon(filename) {
        const ext = this.getFileExtension(filename).toLowerCase();
        const iconMap = {
            pdf: 'fas fa-file-pdf',
            doc: 'fas fa-file-word', docx: 'fas fa-file-word',
            xls: 'fas fa-file-excel', xlsx: 'fas fa-file-excel',
            ppt: 'fas fa-file-powerpoint', pptx: 'fas fa-file-powerpoint',
            jpg: 'fas fa-file-image', jpeg: 'fas fa-file-image',
            png: 'fas fa-file-image', gif: 'fas fa-file-image',
            bmp: 'fas fa-file-image', svg: 'fas fa-file-image',
            mp4: 'fas fa-file-video', avi: 'fas fa-file-video',
            mov: 'fas fa-file-video', wmv: 'fas fa-file-video',
            flv: 'fas fa-file-video', mkv: 'fas fa-file-video',
            mp3: 'fas fa-file-audio', wav: 'fas fa-file-audio',
            flac: 'fas fa-file-audio', aac: 'fas fa-file-audio',
            ogg: 'fas fa-file-audio',
            zip: 'fas fa-file-archive', rar: 'fas fa-file-archive',
            '7z': 'fas fa-file-archive', tar: 'fas fa-file-archive',
            gz: 'fas fa-file-archive',
            txt: 'fas fa-file-alt', md: 'fas fa-file-alt',
            js: 'fas fa-file-code', ts: 'fas fa-file-code',
            html: 'fas fa-file-code', css: 'fas fa-file-code',
            json: 'fas fa-file-code', py: 'fas fa-file-code',
            java: 'fas fa-file-code', c: 'fas fa-file-code',
            cpp: 'fas fa-file-code', h: 'fas fa-file-code'
        };
        return iconMap[ext] || 'fas fa-file';
    },

    formatFileSize(bytes) {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB', 'GB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    },

    isWebSocketSupported() {
        return 'WebSocket' in window || 'MozWebSocket' in window;
    },

    isLocalStorageSupported() {
        try {
            const item = '__localStorage_test__';
            localStorage.setItem(item, item);
            localStorage.removeItem(item);
            return true;
        } catch (error) {
            return false;
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = Utils;
} else {
    window.Utils = Utils;
}

