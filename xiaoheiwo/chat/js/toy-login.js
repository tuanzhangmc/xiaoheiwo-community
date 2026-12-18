/* Toy(B站) 登录 */
(function () {
    'use strict';

    function inToy() {
        return !!(window.toy && typeof window.toy.getUserProfile === 'function');
    }
    if (!inToy()) return;

    var profileCache = null;
    var pendingUpgrade = false; // 老 toy_ 账号登录后停在「完善账号」面板
    var pendingBind = false;    // 聊天室账号登录成功后停在「绑定B站」面板
    var bindCheckOnce = false;  // 只有「手动账号登录」成功才提示绑定，刷新自动恢复不打扰
    var lastAccount = null;     // 本次会话用过的账号密码，断线重连时静默补登
    var busy = false;

    var css = ''
        + '#toyAuthGate{position:fixed;inset:0;z-index:99999;background:#121212;'
        + 'display:none;align-items:center;justify-content:center;padding:16px;'
        + '-webkit-overflow-scrolling:touch;overflow-y:auto;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;}'
        + '#toyAuthGate.show{display:flex;}'
        + '.toy-auth-card{width:100%;max-width:420px;background:#2b2b2b;border-radius:14px;overflow:hidden;color:#e8e8e8;}'
        + '.toy-auth-head{padding:22px 20px 16px;text-align:center;font-size:19px;font-weight:600;color:#fff;position:relative;}'
        + '.toy-auth-body{padding:4px 20px 22px;}'
        + '.toy-auth-tabs{display:flex;border-bottom:1px solid #3a3a3a;margin-bottom:20px;}'
        + '.toy-auth-tab{flex:1;background:none;border:0;padding:12px 0 10px;color:#a5a5a5;font-size:15px;cursor:pointer;'
        + 'border-bottom:2px solid transparent;margin-bottom:-1px;}'
        + '.toy-auth-tab.active{color:#22C55E;border-bottom-color:#22C55E;}'
        + '.toy-auth-pane{display:none;}'
        + '.toy-auth-pane.active{display:block;}'
        + '.toy-auth-field{margin-bottom:14px;}'
        + '.toy-auth-field label{display:block;font-size:13px;color:#c7c7c7;margin-bottom:7px;}'
        + '.toy-auth-input{width:100%;box-sizing:border-box;background:#3a3a3a;border:1px solid #464646;border-radius:8px;'
        + 'padding:12px 14px;color:#f0f0f0;font-size:15px;outline:none;}'
        + '.toy-auth-input::placeholder{color:#8d8d8d;}'
        + '.toy-auth-input:focus{border-color:#22C55E;}'
        + '.toy-auth-btn{width:100%;border:0;border-radius:8px;padding:13px 0;font-size:16px;font-weight:600;'
        + 'background:#22C55E;color:#fff;cursor:pointer;margin-top:6px;}'
        + '.toy-auth-btn:disabled{opacity:.6;cursor:default;}'
        + '.toy-auth-btn.ghost{background:#3a3a3a;color:#e8e8e8;font-weight:400;font-size:14px;padding:11px 0;margin-bottom:18px;}'
        + '.toy-auth-link{display:block;text-align:center;margin-top:16px;font-size:14px;color:#a5a5a5;}'
        + '.toy-auth-link a{color:#22C55E;text-decoration:none;}'
        + '.toy-auth-act{color:#22C55E;cursor:pointer;display:inline-block;padding:2px 4px;}'
        + '.toy-auth-act:active{opacity:.6;}'
        + '.toy-auth-msg{min-height:18px;margin-top:12px;font-size:13px;text-align:center;color:#ff7b7b;}'
        + '.toy-auth-msg.ok{color:#22C55E;}'
        + '.toy-auth-bindbar{width:100%;border:0;border-radius:8px;padding:14px 0;font-size:15px;background:#fff;'
        + 'color:#333;cursor:pointer;margin-bottom:20px;}'
        + '.toy-auth-bindbar span{color:#22C55E;margin-left:2px;}'
        + '.toy-auth-tip{margin-top:10px;font-size:12px;line-height:1.6;color:#8d8d8d;text-align:center;}';

    function h(html) {
        var d = document.createElement('div');
        d.innerHTML = html.trim();
        return d.firstChild;
    }

    function build() {
        var style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);

        var gate = h(
            '<div id="toyAuthGate">'
            + '  <div class="toy-auth-card">'
            + '    <div class="toy-auth-head" id="toyAuthTitle">登录</div>'
            + '    <div class="toy-auth-body">'
            + '      <div class="toy-auth-tabs" id="toyAuthTabs">'
            + '        <button type="button" class="toy-auth-tab active" data-pane="account">账号登录</button>'
            + '        <button type="button" class="toy-auth-tab" data-pane="bili">B站登录</button>'
            + '      </div>'
            + '      <div class="toy-auth-pane active" data-pane="account">'
            + '        <div class="toy-auth-field"><label>用户名</label>'
            + '          <input class="toy-auth-input" id="toyAccUser" type="text" placeholder="请输入您的用户名" autocomplete="username"></div>'
            + '        <div class="toy-auth-field"><label>密码</label>'
            + '          <input class="toy-auth-input" id="toyAccPass" type="password" placeholder="请输入您的密码" autocomplete="current-password"></div>'
            + '        <button type="button" class="toy-auth-btn" id="toyAccSubmit">登录</button>'
            + '        <div class="toy-auth-link">还没有账号？<span class="toy-auth-act" role="button" tabindex="0" data-act="bili-register">立即注册</span></div>'
            + '        <div class="toy-auth-tip">没有邮箱也能注册：用B站身份新建账号，不需要填邮箱。</div>'
            + '      </div>'
            + '      <div class="toy-auth-pane" data-pane="bili">'
            + '        <button type="button" class="toy-auth-btn" id="toyOneKey">B站一键登录</button>'
            + '        <div class="toy-auth-link">还没有账号？<span class="toy-auth-act" role="button" tabindex="0" data-act="bili-register">立即注册</span></div>'
            + '        <div class="toy-auth-tip">没有邮箱？可以通过 B站认证注册聊天室账号。<br>B站只提供「当前 Toy 内身份」，不会给出你的 UID。</div>'
            + '      </div>'
            + '      <div class="toy-auth-pane" data-pane="register">'
            + '        <button type="button" class="toy-auth-bindbar" id="toyToBind">有聊天室账号？<span>点击绑定</span></button>'
            + '        <div class="toy-auth-field"><label>用户名</label>'
            + '          <input class="toy-auth-input" id="toyRegUser" type="text" placeholder="3-20 位字母、数字或下划线" autocomplete="username"></div>'
            + '        <div class="toy-auth-field"><label>密码</label>'
            + '          <input class="toy-auth-input" id="toyRegPass" type="password" placeholder="请输入密码（至少 6 位）" autocomplete="new-password"></div>'
            + '        <div class="toy-auth-field"><label>确认密码</label>'
            + '          <input class="toy-auth-input" id="toyRegPass2" type="password" placeholder="请再次输入密码" autocomplete="new-password"></div>'
            + '        <button type="button" class="toy-auth-btn" id="toyRegSubmit">注册并授权B站身份</button>'
            + '        <div class="toy-auth-link"><span class="toy-auth-act" role="button" tabindex="0" data-act="back-login">返回登录</span></div>'
            + '      </div>'
            + '      <div class="toy-auth-pane" data-pane="bind">'
            + '        <div class="toy-auth-tip" style="text-align:left;margin:0 0 14px;">绑定当前B站身份后，以后在 Toy 里可一键登录；不绑定也不影响使用。</div>'
            + '        <button type="button" class="toy-auth-btn" id="toyBindSubmit">绑定当前B站身份</button>'
            + '        <button type="button" class="toy-auth-btn ghost" id="toyRebindSubmit" style="display:none;margin-top:10px;">改绑到当前账号</button>'
            + '        <div class="toy-auth-link"><span class="toy-auth-act" role="button" tabindex="0" data-act="skip-bind">以后再说</span></div>'
            + '      </div>'
            + '      <div class="toy-auth-pane" data-pane="upgrade">'
            + '        <div class="toy-auth-tip" style="text-align:left;margin:0 0 14px;">这是早期的自动账号，补一个用户名和密码即可继续使用，好友、消息、作品都不会丢。</div>'
            + '        <div class="toy-auth-field"><label>用户名</label>'
            + '          <input class="toy-auth-input" id="toyUpUser" type="text" placeholder="3-20 位字母、数字或下划线" autocomplete="username"></div>'
            + '        <div class="toy-auth-field"><label>密码</label>'
            + '          <input class="toy-auth-input" id="toyUpPass" type="password" placeholder="请输入密码（至少 6 位）" autocomplete="new-password"></div>'
            + '        <button type="button" class="toy-auth-btn" id="toyUpSubmit">完善账号</button>'
            + '      </div>'
            + '      <div class="toy-auth-msg" id="toyAuthMsg"></div>'
            + '    </div>'
            + '  </div>'
            + '</div>'
        );
        document.body.appendChild(gate);
        bindEvents(gate);
        return gate;
    }

    function el(id) { return document.getElementById(id); }

    function setMsg(text, ok) {
        var m = el('toyAuthMsg');
        if (!m) return;
        m.textContent = text || '';
        m.className = 'toy-auth-msg' + (ok ? ' ok' : '');
    }

    function setBusy(on) {
        busy = !!on;
        ['toyAccSubmit', 'toyOneKey', 'toyRegSubmit', 'toyUpSubmit', 'toyBindSubmit', 'toyRebindSubmit'].forEach(function (id) {
            var b = el(id);
            if (b) b.disabled = busy;
        });
    }

    function showPane(name) {
        var gate = el('toyAuthGate');
        if (!gate) return;
        var title = el('toyAuthTitle');
        var tabs = el('toyAuthTabs');
        gate.querySelectorAll('.toy-auth-pane').forEach(function (p) {
            p.classList.toggle('active', p.getAttribute('data-pane') === name);
        });
        gate.querySelectorAll('.toy-auth-tab').forEach(function (t) {
            t.classList.toggle('active', t.getAttribute('data-pane') === name);
        });
        var isAuth = (name === 'account' || name === 'bili');
        if (tabs) tabs.style.display = isAuth ? 'flex' : 'none';
        var titles = { account: '登录', bili: '登录', register: '注册', upgrade: '完善账号', bind: '绑定B站' };
        if (title) title.textContent = titles[name] || '登录';
        // 每次切换面板都收起「改绑」按钮，避免上一次的失败状态残留
        var rebindBtn = el('toyRebindSubmit');
        if (rebindBtn) rebindBtn.style.display = 'none';
        setMsg('');
        // 预览环境没有 Toy ID，一键登录必然拿不到身份，先说明白
        if (name === 'bili' && isPreview()) {
            setMsg('当前是预览环境，拿不到 Toy 身份；请用「账号登录」或正式发布后再试', false);
        }
    }

    function showGate(pane) {
        // 已经登录时，除「绑定B站 / 完善账号」外不要再弹登录面板
        if (alreadyLoggedIn() && pane !== 'bind' && pane !== 'upgrade') {
            hideGate();
            return;
        }
        var gate = el('toyAuthGate');
        if (!gate) gate = build();
        var visible = gate.classList.contains('show');
        gate.classList.add('show');
        var modal = document.getElementById('loginModal');
        if (modal) modal.style.display = 'none';
        // 登录守卫每 3 秒会来一次：已显示时保持当前面板与输入，不要重置
        if (!visible) showPane(pane || 'account');
    }

    function hideGate() {
        var gate = el('toyAuthGate');
        if (gate) gate.classList.remove('show');
        setBusy(false);
    }

    // 预览环境拿不到 Toy ID，SDK 取不到 toyOpenId：给出人话提示，不要甩 SDK 原文
    function isPreview() {
        return location.pathname.indexOf('/toy/preview/') >= 0;
    }

    function friendlyError(e) {
        var msg = (e && (e.message || e.error)) || '';
        if (/toy id/i.test(msg)) {
            return '当前是预览环境，拿不到 Toy 身份。正式发布后在 Toy 内才能用「B站一键登录」，这里请先用账号登录或注册';
        }
        if (/-111|data consent/i.test(msg)) {
            return 'B站身份授权失败（Toy 未正式发布或未开启用户数据授权）。请先用「账号登录 / 注册」进入';
        }
        if (/user_denied|denied|cancel/i.test(msg)) return '你取消了B站身份授权，可重新点击授权';
        if (/not_logged_in/i.test(msg)) return '请先在 B站 App 内登录后再试';
        if (/unsupported/i.test(msg)) return '当前 B站版本不支持该能力，请更新 App 后重试';
        return msg || '获取B站身份失败，请重试';
    }

    // 取 B站身份（同一个 Toy 内稳定）：首次需要用户确认授权
    function getProfile() {
        if (profileCache) return Promise.resolve(profileCache);
        if (isPreview()) return Promise.reject(new Error('当前是预览环境，拿不到 Toy 身份。正式发布后在 Toy 内才能用「B站一键登录」，这里请先用账号登录或注册'));
        if (!inToy()) return Promise.reject(new Error('当前不在 B站 Toy 环境内'));
        return window.toy.getUserProfile().then(function (p) {
            if (!p || !p.toyOpenId) throw new Error('未获取到B站身份标识，请确认已在 B站 App 内登录');
            profileCache = p;
            return p;
        });
    }

    function send(type, data) {
        if (!window.WebSocketManager) return false;
        // ensureSend：连接未建立时先连接，open 后自动补发，避免首屏点登录没反应
        WebSocketManager.ensureSend({ type: type, data: data });
        return true;
    }

    // B站身份拿不到（预览/未授权/授权失败）时，直接切到账号登录，别把人挡在门外
    function failProfile(e) {
        setBusy(false);
        var text = friendlyError(e);
        showPane('account');
        setMsg(text, false);
    }

    function accountLogin() {
        var username = (el('toyAccUser') && el('toyAccUser').value || '').trim();
        var password = (el('toyAccPass') && el('toyAccPass').value || '');
        if (!username || !password) { setMsg('请输入用户名和密码'); return; }
        setBusy(true);
        setMsg('登录中...', true);
        lastAccount = { username: username, password: password };
        bindCheckOnce = true;
        // device='toy'：服务端免人机验证，且与网页端各占一个连接；
        // force：上一次 Toy 进程被杀时旧连接可能还挂在服务端，不强制接管会卡在「已在别处登录」
        send('login', {
            username: username,
            password: password,
            device: 'toy',
            force: true,
            timestamp: Date.now()
        });
        setTimeout(function () { if (busy) { setBusy(false); setMsg('登录超时，请重试'); } }, 12000);
    }

    function oneKeyLogin() {
        setBusy(true);
        setMsg('正在获取B站身份...', true);
        getProfile().then(function (p) {
            setMsg('B站身份已获取，正在登录...', true);
            send('toy_login', {
                toyOpenId: p.toyOpenId,
                nickname: p.nickname || '',
                avatar: p.avatar || '',
                device: 'toy',
                timestamp: Date.now()
            });
            setTimeout(function () { if (busy) { setBusy(false); } }, 12000);
        }).catch(failProfile);
    }

    function doRegister() {
        var username = (el('toyRegUser') && el('toyRegUser').value || '').trim();
        var password = (el('toyRegPass') && el('toyRegPass').value || '');
        var password2 = (el('toyRegPass2') && el('toyRegPass2').value || '');
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { setMsg('用户名需为 3-20 位字母、数字或下划线'); return; }
        if (password.length < 6) { setMsg('密码至少需要 6 位'); return; }
        if (password !== password2) { setMsg('两次输入的密码不一致'); return; }
        setBusy(true);
        setMsg('正在获取B站身份...', true);
        getProfile().then(function (p) {
            setMsg('正在注册...', true);
            send('toy_register', {
                username: username,
                password: password,
                toyOpenId: p.toyOpenId,
                nickname: p.nickname || username,
                avatar: p.avatar || '',
                device: 'toy',
                timestamp: Date.now()
            });
            setTimeout(function () { if (busy) { setBusy(false); } }, 12000);
        }).catch(failProfile);
    }

    function doUpgrade() {
        var username = (el('toyUpUser') && el('toyUpUser').value || '').trim();
        var password = (el('toyUpPass') && el('toyUpPass').value || '');
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { setMsg('用户名需为 3-20 位字母、数字或下划线'); return; }
        if (password.length < 6) { setMsg('密码至少需要 6 位'); return; }
        setBusy(true);
        setMsg('提交中...', true);
        send('toy_upgrade', { username: username, password: password, timestamp: Date.now() });
        setTimeout(function () { if (busy) { setBusy(false); } }, 12000);
    }

    // 绑定 / 改绑当前B站身份（聊天室账号登录成功后可选）
    function bindBili(rebind) {
        setBusy(true);
        setMsg(rebind ? '正在改绑...' : '正在获取B站身份...', true);
        getProfile().then(function (p) {
            setMsg(rebind ? '正在改绑...' : '正在绑定...', true);
            send('toy_bind', {
                toyOpenId: p.toyOpenId,
                nickname: p.nickname || '',
                avatar: p.avatar || '',
                rebind: !!rebind,
                timestamp: Date.now()
            });
            setTimeout(function () { if (busy) { setBusy(false); setMsg('操作超时，请重试'); } }, 12000);
        }).catch(failProfile);
    }

    function bindEvents(gate) {
        gate.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.getAttribute) return;
            var pane = t.getAttribute('data-pane');
            if (t.classList.contains('toy-auth-tab') && pane) { showPane(pane); return; }
            var act = t.getAttribute('data-act');
            if (act === 'bili-register') { showPane('register'); return; }
            if (act === 'back-login') { showPane('account'); return; }
            if (act === 'skip-bind') { pendingBind = false; hideGate(); return; }
            switch (t.id) {
                case 'toyAccSubmit': accountLogin(); break;
                case 'toyOneKey': oneKeyLogin(); break;
                case 'toyRegSubmit': doRegister(); break;
                case 'toyToBind': showPane('account'); setMsg('请先登录已有聊天室账号，登录成功后会自动提示绑定B站', true); break;
                case 'toyUpSubmit': doUpgrade(); break;
                case 'toyBindSubmit': bindBili(false); break;
                case 'toyRebindSubmit': bindBili(true); break;
            }
        });
        var pass2 = el('toyRegPass2');
        if (pass2) pass2.addEventListener('keydown', function (e) { if (e.key === 'Enter') doRegister(); });
        var pass = el('toyAccPass');
        if (pass) pass.addEventListener('keydown', function (e) { if (e.key === 'Enter') accountLogin(); });
    }

    // 记住 Toy 身份：断线重连后服务端要求重新认证，用它静默重新登录
    function saveToyIdentity(p) {
        try {
            localStorage.setItem('xhw_toy_identity', JSON.stringify({
                toyOpenId: p.toyOpenId, nickname: p.nickname || '', avatar: p.avatar || ''
            }));
        } catch (e) {}
    }

    function getSavedToyIdentity() {
        try {
            var raw = localStorage.getItem('xhw_toy_identity');
            var o = raw ? JSON.parse(raw) : null;
            return (o && o.toyOpenId) ? o : null;
        } catch (e) { return null; }
    }

    // 断线/被要求认证后静默补登：Toy 账号没有密码，重连只能靠 toyOpenId / 本次会话的账号密码
    function toyRelogin() {
        if (!window.WebSocketManager || WebSocketManager.isAuthenticated) return;
        if (!alreadyLoggedIn()) return;
        var id = getSavedToyIdentity();
        if (id) {
            send('toy_login', {
                toyOpenId: id.toyOpenId,
                nickname: id.nickname,
                avatar: id.avatar,
                device: 'toy',
                timestamp: Date.now()
            });
            return;
        }
        if (lastAccount) {
            send('login', {
                username: lastAccount.username,
                password: lastAccount.password,
                device: 'toy',
                force: true,
                timestamp: Date.now()
            });
        }
    }

    // 服务端结果：toy_login / toy_register / toy_upgrade 都回 login_result
    function onLoginResult(data) {        if (!data) return;
        if (!data.success) {
            setBusy(false);
            bindCheckOnce = false;
            if (data.code === 'TOY_NOT_BOUND') {
                showGate('bili');
                showPane('bili');
                setMsg('该B站身份还没有绑定聊天室账号：没有账号请点「立即注册」（免邮箱）；已有账号请用「账号登录」登录后再绑定', false);
                return;
            }
            if (data.needConfirm) { showGate('account'); setMsg('该账号已在别处登录，请稍后在原设备退出后重试'); return; }
            // 后台静默补登失败（令牌过期/被改密）：面板已经收起，必须重新亮出来，否则用户只会看到「没反应」
            var gate = el('toyAuthGate');
            if (!gate || !gate.classList.contains('show')) showGate('account');
            setMsg(data.message || '登录失败');
            return;
        }
        hideGate();
        if (profileCache) saveToyIdentity(profileCache);
        // 兜底：万一别的脚本没把登录态写入本地，这里再补一次，保证刷新后仍是登录状态
        if (data.user && !alreadyLoggedIn()) {
            try {
                localStorage.setItem('lxh_chat_user_info', JSON.stringify({
                    id: data.user.id,
                    username: data.user.username,
                    password: '',
                    nickname: data.user.nickname,
                    avatar: data.user.avatar,
                    signature: data.user.signature || '',
                    title: data.user.title || '',
                    titleColor: data.user.titleColor || '',
                    email: data.user.email || '',
                    status: 'online',
                    joinedAt: data.user.joinedAt,
                    lastActive: Date.now(),
                    isAdmin: !!data.user.isAdmin,
                    isSuperAdmin: !!data.user.isSuperAdmin,
                    isToy: true,
                    toyBound: !!data.user.toyBound
                }));
            } catch (e) {}
        }
        // 首屏是在「游客态」初始化的：登录成功后要补一次应用登录态初始化，
        // 否则底部导航仍按未登录处理，用户会觉得「被退回登录页」。
        setTimeout(function () {
            if (window.App && !App.isLoggedIn && typeof App.initAfterLogin === 'function') {
                App.initAfterLogin();
            }
        }, 0);
        if (data.needUpgrade) {
            pendingUpgrade = true;
            setTimeout(function () { showGate('upgrade'); setMsg('登录成功，请补全用户名与密码', true); }, 200);
            return;
        }
        pendingUpgrade = false;
        // 聊天室账号登录成功但还没绑定B站：弹一个「绑定当前B站身份」的入口，不绑也能正常用
        var bound = (data.toyBound !== undefined) ? data.toyBound : (data.user ? data.user.toyBound : undefined);
        var askBind = bindCheckOnce;
        bindCheckOnce = false;
        if (askBind && bound === false) {
            pendingBind = true;
            setTimeout(function () {
                if (!pendingBind) return;
                showGate('bind');
                setMsg('登录成功，可以绑定当前B站身份，方便以后一键登录', true);
            }, 400);
        }
    }

    function onBindResult(data) {
        setBusy(false);
        if (data && data.success) {
            pendingBind = false;
            hideGate();
            if (window.UIManager && UIManager.showToast) UIManager.showToast(data.message || '绑定成功');
            return;
        }
        var msg = (data && data.message) || '绑定失败';
        // 旧账号已绑定过其他B站身份 / 当前B站身份被旧账号占用：给「改绑」入口
        if (data && (data.code === 'TOY_OPENID_TAKEN' || data.code === 'TOY_ACCOUNT_BOUND_OTHER')) {
            showGate('bind');
            var btn = el('toyRebindSubmit');
            if (btn) btn.style.display = 'block';
            setMsg(msg + '。可点「改绑到当前账号」', false);
            return;
        }
        if (window.UIManager && UIManager.showError) UIManager.showError(msg);
    }

    function alreadyLoggedIn() {
        try {
            var u = localStorage.getItem('lxh_chat_user_info');
            return !!(u && JSON.parse(u) && JSON.parse(u).id);
        } catch (e) { return false; }
    }

    function hook() {
        if (window.WebSocketManager && typeof WebSocketManager.on === 'function') {
            WebSocketManager.on('loginResult', onLoginResult);
            WebSocketManager.on('toyBindResult', onBindResult);
            // 断线重连 / 服务端要求认证：静默补一次 Toy 登录，避免被「登录守卫」踢回登录页
            WebSocketManager.on('open', function () { setTimeout(toyRelogin, 800); });
            WebSocketManager.on('authRequired', function () { setTimeout(toyRelogin, 600); });
            // toy_upgrade_result 没在消息表里登记，走 unknownMessage
            WebSocketManager.on('unknownMessage', function (msg) {
                if (!msg || msg.type !== 'toy_upgrade_result' || !msg.data) return;
                setBusy(false);
                if (msg.data.success) {
                    pendingUpgrade = false;
                    hideGate();
                    // 服务端已把账号改成新用户名：同步本地登录态，刷新后不会拿旧用户名恢复会话
                    try {
                        var u = JSON.parse(localStorage.getItem('lxh_chat_user_info') || 'null');
                        if (u && msg.data.user) {
                            u.username = msg.data.user.username;
                            localStorage.setItem('lxh_chat_user_info', JSON.stringify(u));
                        }
                    } catch (e) {}
                    if (window.UserManager && msg.data.user && typeof UserManager.updateCurrentUser === 'function') {
                        UserManager.updateCurrentUser({ username: msg.data.user.username });
                    }
                    if (window.UIManager && UIManager.showToast) UIManager.showToast(msg.data.message || '账号已完善');
                } else {
                    setMsg(msg.data.message || '完善账号失败');
                }
            });
        }
        // 拦截站点自带的登录弹窗：Toy 内一律用本登录面板
        if (window.UIManager && typeof UIManager.showLoginModal === 'function') {
            var orig = UIManager.showLoginModal.bind(UIManager);
            UIManager.showLoginModal = function () {
                if (alreadyLoggedIn()) { orig(); return; }
                showGate('account');
            };
        }
        // 路由进 #login（如返回键、被踢下线）也换成 Toy 面板，不要露出站点登录页
        if (window.App && typeof App.showLoginView === 'function') {
            var origView = App.showLoginView.bind(App);
            App.showLoginView = function (params) {
                if (alreadyLoggedIn()) { origView(params); return; }
                showGate('account');
            };
        }
        // 兜底：部分入口直接改 #loginModal 的 display（不经过 UIManager），
        // 观察到它要显示就立刻收起并换成 Toy 登录面板
        var nativeModal = document.getElementById('loginModal');
        if (nativeModal) {
            var enforceToyGate = function () {
                var shown = nativeModal.style.display && nativeModal.style.display !== 'none';
                if (!shown) return;
                // Toy 内任何情况下都不展示站点原生登录页；
                // 已经登录时更要直接收起，否则「登录正常却弹出登录页」
                nativeModal.style.display = 'none';
                if (!alreadyLoggedIn()) showGate('account');
            };
            try {
                new MutationObserver(enforceToyGate).observe(nativeModal, { attributes: true, attributeFilter: ['style', 'class'] });
            } catch (e) {}
            setInterval(enforceToyGate, 1000);
        }
        if (!alreadyLoggedIn()) showGate('account');

        // 兜底：从其他途径登录成功后自动收起登录面板
        var unauthTicks = 0;
        setInterval(function () {
            var gate = el('toyAuthGate');
            if (pendingUpgrade || pendingBind) return;
            var gateShown = !!(gate && gate.classList.contains('show'));
            if (gateShown && alreadyLoggedIn()) hideGate();
            // 本地看着已登录、服务端却一直没认证（令牌失效）：别把用户困在假登录里，
            // 连续 12 秒仍无认证就清掉本地登录态，重新要求登录
            var ws = window.WebSocketManager;
            if (!gateShown && alreadyLoggedIn() && ws && ws.isConnected !== false && ws.isAuthenticated === false) {
                if (++unauthTicks >= 15) {
                    unauthTicks = 0;
                    try { localStorage.removeItem('lxh_chat_user_info'); } catch (e) {}
                    try { localStorage.removeItem('xhw_session_token'); } catch (e) {}
                    try { if (window.UserManager) UserManager.currentUser = null; } catch (e) {}
                    showGate('account');
                    setMsg('登录状态已失效，请重新登录');
                }
            } else {
                unauthTicks = 0;
            }
        }, 800);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', hook);
    } else {
        hook();
    }
})();
