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

    normalizeTitleColor(color) {
        if (typeof color !== 'string') return '';
        const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(color.trim());
        if (!m) return '';
        let hex = m[1];
        if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
        return '#' + hex.toLowerCase();
    },

    shadeTitleColor(hex, amount) {
        const n = parseInt(hex.slice(1), 16);
        return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
            const next = amount >= 0 ? v + (255 - v) * amount : v * (1 + amount);
            return Math.max(0, Math.min(255, Math.round(next))).toString(16).padStart(2, '0');
        }).join('');
    },

    titleBadgeVars(color) {
        const base = this.normalizeTitleColor(color);
        if (!base) return null;
        return {
            c1: this.shadeTitleColor(base, -0.22),
            c2: this.shadeTitleColor(base, 0.24),
            c3: base
        };
    },

    applyTitleBadgeColor(el, color) {
        if (!el) return;
        const vars = this.titleBadgeVars(color);
        if (!vars) return;
        el.style.setProperty('--tb-c1', vars.c1);
        el.style.setProperty('--tb-c2', vars.c2);
        el.style.setProperty('--tb-c3', vars.c3);
    },

    // 头衔徽章 HTML（渐变斜纹小标签，样式同示例；支持自定义颜色），无头衔时返回空串
    renderTitleBadge(title, color, extraStyle, userId, level) {
        if (!title) return '';
        // 「插件达人」徽章已下线
        if (String(title) === '插件达人') return '';
        const vars = this.titleBadgeVars(color);
        let style = extraStyle ? String(extraStyle) : '';
        if (vars) {
            const custom = '--tb-c1:' + vars.c1 + ';--tb-c2:' + vars.c2 + ';--tb-c3:' + vars.c3;
            style = style ? style + ';' + custom : custom;
        }
        const attrs = (userId ? ' data-badge-user-id="' + this.escapeHtml(String(userId)) + '"' : '')
            + (level ? ' data-level="' + level + '"' : '');
        return '<span class="user-title-badge"' + attrs + (style ? ' style="' + style + '"' : '') + '>' + this.escapeHtml(String(title)) + '</span>';
    },

    // 用户标签：有头衔时等级作为标签内容前缀（LV3 头衔），无头衔时单独显示灰色等级小标签
    renderUserBadges(user, extraStyle) {
        if (!user || typeof user !== 'object') return '';
        const n = Number(user.level);
        const lv = Number.isFinite(n) && n > 0 ? Math.max(1, Math.min(99, Math.floor(n))) : 0;
        const prefix = lv ? 'LV' + lv : '';
        const uid = user.id || user.username || '';
        const title = user.title && String(user.title) !== '插件达人' ? String(user.title) : '';
        if (title) {
            const badge = this.renderTitleBadge(prefix ? prefix + ' ' + title : title, user.titleColor, extraStyle, uid, lv);
            if (badge) return badge;
        }
        if (!prefix) return '';
        const style = extraStyle ? ' style="' + String(extraStyle) + '"' : '';
        const attrs = (uid ? ' data-badge-user-id="' + this.escapeHtml(String(uid)) + '"' : '')
            + ' data-level="' + lv + '"';
        return '<span class="user-level-badge"' + attrs + style + ' title="用户等级 LV' + lv + '">' + prefix + '</span>';
    },

    // 头衔变更即时替换页面上已渲染的标签（无需刷新）
    applyUserBadgeUpdate(userId, title, titleColor) {
        const id = String(userId || '');
        if (!id) return;
        document.querySelectorAll('[data-badge-user-id]').forEach((el) => {
            if (el.id === 'profileTitleBadge' || el.id === 'privateChatTitleBadge') return;
            if (String(el.dataset.badgeUserId || '') !== id) return;
            const lv = Number(el.dataset.level) || 0;
            const extra = el.style.marginLeft === '0px' ? 'margin-left:0' : '';
            const html = this.renderUserBadges({ id: id, title: title, titleColor: titleColor, level: lv }, extra);
            if (html) el.outerHTML = html;
            else el.remove();
        });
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
                this._notificationAudio = new Audio((window.__CHAT_API_BASE || '') + '/xiaoheiwo/chat/assets/sounds/notification.mp3');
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

