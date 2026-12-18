/* encoding-converter — URL/Unicode/UTF-8/Base64/Hex/图片/二进制 编码转换工具 */
function openEncodingConverter(ctx) {
    const container = document.createElement('div');
    container.className = 'encoding-converter-container';
    container.innerHTML = [
        '<div class="ec-header">',
        '  <h1 class="ec-title"><i class="fas fa-code"></i> 编码转换工具</h1>',
        '  <p class="ec-tagline">URL编码、Unicode、UTF-8、Base64、Hex 互相转换</p>',
        '</div>',
        '<div class="ec-main">',
        '  <section class="ec-section">',
        '    <h2 class="ec-section-title"><i class="fas fa-keyboard"></i> 输入</h2>',
        '    <div class="ec-input-wrap"><textarea class="ec-input" placeholder="请输入要转换的文本...">团长MC三联了吗(･∀･)</textarea></div>',
        '    <div class="ec-types">',
        '      <button type="button" class="ec-type active" data-type="url">URL 编码</button>',
        '      <button type="button" class="ec-type" data-type="unicode">Unicode</button>',
        '      <button type="button" class="ec-type" data-type="utf8">UTF-8 字节</button>',
        '      <button type="button" class="ec-type" data-type="base64">Base64</button>',
        '      <button type="button" class="ec-type" data-type="hex">Hex (十六进制)</button>',
        '      <button type="button" class="ec-type" data-type="image">图片转Base64</button>',
        '      <button type="button" class="ec-type" data-type="binary">二进制</button>',
        '    </div>',
        '    <div class="ec-image-wrap" style="display:none;">',
        '      <input type="file" class="ec-image-input" accept="image/*">',
        '      <div class="ec-image-preview"></div>',
        '    </div>',
        '    <div class="ec-actions">',
        '      <button type="button" class="ec-btn ec-btn-primary ec-encode"><i class="fas fa-long-arrow-alt-right"></i> 编码</button>',
        '      <button type="button" class="ec-btn ec-btn-secondary ec-decode"><i class="fas fa-long-arrow-alt-left"></i> 解码</button>',
        '      <button type="button" class="ec-btn ec-btn-secondary ec-clear"><i class="fas fa-broom"></i> 清空</button>',
        '    </div>',
        '  </section>',
        '  <section class="ec-section">',
        '    <h2 class="ec-section-title"><i class="fas fa-file-code"></i> 输出</h2>',
        '    <div class="ec-output-wrap">',
        '      <textarea class="ec-output" placeholder="转换结果将显示在这里..." readonly></textarea>',
        '      <button type="button" class="ec-copy"><i class="far fa-copy"></i> 复制</button>',
        '    </div>',
        '    <div class="ec-info">请选择编码类型并点击“编码”或“解码”按钮</div>',
        '    <div class="ec-error"><strong><i class="fas fa-exclamation-triangle"></i> 错误:</strong> <span class="ec-error-text"></span></div>',
        '  </section>',
        '</div>',
        '<div class="ec-instructions">',
        '  <h3><i class="fas fa-info-circle"></i> 使用说明</h3>',
        '  <ul>',
        '    <li><strong>URL编码/解码：</strong>特殊字符转为 % 加两位十六进制（空格→%20）</li>',
        '    <li><strong>Unicode：</strong>字符转为 \\uXXXX 转义序列</li>',
        '    <li><strong>UTF-8 字节：</strong>显示字符的 UTF-8 字节表示</li>',
        '    <li><strong>Base64：</strong>基于64个可打印字符表示二进制数据</li>',
        '    <li><strong>Hex：</strong>文本转为十六进制表示</li>',
        '    <li><strong>图片转Base64：</strong>上传图片点编码生成 Base64；输入 Base64 点解码显示图片</li>',
        '    <li><strong>二进制：</strong>文本转为8位二进制，或从二进制转回文本</li>',
        '  </ul>',
        '</div>',
        '<div class="ec-footer">编码转换工具 &copy; 2026 · 墨核立方工作室</div>'
    ].join('');

    ctx.openModal(container);

    var inputText = container.querySelector('.ec-input');
    var outputText = container.querySelector('.ec-output');
    var typeBtns = container.querySelectorAll('.ec-type');
    var imageWrap = container.querySelector('.ec-image-wrap');
    var imageInput = container.querySelector('.ec-image-input');
    var imagePreview = container.querySelector('.ec-image-preview');
    var errorBox = container.querySelector('.ec-error');
    var errorText = container.querySelector('.ec-error-text');
    var info = container.querySelector('.ec-info');
    var decodedImage = null;
    var currentType = 'url';
    var imageData = null;

    var NAMES = { url:'URL 编码', unicode:'Unicode', utf8:'UTF-8 字节', base64:'Base64', hex:'Hex (十六进制)', image:'图片转Base64', binary:'二进制' };

    function showError(msg) {
        errorText.textContent = msg;
        errorBox.classList.add('show');
        setTimeout(function(){ errorBox.classList.remove('show'); }, 5000);
    }
    function updateUI() {
        imageWrap.style.display = currentType === 'image' ? 'block' : 'none';
        inputText.placeholder = currentType === 'image' ? '请输入要解码的Base64字符串...' : '请输入要转换的文本...';
        info.textContent = '当前编码类型: ' + (NAMES[currentType] || currentType);
    }
    function textToBinary(t) { var r=''; for (var i=0;i<t.length;i++) r += t.charCodeAt(i).toString(2).padStart(8,'0')+' '; return r.trim(); }
    function binaryToText(b) { var a=b.trim().split(/\s+/),r=''; for (var i=0;i<a.length;i++) r+=String.fromCharCode(parseInt(a[i],2)); return r; }
    function unicodeEncode(t) { var r=''; for (var i=0;i<t.length;i++){ var c=t.charCodeAt(i); r += c<128 ? t[i] : '\\u'+c.toString(16).padStart(4,'0'); } return r; }
    function unicodeDecode(t) { return t.replace(/\\u[\dA-F]{4}/gi, function(m){ return String.fromCharCode(parseInt(m.replace(/\\u/g,''),16)); }); }
    function utf8Encode(t) { return Array.from(new TextEncoder().encode(t)).map(function(b){return b.toString(16).padStart(2,'0');}).join(' '); }
    function utf8Decode(t) { return new TextDecoder().decode(new Uint8Array(t.trim().split(/\s+/).map(function(b){return parseInt(b,16);}))); }
    function hexEncode(t) { var r=''; for (var i=0;i<t.length;i++) r+=t.charCodeAt(i).toString(16).padStart(2,'0')+' '; return r.trim(); }
    function hexDecode(t) { var a=t.trim().split(/\s+/),r=''; for (var i=0;i<a.length;i++) r+=String.fromCharCode(parseInt(a[i],16)); return r; }
    function encodeText(t, type) {
        switch(type){
            case 'url': return encodeURIComponent(t);
            case 'unicode': return unicodeEncode(t);
            case 'utf8': return utf8Encode(t);
            case 'base64': return btoa(unescape(encodeURIComponent(t)));
            case 'hex': return hexEncode(t);
            case 'image': return imageData || '';
            case 'binary': return textToBinary(t);
            default: return t;
        }
    }
    function decodeText(t, type) {
        switch(type){
            case 'url': return decodeURIComponent(t.replace(/\+/g,' '));
            case 'unicode': return unicodeDecode(t);
            case 'utf8': return utf8Decode(t);
            case 'base64': return decodeURIComponent(escape(atob(t)));
            case 'hex': return hexDecode(t);
            case 'image': return t;
            case 'binary': return binaryToText(t);
            default: return t;
        }
    }
    function clearDecodedImage() { if (decodedImage && decodedImage.parentNode) decodedImage.parentNode.removeChild(decodedImage); decodedImage=null; }

    typeBtns.forEach(function(btn){
        btn.addEventListener('click', function(){
            typeBtns.forEach(function(b){ b.classList.remove('active'); });
            btn.classList.add('active');
            currentType = btn.getAttribute('data-type');
            updateUI();
        });
    });
    imageInput.addEventListener('change', function(e){
        var f = e.target.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function(ev){ imageData = ev.target.result; imagePreview.innerHTML = '<img src="'+imageData+'" alt="预览">'; };
        reader.readAsDataURL(f);
    });
    container.querySelector('.ec-encode').addEventListener('click', function(){
        try {
            clearDecodedImage();
            outputText.style.display = 'block';
            var input = currentType === 'image' ? '' : inputText.value.trim();
            if (currentType !== 'image' && !input) { showError('请输入要编码的文本'); return; }
            if (currentType === 'image' && !imageData) { showError('请先上传图片'); return; }
            outputText.value = encodeText(input, currentType);
            errorBox.classList.remove('show');
            info.textContent = '转换完成: ' + (currentType === 'image' ? '图片已转换为 Base64 格式' : '文本已转换为 ' + (NAMES[currentType]||currentType) + ' 格式');
        } catch(err) { showError('编码时发生错误: ' + err.message); }
    });
    container.querySelector('.ec-decode').addEventListener('click', function(){
        try {
            var input = inputText.value.trim();
            if (!input) { showError(currentType === 'image' ? '请输入要解码的Base64字符串' : '请输入要解码的文本'); return; }
            var out = decodeText(input, currentType);
            errorBox.classList.remove('show');
            if (currentType === 'image') {
                outputText.style.display = 'none';
                clearDecodedImage();
                decodedImage = document.createElement('div');
                decodedImage.className = 'ec-decoded-image';
                decodedImage.innerHTML = '<img src="'+out+'" alt="解码图片">';
                outputText.parentNode.appendChild(decodedImage);
                info.textContent = '转换完成: Base64 已解码为图片';
            } else {
                outputText.style.display = 'block';
                clearDecodedImage();
                outputText.value = out;
                info.textContent = '转换完成: ' + (NAMES[currentType]||currentType) + ' 已解码为原始文本';
            }
        } catch(err) { showError('解码时发生错误: ' + err.message); }
    });
    container.querySelector('.ec-clear').addEventListener('click', function(){
        inputText.value = ''; outputText.value = ''; errorBox.classList.remove('show');
        info.textContent = '请选择编码类型并点击“编码”或“解码”按钮';
        imageData = null; imageInput.value = ''; imagePreview.innerHTML = '';
        outputText.style.display = 'block'; clearDecodedImage();
    });
    container.querySelector('.ec-copy').addEventListener('click', function(){
        var val = outputText.value;
        if (!val.trim()) { showError('没有可复制的内容'); return; }
        var btn = this;
        var done = function(){ btn.innerHTML = '<i class="fas fa-check"></i> 已复制'; setTimeout(function(){ btn.innerHTML = '<i class="far fa-copy"></i> 复制'; }, 2000); };
        if (ctx.clipboard && ctx.clipboard.write) {
            ctx.clipboard.write(val).then(done).catch(function(){ outputText.select(); try{document.execCommand('copy');done();}catch(e){} });
        } else {
            outputText.select(); try{document.execCommand('copy');done();}catch(e){}
        }
    });
    updateUI();
}
window.openEncodingConverter = openEncodingConverter;

/* mlpack entry：加载时仅初始化，不自动弹窗；实际打开由 ui.action 触发 */
function initEncodingConverter(ctx) {
    window.openEncodingConverter = openEncodingConverter;
}
window.initEncodingConverter = initEncodingConverter;
