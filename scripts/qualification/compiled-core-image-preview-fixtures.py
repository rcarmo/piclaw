"""Independent Pillow fixture generator and output verifier for standalone Bun.Image."""

import json
from pathlib import Path
from sys import argv

from PIL import Image

CASES = [
    dict(name="oriented.jpg", inputWidth=1600, inputHeight=1200, width=240, height=320, alpha=False),
    dict(name="transparent.png", inputWidth=1200, inputHeight=800, width=320, height=213, alpha=True),
    dict(name="still.webp", inputWidth=1920, inputHeight=1080, width=320, height=180, alpha=False),
    dict(name="small.png", inputWidth=48, inputHeight=32, width=48, height=32, alpha=True),
]


def textured(fixture):
    width, height, alpha = (fixture[key] for key in ("inputWidth", "inputHeight", "alpha"))
    channels = 4 if alpha else 3
    pixels = bytearray(width * height * channels)
    for y in range(height):
        for x in range(width):
            at = (y * width + x) * channels
            pixels[at] = (x + (y >> 2)) & 255
            pixels[at + 1] = ((x >> 2) + y) & 255
            pixels[at + 2] = (x ^ y) & 255
            if alpha:
                pixels[at + 3] = 0 if x < width / 4 else 255 if x > width * 3 / 4 else 128
    return Image.frombytes("RGBA" if alpha else "RGB", (width, height), bytes(pixels))


def prepare(out):
    out.mkdir()
    for fixture in CASES:
        name = fixture["name"]
        image = textured(fixture)
        if name.endswith(".jpg"):
            exif = Image.Exif()
            exif[274] = 6
            image.save(out / name, quality=90, exif=exif)
        else:
            image.save(out / name)
    red = Image.new("RGB", (16, 16), "red")
    red.save(out / "animated.webp", save_all=True, append_images=[Image.new("RGB", (16, 16), "blue")], duration=50)
    with Image.open(out / "animated.webp") as animated:
        assert animated.n_frames == 2
    Image.new("RGB", (4001, 4000), "black").save(out / "oversized.png")
    (out / "invalid.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (out / "fallback.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"><rect width="10" height="20" fill="blue" /></svg>')
    (out / "cases.json").write_text(json.dumps(CASES))


def verify(out):
    for fixture in CASES:
        name, width, height, alpha = (fixture[key] for key in ("name", "width", "height", "alpha"))
        with Image.open(out / (name + ".webp")) as image:
            assert image.format == "WEBP" and image.size == (width, height), (name, image.format, image.size)
            assert ("A" in image.getbands()) == alpha, name
            if alpha:
                assert [image.getpixel((x, height // 2))[3] for x in (0, width // 2, width - 1)] == [0, 128, 255], name
    print("Independent Pillow decode matched format, dimensions and alpha samples.")


if __name__ == "__main__":
    (prepare if argv[1] == "prepare" else verify)(Path(argv[2]))
