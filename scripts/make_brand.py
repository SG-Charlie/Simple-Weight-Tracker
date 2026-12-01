"""Generate the integration's brand images (icon, dark icon, logo).

Run from anywhere:

    .venv-wsl/bin/python scripts/make_brand.py

The design is the "digital scale" concept: a rounded tile with a bathroom-scale
glyph and a small trend line. Everything is drawn at 4x and downsampled so the
edges stay smooth without a vector renderer.
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "custom_components" / "weight_tracker" / "brand"
SUPERSAMPLE = 4
BASE = 256

TOP = (22, 191, 170)  # #16BFAA
BOTTOM = (11, 111, 181)  # #0B6FB5
TOP_DARK = (14, 143, 128)
BOTTOM_DARK = (7, 82, 127)
BLUE = (11, 111, 181)
WHITE = (255, 255, 255)
INK = (24, 43, 58)
INK_DARK = (232, 238, 244)


def gradient(size: int, start: tuple[int, int, int], end: tuple[int, int, int]) -> Image.Image:
    """A 45-degree linear gradient."""
    small = Image.new("RGB", (BASE, BASE))
    px = small.load()
    for y in range(BASE):
        for x in range(BASE):
            t = (x + y) / (2 * (BASE - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(start, end, strict=True))
    return small.resize((size, size), Image.Resampling.BICUBIC)


def icon(size: int = BASE, dark: bool = False) -> Image.Image:
    """The app tile: gradient square, white scale face, display and trend line."""
    n = size * SUPERSAMPLE
    img = gradient(n, TOP_DARK if dark else TOP, BOTTOM_DARK if dark else BOTTOM).convert("RGBA")
    mask = Image.new("L", (n, n), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, n - 1, n - 1), radius=n * 56 / 256, fill=255)
    img.putalpha(mask)

    k = n / 256
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([50 * k, 50 * k, 206 * k, 206 * k], radius=40 * k, fill=WHITE)
    d.rounded_rectangle([74 * k, 74 * k, 182 * k, 114 * k], radius=14 * k, fill=BLUE)
    points = [(82 * k, 178 * k), (108 * k, 156 * k), (134 * k, 166 * k), (174 * k, 134 * k)]
    d.line(points, fill=BLUE, width=round(11 * k), joint="curve")
    # Round the line caps and joins by hand: Pillow's line joints are square.
    for x, y in points:
        d.ellipse([x - 5.5 * k, y - 5.5 * k, x + 5.5 * k, y + 5.5 * k], fill=BLUE)
    d.ellipse([165 * k, 125 * k, 183 * k, 143 * k], fill=BLUE)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def _font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for name in ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "Arial Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def logo(dark: bool = False) -> Image.Image:
    """Icon plus wordmark, for the integration page."""
    width, height = 640, 160
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    tile = icon(128, dark=False)
    img.paste(tile, (8, 16), tile)

    text = "Simple Weight Tracker"
    ink = INK_DARK if dark else INK
    size = 46
    font = _font(size)
    draw = ImageDraw.Draw(img)
    available = width - 168
    while size > 12:
        font = _font(size)
        left, _top, right, _bottom = draw.textbbox((0, 0), text, font=font)
        if right - left <= available:
            break
        size -= 1
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    draw.text((160 - left, (height - (bottom - top)) / 2 - top), text, font=font, fill=ink)
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    light = icon(BASE)
    light.save(OUT / "icon.png")
    icon(BASE * 2).save(OUT / "icon@2x.png")
    icon(BASE, dark=True).save(OUT / "dark_icon.png")
    icon(BASE * 2, dark=True).save(OUT / "dark_icon@2x.png")
    logo().save(OUT / "logo.png")
    logo(dark=True).save(OUT / "dark_logo.png")
    for path in sorted(OUT.iterdir()):
        print(f"{path.name}: {Image.open(path).size}")


if __name__ == "__main__":
    main()
