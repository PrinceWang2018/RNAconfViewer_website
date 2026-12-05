#!/usr/bin/env python3
"""images/rcv_social.png: the picture of link previews (Open Graph / Twitter card), 1200 x 630.

    python scripts/make_social_image.py [--font Regular.ttf --font-bold Bold.ttf]

Left: the icon, the name and the headline of the home page. Right: the 3D view with the 2D window, cut from
images/rcv_viewer.png.
Needs Pillow. Run again when the screenshot or the headline changes; the result is committed.
"""
import argparse
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
W, H = 1200, 630
BLUE, TEXT, MUTED, LINE = (31, 78, 140), (17, 17, 17), (92, 92, 92), (217, 221, 227)
FONTS = [('/mnt/c/Windows/Fonts/arial.ttf', '/mnt/c/Windows/Fonts/arialbd.ttf'),
         ('C:/Windows/Fonts/arial.ttf', 'C:/Windows/Fonts/arialbd.ttf'),
         ('/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf'),
         ('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'),
         ('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf')]


def wrap(draw, text, font, width):
    lines, line = [], ''
    for word in text.split():
        t = (line + ' ' + word).strip()
        if draw.textlength(t, font=font) <= width or not line:
            line = t
        else:
            lines.append(line)
            line = word
    return lines + [line]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--font')
    ap.add_argument('--font-bold')
    a = ap.parse_args()
    pair = (a.font, a.font_bold) if a.font and a.font_bold else next((p for p in FONTS if Path(p[0]).exists() and Path(p[1]).exists()), None)
    if pair is None:
        sys.exit('no font found: give --font and --font-bold')
    reg = lambda s: ImageFont.truetype(pair[0], s)
    bold = lambda s: ImageFont.truetype(pair[1], s)

    img = Image.new('RGB', (W, H), 'white')
    d = ImageDraw.Draw(img)
    # right: the 3D view and the 2D window of the screenshot (3200 x 2000), in a frame
    shot = Image.open(ROOT / 'images' / 'rcv_viewer.png').convert('RGB')
    box = (800, 250, 2480, 1520)                      # the structure with the linked 2D window, without the side panels
    view = shot.crop(box)
    ImageDraw.Draw(view).rectangle((0, 0, 270, 110), fill=view.getpixel((30, 300)))   # the cut-off title of the view
    w = 610
    h = round(view.height * w / view.width)
    view = view.resize((w, h), Image.LANCZOS)
    x0, y0 = W - 40 - w, (H - h) // 2
    img.paste(view, (x0, y0))
    d.rectangle((x0, y0, x0 + w - 1, y0 + h - 1), outline=LINE, width=2)
    # left: icon, name, headline
    left, width = 56, x0 - 56 - 40
    ico = Image.open(ROOT / 'favicon.ico')
    ico.size = max(ico.info.get('sizes', {ico.size}))
    ico = ico.convert('RGBA').resize((84, 84), Image.LANCZOS)
    img.paste(ico, (left, 64), ico)
    d.text((left + 104, 60), 'RCV', font=bold(50), fill=TEXT)
    d.text((left + 106, 118), 'RNA Conformation Viewer', font=reg(24), fill=MUTED)
    y = 190
    f = bold(35)
    for line in wrap(d, 'The RNA conformational ensemble, from sequence to figure, on your own computer', f, width):
        d.text((left, y), line, font=f, fill=TEXT)
        y += 45
    y += 14
    f = reg(23)
    for line in wrap(d, 'RNA 3D structure prediction and switching analysis on a laptop CPU. No GPU, no account.', f, width):
        d.text((left, y), line, font=f, fill=MUTED)
        y += 32
    d.rectangle((left, H - 110, left + 5, H - 56), fill=BLUE)
    d.text((left + 20, H - 112), 'Free and open source', font=bold(22), fill=BLUE)
    d.text((left + 20, H - 82), 'Linux · Windows · macOS', font=reg(22), fill=MUTED)
    out = ROOT / 'images' / 'rcv_social.png'
    img.save(out, optimize=True)
    print(out, img.size, out.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    main()
