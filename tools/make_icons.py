"""Draw the app icons (open book with a check mark) into app/icons/.

Needs Pillow, which is a development-only dependency:
    pip install pillow && python tools/make_icons.py
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "icons"
BLUE = (29, 78, 137, 255)
WHITE = (255, 255, 255, 255)
GREEN = (111, 207, 151, 255)
SCALE = 4  # draw large, then downsample for smooth edges

SVG = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="112" fill="#1d4e89"/>
<path d="M256 168c-40-28-92-36-140-32v220c48-4 100 4 140 32 40-28 92-36 140-32V136c-48-4-100 4-140 32z"
 fill="#fff"/>
<path d="M256 168v220" stroke="#1d4e89" stroke-width="12"/>
<path d="M300 300l36 36 72-84" fill="none" stroke="#6fcf97" stroke-width="30"
 stroke-linecap="round" stroke-linejoin="round"/>
</svg>
"""


def draw(size: int, maskable: bool) -> Image.Image:
    """Draw the icon at ``size`` pixels.

    Args:
        size: Output width and height.
        maskable: Full-bleed background with the artwork inside the safe zone.

    Returns:
        The RGBA image.
    """
    big = size * SCALE
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if maskable:
        d.rectangle((0, 0, big, big), fill=BLUE)
        k = 0.72  # keep the artwork inside the 80 % safe circle
    else:
        d.rounded_rectangle((0, 0, big - 1, big - 1), radius=int(big * 0.22), fill=BLUE)
        k = 1.0

    def p(x: float, y: float) -> tuple[float, float]:
        c = big / 2
        return (c + (x / 512 * big - c) * k, c + (y / 512 * big - c) * k)

    left = [p(116, 136), p(256, 168), p(256, 388), p(116, 356)]
    right = [p(256, 168), p(396, 136), p(396, 356), p(256, 388)]
    d.polygon(left, fill=WHITE)
    d.polygon(right, fill=WHITE)
    d.line([p(256, 168), p(256, 388)], fill=BLUE, width=int(12 / 512 * big * k))
    width = int(30 / 512 * big * k)
    tick = [p(300, 300), p(336, 336), p(408, 252)]
    d.line(tick, fill=GREEN, width=width, joint="curve")
    for x, y in (tick[0], tick[-1]):
        r = width / 2
        d.ellipse((x - r, y - r, x + r, y + r), fill=GREEN)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    """Write every icon file."""
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, False).save(OUT / "icon-192.png", optimize=True)
    draw(512, False).save(OUT / "icon-512.png", optimize=True)
    draw(512, True).save(OUT / "icon-maskable-512.png", optimize=True)
    (OUT / "icon.svg").write_text(SVG, encoding="utf-8")
    print(f"Icons written to {OUT}")


if __name__ == "__main__":
    main()
