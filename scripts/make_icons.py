"""生成「自习室」的方形图标：蓝灰底 + 一个「自」字。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public"
ICONS = OUT / "icons"
ICONS.mkdir(parents=True, exist_ok=True)

BG = (27, 42, 56, 255)       # #1b2a38
INK = (243, 247, 250, 255)   # #f3f7fa
FONT_CANDIDATES = [
    "C:/Windows/Fonts/NotoSansSC-VF.ttf",
    "C:/Windows/Fonts/NotoSerifSC-VF.ttf",
    "C:/Windows/Fonts/msyhbd.ttc",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def make_icon(size: int, glyph_ratio: float = 0.56, padding_ratio: float = 0.0, square: bool = True) -> Image.Image:
    img = Image.new("RGBA", (size, size), BG)
    d = ImageDraw.Draw(img)
    inset = int(size * padding_ratio)
    # 很细的内框，直角；maskable 版本不画框。
    if inset == 0 and square and size >= 64:
        d.rectangle([2, 2, size - 3, size - 3], outline=(70, 90, 108, 255), width=max(2, size // 96))
    font = load_font(int(size * glyph_ratio))
    box = d.textbbox((0, 0), "自", font=font)
    w = box[2] - box[0]
    h = box[3] - box[1]
    d.text(((size - w) / 2 - box[0], (size - h) / 2 - box[1] - size * 0.015), "自", font=font, fill=INK)
    return img


def main() -> None:
    make_icon(192).save(ICONS / "icon-192.png")
    make_icon(512).save(ICONS / "icon-512.png")
    make_icon(512, glyph_ratio=0.44, padding_ratio=0.0).save(ICONS / "icon-maskable-512.png")
    make_icon(180).save(OUT / "apple-touch-icon.png")
    make_icon(64).save(OUT / "favicon-64.png")
    make_icon(32).save(OUT / "favicon-32.png")
    make_icon(256).save(OUT / "icon-256.png")
    print("icons written")


if __name__ == "__main__":
    main()
