/* 发布工作台公共 UI 逻辑（插件 */
(function () {
    'use strict';

    const PublishUI = {
        // ---------- 图片压缩为 dataURL（封面/图标，避免体积过大） ----------
        imageToDataUrl(file, maxSide, quality) {
            return new Promise((resolve, reject) => {
                if (!file || !/^image\//.test(file.type)) { reject(new Error('不是图片文件')); return; }
                const reader = new FileReader();
                reader.onerror = () => reject(new Error('读取图片失败'));
                reader.onload = () => {
                    const img = new Image();
                    img.onerror = () => reject(new Error('解析图片失败'));
                    img.onload = () => {
                        let { width, height } = img;
                        const max = maxSide || 900;
                        if (width > max || height > max) {
                            const ratio = Math.min(max / width, max / height);
                            width = Math.round(width * ratio);
                            height = Math.round(height * ratio);
                        }
                        const canvas = document.createElement('canvas');
                        canvas.width = width;
                        canvas.height = height;
                        const ctx = canvas.getContext('2d');
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, width, height);
                        ctx.drawImage(img, 0, 0, width, height);
                        try {
                            resolve(canvas.toDataURL('image/jpeg', quality || 0.82));
                        } catch (e) {
                            resolve(reader.result);
                        }
                    };
                    img.src = reader.result;
                };
                reader.readAsDataURL(file);
            });
        },

        bindImagePicker(scope, opts) {
            const drop = scope.querySelector(opts.dropSel);
            const input = scope.querySelector(opts.inputSel);
            if (!drop || !input) return;
            const onFile = async (file) => {
                if (!file) return;
                if (!/^image\//.test(file.type)) { opts.toast && opts.toast('请选择 JPG / PNG / JPEG 图片', 'error'); return; }
                try {
                    const dataUrl = await this.imageToDataUrl(file, opts.maxSide || 900, opts.quality || 0.82);
                    opts.onChange(dataUrl, file);
                } catch (e) {
                    opts.toast && opts.toast(e.message || '图片处理失败', 'error');
                }
            };
            input.addEventListener('change', (e) => { onFile(e.target.files && e.target.files[0]); });
            ['dragenter', 'dragover'].forEach(evt => drop.addEventListener(evt, (e) => {
                e.preventDefault(); e.stopPropagation(); drop.classList.add('drag-over');
            }));
            ['dragleave', 'drop'].forEach(evt => drop.addEventListener(evt, (e) => {
                e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag-over');
            }));
            drop.addEventListener('drop', (e) => {
                const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                onFile(file);
            });
            drop.addEventListener('click', (e) => {
                if (e.target.closest('[data-publish-remove-img]')) return;
                input.click();
            });
        },

        // ---------- 绑定文件拖拽（插件包：保持 .ctpark/.mlpack） ----------
        bindFilePicker(scope, opts) {
            const drop = scope.querySelector(opts.dropSel);
            const input = scope.querySelector(opts.inputSel);
            const nameEl = scope.querySelector(opts.nameSel);
            if (!drop || !input) return;
            const setFile = (file) => {
                if (!file) return;
                if (opts.exts && !opts.exts.some(ext => file.name.toLowerCase().endsWith(ext))) {
                    opts.toast && opts.toast('文件格式不支持：' + opts.exts.join(' / '), 'error');
                    return;
                }
                // 同步到真实 input（DataTransfer 支持}
                try {
                    const dt = new DataTransfer();
                    dt.items.add(file);
                    input.files = dt.files;
                } catch (e) { /* 老浏览器忽略 */ }
                if (nameEl) nameEl.textContent = file.name;
                drop.classList.add('has-file');
                opts.onChange && opts.onChange(file);
            };
            input.addEventListener('change', (e) => {
                const file = e.target.files && e.target.files[0];
                if (!file) return;
                if (nameEl) nameEl.textContent = file.name;
                drop.classList.add('has-file');
                opts.onChange && opts.onChange(file);
            });
            ['dragenter', 'dragover'].forEach(evt => drop.addEventListener(evt, (e) => {
                e.preventDefault(); e.stopPropagation(); drop.classList.add('drag-over');
            }));
            ['dragleave', 'drop'].forEach(evt => drop.addEventListener(evt, (e) => {
                e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag-over');
            }));
            drop.addEventListener('drop', (e) => {
                const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
                setFile(file);
            });
            drop.addEventListener('click', (e) => {
                if (e.target.closest('button') || e.target.closest('a')) return;
                input.click();
            });
        },

        collect(scope, prefix) {
            const q = (id) => scope.querySelector('#' + prefix + id);
            const val = (id) => { const el = q(id); return el ? el.value.trim() : ''; };
            const checked = (id) => { const el = q(id); return !!(el && el.checked); };
            const themeEl = scope.querySelector('input[name="' + prefix + 'Theme"]:checked');
            const visEl = scope.querySelector('input[name="' + prefix + 'Visibility"]:checked');
            return {
                name: val('Name'),
                cover: q('CoverData') ? q('CoverData').value : '',
                icon: q('IconData') ? q('IconData').value : '',
                activity: checked('Activity'),
                watermark: checked('Watermark'),
                accessScope: checked('ScopeApp') ? 'app' : 'all',
                theme: themeEl ? themeEl.value : 'dark',
                visibility: visEl ? visEl.value : 'public',
                password: val('Password')
            };
        },

        bindPreview(scope, prefix, opts) {
            const q = (id) => scope.querySelector('#' + prefix + id);
            const cfg = () => (opts && opts.getConfig && opts.getConfig()) || opts || {};
            const update = () => {
                const conf = cfg();
                const nameEl = q('Name');
                const title = (nameEl && nameEl.value.trim()) || (conf.defaultTitle || '等待预览内容...');
                const titleEl = q('PreviewTitle');
                if (titleEl) titleEl.textContent = title;
                const noteEl = q('Note');
                const descEl = q('PreviewDesc');
                if (descEl) descEl.textContent = (noteEl && noteEl.value.trim()) || (conf.defaultDesc || '等待预览内容...');
                const coverData = q('CoverData');
                const coverImg = q('PreviewCover');
                const coverPh = q('PreviewCoverPh');
                if (coverImg && coverData && coverData.value) {
                    coverImg.src = coverData.value; coverImg.hidden = false;
                    if (coverPh) coverPh.hidden = true;
                } else if (coverImg) {
                    coverImg.removeAttribute('src'); coverImg.hidden = true;
                    if (coverPh) coverPh.hidden = false;
                }
                const iconData = q('IconData');
                const iconImg = q('PreviewIcon');
                const iconPh = q('PreviewIconPh');
                if (iconImg && iconData && iconData.value) {
                    iconImg.src = iconData.value; iconImg.hidden = false;
                    if (iconPh) iconPh.hidden = true;
                } else if (iconImg) {
                    iconImg.removeAttribute('src'); iconImg.hidden = true;
                    if (iconPh) iconPh.hidden = false;
                }
                // 主题
                const themeEl = scope.querySelector('input[name="' + prefix + 'Theme"]:checked');
                const theme = themeEl ? themeEl.value : 'dark';
                const phone = q('Phone');
                if (phone) {
                    phone.classList.toggle('preview-light', theme === 'light');
                    phone.classList.toggle('preview-dark', theme === 'dark');
                }
                // 可见范围提示
                const visEl = scope.querySelector('input[name="' + prefix + 'Visibility"]:checked');
                const vis = visEl ? visEl.value : 'public';
                const badge = q('PreviewVisBadge');
                if (badge) {
                    badge.textContent = vis === 'password' ? '🔒 密码访问' : (vis === 'link' ? '🔗 链接访问' : '🌐 所有人可见');
                    badge.hidden = false;
                }
                // 页面地址
                const shareEl = q('ShareUrl');
                if (shareEl && conf.shareUrl) shareEl.value = conf.shareUrl();
            };
            scope.querySelectorAll('input, textarea').forEach(el => {
                el.addEventListener('input', update);
                el.addEventListener('change', update);
            });
            // 预览 tab / 设备切换
            scope.querySelectorAll('[data-publish-preview-tab]').forEach(btn => {
                btn.addEventListener('click', () => {
                    scope.querySelectorAll('[data-publish-preview-tab]').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    const detail = scope.querySelector(q('PreviewDetailPane') ? '#' + prefix + 'PreviewDetailPane' : '');
                    if (detail) detail.hidden = btn.dataset.publishPreviewTab !== 'detail';
                });
            });
            scope.querySelectorAll('[data-publish-device]').forEach(btn => {
                btn.addEventListener('click', () => {
                    scope.querySelectorAll('[data-publish-device]').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    const phone = q('Phone');
                    if (phone) phone.classList.toggle('device-pc', btn.dataset.publishDevice === 'pc');
                });
            });
            update();
            return update;
        },

        // ---------- 选项卡片高亮：点击后切换 active（radio 的视觉反馈） ----------
        bindChoiceCards(scope, prefix) {
            const groups = (prefix ? [prefix + 'Theme', prefix + 'Visibility'] : []);
            const seen = new Set();
            groups.forEach(name => {
                const radios = scope.querySelectorAll('input[name="' + name + '"]');
                radios.forEach(radio => {
                    const label = radio.closest('label.pw-choice-card');
                    if (!label || seen.has(label)) return;
                    seen.add(label);
                    label.style.cursor = 'pointer';
                    label.addEventListener('click', () => {
                        radios.forEach(r => r.closest('label.pw-choice-card')?.classList.toggle('active', r === radio));
                    });
                    radio.addEventListener('change', () => {
                        radios.forEach(r => r.closest('label.pw-choice-card')?.classList.toggle('active', r.checked));
                    });
                });
            });
        },

        bindVisibility(scope, prefix) {
            const wrap = scope.querySelector('#' + prefix + 'PasswordWrap');
            if (!wrap) return;
            const update = () => {
                const el = scope.querySelector('input[name="' + prefix + 'Visibility"]:checked');
                wrap.style.display = (el && el.value === 'password') ? '' : 'none';
            };
            scope.querySelectorAll('input[name="' + prefix + 'Visibility"]').forEach(r => r.addEventListener('change', update));
            update();
        }
    };

    window.PublishUI = PublishUI;
})();
