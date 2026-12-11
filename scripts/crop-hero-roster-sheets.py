"""Split the generated two-panel concept sheets into source images per hero."""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "shots/art-direction"

panels = {
    "teemo": ("hero-roster-sheet-a.png", (10, 9, 507, 469)),
    "lux": ("hero-roster-sheet-a.png", (520, 9, 1015, 469)),
    "ashe": ("hero-roster-sheet-a.png", (10, 481, 507, 963)),
    "jinx": ("hero-roster-sheet-a.png", (520, 481, 1015, 963)),
    "ahri": ("hero-roster-sheet-a.png", (10, 974, 507, 1512)),
    "ezreal": ("hero-roster-sheet-b.png", (10, 9, 507, 685)),
    "annie": ("hero-roster-sheet-b.png", (518, 9, 1015, 685)),
    "leona": ("hero-roster-sheet-b.png", (10, 695, 507, 1520)),
    "pyke": ("hero-roster-sheet-b.png", (518, 695, 1015, 1520)),
}

cards = []
for hero, (sheet, box) in panels.items():
    image = Image.open(ART / sheet).convert("RGB").crop(box)
    image.save(ART / f"hero-{hero}-v1.png")
    tile = Image.new("RGB", (256, 296), "#111827")
    preview = image.copy()
    preview.thumbnail((248, 264), Image.Resampling.LANCZOS)
    tile.paste(preview, ((256 - preview.width) // 2, 4))
    ImageDraw.Draw(tile).text((8, 272), hero, fill="#f0d59b")
    cards.append(tile)

cols, rows = 3, 3
board = Image.new("RGB", (cols * 256, rows * 296), "#0b1020")
for i, tile in enumerate(cards):
    board.paste(tile, ((i % cols) * 256, (i // cols) * 296))
board.save(ART / "hero-roster-cropped-overview.png")
print(f"Wrote {len(panels)} per-hero concepts and the overview.")
