import fs from 'node:fs';
import path from 'node:path';

const dir = 'C:/Apache24/htdocs/xiaoheiwo/errors';
const names = ['400','401','403','404','405','408','410','413','414','429','500','501','502','503','504'];

function pick(src, re, label) {
  const m = src.match(re);
  if (!m) throw new Error('missing ' + label);
  return m;
}

function fields(src) {
  const f = {};
  f.code = pick(src, /<title>(\d+)<\/title>/, 'code')[1];
  f.tab = pick(src, /<span class="crumble"><\/span> ([^<]*)<\/div>/, 'tab')[1];
  f.codeEn = pick(src, /<div class="code-en">([\s\S]*?)<\/div>/, 'codeEn')[1];
  f.codeCn = pick(src, /<div class="code-cn">([\s\S]*?)<\/div>/, 'codeCn')[1];
  f.headline = pick(src, /<div class="headline">([\s\S]*?)<\/div>/, 'headline')[1];
  f.subline = pick(src, /<div class="subline">([\s\S]*?)<\/div>/, 'subline')[1];
  f.kaoRow = pick(src, /<div class="kao-row">([\s\S]*?)<\/div>/, 'kaoRow')[1];
  f.reportCode = pick(src, /<li><b>错误代码<\/b>([\s\S]*?)<\/li>/, 'reportCode')[1];
  f.reportCause = pick(src, /<li><b>事故原因<\/b>([\s\S]*?)<\/li>/, 'reportCause')[1];
  f.reportStatus = pick(src, /<li><b>小黑状态<\/b>([\s\S]*?)<\/li>/, 'reportStatus')[1];
  f.reportAction = pick(src, /<li><b>建议操作<\/b>([\s\S]*?)<\/li>/, 'reportAction')[1];
  f.progress = pick(src, /<span class="pct">修复进度<\/span>\s*<div class="track"><div class="fill"><\/div><\/div>\s*<span class="pct">([\s\S]*?)<\/span>/, 'progress')[1];
  f.foot = pick(src, /错误码：0x(\w+) · 小黑窝社区/, 'foot')[1];
  f.jsCode = pick(src, /var CODE = '([^']*)';/, 'jsCode')[1];
  return f;
}

const base = fs.readFileSync(path.join(dir, '404.html'), 'utf8');
const bf = fields(base);

const tokens = [
  ['@@TAB@@', bf.tab],
  ['@@CODE_EN@@', bf.codeEn],
  ['@@CODE_CN@@', bf.codeCn],
  ['@@HEADLINE@@', bf.headline],
  ['@@SUBLINE@@', bf.subline],
  ['@@KAOROW@@', bf.kaoRow],
  ['@@R_CODE@@', bf.reportCode],
  ['@@R_CAUSE@@', bf.reportCause],
  ['@@R_STATUS@@', bf.reportStatus],
  ['@@R_ACTION@@', bf.reportAction],
  ['@@PROGRESS@@', bf.progress],
];

let tpl = base;
for (const [tok, val] of tokens) {
  const i = tpl.indexOf(val);
  if (i < 0) throw new Error('token not found in base: ' + tok);
  tpl = tpl.slice(0, i) + tok + tpl.slice(i + val.length);
}
tpl = tpl.split('<title>' + bf.code + '</title>').join('<title>@@CODE@@</title>');
tpl = tpl.split('data-code="' + bf.code + '">' + bf.code + '<').join('data-code="@@CODE@@">@@CODE@@<');
tpl = tpl.split('错误码：0x' + bf.foot).join('错误码：0x@@FOOT@@');
tpl = tpl.split("var CODE = '" + bf.jsCode + "';").join("var CODE = '@@JSCODE@@';");

fs.mkdirSync('C:/Apache24/htdocs/_src/src/content/errors', { recursive: true });
fs.writeFileSync('C:/Apache24/htdocs/_src/src/content/errors/template.check.html', tpl);

const norm = (s) => s.replace(/\s+/g, '');
for (const n of names) {
  const src = fs.readFileSync(path.join(dir, n + '.html'), 'utf8');
  let f;
  try { f = fields(src); } catch (e) { console.log(n.padEnd(4), 'EXTRACT FAIL', e.message); continue; }
  let out = tpl;
  const map = {
    '@@CODE@@': f.code, '@@CODE_EN@@': f.codeEn, '@@CODE_CN@@': f.codeCn, '@@HEADLINE@@': f.headline,
    '@@SUBLINE@@': f.subline, '@@KAOROW@@': f.kaoRow, '@@R_CODE@@': f.reportCode, '@@R_CAUSE@@': f.reportCause,
    '@@R_STATUS@@': f.reportStatus, '@@R_ACTION@@': f.reportAction, '@@PROGRESS@@': f.progress,
    '@@TAB@@': f.tab, '@@FOOT@@': f.foot, '@@JSCODE@@': f.jsCode,
  };
  for (const k of Object.keys(map)) out = out.split(k).join(map[k]);
  const a = norm(src), b = norm(out);
  if (a === b) { console.log(n.padEnd(4), 'MATCH'); continue; }
  let i = 0; while (i < Math.min(a.length,b.length) && a[i]===b[i]) i++;
  console.log(n.padEnd(4), 'DIFF@' + i, a.length, b.length);
  console.log('   src:', JSON.stringify(a.slice(Math.max(0,i-70), i+130)));
  console.log('   tpl:', JSON.stringify(b.slice(Math.max(0,i-70), i+130)));
}