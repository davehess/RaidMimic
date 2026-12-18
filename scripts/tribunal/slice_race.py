"""Cut a 2-row figure sheet (top row facing down-left, bottom row the same figures from behind) at ONE scale per sheet, so
the figures keep their sizes relative to each other. Loose bits (a floating rock, a staff's glow) join the nearest figure in
their row. The painted grey ground oval is flood-filled away from the bottom edge (dark outlines stop the fill).

usage: slice_race.py src.webp outdir names(comma, top row then bottom row) ref_index ref_h
ref_index: which top-row figure is drawn ref_h tall; every other figure uses the same scale.
prints JSON {name: [w, h]} of the saved files.
"""
import json
import sys
from collections import deque
from PIL import Image

src, out, names, ref_i, ref_h = sys.argv[1], sys.argv[2], sys.argv[3].split(','), int(sys.argv[4]), int(sys.argv[5])
im = Image.open(src).convert('RGBA')
W, H = im.size
a = im.split()[3].point(lambda v: 255 if v >= 150 else 0)
S = 4
sm = a.resize((W // S, H // S))
w, h = sm.size
px = sm.load()
seen = [[False] * w for _ in range(h)]
blobs = []
for y in range(h):
    for x in range(w):
        if px[x, y] > 100 and not seen[y][x]:
            st = [(x, y)]
            seen[y][x] = True
            x0 = x1 = x
            y0 = y1 = y
            n = 0
            while st:
                cx, cy = st.pop()
                n += 1
                x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny] > 100 and not seen[ny][nx]:
                            seen[ny][nx] = True
                            st.append((nx, ny))
            if n > 6:
                blobs.append([x0 * S, y0 * S, x1 * S + S, y1 * S + S, n])
big = [b for b in blobs if b[4] > 1200]
small = [b for b in blobs if b[4] <= 1200]
row = lambda b: 0 if (b[1] + b[3]) / 2 < H / 2 else 1
for b in small:
    same = [g for g in big if row(g) == row(b)]
    if not same:
        continue
    g = min(same, key=lambda g: abs((g[0] + g[2]) / 2 - (b[0] + b[2]) / 2))
    g[0], g[1], g[2], g[3] = min(g[0], b[0]), min(g[1], b[1]), max(g[2], b[2]), max(g[3], b[3])
big.sort(key=lambda b: (row(b), b[0]))
if len(big) != len(names):
    sys.exit(f'found {len(big)} figures, expected {len(names)}: {big}')


def unshadow(c):
    """Clear the grey ground oval: neutral grey pixels reachable from the crop's bottom rows."""
    if __import__('os').environ.get('NOSHADOW'):   # a transparent sheet has no oval; the walk would eat grey hair and fur
        bb = c.getbbox()
        return c.crop(bb) if bb else c
    cw, ch = c.size
    p = c.load()
    # walk from the empty bottom edge through empty or neutral-grey pixels; the oval's dark-free edge lets the walk in,
    # the figure's dark outline keeps it out
    grey = lambda r, g, b, al: al < 40 or (max(r, g, b) - min(r, g, b) <= 12 and 95 <= r <= 235)
    q = deque((x, ch - 1) for x in range(cw) if grey(*p[x, ch - 1]))
    done = set(q)
    while q:
        x, y = q.popleft()
        p[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < cw and 0 <= ny < ch and (nx, ny) not in done and grey(*p[nx, ny]):
                done.add((nx, ny))
                q.append((nx, ny))
    bb = c.getbbox()
    return c.crop(bb) if bb else c


crops = [unshadow(im.crop((b[0] - 4, b[1] - 4, b[2] + 4, b[3] + 4))) for b in big]
scale = ref_h / crops[ref_i].size[1]
meta = {}
for name, c in zip(names, crops):
    if name == '-':
        continue
    r, g, b, al = c.split()
    c = Image.merge('RGBA', (r, g, b, al.point(lambda v: 0 if v < 110 else v)))
    size = (max(1, round(c.size[0] * scale)), max(1, round(c.size[1] * scale)))
    c = c.resize(size, Image.LANCZOS)
    c.save(f'{out}/{name}.webp', quality=86)
    meta[name] = list(size)
print(json.dumps(meta))
