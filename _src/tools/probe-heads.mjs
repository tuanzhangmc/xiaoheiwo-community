import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = 'C:/Apache24/htdocs';
const shared = fs.readFileSync('C:/Apache24/htdocs/_src/src/partials/head-inner.html','utf8');
const files = ['xiaoheiwo/account.html','xiaoheiwo/admin.html','xiaoheiwo/chatroom/index.html','xiaoheiwo/film/index.html','xiaoheiwo/film/2index.html','xiaoheiwo/film/index-full.html','xiaoheiwo/yaoling/index.html','xiaoheiwo/yaoling/admin.html','xiaoheiwo/music-player/index.html','xiaoheiwo/chat/index.html','xiaoheiwo/chat/embed/index.html','xiaoheiwo/chat/ig-demo.html','xiaoheiwo/chat/sso-callback.html','xiaoheiwo/luo-lv2d/pages/live2d-new.html','xiaoheiwo/luo-lv2d-toy/toy/index.html','xiaoheiwo/luo-lv2d-toy/toy-release/index.html','xiaoheiwo/第三方开发者参考/index.html'];
const shaL = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0,6);
const seen = {};
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  const iTitle = src.indexOf('<title');
  const pro = src.slice(0, iTitle);
  const m = pro.match(/^\uFEFF?<!DOCTYPE html>\r?\n<html[^>]*>\r?\n<head>\r?\n/);
  if (!m) { console.log(f, '-> no standard head'); continue; }
  const inner = pro.slice(m[0].length);
  if (inner === shared) continue;
  const h = shaL(inner);
  if (seen[h]) { console.log(f, '-> same as', seen[h]); continue; }
  seen[h] = f;
  const a = shared.split(/\r?\n/), b = inner.split(/\r?\n/);
  let diff = 0, first = null;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) { diff++; if (!first) first = { i, a: a[i], b: b[i] }; }
  }
  console.log('\n=== ' + f + ' (hash ' + h + ') lines ' + b.length + ' vs ' + a.length + ', ' + diff + ' differing lines');
  if (first) {
    console.log('  first diff at line ' + first.i);
    console.log('   shared: ' + JSON.stringify((first.a || '').slice(0, 160)));
    console.log('   page  : ' + JSON.stringify((first.b || '').slice(0, 160)));
  }
}