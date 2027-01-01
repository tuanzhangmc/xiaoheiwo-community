import fs from 'node:fs';
import path from 'node:path';

const site = 'C:/Apache24/htdocs';
const dist = 'C:/Apache24/_site-dist';

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

const files = walk(dist);
let changed = 0;
for (const rel of files) {
  const from = path.join(dist, rel);
  const to = path.join(site, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  const next = fs.readFileSync(from);
  const prev = fs.existsSync(to) ? fs.readFileSync(to) : null;
  if (prev && prev.equals(next)) continue;
  fs.writeFileSync(to, next);
  changed++;
  console.log('updated', rel);
}
console.log('deployed ' + files.length + ' file(s), ' + changed + ' updated');