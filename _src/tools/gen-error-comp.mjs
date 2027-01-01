import fs from 'node:fs';

let tpl = fs.readFileSync('C:/Apache24/htdocs/_src/src/content/errors/template.check.html', 'utf8');
tpl = tpl.replace('data-code="@@CODE@@"', 'data-code={code}');
tpl = tpl.replace('<script>', '<script is:inline>');
tpl = tpl.split("  var CODE = '@@JSCODE@@';").join("  var codeEl = document.querySelector('.code-big');\n  var CODE = codeEl ? codeEl.getAttribute('data-code') : '';");
const map = {
  '@@CODE@@': '{code}',
  '@@TAB@@': '{tab}',
  '@@CODE_EN@@': '{codeEn}',
  '@@CODE_CN@@': '{codeCn}',
  '@@HEADLINE@@': '<Fragment set:html={headline} />',
  '@@SUBLINE@@': '<Fragment set:html={subline} />',
  '@@KAOROW@@': '<Fragment set:html={kaoRow} />',
  '@@R_CODE@@': '<Fragment set:html={reportCode} />',
  '@@R_CAUSE@@': '<Fragment set:html={reportCause} />',
  '@@R_STATUS@@': '<Fragment set:html={reportStatus} />',
  '@@R_ACTION@@': '<Fragment set:html={reportAction} />',
  '@@PROGRESS@@': '{progress}',
  '@@FOOT@@': '{foot}',
};
for (const k of Object.keys(map)) tpl = tpl.split(k).join(map[k]);
if (tpl.includes('@@')) { console.log('LEFTOVER TOKEN'); const i = tpl.indexOf('@@'); console.log(tpl.slice(i - 80, i + 80)); process.exit(1); }
const front = '---\n' + [
  'interface Props {',
  '  code: string;',
  '  tab: string;',
  '  codeEn: string;',
  '  codeCn: string;',
  '  headline: string;',
  '  subline: string;',
  '  kaoRow: string;',
  '  reportCode: string;',
  '  reportCause: string;',
  '  reportStatus: string;',
  '  reportAction: string;',
  '  progress: string;',
  '  foot: string;',
  '}',
  '',
  'const { code, tab, codeEn, codeCn, headline, subline, kaoRow, reportCode, reportCause, reportStatus, reportAction, progress, foot } = Astro.props;',
  '---',
  ''
].join('\n');
fs.mkdirSync('C:/Apache24/htdocs/_src/src/components', { recursive: true });
fs.writeFileSync('C:/Apache24/htdocs/_src/src/components/ErrorPage.astro', front + tpl);
console.log('ErrorPage.astro written', (front + tpl).length);