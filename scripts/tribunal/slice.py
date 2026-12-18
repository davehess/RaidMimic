import sys
from PIL import Image
src, out, names, target_h = sys.argv[1], sys.argv[2], sys.argv[3].split(','), int(sys.argv[4])
im = Image.open(src).convert('RGBA'); W, H = im.size
a = im.split()[3].point(lambda v: 255 if v >= 150 else 0)
S = 4; sm = a.resize((W // S, H // S)); w, h = sm.size; px = sm.load()
seen = [[False] * w for _ in range(h)]; boxes = []
for y in range(h):
    for x in range(w):
        if px[x, y] > 100 and not seen[y][x]:
            st = [(x, y)]; seen[y][x] = True; x0 = x1 = x; y0 = y1 = y; n = 0
            while st:
                cx, cy = st.pop(); n += 1
                x0, x1, y0, y1 = min(x0, cx), max(x1, cx), min(y0, cy), max(y1, cy)
                for dx in (-2, -1, 0, 1, 2):
                    for dy in (-2, -1, 0, 1, 2):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and px[nx, ny] > 100 and not seen[ny][nx]:
                            seen[ny][nx] = True; st.append((nx, ny))
            if n > 400: boxes.append((x0 * S, y0 * S, x1 * S + S, y1 * S + S, n))
# rows by vertical centre, then left to right
boxes.sort(key=lambda b: ((b[1] + b[3]) // 2 // 450, b[0]))
print(len(boxes), boxes)
for name, (x0, y0, x1, y1, n) in zip(names, boxes):
    if name == '-': continue
    c = im.crop((x0 - 4, y0 - 4, x1 + 4, y1 + 4))
    r, g, b, al = c.split(); al = al.point(lambda v: 0 if v < 110 else v)
    c = Image.merge('RGBA', (r, g, b, al))
    s = target_h / c.size[1]; c = c.resize((max(1, round(c.size[0] * s)), target_h), Image.LANCZOS)
    c.save(f'{out}/{name}.webp', quality=86); print(name, c.size)
