/* 账号中心（登录/注册/资料） · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/account.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/js/account-page.js */

    const API = {
        register: '/api/yaoLing/register',
        login: '/api/yaoLing/login',
        logout: '/api/yaoLing/logout',
        verify: '/api/yaoLing/verify',
        user: '/api/yaoLing/user',
        sites: '/api/yaoLing/sites',
        sendCode: '/api/yaoLing/sendCode',
        avatarUpload: '/api/yaoLing/avatar/upload',
        updateNickname: '/api/yaoLing/profile/nickname',
        updatePassword: '/api/yaoLing/profile/password',
        updateEmail: '/api/yaoLing/profile/email',
        sendResetCode: '/api/yaoLing/password/sendResetCode',
        resetPassword: '/api/yaoLing/password/reset',
        siteSubmit: '/api/yaoLing/sites/submit',
        siteList: '/api/yaoLing/sites/list',
        docs: '/api/yaoLing/docs',
        biliBindQr: '/api/yaoLing/bili/bind/qr',
        biliBindPoll: '/api/yaoLing/bili/bind/poll',
        biliBindStatus: '/api/yaoLing/bili/bind/status',
        biliBindUnbind: '/api/yaoLing/bili/bind/unbind',
        mcMine: '/api/yaoLing/mc/mine',
        mcSkin: '/api/yaoLing/mc/skin',
        mcUnbind: '/api/yaoLing/mc/unbind'
    };

    let biliBindTimer = null;
    let biliBindToken = '';

    let currentUser = null;
    let authCodeCountdown = 0;
    let authCodeTimer = null;
    let bindCodeCountdown = 0;
    let bindCodeTimer = null;

    async function apiCall(url, options) {
        const opts = options || {};
        if (opts.body && typeof opts.body === 'object') {
            opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
            opts.body = JSON.stringify(opts.body);
        }
        try {
            const res = await fetch(url, opts);
            return await res.json();
        } catch (e) {
            return { success: false, error: '网络请求失败' };
        }
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function showToast(msg, type) {
        const toast = document.getElementById('toast');
        toast.textContent = msg;
        toast.className = 'toast show' + (type ? ' ' + type : '');
        clearTimeout(showToast._t);
        showToast._t = setTimeout(() => { toast.className = 'toast'; }, 3000);
    }

    function maskEmail(email) {
        if (!email) return '未绑定';
        const parts = String(email).split('@');
        if (parts.length < 2) return email;
        const name = parts[0];
        if (name.length <= 2) return name.charAt(0) + '****@' + parts[1];
        return name.slice(0, 2) + '****' + name.slice(-1) + '@' + parts[1];
    }

    function avatarHtml(user) {
        if (user.avatar) {
            return '<img src="' + escapeHtml(user.avatar) + '" alt="头像" onerror="this.remove()">';
        }
        return escapeHtml((user.nickname || user.username || '?').charAt(0).toUpperCase());
    }


    async function initPage() {
        const res = await apiCall(API.user);
        if (res && res.success && res.user) {
            currentUser = res.user;
        }
        renderUser();
        loadSites();
        loadDocs();
        if (currentUser) loadBiliBind();
        if (currentUser) loadMcBind();
    }

    function renderUser() {
        const guest = document.getElementById('guestPanel');
        const panel = document.getElementById('userPanel');
        if (currentUser) {
            guest.style.display = 'none';
            panel.style.display = 'block';

            const avatarEl = document.getElementById('passAvatar');
            avatarEl.innerHTML = avatarHtml(currentUser);
            document.getElementById('passName').textContent = currentUser.nickname || currentUser.username;
            document.getElementById('passId').textContent = currentUser.id || '-';
            document.getElementById('passEmail').textContent = maskEmail(currentUser.email || '');
            document.getElementById('passLoginCount').textContent = currentUser.loginCount || 0;

            document.getElementById('passAdminLink').style.display = currentUser.isAdmin ? '' : 'none';
            const biliSection = document.getElementById('biliBindSection');
            if (biliSection) biliSection.style.display = '';
            const mcSection = document.getElementById('mcBindSection');
            if (mcSection) mcSection.style.display = '';
        } else {
            guest.style.display = 'block';
            panel.style.display = 'none';
            const biliSection = document.getElementById('biliBindSection');
            if (biliSection) biliSection.style.display = 'none';
            const mcSection = document.getElementById('mcBindSection');
            if (mcSection) mcSection.style.display = 'none';
        }
        renderNavUser();
    }

    function renderNavUser() {
        const area = document.getElementById('userArea');
        if (currentUser) {
            area.innerHTML = '<div class="user-info" style="display:flex;align-items:center;gap:10px;">'
                + '<span style="color:var(--primary-dark);font-weight:500;cursor:pointer;" onclick="openProfile()">'
                + escapeHtml(currentUser.nickname || currentUser.username) + '</span>'
                + '<button class="btn btn-secondary" style="padding:6px 14px;font-size:0.82rem;" onclick="logoutPass()">退出</button>'
                + '</div>';
        } else {
            area.innerHTML = '<button class="btn btn-primary" style="padding:8px 20px;font-size:0.9rem;" onclick="openAuth(\'login\')">登录</button>';
        }
    }

    function openAuth(tab) {
        document.getElementById('authModal').style.display = 'flex';
        switchAuthTab(tab || 'login');
    }
    function closeAuth() {
        document.getElementById('authModal').style.display = 'none';
    }
    function switchAuthTab(tab) {
        document.querySelectorAll('#authModal .auth-tab').forEach(t => {
            t.classList.toggle('active', t.dataset.tab === tab);
        });
        document.querySelectorAll('#authModal .auth-form').forEach(f => f.classList.remove('active'));
        const form = document.getElementById(tab + 'Form');
        if (form) form.classList.add('active');
    }

    function startCodeCountdown(btn) {
        authCodeCountdown = 60;
        btn.disabled = true;
        clearInterval(authCodeTimer);
        btn.textContent = authCodeCountdown + 's 后重发';
        authCodeTimer = setInterval(() => {
            authCodeCountdown--;
            if (authCodeCountdown <= 0) {
                clearInterval(authCodeTimer);
                btn.disabled = false;
                btn.textContent = '发送验证码';
            } else {
                btn.textContent = authCodeCountdown + 's 后重发';
            }
        }, 1000);
    }

    async function sendAuthCode() {
        const email = document.getElementById('regEmail').value.trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            showToast('请输入有效的邮箱地址', 'error');
            return;
        }
        if (authCodeCountdown > 0) return;
        const btn = document.getElementById('regCodeBtn');
        showToast('正在发送验证码...', 'info');
        const res = await apiCall(API.sendCode, { method: 'POST', body: { email: email } });
        if (res && res.success) {
            showToast('验证码已发送，请查收邮箱', 'success');
            startCodeCountdown(btn);
        } else {
            showToast((res && res.error) || '验证码发送失败', 'error');
        }
    }

    async function submitLogin(e) {
        e.preventDefault();
        const username = document.getElementById('loginUsername').value.trim();
        const password = document.getElementById('loginPassword').value;
        if (!username || !password) { showToast('请输入账号和密码', 'error'); return; }
        showToast('正在登录...', 'info');
        const res = await apiCall(API.login, { method: 'POST', body: { username, password } });
        if (res && res.success) {
            currentUser = res.user;
            document.getElementById('loginPassword').value = '';
            closeAuth();
            renderUser();
            loadSites();
            loadMcBind();
            showToast('登录成功，欢迎回来！', 'success');
        } else {
            showToast((res && res.error) || '登录失败', 'error');
        }
    }

    async function submitRegister(e) {
        e.preventDefault();
        const username = document.getElementById('regUsername').value.trim();
        const nickname = document.getElementById('regNickname').value.trim();
        const password = document.getElementById('regPassword').value;
        const password2 = document.getElementById('regPassword2').value;
        const email = document.getElementById('regEmail').value.trim();
        const code = document.getElementById('regCode').value.trim();
        if (!username || username.length < 2) { showToast('账号至少 2 个字符', 'error'); return; }
        if (!nickname) { showToast('请输入昵称', 'error'); return; }
        if (!password || password.length < 6) { showToast('密码至少 6 位', 'error'); return; }
        if (password !== password2) { showToast('两次密码不一致', 'error'); return; }
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showToast('请输入有效邮箱', 'error'); return; }
        if (!code) { showToast('请输入邮箱验证码', 'error'); return; }
        showToast('正在提交注册...', 'info');
        const res = await apiCall(API.register, {
            method: 'POST',
            body: { username, nickname, password, email, code }
        });
        if (res && res.success) {
            showToast('注册成功，请登录', 'success');
            switchAuthTab('login');
            document.getElementById('loginUsername').value = username;
        } else {
            showToast((res && res.error) || '注册失败', 'error');
        }
    }

    async function sendResetCode() {
        const username = document.getElementById('resetUsername').value.trim();
        if (!username) { showToast('请输入通行证账号', 'error'); return; }
        showToast('正在发送验证码...', 'info');
        const res = await apiCall(API.sendResetCode, { method: 'POST', body: { username } });
        if (res && res.success) {
            document.getElementById('resetStep1').style.display = 'none';
            document.getElementById('resetStep2').style.display = 'block';
            showToast('验证码已发送到绑定邮箱', 'success');
        } else {
            showToast((res && res.error) || '验证码发送失败', 'error');
        }
    }

    async function submitResetPassword(e) {
        e.preventDefault();
        const username = document.getElementById('resetUsername').value.trim();
        const code = document.getElementById('resetCode').value.trim();
        const pwd = document.getElementById('resetNewPwd').value;
        const pwd2 = document.getElementById('resetNewPwd2').value;
        if (!code) { showToast('请输入验证码', 'error'); return; }
        if (!pwd || pwd.length < 6) { showToast('新密码至少 6 位', 'error'); return; }
        if (pwd !== pwd2) { showToast('两次输入的新密码不一致', 'error'); return; }
        showToast('正在重置密码...', 'info');
        const res = await apiCall(API.resetPassword, { method: 'POST', body: { username, code, newPassword: pwd } });
        if (res && res.success) {
            closeAuth();
            switchAuthTab('login');
            document.getElementById('loginUsername').value = username;
            document.getElementById('loginPassword').value = '';
            showToast('密码已重置，请用新密码登录', 'success');
        } else {
            showToast((res && res.error) || '密码重置失败', 'error');
        }
    }

    async function logoutPass() {
        await apiCall(API.logout, { method: 'POST' });
        currentUser = null;
        renderUser();
        showToast('已退出登录', 'success');
    }

    function triggerAvatarUpload() {
        const input = document.getElementById('avatarFileInput');
        if (!input) return;
        input.value = '';
        input.click();
    }
    function onAvatarFileChange(e) {
        const file = e.target.files && e.target.files[0];
        if (file) uploadAvatar(file);
    }
    async function uploadAvatar(file) {
        if (!currentUser) { showToast('请先登录', 'error'); return; }
        if (!/^image\//.test(file.type)) { showToast('请选择图片文件', 'error'); return; }
        if (file.size > 2 * 1024 * 1024) { showToast('图片不能超过 2MB', 'error'); return; }
        const reader = new FileReader();
        reader.onload = async (ev) => {
            showToast('正在上传头像...', 'info');
            const res = await apiCall(API.avatarUpload, { method: 'POST', body: { image: ev.target.result } });
            if (res && res.success) {
                currentUser.avatar = res.avatar + '?t=' + Date.now();
                renderUser();
                showToast('头像已更新', 'success');
            } else {
                showToast((res && res.error) || '头像上传失败', 'error');
            }
        };
        reader.readAsDataURL(file);
    }

    function openProfile() {
        if (!currentUser) { showToast('请先登录', 'error'); return; }
        document.getElementById('pfNickname').value = currentUser.nickname || currentUser.username;
        document.getElementById('pfEmail').value = '';
        document.getElementById('pfEmailCode').value = '';
        document.getElementById('pfEmailPwd').value = '';
        document.getElementById('pfOldPwd').value = '';
        document.getElementById('pfNewPwd').value = '';
        document.getElementById('pfNewPwd2').value = '';
        document.getElementById('profileModal').style.display = 'flex';
    }
    function closeProfile() {
        document.getElementById('profileModal').style.display = 'none';
    }

    async function saveNickname() {
        const nickname = document.getElementById('pfNickname').value.trim();
        if (!nickname) { showToast('昵称不能为空', 'error'); return; }
        if (nickname.length > 20) { showToast('昵称不能超过 20 个字符', 'error'); return; }
        const res = await apiCall(API.updateNickname, { method: 'PUT', body: { nickname } });
        if (res && res.success) {
            currentUser = res.user || Object.assign(currentUser, { nickname });
            renderUser();
            showToast('昵称已更新', 'success');
        } else {
            showToast((res && res.error) || '修改失败', 'error');
        }
    }

    async function sendBindCode() {
        const email = document.getElementById('pfEmail').value.trim();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            showToast('请输入有效的新邮箱', 'error');
            return;
        }
        if (bindCodeCountdown > 0) return;
        const btn = document.getElementById('pfEmailCodeBtn');
        const res = await apiCall(API.sendCode, { method: 'POST', body: { email, scenario: 'bind' } });
        if (res && res.success) {
            showToast('验证码已发送到新邮箱', 'success');
            bindCodeCountdown = 60;
            btn.disabled = true;
            clearInterval(bindCodeTimer);
            btn.textContent = bindCodeCountdown + 's 后重发';
            bindCodeTimer = setInterval(() => {
                bindCodeCountdown--;
                if (bindCodeCountdown <= 0) {
                    clearInterval(bindCodeTimer);
                    btn.disabled = false;
                    btn.textContent = '发送验证码';
                } else {
                    btn.textContent = bindCodeCountdown + 's 后重发';
                }
            }, 1000);
        } else {
            showToast((res && res.error) || '验证码发送失败', 'error');
        }
    }

    async function saveEmail() {
        const newEmail = document.getElementById('pfEmail').value.trim();
        const code = document.getElementById('pfEmailCode').value.trim();
        const password = document.getElementById('pfEmailPwd').value;
        if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { showToast('请输入有效的新邮箱', 'error'); return; }
        if (!code) { showToast('请输入验证码', 'error'); return; }
        if (!password) { showToast('请输入当前密码', 'error'); return; }
        const res = await apiCall(API.updateEmail, { method: 'PUT', body: { newEmail, code, password } });
        if (res && res.success) {
            currentUser.email = newEmail;
            renderUser();
            showToast('邮箱已更新', 'success');
        } else {
            showToast((res && res.error) || '邮箱更新失败', 'error');
        }
    }

    async function savePassword() {
        const oldPassword = document.getElementById('pfOldPwd').value;
        const newPassword = document.getElementById('pfNewPwd').value;
        const newPassword2 = document.getElementById('pfNewPwd2').value;
        if (!oldPassword) { showToast('请输入当前密码', 'error'); return; }
        if (!newPassword || newPassword.length < 6) { showToast('新密码至少 6 位', 'error'); return; }
        if (newPassword !== newPassword2) { showToast('两次输入的新密码不一致', 'error'); return; }
        const res = await apiCall(API.updatePassword, { method: 'PUT', body: { oldPassword, newPassword } });
        if (res && res.success) {
            currentUser = null;
            closeProfile();
            renderUser();
            showToast('密码已修改，请重新登录', 'success');
        } else {
            showToast((res && res.error) || '修改失败', 'error');
        }
    }

    async function loadBiliBind() {
        if (!currentUser) return;
        const res = await apiCall(API.biliBindStatus);
        if (!res || !res.success) return;
        renderBiliBind(res);
    }

    function renderBiliBind(res) {
        const avatarEl = document.getElementById('biliBindAvatar');
        const nameEl = document.getElementById('biliBindName');
        const stateEl = document.getElementById('biliBindState');
        const updatedEl = document.getElementById('biliBindUpdated');
        const bindBtn = document.getElementById('biliBindBtn');
        const unbindBtn = document.getElementById('biliUnbindBtn');
        if (!avatarEl) return;

        if (!res.bound) {
            avatarEl.innerHTML = 'B';
            nameEl.textContent = '未绑定 B 站';
            stateEl.textContent = '未绑定（使用默认登录）';
            stateEl.style.color = '';
            updatedEl.textContent = '-';
            bindBtn.textContent = '绑定 B 站';
            unbindBtn.style.display = 'none';
            return;
        }
        avatarEl.innerHTML = res.face
            ? '<img src="' + escapeHtml(res.face) + '" alt="" referrerpolicy="no-referrer" onerror="this.remove()">'
            : 'B';
        nameEl.textContent = (res.uname || 'B 站用户') + (res.mid ? '（UID ' + res.mid + '）' : '');
        stateEl.textContent = res.invalid ? '登录已过期，请重新扫码' : '已绑定，可复用 B 站登录';
        stateEl.style.color = res.invalid ? '#c0392b' : '';
        updatedEl.textContent = res.updatedAt ? new Date(res.updatedAt).toLocaleString('zh-CN') : '-';
        bindBtn.textContent = res.invalid ? '重新扫码绑定' : '更换绑定账号';
        unbindBtn.style.display = '';
    }

    async function openBiliBind() {
        if (!currentUser) { showToast('请先登录通行证', 'error'); return; }
        document.getElementById('biliBindModal').style.display = 'flex';
        const box = document.getElementById('biliQrBox');
        const tip = document.getElementById('biliBindTip');
        box.innerHTML = '<p style="color:var(--text-light);">正在生成二维码…</p>';
        tip.className = 'form-tip';
        tip.textContent = '请使用 B 站手机客户端扫码登录';
        const res = await apiCall(API.biliBindQr);
        if (!res || !res.success) {
            box.innerHTML = '';
            tip.className = 'form-tip error';
            tip.textContent = (res && res.error) || '二维码生成失败，请稍后重试';
            return;
        }
        biliBindToken = res.token;
        box.innerHTML = res.qr;
        startBiliBindPoll();
    }

    function startBiliBindPoll() {
        stopBiliBindPoll();
        const tick = async () => {
            if (!biliBindToken) return;
            const res = await apiCall(API.biliBindPoll + '?token=' + encodeURIComponent(biliBindToken));
            const tip = document.getElementById('biliBindTip');
            if (res && res.success && res.status === 'success') {
                stopBiliBindPoll();
                biliBindToken = '';
                tip.className = 'form-tip success';
                tip.textContent = '绑定成功：' + (res.uname || 'B 站用户');
                showToast('B 站绑定成功', 'success');
                loadBiliBind();
                setTimeout(closeBiliBind, 1200);
                return;
            }
            if (res && res.expired) {
                stopBiliBindPoll();
                biliBindToken = '';
                tip.className = 'form-tip error';
                tip.textContent = '二维码已过期，请关闭后重新打开';
                return;
            }
            if (res && res.status === 'scanned') {
                tip.className = 'form-tip';
                tip.textContent = '已扫码，请在手机端确认登录';
            } else if (!res || !res.success) {
                tip.className = 'form-tip error';
                tip.textContent = (res && res.error) || '轮询绑定状态失败';
            }
            biliBindTimer = setTimeout(tick, 2000);
        };
        biliBindTimer = setTimeout(tick, 1500);
    }

    function stopBiliBindPoll() {
        if (biliBindTimer) clearTimeout(biliBindTimer);
        biliBindTimer = null;
    }

    function closeBiliBind() {
        stopBiliBindPoll();
        biliBindToken = '';
        document.getElementById('biliBindModal').style.display = 'none';
        document.getElementById('biliQrBox').innerHTML = '';
    }

    async function unbindBili() {
        if (!currentUser) return;
        if (!confirm('确定解除 B 站绑定吗？解除后站内应用将不再复用该 B 站登录。')) return;
        const res = await apiCall(API.biliBindUnbind, { method: 'POST' });
        if (res && res.success) {
            showToast('已解除 B 站绑定', 'success');
            loadBiliBind();
        } else {
            showToast((res && res.error) || '解除绑定失败', 'error');
        }
    }

    async function loadMcBind() {
        if (!currentUser) return;
        const res = await apiCall(API.mcMine);
        if (!res || !res.success) return;
        renderMcBind(res);
    }

    /* MC 皮肤头像：加载正版皮肤后裁切显示头部，失败则退回首字母 */
    function setMcSkin(uuid, name) {
        const head = document.getElementById('mcSkinHead');
        const hat = document.getElementById('mcSkinHat');
        const letter = document.getElementById('mcSkinLetter');
        head.style.display = 'none';
        hat.style.display = 'none';
        head.removeAttribute('src');
        hat.removeAttribute('src');
        letter.style.display = '';
        if (!uuid && !name) return;
        const src = API.mcSkin + '?uuid=' + encodeURIComponent(uuid || '') + '&name=' + encodeURIComponent(name || '');
        head.onload = function () {
            letter.style.display = 'none';
            head.style.display = '';
            // 64x32 老皮肤没有帽子层，避免取到错误区域
            if (this.naturalHeight >= 64) {
                hat.src = src;
                hat.style.display = '';
            }
        };
        head.onerror = function () {
            head.style.display = 'none';
            hat.style.display = 'none';
            letter.style.display = '';
        };
        head.src = src;
    }

    function renderMcBind(res) {
        const nameEl = document.getElementById('mcBindName');
        if (!nameEl) return;
        const letterEl = document.getElementById('mcSkinLetter');
        const stateEl = document.getElementById('mcBindState');
        const boundAtEl = document.getElementById('mcBindBoundAt');
        const lastLoginEl = document.getElementById('mcBindLastLogin');
        const unbindBtn = document.getElementById('mcUnbindBtn');
        if (!res.bound) {
            setMcSkin('');
            letterEl.textContent = 'M';
            nameEl.textContent = '未绑定 Minecraft 账号';
            stateEl.textContent = '未绑定';
            boundAtEl.textContent = '-';
            lastLoginEl.textContent = '-';
            unbindBtn.style.display = 'none';
            return;
        }
        setMcSkin(res.mcUuid, res.mcName);
        letterEl.textContent = String(res.mcName || 'M').charAt(0).toUpperCase();
        nameEl.textContent = res.mcName || '已绑定';
        stateEl.textContent = '已绑定';
        boundAtEl.textContent = res.boundAt ? new Date(res.boundAt).toLocaleString('zh-CN') : '-';
        lastLoginEl.textContent = res.lastLoginAt ? new Date(res.lastLoginAt).toLocaleString('zh-CN') : '尚未登录';
        unbindBtn.style.display = '';
    }

    async function unbindMc() {
        if (!currentUser) return;
        if (!confirm('确定解除 Minecraft 账号绑定吗？解除后需在服务器内重新输入 /bd 绑定。')) return;
        const res = await apiCall(API.mcUnbind, { method: 'POST' });
        if (res && res.success) {
            showToast('已解除 Minecraft 绑定', 'success');
            loadMcBind();
        } else {
            showToast((res && res.error) || '解除绑定失败', 'error');
        }
    }

    async function loadSites() {
        const grid = document.getElementById('siteGrid');
        const res = await apiCall(API.sites);
        const settled = (res && res.success && res.settledSites) ? res.settledSites : [];

        const cards = [];

        settled.forEach(s => {
            const letter = (s.name || '?').charAt(0);
            let origin = '';
            try { origin = new URL(s.url).origin; } catch (e) { origin = ''; }
            // 后台填了 logo 就用填的，失效或没填则自动抓取该站 favicon
            const autoSrc = origin ? ('/api/yaoLing/site/favicon?url=' + encodeURIComponent(origin)) : '';
            const firstSrc = s.avatar || autoSrc;
            const secondSrc = s.avatar ? autoSrc : '';
            const icon = firstSrc
                ? '<img src="' + escapeHtml(firstSrc) + '" alt="" data-fallback="' + escapeHtml(secondSrc) + '" onerror="siteIconFallback(this)">'
                : '';
            cards.push('<div class="site-card" onclick="enterSettleSite(\'' + encodeURIComponent(s.url) + '\', \'' + escapeHtml(s.name).replace(/'/g, '&#39;') + '\')">'
                + '<div class="site-icon' + (icon ? '' : ' fallback') + '" data-letter="' + escapeHtml(letter) + '">' + icon + '</div>'
                + '<div class="site-card-main">'
                + '<div class="site-card-head"><h3>' + escapeHtml(s.name) + '</h3>'
                + '<span class="site-badge' + (s.ssoCompatible ? '' : ' direct') + '">'
                + (s.ssoCompatible ? 'SSO 通道' : '普通直连') + '</span></div>'
                + '<p>' + escapeHtml(s.description || '暂无介绍') + '</p>'
                + '<span class="site-card-url">' + escapeHtml(String(s.url).replace(/^https?:\/\//, '')) + '</span></div></div>');
        });

        grid.innerHTML = cards.join('');
    }

    function siteIconFallback(img) {
        const fb = img.getAttribute('data-fallback');
        if (fb) {
            img.removeAttribute('data-fallback');
            img.src = fb;
            return;
        }
        const box = img.parentNode;
        if (!box) return;
        box.classList.add('fallback');
        img.remove();
    }

    async function enterSettleSite(encodedUrl, name) {
        const url = decodeURIComponent(encodedUrl);
        if (!currentUser) {
            showToast('请先登录通行证', 'error');
            openAuth('login');
            return;
        }
        showToast('正在建立 SSO 通道...', 'info');
        const res = await apiCall(API.verify, { method: 'POST', body: { site: name } });
        if (res && res.success && res.siteToken) {
            const sep = url.indexOf('?') === -1 ? '?' : '&';
            setTimeout(() => {
                window.open(url + sep + 'yaoling_sso=' + encodeURIComponent(res.siteToken), '_blank', 'noopener');
            }, 400);
        } else {
            setTimeout(() => { window.open(url, '_blank', 'noopener'); }, 400);
        }
    }

    async function submitSettle(e) {
        e.preventDefault();
        const name = document.getElementById('settleName').value.trim();
        const url = document.getElementById('settleUrl').value.trim();
        const description = document.getElementById('settleDesc').value.trim();
        const avatar = document.getElementById('settleAvatar').value.trim();
        const ssoCompatible = document.getElementById('settleSso').checked;
        const tip = document.getElementById('settleTip');
        if (!name || !url) {
            tip.textContent = '站点名称和网址为必填项';
            tip.className = 'form-tip error';
            return;
        }
        if (!/^https?:\/\/.+/.test(url)) {
            tip.textContent = '请输入有效网址（以 http:// 或 https:// 开头）';
            tip.className = 'form-tip error';
            return;
        }
        showToast('正在提交申请...', 'info');
        const res = await apiCall(API.siteSubmit, {
            method: 'POST',
            body: { url, name, description, avatar, ssoCompatible }
        });
        if (res && res.success) {
            tip.textContent = '申请已提交，等待管理员审核';
            tip.className = 'form-tip success';
            document.getElementById('settleForm').reset();
            loadSites();
        } else {
            tip.textContent = (res && res.error) || '提交失败';
            tip.className = 'form-tip error';
        }
    }

    async function loadDocs() {
        const list = document.getElementById('docsApiList');
        const res = await apiCall(API.docs);
        if (res && res.success && res.docs && res.docs.apis) {
            const apis = res.docs.apis;
            list.innerHTML = Object.keys(apis).map(k =>
                '<div class="api-item"><code>' + escapeHtml(k) + '</code><span>' + escapeHtml(apis[k]) + '</span></div>'
            ).join('');
        } else {
            list.innerHTML = '<div class="api-item">文档加载失败，请稍后再试</div>';
        }
    }

    (function () {
        const menu = document.getElementById('navMenu');
        const btn = document.getElementById('hamburger');
        if (!menu || !btn) return;
        btn.addEventListener('click', function (e) {
            e.stopPropagation();
            menu.classList.toggle('open');
        });
        menu.addEventListener('click', function (e) {
            if (e.target.closest('a')) menu.classList.remove('open');
        });
        document.addEventListener('click', function (e) {
            if (!menu.contains(e.target) && e.target !== btn) menu.classList.remove('open');
        });
    })();

    document.addEventListener('DOMContentLoaded', initPage);
    