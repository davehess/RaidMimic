"""Cut a 3 x 2 attack sheet (top row facing down-left, bottom row up-right) into six frames at ONE scale per sheet,
each with its foot anchor, so a figure keeps its size and stands still while it swings.

usage: slice_attack.py src.webp outdir name ref_h
writes <name>A1..A3 (front) and <name>K1..K3 (back) .webp and prints JSON {frame: [w, h, ax, ay]} at ref_h scale, where
(ax, ay) is the feet point inside the image.
"""
import json
import sys
from PIL import Image

src, out, name, ref_h = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
# optional flags: "flip" mirrors the front row (a sheet drawn facing right), "min" scales by the shortest front frame
# (effects such as a raised staff or a spell above the head make the follow-through taller than the body)
FLAGS = set(sys.argv[5:])
im = Image.open(src).convert('RGBA')
W, H = im.size
A = im.split()[3]
px = A.load()


def solid(x, y):
    return px[x, y] > 40


def gaps(lo, hi, axis_len, getter):
    """Runs of empty lines between lo and hi."""
    runs, start = [], None
    for i in range(lo, hi):
        empty = getter(i)
        if empty and start is None:
            start = i
        if not empty and start is not None:
            runs.append((start, i))
            start = None
    if start is not None:
        runs.append((start, hi))
    return runs


def row_empty(y, x0=0, x1=W):
    return not any(solid(x, y) for x in range(x0, x1, 2))


def col_empty(x, y0, y1):
    return not any(solid(x, y) for y in range(y0, y1, 2))


# split rows at the widest empty band near the middle
rg = [g for g in gaps(H // 4, 3 * H // 4, H, row_empty)]
mid = max(rg, key=lambda g: g[1] - g[0])
rows = [(0, (mid[0] + mid[1]) // 2), ((mid[0] + mid[1]) // 2, H)]

cells = []
for (y0, y1) in rows:
    cg = [g for g in gaps(0, W, W, lambda x: col_empty(x, y0, y1)) if g[0] > 0 and g[1] < W]
    cg = sorted(sorted(cg, key=lambda g: g[1] - g[0], reverse=True)[:2])
    xs = [0] + [(a + b) // 2 for a, b in cg] + [W]
    cells.append([(xs[i], y0, xs[i + 1], y1) for i in range(3)])

def bbox(c):
    x0, y0, x1, y1 = c
    sub = im.crop(c)
    bb = sub.split()[3].point(lambda v: 255 if v > 40 else 0).getbbox()
    return (x0 + bb[0], y0 + bb[1], x0 + bb[2], y0 + bb[3])

# one scale per sheet: the front follow-through frame (the closest to standing) is ref_h tall
ref = bbox(cells[0][2])
s = ref_h / (ref[3] - ref[1])
if 'min' in FLAGS:
    s = ref_h / min(b[3] - b[1] for b in map(bbox, cells[0]))

meta = {}
for r, tag in ((0, 'A'), (1, 'K')):
    for i, c in enumerate(cells[r]):
        x0, y0, x1, y1 = bbox(c)
        # feet: the lowest 12% of the figure; anchor x = middle of the solid pixels there
        fy0 = y1 - int((y1 - y0) * 0.12)
        xs = [x for y in range(fy0, y1, 2) for x in range(x0, x1, 2) if solid(x, y)]
        ax = (sum(xs) / len(xs)) if xs else (x0 + x1) / 2
        crop = im.crop((x0, y0, x1, y1))
        r_, g_, b_, a_ = crop.split()
        crop = Image.merge('RGBA', (r_, g_, b_, a_.point(lambda v: 0 if v < 24 else v)))
        w, h = round((x1 - x0) * s), round((y1 - y0) * s)
        crop = crop.resize((w, h), Image.LANCZOS)
        fx = round((ax - x0) * s)
        if tag == 'A' and 'flip' in FLAGS:
            crop, fx = crop.transpose(Image.FLIP_LEFT_RIGHT), w - fx
        crop.save(f'{out}/{name}{tag}{i + 1}.webp', quality=86)
        meta[f'{name}{tag}{i + 1}'] = [w, h, fx, h]
print(json.dumps(meta))
