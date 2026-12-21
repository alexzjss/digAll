#!/usr/bin/env python3
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[3]
ASSET_DIR = ROOT / "apps/mobile/assets/images"
FONT_PATH = ROOT / "node_modules/@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf"

BACKGROUND = "#0B0B0F"
ACCENT = "#FF4D4D"
FOREGROUND = "#FFFFFF"


def make_mark(size: int, font_size: int, *, background: str | None, accent: bool = True) -> Image.Image:
    image = Image.new("RGBA", (size, size), background or (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(str(FONT_PATH), font_size)
    bounds = draw.textbbox((0, 0), "d", font=font)
    width = bounds[2] - bounds[0]
    height = bounds[3] - bounds[1]
    position = ((size - width) / 2 - bounds[0], (size - height) / 2 - bounds[1])
    draw.text(position, "d", font=font, fill=FOREGROUND)

    if accent:
        radius = size * 0.047
        center = (size * 0.68, size * 0.27)
        draw.ellipse(
            (
                center[0] - radius,
                center[1] - radius,
                center[0] + radius,
                center[1] + radius,
            ),
            fill=ACCENT,
        )

    return image


def save(image: Image.Image, name: str) -> None:
    image.save(ASSET_DIR / name, optimize=True)


def main() -> None:
    ASSET_DIR.mkdir(parents=True, exist_ok=True)
    if not FONT_PATH.is_file():
        raise FileNotFoundError(f"Fraunces font not found at {FONT_PATH}")

    save(make_mark(1024, 700, background=BACKGROUND), "icon.png")
    save(make_mark(1024, 620, background=None), "android-icon-foreground.png")
    save(Image.new("RGBA", (1024, 1024), BACKGROUND), "android-icon-background.png")
    save(make_mark(1024, 620, background=None, accent=False), "android-icon-monochrome.png")
    save(make_mark(512, 350, background=None), "splash-icon.png")
    save(make_mark(64, 44, background=BACKGROUND), "favicon.png")


if __name__ == "__main__":
    main()
