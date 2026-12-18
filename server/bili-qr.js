/* B站扫码登录二维码生成（字节模式 / 纠错级别 M / 版本 1-10，输出 SVG）
   自带实现，无外部依赖；源自 BiliTerminal 的二维码模块。 */
'use strict';

const QR_EC = {
  1: [26, 10, 1, 16, 0, 0], 2: [44, 16, 1, 28, 0, 0], 3: [70, 26, 1, 44, 0, 0], 4: [100, 18, 2, 32, 0, 0],
  5: [134, 24, 2, 43, 0, 0], 6: [172, 16, 4, 27, 0, 0], 7: [196, 18, 4, 31, 0, 0], 8: [242, 22, 2, 38, 2, 39],
  9: [292, 22, 3, 36, 2, 37], 10: [346, 26, 4, 43, 1, 44]
};
const QR_ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
};
const GF_EXP = new Array(512), GF_LOG = new Array(256);
(function () {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x; GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
function gfMul(a, b) { if (!a || !b) return 0; return GF_EXP[GF_LOG[a] + GF_LOG[b]]; }
function rsPoly(n) {
  let p = [1];
  for (let i = 0; i < n; i++) {
    const np = new Array(p.length + 1).fill(0);
    for (let j = 0; j < p.length; j++) { np[j] ^= gfMul(p[j], 1); np[j + 1] ^= gfMul(p[j], GF_EXP[i]); }
    p = np;
  }
  return p;
}
function rsEncode(data, ecLen) {
  const gen = rsPoly(ecLen), res = new Array(data.length + ecLen).fill(0);
  data.forEach((v, i) => res[i] = v);
  for (let i = 0; i < data.length; i++) {
    const f = res[i]; if (!f) continue;
    for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], f);
  }
  return res.slice(data.length);
}
function pickVersion(len) {
  for (let v = 1; v <= 10; v++) {
    const c = QR_EC[v], total = c[2] * c[3] + c[4] * c[5];
    const capBits = total * 8;
    const cciLen = v < 10 ? 8 : 16;
    if (4 + cciLen + len * 8 <= capBits) return v;
  }
  return 0;
}
function qrMatrix(text) {
  const bytes = Buffer.from(text, 'utf8');
  const v = pickVersion(bytes.length);
  if (!v) throw new Error('内容过长');
  const cfg = QR_EC[v], ecLen = cfg[1];
  const dataTotal = cfg[2] * cfg[3] + cfg[4] * cfg[5];
  const cciLen = v < 10 ? 8 : 16;
  const bits = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(4, 4); push(bytes.length, cciLen);
  bytes.forEach(b => push(b, 8));
  const capBits = dataTotal * 8;
  for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }
  const pad = [0xEC, 0x11];
  let pi = 0;
  while (dataBytes.length < dataTotal) dataBytes.push(pad[pi++ % 2]);
  const blocks = [], ecBlocks = [];
  let off = 0;
  for (let i = 0; i < cfg[2]; i++) { blocks.push(dataBytes.slice(off, off + cfg[3])); off += cfg[3]; }
  for (let i = 0; i < cfg[4]; i++) { blocks.push(dataBytes.slice(off, off + cfg[5])); off += cfg[5]; }
  blocks.forEach(b => ecBlocks.push(rsEncode(b, ecLen)));
  const final = [];
  const maxData = Math.max(cfg[3], cfg[5]);
  for (let i = 0; i < maxData; i++) blocks.forEach(b => { if (i < b.length) final.push(b[i]); });
  for (let i = 0; i < ecLen; i++) ecBlocks.forEach(b => final.push(b[i]));
  const N = v * 4 + 17, m = [];
  for (let i = 0; i < N; i++) m.push(new Array(N).fill(null));
  const set = (r, c, val) => { if (r >= 0 && r < N && c >= 0 && c < N) m[r][c] = val; };
  const finder = (r, c) => {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || rr >= N || cc < 0 || cc >= N) continue;
      const inRing = (dr >= 0 && dr <= 6 && (dc === 0 || dc === 6)) || (dc >= 0 && dc <= 6 && (dr === 0 || dr === 6)) ||
        (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
      set(rr, cc, inRing ? 1 : 0);
    }
  };
  finder(0, 0); finder(0, N - 7); finder(N - 7, 0);
  for (let i = 8; i < N - 8; i++) { const bit = (i % 2 === 0) ? 1 : 0; set(6, i, bit); set(i, 6, bit); }
  const al = QR_ALIGN[v];
  al.forEach(r => al.forEach(c => {
    if ((r < 8 && c < 8) || (r < 8 && c > N - 9) || (r > N - 9 && c < 8)) return;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
      const val = (Math.max(Math.abs(dr), Math.abs(dc)) !== 1) ? 1 : 0;
      set(r + dr, c + dc, val);
    }
  }));
  set(N - 8, 8, 1);
  for (let i = 0; i < 9; i++) { if (m[8][i] === null) set(8, i, 0); if (m[i][8] === null) set(i, 8, 0); }
  for (let i = 0; i < 8; i++) { if (m[8][N - 1 - i] === null) set(8, N - 1 - i, 0); if (m[N - 1 - i][8] === null) set(N - 1 - i, 8, 0); }
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ (((rem >>> 11) * 0x1F25) & 0xFFFFF);
    const vb = (v << 12) | (rem & 0xFFF);
    for (let i = 0; i < 18; i++) {
      const bit = (vb >> i) & 1;
      const r = Math.floor(i / 3), c = i % 3;
      set(r, N - 11 + c, bit); set(N - 11 + c, r, bit);
    }
  }
  let bi = 0;
  for (let right = N - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < N; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? N - 1 - vert : vert;
        if (m[r][c] !== null) continue;
        let bit = 0;
        if (bi < final.length * 8) { bit = (final[bi >> 3] >> (7 - (bi & 7))) & 1; bi++; }
        set(r, c, bit);
      }
    }
  }
  const masks = [
    (r, c) => (r + c) % 2 === 0, (r, c) => r % 2 === 0, (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => (r * c) % 2 + (r * c) % 3 === 0, (r, c) => ((r * c) % 2 + (r * c) % 3) % 2 === 0,
    (r, c) => ((r + c) % 2 + (r * c) % 3) % 2 === 0
  ];
  const apply = (fn) => {
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (m[r][c] === null) continue;
      const isFunc = (r < 9 && c < 9) || (r < 9 && c >= N - 8) || (r >= N - 8 && c < 9) || r === 6 || c === 6;
      let inAlign = false;
      al.forEach(ar => al.forEach(ac => {
        if ((ar < 8 && ac < 8) || (ar < 8 && ac > N - 9) || (ar > N - 9 && ac < 8)) return;
        if (r >= ar - 2 && r <= ar + 2 && c >= ac - 2 && c <= ac + 2) inAlign = true;
      }));
      if (v >= 7 && ((r < 6 && c >= N - 11) || (c < 6 && r >= N - 11))) inAlign = true;
      if (!isFunc && !inAlign && fn(r, c)) m[r][c] ^= 1;
    }
  };
  const penalty = (mm) => {
    let p = 0;
    const NN = mm.length;
    for (let r = 0; r < NN; r++) {
      let run = 1, pr = -1;
      for (let c = 0; c < NN; c++) { if (mm[r][c] === pr) run++; else { if (run >= 5) p += 3 + (run - 5); run = 1; } pr = mm[r][c]; }
      if (run >= 5) p += 3 + (run - 5);
    }
    for (let c = 0; c < NN; c++) {
      let run = 1, pr = -1;
      for (let r = 0; r < NN; r++) { if (mm[r][c] === pr) run++; else { if (run >= 5) p += 3 + (run - 5); run = 1; } pr = mm[r][c]; }
      if (run >= 5) p += 3 + (run - 5);
    }
    for (let r = 0; r < NN - 1; r++) for (let c = 0; c < NN - 1; c++) {
      const s = mm[r][c] + mm[r][c + 1] + mm[r + 1][c] + mm[r + 1][c + 1];
      if (s === 0 || s === 4) p += 3;
    }
    let dark = 0;
    mm.forEach(row => row.forEach(x => { if (x) dark++; }));
    p += Math.floor(Math.abs(dark * 100 / (NN * NN) - 50) / 5) * 10;
    return p;
  };
  let best = null, bestP = 1e9, bestI = 0;
  for (let i = 0; i < 8; i++) {
    const copy = m.map(r => r.slice());
    apply(masks[i]);
    const p = penalty(m);
    if (p < bestP) { bestP = p; best = m.map(r => r.slice()); bestI = i; }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) m[r][c] = copy[r][c];
  }
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) m[r][c] = best[r][c];
  const fmtBits = (ec, mi) => {
    const d = (ec << 3) | mi;
    let rem = d;
    for (let i = 0; i < 10; i++) {
      rem <<= 1;
      if (rem & 0x400) rem ^= 0x537;
      rem &= 0x3FF;
    }
    return ((d << 10) | rem) ^ 0x5412;
  };
  const fmt = fmtBits(0, bestI);
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> i) & 1;
    if (i <= 5) set(i, 8, bit);
    else if (i === 6) set(7, 8, bit);
    else if (i === 7) set(8, 8, bit);
    else if (i === 8) set(8, 7, bit);
    else set(8, 14 - i, bit);
    if (i < 8) set(8, N - 1 - i, bit);
    else set(N - 15 + i, 8, bit);
  }
  return { m, N };
}

function qrSvg(text) {
  const { m, N } = qrMatrix(text);
  const q = 4, size = (N + q * 2) * 8;
  let rects = '';
  for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    if (m[r][c]) rects += '<rect x="' + ((c + q) * 8) + '" y="' + ((r + q) * 8) + '" width="8" height="8"/>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
    '<rect width="100%" height="100%" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
}

module.exports = { qrSvg };
