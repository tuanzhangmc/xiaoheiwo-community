# -*- coding: utf-8 -*-
# 用 python 将 htdocs tar 分割成 200MB 块
import os

src = r'C:\Apache24\xiaoheiwo-htdocs.tar'
outdir = r'C:\Apache24\chunks'

if not os.path.exists(src):
    print('SRC_MISSING')
    raise SystemExit(1)

os.makedirs(outdir, exist_ok=True)
for f in os.listdir(outdir):
    os.remove(os.path.join(outdir, f))

chunk = 200 * 1024 * 1024
idx = 0
total = os.path.getsize(src)
with open(src, 'rb') as f:
    while True:
        data = f.read(chunk)
        if not data:
            break
        with open(os.path.join(outdir, 'chunk_%04d.bin' % idx), 'wb') as o:
            o.write(data)
        idx += 1

print('CHUNK_DONE count=%d expected=%d totalMB=%.1f' % (idx, (total + chunk - 1) // chunk, total / 1048576))
