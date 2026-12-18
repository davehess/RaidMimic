"""Cut a 2-row figure sheet on its empty COLUMNS (for figures whose tails or props come too close for blob-finding at 1/4
scale). Each row is split at every run of >= 3 fully transparent columns, each cell cropped to its bounding box, and all
figures resized at ONE scale per sheet (ref figure drawn ref_h tall), like slice_race.py.

usage: slice_cols.py src outdir names(comma, top row then bottom row; '-' skips) ref_index ref_h
"""
import json
import sys
from PIL import Image

src, out, names, ref_i, ref_h = sys.argv[1], sys.argv[2], sys.argv[3].split(','), int(sys.argv[4]), int(sys.argv[5])
im = Image.open(src).convert('RGBA')
W, H = im.size
p = im.split()[3].load()
GAP = int(__import__('os').environ.get('GAP', '3'))
# split the rows at the empty band nearest the middle (a figure's feet or hat can cross H/2)
empty_rows = [y for y in range(H) if not any(p[x, y] >= 150 for x in range(0, W, 2))]
mid = min(empty_rows, key=lambda y: abs(y - H // 2)) if empty_rows else H // 2
cells = []
for y0, y1 in ((0, mid), (mid, H)):
    occ = [any(p[x, y] >= 150 for y in range(y0, y1)) for x in range(W)]
    x = 0
    while x < W:
        if not occ[x]:
            x += 1
            continue
        start = x
        while x < W and (occ[x] or any(occ[x:x + GAP])):
            x += 1
        c = im.crop((start, y0, x, y1))
        bb = c.split()[3].point(lambda v: 255 if v >= 150 else 0).getbbox()
        if bb and (bb[3] - bb[1]) > (y1 - y0) * 0.3:
            cells.append(c.crop(bb))
if len(cells) != len(names):
    sys.exit(f'found {len(cells)} figures, expected {len(names)}')
scale = ref_h / cells[ref_i].size[1]
meta = {}
for name, c in zip(names, cells):
    if name == '-':
        continue
    r, g, b, al = c.split()
    c = Image.merge('RGBA', (r, g, b, al.point(lambda v: 0 if v < 110 else v)))
    size = (max(1, round(c.size[0] * scale)), max(1, round(c.size[1] * scale)))
    c.resize(size, Image.LANCZOS).save(f'{out}/{name}.webp', quality=86)
    meta[name] = list(size)
print(json.dumps(meta))
