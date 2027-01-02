"""Generate 5 photostrip templates (600x1800 RGBA PNG) + verify + preview sheet.

Draw order per design (hard rule):
  1. background + frame
  2. punch slots (alpha == 0 exactly, coords from the SLOTS table below)
  3. decorations on top (so they overlap slot edges)

All shapes from primitives. No fonts, no bitmaps, no logos. Deterministic.

Run: python tools/make_templates.py
"""

import json
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

try:
    import numpy as np
except ImportError:  # ponytail: numpy cuma buat verifikasi; pip install numpy kalau mau
    np = None

W, H = 600, 1800
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "asset" / "templates"

# Slot geometry lives here and is the single source of truth for templates.json.
SLOTS = {
    "kraft": [
        {"x": 110, "y": 260, "w": 380, "h": 380},
        {"x": 110, "y": 700, "w": 380, "h": 380},
        {"x": 110, "y": 1140, "w": 380, "h": 380},
    ],
    "karcis": [
        {"x": 90, "y": 400, "w": 420, "h": 300},
        {"x": 90, "y": 780, "w": 420, "h": 300},
        {"x": 90, "y": 1160, "w": 420, "h": 300},
    ],
    "pastel": [
        {"x": 100, "y": 300, "w": 400, "h": 400},
        {"x": 100, "y": 740, "w": 400, "h": 400},
        {"x": 100, "y": 1180, "w": 400, "h": 400},
    ],
    "noir": [
        {"x": 130, "y": 180, "w": 340, "h": 430},
        {"x": 130, "y": 640, "w": 340, "h": 430},
        {"x": 130, "y": 1100, "w": 340, "h": 430},
    ],
    "y2k": [
        {"x": 110, "y": 280, "w": 380, "h": 380},
        {"x": 110, "y": 720, "w": 380, "h": 380},
        {"x": 110, "y": 1160, "w": 380, "h": 380},
    ],
}

META = {
    "kraft": ("Kertas Kraft", "kraft"),
    "karcis": ("Karcis Retro", "tiket"),
    "pastel": ("Awan Pastel", "pastel"),
    "noir": ("Noir Klasik", "noir"),
    "y2k": ("Kotak Y2K", "y2k"),
}


# ---------------------------------------------------------------- primitives


def new_sheet(bg):
    return Image.new("RGBA", (W, H), bg)


