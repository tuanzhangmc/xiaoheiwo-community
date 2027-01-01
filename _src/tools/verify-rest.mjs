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
  for (const marker of ['<nav class="navbar"', '<footer class="footer"', '<footer>', '<footer ', '<div class="footer"']) {
    let i = s.indexOf(marker);
    while (i >= 0) {
      const b = findBlock(s, i);
      if (!b) break;
      const ls = s.lastIndexOf('\n', i) + 1;
      s = s.slice(0, ls) + s.slice(b.end);
      i = s.indexOf(marker);
    }
  }
  return s.replace(/\s+/g, '');
}
const pairs = [
  ['xiaoheiwo/account.html'],
  ['xiaoheiwo/film/index.html'],
  ['xiaoheiwo/film/index-full.html'],
  ['xiaoheiwo/chatroom/index.html'],
];
for (const [rel] of pairs) {
  const a = strip(fs.readFileSync('C:/Apache24/htdocs/' + rel, 'utf8'));
  const b = strip(fs.readFileSync('C:/Apache24/_site-dist/' + rel, 'utf8'));
  if (a === b) { console.log(rel.padEnd(34), 'MATCH'); continue; }
  let i = 0; while (i < Math.min(a.length,b.length) && a[i]===b[i]) i++;
  console.log(rel.padEnd(34), 'DIFF@' + i, a.length, b.length);
  console.log('   src:', JSON.stringify(a.slice(Math.max(0,i-70), i+140)));
  console.log('   out:', JSON.stringify(b.slice(Math.max(0,i-70), i+140)));
}