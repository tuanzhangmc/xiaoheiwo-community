import fs from 'node:fs';

function findBlock(src, start) {
  const re = /<(\/?)(div|footer|nav)\b/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(src))) {
    if (m[1] === '') depth++;
    else { depth--; if (depth === 0) return { start, end: src.indexOf('>', m.index) + 1 }; }
  }
  return null;
}

function strip(html) {
  let s = html;
  for (const marker of ['<nav class="navbar"', '<footer class="footer"']) {
    let i = s.indexOf(marker);
    while (i >= 0) {
      const b = findBlock(s, i);
      if (!b) break;
      const indentStart = s.lastIndexOf('\n', i) + 1;
      s = s.slice(0, indentStart) + s.slice(b.end);
      i = s.indexOf(marker);
    }
  }
  let j = s.indexOf('<div class="footer"');
  while (j >= 0) {
    const b = findBlock(s, j);
    if (!b) break;
    const indentStart = s.lastIndexOf('\n', j) + 1;
    s = s.slice(0, indentStart) + s.slice(b.end);
    j = s.indexOf('<div class="footer"');
  }
  return s.replace(/\s+/g, '');
}

const pages = ['about','characters','privacy','series','story','terms','xiaoheiwo'];
for (const n of pages) {
  const a = strip(fs.readFileSync('C:/Apache24/htdocs/xiaoheiwo/pages/' + n + '.html','utf8'));
  const b = strip(fs.readFileSync('C:/Apache24/_site-dist/xiaoheiwo/pages/' + n + '.html','utf8'));
  if (a === b) { console.log(n.padEnd(11), 'MATCH'); continue; }
  let i = 0; while (i < Math.min(a.length,b.length) && a[i]===b[i]) i++;
  console.log(n.padEnd(11), 'DIFF@' + i, 'len', a.length, b.length);
  console.log('   src:', JSON.stringify(a.slice(Math.max(0,i-50), i+150)));
  console.log('   out:', JSON.stringify(b.slice(Math.max(0,i-50), i+150)));
}
const rootA = strip(fs.readFileSync('C:/Apache24/htdocs/index.html','utf8'));
const rootB = strip(fs.readFileSync('C:/Apache24/_site-dist/index.html','utf8'));
if (rootA === rootB) console.log('index      MATCH');
else {
  let i = 0; while (i < Math.min(rootA.length, rootB.length) && rootA[i] === rootB[i]) i++;
  console.log('index      DIFF@' + i, rootA.length, rootB.length);
  console.log('   src:', JSON.stringify(rootA.slice(Math.max(0,i-60), i+160)));
  console.log('   out:', JSON.stringify(rootB.slice(Math.max(0,i-60), i+160)));
}