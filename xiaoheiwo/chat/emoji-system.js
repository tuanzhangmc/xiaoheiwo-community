/* 妖灵社区 · 表情包系统 */
window.EmojiSystem = (function() {
    'use strict';

    // 检测是否在 B站 Toy 环境中
    // 优先用 URL 判断（不受 SDK 加载时序影响），兜底用 window.toy
    function isToyEnvironment() {
        try {
            // 通过 URL 判断：bilibili.com/toy/ 或 bilibilitoy.com/toy/
            var host = window.location.hostname;
            var path = window.location.pathname;
            if ((host.indexOf('bilibili.com') !== -1 || host.indexOf('bilibilitoy.com') !== -1) &&
                path.indexOf('/toy/') !== -1) {
                return true;
            }
            // 兜底：window.toy 对象
            return !!(window.toy && typeof window.toy === 'object');
        } catch (e) {
            return false;
        }
    }

    // 自动检测表情包基础路径
    function resolveBasePath() {
        // Toy 环境：表情图片从小黑窝服务端加载（Toy 服务器无表情文件）
        if (isToyEnvironment()) {
            return 'https://xiaoheiwo.cn/xiaoheiwo/chat/';
        }

        try {
            // 1. 优先通过当前脚本路径推导
            var scripts = document.querySelectorAll('script[src*="emoji-system"]');
            for (var i = 0; i < scripts.length; i++) {
                var src = scripts[i].src;
                if (src && src.indexOf('emoji-system') !== -1) {
                    var lastSlash = src.lastIndexOf('/');
                    if (lastSlash !== -1) {
                        return src.substring(0, lastSlash + 1);
                    }
                }
            }
            // 2. 回退：使用当前页面所在目录
            var pageUrl = window.location.href;
            var lastSlash2 = pageUrl.lastIndexOf('/');
            if (lastSlash2 !== -1) {
                return pageUrl.substring(0, lastSlash2 + 1);
            }
        } catch (e) {
            console.warn('[EmojiSystem] 路径检测失败，使用默认相对路径:', e);
        }
        return '';
    }

    var BASE_PATH = resolveBasePath();
    console.log('[EmojiSystem] 基础路径:', BASE_PATH);

    // 表情包配置
    var PACKS = {
        hl: {
            name: '黄脸',
            path: BASE_PATH + 'assets/emoji/hl/',
            items: {
                '滑稽':'png','大笑':'png','喜极而泣':'png','笑':'png',
                '微笑':'png','奸笑':'png','偷笑':'png','哭笑':'png','欢喜':'png',
                '龇牙':'png','鬼脸':'png','阴脸':'png','歪嘴':'png','傲娇':'png',
                '害羞':'png','捂脸':'png','捂眼':'png','白眼':'png','无语':'png',
                '嫌弃':'png','撇嘴':'png','尴尬':'png','囧':'png','冷':'png',
                '难过':'png','大哭':'png','委屈':'png','疼':'png','生病':'png',
                '生气':'png','抓狂':'png','哈欠':'png','吓':'png','惊呼':'png',
                '惊讶':'png','惊喜':'png','呆':'png','思考':'png','疑惑':'png',
                '吐':'png','辣眼睛':'png','灵魂出窍':'png','怪我喽':'png','抠鼻':'png',
                '再见':'png','加油':'png','奋斗':'png','支持':'png','点赞':'png',
                '鼓掌':'png','打call':'png','妙啊':'png','OK':'png','胜利':'png',
                '爱心':'png','干杯':'png','锦鲤':'png','保佑':'png','福倒了':'png',
                '吃瓜':'png','酸了':'png','星星眼':'png','墨镜':'png','口罩':'png',
                '抱拳':'png','拥抱':'png','跪了':'png','鸡腿':'png','月饼':'png',
                '老鼠':'png','黑洞':'png','响指':'png','doge':'png','1f92b':'png',
                '2020':'png','11周年':'png','视频卫星':'png'
            }
        },
        fd: {
            name: '番剧',
            path: BASE_PATH + 'assets/emoji/fd/',
            items: {
                1:'jpg',2:'jpg',3:'jpg',4:'jpg',5:'gif',
                6:'jpg',7:'jpg',8:'gif',9:'jpg',10:'jpg',
                11:'jpg',12:'jpg',13:'jpg',14:'jpg',15:'jpg',
                16:'jpg',17:'jpg',18:'gif',19:'jpg',20:'jpg',
                21:'jpg',22:'jpg',23:'gif',24:'jpg',25:'jpg',
                26:'gif',27:'jpg',28:'jpg',29:'jpg',30:'jpg',
                31:'jpg',32:'jpg',33:'jpg',34:'jpg',35:'jpg',
                36:'gif',37:'jpg',38:'jpg',39:'jpg',40:'jpg',
                41:'jpg',42:'jpg',43:'jpg',44:'gif',46:'jpg',
                47:'jpg',48:'jpg',49:'jpg',50:'jpg',51:'jpg',
                52:'jpg',53:'jpg',54:'jpg',55:'jpg',56:'jpg',
                57:'jpg',58:'gif',59:'jpg',60:'jpg',61:'jpg',
                62:'jpg',63:'jpg',64:'gif',65:'gif',66:'gif',
                67:'gif',68:'gif',69:'jpeg',70:'gif',71:'jpg',
                72:'jpg',73:'jpg',74:'gif',75:'jpg',76:'jpg',
                77:'jpg',78:'jpg',79:'jpg',80:'jpg',81:'jpg',
                82:'jpg',83:'jpg',84:'jpg',85:'jpg',86:'jpg',
                87:'jpg',88:'jpg',89:'jpg',90:'jpg',91:'jpg',
                92:'jpg',93:'jpg',94:'jpg',95:'jpg',96:'jpg',
                97:'jpg',98:'jpg',99:'jpg',100:'jpg',
                101:'jpg',102:'jpg',103:'jpg',104:'jpg',105:'jpg',
                106:'jpg',107:'jpg',108:'jpg',109:'jpg',110:'jpg',
                111:'jpg',112:'jpg',113:'jpg',114:'jpg',115:'jpg',
                116:'jpg',117:'jpg',118:'jpg',119:'jpg',120:'jpg',
                121:'jpg',122:'jpg',123:'jpg',124:'jpg',125:'jpg',
                126:'png',127:'jpg',128:'jpg',129:'jpg',130:'jpg',
                131:'jpg',132:'jpg',133:'jpg',134:'jpg',135:'jpg',
                136:'jpg'
            }
        }
    };

    // 构建 key(数字或名称) -> {pack, ext} 查找表
    var keyMap = {};
    Object.keys(PACKS).forEach(function(packKey) {
        var pack = PACKS[packKey];
        Object.keys(pack.items).forEach(function(key) {
            keyMap[key] = { pack: packKey, ext: pack.items[key] };
        });
    });

    function getStickerUrl(key) {
        var info = keyMap[key];
        if (!info) return null;
        return PACKS[info.pack].path + key + '.' + info.ext;
    }

    function escapeHtml(text) {
        var div = document.createElement('div');
        div.textContent = text == null ? '' : String(text);
        return div.innerHTML;
    }

    // 解析纯文本：先转义HTML，再替换 [N] / [名称] 为图片
    function parseText(text) {
        if (!text) return '';
        var html = escapeHtml(text);
        return parseEscapedText(html);
    }

    // 解析已转义的
    function parseEscapedText(escapedHtml) {
        if (!escapedHtml) return '';
        return escapedHtml.replace(/\[([^\[\]]+)\]/g, function(match, key) {
            var url = getStickerUrl(key);
            if (url) {
                // fd 番剧包保持大图显示
                var cls = keyMap[key].pack === 'fd' ? 'yl-sticker yl-sticker-lg' : 'yl-sticker';
                return '<img src="' + url + '" class="' + cls + '" alt="[' + key + ']" draggable="false" loading="lazy">';
            }
            return match;
        });
    }

    // 表情列表
    function getStickerList(packKey) {
        var pack = PACKS[packKey];
        if (!pack) return [];
        return Object.keys(pack.items).map(function(key) {
            return { key: key, url: pack.path + key + '.' + pack.items[key] };
        });
    }

    function getPacks() {
        return Object.keys(PACKS).map(function(key) {
            return { key: key, name: PACKS[key].name };
        });
    }

    // 注入基础CSS
    function injectCSS() {
        if (document.getElementById('yl-emoji-css')) return;
        var style = document.createElement('style');
        style.id = 'yl-emoji-css';
        style.textContent = [
            '.yl-sticker,.yl-sticker-lg{-webkit-user-drag:none;user-select:none;-webkit-user-select:none;}',
            '.yl-sticker{display:inline-block;height:1.6em;width:1.6em;object-fit:contain;vertical-align:-0.3em;border-radius:3px;cursor:pointer;transition:transform 0.15s;}',
            '.yl-sticker:hover{transform:scale(1.2);}',
            '.yl-sticker-lg{height:auto;width:auto;max-width:90px;max-height:90px;vertical-align:middle;border-radius:6px;margin:2px 0;cursor:pointer;transition:transform 0.2s;}',
            '.yl-sticker-lg:hover{transform:scale(1.08);}',
            '.message-text .yl-sticker-lg{max-width:72px;max-height:72px;margin:2px 0;}',
            '.forum-thread-content .yl-sticker-lg,.forum-post-content .yl-sticker-lg{max-width:80px;max-height:80px;margin:2px 0;}',
            '.comment-content .yl-sticker-lg{max-width:72px;max-height:72px;margin:2px 0;}',
            '#emojiHlGrid{display:flex;flex-wrap:wrap;gap:6px;max-height:220px;overflow-y:auto;padding:4px;}',
            '#emojiHlGrid .yl-sticker-item{width:24px;height:24px;aspect-ratio:auto;padding:0;overflow:hidden;background:transparent;border-radius:4px;transition:transform 0.15s;}',
            '#emojiHlGrid .yl-sticker-item:hover{background:transparent;transform:scale(1.15);}',
            '#emojiHlGrid .yl-sticker-item img{max-width:100%;max-height:100%;width:auto;height:auto;border-radius:4px;}',
            '.yl-sticker-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;padding:4px;max-height:220px;overflow-y:auto;}',
            '.yl-sticker-grid .yl-sticker-item{cursor:pointer;border-radius:8px;overflow:hidden;background:rgba(0,0,0,0.03);transition:all 0.2s;display:flex;align-items:center;justify-content:center;aspect-ratio:1;padding:3px;}',
            '.yl-sticker-grid .yl-sticker-item:hover{background:rgba(0,0,0,0.08);transform:scale(1.05);}',
            '.yl-sticker-grid .yl-sticker-item img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;border-radius:4px;}',
            '[data-theme="dark"] .yl-sticker-grid .yl-sticker-item{background:rgba(255,255,255,0.05);}',
            '[data-theme="dark"] .yl-sticker-grid .yl-sticker-item:hover{background:rgba(255,255,255,0.1);}',
            '.yl-emoji-tabs{display:flex;gap:0;border-bottom:1px solid rgba(0,0,0,0.08);margin-bottom:4px;}',
            '[data-theme="dark"] .yl-emoji-tabs{border-bottom-color:rgba(255,255,255,0.08);}',
            '.yl-emoji-tab{padding:6px 14px;border:none;background:transparent;font-size:0.82rem;cursor:pointer;border-bottom:2px solid transparent;color:#888;transition:all 0.2s;font-family:inherit;}',
            '[data-theme="dark"] .yl-emoji-tab{color:#aaa;}',
            '.yl-emoji-tab.active{color:var(--color-primary-600,#16A34A);border-bottom-color:var(--color-primary-600,#16A34A);font-weight:600;}',
            '.yl-emoji-tab:hover{color:var(--color-primary-600,#16A34A);}',
            '.yl-sticker-empty{text-align:center;padding:2rem;color:#999;font-size:0.85rem;}',
            '.yl-sticker-preview{position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;animation:fadeIn 0.15s;}',
            '.yl-sticker-preview img{max-width:70vw;max-height:60vh;object-fit:contain;border-radius:10px;box-shadow:0 8px 32px rgba(0,0,0,0.4);}',
            '.yl-sticker-preview-name{position:absolute;bottom:12px;left:0;right:0;text-align:center;color:#fff;font-size:0.8rem;opacity:0.85;}',
            '@media (max-width:767px){.yl-sticker-grid{grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;padding:6px;max-height:30vh;}.yl-sticker-grid .yl-sticker-item{aspect-ratio:1;border-radius:8px;}#emojiHlGrid{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:3px;max-height:30vh;padding:4px;}#emojiHlGrid .yl-sticker-item{width:auto;height:auto;aspect-ratio:1;padding:2px;}}',
            '.yl-sticker-item.touching{transform:scale(0.9);background:rgba(0,0,0,0.1);}',
            '[data-theme="dark"] .yl-sticker-item.touching{background:rgba(255,255,255,0.15);}'
        ].join('');
        document.head.appendChild(style);
    }

    // 表情选择面板
    function buildStickerItem(key, url, onPick) {
        var div = document.createElement('div');
        div.className = 'yl-sticker-item';
        div.title = '[' + key + ']';
        div.innerHTML = '<img src="' + url + '" alt="' + key + '" class="yl-sticker" draggable="false" loading="lazy">';
        var longPressTimer = null;
        var previewShown = false;
        div.addEventListener('touchstart', function(e) {
            previewShown = false;
            div.classList.add('touching');
            longPressTimer = setTimeout(function() {
                previewShown = true;
                showStickerPreview(url, key);
            }, 400);
        }, { passive: true });
        var cancelLongPress = function() {
            div.classList.remove('touching');
            if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        };
        div.addEventListener('touchmove', cancelLongPress, { passive: true });
        div.addEventListener('touchend', function() {
            div.classList.remove('touching');
            if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
        }, { passive: true });
        div.addEventListener('touchcancel', cancelLongPress, { passive: true });
        div.addEventListener('click', function() {
            if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
            if (previewShown) { previewShown = false; return; }
            if (onPick) onPick(key);
        });
        return div;
    }

    function showStickerPreview(url, key) {
        var mask = document.createElement('div');
        mask.className = 'yl-sticker-preview';
        mask.innerHTML = '<img src="' + url + '" alt="[' + key + ']" draggable="false"><div class="yl-sticker-preview-name">[' + key + ']</div>';
        mask.addEventListener('click', function() { mask.remove(); });
        document.body.appendChild(mask);
    }

    function renderStickerGrid(container, onPick, packKey) {
        if (!container) return;
        container.innerHTML = '';
        var packs = packKey
            ? getPacks().filter(function(p) { return p.key === packKey; })
            : getPacks();
        if (!packs.length) {
            container.innerHTML = '<div class="yl-sticker-empty">暂无表情包</div>';
            return;
        }
        packs.forEach(function(pack) {
            var list = getStickerList(pack.key);
            list.forEach(function(item) {
                container.appendChild(buildStickerItem(item.key, item.url, onPick));
            });
        });
    }

    // 防偷图：禁止右键保存/拖拽/直接复制表情图片；复制时输出 [名称] 表情文字
    function protectImages() {
        // 禁止表情图片
        document.addEventListener('contextmenu', function(e) {
            var t = e.target;
            if (t && t.tagName === 'IMG' && t.classList && t.classList.contains('yl-sticker')) {
                e.preventDefault();
            }
        }, true);
        // 禁止拖拽表情
        document.addEventListener('dragstart', function(e) {
            var t = e.target;
            if (t && t.tagName === 'IMG' && t.classList && t.classList.contains('yl-sticker')) {
                e.preventDefault();
            }
        }, true);
        // 复制包含表情
        document.addEventListener('copy', function(e) {
            var sel = window.getSelection();
            if (!sel || !sel.rangeCount || sel.isCollapsed) return;
            var range = sel.getRangeAt(0).cloneRange();
            var frag = range.cloneContents();
            if (!frag.querySelectorAll) return;
            var imgs = frag.querySelectorAll('img.yl-sticker');
            if (!imgs.length) return;
            Array.prototype.forEach.call(imgs, function(img) {
                var alt = img.getAttribute('alt');
                var tn = document.createTextNode(alt || '');
                if (img.parentNode) img.parentNode.replaceChild(tn, img);
            });
            var holder = document.createElement('div');
            holder.appendChild(frag);
            var text = holder.textContent || '';
            if (text && e.clipboardData) {
                e.clipboardData.setData('text/plain', text);
                e.preventDefault();
            }
        }, true);
    }

    // 注入CSS防偷
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function() {
            injectCSS();
            protectImages();
        });
    } else {
        injectCSS();
        protectImages();
    }

    return {
        parseText: parseText,
        parseEscapedText: parseEscapedText,
        getStickerUrl: getStickerUrl,
        getStickerList: getStickerList,
        getPacks: getPacks,
        renderStickerGrid: renderStickerGrid,
        injectCSS: injectCSS
    };
})();
