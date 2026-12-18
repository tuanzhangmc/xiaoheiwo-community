const d = require('/var/www/xiaoheiwo/htdocs/gitmkc-data/sessions.json');
for (const k in d) {
  const s = d[k] || {};
  console.log(k, '|', s.user && s.user.login, '|', s.expires);
}
