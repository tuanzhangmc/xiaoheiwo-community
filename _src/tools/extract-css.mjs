import fs from 'node:fs';
import crypto from 'node:crypto';
const files = ['xiaoheiwo/admin.html','xiaoheiwo/chat/index.html','xiaoheiwo/luo-lv2d/pages/live2d-new.html'];
for (const rel of files) {
  const p = 'C:/Apache24/htdocs/' + rel;
  const src = fs.readFileSync(p, 'utf8');
  const re = /[ \t]*<style\b[^>]*>([\s\S]*?)<\/style>[ \t]*\r?\n?/g;
  const parts = [];
  let first = true;
  const out = src.replace(re, (m, body) => {
    parts.push(body.trimEnd());
    if (first) { first = false; return '__STYLE_LINK__\n'; }
    return '';
  });
  const css = parts.join('\n\n');
  const urls = (css.match(/url\(/g) || []).length;
  const kb = Math.round(Buffer.byteLength(css) / 1024);
  if (urls > 0) { console.log(rel, 'SKIP: ' + urls + ' url() refs, inline CSS ' + kb + 'KB'); continue; }
  if (kb < 8) { console.log(rel, 'SKIP: only ' + kb + 'KB'); continue; }
  const hash = crypto.createHash('sha1').update(css).digest('hex').slice(0, 8);
  const dir = p.slice(0, p.lastIndexOf('/'));
  const name = 'styles.' + hash + '.css';
  fs.writeFileSync(dir + '/' + name, css, 'utf8');
  fs.writeFileSync(p, out.replace('__STYLE_LINK__', '<link rel="stylesheet" href="' + name + '">'), 'utf8');
  console.log(rel, 'html ' + Math.round(Buffer.byteLength(src)/1024) + 'KB -> ' + Math.round(Buffer.byteLength(out)/1024) + 'KB, css ' + kb + 'KB (' + name + ')');
}