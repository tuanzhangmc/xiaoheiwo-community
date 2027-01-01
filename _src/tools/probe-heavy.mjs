import fs from 'node:fs';
import path from 'node:path';
const root = 'C:/Apache24/htdocs/';
const files = ['xiaoheiwo/chat/index.html','xiaoheiwo/chat/embed/index.html','xiaoheiwo/music-player/index.html','xiaoheiwo/account.html','xiaoheiwo/admin.html','xiaoheiwo/luo-lv2d/pages/live2d-new.html','xiaoheiwo/yaoling/index.html'];
for (const f of files) {
  const s = fs.readFileSync(root + f, 'utf8');
  const bytes = Buffer.byteLength(s);
  let inlineJs = 0, inlineCount = 0;
  const ext = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(s))) {
    const attrs = m[1] || '';
    const src = (attrs.match(/src="([^"]+)"/) || [])[1];
    if (src) ext.push(src.replace(/\?.*$/, ''));
    else { inlineJs += Buffer.byteLength(m[2]); inlineCount++; }
  }
  let inlineCss = 0;
  const rc = /<style\b[^>]*>([\s\S]*?)<\/style>/g;
  while ((m = rc.exec(s))) inlineCss += Buffer.byteLength(m[1]);
  const fetches = (s.match(/fetch\(/g) || []).length;
  const ws = (s.match(/new WebSocket/g) || []).length;
  console.log(f);
  console.log('  total ' + Math.round(bytes/1024) + 'KB | inline JS ' + Math.round(inlineJs/1024) + 'KB (' + inlineCount + ' blocks) | inline CSS ' + Math.round(inlineCss/1024) + 'KB | external scripts ' + ext.length + ' | fetch ' + fetches + ' | ws ' + ws);
  console.log('  ext: ' + ext.slice(0, 12).join(', '));
}