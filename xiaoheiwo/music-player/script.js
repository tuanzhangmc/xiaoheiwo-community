/* 音乐播放器 - 交互逻辑 */

(function () {
    'use strict';

    // DOM 元素
    const audio = document.getElementById('audio');
    const btnPlay = document.getElementById('btnPlay');
    const btnPrev = document.getElementById('btnPrev');
    const btnNext = document.getElementById('btnNext');
    const btnShuffle = document.getElementById('btnShuffle');
    const btnRepeat = document.getElementById('btnRepeat');
    const iconPlay = document.getElementById('iconPlay');
    const iconPause = document.getElementById('iconPause');
    const progressBar = document.getElementById('progressBar');
    const progressFill = document.getElementById('progressFill');
    const progressHandle = document.getElementById('progressHandle');
    const timeCurrent = document.getElementById('timeCurrent');
    const timeTotal = document.getElementById('timeTotal');
    const lyricsList = document.getElementById('lyricsList');
    const lyricsReflectionList = document.querySelector('#lyricsReflection .lyrics-list');
    const record = document.getElementById('record');
    const uploadToggle = document.getElementById('uploadToggle');
    const uploadContent = document.getElementById('uploadContent');
    const blurSlider = document.getElementById('blurSlider');
    const blurValue = document.getElementById('blurValue');
    const reflectSource = document.getElementById('reflectSource');
    const reflectionStage = document.getElementById('reflectionStage');
    const waterTurbulence = document.querySelector('#waterRipple feTurbulence');
    const waterDisplacement = document.querySelector('#waterRipple feDisplacementMap');

    // 状态
    let lyrics = [];          // 解析后的歌词数组
    let lrcMeta = {};         // LRC 元数据（ti/ar/al）
    let currentLyricIndex = -1;
    let isPlaying = false;
    let isShuffle = false;
    let isRepeat = false;
    let isDragging = false;
    let reflectionClone = null;
    let currentIndex = -1;    // 当前播放的队列下标（-1 表示播放自定义上传音频）
    let currentSong = null;   // 当前队列歌曲对象

    // 默认歌单
    let defaultPlaylist = {
        name: '罗小黑音乐',
        cover: 'music/bg.jpg',
        songs: [
            { title: '不再流浪', artist: '周深', src: 'music/不再流浪-周深.mp3', lrc: 'music/不再流浪-周深.lrc' },
            { title: '嘘', artist: '艾索', src: 'music/嘘-艾索.mp3', lrc: 'music/嘘-艾索.lrc' },
            { title: '嘘', artist: '艾索 (Pro)', src: 'music/嘘-艾索pro.mp3', lrc: 'music/嘘-艾索pro.lrc' },
            { title: '宝贝别哭', artist: '艾索', src: 'music/宝贝别哭-艾索.mp3', lrc: 'music/宝贝别哭-艾索.lrc' },
            { title: '晚安喵', artist: '艾索', src: 'music/晚安喵-艾索.mp3', lrc: 'music/晚安喵-艾索.lrc' },
            { title: '嘿咻狂想曲', artist: '', src: 'music/嘿咻狂想曲.mp3' },
            { title: '有你为家', artist: '醉雪', src: 'music/有你为家（《罗小黑战记》无限&amp;小黑原创同人曲）-醉雪.mp3', lrc: 'music/有你为家（《罗小黑战记》无限&amp;小黑原创同人曲）-醉雪.lrc' },
            { title: '走过世界每个角落', artist: '周笔畅', src: 'music/走过世界每个角落-周笔畅.mp3', lrc: 'music/走过世界每个角落-周笔畅.lrc' },
            { title: 'Unity', artist: '', src: 'music/unity.mp3' },
            { title: '梦游', artist: '罗小黑战记', src: 'music/梦游-罗小黑战记.m4a', lrc: 'music/梦游-罗小黑战记.lrc', cover: 'music/梦游-罗小黑战记-封面.jpg' }
        ]
    };

    // 无歌词文件时使用的占位歌词
    function makeFallbackLrc(song) {
        const t = song && song.title ? song.title : '未命名歌曲';
        const a = song && song.artist ? song.artist : '未知艺术家';
        return `[ti:${t}]\n[ar:${a}]\n\n[00:00.00]暂无歌词，请欣赏音乐`;
    }

    // 默认 LRC 歌词（占位示例，可通过上传 LRC 替换）
    const defaultLrc = `[ti:未命名歌曲]
[ar:未知艺术家]
[al:Unknown]
[by:Yuanbao]

[00:00.00]欢迎使用音乐播放器
[00:05.00]请上传 MP3 和 LRC 文件开始体验
[00:10.00]`;

    // Web Audio API（用于驱动水波纹强度）
    let audioCtx = null;
    let analyser = null;
    let sourceNode = null;
    let visualizerRunning = false;
    let smoothedEnergy = 0;

    // 水波纹动画
    let rippleFrameId = null;
    let rippleTime = 0;
    let lastSyncTime = 0;

    function initAudioVisualizer() {
        if (audioCtx) return;
        try {
            audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 256;
            sourceNode = audioCtx.createMediaElementSource(audio);
            sourceNode.connect(analyser);
            analyser.connect(audioCtx.destination);
        } catch (e) {
            console.warn('Web Audio API 不可用:', e);
        }
    }

    function getAudioEnergy() {
        if (!analyser) return 0;
        const n = analyser.frequencyBinCount;
        const data = new Uint8Array(n);
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < n; i++) sum += data[i];
        return sum / n / 255;
    }

    // 水面倒影：克隆控制栏并实时同步状态
    function positionReflection() {
        if (!reflectSource || !reflectionStage) return;
        // 移动端 CSS 已接管 fixed 定位，JS 不再覆盖，避免错位
        if (window.innerWidth <= 900) {
            reflectionStage.style.top = '';
            reflectionStage.style.bottom = '';
            reflectionStage.style.height = '';
            reflectionStage.style.left = '';
            reflectionStage.style.width = '';
            return;
        }
        const rect = reflectSource.getBoundingClientRect();
        // 舞台可能居中偏移，需要换算成相对 .scene 的坐标
        const sceneEl = document.querySelector('.scene');
        const sceneRect = sceneEl ? sceneEl.getBoundingClientRect() : { top: 0 };
        // 倒影从控制栏正下方开始，一直延伸到视口最底部（水面吸附底部）
        reflectionStage.style.top = (rect.bottom - sceneRect.top) + 'px';
        reflectionStage.style.bottom = 'auto';
        reflectionStage.style.height = Math.max(0, window.innerHeight - rect.bottom) + 'px';
    }

    function initReflection() {
        if (!reflectSource || !reflectionStage) return;
        reflectionStage.innerHTML = '';
        reflectionClone = reflectSource.cloneNode(true);
        reflectionClone.removeAttribute('id');
        reflectionClone.style.pointerEvents = 'none';
        reflectionStage.appendChild(reflectionClone);
        positionReflection();
        syncReflectionState();
    }

    function syncReflectionState() {
        if (!reflectionClone) return;

        const cloneFill = reflectionClone.querySelector('#progressFill');
        const cloneHandle = reflectionClone.querySelector('#progressHandle');
        if (cloneFill) cloneFill.style.width = progressFill.style.width;
        if (cloneHandle) cloneHandle.style.left = progressHandle.style.left;

        const clonePlay = reflectionClone.querySelector('#iconPlay');
        const clonePause = reflectionClone.querySelector('#iconPause');
        if (clonePlay) clonePlay.style.display = iconPlay.style.display;
        if (clonePause) clonePause.style.display = iconPause.style.display;
    }

    function startRippleAnimation() {
        if (rippleFrameId) return;
        let lastTime = performance.now();

        function loop(now) {
            const dt = (now - lastTime) / 1000;
            lastTime = now;
            rippleTime += dt;

            // 读取音频能量（无音频播放时水面保持平缓）
            let energy = 0;
            if (visualizerRunning && analyser) {
                energy = getAudioEnergy();
                smoothedEnergy += (energy - smoothedEnergy) * 0.15;
            } else {
                smoothedEnergy += (0 - smoothedEnergy) * 0.05;
            }
            const e = smoothedEnergy;

            // 更新 SVG 水波纹滤镜参数 - 细密横向水纹
            if (waterTurbulence && waterDisplacement) {
                const baseX = 0.045 + e * 0.035;
                const baseY = 0.003 + e * 0.004;
                waterTurbulence.setAttribute('baseFrequency', `${baseX.toFixed(5)} ${baseY.toFixed(5)}`);
                waterTurbulence.setAttribute('seed', Math.floor(rippleTime * 16 + e * 40));
                waterDisplacement.setAttribute('scale', (5 + e * 22).toFixed(1));
            }

            // 每 100ms 同步一次倒影状态
            if (now - lastSyncTime > 100) {
                syncReflectionState();
                lastSyncTime = now;
            }

            rippleFrameId = requestAnimationFrame(loop);
        }
        rippleFrameId = requestAnimationFrame(loop);
    }

    function stopRippleAnimation() {
        if (rippleFrameId) {
            cancelAnimationFrame(rippleFrameId);
            rippleFrameId = null;
        }
    }

    function startVisualizer() {
        if (!audioCtx) initAudioVisualizer();
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
        visualizerRunning = true;
    }

    function stopVisualizer() {
        visualizerRunning = false;
    }

    // 从后台歌单（playlist.json）加载；失败时保留内置默认歌单
    async function loadRemotePlaylist() {
        try {
            const res = await fetch('playlist.json?t=' + Date.now(), { cache: 'no-store' });
            if (!res.ok) return;
            const data = await res.json();
            if (data && Array.isArray(data.songs) && data.songs.length) {
                defaultPlaylist = {
                    name: data.name || defaultPlaylist.name,
                    cover: data.cover || defaultPlaylist.cover,
                    songs: data.songs
                };
            }
        } catch (e) {
            console.warn('加载后台歌单失败，使用内置歌单:', e);
        }
    }

    // 访问统计：每个浏览器会话上报一次
    function trackVisit() {
        try {
            if (sessionStorage.getItem('mp_visit_logged')) return;
            sessionStorage.setItem('mp_visit_logged', '1');
            fetch('/api/yaoLing/music/visit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: '{}',
                keepalive: true
            }).catch(() => { /* 统计失败不影响播放 */ });
        } catch (e) { /* 隐私模式下 sessionStorage 可能不可用 */ }
    }

    async function init() {
        await loadRemotePlaylist();
        trackVisit();
        renderPlaylist();
        // 默认加载歌单第一首（不自动播放，等待用户点击）
        if (defaultPlaylist.songs.length) {
            loadSong(0, { autoplay: false });
        } else {
            parseAndLoadLyrics(defaultLrc);
        }
        setupEventListeners();
        initBiliSearch();
        audio.volume = 0.8;
        initReflection();
        startRippleAnimation();
    }

    // LRC 解析
    function parseLrc(lrcText) {
        const lines = lrcText.split('\n');
        const result = [];
        const meta = {}; // ti/ar/al 等元数据
        const timeRegex = /\[(\d{2}):(\d{2})\.(\d{2,3})\]/;
        const metaRegex = /^\[(ti|ar|al|by|offset):(.*)\]$/i;

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            const metaMatch = trimmed.match(metaRegex);
            if (metaMatch) {
                meta[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
                continue;
            }

            const timeMatches = trimmed.match(/\[\d{2}:\d{2}\.\d{2,3}\]/g);
            if (timeMatches) {
                const text = trimmed.replace(/\[\d{2}:\d{2}\.\d{2,3}\]/g, '').trim();
                for (const tag of timeMatches) {
                    const m = tag.match(timeRegex);
                    if (m) {
                        const mins = parseInt(m[1], 10);
                        const secs = parseInt(m[2], 10);
                        const ms = parseInt(m[3].padEnd(3, '0'), 10);
                        const time = mins * 60 + secs + ms / 1000;
                        result.push({ time, text });
                    }
                }
            }
        }

        result.sort((a, b) => a.time - b.time);
        // 保存元数据供歌曲信息展示
        lrcMeta = meta;
        return result;
    }

    // 更新歌曲信息（歌名/歌手）
    function updateTrackInfo() {
        const titleEl = document.getElementById('trackTitle');
        const artistEl = document.getElementById('trackArtist');
        if (!titleEl) return;
        // 歌单歌曲优先使用列表数据，其次使用 LRC 元数据（上传场景）
        const title = (currentSong && currentSong.title) || lrcMeta.ti || '';
        const artist = (currentSong && currentSong.artist) || lrcMeta.ar || '';
        if (title) titleEl.textContent = title;
        if (artist) artistEl.textContent = artist;
    }

    // 歌单：渲染列表
    function renderPlaylist() {
        const list = document.getElementById('playlistList');
        if (!list) return;

        list.innerHTML = '';
        defaultPlaylist.songs.forEach((song, i) => {
            const li = document.createElement('li');
            li.className = 'playlist-item';
            li.dataset.index = i;
            li.innerHTML = `
                <span class="pl-index">${i + 1}</span>
                <span class="pl-playing"><span></span><span></span><span></span></span>
                <div class="pl-info">
                    <div class="pl-title"></div>
                    <div class="pl-artist"></div>
                </div>`;
            li.querySelector('.pl-title').textContent = song.title;
            li.querySelector('.pl-artist').textContent = song.artist || '未知艺术家';
            li.addEventListener('click', () => {
                loadSong(i, { autoplay: true });
            });
            list.appendChild(li);
        });

        const countEl = document.getElementById('playlistCount');
        if (countEl) countEl.textContent = defaultPlaylist.songs.length + ' 首';
    }

    // 歌单：高亮当前歌曲并滚动到可视区
    function highlightPlaylist() {
        const items = document.querySelectorAll('#playlistList .playlist-item');
        items.forEach((item, i) => {
            item.classList.toggle('active', i === currentIndex);
        });

        const list = document.getElementById('playlistList');
        const active = document.querySelector('#playlistList .playlist-item.active');
        if (list && active) {
            const top = active.offsetTop;
            const bottom = top + active.offsetHeight;
            if (top < list.scrollTop) {
                list.scrollTop = top - 8;
            } else if (bottom > list.scrollTop + list.clientHeight) {
                list.scrollTop = bottom - list.clientHeight + 8;
            }
        }
    }

    // 歌单：加载并播放指定歌曲
    function loadSong(index, { autoplay = false } = {}) {
        const song = defaultPlaylist.songs[index];
        if (!song) return;
        currentIndex = index;
        currentSong = song;

        // 唱片盒默认使用歌单封面 bg.jpg；单曲带 cover 时优先用单曲封面
        const sleeveImg = document.getElementById('sleeveImg');
        if (sleeveImg) {
            sleeveImg.src = song.cover || defaultPlaylist.cover;
            sleeveImg.style.display = '';
            document.getElementById('sleevePlaceholder').style.display = 'none';
        }

        audio.src = encodeURI(song.src);

        // 歌词：优先加载同名 .lrc，失败或无歌词文件时使用占位
        if (song.lrc) {
            fetch(encodeURI(song.lrc))
                .then((r) => {
                    if (!r.ok) throw new Error('lrc not found');
                    return r.text();
                })
                .then((text) => parseAndLoadLyrics(text))
                .catch(() => parseAndLoadLyrics(makeFallbackLrc(song)));
        } else {
            parseAndLoadLyrics(makeFallbackLrc(song));
        }

        updateTrackInfo();
        highlightPlaylist();

        if (autoplay) {
            audio.play().then(() => {
                setPlayingState(true);
                startVisualizer();
            }).catch(() => { /* 用户未交互时可能被浏览器拦截，忽略 */ });
        }
    }

    // 歌单：随机下一首（shuffle 模式）
    function randomIndex() {
        if (defaultPlaylist.songs.length <= 1) return 0;
        let idx;
        do {
            idx = Math.floor(Math.random() * defaultPlaylist.songs.length);
        } while (idx === currentIndex);
        return idx;
    }

    // 歌单：下一首 / 上一首
    function nextSong(autoplay = true) {
        if (!defaultPlaylist.songs.length) return;
        let next = currentIndex + 1;
        if (isShuffle) next = randomIndex();
        if (next >= defaultPlaylist.songs.length) next = 0;
        if (next < 0) next = 0; // 播放自定义音频时回到队列第一首
        loadSong(next, { autoplay });
    }

    function prevSong() {
        if (!defaultPlaylist.songs.length) return;
        let prev = currentIndex - 1;
        if (isShuffle) prev = randomIndex();
        if (prev < 0) prev = defaultPlaylist.songs.length - 1;
        loadSong(prev, { autoplay: true });
    }

    // 歌单：面板开关（控制栏"歌单"按钮，点击面板外关闭）
    function setupPlaylistToggle() {
        const toggle = document.getElementById('btnPlaylist');
        const content = document.getElementById('playlistContent');
        if (!toggle || !content) return;

        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const opening = content.style.display === 'none';
            content.style.display = opening ? '' : 'none';
            toggle.classList.toggle('active', opening);
        });

        document.addEventListener('click', (e) => {
            const panel = document.getElementById('playlistPanel');
            if (panel && !panel.contains(e.target) && content.style.display !== 'none') {
                content.style.display = 'none';
                toggle.classList.remove('active');
            }
        });
    }

    // 加载歌词到 DOM
    function loadLyricsToDOM(lyricsData) {
        lyricsList.innerHTML = '';

        for (let i = 0; i < 3; i++) {
            const li = document.createElement('li');
            li.className = 'placeholder';
            li.innerHTML = '&nbsp;';
            lyricsList.appendChild(li);
        }

        lyricsData.forEach((item, index) => {
            const li = document.createElement('li');
            li.dataset.index = index;
            li.dataset.time = item.time;
            li.textContent = item.text || '';
            li.addEventListener('click', () => {
                if (audio.duration) {
                    audio.currentTime = item.time;
                    updateLyricHighlight(item.time);
                }
            });
            lyricsList.appendChild(li);
        });

        for (let i = 0; i < 3; i++) {
            const li = document.createElement('li');
            li.className = 'placeholder';
            li.innerHTML = '&nbsp;';
            lyricsList.appendChild(li);
        }

        syncLyricsReflection(0);
    }

    // 同步歌词倒影（内容 + 高亮 + 滚动）
    function syncLyricsReflection(scrollOffset) {
        if (!lyricsReflectionList) return;

        // 镜像歌词内容与源一致
        lyricsReflectionList.innerHTML = lyricsList.innerHTML;

        // 同步高亮状态
        const srcLis = lyricsList.querySelectorAll('li:not(.placeholder)');
        const mirrorLis = lyricsReflectionList.querySelectorAll('li:not(.placeholder)');
        mirrorLis.forEach(li => li.classList.remove('active', 'passed'));
        srcLis.forEach((li, i) => {
            if (!mirrorLis[i]) return;
            if (li.classList.contains('active')) mirrorLis[i].classList.add('active');
            if (li.classList.contains('passed')) mirrorLis[i].classList.add('passed');
        });

        // 同步滚动：镜像在翻转坐标系中与源保持对称
        const mirrorH = lyricsReflectionList.getBoundingClientRect().height || 0;
        lyricsReflectionList.style.transform = `translateY(-${mirrorH + (scrollOffset || 0)}px)`;
    }

    // 解析并加载歌词
    function parseAndLoadLyrics(lrcText) {
        lyrics = parseLrc(lrcText);
        loadLyricsToDOM(lyrics);
        updateTrackInfo();
        currentLyricIndex = -1;
        // 移动端：歌词玻璃板 overflow 裁切，需立即把首行歌词滚动到可视区，避免歌词区域空白
        if (window.innerWidth <= 900) updateLyricHighlight(0);
    }

    // 更新歌词高亮
    function updateLyricHighlight(currentTime) {
        if (!lyrics.length) return;

        let newIndex = -1;
        for (let i = 0; i < lyrics.length; i++) {
            if (currentTime >= lyrics[i].time) {
                newIndex = i;
            } else {
                break;
            }
        }

        if (newIndex !== currentLyricIndex) {
            const allLi = lyricsList.querySelectorAll('li:not(.placeholder)');
            allLi.forEach(li => li.classList.remove('active', 'passed'));

            currentLyricIndex = newIndex;

            if (currentLyricIndex >= 0) {
                for (let i = 0; i <= currentLyricIndex; i++) {
                    const li = allLi[i];
                    if (li) {
                        if (i === currentLyricIndex) li.classList.add('active');
                        else li.classList.add('passed');
                    }
                }

                const activeLi = allLi[currentLyricIndex];
                if (activeLi) {
                    const containerEl = document.querySelector('.lyrics-container');
                    const containerHeight = containerEl ? containerEl.clientHeight : 380;
                    const liHeight = activeLi.offsetHeight || 53;
                    const scrollOffset = activeLi.offsetTop - containerHeight / 2 + liHeight / 2;
                    lyricsList.style.transform = `translateY(-${scrollOffset}px)`;
                    syncLyricsReflection(scrollOffset);
                }
            }
        }
    }

    // 播放 / 暂停
    function togglePlay() {
        if (audio.paused) {
            audio.play().then(() => {
                setPlayingState(true);
                startVisualizer();
            }).catch(err => {
                console.warn('播放失败:', err);
            });
        } else {
            audio.pause();
            setPlayingState(false);
            stopVisualizer();
        }
    }

    function setPlayingState(playing) {
        isPlaying = playing;

        if (playing) {
            iconPlay.style.display = 'none';
            iconPause.style.display = '';
            record.classList.add('spinning');
        } else {
            iconPlay.style.display = '';
            iconPause.style.display = 'none';
            record.classList.remove('spinning');
        }
    }

    // 进度条更新
    function updateProgress() {
        if (!audio.duration || isNaN(audio.duration)) return;

        const pct = (audio.currentTime / audio.duration) * 100;
        progressFill.style.width = pct + '%';
        progressHandle.style.left = pct + '%';
        timeCurrent.textContent = formatTime(audio.currentTime);
    }

    function seekTo(e) {
        if (!audio.duration) return;

        const rect = progressBar.getBoundingClientRect();
        const pct = (e.clientX - rect.left) / rect.width;
        const targetTime = pct * audio.duration;
        audio.currentTime = Math.max(0, Math.min(targetTime, audio.duration));
        updateProgress();
        updateLyricHighlight(audio.currentTime);
    }

    // 时间格式化
    function formatTime(seconds) {
        if (isNaN(seconds)) return '0:00';
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${m}:${s.toString().padStart(2, '0')}`;
    }

    let biliPage = 1;
    let biliKeyword = '';
    let biliLoading = false;
    let biliPlaying = false;

    function formatBiliPlay(n) {
        n = Number(n) || 0;
        if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
        if (n >= 10000) return (n / 10000).toFixed(1) + '万';
        return String(n);
    }

    function setBiliTip(text, isError) {
        const tip = document.getElementById('biliTip');
        if (!tip) return;
        tip.textContent = text;
        tip.classList.toggle('error', !!isError);
    }

    function renderBiliResults(items, append) {
        const list = document.getElementById('biliResults');
        if (!list) return;
        if (!append) list.innerHTML = '';
        items.forEach((item) => {
            const li = document.createElement('li');
            li.className = 'bili-item';
            li.innerHTML = '<img alt="" loading="lazy" referrerpolicy="no-referrer">' +
                '<div class="bi-info"><div class="bi-title"></div><div class="bi-meta"></div></div>';
            const img = li.querySelector('img');
            if (item.pic) {
                img.src = item.pic;
            } else {
                img.style.display = 'none';
            }
            li.querySelector('.bi-title').textContent = item.title;
            li.querySelector('.bi-meta').textContent =
                (item.author || '未知UP') + (item.duration ? ' · ' + item.duration : '') +
                (item.play ? ' · ' + formatBiliPlay(item.play) + '播放' : '');
            li.addEventListener('click', () => playBiliItem(item, li));
            list.appendChild(li);
        });
    }

    async function searchBili(reset) {
        const input = document.getElementById('biliKeyword');
        const keyword = input ? input.value.trim() : '';
        if (!keyword) {
            setBiliTip('请输入要搜索的歌名或 UP 主', true);
            return;
        }
        if (biliLoading) return;
        if (reset || keyword !== biliKeyword) {
            biliKeyword = keyword;
            biliPage = 1;
        }
        biliLoading = true;
        const moreBtn = document.getElementById('biliMore');
        if (moreBtn) moreBtn.disabled = true;
        setBiliTip(biliPage === 1 ? '搜索中…' : '加载中…');
        try {
            const res = await fetch('/api/yaoLing/bili/search?keyword=' + encodeURIComponent(keyword) + '&page=' + biliPage);
            const data = await res.json();
            if (!data.success) {
                setBiliTip(data.error || '搜索失败', true);
                return;
            }
            renderBiliResults(data.items || [], biliPage > 1);
            setBiliTip(data.items && data.items.length ? '点击任意结果即可在线播放' : '没有找到相关音乐');
            if (moreBtn) moreBtn.style.display = data.hasMore ? '' : 'none';
        } catch (e) {
            setBiliTip('网络请求失败，请稍后再试', true);
        } finally {
            biliLoading = false;
            if (moreBtn) moreBtn.disabled = false;
        }
    }

    async function playBiliItem(item, li) {
        if (biliPlaying) return;
        biliPlaying = true;
        if (li) li.classList.add('loading');
        setBiliTip('正在解析音频…');
        try {
            const token = biliToken();
            const res = await fetch('/api/yaoLing/bili/audio?bvid=' + encodeURIComponent(item.bvid) +
                (token ? '&token=' + encodeURIComponent(token) : ''));
            const data = await res.json();
            if (!data.success) {
                setBiliTip(data.error || '解析失败', true);
                return;
            }
            playBiliTrack(data);
            if (data.needBind) {
                setBiliTip('B站登录已过期，字幕歌词暂不可用，请到通行证重新扫码绑定', true);
            } else {
                setBiliTip((data.lrc ? '正在播放（字幕歌词）：' : '正在播放：') + (data.title || item.title));
            }
        } catch (e) {
            setBiliTip('解析音频失败，请稍后再试', true);
        } finally {
            biliPlaying = false;
            if (li) li.classList.remove('loading');
        }
    }

    function playBiliTrack(data) {
        // 在线播放不属于本地歌单，取消列表高亮
        currentIndex = -1;
        currentSong = { title: data.title, artist: data.author || 'B站' };

        const sleeveImg = document.getElementById('sleeveImg');
        if (sleeveImg) {
            sleeveImg.src = data.pic || defaultPlaylist.cover;
            sleeveImg.style.display = '';
            const placeholder = document.getElementById('sleevePlaceholder');
            if (placeholder) placeholder.style.display = 'none';
        }

        audio.src = data.url;
        if (data.lrc) {
            parseAndLoadLyrics(data.lrc);
        } else {
            parseAndLoadLyrics(makeFallbackLrc(currentSong));
        }
        updateTrackInfo();
        highlightPlaylist();

        audio.play().then(() => {
            setPlayingState(true);
            startVisualizer();
        }).catch(() => { /* 浏览器可能拦截自动播放 */ });
    }

    // ===== B站登录态（优先复用通行证绑定的身份，其次扫码登录） =====
    const BILI_TOKEN_KEY = 'biliLoginToken';
    const BILI_ACCOUNT_URL = '/xiaoheiwo/account.html#biliBindSection';
    let biliLoginPoller = null;
    let biliPassport = null; // 通行证绑定状态：{bound, invalid, uname, mid}

    function biliToken() {
        return localStorage.getItem(BILI_TOKEN_KEY) || '';
    }

    function setBiliUserState(loggedIn, uname, fromPassport, hint) {
        const label = document.getElementById('biliUserState');
        const btn = document.getElementById('biliLoginBtn');
        if (label) {
            if (fromPassport) {
                label.textContent = '通行证已绑定：' + (uname || 'B站用户');
            } else if (hint) {
                label.textContent = hint;
            } else {
                label.textContent = loggedIn ? ('已登录：' + (uname || 'B站用户')) : '未登录，字幕歌词不可用';
            }
            label.title = fromPassport ? '正在复用通行证绑定的 B 站身份，点击右侧按钮可管理绑定' : (hint || '');
            label.classList.toggle('logged', !!loggedIn);
        }
        if (btn) btn.textContent = fromPassport ? '通行证管理' : (loggedIn ? '退出登录' : '扫码登录');
    }

    function stopBiliLoginPoll() {
        if (biliLoginPoller) {
            clearInterval(biliLoginPoller);
            biliLoginPoller = null;
        }
    }

    function closeBiliLogin() {
        stopBiliLoginPoll();
        const modal = document.getElementById('biliLoginModal');
        if (modal) modal.style.display = 'none';
    }

    async function refreshBiliLogin() {
        // 先看通行证是否绑定了 B 站：绑定有效时直接复用，无需在播放器里扫码
        biliPassport = null;
        try {
            const r = await fetch('/api/yaoLing/bili/bind/status');
            const b = await r.json();
            if (b && b.success && b.bound) biliPassport = b;
        } catch (e) { /* 未登录通行证或网络异常，走默认扫码登录 */ }

        if (biliPassport && !biliPassport.invalid) {
            setBiliUserState(true, biliPassport.uname, true);
            return;
        }
        if (biliPassport && biliPassport.invalid) {
            setBiliUserState(false, '', false, '通行证 B 站登录已过期，请重新扫码');
        }

        const token = biliToken();
        if (!token) {
            if (!biliPassport) setBiliUserState(false);
            return;
        }
        try {
            const res = await fetch('/api/yaoLing/bili/login/status?token=' + encodeURIComponent(token));
            const data = await res.json();
            if (!data.loggedIn) {
                localStorage.removeItem(BILI_TOKEN_KEY);
                if (!biliPassport) setBiliUserState(false);
                return;
            }
            setBiliUserState(true, data.uname);
        } catch (e) {
            if (!biliPassport) setBiliUserState(false);
        }
    }

    async function openBiliLogin() {
        // 通行证已绑定 → 去通行证页面管理绑定；过期也提供入口，但保留默认扫码
        if (biliPassport && !biliPassport.invalid) {
            window.open(BILI_ACCOUNT_URL, '_blank', 'noopener');
            return;
        }
        if (biliToken()) {
            const token = biliToken();
            localStorage.removeItem(BILI_TOKEN_KEY);
            setBiliUserState(false);
            fetch('/api/yaoLing/bili/login/logout?token=' + encodeURIComponent(token)).catch(() => {});
            return;
        }
        const modal = document.getElementById('biliLoginModal');
        const wrap = document.getElementById('biliQrWrap');
        const tip = document.getElementById('biliLoginTip');
        if (!modal || !wrap || !tip) return;
        modal.style.display = 'flex';
        wrap.innerHTML = '';
        tip.textContent = '正在获取二维码…';
        tip.classList.remove('error');
        stopBiliLoginPoll();
        try {
            const res = await fetch('/api/yaoLing/bili/login/qr');
            const data = await res.json();
            if (!data.success) {
                tip.textContent = data.error || '获取二维码失败';
                tip.classList.add('error');
                return;
            }
            wrap.innerHTML = data.qr;
            tip.textContent = '请使用 B 站手机客户端扫码';
            const token = data.token;
            biliLoginPoller = setInterval(async () => {
                try {
                    const pr = await fetch('/api/yaoLing/bili/login/poll?token=' + encodeURIComponent(token));
                    const pd = await pr.json();
                    if (!pd.success) {
                        tip.textContent = pd.error || '登录失败';
                        tip.classList.add('error');
                        stopBiliLoginPoll();
                        return;
                    }
                    if (pd.status === 'scanned') {
                        tip.textContent = '已扫码，请在手机上确认';
                        return;
                    }
                    if (pd.status === 'expired') {
                        tip.textContent = '二维码已失效，请重新打开';
                        tip.classList.add('error');
                        stopBiliLoginPoll();
                        return;
                    }
                    if (pd.loggedIn && pd.status === 'success') {
                        localStorage.setItem(BILI_TOKEN_KEY, token);
                        setBiliUserState(true, pd.uname);
                        stopBiliLoginPoll();
                        closeBiliLogin();
                        setBiliTip('已登录 B 站，播放时会显示字幕歌词');
                    }
                } catch (e) { /* 单次轮询失败继续 */ }
            }, 2500);
        } catch (e) {
            tip.textContent = '获取二维码失败，请稍后再试';
            tip.classList.add('error');
        }
    }

    function initBiliSearch() {
        const panel = document.getElementById('biliPanel');
        const toggle = document.getElementById('biliToggle');
        const content = document.getElementById('biliContent');
        const btn = document.getElementById('biliSearchBtn');
        const input = document.getElementById('biliKeyword');
        const more = document.getElementById('biliMore');
        if (!panel || !toggle || !content) return;

        toggle.addEventListener('click', (e) => {
            e.stopPropagation();
            const opening = content.style.display === 'none';
            content.style.display = opening ? '' : 'none';
            toggle.classList.toggle('active', opening);
        });

        document.addEventListener('click', (e) => {
            if (!panel.contains(e.target) && content.style.display !== 'none') {
                content.style.display = 'none';
                toggle.classList.remove('active');
            }
        });

        if (btn) btn.addEventListener('click', () => searchBili(true));
        if (input) {
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    searchBili(true);
                }
            });
        }
        if (more) {
            more.addEventListener('click', () => {
                biliPage += 1;
                searchBili(false);
            });
        }

        const loginBtn = document.getElementById('biliLoginBtn');
        if (loginBtn) {
            loginBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openBiliLogin();
            });
        }
        const loginClose = document.getElementById('biliLoginClose');
        if (loginClose) loginClose.addEventListener('click', closeBiliLogin);
        const loginModal = document.getElementById('biliLoginModal');
        if (loginModal) {
            loginModal.addEventListener('click', (e) => {
                if (e.target === loginModal) closeBiliLogin();
            });
        }
        refreshBiliLogin();
    }

    // 事件监听
    function setupEventListeners() {
        btnPlay.addEventListener('click', togglePlay);

        btnPrev.addEventListener('click', () => {
            // 播放超过 3 秒时先回到开头，否则切换上一首
            if (audio.currentTime > 3 && currentIndex >= 0 && !isShuffle) {
                audio.currentTime = 0;
                updateProgress();
                updateLyricHighlight(0);
            } else {
                prevSong();
            }
        });

        btnNext.addEventListener('click', () => {
            nextSong(true);
        });

        btnShuffle.addEventListener('click', () => {
            isShuffle = !isShuffle;
            btnShuffle.classList.toggle('active', isShuffle);
        });

        btnRepeat.addEventListener('click', () => {
            isRepeat = !isRepeat;
            btnRepeat.classList.toggle('active', isRepeat);
            audio.loop = isRepeat;
        });

        audio.addEventListener('timeupdate', () => {
            if (!isDragging) updateProgress();
            updateLyricHighlight(audio.currentTime);
        });

        audio.addEventListener('loadedmetadata', () => {
            timeTotal.textContent = formatTime(audio.duration);
        });

        audio.addEventListener('ended', () => {
            setPlayingState(false);
            stopVisualizer();
            // 歌单模式下自动播放下一首（单曲循环由 audio.loop 处理，不触发 ended）
            if (defaultPlaylist.songs.length && currentIndex >= 0) {
                nextSong(true);
            } else {
                audio.currentTime = 0;
                updateProgress();
                updateLyricHighlight(0);
            }
        });

        audio.addEventListener('play', () => {
            startVisualizer();
        });

        progressBar.addEventListener('click', seekTo);

        progressBar.addEventListener('mousedown', (e) => {
            isDragging = true;
            seekTo(e);
        });

        document.addEventListener('mousemove', (e) => {
            if (isDragging) seekTo(e);
        });

        document.addEventListener('mouseup', () => {
            isDragging = false;
        });

        uploadToggle.addEventListener('click', () => {
            uploadContent.style.display =
                uploadContent.style.display === 'none' ? '' : 'none';
        });

        setupFileUploads();
        setupPlaylistToggle();

        blurSlider.addEventListener('input', () => {
            const val = blurSlider.value;
            document.documentElement.style.setProperty('--blur-radius', val + 'px');
            blurValue.textContent = val + 'px';
        });

        document.addEventListener('keydown', (e) => {
            if (['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;

            switch (e.key) {
                case ' ':
                case 'Spacebar':
                    e.preventDefault();
                    togglePlay();
                    break;
                case 'ArrowLeft':
                    audio.currentTime = Math.max(0, audio.currentTime - 5);
                    updateLyricHighlight(audio.currentTime);
                    break;
                case 'ArrowRight':
                    audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5);
                    updateLyricHighlight(audio.currentTime);
                    break;
            }
        });

        let resizeTimer;
        window.addEventListener('resize', () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                positionReflection();
            }, 150);
        });
    }

    // 文件上传处理

    function syncsafeToInt(view, offset) {
        return ((view.getUint8(offset) & 0x7F) << 21) |
               ((view.getUint8(offset + 1) & 0x7F) << 14) |
               ((view.getUint8(offset + 2) & 0x7F) << 7) |
               (view.getUint8(offset + 3) & 0x7F);
    }

    function parseApic(view, start, size) {
        const end = start + size;
        if (end > view.byteLength) return null;
        const encoding = view.getUint8(start);
        let pos = start + 1;

        let mime = '';
        while (pos < end && view.getUint8(pos) !== 0) {
            mime += String.fromCharCode(view.getUint8(pos));
            pos++;
        }
        pos++;

        if (pos >= end) return null;
        pos++;

        if (encoding === 1 || encoding === 2) {
            if (pos + 2 <= end && (view.getUint16(pos) === 0xFFFE || view.getUint16(pos) === 0xFEFF)) {
                pos += 2;
            }
            while (pos + 1 < end) {
                if (view.getUint8(pos) === 0 && view.getUint8(pos + 1) === 0) {
                    pos += 2;
                    break;
                }
                pos++;
            }
        } else {
            while (pos < end && view.getUint8(pos) !== 0) pos++;
            pos++;
        }

        if (pos >= end) return null;
        const data = new Uint8Array(view.buffer, view.byteOffset + pos, end - pos);
        return URL.createObjectURL(new Blob([data], { type: mime || 'image/jpeg' }));
    }

    function extractEmbeddedCover(file) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
                try {
                    const buf = reader.result;
                    const view = new DataView(buf);
                    if (buf.byteLength < 10 ||
                        view.getUint8(0) !== 0x49 ||
                        view.getUint8(1) !== 0x44 ||
                        view.getUint8(2) !== 0x33) {
                        resolve(null);
                        return;
                    }
                    const version = view.getUint8(3);
                    const tagSize = syncsafeToInt(view, 6);
                    const end = Math.min(10 + tagSize, buf.byteLength);

                    let offset = 10;
                    if (view.getUint8(5) & 0x40) {
                        const extSize = (version === 4)
                            ? syncsafeToInt(view, offset)
                            : view.getUint32(offset);
                        offset += 4 + extSize;
                    }

                    while (offset + 10 <= end) {
                        const frameId = String.fromCharCode(
                            view.getUint8(offset),
                            view.getUint8(offset + 1),
                            view.getUint8(offset + 2),
                            view.getUint8(offset + 3)
                        );
                        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

                        const frameSize = (version === 4)
                            ? syncsafeToInt(view, offset + 4)
                            : view.getUint32(offset + 4);
                        const frameStart = offset + 10;

                        if (frameId === 'APIC') {
                            const coverUrl = parseApic(view, frameStart, frameSize);
                            if (coverUrl) {
                                resolve(coverUrl);
                                return;
                            }
                        }
                        offset = frameStart + frameSize;
                    }
                    resolve(null);
                } catch (e) {
                    console.warn('解析内嵌封面失败:', e);
                    resolve(null);
                }
            };
            reader.onerror = () => resolve(null);
            reader.readAsArrayBuffer(file.slice(0, 8 * 1024 * 1024));
        });
    }

    function setupFileUploads() {
        document.getElementById('fileAudio').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                // 切换到自定义音频：脱离歌单队列，取消列表高亮
                currentIndex = -1;
                currentSong = null;
                highlightPlaylist();
                // 先用文件名填充歌名，加载 LRC 后若有 ti 元数据会被覆盖
                const baseName = file.name.replace(/\.[^.]+$/, '');
                const titleEl = document.getElementById('trackTitle');
                if (titleEl) titleEl.textContent = baseName;
                const url = URL.createObjectURL(file);
                audio.src = url;
                extractEmbeddedCover(file).then((coverUrl) => {
                    const sleeveImg = document.getElementById('sleeveImg');
                    // 有内嵌封面用内嵌封面，否则使用默认唱片盒 sleeve.png
                    sleeveImg.src = coverUrl || 'assets/sleeve.png';
                    sleeveImg.style.display = '';
                    document.getElementById('sleevePlaceholder').style.display = 'none';
                });
            }
        });

        document.getElementById('fileLrc').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const reader = new FileReader();
                reader.onload = (event) => {
                    parseAndLoadLyrics(event.target.result);
                };
                reader.readAsText(file, 'UTF-8');
            }
        });

        document.getElementById('fileSleeve').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const url = URL.createObjectURL(file);
                const sleeveImg = document.getElementById('sleeveImg');
                sleeveImg.src = url;
                sleeveImg.style.display = '';
                document.getElementById('sleevePlaceholder').style.display = 'none';
            }
        });

        document.getElementById('fileBg').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (file) {
                const url = URL.createObjectURL(file);
                const bgImage = document.querySelector('.bg-image');
                bgImage.style.backgroundImage = `url(${url})`;
                bgImage.classList.add('has-custom-bg');
            }
        });
    }

    init();

})();
