# The store cover: the Home screenshot in grey on black, with a soft glow.
# The portal takes greyscale only. The cover carries the app's name, so redraw it
# whenever the name or Home changes.
#   python3 scripts/store-cover.py docs/store
import sys
from PIL import Image, ImageFilter

STORE = sys.argv[1]
INK = 235
# Home's drawing starts at y=14, not 0: without this the cover sits low.
LIFT = 4 / 288
SIZES = [(1920, 1080, 1520), (1200, 600, 1036)]

lit = Image.open(f'{STORE}/screenshots/01-home.png').convert('RGBA').split()[3]
for w, h, width in SIZES:
    height = round(width * lit.height / lit.width)
    screen = lit.resize((width, height), Image.LANCZOS).point(lambda v: v * INK // 255)
    cover = Image.new('L', (w, h), 0)
    cover.paste(screen, ((w - width) // 2, round((h - height) / 2 - LIFT * height)))
    glow = cover.filter(ImageFilter.GaussianBlur(w / 240)).point(lambda v: v // 3)
    out = Image.merge('L', [Image.composite(cover, glow, cover.point(lambda v: 255 if v > 40 else 0))])
    out.save(f'{STORE}/cover-{w}x{h}.png', optimize=True)
    print(f'cover-{w}x{h}.png', out.mode, out.getbbox())
