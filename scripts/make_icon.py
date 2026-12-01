#!/usr/bin/env python3
"""Generate the Axiom app icon source PNG (rounded square + integral glyph)."""
from PIL import Image, ImageDraw, ImageFont
import os

SIZE = 1024
img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# vertical gradient background
top = (24, 34, 62)
bottom = (74, 90, 160)
grad = Image.new('RGBA', (1, SIZE))
for y in range(SIZE):
    t = y / (SIZE - 1)
    r = int(top[0] + (bottom[0] - top[0]) * t)
    g = int(top[1] + (bottom[1] - top[1]) * t)
    b = int(top[2] + (bottom[2] - top[2]) * t)
    grad.putpixel((0, y), (r, g, b, 255))
grad = grad.resize((SIZE, SIZE))

# rounded-rect mask
mask = Image.new('L', (SIZE, SIZE), 0)
md = ImageDraw.Draw(mask)
radius = 220
md.rounded_rectangle([0, 0, SIZE, SIZE], radius=radius, fill=255)
img.paste(grad, (0, 0), mask)

# glyph: integral sign + x, drawn with a bold font
font_path = None
for cand in [
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
]:
    if os.path.exists(cand):
        font_path = cand
        break
if font_path is None:
    raise SystemExit('no font found')

try:
    f_int = ImageFont.truetype(font_path, 640)
except Exception:
    f_int = ImageFont.truetype(font_path, 512)

# integral sign
d.text((250, 150), '\u222B', font=f_int, fill=(255, 255, 255, 255), anchor='lt')
# smaller x at baseline
f_x = ImageFont.truetype(font_path, 430)
d.text((590, 470), 'x', font=f_x, fill=(140, 200, 255, 255), anchor='lt')

out = os.path.join(os.path.dirname(__file__), '..', 'app-icon.png')
img.save(out)
print('wrote', os.path.abspath(out))
