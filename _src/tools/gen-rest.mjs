import fs from 'node:fs';
import path from 'node:path';

const root = 'C:/Apache24/htdocs';
const srcRoot = 'C:/Apache24/htdocs/_src/src';

const pages = [
  { name: 'account', file: 'xiaoheiwo/account.html', active: 'account', showLogin: false, showFooter: true, showNav: true, out: 'xiaoheiwo/account' },
  { name: 'film-index', file: 'xiaoheiwo/film/index.html', active: '', showLogin: true, showFooter: true, showNav: true, out: 'xiaoheiwo/film/index' },
  { name: 'film-index-full', file: 'xiaoheiwo/film/index-full.html', active: '', showLogin: true, showFooter: true, showNav: true, out: 'xiaoheiwo/film/index-full' },
  { name: 'chatroom', file: 'xiaoheiwo/chatroom/index.html', active: '', showLogin: true, showFooter: true, showNav: true, out: 'xiaoheiwo/chatroom/index' },
];

function findBlock(src, start, tags) {
  const re = new RegExp('<(/?)(' + tags + ')\\b', 'g');
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(src))) {
    if (m[1] === '') depth++;
    else { depth--; if (depth === 0) return { start, end: src.indexOf('>', m.index) + 1 }; }
  }
  return null;
}

for (const p of pages) {
  const raw = fs.readFileSync(path.join(root, p.file), 'utf8');
  const iTitle = raw.indexOf('<title');
  const iHeadEnd = raw.indexOf('</head>');
  const iBody = raw.indexOf('<body');
  const iBodyGt = raw.indexOf('>', iBody);
  const iBodyEnd = raw.indexOf('</body>');

  const pro = raw.slice(0, iTitle);
  const m = pro.match(/^\uFEFF?<!DOCTYPE html>\r?\n<html[^>]*>\r?\n<head>\r?\n/);
  if (!m) throw new Error('no standard head: ' + p.file);
  const shared = fs.readFileSync(path.join(srcRoot, 'partials/head-inner.html'), 'utf8');
  const inner = pro.slice(m[0].length);
  if (inner !== shared) {
    const a = shared.replace(/\r\n/g, '\n').split('\n'), b = inner.replace(/\r\n/g, '\n').split('\n');
    const extra = b.filter((line) => !a.includes(line));
    if (extra.length) throw new Error('prologue has page-specific lines in ' + p.file + ': ' + JSON.stringify(extra.slice(0, 3)));
  }

  const headBlock = raw.slice(iTitle, iHeadEnd);
  const iStyle = headBlock.indexOf('<style');
  const headMeta = iStyle >= 0 ? headBlock.slice(0, iStyle) : headBlock;
  const headStyles = iStyle >= 0 ? headBlock.slice(iStyle) : '';

  const navIdx = raw.indexOf('<nav class="navbar"');
  const navEnd = navIdx >= 0 ? raw.indexOf('</nav>', navIdx) + 6 : -1;
  const footIdx = Math.min(...[raw.indexOf('<footer', navEnd > 0 ? navEnd : iBodyGt), raw.indexOf('<div class="footer"', navEnd > 0 ? navEnd : iBodyGt)].filter((x) => x >= 0));
  if (!isFinite(footIdx)) throw new Error('no footer: ' + p.file);
  const foot = findBlock(raw, footIdx, 'div|footer');

  const bodyStart = navEnd > 0 ? navEnd : iBodyGt + 1;
  const preNav = navIdx >= 0 ? raw.slice(iBodyGt + 1, navIdx) : '';
  const content = raw.slice(bodyStart, footIdx);
  const tail = raw.slice(foot.end, iBodyEnd);

  const dir = path.join(srcRoot, 'content', p.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'head-meta.html'), headMeta);
  fs.writeFileSync(path.join(dir, 'head-styles.html'), headStyles);
  fs.writeFileSync(path.join(dir, 'body-pre-nav.html'), preNav);
  fs.writeFileSync(path.join(dir, 'body-content.html'), content);
  fs.writeFileSync(path.join(dir, 'body-tail.html'), tail);
  console.log(p.name, 'meta', headMeta.length, 'styles', headStyles.length, 'preNav', preNav.length, 'content', content.length, 'tail', tail.length);

  const outPath = p.out || 'xiaoheiwo/pages/' + p.name;
  const depth = outPath.split('/').length;
  const up = '../'.repeat(depth);
  const pageFile = [
    '---',
    "import Page from '" + up + "layouts/Page.astro';",
    "import headMeta from '" + up + "content/" + p.name + "/head-meta.html?raw';",
    "import headStyles from '" + up + "content/" + p.name + "/head-styles.html?raw';",
    "import preNav from '" + up + "content/" + p.name + "/body-pre-nav.html?raw';",
    "import content from '" + up + "content/" + p.name + "/body-content.html?raw';",
    "import tail from '" + up + "content/" + p.name + "/body-tail.html?raw';",
    '---',
    '<Page',
    '  active="' + p.active + '"',
    '  showLogin={' + p.showLogin + '}',
    '  showFooter={' + p.showFooter + '}',
    '  showNav={' + p.showNav + '}',
    '  headMeta={headMeta}',
    '  headStyles={headStyles}',
    '  preNav={preNav}',
    '  tail={tail}',
    '>',
    '  <Fragment set:html={content} />',
    '</Page>',
    ''
  ].join('\n');
  const full = path.join(srcRoot, 'pages', outPath + '.astro');
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, pageFile);
}