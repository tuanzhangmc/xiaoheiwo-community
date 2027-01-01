import fs from 'node:fs';
const shared = fs.readFileSync('C:/Apache24/htdocs/_src/src/partials/head-inner.html','utf8');
const src = fs.readFileSync('C:/Apache24/htdocs/index.html','utf8');
const iTitle = src.indexOf('<title');
const pro = src.slice(0, iTitle);
const m = pro.match(/^\uFEFF?<!DOCTYPE html>\r?\n<html[^>]*>\r?\n<head>\r?\n/);
if (!m) { console.log('prefix no match'); process.exit(1); }
const inner = pro.slice(m[0].length);
console.log('prologue identical to partial:', inner === shared);
if (inner !== shared) {
  let i = 0; while (i < Math.min(inner.length, shared.length) && inner[i] === shared[i]) i++;
  console.log('first diff at', i, 'lens', inner.length, shared.length);
  console.log('src:', JSON.stringify(inner.slice(Math.max(0,i-60), i+160)));
  console.log('par:', JSON.stringify(shared.slice(Math.max(0,i-60), i+160)));
}
const iStyle = src.indexOf('<style', iTitle);
const iHeadEnd = src.indexOf('</head>');
const iBody = src.indexOf('<body');
const iBodyGt = src.indexOf('>', iBody);
const iNav = src.indexOf('<nav class="navbar"');
const iNavEnd = src.indexOf('</nav>', iNav) + 6;
const iBodyEnd = src.indexOf('</body>');
console.log('headMeta', JSON.stringify(src.slice(iTitle, iStyle === -1 ? iHeadEnd : iStyle).slice(0,300)));
console.log('styles len', iStyle === -1 ? 0 : iStyle, 'head', JSON.stringify(src.slice(iStyle, iHeadEnd).slice(0,200)));
console.log('bodyOpen', JSON.stringify(src.slice(iBody, iBodyGt+1)));
console.log('preNav', (iNav - iBodyGt - 1), 'navEnd..script', (iNavEnd), 'bodyEnd', iBodyEnd);