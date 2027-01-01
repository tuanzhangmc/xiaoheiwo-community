/* 影视站列表页 · 页面主脚本（现代版）
   本文件内容原为 xiaoheiwo/film/index.html 的内联脚本块，为兼容老设备内核而抽为外部文件。
   现代设备加载本文件；老设备（iOS 6 / Android 5 等）加载同名 .es5.js 产物。
   真源路径：/xiaoheiwo/film/index-page.js */

        /* 老设备（iOS 6 / Android 5 等）不加载 1MB 级的大封面图：
           影视站每个封面是 700KB~1.1MB 的 PNG，一页 6 张就是 4MB，
           老设备首屏根本扛不住 —— 统一换成 14KB 的 /video/mr.png 占位图。
           现代设备（window.__legacyDevice 为 false）行为完全不变。 */
        const legacyPoster = window.__legacyDevice ? '/video/mr.png' : '';

        const searchInput = document.getElementById('searchInput');
        const videoTitle = document.getElementById('videoTitle');
        const videoList = document.getElementById('videoList');
        const videoCount = document.getElementById('videoCount');
        const errorAlert = document.getElementById('errorAlert');
        const errorMsg = document.getElementById('errorMsg');
        
        let videoPlayer = null;
        let lxhPlayer = null;
        
        const videoFormats = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv', '.flv', '.wmv', '.m4v', '.3gp'];
        const excludedFolders = ['video', 'videos', '电影', '影视', 'movies', 'films'];
        const serverBaseUrl = '/video/';
        let serverVideos = [];
        let series = [];
        let singleVideos = [];

        document.addEventListener('DOMContentLoaded', () => {
            console.log('开始加载视频列表...');
            
            lxhPlayer = new LXHPlayer('#videoPlayer', {
                src: '',
                poster: ''
            });
            videoPlayer = lxhPlayer.video;
            
            loadServerVideos();

            searchInput.addEventListener('input', (e) => {
                const keyword = e.target.value.trim().toLowerCase();
                if (serverVideos.length === 0) return;

                const filteredVideos = keyword 
                    ? serverVideos.filter(v => v.name.toLowerCase().includes(keyword))
                    : serverVideos;

                renderVideoList(filteredVideos);
            });
        });

        async function loadServerVideos() {
            const serverUrl = serverBaseUrl;
            
            console.log('开始扫描服务器视频，URL:', serverUrl);
            
            let videoFiles = [];
            
            try {
                const testResponse = await fetch(serverUrl);
                console.log('测试目录访问状态:', testResponse.status, testResponse.statusText);
                
                if (testResponse.ok) {
                    const text = await testResponse.text();
                    console.log('目录内容长度:', text.length, '字符');
                    
                    // 注意：这里故意用独立命名，避免与全局 serverVideos 混淆
                    //（此解析结果仅用于拼接 videoFiles，全局 serverVideos 由 processVideoData 填充）
                    const parsedServerVideos = parseVideosFromHtml(text);
                    console.log('解析到的服务器视频文件:', parsedServerVideos);
                    videoFiles = videoFiles.concat(parsedServerVideos);
                }
            } catch (error) {
                console.error('扫描服务器失败:', error);
            }
            
            // 罗小黑战记TV
            const luoxiaoheiTVVideos = addLuoXiaoHeiTVVideos();
            videoFiles = videoFiles.concat(luoxiaoheiTVVideos);
            console.log('添加罗小黑TV版后:', videoFiles);
            
            if (videoFiles.length > 0) {
                await processVideoData(videoFiles, serverUrl);
                videoCount.textContent = `${serverVideos.length} 个视频`;
                renderVideoList(serverVideos);
                errorAlert.classList.remove('show');
            } else {
                console.error('没有找到任何视频');
                errorMsg.textContent = '未找到视频文件';
                errorAlert.classList.add('show');
                videoList.innerHTML = '<div class="empty-state"><p>未找到视频文件</p></div>';
                videoCount.textContent = '0 个视频';
            }
        }

        // 罗小黑战记TV
        function addLuoXiaoHeiTVVideos() {
            const tvVideos = [];
            const basePath = '罗小黑战记TV版/';
            
            for (let i = 1; i <= 46; i++) {
                tvVideos.push({
                    name: `罗小黑战记TV版第${i}集.mp4`,
                    url: serverBaseUrl + basePath + i + '.mp4',
                    path: basePath + i + '.mp4'
                });
            }
            
            return tvVideos;
        }

        function parseVideosFromHtml(html) {
            const videos = [];
            const parser = new DOMParser();
            const doc = parser.parseFromString(html, 'text/html');
            
            const links = doc.querySelectorAll('a');
            links.forEach(link => {
                const href = link.getAttribute('href');
                const text = link.textContent;
                
                if (href && !href.includes('?')) {
                    const videoExts = ['.mp4', '.avi', '.mkv', '.mov', '.flv', '.wmv', '.m4v', '.webm'];
                    const isVideo = videoExts.some(ext => 
                        href.toLowerCase().endsWith(ext) || 
                        text.toLowerCase().endsWith(ext)
                    );
                    
                    if (isVideo) {
                        videos.push({
                            name: text || href,
                            url: serverBaseUrl + href,
                            path: href
                        });
                    }
                }
            });
            
            return videos;
        }

        async function processVideoData(videoFiles, serverUrl) {
            serverVideos = [];
            series = [];
            singleVideos = [];
            
            const seriesMap = new Map();
            
            videoFiles.forEach(file => {
                serverVideos.push(file);
                
                // 带目录前缀的视为系列内文件
                const pathParts = file.path.split('/');
                if (pathParts.length > 1) {
                    const seriesName = pathParts[0];
                    
                    // 排除指定文件夹（如系统目录）
                    if (!excludedFolders.some(folder => 
                        seriesName.toLowerCase() === folder.toLowerCase()
                    )) {
                        if (!seriesMap.has(seriesName)) {
                            seriesMap.set(seriesName, []);
                        }
                        seriesMap.get(seriesName).push(file);
                        return;
                    }
                }
                
                singleVideos.push(file);
            });
            
            seriesMap.forEach((videos, name) => {
                videos.sort((a, b) => {
                    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
                });
                
                series.push({
                    name: name,
                    videos: videos,
                    episodeCount: videos.length
                });
            });
            
            series.sort((a, b) => a.name.localeCompare(b.name));
            
            singleVideos.sort((a, b) => {
                return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
            });
        }

        function renderVideoList(videoArray) {
            if (!videoArray) videoArray = serverVideos;
            if (videoArray.length === 0) {
                videoList.innerHTML = `
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="8" x2="12" y2="12"></line>
                            <line x1="12" y1="16" x2="12.01" y2="16"></line>
                        </svg>
                        <p>未找到匹配的视频</p>
                    </div>
                `;
                return;
            }

            // 基于传入数组构建，不污染全局 serverVideos
            const localSeries = [];
            const localSingle = [];
            const seriesMap = new Map();

            videoArray.forEach(file => {
                const pathParts = file.path ? file.path.split('/') : [];
                if (pathParts.length > 1) {
                    const seriesName = pathParts[0];
                    if (!excludedFolders.some(folder =>
                        seriesName.toLowerCase() === folder.toLowerCase()
                    )) {
                        if (!seriesMap.has(seriesName)) seriesMap.set(seriesName, []);
                        seriesMap.get(seriesName).push(file);
                        return;
                    }
                }
                localSingle.push(file);
            });

            seriesMap.forEach((videos, name) => {
                videos.sort((a, b) => {
                    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
                });
                localSeries.push({
                    name: name,
                    videos: videos,
                    episodeCount: videos.length
                });
            });
            localSeries.sort((a, b) => a.name.localeCompare(b.name));
            localSingle.sort((a, b) => {
                return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
            });

            if (localSeries.length > 0) {
                let seriesHTML = localSeries.map((seriesItem, seriesIndex) => {
                    const isLuoXiaoHeiTV = seriesItem.name.includes('罗小黑战记TV版');
                    const seriesDataAttr = isLuoXiaoHeiTV ? ' data-series="luoxiaohei-tv"' : '';
                    return `
                        <div class="series-item"${seriesDataAttr} onclick="toggleSeries(${seriesIndex})">
                            <div class="series-header">
                                <h3>${seriesItem.name} (${seriesItem.episodeCount}集)</h3>
                                <svg class="expand-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <polyline points="6 9 12 15 18 9"></polyline>
                                </svg>
                            </div>
                            <div class="series-episodes" id="series-${seriesIndex}">
                                ${seriesItem.videos.map((video, videoIndex) => {
                                    const format = video.name.split('.').pop().toUpperCase();
                                    const nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
                                    const coverPath = `/video/${nameWithoutExt}.png`;
                                    const globalIndex = serverVideos.indexOf(video);
                                    
                                    let episodeNumber = '';
                                    if (isLuoXiaoHeiTV) {
                                        const match = video.name.match(/第(\d+)集/);
                                        if (match) {
                                            episodeNumber = match[1];
                                        }
                                    }
                                    
                                    return `
                                        <div class="video-item" data-index="${globalIndex}" onclick="playVideo(${globalIndex})">
                                            <div class="video-item-info">
                                                <div class="video-item-title">${isLuoXiaoHeiTV ? episodeNumber : video.name}</div>
                                                ${!isLuoXiaoHeiTV ? `<span class="video-item-format">${format}</span>` : ''}
                                            </div>
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `;
                }).join('');

                let singleHTML = '';
                if (localSingle.length > 0) {
                    singleHTML = localSingle.map((video, index) => {
                        const format = video.name.split('.').pop().toUpperCase();
                        const nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
                        const coverPath = `/video/${nameWithoutExt}.png`;
                        const globalIndex = serverVideos.indexOf(video);
                        return `
                            <div class="video-item" data-index="${globalIndex}" onclick="playVideo(${globalIndex})">
                                <div class="video-item-cover">
                                    <img src="${legacyPoster || coverPath}" alt="${video.name}" onerror="this.src='/video/mr.png'">
                                    <div class="video-item-overlay">
                                        <svg viewBox="0 0 24 24" fill="currentColor">
                                            <polygon points="5 3 19 12 5 21 5 3"></polygon>
                                        </svg>
                                    </div>
                                </div>
                                <div class="video-item-info">
                                    <div class="video-item-title">${video.name}</div>
                                    <span class="video-item-format">${format}</span>
                                </div>
                            </div>
                        `;
                    }).join('');
                }

                videoList.innerHTML = seriesHTML + singleHTML;
            } else {
                videoList.innerHTML = videoArray.map((video, index) => {
                    const format = video.name.split('.').pop().toUpperCase();
                    const nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
                    const coverPath = `/video/${nameWithoutExt}.png`;
                    return `
                        <div class="video-item" data-index="${index}" onclick="playVideo(${index})">
                            <div class="video-item-cover">
                                <img src="${legacyPoster || coverPath}" alt="${video.name}" onerror="this.src='/video/mr.png'">
                                <div class="video-item-overlay">
                                    <svg viewBox="0 0 24 24" fill="currentColor">
                                        <polygon points="5 3 19 12 5 21 5 3"></polygon>
                                    </svg>
                                </div>
                            </div>
                            <div class="video-item-info">
                                <div class="video-item-title">${video.name}</div>
                                <span class="video-item-format">${format}</span>
                            </div>
                        </div>
                    `;
                }).join('');
            }
        }

        function toggleSeries(seriesIndex) {
            const seriesElement = document.getElementById(`series-${seriesIndex}`);
            const expandIcon = seriesElement.parentElement.querySelector('.expand-icon');
            
            if (seriesElement.style.display === 'none') {
                seriesElement.style.display = 'grid';
                expandIcon.style.transform = 'rotate(180deg)';
            } else {
                seriesElement.style.display = 'none';
                expandIcon.style.transform = 'rotate(0deg)';
            }
        }

        function playVideo(index) {
            const video = serverVideos[index];
            const posterLoader = new Image();
            
            const nameWithoutExt = video.name.substring(0, video.name.lastIndexOf('.'));
            const coverPath = `/video/${nameWithoutExt}.png`;
            
            let poster = '';
            
            if (!video.name.includes('罗小黑战记TV版')) {
                posterLoader.src = legacyPoster || coverPath;
                posterLoader.onload = () => {
                    poster = coverPath;
                    lxhPlayer.setPoster(poster);
                    lxhPlayer.setSrc(video.url);
                    videoTitle.textContent = video.name;
                    lxhPlayer.play().catch(err => {
                        if (err.name === 'NotAllowedError') {
                            errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
                        } else {
                            errorMsg.textContent = `播放失败：${err.message}`;
                        }
                        errorAlert.classList.add('show');
                    });
                };
                posterLoader.onerror = () => {
                    poster = '/video/mr.png';
                    lxhPlayer.setPoster(poster);
                    lxhPlayer.setSrc(video.url);
                    videoTitle.textContent = video.name;
                    lxhPlayer.play().catch(err => {
                        if (err.name === 'NotAllowedError') {
                            errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
                        } else {
                            errorMsg.textContent = `播放失败：${err.message}`;
                        }
                        errorAlert.classList.add('show');
                    });
                };
            } else {
                lxhPlayer.setPoster('');
                lxhPlayer.setSrc(video.url);
                videoTitle.textContent = video.name;
                lxhPlayer.play().catch(err => {
                    if (err.name === 'NotAllowedError') {
                        errorMsg.textContent = '自动播放被浏览器阻止，请手动点击播放';
                    } else {
                        errorMsg.textContent = `播放失败：${err.message}`;
                    }
                    errorAlert.classList.add('show');
                });
            }

            document.querySelectorAll('.video-item').forEach(item => {
                item.classList.remove('active');
            });
            document.querySelector(`.video-item[data-index="${index}"]`).classList.add('active');
        }
    