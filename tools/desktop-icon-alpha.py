"""Make the desktop icon's background transparent, from the art already in the tree.

The mark is drawn on an opaque navy square, and the same navy is the screen inside the television - so the
background cannot be keyed by color, which would hollow out the set. It is the region connected to the edge
of the canvas and made only of that color, which is exactly the square and nothing else. The fill is
flood-filled inward from the border, the transparent pixels keep the navy's own RGB so a compositor that
blends edges does not fringe them with white, and the result is written as `icon.png` beside the original.

    python tools/desktop-icon-alpha.py            # writes desktop/build/icon.png
    python tools/desktop-icon-alpha.py --check    # exit 1 if it is not done yet

`icon.ico` is rebuilt from the same picture by `tools/desktop-icon-ico.py`.
"""
import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / 'desktop' / 'build' / 'icon.png'
NAVY = (7, 19, 43)
TOL = 12


def is_bg(p):
    return all(abs(p[i] - NAVY[i]) <= TOL for i in range(3))


def corner_transparent(im):
    return im.getpixel((0, 0))[3] == 0 and im.getpixel((im.width - 1, 0))[3] == 0


def strip_background(im):
    im = im.convert('RGBA')
    W, H = im.size
    px = im.load()
    seen = bytearray(W * H)
    q = deque()
    for x in range(W):
        for y in (0, H - 1):
            if is_bg(px[x, y]) and not seen[y * W + x]:
                seen[y * W + x] = 1
                q.append((x, y))
    for y in range(H):
        for x in (0, W - 1):
            if is_bg(px[x, y]) and not seen[y * W + x]:
                seen[y * W + x] = 1
                q.append((x, y))
    cleared = 0
    while q:
        x, y = q.popleft()
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, 0)
        cleared += 1
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < W and 0 <= ny < H and not seen[ny * W + nx] and is_bg(px[nx, ny]):
                seen[ny * W + nx] = 1
                q.append((nx, ny))
    return im, cleared


def main(argv):
    im = Image.open(ICON)
    if '--check' in argv:
        if corner_transparent(im.convert('RGBA')):
            print('icon.png already has a transparent corner')
            return 0
        print('icon.png still has its opaque navy corner')
        return 1
    out, cleared = strip_background(im)
    out.save(ICON, 'PNG')
    print(f'icon.png: {im.width}x{im.height}, {cleared} pixels made transparent, corner alpha {out.getpixel((0, 0))[3]}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
