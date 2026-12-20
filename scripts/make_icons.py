"""Generate the monochrome 电波自习室 app icons from simple shapes."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public"
ICONS = OUT / "icons"
ICONS.mkdir(parents=True, exist_ok=True)

PAPER = (243, 240, 231, 255)
INK = (20, 20, 20, 255)


def draw_art(d: ImageDraw.ImageDraw, scale: float, cx: float, cy: float, bg_alpha: int = 255) -> None:
    """Draw the little radio creature, centred at (cx, cy), scaled from 512 design units."""
    def p(x: float, y: float) -> tuple[float, float]:
        return (cx + (x - 256) * scale, cy + (y - 256) * scale)

    def w(v: float) -> int:
        return max(2, round(v * scale))

    # antenna
    d.line([p(270, 246), p(338, 126)], fill=PAPER, width=w(14))
    x, y = p(338, 126)
    r = 10 * scale
    d.ellipse([x - r, y - r, x + r, y + r], fill=PAPER)
    # radio waves, three arcs to the upper-right of the antenna
    for radius in (40, 72, 104):
        bbox = [x - radius * scale, y - radius * scale, x + radius * scale, y + radius * scale]
        d.arc(bbox, start=-56, end=10, fill=PAPER, width=w(13))
    # body
    x0, y0 = p(132, 246)
    x1, y1 = p(380, 406)
    d.rounded_rectangle([x0, y0, x1, y1], radius=30 * scale, outline=PAPER, width=w(16))
    # legs
    d.line([p(182, 406), p(168, 438)], fill=PAPER, width=w(14))
    d.line([p(332, 406), p(346, 438)], fill=PAPER, width=w(14))
    # eyes
    for ex in (222, 286):
        x, y = p(ex, 304)
        r = 11 * scale
        d.ellipse([x - r, y - r, x + r, y + r], fill=PAPER)
    # dial
    x, y = p(336, 304)
    r = 17 * scale
    d.ellipse([x - r, y - r, x + r, y + r], outline=PAPER, width=w(9))
    d.line([p(336, 304), p(348, 292)], fill=PAPER, width=w(7))
    # speaker grille
    for yy, xx1 in ((350, 256), (366, 256), (382, 232)):
        d.line([p(190, yy), p(xx1, yy)], fill=PAPER, width=w(9))
    # small mushroom friend at bottom-left
    d.pieslice([p(66, 360), p(126, 408)], start=180, end=360, fill=PAPER)
    d.rectangle([p(88, 384), p(104, 420)], fill=PAPER)
    # tiny cap spot
    x, y = p(82, 378)
    r = 4 * scale
    d.ellipse([x - r, y - r, x + r, y + r], fill=INK)


def rounded_bg(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.19), fill=INK)
    return img


def make_icon(size: int, scale: float = 1.0, rounded: bool = True, maskable: bool = False) -> Image.Image:
    hi = 4
    s = size * hi
    img = rounded_bg(s) if rounded else Image.new("RGBA", (s, s), INK)
    d = ImageDraw.Draw(img)
    draw_art(d, scale * hi, s / 2, s / 2)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    make_icon(192, 0.98, rounded=True).save(ICONS / "icon-192.png")
    make_icon(512, 0.98, rounded=True).save(ICONS / "icon-512.png")
    make_icon(512, 0.80, rounded=False).save(ICONS / "icon-maskable-512.png")
    make_icon(180, 0.96, rounded=False).save(OUT / "apple-touch-icon.png")
    make_icon(64, 0.96, rounded=False).save(OUT / "favicon-64.png")
    make_icon(32, 0.98, rounded=False).save(OUT / "favicon-32.png")
    # a little social/readme icon
    make_icon(256, 0.98, rounded=True).save(OUT / "icon-256.png")
    print("icons written")


if __name__ == "__main__":
    main()
