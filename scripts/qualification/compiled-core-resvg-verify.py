"""Independently decode PNGs and identify the original TTFs with Pillow/FreeType."""

import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageFont

out, sources = map(Path, sys.argv[1:])
for weight in ("Regular", "Bold"):
    assert ImageFont.truetype(str(sources / f"Inter-{weight}.ttf"), 24).getname() == ("Inter", weight)


def load(name, size):
    with Image.open(out / f"{name}.png") as image:
        assert image.format == "PNG" and image.size == size, (name, image.format, image.size)
        return image.convert("RGBA")


navy = (0, 0, 128, 255)
for name, size in (("avatar", (64, 32)), ("favicon", (32, 32))):
    assert set(load(name, size).getdata()) == {navy}, name
maskable = load("maskable", (192, 192))
assert maskable.getpixel((0, 0)) == (255, 255, 255, 255)
assert maskable.getpixel((96, 96)) == navy
assert maskable.getpixel((40, 96)) == (255, 255, 255, 255)
assert maskable.getchannel("A").getextrema() == (255, 255)

size = (352, 48)
explicit = load("explicit", size)
for name in ("default", "generic"):
    assert load(name, size).tobytes() == explicit.tobytes(), name
regular = explicit.getchannel("A")
bold = load("bold", size).getchannel("A")
assert load("without-fonts", size).getchannel("A").getbbox() is None
assert regular.getbbox() is not None and regular.getbbox()[2] - regular.getbbox()[0] > 200
assert ImageChops.difference(regular, bold).getbbox() is not None
assert sum(bold.getdata()) > sum(regular.getdata())
print("Decoded the regular avatar, square favicon and opaque maskable icon; default and sans-serif text matched explicit Inter pixel-for-pixel; bold differed; without fonts no glyphs were drawn.")
