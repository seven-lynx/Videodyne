"""Rebuild `desktop/build/icon.ico` from `icon.png`, at the sizes Windows asks for.

Windows picks a different size for the taskbar, the Start menu, Alt-Tab and Explorer, and an `.ico` with one
large image is downscaled by the shell with whatever filter it has. This writes the standard ladder itself, so
every size is resampled from the full picture with a box filter.

    python tools/desktop-icon-ico.py
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PNG = ROOT / 'desktop' / 'build' / 'icon.png'
ICO = ROOT / 'desktop' / 'build' / 'icon.ico'
SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def main():
    im = Image.open(PNG).convert('RGBA')
    if im.getpixel((0, 0))[3] != 0:
        print('icon.png still has an opaque corner: run tools/desktop-icon-alpha.py first')
        return 1
    im.save(ICO, format='ICO', sizes=SIZES)
    got = sorted({f'{w}x{h}' for (w, h) in Image.open(ICO).ico.sizes()})
    print(f'icon.ico: {ICO.stat().st_size} bytes, sizes {", ".join(got) or "written"}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
