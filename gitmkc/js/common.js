/* Gitmkc 创作平台 · 公共脚本 */
(function () {
  // 主题初始化（同步执行防闪烁）
  (function () {
    try {
      var t = localStorage.getItem('g-theme');
      if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    } catch (e) {}
  })();

  window.GMK = {
    BASE: '/gitmkc',
    API: '/gitmkc/api',
    user: null,

    // API 封装
    async api(path, opts) {
      const res = await fetch(this.API + path, Object.assign({ headers: {} }, opts));
      let data = null;
      try { data = await res.json(); } catch (e) {}
      if (!res.ok) {
        const err = new Error((data && data.error) || '请求失败 (' + res.status + ')');
        err.status = res.status;
        throw err;
      }
      return data;
    },

    // 获取当前登录用户（未登录时顺带尝试妖灵通行证静默登录）
    async refreshUser() {
      try {
        const d = await this.api('/auth/me');
        this.user = d.user;
      } catch (e) {
        this.user = null;
      }
      if (this.user) {
        try { localStorage.removeItem('g-no-sso'); } catch (e) {}
      } else {
        await this.ssoTry();
      }
      return this.user;
    },

    // 是否从妖灵社区入口进入
    fromCommunity() {
      const r = document.referrer || '';
      return /\/xiaoheiwo(\/|$)/.test(r) || /[?&]sso=1/.test(location.search);
    },

    // 妖灵通行证 SSO：已登录通行证则自动建档并登入本站
    async ssoTry() {
      if (this.user || this._ssoDone) return this.user;
      this._ssoDone = true;
      let noSso = '';
      try { noSso = localStorage.getItem('g-no-sso') || ''; } catch (e) {}
      // 本站主动退出后不再自动登入（从妖灵社区入口进来时恢复正常）
      if (noSso === '1' && !this.fromCommunity()) return null;
      try {
        const d = await this.api('/auth/yaoling/auto');
        if (d && d.success && d.user) {
          this.user = d.user;
          try { localStorage.removeItem('g-no-sso'); } catch (e) {}
        }
      } catch (e) { /* 未登录通行证等情形静默忽略 */ }
      return this.user;
    },

    // 登录 / 注册（本地账号）
    login() {
      window.location.href = this.BASE + '/auth.html';
    },

    // 退出登录（标记后不再自动 SSO，避免退出即被通行证拉回）
    logout() {
      try { localStorage.setItem('g-no-sso', '1'); } catch (e) {}
      window.location.href = this.API + '/auth/logout';
    },

    // 个人主页地址
    userUrl(login) {
      return this.BASE + '/user.html?u=' + encodeURIComponent(login || '');
    },

    // 顶栏渲染
    async renderNav(active) {
      await this.refreshUser();
      const nav = document.getElementById('g-nav');
      if (!nav) return;
      nav.innerHTML = '';
      const logo = document.createElement('a');
      logo.className = 'g-nav-logo';
      logo.href = this.BASE + '/';
      logo.innerHTML = '<img src="' + this.BASE + '/img/logo.png" width="32" height="32" alt="Gitmkc"><span>Gitmkc 创作平台</span>';
      nav.appendChild(logo);

      const items = [
        { href: this.BASE + '/', text: '作品广场', key: 'home' },
        { href: this.BASE + '/publish.html', text: '发布作品', key: 'publish' },
        { href: this.BASE + '/mine.html', text: '我的作品', key: 'mine' },
        { href: '/gitmkc/git/', text: '代码托管', key: 'git' }
      ];
      if (this.user && this.user.admin) {
        items.push({ href: this.BASE + '/admin.html', text: '管理后台', key: 'admin' });
      }
      const mkLink = it => {
        const a = document.createElement('a');
        a.className = 'g-nav-link' + (active === it.key ? ' active' : '');
        a.href = it.href;
        a.textContent = it.text;
        return a;
      };

      const links = document.createElement('div');
      links.className = 'g-nav-links';
      items.forEach(it => links.appendChild(mkLink(it)));
      nav.appendChild(links);

      // 移动端汉堡按钮 + 抽屉菜单
      const burger = document.createElement('button');
      burger.className = 'g-nav-burger';
      burger.setAttribute('aria-label', '菜单');
      burger.innerHTML = '☰';
      const mobileMenu = document.createElement('div');
      mobileMenu.className = 'g-nav-mobile-menu';
      items.forEach(it => {
        const a = mkLink(it);
        a.addEventListener('click', () => mobileMenu.classList.remove('open'));
        mobileMenu.appendChild(a);
      });
      burger.onclick = e => {
        e.stopPropagation();
        mobileMenu.classList.toggle('open');
      };
      document.addEventListener('click', e => {
        if (mobileMenu.classList.contains('open') && !nav.contains(e.target)) {
          mobileMenu.classList.remove('open');
        }
      });
      nav.appendChild(burger);
      nav.appendChild(mobileMenu);

      const right = document.createElement('div');
      right.className = 'g-nav-right';
      // 深浅色主题切换
      const themeBtn = document.createElement('button');
      themeBtn.className = 'g-theme-btn';
      themeBtn.title = '切换深浅色';
      themeBtn.setAttribute('aria-label', '切换深浅色');
      const isLight = (document.documentElement.getAttribute('data-theme') || 'dark') === 'light';
      themeBtn.textContent = isLight ? '☾' : '☀';
      themeBtn.onclick = function () {
        const next = (document.documentElement.getAttribute('data-theme') || 'dark') === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        try { localStorage.setItem('g-theme', next); } catch (e) {}
        themeBtn.textContent = next === 'light' ? '☾' : '☀';
      };
      right.appendChild(themeBtn);
      // 站内通知铃铛（仅登录用户；点击开合面板，外部点击收起）
      if (this.user) {
        const bellWrap = document.createElement('div');
        bellWrap.className = 'g-bell';
        const bellBtn = document.createElement('button');
        bellBtn.className = 'g-bell-btn';
        bellBtn.setAttribute('aria-label', '通知');
        bellBtn.title = '通知';
        bellBtn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>';
        const badge = document.createElement('span');
        badge.className = 'g-bell-badge';
        badge.style.display = 'none';
        const panel = document.createElement('div');
        panel.className = 'g-bell-menu';
        const head = document.createElement('div');
        head.className = 'g-bell-head';
        const headTxt = document.createElement('span');
        headTxt.textContent = '通知';
        const readAllBtn = document.createElement('button');
        readAllBtn.className = 'g-bell-readall';
        readAllBtn.textContent = '全部已读';
        readAllBtn.style.display = 'none';
        head.appendChild(headTxt);
        head.appendChild(readAllBtn);
        const list = document.createElement('div');
        list.className = 'g-bell-list';
        panel.appendChild(head);
        panel.appendChild(list);
        bellWrap.appendChild(bellBtn);
        bellWrap.appendChild(badge);
        bellWrap.appendChild(panel);
        right.appendChild(bellWrap);

        const showBadge = n => {
          if (n > 0) { badge.textContent = n > 99 ? '99+' : String(n); badge.style.display = 'block'; }
          else badge.style.display = 'none';
        };
        const setPanel = (items, unread) => {
          readAllBtn.style.display = unread > 0 ? 'block' : 'none';
          showBadge(unread);
          list.innerHTML = '';
          if (!items.length) {
            const e = document.createElement('div');
            e.className = 'g-notify-empty';
            e.textContent = '暂无通知';
            list.appendChild(e);
            return;
          }
          items.forEach(it => {
            const row = document.createElement('a');
            row.className = 'g-notify-item' + (it.read ? '' : ' unread');
            const tx = document.createElement('div');
            tx.className = 'g-notify-text';
            tx.textContent = it.text;
            const tm = document.createElement('div');
            tm.className = 'g-notify-time';
            tm.textContent = GMK.fmtTime(it.at);
            row.appendChild(tx);
            row.appendChild(tm);
            if (it.link) {
              row.href = it.link;
              row.addEventListener('click', () => {
                fetch(GMK.API + '/notifications/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id }) }).catch(() => {});
              });
            }
            list.appendChild(row);
          });
        };
        const loadPanel = () => {
          GMK.api('/notifications?limit=30').then(d => setPanel(d.items || [], d.unread || 0)).catch(() => {
            list.innerHTML = '<div class="g-notify-empty">加载失败</div>';
          });
        };
        bellBtn.addEventListener('click', e => {
          e.stopPropagation();
          if (panel.classList.contains('open')) { panel.classList.remove('open'); return; }
          panel.classList.add('open');
          list.innerHTML = '<div class="g-notify-empty">加载中…</div>';
          loadPanel();
        });
        readAllBtn.addEventListener('click', e => {
          e.stopPropagation();
          GMK.api('/notifications/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }).then(loadPanel).catch(() => {});
        });
        document.addEventListener('click', e => {
          if (panel.classList.contains('open') && !bellWrap.contains(e.target)) panel.classList.remove('open');
        });
        // 初始角标（页面加载时拉一次未读数）
        GMK.api('/notifications?limit=1').then(d => showBadge((d && d.unread) || 0)).catch(() => {});
      }
      if (this.user) {
        const wrap = document.createElement('div');
        wrap.className = 'g-user-wrap';
        const u = document.createElement('a');
        u.className = 'g-user';
        u.href = this.userUrl(this.user.login);
        u.title = '个人主页';
        const av = document.createElement('div');
        av.className = 'g-avatar';
        if (this.user.avatarUrl) {
          av.innerHTML = '<img src="' + this.user.avatarUrl + '" alt="">';
        } else {
          av.textContent = (this.user.name || this.user.login || '?').charAt(0).toUpperCase();
        }
        const nm = document.createElement('span');
        nm.className = 'g-user-name';
        nm.textContent = this.user.name || this.user.login;
        u.appendChild(av);
        if (this.user.lvInfo) {
          const lvc = document.createElement('span');
          lvc.className = 'g-lv';
          lvc.title = '经验 ' + this.user.lvInfo.exp + (this.user.lvInfo.next ? '，距升级还需 ' + this.user.lvInfo.need : '，已满级');
          lvc.textContent = 'Lv' + this.user.lvInfo.lv;
          u.appendChild(lvc);
        }
        u.appendChild(nm);
        const caret = document.createElement('span');
        caret.className = 'g-user-caret';
        caret.textContent = '▾';
        u.appendChild(caret);
        wrap.appendChild(u);

        // 触屏设备：点击头像展开菜单（桌面保持 hover）
        if (window.matchMedia && window.matchMedia('(hover: none)').matches) {
          u.addEventListener('click', e => {
            e.preventDefault();
            wrap.classList.toggle('open');
          });
          document.addEventListener('click', e => {
            if (wrap.classList.contains('open') && !wrap.contains(e.target)) wrap.classList.remove('open');
          });
        }

        // 下拉菜单（hover 显示，类似 GitHub）
        const menu = document.createElement('div');
        menu.className = 'g-user-menu';
        if (this.user.lvInfo) {
          const lvB = this.user.lvInfo;
          const card = document.createElement('div');
          card.className = 'g-menu-lv';
          card.innerHTML = '<div class="g-menu-lv-top"><b>Lv' + lvB.lv + '</b><span>' + lvB.exp + ' / ' + (lvB.next || lvB.exp) + ' 经验</span></div>' +
            '<div class="g-menu-lv-bar"><i style="width:' + lvB.pct + '%"></i></div>';
          menu.appendChild(card);
        }
        const mkItem = (text, href, danger) => {
          const a = document.createElement('a');
          a.className = 'g-user-menu-item' + (danger ? ' danger' : '');
          a.href = href;
          a.textContent = text;
          menu.appendChild(a);
        };
        mkItem('个人主页', this.userUrl(this.user.login));
        mkItem('我的作品', this.BASE + '/mine.html');
        mkItem('发布作品', this.BASE + '/publish.html');
        if (this.user.admin) {
          const sep = document.createElement('div');
          sep.className = 'g-user-menu-sep';
          menu.appendChild(sep);
          mkItem('管理后台', this.BASE + '/admin.html?v=20260905care');
        }
        const sep2 = document.createElement('div');
        sep2.className = 'g-user-menu-sep';
        menu.appendChild(sep2);
        mkItem('退出登录', this.API + '/auth/logout', true);
        wrap.appendChild(menu);

        // 桌面端：悬停展开，离开后延迟 300ms 收起（留出从头像移到菜单的时间，避免菜单一闪而过）
        if (window.matchMedia && window.matchMedia('(hover: hover)').matches) {
          let hTimer = null;
          const showMenu = () => { clearTimeout(hTimer); wrap.classList.add('open'); };
          const hideMenu = () => { clearTimeout(hTimer); hTimer = setTimeout(() => wrap.classList.remove('open'), 300); };
          wrap.addEventListener('mouseenter', showMenu);
          wrap.addEventListener('mouseleave', hideMenu);
        }

        right.appendChild(wrap);
      } else {
        const btn = document.createElement('button');
        btn.className = 'g-btn g-btn-primary g-btn-sm';
        btn.textContent = '登录 / 注册';
        btn.onclick = () => this.login();
        right.appendChild(btn);
      }
      nav.appendChild(right);
    },

    // 格式化时间
    fmtTime(t) {
      if (!t) return '';
      const d = new Date(t);
      const now = Date.now();
      const diff = now - t;
      if (diff < 60 * 1000) return '刚刚';
      if (diff < 3600 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
      if (diff < 24 * 3600 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
      if (diff < 30 * 24 * 3600 * 1000) return Math.floor(diff / 86400000) + ' 天前';
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },

    // 统计数字缩写
    fmtNum(n) {
      n = n || 0;
      if (n >= 10000) return (n / 10000).toFixed(1) + 'w';
      if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
      return String(n);
    },

    // 提示
    toast(msg, type) {
      let t = document.getElementById('g-toast');
      if (!t) {
        t = document.createElement('div');
        t.id = 'g-toast';
        t.className = 'g-toast';
        document.body.appendChild(t);
      }
      t.textContent = msg;
      t.className = 'g-toast show' + (type === 'error' ? ' error' : '');
      clearTimeout(t._timer);
      t._timer = setTimeout(() => { t.className = 'g-toast'; }, 2600);
    },

    // 作品类型中文
    typeName(t) {
      return { plugin: '插件', miniprogram: '小程序', toy: '作品' }[t] || t;
    },

    esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    // 头像字母色
    avatarColor(name) {
      const colors = ['#059669', '#0d9488', '#16a34a', '#65a30d', '#0284c7', '#7c3aed'];
      let h = 0;
      for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
      return colors[h % colors.length];
    },

    buildCard(w) {
      const wrap = document.createElement('div');
      wrap.style.position = 'relative';
      wrap.className = 'g-card';
      wrap.onclick = () => { window.location.href = this.BASE + '/work.html?id=' + w.id; };
      const cover = w.hasCover
        ? this.BASE + '/api/works/cover/' + w.id
        : this.BASE + '/api/works/cover/default';
      const authorHref = w.authorLogin ? this.userUrl(w.authorLogin) : '';
      const authorName = this.esc(w.authorName || '匿名');
      wrap.innerHTML =
        '<div class="g-card-cover-wrap">' +
        '<span class="g-card-type">' + this.typeName(w.type) + '</span>' +
        '<img class="g-card-cover' + (w.hasCover ? '' : ' g-cover-default') + '" src="' + cover + '" alt="" loading="lazy">' +
        '</div>' +
        '<div class="g-card-body">' +
        '<div class="g-card-title">' + this.esc(w.title) + '</div>' +
        '<div class="g-card-desc">' + this.esc(w.description || '') + '</div>' +
        '<div class="g-card-meta">' +
        '<div class="g-card-author">' +
        '<div class="g-avatar" style="background:' + this.avatarColor(w.authorName || '?') + '">' + this.esc((w.authorName || '?').charAt(0).toUpperCase()) + '</div>' +
        (authorHref ? '<a class="g-card-author-name" href="' + authorHref + '" onclick="event.stopPropagation()">' + authorName + '</a>' : '<span>' + authorName + '</span>') +
        '</div>' +
        '<div class="g-card-stats">' +
        '<span class="g-stat">▲ ' + this.fmtNum(w.stats.likes) + '</span>' +
        '<span class="g-stat">▼ ' + this.fmtNum(w.stats.downloads) + '</span>' +
        '</div>' +
        '</div>' +
        '</div>';
      return wrap;
    },

    async pageNotices() {
      const nav = document.getElementById('g-nav');
      if (!nav) return;
      let items = [];
      try { const d = await this.api('/notices'); items = d.items || []; } catch (e) {}
      if (!items.length) return;
      const bar = document.createElement('div');
      bar.className = 'g-noticebar';
      bar.id = 'g-noticebar';
      const tag = document.createElement('span');
      tag.className = 'g-noticebar-tag';
      tag.textContent = '公告';
      const box = document.createElement('div');
      box.className = 'g-noticebar-box';
      bar.appendChild(tag);
      bar.appendChild(box);
      const x = document.createElement('button');
      x.className = 'g-noticebar-x';
      x.setAttribute('aria-label', '关闭公告');
      x.textContent = '✕';
      x.onclick = () => bar.remove();
      bar.appendChild(x);
      const slides = items.map((it, i) => {
        const s = document.createElement(it.link ? 'a' : 'div');
        s.className = 'g-noticebar-slide';
        if (it.link) { s.href = it.link; s.target = '_blank'; s.rel = 'noopener'; }
        s.textContent = it.text;
        s.style.display = i === 0 ? '' : 'none';
        box.appendChild(s);
        return s;
      });
      nav.insertAdjacentElement('afterend', bar);
      if (slides.length > 1) {
        let i = 0;
        setInterval(() => {
          slides[i].style.display = 'none';
          i = (i + 1) % slides.length;
          slides[i].style.display = '';
        }, 6000);
      }
    },

    // ===== 关怀提醒：节日当天弹祝福，到点弹时间段词 =====
    gcareYmd(dt) {
      const d = dt || new Date();
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    },
    gcareDone(k) {
      try { return localStorage.getItem('gcare_' + k) === '1'; } catch (e) { return true; }
    },
    gcareSet(k) {
      try { localStorage.setItem('gcare_' + k, '1'); } catch (e) {}
    },
    carePop(title, txt, cls) {
      let box = document.getElementById('g-care-box');
      if (!box) {
        box = document.createElement('div');
        box.id = 'g-care-box';
        document.body.appendChild(box);
      }
      if (box.children.length >= 3) return;
      const c = document.createElement('div');
      c.className = 'g-care-pop ' + cls;
      const hd = document.createElement('div');
      hd.className = 'g-care-pop-t';
      hd.textContent = title;
      const bd = document.createElement('div');
      bd.className = 'g-care-pop-b';
      bd.textContent = txt;
      const xb = document.createElement('button');
      xb.className = 'g-care-pop-x';
      xb.setAttribute('aria-label', '关闭');
      xb.title = '倒计时结束后可关闭';
      xb.textContent = '3';
      xb.disabled = true;
      let cd = 3;
      const tv = setInterval(() => {
        cd--;
        if (cd > 0) { xb.textContent = String(cd); return; }
        clearInterval(tv);
        xb.textContent = '✕';
        xb.disabled = false;
        xb.title = '关闭';
      }, 1000);
      xb.onclick = () => { clearInterval(tv); c.classList.remove('in'); setTimeout(() => c.remove(), 300); };
      c.appendChild(hd);
      c.appendChild(bd);
      c.appendChild(xb);
      box.appendChild(c);
      requestAnimationFrame(() => c.classList.add('in'));
      setTimeout(() => {
        if (c.parentNode) { c.classList.remove('in'); setTimeout(() => c.remove(), 300); }
      }, 60000);
    },
    async pageCare() {
      try {
        const d = await this.api('/care');
        this._care = d;
      } catch (e) { return; }
      if (!this._care || !this._care.on) return;
      this.careFest();
      this.careTick();
      setInterval(() => this.careTick(), 60000);
    },
    careFest() {
      const ym = this.gcareYmd();
      (this._care.today || []).forEach(f => {
        const k = 'f' + (f.k || '') + ym;
        if (this.gcareDone(k)) return;
        this.gcareSet(k);
        this.carePop('今天是' + (f.n || '特别的日子'), f.txt || '', 'g-care-fest');
      });
    },
    careTick() {
      const d = new Date();
      const nowM = d.getHours() * 60 + d.getMinutes();
      const ym = this.gcareYmd();
      const ymY = this.gcareYmd(new Date(d.getTime() - 86400000));
      (this._care.slots || []).forEach(s => {
        if (s.on === 0) return;
        const st = (s.h || 0) * 60 + (s.m || 0);
        let ed;
        if (typeof s.h2 === 'number') ed = s.h2 * 60 + (s.m2 || 0);
        else ed = st + 60; // 旧数据无止时按 1 小时窗
        const cross = ed <= st; // 结束不晚于开始视为跨零点
        if (!(cross ? (nowM >= st || nowM < ed) : (nowM >= st && nowM < ed))) return;
        // 跨零点时段按“开始那天”记一次，避免深夜跨日重复提醒
        const yd = (cross && nowM < ed) ? ymY : ym;
        const k = 's' + s.h + ':' + s.m + yd;
        if (!this.gcareDone(k)) {
          this.gcareSet(k);
          this.carePop('时间提醒', s.txt || '', 'g-care-slot');
        }
      });
    },

    // 各页面全局位：公告条 + 关怀提醒
    async pageBits() {
      this.pageNotices();
      this.pageCare();
    }
  };
  window.addEventListener('DOMContentLoaded', () => GMK.pageBits());
})();
