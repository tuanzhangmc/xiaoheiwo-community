import fs from 'node:fs';
import path from 'node:path';

const root = 'C:/Apache24/htdocs';
const out = 'C:/Apache24/htdocs/_src/src';
const pages = ['about','xiaoheiwo','characters','story','series','privacy','terms'];

function findFooterBlock(src, from) {
  const cands = [src.indexOf('<footer', from), src.indexOf('<div class="footer"', from)];
  const hits = cands.filter((i) => i >= 0);
  if (!hits.length) return null;
  const start = Math.min(...hits);
  const re = /<(\/?)(div|footer)\b/g;
  re.lastIndex = start;
  let depth = 0;
  let m;
  while ((m = re.exec(src))) {
    if (m[1] === '') depth++;
    else {
      depth--;
      if (depth === 0) {
        const end = src.indexOf('>', m.index) + 1;
        return { start, end };
      }
    }
  }
  return null;
}

function split(src) {
  const iTitle = src.indexOf('<title');
  const iStyle = src.indexOf('<style', iTitle);
  const iHeadEnd = src.indexOf('</head>');
  const iBody = src.indexOf('<body');
  const iBodyGt = src.indexOf('>', iBody);
  const iNav = src.indexOf('<nav class="navbar"');
  const iNavEnd = src.indexOf('</nav>', iNav) + 6;
  const iBodyEnd = src.indexOf('</body>');
  const tailMarker = "window.__lxhScript && window.__lxhScript('/xiaoheiwo/script.js";
  let iTail = src.indexOf(tailMarker, iNavEnd);
  if (iTail < 0) iTail = iBodyEnd;
  else iTail = src.lastIndexOf('<script>', iTail);
  const foot = findFooterBlock(src, iNavEnd);
  const footStart = foot ? foot.start : -1;
  const footEnd = foot ? foot.end : -1;
  const tailStart = footStart >= 0 ? footEnd : iTail;
  const content = footStart >= 0 ? src.slice(iNavEnd, footStart) : src.slice(iNavEnd, tailStart);
  return {
    headPrologue: src.slice(0, iTitle),
    headMeta: src.slice(iTitle, iStyle === -1 ? iHeadEnd : iStyle),
    headRest: src.slice(iStyle === -1 ? iHeadEnd : iStyle, iHeadEnd),
    bodyOpen: src.slice(iBody, iBodyGt + 1),
    preNav: src.slice(iBodyGt + 1, iNav),
    content,
    tail: src.slice(tailStart, iBodyEnd),
  };
}

fs.mkdirSync(path.join(out, 'partials'), { recursive: true });
let prologue = null;
for (const name of pages) {
  const src = fs.readFileSync(path.join(root, 'xiaoheiwo/pages', name + '.html'), 'utf8');
  const p = split(src);
  if (prologue === null) prologue = p.headPrologue;
  else if (prologue !== p.headPrologue) throw new Error('head prologue drifted: ' + name);
  const dir = path.join(out, 'content', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'head-meta.html'), p.headMeta);
  fs.writeFileSync(path.join(dir, 'head-styles.html'), p.headRest);
  fs.writeFileSync(path.join(dir, 'body-pre-nav.html'), p.preNav);
  fs.writeFileSync(path.join(dir, 'body-content.html'), p.content);
  fs.writeFileSync(path.join(dir, 'body-tail.html'), p.tail);
  const pageId = (p.bodyOpen.match(/data-page="([^"]*)"/) || [, name])[1];
  console.log(name, 'id=' + pageId, 'preNav=' + p.preNav.length, 'content=' + p.content.length, 'tail=' + p.tail.length);
}
console.log('done');