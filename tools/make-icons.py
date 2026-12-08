# Erzeugt die App-Symbole in icons/ (Sonne im Fenster).
# Start im Projektordner mit Python 3 und Pillow:
#   python tools/make-icons.py
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)

S = 1024  # groß zeichnen, dann verkleinern (glatte Kanten)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw():
    img = Image.new("RGB", (S, S))
    top, bottom = (24, 58, 112), (246, 150, 70)  # Himmel: dunkelblau -> Abendorange
    px = img.load()
    for y in range(S):
        c = lerp(top, bottom, (y / (S - 1)) ** 1.3)
        for x in range(S):
            px[x, y] = c
    d = ImageDraw.Draw(img)
    # Sonne mit Strahlenkranz
    cx, cy, r = S * 0.5, S * 0.54, S * 0.2
    d.ellipse([cx - r * 1.45, cy - r * 1.45, cx + r * 1.45, cy + r * 1.45], fill=(255, 196, 70))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(255, 226, 92))
    # Fensterrahmen (2 x 2 Scheiben)
    m, w = S * 0.17, S * 0.045
    col = (250, 250, 247)
    d.rectangle([m, m, S - m, m + w], fill=col)
    d.rectangle([m, S - m - w, S - m, S - m], fill=col)
    d.rectangle([m, m, m + w, S - m], fill=col)
    d.rectangle([S - m - w, m, S - m, S - m], fill=col)
    d.rectangle([S / 2 - w / 2, m, S / 2 + w / 2, S - m], fill=col)
    d.rectangle([m, S / 2 - w / 2 + S * 0.04, S - m, S / 2 + w / 2 + S * 0.04], fill=col)
    return img


img = draw()
for name, size in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
    img.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
print("Symbole erzeugt in", OUT)
