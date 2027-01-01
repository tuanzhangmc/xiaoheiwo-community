import fs from 'node:fs';
const root = 'C:/Apache24/htdocs/';
for (const f of ['xiaoheiwo/account.html','xiaoheiwo/film/index.html','xiaoheiwo/film/index-full.html','xiaoheiwo/chatroom/index.html','xiaoheiwo/film/2index.html']) {
  const s = fs.readFileSync(root + f, 'utf8');
  const i = s.indexOf('<nav class="navbar"');
  console.log('=== ' + f);
  if (i < 0) { console.log('  no nav'); }
  else {
    const j = s.indexOf('</nav>', i) + 6;
    console.log(s.slice(i, j).replace(/\s+/g, ' ').replace(/\/>/g, '/>').slice(0, 700));
  }
  const k = s.indexOf('<footer');
  const k2 = s.indexOf('<div class="footer"');
  console.log('  footer at:', k, 'div.footer at:', k2, 'body:', (s.match(/<body[^>]*>/) || [''])[0]);
  const marker = "window.__lxhScript && window.__lxhScript('/xiaoheiwo/script.js";
  console.log('  script.js marker at:', s.indexOf(marker), 'len', s.length);
}