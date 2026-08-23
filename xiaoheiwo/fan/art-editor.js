(function() {
    'use strict';

    const PRESET_COLORS = [
        '#000000', '#1f2937', '#374151', '#6b7280', '#9ca3af', '#d1d5db',
        '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e',
        '#10b981', '#14b8a6', '#06b6d4', '#0ea5e9', '#3b82f6', '#6366f1',
        '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e', '#ffffff'
    ];

    const MAX_HISTORY = 50;
    const DRAFT_INTERVAL = 30000;

    const S = {
        contentWidth: 800,
        contentHeight: 600,
        zoom: 1,
        panX: 0,
        panY: 0,
        tool: 'brush',
        brushType: 'pencil',
        brushSize: 5,
        brushOpacity: 1,
        brushHardness: 1,
        fgColor: '#22c55e',
        bgColor: '#ffffff',
        shapeFill: '#22c55e',
        shapeStroke: '#1a1a1a',
        shapeFillEnabled: true,
        shapeStrokeEnabled: true,
        shapeStrokeWidth: 3,
        textSize: 24,
        textFont: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', sans-serif",
        textColor: '#1a1a1a',
        textAlign: 'center',
        layers: [],
        activeLayerIdx: 0,
        layerCounter: 1,
        selection: null,
        clipboard: null,
        clipboardFromLayerIdx: -1,
        antsOffset: 0,
        antsTimer: null,
        isDrawing: false,
        drawStartX: 0,
        drawStartY: 0,
        lastX: 0,
        lastY: 0,
        isPanning: false,
        panStartX: 0,
        panStartY: 0,
        panOrigX: 0,
        panOrigY: 0,
        isTransforming: false,
        transformMode: null,
        transformStart: null,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        transformBBox: null,
        isMovingSel: false,
        moveStartX: 0,
        moveStartY: 0,
        history: [],
        historyStep: -1,
        workId: null,
        isDraft: true,
        published: false,
        metaTitle: '',
        metaDesc: '',
        metaTags: [],
        authorId: null,
        authorNickname: '',
        authorAvatar: '',
        refs: [],
        refPanelOpen: false,
        isSpaceDown: false,
        textEditing: null,
        gradientType: 'linear',
        gradientColor1: '#22c55e',
        gradientColor2: '#14b8a6',
        shapeType: 'rect',
        dirty: false,
        draftTimer: null
    };

    let stackEl, wrapEl;

    function showToast(msg, type) {
        const t = document.createElement('div');
        t.className = 'toast ' + (type || 'info');
        t.textContent = msg;
        document.body.appendChild(t);
        setTimeout(() => { if (t.parentNode) t.parentNode.removeChild(t); }, 2500);
    }

    function hexToRgb(hex) {
        const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
        if (!m) return { r: 0, g: 0, b: 0 };
        return { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) };
    }

    function rgbToHex(r, g, b) {
        return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
    }

    function makeLayer(name, width, height) {
        const c = document.createElement('canvas');
        c.className = 'layer-canvas';
        c.width = width || S.contentWidth;
        c.height = height || S.contentHeight;
        const layer = {
            id: 'L' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            name: name || ('图层' + (S.layerCounter++)),
            canvas: c,
            ctx: c.getContext('2d'),
            visible: true,
            locked: false,
            opacity: 1,
            blend: 'source-over'
        };
        return layer;
    }

    function rebuildStackDom() {
        stackEl.innerHTML = '';
        stackEl.style.width = S.contentWidth + 'px';
        stackEl.style.height = S.contentHeight + 'px';
        S.layers.forEach((layer, idx) => {
            layer.canvas.style.opacity = layer.visible ? layer.opacity : 0;
            layer.canvas.style.mixBlendMode = layer.blend;
            layer.canvas.style.zIndex = idx;
            layer.canvas.classList.remove('active-layer');
            if (idx === S.activeLayerIdx) {
                layer.canvas.classList.add('active-layer');
                layer.canvas.style.pointerEvents = 'auto';
            } else {
                layer.canvas.style.pointerEvents = 'none';
            }
            stackEl.appendChild(layer.canvas);
        });
        applyZoom();
    }

    function applyZoom() {
        stackEl.style.transform = `translate(${S.panX}px, ${S.panY}px) scale(${S.zoom})`;
    }

    function updateStatus() {
        const activeLayer = S.layers[S.activeLayerIdx];
        document.getElementById('statusZoom').textContent = '缩放: ' + Math.round(S.zoom * 100) + '%';
        document.getElementById('statusSize').textContent = '尺寸: ' + S.contentWidth + ' × ' + S.contentHeight;
        document.getElementById('statusLayer').textContent = '图层: ' + (activeLayer ? activeLayer.name : '-');
        const zs = document.getElementById('zoomSlider');
        if (zs) zs.value = Math.round(S.zoom * 100);
        document.getElementById('zoomVal').textContent = Math.round(S.zoom * 100) + '%';
    }

    function getActiveCtx() {
        const layer = S.layers[S.activeLayerIdx];
        return layer ? layer.ctx : null;
    }

    function snapHistory() {
        const snap = S.layers.map(l => ({
            id: l.id,
            name: l.name,
            visible: l.visible,
            locked: l.locked,
            opacity: l.opacity,
            blend: l.blend,
            data: l.canvas.toDataURL('image/png')
        }));
        S.history = S.history.slice(0, S.historyStep + 1);
        S.history.push(JSON.stringify(snap));
        if (S.history.length > MAX_HISTORY) S.history.shift();
        else S.historyStep++;
        S.dirty = true;
        scheduleAutoDraft();
    }

    function restoreHistory() {
        if (S.historyStep < 0 || S.historyStep >= S.history.length) return;
        try {
            const snap = JSON.parse(S.history[S.historyStep]);
            S.layers.forEach(l => { if (l.canvas.parentNode) l.canvas.parentNode.removeChild(l.canvas); });
            S.layers = [];
            snap.forEach(s => {
                const layer = makeLayer(s.name);
                layer.id = s.id;
                layer.visible = s.visible;
                layer.locked = s.locked;
                layer.opacity = s.opacity;
                layer.blend = s.blend;
                const img = new Image();
                img.onload = () => {
                    layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
                    layer.ctx.drawImage(img, 0, 0);
                };
                img.src = s.data;
                S.layers.push(layer);
            });
            S.activeLayerIdx = Math.min(S.activeLayerIdx, S.layers.length - 1);
            if (S.activeLayerIdx < 0) S.activeLayerIdx = 0;
            rebuildStackDom();
            renderLayers();
            refreshLayerList();
        } catch (e) { console.error(e); }
    }

    function undo() {
        if (S.historyStep <= 0) return;
        S.historyStep--;
        restoreHistory();
    }

    function redo() {
        if (S.historyStep >= S.history.length - 1) return;
        S.historyStep++;
        restoreHistory();
    }

    function renderLayers() {
        S.layers.forEach((layer, idx) => {
            layer.canvas.style.opacity = layer.visible ? layer.opacity : 0;
            layer.canvas.style.mixBlendMode = layer.blend;
            layer.canvas.classList.toggle('active-layer', idx === S.activeLayerIdx);
            layer.canvas.style.pointerEvents = (idx === S.activeLayerIdx) ? 'auto' : 'none';
        });
    }

    function refreshLayerList() {
        const list = document.getElementById('layerList');
        list.innerHTML = '';
        for (let i = S.layers.length - 1; i >= 0; i--) {
            const layer = S.layers[i];
            const item = document.createElement('div');
            item.className = 'ae-layer-item' + (i === S.activeLayerIdx ? ' active' : '') + (layer.locked ? ' locked' : '');
            item.dataset.idx = i;

            const eyeBtn = document.createElement('button');
            eyeBtn.className = 'ae-layer-ico-btn ' + (layer.visible ? 'active' : 'inactive');
            eyeBtn.innerHTML = layer.visible
                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';
            eyeBtn.title = layer.visible ? '隐藏' : '显示';
            eyeBtn.onclick = (e) => { e.stopPropagation(); layer.visible = !layer.visible; snapHistory(); renderLayers(); refreshLayerList(); };

            const lockBtn = document.createElement('button');
            lockBtn.className = 'ae-layer-ico-btn ' + (layer.locked ? 'active' : 'inactive');
            lockBtn.innerHTML = layer.locked
                ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>';
            lockBtn.title = layer.locked ? '解锁' : '锁定';
            lockBtn.onclick = (e) => { e.stopPropagation(); layer.locked = !layer.locked; renderLayers(); refreshLayerList(); };

            const nameEl = document.createElement('div');
            nameEl.className = 'ae-layer-name';
            nameEl.textContent = layer.name;
            nameEl.ondblclick = (e) => {
                e.stopPropagation();
                nameEl.contentEditable = 'true';
                nameEl.focus();
                const range = document.createRange();
                range.selectNodeContents(nameEl);
                const sel = window.getSelection();
                sel.removeAllRanges(); sel.addRange(range);
                const done = () => {
                    nameEl.contentEditable = 'false';
                    const newName = nameEl.textContent.trim() || layer.name;
                    if (newName !== layer.name) { layer.name = newName; snapHistory(); refreshLayerList(); updateStatus(); }
                    nameEl.removeEventListener('blur', done);
                    nameEl.removeEventListener('keydown', kh);
                };
                const kh = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); done(); } if (ev.key === 'Escape') { nameEl.textContent = layer.name; done(); } };
                nameEl.addEventListener('blur', done);
                nameEl.addEventListener('keydown', kh);
            };

            item.appendChild(eyeBtn);
            item.appendChild(lockBtn);
            item.appendChild(nameEl);
            item.onclick = () => {
                S.activeLayerIdx = i;
                renderLayers();
                refreshLayerList();
                updateActiveLayerProps();
                updateStatus();
            };
            list.appendChild(item);
        }
        updateActiveLayerProps();
    }

    function updateActiveLayerProps() {
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;
        document.getElementById('layerOpacity').value = Math.round(layer.opacity * 100);
        document.getElementById('layerOpacityVal').textContent = Math.round(layer.opacity * 100);
        document.getElementById('layerBlend').value = layer.blend;
    }

    function addLayer() {
        const layer = makeLayer();
        S.layers.splice(S.activeLayerIdx + 1, 0, layer);
        S.activeLayerIdx = S.activeLayerIdx + 1;
        stackEl.appendChild(layer.canvas);
        rebuildStackDom();
        snapHistory();
        refreshLayerList();
        updateStatus();
    }

    function deleteActiveLayer() {
        if (S.layers.length <= 1) { showToast('至少保留一个图层', 'error'); return; }
        const [removed] = S.layers.splice(S.activeLayerIdx, 1);
        if (removed.canvas.parentNode) removed.canvas.parentNode.removeChild(removed.canvas);
        S.activeLayerIdx = Math.max(0, S.activeLayerIdx - 1);
        rebuildStackDom();
        snapHistory();
        refreshLayerList();
        updateStatus();
    }

    function moveLayer(dir) {
        const i = S.activeLayerIdx;
        const j = dir > 0 ? i + 1 : i - 1;
        if (j < 0 || j >= S.layers.length) return;
        [S.layers[i], S.layers[j]] = [S.layers[j], S.layers[i]];
        S.activeLayerIdx = j;
        rebuildStackDom();
        snapHistory();
        refreshLayerList();
    }

    function mergeVisible() {
        if (S.layers.length < 2) return;
        const visible = S.layers.filter(l => l.visible);
        if (visible.length < 2) { showToast('至少需要2个可见图层', 'error'); return; }
        const target = visible[visible.length - 1];
        for (let i = visible.length - 2; i >= 0; i--) {
            const l = visible[i];
            target.ctx.save();
            target.ctx.globalAlpha = l.opacity;
            target.ctx.globalCompositeOperation = l.blend;
            target.ctx.drawImage(l.canvas, 0, 0);
            target.ctx.restore();
            const idx = S.layers.indexOf(l);
            if (idx >= 0) {
                S.layers.splice(idx, 1);
                if (l.canvas.parentNode) l.canvas.parentNode.removeChild(l.canvas);
            }
        }
        S.activeLayerIdx = S.layers.indexOf(target);
        rebuildStackDom();
        snapHistory();
        refreshLayerList();
        showToast('已合并可见图层', 'success');
    }

    function buildColorSwatches() {
        const host = document.getElementById('colorSwatches');
        host.innerHTML = '';
        PRESET_COLORS.forEach(c => {
            const d = document.createElement('div');
            d.className = 'ae-swatch' + (c.toLowerCase() === S.fgColor.toLowerCase() ? ' active' : '');
            d.style.background = c;
            d.title = c;
            d.onclick = () => setFgColor(c);
            host.appendChild(d);
        });
    }

    function setFgColor(c) {
        S.fgColor = c;
        document.getElementById('fgColorBox').style.background = c;
        document.getElementById('hexInput').value = c;
        document.querySelectorAll('#colorSwatches .ae-swatch').forEach(el => {
            el.classList.toggle('active', (el.style.background || '').replace(/\s/g, '') === c || rgbFromStyle(el.style.background) === c);
        });
    }

    function rgbFromStyle(s) {
        if (!s) return '';
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(s);
        if (!m) return '';
        return rgbToHex(+m[1], +m[2], +m[3]);
    }

    function swapColors() {
        const t = S.fgColor;
        S.fgColor = S.bgColor;
        S.bgColor = t;
        document.getElementById('fgColorBox').style.background = S.fgColor;
        document.getElementById('bgColorBox').style.background = S.bgColor;
        document.getElementById('hexInput').value = S.fgColor;
    }

    function startAnts() {
        stopAnts();
        S.antsTimer = setInterval(() => {
            S.antsOffset = (S.antsOffset + 1) % 8;
            drawSelectionOverlay();
        }, 80);
    }

    function stopAnts() {
        if (S.antsTimer) { clearInterval(S.antsTimer); S.antsTimer = null; }
        const ov = document.getElementById('selOverlay');
        if (ov) { const c = ov.getContext('2d'); c.clearRect(0, 0, ov.width, ov.height); }
    }

    function ensureSelectionOverlay() {
        let ov = document.getElementById('selOverlay');
        if (!ov) {
            ov = document.createElement('canvas');
            ov.id = 'selOverlay';
            ov.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;z-index:5;';
            ov.width = S.contentWidth;
            ov.height = S.contentHeight;
            stackEl.appendChild(ov);
        }
        ov.width = S.contentWidth;
        ov.height = S.contentHeight;
        return ov;
    }

    function drawSelectionOverlay() {
        const ov = ensureSelectionOverlay();
        const ctx = ov.getContext('2d');
        ctx.clearRect(0, 0, ov.width, ov.height);
        if (!S.selection) return;
        const { x, y, w, h } = S.selection;
        ctx.save();
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -S.antsOffset;
        ctx.strokeStyle = '#000';
        ctx.strokeRect(x + 0.5, y + 0.5, w, h);
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = -(S.antsOffset + 4);
        ctx.strokeStyle = '#fff';
        ctx.strokeRect(x + 0.5, y + 0.5, w, h);
        ctx.restore();
    }

    function clearSelection() {
        S.selection = null;
        stopAnts();
    }

    function getCanvasCoords(e) {
        const rect = stackEl.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : (e.clientX ?? 0);
        const clientY = e.touches ? e.touches[0].clientY : (e.clientY ?? 0);
        return {
            x: (clientX - rect.left - S.panX) / S.zoom,
            y: (clientY - rect.top - S.panY) / S.zoom
        };
    }

    function getBrushStamp(x, y, ctx, color, size, hardness, opacity) {
        const r = size / 2;
        const grd = ctx.createRadialGradient(x, y, r * (1 - hardness), x, y, r);
        const rgb = hexToRgb(color);
        grd.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},${opacity})`);
        grd.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
        return grd;
    }

    function paintDotPencil(x, y, ctx, color, size, opacity) {
        ctx.save();
        ctx.globalAlpha = opacity;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function paintDotAirbrush(x, y, ctx, color, size, opacity, hardness) {
        const pts = Math.max(1, Math.round(size / 3));
        ctx.save();
        for (let i = 0; i < pts; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = Math.random() * (size / 2);
            const dx = Math.cos(angle) * dist;
            const dy = Math.sin(angle) * dist;
            const a = opacity * (1 - dist / (size / 2)) * 0.5;
            ctx.globalAlpha = Math.max(0, a);
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x + dx, y + dy, 0.8 + Math.random() * 0.6, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }

    function paintDotWatercolor(x, y, ctx, color, size, opacity, hardness) {
        ctx.save();
        ctx.fillStyle = getBrushStamp(x, y, ctx, color, size, Math.max(0.2, hardness), opacity * 0.3);
        ctx.beginPath();
        ctx.arc(x, y, size / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    function strokeSegment(ctx, x1, y1, x2, y2, color, size, opacity, hardness, type) {
        const dist = Math.hypot(x2 - x1, y2 - y1);
        const steps = Math.max(1, Math.ceil(dist / Math.max(0.5, size * (type === 'airbrush' ? 0.15 : (type === 'watercolor' ? 0.25 : 0.5)))));
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const x = x1 + (x2 - x1) * t;
            const y = y1 + (y2 - y1) * t;
            if (type === 'pencil' || type === 'marker') {
                paintDotPencil(x, y, ctx, color, size, type === 'marker' ? Math.min(1, opacity * 1.05) : opacity);
            } else if (type === 'airbrush') {
                paintDotAirbrush(x, y, ctx, color, size, opacity, hardness);
            } else if (type === 'watercolor') {
                paintDotWatercolor(x, y, ctx, color, size, opacity, hardness);
            } else if (type === 'eraser') {
                ctx.save();
                ctx.globalCompositeOperation = 'destination-out';
                ctx.fillStyle = getBrushStamp(x, y, ctx, '#000', size, hardness, opacity);
                ctx.beginPath();
                ctx.arc(x, y, size / 2, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            }
        }
    }

    function canvasMouseDown(e) {
        const pos = getCanvasCoords(e);
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;

        if (S.tool === 'hand' || S.isSpaceDown) {
            S.isPanning = true;
            S.panStartX = e.clientX;
            S.panStartY = e.clientY;
            S.panOrigX = S.panX;
            S.panOrigY = S.panY;
            wrapEl.style.cursor = 'grabbing';
            return;
        }

        if (S.tool === 'picker') {
            pickColor(pos.x, pos.y);
            return;
        }

        if (layer.locked) { showToast('图层已锁定', 'error'); return; }

        S.drawStartX = pos.x;
        S.drawStartY = pos.y;
        S.lastX = pos.x;
        S.lastY = pos.y;

        if (S.tool === 'select') {
            S.selection = { x: pos.x, y: pos.y, w: 0, h: 0 };
            S.isDrawing = true;
            return;
        }

        if (S.tool === 'move') {
            if (S.selection) {
                S.isMovingSel = true;
                S.moveStartX = pos.x;
                S.moveStartY = pos.y;
                return;
            } else {
                S.isDrawing = true;
                startTransform({ x: 0, y: 0, w: S.contentWidth, h: S.contentHeight });
                return;
            }
        }

        if (S.tool === 'transform') {
            const bbox = S.selection || { x: 0, y: 0, w: S.contentWidth, h: S.contentHeight };
            startTransform(bbox);
            return;
        }

        if (S.tool === 'text') {
            createTextBox(pos.x, pos.y);
            return;
        }

        if (['brush', 'airbrush', 'marker', 'watercolor', 'eraser', 'rect', 'ellipse', 'line', 'arrow', 'rrect', 'gradient'].includes(S.tool)) {
            S.isDrawing = true;
            if (S.tool === 'brush' || S.tool === 'airbrush' || S.tool === 'marker' || S.tool === 'watercolor' || S.tool === 'eraser') {
                const type = S.tool === 'eraser' ? 'eraser' : S.tool;
                const ctx = layer.ctx;
                const size = S.brushSize;
                const op = S.brushOpacity;
                const h = S.brushHardness;
                const col = S.fgColor;
                strokeSegment(ctx, pos.x, pos.y, pos.x, pos.y, col, size, op, h, type);
            }
        }
    }

    function canvasMouseMove(e) {
        if (S.isPanning) {
            S.panX = S.panOrigX + (e.clientX - S.panStartX);
            S.panY = S.panOrigY + (e.clientY - S.panStartY);
            applyZoom();
            return;
        }
        const pos = getCanvasCoords(e);
        document.getElementById('statusCoord').textContent = 'X: ' + Math.round(pos.x) + ', Y: ' + Math.round(pos.y);

        if (!S.isDrawing) return;
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;

        if (S.tool === 'select') {
            S.selection = {
                x: Math.min(S.drawStartX, pos.x),
                y: Math.min(S.drawStartY, pos.y),
                w: Math.abs(pos.x - S.drawStartX),
                h: Math.abs(pos.y - S.drawStartY)
            };
            drawSelectionOverlay();
            return;
        }

        if (S.tool === 'move' && S.isMovingSel && S.selection) {
            const dx = pos.x - S.moveStartX;
            const dy = pos.y - S.moveStartY;
            moveSelectionBy(dx, dy);
            S.moveStartX = pos.x;
            S.moveStartY = pos.y;
            return;
        }

        if (S.isTransforming) {
            handleTransformMove(pos, e);
            return;
        }

        const ctx = layer.ctx;
        if (S.tool === 'brush' || S.tool === 'airbrush' || S.tool === 'marker' || S.tool === 'watercolor' || S.tool === 'eraser') {
            const type = S.tool === 'eraser' ? 'eraser' : S.tool;
            strokeSegment(ctx, S.lastX, S.lastY, pos.x, pos.y, S.fgColor, S.brushSize, S.brushOpacity, S.brushHardness, type);
        } else if (['rect', 'ellipse', 'line', 'arrow', 'rrect', 'gradient'].includes(S.tool)) {
            drawShapePreview(pos.x, pos.y);
        }

        S.lastX = pos.x;
        S.lastY = pos.y;
    }

    function canvasMouseUp(e) {
        if (S.isPanning) {
            S.isPanning = false;
            wrapEl.style.cursor = S.tool === 'hand' || S.isSpaceDown ? 'grab' : 'crosshair';
            return;
        }
        if (!S.isDrawing && !S.isTransforming && !S.isMovingSel) return;
        const pos = getCanvasCoords(e);
        const layer = S.layers[S.activeLayerIdx];

        if (S.tool === 'select') {
            S.isDrawing = false;
            if (S.selection && (S.selection.w < 2 || S.selection.h < 2)) clearSelection();
            else startAnts();
            return;
        }

        if (S.isMovingSel) {
            S.isMovingSel = false;
            snapHistory();
            return;
        }

        if (S.isTransforming) {
            finishTransform();
            return;
        }

        if (S.tool === 'rect' || S.tool === 'ellipse' || S.tool === 'line' || S.tool === 'arrow' || S.tool === 'rrect' || S.tool === 'gradient') {
            finalizeShape(pos.x, pos.y);
            S.isDrawing = false;
            snapHistory();
            return;
        }

        S.isDrawing = false;
        if (['brush', 'airbrush', 'marker', 'watercolor', 'eraser'].includes(S.tool)) {
            snapHistory();
        }
    }

    function pickColor(x, y) {
        let picked = null;
        for (let i = S.layers.length - 1; i >= 0; i--) {
            const l = S.layers[i];
            if (!l.visible) continue;
            const d = l.ctx.getImageData(Math.max(0, Math.min(S.contentWidth - 1, Math.round(x))), Math.max(0, Math.min(S.contentHeight - 1, Math.round(y))), 1, 1).data;
            if (d[3] > 0) { picked = rgbToHex(d[0], d[1], d[2]); break; }
        }
        if (picked) {
            setFgColor(picked);
            showToast('取色: ' + picked, 'success');
        } else {
            showToast('空白区域，无法取色', 'error');
        }
    }

    function drawShapePreview(x, y) {
        const ctx = getTempCtx();
        ctx.clearRect(0, 0, S.contentWidth, S.contentHeight);
        renderShape(ctx, S.drawStartX, S.drawStartY, x, y, S.tool);
    }

    function finalizeShape(x, y) {
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;
        const temp = getTempCanvas();
        layer.ctx.drawImage(temp, 0, 0);
        const ctx = temp.getContext('2d');
        ctx.clearRect(0, 0, temp.width, temp.height);
    }

    let tempCanvas = null;
    function getTempCanvas() {
        if (!tempCanvas) {
            tempCanvas = document.createElement('canvas');
            tempCanvas.width = S.contentWidth;
            tempCanvas.height = S.contentHeight;
            tempCanvas.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;z-index:4;';
            stackEl.appendChild(tempCanvas);
        }
        tempCanvas.width = S.contentWidth;
        tempCanvas.height = S.contentHeight;
        return tempCanvas;
    }
    function getTempCtx() { return getTempCanvas().getContext('2d'); }

    function renderShape(ctx, x1, y1, x2, y2, type) {
        ctx.save();
        if (type === 'gradient') {
            let grd;
            if (S.gradientType === 'linear') {
                grd = ctx.createLinearGradient(x1, y1, x2, y2);
            } else {
                const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
                const r = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 2;
                grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            }
            grd.addColorStop(0, S.gradientColor1);
            grd.addColorStop(1, S.gradientColor2);
            ctx.fillStyle = grd;
            ctx.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
            ctx.restore();
            return;
        }
        if (type === 'line' || type === 'arrow') {
            ctx.strokeStyle = S.shapeStrokeEnabled ? S.shapeStroke : S.shapeFill;
            ctx.lineWidth = S.shapeStrokeWidth;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
            if (type === 'arrow') {
                const ang = Math.atan2(y2 - y1, x2 - x1);
                const size = Math.max(10, S.shapeStrokeWidth * 4);
                ctx.fillStyle = S.shapeStrokeEnabled ? S.shapeStroke : S.shapeFill;
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - Math.cos(ang - 0.4) * size, y2 - Math.sin(ang - 0.4) * size);
                ctx.lineTo(x2 - Math.cos(ang + 0.4) * size, y2 - Math.sin(ang + 0.4) * size);
                ctx.closePath();
                ctx.fill();
            }
            ctx.restore();
            return;
        }
        const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
        ctx.beginPath();
        if (type === 'rect') ctx.rect(x, y, w, h);
        else if (type === 'rrect') roundRect(ctx, x, y, w, h, Math.min(16, Math.min(w, h) / 4));
        else if (type === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        if (S.shapeFillEnabled) { ctx.fillStyle = S.shapeFill; ctx.fill(); }
        if (S.shapeStrokeEnabled) { ctx.strokeStyle = S.shapeStroke; ctx.lineWidth = S.shapeStrokeWidth; ctx.stroke(); }
        ctx.restore();
    }

    function roundRect(ctx, x, y, w, h, r) {
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
    }

    function moveSelectionBy(dx, dy) {
        if (!S.selection) return;
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;
        const { x, y, w, h } = S.selection;
        if (w < 1 || h < 1) return;
        const srcImg = layer.ctx.getImageData(Math.max(0, Math.floor(x)), Math.max(0, Math.floor(y)), Math.min(S.contentWidth, Math.ceil(x + w)) - Math.max(0, Math.floor(x)), Math.min(S.contentHeight, Math.ceil(y + h)) - Math.max(0, Math.floor(y)));
        layer.ctx.save();
        layer.ctx.globalCompositeOperation = 'destination-out';
        layer.ctx.fillStyle = '#000';
        layer.ctx.fillRect(x, y, w, h);
        layer.ctx.restore();
        layer.ctx.putImageData(srcImg, Math.max(0, Math.floor(x)) + dx, Math.max(0, Math.floor(y)) + dy);
        S.selection.x += dx; S.selection.y += dy;
        drawSelectionOverlay();
    }

    function selCut() {
        if (!S.selection) return;
        selCopy();
        const layer = S.layers[S.activeLayerIdx];
        const { x, y, w, h } = S.selection;
        layer.ctx.save();
        layer.ctx.globalCompositeOperation = 'destination-out';
        layer.ctx.fillStyle = '#000';
        layer.ctx.fillRect(x, y, w, h);
        layer.ctx.restore();
        snapHistory();
        showToast('已剪切选区', 'success');
    }

    function selCopy() {
        if (!S.selection) return;
        const layer = S.layers[S.activeLayerIdx];
        const { x, y, w, h } = S.selection;
        S.clipboard = layer.ctx.getImageData(Math.max(0, x), Math.max(0, y), Math.min(S.contentWidth, x + w) - Math.max(0, x), Math.min(S.contentHeight, y + h) - Math.max(0, y));
        S.clipboardFromLayerIdx = S.activeLayerIdx;
        showToast('已复制选区', 'success');
    }

    function selPaste() {
        if (!S.clipboard) { showToast('剪贴板为空', 'error'); return; }
        const layer = S.layers[S.activeLayerIdx];
        if (layer.locked) { showToast('图层已锁定', 'error'); return; }
        const img = S.clipboard;
        let tx = S.selection ? S.selection.x : 20;
        let ty = S.selection ? S.selection.y : 20;
        layer.ctx.putImageData(img, tx, ty);
        S.selection = { x: tx, y: ty, w: img.width, h: img.height };
        startAnts();
        snapHistory();
        showToast('已粘贴', 'success');
    }

    function selClear() {
        if (!S.selection) return;
        const layer = S.layers[S.activeLayerIdx];
        layer.ctx.save();
        layer.ctx.globalCompositeOperation = 'destination-out';
        layer.ctx.fillStyle = '#000';
        layer.ctx.fillRect(S.selection.x, S.selection.y, S.selection.w, S.selection.h);
        layer.ctx.restore();
        snapHistory();
    }

    function selInverse() {
        const out = [];
        if (!S.selection) {
            S.selection = { x: 0, y: 0, w: S.contentWidth, h: S.contentHeight };
        } else {
            const { x, y, w, h } = S.selection;
            const full = [
                { x: 0, y: 0, w: S.contentWidth, h: y },
                { x: 0, y: y + h, w: S.contentWidth, h: S.contentHeight - (y + h) },
                { x: 0, y: y, w: x, h: h },
                { x: x + w, y: y, w: S.contentWidth - (x + w), h: h }
            ].filter(r => r.w > 0 && r.h > 0);
            S.selection = full[0] || null;
            if (full.length > 1) showToast('注意：当前实现仅保留首个反选区域', 'info');
        }
        startAnts();
    }

    function createTextBox(x, y) {
        if (S.textEditing && S.textEditing.el.parentNode) S.textEditing.el.parentNode.removeChild(S.textEditing.el);
        const el = document.createElement('div');
        el.className = 'ae-text-box';
        el.contentEditable = 'true';
        el.style.left = (x / S.zoom + stackEl.getBoundingClientRect().left - wrapEl.getBoundingClientRect().left) + 'px';
        el.style.top = (y / S.zoom + stackEl.getBoundingClientRect().top - wrapEl.getBoundingClientRect().top) + 'px';
        el.style.font = `${S.textSize}px ${S.textFont}`;
        el.style.color = S.textColor;
        el.style.textAlign = S.textAlign;
        el.innerHTML = '文字';
        wrapEl.appendChild(el);
        el.focus();
        const range = document.createRange();
        range.selectNodeContents(el);
        window.getSelection().removeAllRanges(); window.getSelection().addRange(range);
        S.textEditing = {
            el: el,
            layerIdx: S.activeLayerIdx,
            origX: x, origY: y
        };
        const done = () => {
            if (!S.textEditing) return;
            const text = el.innerText;
            if (text && el.parentNode) el.parentNode.removeChild(el);
            const layer = S.layers[S.textEditing.layerIdx];
            if (layer && text) {
                layer.ctx.save();
                layer.ctx.font = `${S.textSize}px ${S.textFont}`;
                layer.ctx.fillStyle = S.textColor;
                layer.ctx.textAlign = S.textAlign;
                layer.ctx.textBaseline = 'top';
                const lines = text.split(/\n/);
                lines.forEach((ln, i) => {
                    layer.ctx.fillText(ln, S.textEditing.origX + (S.textAlign === 'center' ? 50 : S.textAlign === 'right' ? 200 : 0), S.textEditing.origY + i * S.textSize * 1.2);
                });
                layer.ctx.restore();
                snapHistory();
            } else if (el.parentNode) {
                el.parentNode.removeChild(el);
            }
            S.textEditing = null;
        };
        el.addEventListener('blur', done);
        el.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape') { ev.preventDefault(); el.innerText = ''; done(); }
        });
    }

    function startTransform(bbox) {
        S.isTransforming = true;
        S.transformBBox = Object.assign({}, bbox);
        S.rotation = 0;
        S.scaleX = 1;
        S.scaleY = 1;
        drawTransformHandles();
    }

    let handlesEl = null;
    function drawTransformHandles() {
        if (!handlesEl) {
            handlesEl = document.createElement('div');
            handlesEl.className = 'ae-transform-handles';
            stackEl.appendChild(handlesEl);
        }
        const { x, y, w, h } = S.transformBBox;
        handlesEl.style.left = x + 'px';
        handlesEl.style.top = y + 'px';
        handlesEl.style.width = w + 'px';
        handlesEl.style.height = h + 'px';
        handlesEl.style.transform = `rotate(${S.rotation}deg) scale(${S.scaleX}, ${S.scaleY})`;
        handlesEl.style.transformOrigin = 'center center';
        handlesEl.innerHTML = `
            <div class="ae-handle nw" data-h="nw"></div>
            <div class="ae-handle n" data-h="n"></div>
            <div class="ae-handle ne" data-h="ne"></div>
            <div class="ae-handle w" data-h="w"></div>
            <div class="ae-handle e" data-h="e"></div>
            <div class="ae-handle sw" data-h="sw"></div>
            <div class="ae-handle s" data-h="s"></div>
            <div class="ae-handle se" data-h="se"></div>
            <div class="ae-rotate-handle" data-h="rotate"></div>
        `;
        handlesEl.querySelectorAll('[data-h]').forEach(el => {
            el.addEventListener('mousedown', (ev) => {
                ev.stopPropagation();
                S.transformMode = el.dataset.h;
                S.transformStart = {
                    x: ev.clientX, y: ev.clientY,
                    orig: Object.assign({}, S.transformBBox),
                    origRot: S.rotation, origSX: S.scaleX, origSY: S.scaleY
                };
            });
        });
    }

    function handleTransformMove(pos, e) {
        if (!S.transformStart) return;
        const dx = (e.clientX - S.transformStart.x) / S.zoom;
        const dy = (e.clientY - S.transformStart.y) / S.zoom;
        const o = S.transformStart.orig;
        const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
        const shift = e.shiftKey;
        if (S.transformMode === 'rotate') {
            let ang = Math.atan2(e.clientY - (stackEl.getBoundingClientRect().top + cy * S.zoom), e.clientX - (stackEl.getBoundingClientRect().left + cx * S.zoom)) * 180 / Math.PI + 90;
            if (shift) ang = Math.round(ang / 15) * 15;
            S.rotation = ang;
        } else {
            let nx = o.x, ny = o.y, nw = o.w, nh = o.h;
            if (S.transformMode === 'nw') { nx = o.x + dx; ny = o.y + dy; nw = o.w - dx; nh = o.h - dy; }
            else if (S.transformMode === 'n') { ny = o.y + dy; nh = o.h - dy; }
            else if (S.transformMode === 'ne') { ny = o.y + dy; nw = o.w + dx; nh = o.h - dy; }
            else if (S.transformMode === 'w') { nx = o.x + dx; nw = o.w - dx; }
            else if (S.transformMode === 'e') { nw = o.w + dx; }
            else if (S.transformMode === 'sw') { nx = o.x + dx; nw = o.w - dx; nh = o.h + dy; }
            else if (S.transformMode === 's') { nh = o.h + dy; }
            else if (S.transformMode === 'se') { nw = o.w + dx; nh = o.h + dy; }
            if (nw > 10 && nh > 10) {
                S.scaleX = nw / o.w;
                S.scaleY = nh / o.h;
                S.transformBBox = { x: nx, y: ny, w: nw, h: nh };
            }
        }
        drawTransformHandles();
    }

    function finishTransform() {
        S.isTransforming = false;
        S.transformMode = null;
        S.transformStart = null;
        if (handlesEl) { handlesEl.innerHTML = ''; if (handlesEl.parentNode) handlesEl.parentNode.removeChild(handlesEl); handlesEl = null; }
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;
        const srcCanvas = document.createElement('canvas');
        srcCanvas.width = S.contentWidth; srcCanvas.height = S.contentHeight;
        srcCanvas.getContext('2d').drawImage(layer.canvas, 0, 0);
        layer.ctx.clearRect(0, 0, S.contentWidth, S.contentHeight);
        layer.ctx.save();
        const cx = S.transformBBox.x + S.transformBBox.w / 2;
        const cy = S.transformBBox.y + S.transformBBox.h / 2;
        layer.ctx.translate(cx, cy);
        layer.ctx.rotate(S.rotation * Math.PI / 180);
        layer.ctx.scale(S.scaleX, S.scaleY);
        layer.ctx.drawImage(srcCanvas, -S.contentWidth / 2, -S.contentHeight / 2);
        layer.ctx.restore();
        S.rotation = 0; S.scaleX = 1; S.scaleY = 1;
        snapHistory();
    }

    function flip(horizontal) {
        const layer = S.layers[S.activeLayerIdx];
        if (!layer || layer.locked) { if (layer && layer.locked) showToast('图层已锁定', 'error'); return; }
        const img = document.createElement('canvas');
        img.width = S.contentWidth; img.height = S.contentHeight;
        img.getContext('2d').drawImage(layer.canvas, 0, 0);
        layer.ctx.clearRect(0, 0, S.contentWidth, S.contentHeight);
        layer.ctx.save();
        if (horizontal) { layer.ctx.translate(S.contentWidth, 0); layer.ctx.scale(-1, 1); }
        else { layer.ctx.translate(0, S.contentHeight); layer.ctx.scale(1, -1); }
        layer.ctx.drawImage(img, 0, 0);
        layer.ctx.restore();
        snapHistory();
        showToast(horizontal ? '水平翻转完成' : '垂直翻转完成', 'success');
    }

    function clearActiveLayer() {
        const layer = S.layers[S.activeLayerIdx];
        if (!layer) return;
        if (!confirm('清空当前图层内容？')) return;
        layer.ctx.clearRect(0, 0, S.contentWidth, S.contentHeight);
        snapHistory();
        showToast('已清空当前图层', 'success');
    }

    function zoomBy(factor, around) {
        const old = S.zoom;
        let nz = S.zoom * factor;
        nz = Math.max(0.1, Math.min(4, nz));
        if (around) {
            const rect = stackEl.getBoundingClientRect();
            const cx = around.clientX - rect.left;
            const cy = around.clientY - rect.top;
            const zr = nz / old;
            S.panX = around.clientX - rect.left - cx * zr;
            S.panY = around.clientY - rect.top - cy * zr;
        }
        S.zoom = nz;
        applyZoom();
        updateStatus();
    }

    function fitToWindow() {
        const wr = wrapEl.getBoundingClientRect();
        const pw = wr.width - 40, ph = wr.height - 40;
        const z = Math.min(pw / S.contentWidth, ph / S.contentHeight, 2);
        S.zoom = Math.max(0.1, z);
        S.panX = 0; S.panY = 0;
        applyZoom();
        updateStatus();
    }

    function setTool(tool) {
        S.tool = tool;
        document.querySelectorAll('.ae-tb-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.tool === tool);
        });
        wrapEl.style.cursor = (tool === 'hand' || S.isSpaceDown) ? 'grab'
            : (tool === 'picker' ? 'crosshair'
                : (tool === 'move' ? 'move' : 'crosshair'));
        document.getElementById('brushPropsSection').classList.toggle('ae-hidden', !['brush', 'airbrush', 'marker', 'watercolor', 'eraser'].includes(tool));
        const shapeTools = ['rect', 'ellipse', 'line', 'arrow', 'rrect', 'gradient'];
        document.getElementById('shapePropsSection').classList.toggle('ae-hidden', !shapeTools.includes(tool));
        document.getElementById('textPropsSection').classList.toggle('ae-hidden', tool !== 'text');
        document.getElementById('selectPropsSection').classList.toggle('ae-hidden', tool !== 'select');
        const isGrad = tool === 'gradient';
        document.getElementById('shapeNormalSettings').style.display = isGrad ? 'none' : '';
        document.getElementById('gradientSettings').style.display = isGrad ? '' : 'none';
        document.getElementById('shapeSectionTitle').textContent = isGrad ? '渐变设置' : '形状设置';
        if (['rect', 'ellipse', 'line', 'arrow', 'rrect'].includes(tool)) S.shapeType = tool;
        switchTab('props');
    }

    function switchTab(name) {
        document.querySelectorAll('.ae-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
        document.querySelectorAll('.ae-tab-content').forEach(c => c.classList.toggle('active', c.dataset.tab === name));
    }

    function addTag(tag) {
        tag = String(tag || '').trim().replace(/^#/, '');
        if (!tag) return;
        if (S.metaTags.includes(tag)) { showToast('标签重复', 'error'); return; }
        S.metaTags.push(tag);
        renderTags();
        S.dirty = true;
        scheduleAutoDraft();
    }

    function removeTag(idx) {
        S.metaTags.splice(idx, 1);
        renderTags();
        S.dirty = true;
        scheduleAutoDraft();
    }

    function renderTags() {
        const wrap = document.getElementById('tagsWrap');
        wrap.querySelectorAll('.ae-tag-pill').forEach(p => p.remove());
        S.metaTags.forEach((tag, idx) => {
            const pill = document.createElement('div');
            pill.className = 'ae-tag-pill';
            pill.innerHTML = '#' + tag + '<button class="ae-tag-remove" title="删除">×</button>';
            pill.querySelector('.ae-tag-remove').onclick = (e) => { e.stopPropagation(); removeTag(idx); };
            wrap.insertBefore(pill, document.getElementById('tagsInput'));
        });
    }

    function initRefPanel() {
        const panel = document.getElementById('refPanel');
        const addBtn = document.getElementById('refAddBtn');
        const input = document.getElementById('refFileInput');
        addBtn.onclick = () => input.click();
        input.onchange = (e) => {
            const files = Array.from(e.target.files || []);
            files.forEach(file => {
                const r = new FileReader();
                r.onload = (ev) => {
                    S.refs.push(ev.target.result);
                    renderRefs();
                };
                r.readAsDataURL(file);
            });
            input.value = '';
        };
        document.getElementById('refCloseBtn').onclick = () => { panel.classList.remove('active'); S.refPanelOpen = false; };
        document.getElementById('refToggleBtn').onclick = () => {
            const b = document.getElementById('refBody');
            b.style.display = (b.style.display === 'none') ? '' : 'none';
        };
        document.getElementById('toggleRefBtn').onclick = () => {
            S.refPanelOpen = !S.refPanelOpen;
            panel.classList.toggle('active', S.refPanelOpen);
        };
        const header = document.getElementById('refHeader');
        let dragging = false, sx = 0, sy = 0, sLeft = 0, sTop = 0;
        header.onmousedown = (e) => {
            dragging = true; sx = e.clientX; sy = e.clientY;
            const r = panel.getBoundingClientRect();
            const pr = wrapEl.getBoundingClientRect();
            sLeft = r.left - pr.left; sTop = r.top - pr.top;
            panel.style.right = 'auto'; panel.style.bottom = 'auto';
            panel.style.left = sLeft + 'px'; panel.style.top = sTop + 'px';
        };
        document.addEventListener('mousemove', (e) => {
            if (!dragging) return;
            panel.style.left = (sLeft + e.clientX - sx) + 'px';
            panel.style.top = (sTop + e.clientY - sy) + 'px';
        });
        document.addEventListener('mouseup', () => dragging = false);
    }

    function renderRefs() {
        const list = document.getElementById('refList');
        list.innerHTML = '';
        S.refs.forEach((src, idx) => {
            const item = document.createElement('div');
            item.className = 'ae-ref-item';
            const img = document.createElement('img');
            img.src = src;
            const del = document.createElement('button');
            del.className = 'ae-ref-del';
            del.textContent = '×';
            del.title = '删除';
            del.onclick = (e) => { e.stopPropagation(); S.refs.splice(idx, 1); renderRefs(); };
            item.appendChild(img); item.appendChild(del);
            list.appendChild(item);
        });
    }

    function initNewModal() {
        const modal = document.getElementById('newModal');
        const closeBtn = document.getElementById('closeNewModal');
        closeBtn.onclick = () => modal.classList.remove('active');
        modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('active'); });
        let mode = null;
        document.getElementById('choiceNewCanvas').onclick = () => {
            mode = 'canvas';
            document.getElementById('sizeRow').style.display = 'grid';
            document.getElementById('confirmNewBtn').style.display = 'flex';
        };
        document.getElementById('choiceUpload').onclick = () => {
            document.getElementById('newFileInput').click();
        };
        document.getElementById('newFileInput').onchange = (e) => {
            const f = e.target.files[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = (ev) => { initFromImageData(ev.target.result); modal.classList.remove('active'); };
            r.readAsDataURL(f);
        };
        document.getElementById('confirmNewBtn').onclick = () => {
            const w = Math.max(100, Math.min(4000, parseInt(document.getElementById('newCanvasW').value, 10) || 800));
            const h = Math.max(100, Math.min(4000, parseInt(document.getElementById('newCanvasH').value, 10) || 600));
            initBlankCanvas(w, h);
            modal.classList.remove('active');
        };
    }

    function openNewModal() {
        const modal = document.getElementById('newModal');
        document.getElementById('sizeRow').style.display = 'none';
        document.getElementById('confirmNewBtn').style.display = 'none';
        modal.classList.add('active');
    }

    function initBlankCanvas(w, h) {
        S.contentWidth = w; S.contentHeight = h;
        S.layers.forEach(l => { if (l.canvas.parentNode) l.canvas.parentNode.removeChild(l.canvas); });
        S.layers = [];
        S.activeLayerIdx = 0;
        S.layerCounter = 1;
        S.history = []; S.historyStep = -1;
        const bg = makeLayer('背景');
        bg.ctx.fillStyle = '#ffffff';
        bg.ctx.fillRect(0, 0, w, h);
        S.layers.push(bg);
        const l1 = makeLayer();
        S.layers.push(l1);
        S.activeLayerIdx = 1;
        S.workId = null;
        S.selection = null; stopAnts();
        rebuildStackDom();
        renderLayers();
        refreshLayerList();
        snapHistory();
        updateStatus();
    }

    function initFromImageData(dataUrl) {
        const img = new Image();
        img.onload = () => {
            const w = Math.max(200, img.width), h = Math.max(200, img.height);
            S.contentWidth = w; S.contentHeight = h;
            S.layers.forEach(l => { if (l.canvas.parentNode) l.canvas.parentNode.removeChild(l.canvas); });
            S.layers = []; S.activeLayerIdx = 0; S.layerCounter = 1;
            S.history = []; S.historyStep = -1;
            const bg = makeLayer('图层1', w, h);
            bg.ctx.drawImage(img, 0, 0, w, h);
            S.layers.push(bg);
            S.workId = null;
            S.selection = null; stopAnts();
            rebuildStackDom();
            renderLayers();
            refreshLayerList();
            snapHistory();
            updateStatus();
            showToast('图片已载入', 'success');
        };
        img.src = dataUrl;
    }

    function loadWorkFromApi(id) {
        fetch('/api/fan/works/' + encodeURIComponent(id), { credentials: 'same-origin' })
            .then(r => r.json())
            .then(res => {
                if (res && res.success && (res.work || res.data)) {
                    const w = res.work || res.data;
                    S.workId = w.id || id;
                    S.metaTitle = w.title || '';
                    S.metaDesc = w.description || '';
                    S.metaTags = Array.isArray(w.tags) ? w.tags.slice() : [];
                    S.published = !!w.published;
                    S.isDraft = !!w.isDraft;
                    document.getElementById('workTitle').value = S.metaTitle;
                    document.getElementById('metaTitle').value = S.metaTitle;
                    document.getElementById('metaDesc').value = S.metaDesc;
                    document.getElementById('metaPublished').checked = S.published;
                    renderTags();
                    if (w.imageData) initFromImageData(w.imageData);
                    else initBlankCanvas(S.contentWidth, S.contentHeight);
                    showToast('作品已载入', 'success');
                } else {
                    showToast('载入失败: ' + (res.message || '未知错误'), 'error');
                    initBlankCanvas(800, 600);
                }
            })
            .catch(() => { showToast('网络错误，创建空白画布', 'error'); initBlankCanvas(800, 600); });
    }

    function composeFinalImage() {
        const c = document.createElement('canvas');
        c.width = S.contentWidth; c.height = S.contentHeight;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        S.layers.forEach(layer => {
            if (!layer.visible) return;
            ctx.save();
            ctx.globalAlpha = layer.opacity;
            ctx.globalCompositeOperation = layer.blend;
            ctx.drawImage(layer.canvas, 0, 0);
            ctx.restore();
        });
        return c.toDataURL('image/png');
    }

    function saveWork(isPublish) {
        const doIt = () => {
            const title = (document.getElementById('metaTitle').value || document.getElementById('workTitle').value || '未命名作品').trim();
            const desc = (document.getElementById('metaDesc').value || '').trim();
            const imageData = composeFinalImage();
            const published = !!isPublish;
            const isDraft = !isPublish;
            if (isPublish) {
                var mpEl = document.getElementById('metaPublished');
                if (mpEl) mpEl.checked = true;
            }
            const user = window.FanAuth ? window.FanAuth.getUser() : null;
            if (!user) { showToast('请先登录', 'error'); return; }
            const payload = {
                type: 'art',
                title: title,
                description: desc,
                tags: S.metaTags.slice(),
                published: published,
                isDraft: isDraft,
                imageData: imageData,
                chapters: [],
                authorId: user.id,
                authorNickname: user.nickname,
                authorAvatar: user.avatar
            };
            const method = S.workId ? 'PUT' : 'POST';
            const url = S.workId ? ('/api/fan/works/' + encodeURIComponent(S.workId)) : '/api/fan/works';
            fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify(payload)
            })
                .then(r => r.json())
                .then(res => {
                    if (res && res.success) {
                        S.workId = res.id || S.workId;
                        S.isDraft = isDraft;
                        S.published = published;
                        document.getElementById('workTitle').value = title;
                        S.metaTitle = title; S.metaDesc = desc;
                        showToast(isPublish ? '发布成功！' : '草稿已保存', 'success');
                        try { localStorage.removeItem('fan_draft_art_' + (S.workId || 'new')); } catch (e) {}
                    } else {
                        showToast('保存失败: ' + (res.message || '未知错误'), 'error');
                    }
                })
                .catch(err => {
                    showToast('网络错误，已保存本地草稿', 'error');
                    saveLocalDraft(true);
                });
        };
        if (window.FanAuth) FanAuth.requireLogin(doIt); else doIt();
    }

    function saveLocalDraft(force) {
        try {
            const key = 'fan_draft_art_' + (S.workId || 'new');
            const payload = {
                metaTitle: document.getElementById('metaTitle').value || document.getElementById('workTitle').value || '',
                metaDesc: document.getElementById('metaDesc').value || '',
                metaTags: S.metaTags.slice(),
                published: document.getElementById('metaPublished').checked,
                contentWidth: S.contentWidth,
                contentHeight: S.contentHeight,
                layers: S.layers.map(l => ({
                    id: l.id, name: l.name, visible: l.visible, locked: l.locked,
                    opacity: l.opacity, blend: l.blend,
                    data: l.canvas.toDataURL('image/png')
                }))
            };
            const json = JSON.stringify(payload);
            localStorage.setItem(key, json);
        } catch (e) { console.warn('草稿保存失败', e); }
    }

    function loadLocalDraft() {
        try {
            const key = 'fan_draft_art_' + (S.workId || 'new');
            const raw = localStorage.getItem(key);
            if (!raw) return false;
            const data = JSON.parse(raw);
            S.contentWidth = data.contentWidth || 800;
            S.contentHeight = data.contentHeight || 600;
            S.metaTitle = data.metaTitle || '';
            S.metaDesc = data.metaDesc || '';
            S.metaTags = data.metaTags || [];
            S.published = !!data.published;
            document.getElementById('metaTitle').value = S.metaTitle;
            document.getElementById('workTitle').value = S.metaTitle;
            document.getElementById('metaDesc').value = S.metaDesc;
            document.getElementById('metaPublished').checked = S.published;
            renderTags();
            S.layers.forEach(l => { if (l.canvas.parentNode) l.canvas.parentNode.removeChild(l.canvas); });
            S.layers = []; S.activeLayerIdx = 0; S.layerCounter = 1;
            (data.layers || []).forEach(s => {
                const layer = makeLayer(s.name);
                layer.id = s.id;
                layer.visible = !!s.visible;
                layer.locked = !!s.locked;
                layer.opacity = typeof s.opacity === 'number' ? s.opacity : 1;
                layer.blend = s.blend || 'source-over';
                const img = new Image();
                img.onload = () => {
                    layer.ctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
                    layer.ctx.drawImage(img, 0, 0);
                };
                img.src = s.data;
                S.layers.push(layer);
                S.layerCounter++;
            });
            if (S.layers.length === 0) {
                const bg = makeLayer(); S.layers.push(bg);
            }
            rebuildStackDom();
            renderLayers();
            refreshLayerList();
            snapHistory();
            updateStatus();
            return true;
        } catch (e) { console.warn('草稿载入失败', e); return false; }
    }

    function scheduleAutoDraft() {
        if (S.draftTimer) clearTimeout(S.draftTimer);
        S.draftTimer = setTimeout(() => { saveLocalDraft(false); }, 800);
    }

    function setAuthor(user) {
        if (user) {
            S.authorId = user.id;
            S.authorNickname = user.nickname;
            S.authorAvatar = user.avatar;
        }
    }

    function exportPNG() {
        const data = composeFinalImage();
        const a = document.createElement('a');
        a.href = data;
        a.download = (document.getElementById('metaTitle').value || '画作') + '.png';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    function bindEvents() {
        document.querySelectorAll('.ae-tb-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const t = btn.dataset.tool;
                if (['new', 'open', 'save', 'export', 'undo', 'redo', 'flipH', 'flipV', 'zoomIn', 'zoomOut', 'clearLayer'].includes(t)) {
                    if (t === 'new') openNewModal();
                    if (t === 'open') document.getElementById('openFileInput').click();
                    if (t === 'save') saveWork(false);
                    if (t === 'export') exportPNG();
                    if (t === 'undo') undo();
                    if (t === 'redo') redo();
                    if (t === 'flipH') flip(true);
                    if (t === 'flipV') flip(false);
                    if (t === 'zoomIn') zoomBy(1.2);
                    if (t === 'zoomOut') zoomBy(1 / 1.2);
                    if (t === 'clearLayer') clearActiveLayer();
                    return;
                }
                setTool(t);
            });
        });

        document.getElementById('openFileInput').onchange = (e) => {
            const f = e.target.files[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = ev => initFromImageData(ev.target.result);
            r.readAsDataURL(f);
        };

        document.getElementById('topPublishBtn').onclick = () => saveWork(true);

        document.querySelectorAll('.ae-tab-btn').forEach(b => b.onclick = () => switchTab(b.dataset.tab));

        document.getElementById('layerAddBtn').onclick = addLayer;
        document.getElementById('layerDelBtn').onclick = deleteActiveLayer;
        document.getElementById('layerUpBtn').onclick = () => moveLayer(1);
        document.getElementById('layerDownBtn').onclick = () => moveLayer(-1);
        document.getElementById('mergeVisibleBtn').onclick = mergeVisible;

        document.getElementById('layerOpacity').addEventListener('input', (e) => {
            const layer = S.layers[S.activeLayerIdx];
            if (!layer) return;
            const v = parseInt(e.target.value, 10) / 100;
            layer.opacity = v;
            document.getElementById('layerOpacityVal').textContent = Math.round(v * 100);
            renderLayers();
            scheduleAutoDraft();
        });
        document.getElementById('layerOpacity').addEventListener('change', snapHistory);
        document.getElementById('layerBlend').addEventListener('change', (e) => {
            const layer = S.layers[S.activeLayerIdx];
            if (!layer) return;
            layer.blend = e.target.value;
            renderLayers();
            snapHistory();
        });

        document.getElementById('brushSize').addEventListener('input', e => {
            S.brushSize = parseInt(e.target.value, 10);
            document.getElementById('brushSizeVal').textContent = S.brushSize;
        });
        document.getElementById('brushOpacity').addEventListener('input', e => {
            S.brushOpacity = parseInt(e.target.value, 10) / 100;
            document.getElementById('brushOpacityVal').textContent = parseInt(e.target.value, 10) + '%';
        });
        document.getElementById('brushHardness').addEventListener('input', e => {
            S.brushHardness = parseInt(e.target.value, 10) / 100;
            document.getElementById('brushHardnessVal').textContent = parseInt(e.target.value, 10) + '%';
        });

        document.getElementById('swapColorsBtn').onclick = swapColors;
        document.getElementById('hexInput').addEventListener('change', (e) => {
            let v = e.target.value.trim();
            if (!v.startsWith('#')) v = '#' + v;
            if (/^#[a-f0-9]{6}$/i.test(v)) setFgColor(v);
            else { e.target.value = S.fgColor; }
        });
        document.getElementById('fgColorBox').ondblclick = () => setFgColor(S.bgColor);
        document.getElementById('bgColorBox').ondblclick = () => { S.bgColor = S.fgColor; document.getElementById('bgColorBox').style.background = S.bgColor; };

        document.getElementById('shapeFillToggle').addEventListener('click', (e) => {
            S.shapeFillEnabled = !S.shapeFillEnabled;
            e.currentTarget.classList.toggle('primary', S.shapeFillEnabled);
            document.getElementById('shapeFillBox').classList.toggle('none', !S.shapeFillEnabled);
        });
        document.getElementById('shapeFillBox').onclick = () => {
            const input = document.createElement('input');
            input.type = 'color'; input.value = S.shapeFill;
            input.onchange = () => { S.shapeFill = input.value; document.getElementById('shapeFillBox').style.background = S.shapeFill; };
            input.click();
        };
        document.getElementById('shapeStrokeBox').onclick = () => {
            const input = document.createElement('input');
            input.type = 'color'; input.value = S.shapeStroke;
            input.onchange = () => { S.shapeStroke = input.value; document.getElementById('shapeStrokeBox').style.background = S.shapeStroke; };
            input.click();
        };
        document.getElementById('shapeStrokeToggle').addEventListener('change', e => S.shapeStrokeEnabled = e.target.checked);
        document.getElementById('shapeStrokeW').addEventListener('input', e => {
            S.shapeStrokeWidth = parseInt(e.target.value, 10);
            document.getElementById('shapeStrokeWVal').textContent = S.shapeStrokeWidth;
        });

        document.getElementById('gradLinearBtn').onclick = () => {
            S.gradientType = 'linear';
            document.getElementById('gradLinearBtn').classList.add('primary');
            document.getElementById('gradRadialBtn').classList.remove('primary');
        };
        document.getElementById('gradRadialBtn').onclick = () => {
            S.gradientType = 'radial';
            document.getElementById('gradRadialBtn').classList.add('primary');
            document.getElementById('gradLinearBtn').classList.remove('primary');
        };
        document.getElementById('gradColor1Box').onclick = () => {
            const input = document.createElement('input');
            input.type = 'color'; input.value = S.gradientColor1;
            input.onchange = () => {
                S.gradientColor1 = input.value;
                document.getElementById('gradColor1Box').style.background = S.gradientColor1;
                document.getElementById('gradColor1Hex').value = S.gradientColor1;
            };
            input.click();
        };
        document.getElementById('gradColor2Box').onclick = () => {
            const input = document.createElement('input');
            input.type = 'color'; input.value = S.gradientColor2;
            input.onchange = () => {
                S.gradientColor2 = input.value;
                document.getElementById('gradColor2Box').style.background = S.gradientColor2;
                document.getElementById('gradColor2Hex').value = S.gradientColor2;
            };
            input.click();
        };
        document.getElementById('gradColor1Hex').addEventListener('change', (e) => {
            let v = e.target.value.trim();
            if (!v.startsWith('#')) v = '#' + v;
            if (/^#[a-f0-9]{6}$/i.test(v)) {
                S.gradientColor1 = v;
                document.getElementById('gradColor1Box').style.background = v;
            } else {
                e.target.value = S.gradientColor1;
            }
        });
        document.getElementById('gradColor2Hex').addEventListener('change', (e) => {
            let v = e.target.value.trim();
            if (!v.startsWith('#')) v = '#' + v;
            if (/^#[a-f0-9]{6}$/i.test(v)) {
                S.gradientColor2 = v;
                document.getElementById('gradColor2Box').style.background = v;
            } else {
                e.target.value = S.gradientColor2;
            }
        });

        document.getElementById('textSize').addEventListener('input', e => {
            S.textSize = parseInt(e.target.value, 10);
            document.getElementById('textSizeVal').textContent = S.textSize;
        });
        document.getElementById('textFont').addEventListener('change', e => S.textFont = e.target.value);
        document.getElementById('textColorBox').onclick = () => {
            const input = document.createElement('input');
            input.type = 'color'; input.value = S.textColor;
            input.onchange = () => { S.textColor = input.value; document.getElementById('textColorBox').style.background = S.textColor; };
            input.click();
        };
        document.querySelectorAll('[data-text-align]').forEach(b => {
            b.onclick = () => {
                S.textAlign = b.dataset.textAlign;
                document.querySelectorAll('[data-text-align]').forEach(x => x.classList.toggle('primary', false));
                b.classList.add('primary');
            };
        });

        document.getElementById('selCutBtn').onclick = selCut;
        document.getElementById('selCopyBtn').onclick = selCopy;
        document.getElementById('selPasteBtn').onclick = selPaste;
        document.getElementById('selClearBtn').onclick = selClear;
        document.getElementById('selInverseBtn').onclick = selInverse;
        document.getElementById('selDeselectBtn').onclick = clearSelection;

        document.getElementById('zoomFitBtn').onclick = fitToWindow;
        document.getElementById('zoom100Btn').onclick = () => { S.zoom = 1; S.panX = 0; S.panY = 0; applyZoom(); updateStatus(); };
        document.getElementById('zoomSlider').addEventListener('input', e => {
            S.zoom = parseInt(e.target.value, 10) / 100;
            applyZoom();
            updateStatus();
        });

        document.getElementById('tagsInput').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                addTag(e.target.value);
                e.target.value = '';
            } else if (e.key === 'Backspace' && !e.target.value && S.metaTags.length) {
                removeTag(S.metaTags.length - 1);
            }
        });

        document.getElementById('metaSaveDraftBtn').onclick = () => saveWork(false);
        document.getElementById('metaPublishBtn').onclick = () => saveWork(true);

        const titleSync = () => {
            const v = document.getElementById('metaTitle').value;
            document.getElementById('workTitle').value = v;
            S.metaTitle = v;
            S.dirty = true;
            scheduleAutoDraft();
        };
        document.getElementById('metaTitle').addEventListener('input', titleSync);
        document.getElementById('workTitle').addEventListener('input', () => {
            document.getElementById('metaTitle').value = document.getElementById('workTitle').value;
            titleSync();
        });
        document.getElementById('metaDesc').addEventListener('input', () => { S.metaDesc = document.getElementById('metaDesc').value; S.dirty = true; scheduleAutoDraft(); });
        document.getElementById('metaPublished').addEventListener('change', () => { S.published = document.getElementById('metaPublished').checked; S.dirty = true; scheduleAutoDraft(); });

        wrapEl.addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
                zoomBy(factor, { clientX: e.clientX, clientY: e.clientY });
            }
        }, { passive: false });

        document.addEventListener('keydown', (e) => {
            const inInput = /^(INPUT|TEXTAREA|DIV)$/.test(document.activeElement && document.activeElement.tagName) && (document.activeElement.isContentEditable || ['input', 'textarea'].includes((document.activeElement.tagName || '').toLowerCase()));
            if (e.code === 'Space' && !inInput) { e.preventDefault(); S.isSpaceDown = true; wrapEl.style.cursor = 'grab'; }
            if (e.ctrlKey || e.metaKey) {
                if (e.key.toLowerCase() === 'z') {
                    e.preventDefault();
                    if (e.shiftKey) redo(); else undo();
                    return;
                }
                if (e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
                if (e.key.toLowerCase() === 's') { e.preventDefault(); saveWork(e.shiftKey); return; }
                if (e.key.toLowerCase() === 'n') { e.preventDefault(); openNewModal(); return; }
                if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.2); return; }
                if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.2); return; }
                if (e.key.toLowerCase() === 'd') { e.preventDefault(); clearSelection(); return; }
                if (e.shiftKey && e.key.toLowerCase() === 'i') { e.preventDefault(); selInverse(); return; }
                if (e.key.toLowerCase() === 'c' && S.selection) { e.preventDefault(); selCopy(); return; }
                if (e.key.toLowerCase() === 'x' && S.selection) { e.preventDefault(); selCut(); return; }
                if (e.key.toLowerCase() === 'v') { e.preventDefault(); selPaste(); return; }
                if (e.key.toLowerCase() === 't') { e.preventDefault(); setTool('transform'); return; }
            }
            if (inInput) return;
            const k = e.key.toLowerCase();
            if (k === 'b') setTool('brush');
            else if (k === 'a') setTool('airbrush');
            else if (k === 'm') setTool('marker');
            else if (k === 'w') setTool('watercolor');
            else if (k === 'e') setTool('eraser');
            else if (k === 'i') setTool('picker');
            else if (k === 't' && !e.ctrlKey && !e.metaKey) setTool('text');
            else if (k === 'r') setTool('rect');
            else if (k === 'o') setTool('ellipse');
            else if (k === 'l') setTool('line');
            else if (k === 'g') setTool('gradient');
            else if (k === 's') setTool('select');
            else if (k === 'v') setTool('move');
            else if (k === 'h') setTool('hand');
            else if (k === 'x') swapColors();
            else if (k === 'delete' || k === 'backspace') { if (S.selection && !inInput) { e.preventDefault(); selClear(); } }
            if (e.altKey && e.shiftKey && (k === 'n')) { e.preventDefault(); addLayer(); }
        });
        document.addEventListener('keyup', (e) => {
            if (e.code === 'Space') { S.isSpaceDown = false; wrapEl.style.cursor = S.tool === 'hand' ? 'grab' : 'crosshair'; }
        });

        stackEl.addEventListener('mousedown', canvasMouseDown);
        document.addEventListener('mousemove', canvasMouseMove);
        document.addEventListener('mouseup', canvasMouseUp);
        stackEl.addEventListener('touchstart', (e) => { e.preventDefault(); canvasMouseDown(e); }, { passive: false });
        document.addEventListener('touchmove', (e) => { if (S.isDrawing || S.isPanning || S.isTransforming || S.isMovingSel) { e.preventDefault(); canvasMouseMove(e); } }, { passive: false });
        document.addEventListener('touchend', canvasMouseUp);
    }

    function initByURL() {
        const params = new URLSearchParams(location.search);
        const newFlag = params.get('new');
        const id = params.get('id');
        const upload = params.get('upload');

        const pendingData = sessionStorage.getItem('fan_pending_upload');
        if (pendingData) {
            sessionStorage.removeItem('fan_pending_upload');
            try {
                initFromImageData(pendingData);
                return;
            } catch (e) { console.warn(e); }
        }

        if (upload) {
            try {
                const decoded = atob(upload);
                if (decoded) {
                    initFromImageData(decoded.startsWith('data:') ? decoded : ('data:image/png;base64,' + upload));
                    return;
                }
            } catch (e) { console.warn(e); }
        }
        if (id) {
            loadWorkFromApi(id);
            return;
        }
        if (newFlag === '1') {
            const w = parseInt(params.get('w')) || 800;
            const h = parseInt(params.get('h')) || 600;
            initBlankCanvas(w, h);
            return;
        }
        if (!loadLocalDraft()) initBlankCanvas(S.contentWidth, S.contentHeight);
        else showToast('已从本地草稿恢复', 'info');
    }

    function init() {
        stackEl = document.getElementById('canvas-stack');
        wrapEl = document.getElementById('aeCanvasWrap');
        buildColorSwatches();
        setFgColor(S.fgColor);
        document.getElementById('bgColorBox').style.background = S.bgColor;
        document.getElementById('textColorBox').style.background = S.textColor;
        document.getElementById('shapeFillBox').style.background = S.shapeFill;
        document.getElementById('shapeStrokeBox').style.background = S.shapeStroke;
        document.getElementById('shapeFillToggle').classList.add('primary');
        S.layers.push(makeLayer('背景'));
        S.layers[0].ctx.fillStyle = '#ffffff';
        S.layers[0].ctx.fillRect(0, 0, S.contentWidth, S.contentHeight);
        S.layers.push(makeLayer());
        S.activeLayerIdx = 1;
        rebuildStackDom();
        renderLayers();
        refreshLayerList();
        snapHistory();
        updateStatus();
        bindEvents();
        initNewModal();
        initRefPanel();
        initByURL();
        setInterval(() => { if (S.dirty) { saveLocalDraft(false); S.dirty = false; } }, DRAFT_INTERVAL);
        if (window.FanAuth) {
            const u = FanAuth.getUser();
            if (u) setAuthor(u);
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

    window.ArtEditor = {
        saveWork: saveWork,
        setAuthor: setAuthor,
        getState: () => S,
        undo, redo, clearActiveLayer,
        exportPNG
    };
})();
