"""Render the NouMatch mark into launcher icon sources.

Requires Pillow. Run from the repository root with:
    python mobile/scripts/generate-app-icons.py
"""

from pathlib import Path

from PIL import Image


ASSETS = Path(__file__).resolve().parents[1] / "assets"
MARK = Image.open(ASSETS / "brand" / "logo-mark-clean.png").convert("RGBA")
SIZE = 1024
BACKGROUND = "#F8D9E0"


def centered_mark(width: int) -> Image.Image:
    height = round(MARK.height * width / MARK.width)
    return MARK.resize((width, height), Image.Resampling.LANCZOS)


def render(filename: str, mark_width: int, transparent: bool) -> None:
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0) if transparent else BACKGROUND)
    mark = centered_mark(mark_width)
    canvas.alpha_composite(mark, ((SIZE - mark.width) // 2, (SIZE - mark.height) // 2))
    if not transparent:
        canvas = canvas.convert("RGB")
    canvas.save(ASSETS / filename, optimize=True)


# The adaptive foreground keeps the whole mark inside Android's safe area.
render("adaptive-icon.png", 608, transparent=True)
# Older Android launchers use the opaque square icon and apply their own mask.
render("icon.png", 760, transparent=False)
