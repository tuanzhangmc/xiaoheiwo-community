import fs from 'node:fs';
for (const f of ['xiaoheiwo/chatroom/index.html','xiaoheiwo/film/index.html']) {
  const s = fs.readFileSync('C:/Apache24/htdocs/' + f, 'utf8');
  console.log('=== ' + f + ' len ' + s.length);
  const re = /<body[^>]*>|<\/head>|<nav class="navbar"|<footer|<div class="footer"/g;
  let m;
  while ((m = re.exec(s))) console.log('  ', m.index, JSON.stringify(m[0].slice(0, 60)));
  console.log('  </body>', s.indexOf('</body>'));
}