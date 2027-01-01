/* 音乐管理后台 · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/music-player/admin.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/music-player/admin-page.js */

(function () {
  'use strict';

  const CHECK_API = '/api/yaoLing/admin/check';
  const STATS_API = '/api/yaoLing/admin/music/stats';
  const PLAYLIST_API = '/api/yaoLing/admin/music/playlist';
  const UPLOAD_API = '/api/yaoLing/admin/music/upload';
  const PLAYLIST_URL = '/xiaoheiwo/music-player/playlist.json';

  let playlist = { name: '罗小黑音乐', cover: 'music/bg.jpg', songs: [] };
  let dirty = false;

  const $ = (id) => document.getElementById(id);

  function setStatus(el, text, type) {
    el.textContent = text || '';
    el.className = 'status' + (type ? ' ' + type : '');
  }

  async function init() {
    try {
      const res = await fetch(CHECK_API, { credentials: 'same-origin' });
      const data = await res.json();
      if (!data || !data.isAdmin) return showDeny();
      $('whoami').textContent = '你好，' + (data.user.nickname || data.user.username);
      $('app').classList.remove('hidden');
      loadStats();
      loadPlaylist();
      bindEvents();
    } catch (e) {
      showDeny();
    }
  }

  function showDeny() {
    $('denyBox').classList.remove('hidden');
    $('app').classList.add('hidden');
  }

  async function loadStats() {
    try {
      const res = await fetch(STATS_API, { credentials: 'same-origin', cache: 'no-store' });
      const data = await res.json();
      if (!data || !data.success) return;
      $('statTotal').textContent = data.total;
      $('statToday').textContent = data.today;
      $('statWeek').textContent = data.weekTotal;
      renderChart(data.days || []);
    } catch (e) {
      console.error('读取统计失败', e);
    }
  }

  function renderChart(days) {
    const chart = $('visitChart');
    chart.innerHTML = '';
    const last = days.slice(-7);
    if (!last.length) {
      chart.innerHTML = '<div class="chart-empty">暂无访问数据</div>';
      return;
    }
    const max = Math.max(1, ...last.map(d => d.count));
    last.forEach((d) => {
      const col = document.createElement('div');
      col.className = 'col';
      const num = document.createElement('div');
      num.className = 'num';
      num.textContent = d.count;
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.style.height = Math.max(3, Math.round(d.count / max * 100)) + '%';
      bar.title = d.date + '：' + d.count + ' 次';
      const date = document.createElement('div');
      date.className = 'date';
      date.textContent = d.date.slice(5);
      col.appendChild(num);
      col.appendChild(bar);
      col.appendChild(date);
      chart.appendChild(col);
    });
  }

  async function loadPlaylist() {
    try {
      const res = await fetch(PLAYLIST_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      playlist = {
        name: data.name || '罗小黑音乐',
        cover: data.cover || 'music/bg.jpg',
        songs: Array.isArray(data.songs) ? data.songs : []
      };
      $('playlistName').value = playlist.name;
      dirty = false;
      renderSongs();
      setStatus($('saveStatus'), '');
    } catch (e) {
      setStatus($('saveStatus'), '读取歌单失败：' + e.message, 'err');
    }
  }

  function renderSongs() {
    const body = $('songBody');
    body.innerHTML = '';
    $('songCount').textContent = playlist.songs.length + ' 首';

    if (!playlist.songs.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'empty';
      td.textContent = '歌单还没有歌曲，请在下方添加音乐';
      tr.appendChild(td);
      body.appendChild(tr);
      return;
    }

    playlist.songs.forEach((song, i) => {
      const tr = document.createElement('tr');

      const tdIdx = document.createElement('td');
      tdIdx.className = 'idx';
      tdIdx.textContent = i + 1;

      const tdTitle = document.createElement('td');
      tdTitle.className = 'title';
      const inputTitle = document.createElement('input');
      inputTitle.type = 'text';
      inputTitle.value = song.title || '';
      inputTitle.maxLength = 120;
      inputTitle.addEventListener('input', () => { song.title = inputTitle.value; markDirty(); });
      tdTitle.appendChild(inputTitle);

      const tdArtist = document.createElement('td');
      tdArtist.className = 'artist';
      const inputArtist = document.createElement('input');
      inputArtist.type = 'text';
      inputArtist.value = song.artist || '';
      inputArtist.maxLength = 120;
      inputArtist.addEventListener('input', () => { song.artist = inputArtist.value; markDirty(); });
      tdArtist.appendChild(inputArtist);

      const tdSrc = document.createElement('td');
      const srcLine = document.createElement('div');
      srcLine.className = 'url';
      srcLine.textContent = song.lrc ? '含歌词' : '无歌词';
      const playLine = document.createElement('audio');
      playLine.controls = true;
      playLine.preload = 'none';
      playLine.style.marginTop = '4px';
      playLine.style.width = '100%';
      playLine.style.maxWidth = '320px';
      playLine.src = encodeURI(song.src);
      tdSrc.appendChild(srcLine);
      tdSrc.appendChild(playLine);

      const tdOps = document.createElement('td');
      tdOps.className = 'ops';
      const up = document.createElement('button');
      up.className = 'btn small';
      up.type = 'button';
      up.textContent = '上移';
      up.disabled = i === 0;
      up.addEventListener('click', () => moveSong(i, -1));
      const down = document.createElement('button');
      down.className = 'btn small';
      down.type = 'button';
      down.textContent = '下移';
      down.disabled = i === playlist.songs.length - 1;
      down.style.marginLeft = '4px';
      down.addEventListener('click', () => moveSong(i, 1));
      const del = document.createElement('button');
      del.className = 'btn small danger';
      del.type = 'button';
      del.textContent = '删除';
      del.style.marginLeft = '4px';
      del.addEventListener('click', () => removeSong(i));
      tdOps.appendChild(up);
      tdOps.appendChild(down);
      tdOps.appendChild(del);

      tr.appendChild(tdIdx);
      tr.appendChild(tdTitle);
      tr.appendChild(tdArtist);
      tr.appendChild(tdSrc);
      tr.appendChild(tdOps);
      body.appendChild(tr);
    });
  }

  function markDirty() {
    dirty = true;
    setStatus($('saveStatus'), '有未保存的修改', '');
  }

  function moveSong(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= playlist.songs.length) return;
    const tmp = playlist.songs[index];
    playlist.songs[index] = playlist.songs[target];
    playlist.songs[target] = tmp;
    renderSongs();
    markDirty();
  }

  function removeSong(index) {
    if (!confirm('确定删除《' + (playlist.songs[index].title || '未命名') + '》？')) return;
    playlist.songs.splice(index, 1);
    renderSongs();
    markDirty();
  }

  async function savePlaylist(extraStatusEl) {
    const statusEl = extraStatusEl || $('saveStatus');
    $('saveBtn').disabled = true;
    setStatus(statusEl, '保存中…');
    try {
      playlist.name = $('playlistName').value.trim() || '罗小黑音乐';
      const res = await fetch(PLAYLIST_API, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playlist })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '保存失败');
      playlist = data.playlist;
      dirty = false;
      renderSongs();
      setStatus(statusEl, '已保存', 'ok');
      setTimeout(() => { if (!dirty) setStatus(statusEl, ''); }, 2500);
      return true;
    } catch (e) {
      setStatus(statusEl, e.message, 'err');
      return false;
    } finally {
      $('saveBtn').disabled = false;
    }
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.readAsDataURL(file);
    });
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('读取文件失败'));
      reader.readAsText(file, 'UTF-8');
    });
  }

  async function uploadFile(payload) {
    const res = await fetch(UPLOAD_API, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || '上传失败');
    return data.url;
  }

  async function addMusic() {
    const statusEl = $('uploadStatus');
    const audioInput = $('audioFile');
    const file = audioInput.files && audioInput.files[0];
    if (!file) return setStatus(statusEl, '请选择音频文件', 'err');
    if (file.size > 50 * 1024 * 1024) return setStatus(statusEl, '音频不能超过 50MB', 'err');

    const baseName = file.name.replace(/\.[^.]+$/, '');
    const title = $('songTitle').value.trim() || baseName;
    const artist = $('songArtist').value.trim();

    const coverFile = $('coverFile').files && $('coverFile').files[0];
    const lrcFile = $('lrcFile').files && $('lrcFile').files[0];
    if (coverFile && coverFile.size > 5 * 1024 * 1024) return setStatus(statusEl, '封面不能超过 5MB', 'err');
    if (lrcFile && lrcFile.size > 1024 * 1024) return setStatus(statusEl, '歌词文件不能超过 1MB', 'err');

    const btn = $('addBtn');
    btn.disabled = true;
    try {
      setStatus(statusEl, '正在上传音频…');
      const audioData = await readFileAsDataURL(file);
      const src = await uploadFile({ kind: 'audio', filename: file.name, data: audioData });

      const song = { title, artist, src };

      if (coverFile) {
        setStatus(statusEl, '正在上传封面…');
        const coverData = await readFileAsDataURL(coverFile);
        song.cover = await uploadFile({ kind: 'cover', filename: coverFile.name, data: coverData });
      }
      if (lrcFile) {
        setStatus(statusEl, '正在上传歌词…');
        const text = await readFileAsText(lrcFile);
        song.lrc = await uploadFile({ kind: 'lrc', filename: lrcFile.name, text });
      }

      playlist.songs.push(song);
      renderSongs();
      const ok = await savePlaylist(statusEl);
      if (ok) {
        setStatus(statusEl, '《' + title + '》已添加并保存', 'ok');
        audioInput.value = '';
        $('coverFile').value = '';
        $('lrcFile').value = '';
        $('songTitle').value = '';
        $('songArtist').value = '';
      }
    } catch (e) {
      setStatus(statusEl, e.message, 'err');
    } finally {
      btn.disabled = false;
    }
  }

  function bindEvents() {
    $('saveBtn').addEventListener('click', () => savePlaylist());
    $('reloadBtn').addEventListener('click', () => {
      if (dirty && !confirm('有未保存的修改，确定重新读取？')) return;
      loadPlaylist();
    });
    $('playlistName').addEventListener('input', markDirty);
    $('audioFile').addEventListener('change', () => {
      const file = $('audioFile').files && $('audioFile').files[0];
      if (file && !$('songTitle').value.trim()) {
        $('songTitle').value = file.name.replace(/\.[^.]+$/, '');
      }
    });
    $('addBtn').addEventListener('click', addMusic);
    window.addEventListener('beforeunload', (e) => {
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  init();
})();
