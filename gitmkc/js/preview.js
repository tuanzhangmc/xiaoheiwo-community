/* Gitmkc 创作平台 · 作品预览沙箱
   复用 .ctpark/.mlpack 声明式插件机制（声明式清单 + 受控 ctx API） */
(function () {
  GMK.Preview = {
    // 沙箱内可用的 ctx 基础能力（预览版，权限从宽）
    ctxBridge: `(function(){
      window.__gCtx = function(plugin){
        var api = {
          plugin: plugin,
          showToast: function(msg, type){
            var d=document.createElement('div');
            d.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999;padding:9px 20px;border-radius:10px;font:600 13px/1.6 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#fff;background:'+(type==='error'?'#ef4444':'#10b981')+';box-shadow:0 6px 18px rgba(16,185,129,.35);max-width:80%;';
            d.textContent=msg;document.body.appendChild(d);
            setTimeout(function(){d.style.transition='opacity .3s';d.style.opacity='0';setTimeout(function(){d.remove()},320);},2200);
          },
          showModal: function(opts){
            var o=opts||{};
            var mask=document.createElement('div');
            mask.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:99990;display:flex;align-items:center;justify-content:center;';
            var box=document.createElement('div');
            box.style.cssText='background:#fff;color:#222;border-radius:12px;max-width:90%;max-height:85%;overflow:auto;padding:0;box-shadow:0 12px 40px rgba(0,0,0,.4);';
            box.innerHTML='<div style="padding:12px 18px;border-bottom:1px solid #eee;font-weight:600;font-size:14px;">'+((o.title||'提示'))+'</div><div style="padding:16px 18px;font-size:13.5px;line-height:1.7;">'+((o.html||o.content||''))+'</div><div style="padding:10px 18px;text-align:right;border-top:1px solid #eee;"><button style="padding:6px 16px;border:none;border-radius:8px;background:#10b981;color:#fff;font-size:13px;cursor:pointer;">关闭</button></div>';
            box.querySelector('button').onclick=function(){mask.remove();if(o.onClose)o.onClose();};
            mask.onclick=function(e){if(e.target===mask){mask.remove();if(o.onClose)o.onClose();}};
            mask.appendChild(box);document.body.appendChild(mask);
          },
          closeModal: function(){var m=document.querySelector('div[style*="99990"]');if(m)m.remove();}
        };
        return api;
      };
    })();`,

    // 运行插件类作品（.ctpark/.mlpack JSON 清单）
    runPlugin(work, frame, typeEl) {
      fetch(GMK.API + '/works/file/' + work.id)
        .then(r => r.text())
        .then(txt => {
          let cfg = null;
          try { cfg = JSON.parse(txt); } catch (e) {}
          if (!cfg || typeof cfg !== 'object' || !cfg.id) {
            typeEl.textContent = '无法解析插件清单';
            frame.srcdoc = '<body style="background:#15171c;color:#9aa0ab;font-family:sans-serif;display:flex;align-items:center;justify-content:center;">清单格式无法解析</body>';
            return;
          }
          typeEl.textContent = (cfg.name || work.title) + ' · 插件预览';
          let body = '';
          if (cfg.html) body += cfg.html;
          if (cfg.ui && cfg.ui.mount === 'modal' && cfg.html) {
            body += '<button id="__gOpen" style="position:fixed;right:16px;bottom:16px;z-index:9999;padding:10px 18px;border:none;border-radius:999px;background:#10b981;color:#fff;font-size:14px;cursor:pointer;box-shadow:0 6px 18px rgba(16,185,129,.4);">' + (cfg.ui.label || '打开') + '</button>';
          }
          let script = this.ctxBridge + '\n';
          if (cfg.js) script += cfg.js + '\n';
          if (cfg.ui) {
            const actionName = cfg.ui.action || '';
            script += '\n(function(){try{var fn=window[' + JSON.stringify(actionName) + '];var b=document.getElementById("__gOpen");if(b&&fn){b.onclick=function(){fn(window.__gCtx(' + JSON.stringify({ id: cfg.id, name: cfg.name, version: cfg.version }) + '));};}else if(fn){fn(window.__gCtx(' + JSON.stringify({ id: cfg.id, name: cfg.name, version: cfg.version }) + '));}}catch(e){console.error(e);}})();\n';
          }
          const html = '<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;' + (cfg.css || '') + '}</style></head><body>' + body + '<script>' + script.replace(/<\/script>/g, '<\\/script>') + '<\/script></body></html>';
          frame.srcdoc = html;
        })
        .catch(() => {
          typeEl.textContent = '加载失败';
          frame.srcdoc = '<body style="background:#15171c;color:#9aa0ab;font-family:sans-serif;display:flex;align-items:center;justify-content:center;">预览加载失败</body>';
        });
    },

    // 运行 zip 作品（Toy 型：内含 index.html）
    runZip(work, frame, typeEl) {
      typeEl.textContent = 'HTML 作品 · 解压预览';
      fetch(GMK.API + '/works/file/' + work.id)
        .then(r => r.arrayBuffer())
        .then(buf => {
          const files = fflate.unzipSync(new Uint8Array(buf));
          let idx = files['index.html'];
          if (!idx) {
            // 找任意 html
            const key = Object.keys(files).find(k => k.endsWith('.html') && !k.startsWith('_'));
            idx = files[key];
          }
          if (!idx) throw new Error('压缩包内没有 index.html');
          let html = new TextDecoder().decode(idx);
          // 相对资源改写为 blob：简单场景直接内联引用原文件名走 base 标签不适用，这里做常用替换
          const base = 'data:';
          html = html.replace(/<base\b[^>]*>/i, '<base href="' + base + '">');
          // 内联外部样式/脚本（仅相对路径引用）
          html = html.replace(/(<(?:link|script)\b[^>]*)(src|href)=(["'])([^"'#]+)\.(css|js)\3/gi, (m, pre, attr, q, path, ext) => {
            const f = files[path + '.' + ext];
            if (!f) return m;
            const content = new TextDecoder().decode(f);
            if (ext === 'css') return '<style>' + content + '</style>';
            return '<script>' + content.replace(/<\/script>/g, '<\\/script>') + '<\/script>';
          });
          frame.srcdoc = html;
        })
        .catch(e => {
          typeEl.textContent = '解压失败';
          frame.srcdoc = '<body style="background:#15171c;color:#9aa0ab;font-family:sans-serif;display:flex;align-items:center;justify-content:center;">预览失败：' + GMK.esc(e.message) + '</body>';
        });
    },

    run(work, frame, typeEl) {
      if (!frame || !typeEl) return;
      if (work.type === 'plugin' || work.type === 'miniprogram') {
        this.runPlugin(work, frame, typeEl);
      } else {
        this.runZip(work, frame, typeEl);
      }
    }
  };
})();
