import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = 'C:/Apache24/htdocs';
const shared = fs.readFileSync('C:/Apache24/htdocs/_src/src/partials/head-inner.html','utf8');
const files = [
  'xiaoheiwo/account.html','xiaoheiwo/admin.html','xiaoheiwo/chatroom/index.html',
  'xiaoheiwo/film/index.html','xiaoheiwo/film/2index.html','xiaoheiwo/film/index-full.html',
  'xiaoheiwo/yaoling/index.html','xiaoheiwo/yaoling/admin.html',
  'xiaoheiwo/music-player/index.html','xiaoheiwo/music-player/admin.html',
  'xiaoheiwo/chat/index.html','xiaoheiwo/chat/embed/index.html','xiaoheiwo/chat/ig-demo.html','xiaoheiwo/chat/sso-callback.html',
  'xiaoheiwo/luo-lv2d/pages/live2d-new.html','xiaoheiwo/luo-lv2d-toy/toy/index.html','xiaoheiwo/luo-lv2d-toy/toy-release/index.html',
  'xiaoheiwo/第三方开发者参考/index.html'
];
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0,6);
console.log('file'.padEnd(42), 'prologue'.padEnd(9), 'nav'.padEnd(5), 'foot'.padEnd(5), 'title@');
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  const iTitle = src.indexOf('<title');
  const pro = src.slice(0, iTitle);
  const m = pro.match(/^\uFEFF?<!DOCTYPE html>\r?\n<html[^>]*>\r?\n<head>\r?\n/);
  const inner = m ? pro.slice(m[0].length) : null;
  const same = inner === shared ? 'same' : (inner ? 'diff:' + sha(inner) + '/' + inner.length : 'nohead');
  const hasNav = src.includes('<nav class="navbar"');
  const hasFoot = src.includes('<footer') || src.includes('<div class="footer"');
  console.log(f.padEnd(42), same.padEnd(9), String(hasNav).padEnd(5), String(hasFoot).padEnd(5), iTitle);
}