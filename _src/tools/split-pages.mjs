
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = 'C:/Apache24/htdocs';
const files = [
  'xiaoheiwo/pages/about.html',
  'xiaoheiwo/pages/xiaoheiwo.html',
  'xiaoheiwo/pages/characters.html',
  'xiaoheiwo/pages/story.html',
  'xiaoheiwo/pages/series.html',
  'xiaoheiwo/pages/privacy.html',
  'xiaoheiwo/pages/terms.html',
];

const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 8);

function split(src) {
  const r = {};
  const iTitle = src.indexOf('<title');
  const iStyle = src.indexOf('<style', iTitle);
  const iHeadEnd = src.indexOf('</head>');
  const iBody = src.indexOf('<body');
  const iBodyGt = src.indexOf('>', iBody);
  const iNav = src.indexOf('<nav class="navbar"');
  const iNavEnd = src.indexOf('</nav>');
  const iFoot = src.indexOf('<footer');
  const iFootEnd = src.indexOf('</footer>');
  const iBodyEnd = src.indexOf('</body>');
  r.headPrologue = src.slice(0, iTitle);
  r.headMeta = src.slice(iTitle, iStyle === -1 ? iHeadEnd : iStyle);
  r.headRest = src.slice(iStyle === -1 ? iHeadEnd : iStyle, iHeadEnd);
  r.bodyOpen = src.slice(iBody, iBodyGt + 1);
  r.preNav = src.slice(iBodyGt + 1, iNav);
  r.nav = src.slice(iNav, iNavEnd + 6);
  r.content = src.slice(iNavEnd + 6, iFoot);
  r.footer = src.slice(iFoot, iFootEnd + 9);
  r.tail = src.slice(iFootEnd + 9, iBodyEnd);
  return r;
}

const keys = ['headPrologue','headMeta','headRest','bodyOpen','preNav','nav','content','footer','tail'];
const table = {};
for (const f of files) {
  const s = fs.readFileSync(path.join(root, f), 'utf8');
  const parts = split(s);
  const name = path.basename(f, '.html');
  const row = {};
  for (const k of keys) row[k] = parts[k].length + ':' + sha(parts[k]);
  table[name] = row;
}
console.log('slice'.padEnd(14) + files.map(f => path.basename(f,'.html').padEnd(12)).join(''));
for (const k of keys) {
  console.log(k.padEnd(14) + files.map(f => table[path.basename(f,'.html')][k].padEnd(12)).join(''));
}
// dump nav diff
const navs = files.map(f => split(fs.readFileSync(path.join(root,f),'utf8')).nav.replace(/\s+/g,' ').trim());
const allSameNav = navs.every(n => n === navs[0]);
console.log('\nnav identical across pages:', allSameNav);
if (!allSameNav) {
  navs.forEach((n,i)=>{ if(n!==navs[0]) console.log('DIFF', files[i], '\n', n.slice(0,600)); });
}