def lay():
    """Fresh transparent decoration layer."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def punch(sheet, slot, radius=0):
    """Carve the slot as exactly alpha 0. Pillow draws aliased -> binary alpha."""
    d = ImageDraw.Draw(sheet)
    x, y, w, h = slot["x"], slot["y"], slot["w"], slot["h"]
    if radius:
        d.rounded_rectangle([x, y, x + w - 1, y + h - 1], radius=radius, fill=(0, 0, 0, 0))
    else:
        d.rectangle([x, y, x + w - 1, y + h - 1], fill=(0, 0, 0, 0))


def box(slot, inset=0):
    return [
        slot["x"] - inset,
        slot["y"] - inset,
        slot["x"] + slot["w"] - 1 + inset,
        slot["y"] + slot["h"] - 1 + inset,
    ]


def star(layer, cx, cy, r, fill, points=5, inner=0.42, rot=-90):
    pts = []
    for i in range(points * 2):
        ang = math.radians(rot + i * 180 / points)
        rad = r if i % 2 == 0 else r * inner
        pts.append((cx + rad * math.cos(ang), cy + rad * math.sin(ang)))
    ImageDraw.Draw(layer).polygon(pts, fill=fill)


def sparkle(layer, cx, cy, r, fill):
    """4-point sparkle (concave star)."""
    k = r * 0.22
    pts = [
        (cx, cy - r), (cx + k, cy - k), (cx + r, cy),
        (cx + k, cy + k), (cx, cy + r), (cx - k, cy + k),
        (cx - r, cy), (cx - k, cy - k),
    ]
    ImageDraw.Draw(layer).polygon(pts, fill=fill)


def cloud(layer, cx, cy, r, fill):
    d = ImageDraw.Draw(layer)
    for dx, dy, rr in ((-r * 0.8, r * 0.25, r * 0.62), (0, -r * 0.15, r), (r * 0.85, r * 0.3, r * 0.6)):
        d.ellipse([cx + dx - rr, cy + dy - rr, cx + dx + rr, cy + dy + rr], fill=fill)
    d.rectangle([cx - r * 1.4, cy + r * 0.2, cx + r * 1.4, cy + r * 0.62], fill=fill)


def tape(sheet, x0, y0, w, h, skew, fill, stripe, step=22):
    """Parallelogram tape + diagonal stripes clipped to the tape shape."""
    tl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    td = ImageDraw.Draw(tl)
    td.polygon([(x0 + skew, y0), (x0 + w, y0), (x0 + w - skew, y0 + h), (x0, y0 + h)], fill=fill)

    sl = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sl)
    for i in range(-h - skew, w + skew + h, step):
        sd.line([(x0 + i, y0 + h), (x0 + i + h, y0)], fill=stripe, width=7)

    sl.putalpha(ImageChops.multiply(sl.getchannel("A"), tl.getchannel("A")))
    tl.alpha_composite(sl)
    sheet.alpha_composite(tl)


# ---------------------------------------------------------------- designs


def kraft():
    """Cream paper, maroon hairline frame, kraft tape corners, halftone dots."""
    sheet = new_sheet((241, 233, 215, 255))
    d = ImageDraw.Draw(sheet)

    rnd = random.Random(7)
    for _ in range(3200):
        x, y = rnd.randrange(34, W - 34), rnd.randrange(34, H - 34)
        d.point((x, y), fill=(228, 219, 199, 255) if rnd.random() < 0.6 else (233, 225, 206, 255))

    d.rectangle([24, 24, W - 25, H - 25], outline=(139, 20, 38, 255), width=4)
    d.rectangle([32, 32, W - 33, H - 33], outline=(206, 190, 162, 255), width=2)

    for y in range(64, H - 64, 16):
        for x in (52, W - 52):
            d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(139, 20, 38, 255))
    for x in range(80, W - 80, 16):
        d.ellipse([x - 2, 52 - 2, x + 2, 52 + 2], fill=(139, 20, 38, 255))
        d.ellipse([x - 2, H - 53, x + 2, H - 49], fill=(139, 20, 38, 255))

    for s in SLOTS["kraft"]:
        punch(sheet, s)

    tape(sheet, 82, 232, 210, 58, 14, (211, 188, 149, 255), (246, 240, 226, 210))
    tape(sheet, W - 292, 1424, 210, 58, -14, (211, 188, 149, 255), (246, 240, 226, 210))
    return sheet


def karcis():
    """Retro ticket: serrated edges, red rules, punched circles, star on slot 2."""
    sheet = new_sheet((32, 54, 56, 255))
    d = ImageDraw.Draw(sheet)

    d.rounded_rectangle([28, 120, W - 29, H - 121], radius=20, fill=(247, 238, 219, 255))
    d.rounded_rectangle([40, 132, W - 41, H - 133], radius=14, outline=(198, 58, 52, 255), width=3)

    # perforation notches along top/bottom edges of the ticket body
    for x in range(56, W - 56, 26):
        d.rectangle([x, 112, x + 13, 128], fill=(32, 54, 56, 255))
        d.rectangle([x, H - 129, x + 13, H - 113], fill=(32, 54, 56, 255))

    # red rules between slots
    for y in (336, 716, 1096):
        d.rectangle([70, y, W - 71, y + 4], fill=(198, 58, 52, 255))
        d.rectangle([70, y + 12, W - 71, y + 14], fill=(198, 58, 52, 255))

    # side punch circles (decorative, opaque)
    for cy in (250, 900, 1550):
        d.ellipse([44, cy - 16, 76, cy + 16], fill=(32, 54, 56, 255))
        d.ellipse([W - 77, cy - 16, W - 45, cy + 16], fill=(32, 54, 56, 255))

    for s in SLOTS["karcis"]:
        punch(sheet, s)

    layer, ld = lay()
    slot2 = SLOTS["karcis"][1]
    # tear line crossing the top edge of slot 2
    for x in range(slot2["x"] - 26, slot2["x"] + slot2["w"] + 26, 22):
        ld.rectangle([x, slot2["y"] - 6, x + 12, slot2["y"] + 4], fill=(198, 58, 52, 255))
    # bintang di tengah tepi kanan (bukan sudut: sudut jadi pulau transparan)
    star(layer, slot2["x"] + slot2["w"] - 4, slot2["y"] + 96, 24, (198, 58, 52, 255))
    star(layer, slot2["x"] + 46, slot2["y"] + slot2["h"] - 6, 15, (232, 168, 60, 255))
    sheet.alpha_composite(layer)
    return sheet


def pastel():
    """Pale pink + lilac, clouds, 4-point sparkles, holes rounded (radius 40)."""
    sheet = new_sheet((253, 234, 242, 255))
    d = ImageDraw.Draw(sheet)

    d.ellipse([-160, -120, 320, 340], fill=(232, 222, 246, 255))
    d.ellipse([W - 300, H - 360, W + 180, H + 120], fill=(232, 222, 246, 255))
    d.ellipse([W - 240, 360, W + 80, 660], fill=(240, 226, 244, 255))
    d.ellipse([-80, 1240, 240, 1560], fill=(240, 226, 244, 255))

    d.rounded_rectangle([22, 22, W - 23, H - 23], radius=70, outline=(196, 168, 224, 255), width=7)
    d.rounded_rectangle([38, 38, W - 39, H - 39], radius=58, outline=(255, 253, 255, 255), width=3)

    for s in SLOTS["pastel"]:
        punch(sheet, s, radius=40)

    layer, ld = lay()
    s1, s3 = SLOTS["pastel"][0], SLOTS["pastel"][2]
    cloud(layer, s1["x"] + 34, s1["y"] + 8, 40, (255, 252, 254, 255))
    sparkle(layer, s1["x"] + s1["w"] - 18, s1["y"] + 18, 30, (255, 214, 232, 255))
    sparkle(layer, s1["x"] + s1["w"] - 46, s1["y"] + 54, 15, (214, 196, 244, 255))
    cloud(layer, s3["x"] + s3["w"] - 40, s3["y"] + s3["h"] - 10, 44, (255, 252, 254, 255))
    sparkle(layer, s3["x"] + 16, s3["y"] + s3["h"] - 20, 28, (255, 214, 232, 255))
    sheet.alpha_composite(layer)
    return sheet


def noir():
    """Classic photobooth: black, thin white frame, hairline pattern, portrait slots."""
    sheet = new_sheet((17, 17, 18, 255))
    d = ImageDraw.Draw(sheet)

    for y in range(0, H, 6):
        d.line([(0, y), (W, y)], fill=(25, 25, 27, 255))
    for x in range(0, W, 6):
        d.line([(x, 0), (x, H)], fill=(23, 23, 25, 255))

    d.rectangle([14, 14, W - 15, H - 15], outline=(246, 244, 240, 255), width=3)
    d.rectangle([26, 26, W - 27, H - 27], outline=(120, 120, 124, 255), width=1)
    d.rectangle([44, 44, W - 45, H - 45], outline=(60, 60, 64, 255), width=1)

    # bingkai putih tipis per slot (digambar di luar kotak slot, sebelum dilubangi)
    for s in SLOTS["noir"]:
        d.rectangle([s["x"] - 5, s["y"] - 5, s["x"] + s["w"] + 4, s["y"] + s["h"] + 4], outline=(246, 244, 240, 255), width=2)

    for s in SLOTS["noir"]:
        punch(sheet, s)

    layer, ld = lay()
    s2 = SLOTS["noir"][1]
    ld.line([(s2["x"] + 40, s2["y"] - 30), (s2["x"] + 220, s2["y"] + 26)], fill=(246, 244, 240, 255), width=3)
    sheet.alpha_composite(layer)
    return sheet


def y2k():
    """Flat 2-colour checkerboard, thick cyan frame, geometric stars."""
    sheet = new_sheet((252, 252, 254, 255))
    d = ImageDraw.Draw(sheet)

    cell = 60
    alt = (176, 208, 246, 255)
    for gy, y in enumerate(range(0, H, cell)):
        for gx, x in enumerate(range(0, W, cell)):
            if (gx + gy) % 2 == 0:
                d.rectangle([x, y, x + cell - 1, y + cell - 1], fill=alt)

    d.rectangle([0, 0, W - 1, H - 1], fill=None, outline=(0, 214, 246, 255), width=18)
    d.rectangle([22, 22, W - 23, H - 23], outline=(255, 92, 170, 255), width=6)

    for s in SLOTS["y2k"]:
        punch(sheet, s)

    layer, ld = lay()
    s1, s2, s3 = SLOTS["y2k"]
    star(layer, s1["x"] + 100, s1["y"] - 4, 26, (255, 92, 170, 255))
    star(layer, s1["x"] + 250, s1["y"] + s1["h"] + 6, 18, (0, 214, 246, 255))
    star(layer, s2["x"] + 60, s2["y"] - 4, 22, (255, 92, 170, 255))
    star(layer, s3["x"] + 120, s3["y"] + s3["h"] + 2, 24, (0, 214, 246, 255))
    star(layer, s3["x"] + 300, s3["y"] - 4, 14, (255, 92, 170, 255))
    sheet.alpha_composite(layer)
    return sheet


BUILDERS = {"kraft": kraft, "karcis": karcis, "pastel": pastel, "noir": noir, "y2k": y2k}
HOLE_RADIUS = {"pastel": 40}  # rounded holes; bbox still equals the slot box


# ---------------------------------------------------------------- checks

TEST_COLORS = [(214, 41, 41, 255), (46, 196, 88, 255), (44, 92, 214, 255)]


def components(mask):
    """Scanline flood fill: returns list of (x0, y0, x1, y1, size) 4-connected areas.

    mask: numpy bool array, True = transparent. No scipy needed.
    """
    h, w = mask.shape
    seen = np.zeros((h, w), dtype=bool)
    areas = []
    for y0 in range(h):
        for x0 in range(w):
            if not mask[y0, x0] or seen[y0, x0]:
                continue
            minx, miny, maxx, maxy = x0, y0, x0, y0
            size = 0
            stack = [(x0, y0)]
            seen[y0, x0] = True
            while stack:
                x, y = stack.pop()
                # extend span left/right
                lx = x
                while lx > 0 and mask[y, lx - 1] and not seen[y, lx - 1]:
                    lx -= 1
                    seen[y, lx] = True
                rx = x
                while rx < w - 1 and mask[y, rx + 1] and not seen[y, rx + 1]:
                    rx += 1
                    seen[y, rx] = True
                size += rx - lx + 1
                minx, maxx = min(minx, lx), max(maxx, rx)
                miny, maxy = min(miny, y), max(maxy, y)
                for ny in (y - 1, y + 1):
                    if ny < 0 or ny >= h:
                        continue
                    row = mask[ny]
                    nx = lx
                    while nx <= rx:
                        if row[nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((nx, ny))
                        nx += 1
            areas.append((minx, miny, maxx + 1, maxy + 1, size))
    return areas


def verify(slug, sheet):
    """Step-4 checks. Returns (ok, lines)."""
    slots = SLOTS[slug]
    out = []
    ok = True

    def fail(msg):
        nonlocal ok
        ok = False
        out.append(f"[GAGAL] {slug}: {msg}")

    def good(msg):
        out.append(f"[LULUS] {slug}: {msg}")

    if sheet.size != (W, H) or sheet.mode != "RGBA":
        fail(f"ukuran/mode {sheet.size} {sheet.mode}")
    else:
        good("ukuran 600x1800 RGBA")

    alpha = sheet.getchannel("A")
    hist = alpha.histogram()
    partial = sum(hist[1:255])
    if partial:
        out.append(f"[INFO] {slug}: {partial} piksel alpha sebagian (anti-alias dekorasi / tepi hole)")
    else:
        good("tidak ada piksel alpha sebagian (alpha biner 0/255)")

    zero = alpha.point(lambda v: 255 if v == 0 else 0)
    cover = Image.new("L", (W, H), 0)
    cd = ImageDraw.Draw(cover)
    for s in slots:
        cd.rectangle(box(s), fill=255)
    leaks = sum(ImageChops.subtract(zero, cover).histogram()[1:])
    if leaks:
        fail(f"{leaks} piksel transparan di luar kotak slot (tidak boleh)")
    else:
        good("3 area transparan, semuanya di dalam kotak slot")

    areas = components(np.array(zero) > 0) if np is not None else None
    if areas is None:
        out.append("[INFO] numpy tidak ada: cek komponen terhubung dilewati")
    elif len(areas) != 3:
        fail(f"jumlah area transparan terhubung = {len(areas)}, harus 3")
    else:
        good("tepat 3 area transparan terhubung")
    if areas:
        got = sorted(a[:4] for a in areas)
        want = sorted((s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"]) for s in slots)
        if got == want:
            good(f"bbox area == koordinat slot di script (toleransi 0 px)")
        else:
            fail(f"bbox area {got} != slot di script {want}")
        out.append(
            f"[INFO] {slug}: luas area transparan {[a[4] for a in sorted(areas)]} px"
            f" (kotak penuh {[s['w'] * s['h'] for s in slots]} px)"
        )

    for i, s in enumerate(slots):
        crop = zero.crop((s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"]))
        bb = crop.getbbox()
        want_bb = (0, 0, s["w"], s["h"])
        if bb != want_bb:
            fail(f"slot {i + 1} bbox {bb} != {want_bb}")
        opaque_in_slot = crop.histogram()[0]
        if opaque_in_slot:
            out.append(f"[INFO] {slug}: slot {i + 1} tertutup dekorasi {opaque_in_slot} px")

    # layer test: solid photos under the strip
    base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bd = ImageDraw.Draw(base)
    for s, c in zip(slots, TEST_COLORS):
        bd.rectangle(box(s), fill=c)
    comp = base.copy()
    comp.alpha_composite(sheet)
    bad = 0
    for s, c in zip(slots, TEST_COLORS):
        probes = [
            (s["x"] + s["w"] // 2, s["y"] + s["h"] // 2),
            (s["x"] + 2, s["y"] + s["h"] // 2),
            (s["x"] + s["w"] - 3, s["y"] + s["h"] // 2),
            (s["x"] + s["w"] // 2, s["y"] + 2),
            (s["x"] + s["w"] // 2, s["y"] + s["h"] - 3),
        ]
        for p in probes:
            if comp.getpixel(p) != c:
                bad += 1
    if bad:
        fail(f"{bad} titik uji di dalam slot tidak menampilkan warna foto (celah/bocor)")
    else:
        good("foto uji tampil penuh di ketiga slot, tanpa garis celah di tepi")

    decor_shown = False
    for s in slots:
        crop = zero.crop((s["x"], s["y"], s["x"] + s["w"], s["y"] + s["h"]))
        if crop.histogram()[0] > 0:
            decor_shown = True
    out.append(f"[INFO] {slug}: dekorasi menimpa tepi slot {'ADA' if decor_shown else 'TIDAK ADA'}")
    return ok, out


def preview(sheets):
    pad, h = 24, 900
    cols = len(sheets)
    scale = h / H
    cw = int(W * scale)
    sheet_img = Image.new("RGBA", (cols * cw + (cols + 1) * pad, h + 2 * pad), (246, 246, 248, 255))
    for i, (slug, strip) in enumerate(sheets):
        base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        bd = ImageDraw.Draw(base)
        for s, c in zip(SLOTS[slug], TEST_COLORS):
            bd.rectangle(box(s), fill=c)
        comp = base.copy()
        comp.alpha_composite(strip)
        comp = comp.resize((cw, h), Image.LANCZOS)
        sheet_img.alpha_composite(comp, (pad + i * (cw + pad), pad))
    path = OUT / "_preview.png"
    sheet_img.convert("RGB").save(path, optimize=True)
    return path


# ---------------------------------------------------------------- main


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    entries = []
    sheets = []
    all_ok = True

    for slug in ("kraft", "karcis", "pastel", "noir", "y2k"):
        sheet = BUILDERS[slug]()
        path = OUT / f"{slug}.png"
        sheet.save(path, optimize=True)
        sheet = Image.open(path)  # verify what actually landed on disk
        sheet.load()

        size_kb = path.stat().st_size / 1024
        ok, lines = verify(slug, sheet)
        all_ok = all_ok and ok
        print("\n".join(lines))
        if size_kb > 500:
            print(f"[GAGAL] {slug}: {size_kb:.0f} KB > 500 KB")
            all_ok = False
        else:
            print(f"[LULUS] {slug}: ukuran file {size_kb:.1f} KB (<500 KB)")

        name, family = META[slug]
        entries.append(
            {
                "id": slug,
                "name": name,
                "family": family,
                "width": W,
                "height": H,
                "overlay": f"asset/templates/{slug}.png",
                "slots": SLOTS[slug],
            }
        )
        sheets.append((slug, sheet))

    pv = preview(sheets)
    print(f"\npreview: {pv.relative_to(ROOT)}  ({pv.stat().st_size / 1024:.1f} KB)")

    manifest = ROOT / "templates.json"
    data = json.loads(manifest.read_text(encoding="utf-8"))
    ids = {e["id"] for e in entries}
    kept = [t for t in data.get("templates", []) if t.get("id") not in ids]
    manifest.write_text(
        json.dumps({"templates": entries + kept}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {manifest.relative_to(ROOT)}  new={len(entries)} kept={len(kept)}")
    if not all_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
