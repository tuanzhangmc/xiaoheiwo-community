import fs from 'node:fs';
const p = 'C:/Apache24/htdocs/_src/src/partials/head-shared.html';
const s = fs.readFileSync(p, 'utf8');
const m = s.match(/^\uFEFF?<!DOCTYPE html>\r?\n<html[^>]*>\r?\n<head>\r?\n/);
if (!m) { console.log('NO MATCH', JSON.stringify(s.slice(0,120))); process.exit(1); }
const inner = s.slice(m[0].length);
fs.writeFileSync('C:/Apache24/htdocs/_src/src/partials/head-inner.html', inner);
fs.writeFileSync(p, inner);
console.log('head inner length', inner.length);
console.log('inner starts:', JSON.stringify(inner.slice(0,90)));
console.log('inner ends:', JSON.stringify(inner.slice(-90)));