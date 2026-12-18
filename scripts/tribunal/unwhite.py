"""Make a white sheet background transparent: flood from the edges through near-white pixels (outlines stop it)."""
import sys
from collections import deque
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGBA'); W, H = im.size; p = im.load()
white = lambda x, y: min(p[x, y][:3]) >= 232
q = deque([(x, y) for x in range(W) for y in (0, H - 1)] + [(x, y) for y in range(H) for x in (0, W - 1)])
seen = set(q)
while q:
    x, y = q.popleft()
    if not white(x, y): continue
    p[x, y] = (255, 255, 255, 0)
    for nx, ny in ((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
        if 0 <= nx < W and 0 <= ny < H and (nx, ny) not in seen:
            seen.add((nx, ny)); q.append((nx, ny))
im.save(dst)
