"""Render the NouMatch mark into launcher icon sources.

Requires Pillow. Run from the repository root with:
    python mobile/scripts/generate-app-icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw


ASSETS = Path(__file__).resolve().parents[1] / "assets"
MARK = Image.open(ASSETS / "brand" / "logo-mark-clean.png").convert("RGBA")
SIZE = 1024
def centered_mark(width: int) -> Image.Image:
    height = round(MARK.height * width / MARK.width)
    return MARK.resize((width, height), Image.Resampling.LANCZOS)


def render(filename: str, mark_width: int, background: Image.Image) -> None:
    canvas = background.copy()
    mark = centered_mark(mark_width)
    canvas.alpha_composite(mark, ((SIZE - mark.width) // 2, (SIZE - mark.height) // 2))
    if filename == "icon.png":
        canvas = canvas.convert("RGB")
    canvas.save(ASSETS / filename, optimize=True)


def white_circle() -> Image.Image:
    scale = 4
    mask = Image.new("L", (SIZE * scale, SIZE * scale), 0)
    margin = 44 * scale
    ImageDraw.Draw(mask).ellipse((margin, margin, SIZE * scale - margin - 1, SIZE * scale - margin - 1), fill=255)
    mask = mask.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    circle = Image.new("RGBA", (SIZE, SIZE), "white")
    circle.putalpha(mask)
    return circle


# The adaptive foreground keeps the whole mark inside Android's safe area.
render("adaptive-icon.png", 608, Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)))
# Android 7 launchers receive an actual circle, transparent outside its edge.
render("android-icon-legacy.png", 700, white_circle())
# iOS still needs an opaque, square source; the OS applies its own mask.
render("icon.png", 820, Image.new("RGBA", (SIZE, SIZE), "white"))
