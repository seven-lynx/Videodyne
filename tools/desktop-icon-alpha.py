"""The transparent icon master, and the desktop app's copy of it.

The icon used to be the mark drawn on an opaque navy square, and the same navy is the screen inside the
television, so a color key would hollow out the set: the background is the region of that color connected to
the edge of the canvas, flood-filled in from the border. The cleared pixels keep the navy's own RGB, so a
compositor that blends the edge does not fringe it with white.

`Images/Assets/2-transparent.png` is the master now and the opaque `2.png` it came from is gone, so on a tree
that already carries the master this writes nothing. Point `SOURCE` at the opaque art to run it again.

    python tools/desktop-icon-alpha.py

Writes `Images/Assets/2-transparent.png` (the master `brand/brand.json` names) and
`desktop/build/icon.png` (the copy the desktop app ships, byte for byte the master).
`tools/desktop-icon-ico.py` then builds `desktop/build/icon.ico` from that copy.
"""
import sys
from collections import deque
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # a machine without the imaging library: the tool says so and does nothing
    Image = None

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'Images' / 'Assets' / '2.png'
MASTER = ROOT / 'Images' / 'Assets' / '2-transparent.png'
ICON = ROOT / 'desktop' / 'build' / 'icon.png'
NAVY = (7, 19, 43)
TOL = 12


def is_bg(p):
    return all(abs(p[i] - NAVY[i]) <= TOL for i in range(3))


def corner_transparent(im):
    im = im.convert('RGBA')
    return all(im.getpixel(p)[3] == 0 for p in [(0, 0), (im.width - 1, 0), (0, im.height - 1), (im.width - 1, im.height - 1)])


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
    if Image is None:
        print('Pillow is not installed, so the icon cannot be regenerated here; the artwork is already in the tree')
        return 0
    if '--check' in argv:
        for p in (MASTER, ICON):
            if not p.exists():
                print(f'{p.relative_to(ROOT)} is missing: run tools/desktop-icon-alpha.py')
                return 1
            if not corner_transparent(Image.open(p)):
                print(f'{p.relative_to(ROOT)} still has its opaque navy corner')
                return 1
        print('the icon master and the desktop copy both have a transparent background')
        return 0
    if MASTER.exists() and not SOURCE.exists():
        print(f'{SOURCE.relative_to(ROOT)} is gone; the master is the artwork now, so nothing to do')
        return 0
    src = SOURCE if SOURCE.exists() else MASTER
    out, cleared = strip_background(Image.open(src))
    out.save(MASTER, 'PNG')
    out.save(ICON, 'PNG')
    print(f'{MASTER.relative_to(ROOT)}: {out.width}x{out.height}, {cleared} pixels made transparent, corner alpha {out.getpixel((0, 0))[3]}')
    print(f'{ICON.relative_to(ROOT)}: written byte for byte from the master')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
