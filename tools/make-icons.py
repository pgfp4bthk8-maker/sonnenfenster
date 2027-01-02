# Erzeugt die App-Symbole (PNG) in icons/ aus der Vorlage icons/icon.svg (Fenster, Sonne, Wolke).
# Start im Projektordner mit Python 3 und Pillow; zum Zeichnen wird Microsoft Edge benutzt:
#   python tools/make-icons.py
import re
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
S = 1024  # groß zeichnen, dann verkleinern (glatte Kanten)
SVG = (OUT / "icon.svg").read_text(encoding="utf-8")


def render(svg):
    svg = re.sub(r'width="\d+" height="\d+">', f'width="{S}" height="{S}">', svg, count=1)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        page, shot = Path(tmp) / "icon.html", Path(tmp) / "icon.png"
        page.write_text(f'<!doctype html><meta charset="utf-8"><style>body{{margin:0}}svg{{display:block}}</style>{svg}', encoding="utf-8")
        subprocess.run([EDGE, "--headless=old", "--disable-gpu", "--hide-scrollbars", f"--user-data-dir={tmp}/profil",
                        f"--window-size={S},{S}", f"--screenshot={shot}", page.as_uri()], check=True, timeout=60, capture_output=True)
        return Image.open(shot).convert("RGB").resize((S, S))


# Android schneidet „maskable“ bis auf einen Kreis zu: Motiv kleiner, Hintergrund bleibt randlos
background = '<rect width="512" height="512" fill="url(#a10)"/>'
assert SVG.count(background) == 1
maskable = SVG.replace(background, background + '<g transform="translate(67,67) scale(.74)">').replace("</svg>", "</g></svg>")

img = render(SVG)
for name, size in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
    img.resize((size, size), Image.LANCZOS).save(OUT / name, optimize=True)
render(maskable).resize((512, 512), Image.LANCZOS).save(OUT / "icon-maskable-512.png", optimize=True)

# Startbilder fürs iPhone 16 Pro (402 x 874 Punkte, dreifache Auflösung): Symbol auf der Hintergrundfarbe der App
mark = img.resize((360, 360), Image.LANCZOS)
mask = Image.new("L", (S, S))
ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), S * 0.225, fill=255)
mask = mask.resize((360, 360), Image.LANCZOS)
for name, color in (("start-hell.png", "#f4f6f9"), ("start-dunkel.png", "#101418")):
    page = Image.new("RGB", (1206, 2622), color)
    page.paste(mark, ((1206 - 360) // 2, (2622 - 360) // 2), mask)
    page.save(OUT / name, optimize=True)
print("Symbole erzeugt in", OUT)
