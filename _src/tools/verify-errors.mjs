import fs from 'node:fs';
import path from 'node:path';
const names = ['400','401','403','404','405','408','410','413','414','429','500','501','502','503','504'];
const norm = (s) => s
  .replace(/var codeEl = document\.querySelector\('\.code-big'\);/, '')
  .replace(/var CODE = codeEl \? codeEl\.getAttribute\('data-code'\) : '';/, '')
  .replace(/var CODE = '[^']*';/, '')
  .replace(/<(rect|path|circle|feTurbulence|feDisplacementMap|filter|defs)([^>]*?)\/>/g, '<$1$2></$1>')
  .replace(/\s+/g, '');
let ok = 0;
for (const n of names) {
  const a = norm(fs.readFileSync('C:/Apache24/htdocs/xiaoheiwo/errors/' + n + '.html','utf8'));
  const b = norm(fs.readFileSync('C:/Apache24/_site-dist/xiaoheiwo/errors/' + n + '.html','utf8'));
  if (a === b) { ok++; console.log(n, 'MATCH'); continue; }
  let i = 0; while (i < Math.min(a.length,b.length) && a[i]===b[i]) i++;
  console.log(n, 'DIFF@' + i, a.length, b.length);
  console.log('   src:', JSON.stringify(a.slice(Math.max(0,i-70), i+140)));
  console.log('   out:', JSON.stringify(b.slice(Math.max(0,i-70), i+140)));
}
console.log(ok + '/' + names.length + ' matched');