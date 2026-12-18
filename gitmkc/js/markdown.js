/* Gitmkc Markdown 渲染器（轻量 GFM 子集，安全转义） */
(function () {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // 行内元素：`code`、**bold**、*italic*、~~del~~、[link](url)、![img](url)、自动链接
  function inline(s) {
    s = esc(s);
    // 代码块优先保护
    let codeSlices = [];
    s = s.replace(/`([^`]+)`/g, function (_, c) {
      codeSlices.push(c);
      return '\u0000' + (codeSlices.length - 1) + '\u0000';
    });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, function (_, alt, url) {
      return '<img src="' + esc(url) + '" alt="' + esc(alt) + '" loading="lazy">';
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, function (_, t, url) {
      return '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + t + '</a>';
    });
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^"'])(https?:\/\/[^\s<]+[^\s<.,;:!"')\]])([.!?]?)(?=\s|$)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>$3');
    s = s.replace(/\u0000(\d+)\u0000/g, function (_, i) {
      return '<code>' + esc(codeSlices[+i]) + '</code>';
    });
    return s;
  }

  // 表格
  function renderTable(rows) {
    let html = '<table>';
    rows.forEach(function (row, i) {
      html += '<tr>';
      row.forEach(function (cell) {
        html += (i === 0 ? '<th>' : '<td>') + inline(cell.trim()) + (i === 0 ? '</th>' : '</td>');
      });
      html += '</tr>';
    });
    return html + '</table>';
  }

  function render(src) {
    src = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
    const lines = src.split('\n');
    const out = [];
    let i = 0;
    let listStack = []; // 类型栈：'ul' | 'ol'
    let inPara = false;
    let inBlockquote = false;
    let paraBuf = [];

    function closePara() {
      if (paraBuf.length) { out.push('<p>' + inline(paraBuf.join('\n')) + '</p>'); paraBuf = []; }
    }
    function closeLists(level) {
      while (listStack.length > level) {
        const t = listStack.pop();
        out.push('</' + t + '>');
      }
    }
    function closeQuote() {
      if (inBlockquote) { out.push('</blockquote>'); inBlockquote = false; }
    }

    while (i < lines.length) {
      const line = lines[i];

      // 围栏代码块
      const fm = line.match(/^```(\S*)\s*$/);
      if (fm) {
        closePara(); closeLists(0); closeQuote();
        const lang = fm[1];
        const buf = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
        const code = esc(buf.join('\n'));
        out.push('<pre class="gmkd-code"><code' + (lang ? ' class="lang-' + esc(lang) + '"' : '') + '>' + code + '</code></pre>');
        i++;
        continue;
      }

      // 表格（连续行含 | 且第二行是分隔线）
      if (line.indexOf('|') > -1 && lines[i + 1] && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].replace(/\|/g, '')) && /^\s*\|[^|]+\|/.test(lines[i + 1])) {
        closePara(); closeLists(0); closeQuote();
        const rows = [];
        const parseRow = function (l) {
          return l.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|');
        };
        rows.push(parseRow(line));
        i += 2;
        while (i < lines.length && lines[i].indexOf('|') > -1) { rows.push(parseRow(lines[i])); i++; }
        out.push(renderTable(rows));
        continue;
      }

      // 标题
      const hm = line.match(/^(#{1,6})\s+(.*)$/);
      if (hm) {
        closePara(); closeLists(0); closeQuote();
        out.push('<h' + hm[1].length + '>' + inline(hm[2]) + '</h' + hm[1].length + '>');
        i++;
        continue;
      }

      // 分隔线
      if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        closePara(); closeLists(0); closeQuote();
        out.push('<hr>');
        i++;
        continue;
      }

      // 引用
      if (/^\s*>\s?/.test(line)) {
        closePara(); closeLists(0);
        if (!inBlockquote) { out.push('<blockquote>'); inBlockquote = true; }
        out.push('<p>' + inline(line.replace(/^\s*>\s?/, '')) + '</p>');
        i++;
        continue;
      }
      closeQuote();

      // 列表
      const ulm = line.match(/^\s*[-*+]\s+(.*)$/);
      const olm = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (ulm || olm) {
        closePara();
        const t = olm ? 'ol' : 'ul';
        const depth = Math.floor((line.match(/^\s*/)[0].length) / 2);
        while (listStack.length < depth) { listStack.push(t); out.push('<' + t + '>'); }
        while (listStack.length > depth) { const x = listStack.pop(); out.push('</' + x + '>'); }
        if (!listStack.length || listStack[listStack.length - 1] !== t) { listStack.push(t); out.push('<' + t + '>'); }
        const content = (ulm ? ulm[1] : olm[1]);
        out.push('<li>' + inline(content) + '</li>');
        i++;
        continue;
      }
      closeLists(0);

      // 空行
      if (!line.trim()) { closePara(); i++; continue; }

      // 普通段落
      paraBuf.push(line);
      i++;
    }
    closePara(); closeLists(0); closeQuote();
    return out.join('\n');
  }

  window.GMK = window.GMK || {};
  window.GMK.md = { render: render, inline: inline, esc: esc };
})();
