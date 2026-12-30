"""Generate dev strip templates (600x1800 RGBA PNG) + templates.json.

All shapes drawn from primitives. No bitmaps, no fonts required.
Slots are alpha-0 holes; their coordinates come straight from this script.

Run: python tools/make_dev_templates.py
"""

import json
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 600, 1800
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "asset" / "dev-templates"


def new_sheet():
    return Image.new("RGBA", (W, H), (0, 0, 0, 0))


def punch(sheet, box):
    """Carve a fully transparent slot."""
    x, y, w, h = box
    ImageDraw.Draw(sheet).rectangle([x, y, x + w - 1, y + h - 1], fill=(0, 0, 0, 0))


def film():
    """Dark film strip: black frames, perforations left/right, 3 square slots."""
    bg = (26, 26, 30, 255)
    sheet = Image.new("RGBA", (W, H), bg)
    d = ImageDraw.Draw(sheet)

    # inner lighter band
    d.rectangle([70, 0, W - 71, H], fill=(38, 38, 44, 255))

    # perforations
    ph, pw = 26, 20
    gap = 18
    for x in (16, W - 16 - pw):
        y = 24
        while y < H - ph:
            d.rounded_rectangle([x, y, x + pw, y + ph], radius=4, fill=(246, 241, 231, 255))
            y += ph + gap

    slots = [
        {"x": 125, "y": 300, "w": 350, "h": 350},
        {"x": 125, "y": 725, "w": 350, "h": 350},
        {"x": 125, "y": 1150, "w": 350, "h": 350},
    ]
    for s in slots:
        punch(sheet, (s["x"], s["y"], s["w"], s["h"]))

    # decorations ON TOP of slots (layer order check)
    d = ImageDraw.Draw(sheet)
    # top ribbon crossing slot 1 edges
    d.rectangle([60, 262, W - 60, 292], fill=(139, 20, 38, 255))
    for i in range(60, W - 60, 34):
        d.polygon([(i, 292), (i + 17, 292), (i + 17, 302), (i, 302)], fill=(217, 195, 163, 255))
    # bottom banner overlapping slot 3
    d.rounded_rectangle([96, 1452, W - 96, 1520], radius=10, fill=(217, 195, 163, 255))
    d.rounded_rectangle([112, 1466, W - 112, 1506], radius=6, fill=(31, 42, 68, 255))
    # corner ticks on the outer edges of the slot band
    for cx, cy, sx, sy in ((125, 300, 1, 1), (475, 300, -1, 1), (125, 1500, 1, -1), (475, 1500, -1, -1)):
        x0, x1 = sorted((cx, cx + sx * 30))
        y0, y1 = sorted((cy, cy + sy * 18))
        d.rectangle([x0, y0, x1, y1], fill=(246, 241, 231, 255))

    return sheet, slots


def polaroid():
    """Navy mount, maroon frame, 3 landscape slots."""
    sheet = new_sheet()
    d = ImageDraw.Draw(sheet)

    d.rectangle([0, 0, W - 1, H - 1], fill=(31, 42, 68, 255))
    d.rounded_rectangle([24, 24, W - 25, H - 25], radius=24, fill=(139, 20, 38, 255))
    d.rounded_rectangle([52, 52, W - 53, H - 53], radius=16, fill=(246, 241, 231, 255))

    slots = [
        {"x": 115, "y": 527, "w": 370, "h": 238},
        {"x": 115, "y": 793, "w": 370, "h": 238},
        {"x": 115, "y": 1059, "w": 370, "h": 238},
    ]
    for s in slots:
        punch(sheet, (s["x"], s["y"], s["w"], s["h"]))

    d = ImageDraw.Draw(sheet)
    # maroon rule crossing the top of slot 1
    d.rectangle([90, 505, W - 90, 521], fill=(31, 42, 68, 255))
    # kraft tab over bottom-left of slot 3
    d.polygon([(80, 1250), (170, 1250), (150, 1300), (60, 1300)], fill=(217, 195, 163, 255))
    # dots between slots
    for cy in (500, 766, 1032, 1330):
        for i in range(8):
            d.ellipse([96 + i * 52, cy, 96 + i * 52 + 8, cy + 8], fill=(139, 20, 38, 255))

    return sheet, slots


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    entries = []

    for slug, name, family, fn in (
        ("dev-film", "Film Gulung", "film", film),
        ("dev-polaroid", "Polaroid Klasik", "polaroid", polaroid),
    ):
        sheet, slots = fn()
        path = OUT / f"{slug}.png"
        sheet.save(path)
        entries.append(
            {
                "id": slug,
                "name": name,
                "family": family,
                "width": W,
                "height": H,
                "overlay": f"asset/dev-templates/{slug}.png",
                "slots": slots,
                "devOnly": True,
            }
        )
        print(f"wrote {path.relative_to(ROOT)}  slots={len(slots)}")

    manifest = ROOT / "templates.json"
    existing = {"templates": []}
    if manifest.exists():
        try:
            existing = json.loads(manifest.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            print("templates.json rusak, ditulis ulang dari awal")
    # pertahankan entri non-dev (mis. strip Canva) yang sudah ada
    kept = [t for t in existing.get("templates", []) if not t.get("id", "").startswith("dev-")]
    manifest.write_text(json.dumps({"templates": entries + kept}, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {manifest.relative_to(ROOT)}  dev={len(entries)} kept={len(kept)}")


if __name__ == "__main__":
    main()
