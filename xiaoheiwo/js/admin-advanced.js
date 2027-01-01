/* 管理后台 · 高级面板（站点流量 */
(function () {
  'use strict';

  var API = {
    analytics: '/api/yaoLing/admin/analytics',
    recoveryList: '/api/yaoLing/admin/recovery/list',
    recoveryScan: '/api/yaoLing/admin/recovery/scan',
    recoveryMissing: '/api/yaoLing/admin/recovery/missing',
    backupCreate: '/api/yaoLing/admin/recovery/backup',
    backupDelete: '/api/yaoLing/admin/recovery/backup/delete',
    recoveryRestore: '/api/yaoLing/admin/recovery/restore',
    recoveryRebuild: '/api/yaoLing/admin/recovery/rebuild'
  };

  var state = {
    period: 'day',
    anchor: '',
    scan: [],
    deleted: [],
    visitorMode: 'ip',
    lastDetail: null,
    scanMode: 'missing'
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function toast(msg, isErr) {
    if (typeof window.showToast === 'function') window.showToast(msg, isErr);
  }

  function pad2(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function fmtDate(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function fmtDateTime(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return fmtDate(ts) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function request(url, options) {
    var opts = options || {};
    var init = { credentials: 'include', method: opts.method || 'GET' };
    if (opts.body) {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(opts.body);
    }
    return fetch(url, init).then(function (res) {
      return res.text().then(function (txt) {
        try {
          return JSON.parse(txt);
        } catch (e) {
          return { success: false, error: '响应解析失败(' + res.status + ')' };
        }
      });
    }).catch(function () {
      return { success: false, error: '网络请求失败' };
    });
  }

  function currentAnchor() {
    var now = new Date();
    if (state.period === 'day') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(state.anchor)) state.anchor = fmtDate(now.getTime());
    } else if (state.period === 'month') {
      if (!/^\d{4}$/.test(state.anchor)) state.anchor = String(now.getFullYear());
    } else {
      state.anchor = '';
    }
    return state.anchor;
  }

  window.openAdvancedPanel = function () {
    var modal = $('advModal');
    if (!modal) return;
    modal.className = 'modal-overlay active';
    window.switchAdvTab(state.tab || 'traffic');
  };

  window.closeAdvancedPanel = function () {
    var modal = $('advModal');
    if (modal) modal.className = 'modal-overlay';
  };

  window.switchAdvTab = function (tab) {
    state.tab = tab;
    var panes = { traffic: 'advTraffic', recovery: 'advRecovery', deleted: 'advDeleted' };
    Object.keys(panes).forEach(function (k) {
      var el = $(panes[k]);
      if (el) el.style.display = k === tab ? 'block' : 'none';
    });
    var tabs = document.querySelectorAll('.adv-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].className = 'adv-tab' + (tabs[i].getAttribute('data-tab') === tab ? ' active' : '');
    }
    if (tab === 'traffic') loadAdvAnalytics();
    if (tab === 'recovery') loadMissingAccounts();
    if (tab === 'deleted') loadDeletedArchives();
  };

  window.setAdvPeriod = function (period) {
    state.period = period;
    state.anchor = '';
    var seg = $('advPeriodSeg');
    if (seg) {
      var btns = seg.getElementsByTagName('button');
      for (var i = 0; i < btns.length; i++) {
        btns[i].className = btns[i].getAttribute('data-period') === period ? 'active' : '';
      }
    }
    loadAdvAnalytics();
  };

  window.shiftAdvAnchor = function (delta) {
    currentAnchor();
    if (state.period === 'day') {
      var parts = state.anchor.split('-');
      var dt = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      dt.setDate(dt.getDate() + delta);
      var today = new Date();
      today.setHours(0, 0, 0, 0);
      if (dt.getTime() > today.getTime()) dt = today;
      state.anchor = dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
    } else if (state.period === 'month') {
      var yearNow = new Date().getFullYear();
      var targetYear = parseInt(state.anchor, 10) + delta;
      state.anchor = String(Math.min(targetYear, yearNow));
    }
    loadAdvAnalytics();
  };

  // 顶部核心指标（参考 Plausible / Umami 的 KPI 卡片）
  function renderKpis(total) {
    var box = $('advKpis');
    if (!box) return;
    var items = [
      ['独立 IP', total.uv || 0],
      ['浏览量', total.pv || 0],
      ['登录用户', total.users || 0],
      ['纯访客 IP', total.guestUv || 0]
    ];
    box.innerHTML = items.map(function (it) {
      return '<div class="adv-kpi"><b>' + esc(it[1]) + '</b><span>' + esc(it[0]) + '</span></div>';
    }).join('');
  }

  // 账号找回的数据来源概览
  function renderRecoveryKpis(stats) {
    var box = $('advRecoveryKpis');
    if (!box) return;
    var items = [
      ['现有账号', stats.users],
      ['注册备份', stats.backupFiles],
      ['注销归档', stats.deletedFiles],
      ['数据库账号', stats.dbUsers]
    ];
    box.innerHTML = items.map(function (it) {
      var v = (it[1] === undefined || it[1] === null) ? '-' : it[1];
      return '<div class="adv-kpi"><b>' + esc(v) + '</b><span>' + esc(it[0]) + '</span></div>';
    }).join('');
  }

  // 横向条形列表（热门页面 / 活跃用户 / 访问趋势）
  function renderBars(el, rows, emptyText) {
    if (!el) return;
    if (!rows || !rows.length) {
      el.innerHTML = '<div class="adv-empty">' + esc(emptyText) + '</div>';
      return;
    }
    var max = 0;
    rows.forEach(function (r) { if (r.value > max) max = r.value; });
    el.innerHTML = rows.map(function (r) {
      var w = max ? Math.max(2, Math.round(r.value / max * 100)) : 2;
      return '<div class="adv-bar-row" title="' + esc(r.label) + '：' + esc(r.value) + '">' +
        '<div class="adv-bar" style="width:' + w + '%"></div>' +
        '<span class="adv-bar-label">' + esc(r.label) + '</span>' +
        '<b>' + esc(r.value) + '</b>' +
        '</div>';
    }).join('');
  }

  function fmtClock(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  // 当日访客明细：一个 IP（或一个用户）单独一行
  function renderVisitorDetail(detail) {
    var box = $('advVisitorBox');
    if (!box) return;
    if (state.period !== 'day') { box.style.display = 'none'; return; }
    box.style.display = 'block';
    var head = $('advVisitorHead');
    var body = $('advVisitorBody');
    var sum = $('advVisitorSummary');
    if (!detail || !detail.tracked) {
      if (head) head.innerHTML = '<tr><th>访客</th></tr>';
      if (body) body.innerHTML = '<tr><td class="adv-empty">这一天还没有访客明细（明细从本次更新后开始记录）</td></tr>';
      if (sum) sum.textContent = '';
      return;
    }
    if (state.visitorMode === 'user') {
      if (head) head.innerHTML = '<tr><th>用户名</th><th>访问次数</th><th>IP 数</th><th>首次</th><th>最近</th><th>涉及 IP</th></tr>';
      if (!detail.users.length) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">这一天没有登录用户访问</td></tr>';
      } else if (body) {
        body.innerHTML = detail.users.map(function (u) {
          return '<tr><td>' + esc(u.username) + '</td><td>' + esc(u.pv) + '</td><td>' + esc(u.ipCount) + '</td>' +
            '<td>' + esc(fmtClock(u.first)) + '</td><td>' + esc(fmtClock(u.last)) + '</td>' +
            '<td class="adv-ip-cell">' + esc((u.ips || []).join(' ')) + '</td></tr>';
        }).join('');
      }
      if (sum) sum.textContent = '登录用户 ' + esc(detail.userCount) + ' 个';
    } else {
      if (head) head.innerHTML = '<tr><th>IP</th><th>身份</th><th>访问次数</th><th>首次</th><th>最近</th><th>访问页面</th></tr>';
      if (!detail.visitors.length) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">这一天还没有访客</td></tr>';
      } else if (body) {
        body.innerHTML = detail.visitors.map(function (v) {
          var who = v.user ? ('<span class="adv-tag">' + esc(v.user) + '</span>') : '<span class="adv-tag log">纯访客</span>';
          var pages = (v.pages || []).map(function (x) { return esc(x.path) + '(' + esc(x.pv) + ')'; }).join('<br>');
          return '<tr><td class="adv-ip-cell">' + esc(v.ip) + '</td><td>' + who + '</td><td>' + esc(v.pv) + '</td>' +
            '<td>' + esc(fmtClock(v.first)) + '</td><td>' + esc(fmtClock(v.last)) + '</td>' +
            '<td class="adv-ip-cell">' + (pages || '-') + '</td></tr>';
        }).join('');
      }
      if (sum) sum.textContent = '访客 IP ' + esc(detail.visitorCount) + ' 个 · 纯访客 IP ' + esc(detail.guestIpCount) + ' 个';
    }
  }

  window.setVisitorMode = function (mode) {
    state.visitorMode = mode === 'user' ? 'user' : 'ip';
    var seg = $('advVisitorSeg');
    if (seg) {
      var btns = seg.getElementsByTagName('button');
      for (var i = 0; i < btns.length; i++) {
        btns[i].className = btns[i].getAttribute('data-mode') === state.visitorMode ? 'active' : '';
      }
    }
    renderVisitorDetail(state.lastDetail);
  };

  function renderTraffic(data) {
    var label = $('advAnchorLabel');
    if (label) {
      if (state.period === 'year') label.textContent = '全部年份';
      else if (state.period === 'day') label.textContent = state.anchor + ' 当天';
      else label.textContent = state.anchor + ' 年';
    }
    var since = $('advTrafficSince');
    if (since) since.textContent = data.since ? ('数据起点 ' + data.since + '，埋点从开通后开始累计') : '暂无访问数据';

    renderKpis(data.totals || {});

    var trendPanel = $('advTrendPanel');
    var grid = $('advGrid');
    if (state.period === 'day') {
      // 日视图只有一天，趋势没有意义：隐藏趋势，主体变成 2 列
      if (trendPanel) trendPanel.style.display = 'none';
      if (grid) grid.className = 'adv-grid two';
    } else {
      if (trendPanel) trendPanel.style.display = '';
      if (grid) grid.className = 'adv-grid';
      renderBars($('advTrendBars'), (data.buckets || [])
        .filter(function (b) { return b.pv > 0; })
        .map(function (b) { return { label: b.key, value: b.pv }; })
        .reverse(), '这段时间没有访问记录');
    }

    renderBars($('advPageBars'), (data.topPages || []).map(function (p) {
      return { label: p.path, value: p.pv };
    }), '暂无页面访问');

    renderBars($('advUserBars'), (data.topUsers || []).map(function (u) {
      return { label: u.username, value: u.pv };
    }), '暂无登录用户访问');

    state.lastDetail = data.detail || null;
    renderVisitorDetail(state.lastDetail);
  }

  function loadAdvAnalytics() {
    var kpis = $('advKpis');
    if (kpis) kpis.innerHTML = '<div class="adv-empty" style="grid-column:1/-1;">加载中...</div>';
    var anchor = currentAnchor();
    var url = API.analytics + '?period=' + encodeURIComponent(state.period);
    if (anchor) url += '&date=' + encodeURIComponent(anchor);
    request(url).then(function (data) {
      if (!data || !data.success) {
        if (kpis) kpis.innerHTML = '<div class="adv-empty" style="grid-column:1/-1;">' + esc((data && data.error) || '加载失败') + '</div>';
        return;
      }
      renderTraffic(data);
    });
  }

  // === 账号找回 ===
  window.scanAccounts = function () {
    var input = $('advScanInput');
    var q = input ? String(input.value || '').trim() : '';
    var body = $('advScanBody');
    if (!q) {
      toast('请输入用户名 / 昵称 / 邮箱', true);
      return;
    }
    if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">扫描中...</td></tr>';
    request(API.recoveryScan + '?q=' + encodeURIComponent(q)).then(function (data) {
      if (!data || !data.success) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">' + esc((data && data.error) || '扫描失败') + '</td></tr>';
        return;
      }
      state.scan = data.items || [];
      state.scanMode = 'scan';
      renderScan(data);
    });
  };

  // 备份全部账号（含头像、用户名、ID、邮箱）
  window.createAllBackup = function () {
    if (!window.confirm('将为全部账号创建备份（含头像、用户名、ID、邮箱）？账号较多时需要一点时间。')) return;
    toast('正在备份全部账号...');
    request(API.backupCreate, { method: 'POST', body: { usernames: [] } }).then(function (data) {
      if (!data || !data.success) {
        toast('备份失败：' + ((data && data.error) || '未知错误'), true);
        return;
      }
      toast('已备份 ' + data.created + ' / ' + data.total + ' 个账号');
      if (state.scanMode === 'backup') loadBackupList();
      else loadMissingAccounts();
    });
  };

  // 删除单个备份文件
  window.deleteBackup = function (idx) {
    var it = state.scan[idx];
    if (!it || !it.backupFile) return;
    if (!window.confirm('确定删除「' + it.username + '」的这份备份？删除后不能再靠它恢复。')) return;
    request(API.backupDelete, { method: 'POST', body: { files: [it.backupFile] } }).then(function (data) {
      if (!data || !data.success || !data.deleted) {
        toast('删除失败：' + ((data && data.error) || '未删除'), true);
        return;
      }
      toast('备份已删除');
      if (state.scanMode === 'backup') loadBackupList();
      else if (state.scanMode === 'scan') scanAccounts();
      else loadMissingAccounts();
    });
  };

  // 自动比对：备份 / 注销归档 / 日志 / 数据库 × 现有账号列表，直接列出缺失账号
  window.loadMissingAccounts = function () {
    var body = $('advScanBody');
    if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">正在比对备份、归档、日志和数据库...</td></tr>';
    request(API.recoveryMissing).then(function (data) {
      if (!data || !data.success) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">' + esc((data && data.error) || '比对失败') + '</td></tr>';
        return;
      }
      state.scan = data.items || [];
      state.scanMode = 'missing';
      renderScan({ keyword: data.keyword || '自动比对缺失账号', items: state.scan, scannedLogs: data.scannedLogs });
      renderRecoveryKpis(data.stats || {});
      var badge = $('advMissingBadge');
      if (badge) {
        var missing = (data.stats && data.stats.missing) || 0;
        badge.textContent = missing ? ('缺失 ' + missing + ' 个') : '无缺失';
        badge.className = 'adv-badge' + (missing ? '' : ' ok');
      }
    });
  };

  // 直接浏览全部注册备份（不输入关键词也能挑）
  window.loadBackupList = function () {
    var body = $('advScanBody');
    if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">加载中...</td></tr>';
    request(API.recoveryList + '?type=backup&limit=200').then(function (data) {
      if (!data || !data.success) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">' + esc((data && data.error) || '加载失败') + '</td></tr>';
        return;
      }
      state.scan = (data.items || []).map(function (it) {
        return {
          username: it.username,
          nickname: it.nickname,
          email: it.email,
          id: it.id,
          createdAt: it.createdAt,
          avatar: it.avatar,
          exists: it.exists,
          backupFile: it.file,
          deletedFile: '',
          savedAt: it.savedAt,
          sources: ['backup'],
          logCount: 0,
          logs: []
        };
      });
      state.scanMode = 'backup';
      var total = data.total || state.scan.length;
      var label = total > state.scan.length
        ? ('全部备份（显示最近 ' + state.scan.length + ' 份，共 ' + total + ' 份）')
        : ('全部备份（' + total + ' 份）');
      renderScan({ keyword: label, items: state.scan, scannedLogs: 0 });
    });
  };

  function renderScan(data) {
    var body = $('advScanBody');
    if (!body) return;
    var items = data.items || [];
    var box = $('advScanResult');
    if (box) {
      box.innerHTML = '<div class="adv-res-item">' + esc(data.keyword) + ' · 命中 ' + items.length + ' 个账号 · 已扫描日志 ' + esc(data.scannedLogs) + ' 条</div>';
    }
    if (!items.length) {
      body.innerHTML = '<tr><td colspan="6" class="adv-empty">没有找到相关记录</td></tr>';
      return;
    }
    body.innerHTML = items.map(function (it, i) {
      var tags = [];
      if (it.inDb) tags.push('<span class="adv-tag">数据库</span>');
      if (it.backupFile) tags.push('<span class="adv-tag">注册备份</span>');
      if (it.deletedFile) tags.push('<span class="adv-tag del">注销归档</span>');
      if (it.sources && it.sources.indexOf('log') >= 0) tags.push('<span class="adv-tag log">日志 ' + esc(it.logCount) + ' 条</span>');
      var status = it.exists
        ? '<span class="adv-tag log">账号仍存在</span>'
        : '<span class="adv-tag del">账号缺失</span>';
      var sub = [];
      if (it.id) sub.push(it.id);
      if (it.createdAt) sub.push(fmtDate(it.createdAt));
      if (it.savedAt) sub.push('备份 ' + fmtDateTime(it.savedAt));
      var avatar = it.avatar
        ? '<img class="adv-mini-avatar" src="' + esc(it.avatar) + '" alt="" loading="lazy">'
        : '<span class="adv-mini-avatar"></span>';
      var delBtn = it.backupFile ? ' <button type="button" class="adv-link-btn" onclick="deleteBackup(' + i + ')">删除备份</button>' : '';
      return '<tr>' +
        '<td><input type="checkbox" class="adv-scan-check" data-idx="' + i + '"></td>' +
        '<td><div class="adv-account-row">' + avatar + '<div class="adv-account">' + esc(it.username) + (sub.length ? '<small>' + esc(sub.join(' · ')) + '</small>' : '') + '</div></div></td>' +
        '<td>' + esc(it.nickname || '-') + '</td>' +
        '<td class="adv-email"><input type="text" id="advScanEmail' + i + '" value="' + esc(it.email) + '" placeholder="无邮箱，可手动填写"></td>' +
        '<td>' + tags.join('') + '</td>' +
        '<td>' + status + delBtn + '</td>' +
        '</tr>';
    }).join('');
  }

  window.toggleAdvAll = function (kind) {
    var masterId = kind === 'deleted' ? 'advDeletedAll' : 'advScanAll';
    var cls = kind === 'deleted' ? 'adv-del-check' : 'adv-scan-check';
    var master = $(masterId);
    var on = master ? !!master.checked : false;
    var list = document.querySelectorAll('.' + cls);
    for (var i = 0; i < list.length; i++) list[i].checked = on;
  };

  function checkedIndexes(cls) {
    var list = document.querySelectorAll('.' + cls);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].checked) out.push(parseInt(list[i].getAttribute('data-idx'), 10));
    }
    return out;
  }

  function rowEmail(prefix, idx) {
    var el = $(prefix + idx);
    return el ? String(el.value || '').trim() : '';
  }

  function renderResults(boxId, results) {
    var box = $(boxId);
    if (!box) return;
    if (!results || !results.length) {
      box.innerHTML = '<div class="adv-res-item">没有处理结果</div>';
      return;
    }
    box.innerHTML = results.map(function (r) {
      if (!r.ok) {
        return '<div class="adv-res-item" style="color:var(--xh-red);">✕ ' + esc(r.username || '未知账号') + '：' + esc(r.message || '处理失败') + '</div>';
      }
      var mail = r.mailSent ? '邮件已发送' : ('邮件未发送' + (r.mailError ? '（' + r.mailError + '）' : ''));
      var pwd = r.tempPassword ? ('临时密码：<strong>' + esc(r.tempPassword) + '</strong>') : '密码沿用原来的（未改动）';
      return '<div class="adv-res-item">✓ ' + esc(r.username) + '（' + esc(r.nickname) + '） ' + pwd + ' · ' + esc(mail) + '</div>';
    }).join('');
  }

  window.restoreSelected = function () {
    var idxs = checkedIndexes('adv-scan-check');
    if (!idxs.length) {
      toast('请先勾选要恢复的账号', true);
      return;
    }
    var items = [];
    idxs.forEach(function (i) {
      var it = state.scan[i];
      if (!it) return;
      if (it.exists) return;
      var source = it.inDb ? 'mysql' : (it.backupFile ? 'backup' : (it.deletedFile ? 'deleted' : ''));
      if (!source) return;
      items.push({
        source: source,
        file: source === 'backup' ? it.backupFile : (source === 'deleted' ? it.deletedFile : ''),
        username: it.username,
        email: rowEmail('advScanEmail', i)
      });
    });
    if (!items.length) {
      toast('所选账号没有可还原的数据（可改用「额外重建」）', true);
      return;
    }
    var sendMail = $('advSendMail') ? !!$('advSendMail').checked : true;
    var box = $('advScanResult');
    if (box) box.innerHTML = '<div class="adv-res-item">正在恢复 ' + items.length + ' 个账号...</div>';
    request(API.recoveryRestore, { method: 'POST', body: { items: items, sendMail: sendMail } }).then(function (data) {
      if (!data || !data.success) {
        if (box) box.innerHTML = '<div class="adv-res-item" style="color:var(--xh-red);">' + esc((data && data.error) || '恢复失败') + '</div>';
        return;
      }
      renderResults('advScanResult', data.results);
      if (typeof window.loadUsers === 'function') window.loadUsers();
    });
  };

  window.rebuildSelected = function () {
    var idxs = checkedIndexes('adv-scan-check');
    if (!idxs.length) {
      toast('请先勾选要重建的账号', true);
      return;
    }
    var items = [];
    idxs.forEach(function (i) {
      var it = state.scan[i];
      if (!it || it.exists) return;
      items.push({
        username: it.username,
        nickname: it.nickname,
        email: rowEmail('advScanEmail', i) || it.email,
        createdAt: it.createdAt
      });
    });
    if (!items.length) {
      toast('所选账号当前都已存在，无需重建', true);
      return;
    }
    var sendMail = $('advSendMail') ? !!$('advSendMail').checked : true;
    var box = $('advScanResult');
    if (box) box.innerHTML = '<div class="adv-res-item">正在重建 ' + items.length + ' 个账号...</div>';
    request(API.recoveryRebuild, { method: 'POST', body: { items: items, sendMail: sendMail } }).then(function (data) {
      if (!data || !data.success) {
        if (box) box.innerHTML = '<div class="adv-res-item" style="color:var(--xh-red);">' + esc((data && data.error) || '重建失败') + '</div>';
        return;
      }
      renderResults('advScanResult', data.results);
      if (typeof window.loadUsers === 'function') window.loadUsers();
    });
  };

  // === 误注销恢复 ===
  window.loadDeletedArchives = function () {
    var body = $('advDeletedBody');
    if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">加载中...</td></tr>';
    var input = $('advDeletedInput');
    var q = input ? String(input.value || '').trim() : '';
    var url = API.recoveryList + '?type=deleted&limit=200' + (q ? '&q=' + encodeURIComponent(q) : '');
    request(url).then(function (data) {
      if (!data || !data.success) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">' + esc((data && data.error) || '加载失败') + '</td></tr>';
        return;
      }
      state.deleted = data.items || [];
      var cnt0 = $('advDeletedCount');
      if (cnt0) cnt0.textContent = '共 ' + state.deleted.length + ' 条归档';
      if (!state.deleted.length) {
        if (body) body.innerHTML = '<tr><td colspan="6" class="adv-empty">暂无注销归档</td></tr>';
        return;
      }
      if (body) {
        body.innerHTML = state.deleted.map(function (it, i) {
          var status = it.exists ? '<span class="adv-tag log">账号已存在</span>' : '<span class="adv-tag">可还原</span>';
          return '<tr>' +
            '<td><input type="checkbox" class="adv-del-check" data-idx="' + i + '"></td>' +
            '<td><div class="adv-account">' + esc(it.username) + '<small>' + esc(it.id || '') + '</small></div></td>' +
            '<td>' + esc(it.nickname || '-') + '</td>' +
            '<td class="adv-email"><input type="text" id="advDelEmail' + i + '" value="' + esc(it.email) + '" placeholder="无邮箱，可手动填写"></td>' +
            '<td>' + esc(fmtDateTime(it.savedAt)) + '</td>' +
            '<td>' + status + '</td>' +
            '</tr>';
        }).join('');
        var cnt = $('advDeletedCount');
        if (cnt) cnt.textContent = '共 ' + state.deleted.length + ' 条归档';
      }
    });
  };

  window.restoreDeletedSelected = function () {
    var idxs = checkedIndexes('adv-del-check');
    if (!idxs.length) {
      toast('请先勾选要还原的账号', true);
      return;
    }
    var items = [];
    idxs.forEach(function (i) {
      var it = state.deleted[i];
      if (!it) return;
      items.push({
        source: 'deleted',
        file: it.file,
        username: it.username,
        email: rowEmail('advDelEmail', i) || it.email
      });
    });
    var sendMail = $('advDelSendMail') ? !!$('advDelSendMail').checked : true;
    var box = $('advDeletedResult');
    if (box) box.innerHTML = '<div class="adv-res-item">正在还原 ' + items.length + ' 个账号...</div>';
    request(API.recoveryRestore, { method: 'POST', body: { items: items, sendMail: sendMail } }).then(function (data) {
      if (!data || !data.success) {
        if (box) box.innerHTML = '<div class="adv-res-item" style="color:var(--xh-red);">' + esc((data && data.error) || '还原失败') + '</div>';
        return;
      }
      renderResults('advDeletedResult', data.results);
      loadDeletedArchives();
      if (typeof window.loadUsers === 'function') window.loadUsers();
    });
  };
})();
