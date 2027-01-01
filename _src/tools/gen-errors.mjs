import fs from 'node:fs';
import path from 'node:path';

const dir = 'C:/Apache24/htdocs/xiaoheiwo/errors';
const names = ['400','401','403','404','405','408','410','413','414','429','500','501','502','503','504'];

function pick(src, re, label) {
  const m = src.match(re);
  if (!m) throw new Error('missing ' + label);
  return m[1];
}

function fields(src) {
  return {
    code: pick(src, /<title>(\d+)<\/title>/, 'code'),
    tab: pick(src, /<span class="crumble"><\/span> ([^<]*)<\/div>/, 'tab'),
    codeEn: pick(src, /<div class="code-en">([\s\S]*?)<\/div>/, 'codeEn'),
    codeCn: pick(src, /<div class="code-cn">([\s\S]*?)<\/div>/, 'codeCn'),
    headline: pick(src, /<div class="headline">([\s\S]*?)<\/div>/, 'headline'),
    subline: pick(src, /<div class="subline">([\s\S]*?)<\/div>/, 'subline'),
    kaoRow: pick(src, /<div class="kao-row">([\s\S]*?)<\/div>/, 'kaoRow'),
    reportCode: pick(src, /<li><b>错误代码<\/b>([\s\S]*?)<\/li>/, 'reportCode'),
    reportCause: pick(src, /<li><b>事故原因<\/b>([\s\S]*?)<\/li>/, 'reportCause'),
    reportStatus: pick(src, /<li><b>小黑状态<\/b>([\s\S]*?)<\/li>/, 'reportStatus'),
    reportAction: pick(src, /<li><b>建议操作<\/b>([\s\S]*?)<\/li>/, 'reportAction'),
    progress: pick(src, /<div class="track"><div class="fill"><\/div><\/div>\s*<span class="pct">([\s\S]*?)<\/span>/, 'progress'),
    foot: pick(src, /错误码：0x(\w+) · 小黑窝社区/, 'foot'),
    jsCode: pick(src, /var CODE = '([^']*)';/, 'jsCode'),
  };
}

const all = {};
for (const n of names) {
  const f = fields(fs.readFileSync(path.join(dir, n + '.html'), 'utf8'));
  if (f.jsCode !== f.code) throw new Error('js code mismatch ' + n);
  delete f.jsCode;
  all[n] = f;
}
fs.writeFileSync('C:/Apache24/htdocs/_src/src/content/errors.json', JSON.stringify(all, null, 2) + '\n');

const outDir = 'C:/Apache24/htdocs/_src/src/pages/xiaoheiwo/errors';
fs.mkdirSync(outDir, { recursive: true });
for (const n of names) {
  const page = [
    '---',
    "import ErrorPage from '../../../components/ErrorPage.astro';",
    "import errors from '../../../content/errors.json';",
    '',
    "const e = (errors as Record<string, any>)['" + n + "'];",
    '---',
    '<ErrorPage {...e} />',
    ''
  ].join('\n');
  fs.writeFileSync(path.join(outDir, n + '.astro'), page);
}
console.log('generated', names.length, 'error pages');