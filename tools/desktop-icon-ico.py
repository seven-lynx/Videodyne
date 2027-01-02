"""Build `desktop/build/icon.ico` from `desktop/build/icon.png`, one PNG frame per size.

Windows picks a different size for the taskbar, the Start menu, Alt-Tab and Explorer, and an `.ico` carrying one
large image is downscaled by the shell with whatever filter it has. The sizes are the ones the app declares
(`16, 24, 32, 48, 256`), every frame is a PNG - which is what Windows 7 and later read for the large ones and
what keeps the file small - and the directory is written here rather than by a library, because the fields it
declares (one color plane, 32 bits per pixel) are what `test/brand-icons.test.js` holds the file to.

    python tools/desktop-icon-ico.py
"""
import struct
import sys
from io import BytesIO
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # a machine without the imaging library: the tool says so and does nothing
    Image = None

ROOT = Path(__file__).resolve().parent.parent
PNG = ROOT / 'desktop' / 'build' / 'icon.png'
ICO = ROOT / 'desktop' / 'build' / 'icon.ico'
SIZES = [16, 24, 32, 48, 256]


def main():
    if Image is None:
        print('Pillow is not installed, so icon.ico cannot be rebuilt here; the file is already in the tree')
        return 0
    im = Image.open(PNG).convert('RGBA')
    if im.getpixel((0, 0))[3] != 0:
        print('icon.png still has an opaque corner: run tools/desktop-icon-alpha.py first')
        return 1
    frames = []
    for size in SIZES:
        buf = BytesIO()
        im.resize((size, size), Image.LANCZOS).save(buf, format='PNG')
        frames.append((size, buf.getvalue()))
    head = struct.pack('<HHH', 0, 1, len(frames))
    offset = 6 + 16 * len(frames)
    entries, body = b'', b''
    for size, data in frames:
        # width and height are one byte each, and zero means 256
        entries += struct.pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32, len(data), offset)
        body += data
        offset += len(data)
    ICO.write_bytes(head + entries + body)
    print(f'icon.ico: {ICO.stat().st_size} bytes, sizes {", ".join(str(s) for s in SIZES)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
