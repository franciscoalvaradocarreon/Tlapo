from pathlib import Path
from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

SCALE = 4
SIZE = 512 * SCALE
PAPER = (253, 250, 243, 255)
BG = (242, 238, 229, 255)
ACCENT = (162, 56, 31, 255)


def draw_icon(maskable=False):
    image = Image.new("RGBA", (SIZE, SIZE), BG if maskable else PAPER)
    draw = ImageDraw.Draw(image)
    center = SIZE // 2
    outer = int(SIZE * (0.36 if maskable else 0.39))
    ring_width = int(SIZE * 0.032)
    inner = int(outer * 0.72)

    draw.ellipse(
        (center - outer, center - outer, center + outer, center + outer),
        outline=ACCENT,
        width=ring_width,
    )
    draw.ellipse(
        (center - inner, center - inner, center + inner, center + inner),
        outline=(162, 56, 31, 110),
        width=max(2, int(SIZE * 0.009)),
    )

    hand_width = int(SIZE * 0.036)
    top = (center, center - int(outer * 0.58))
    right = (center + int(outer * 0.46), center + int(outer * 0.27))
    draw.line([top, (center, center), right], fill=ACCENT, width=hand_width, joint="curve")
    cap = hand_width // 2
    draw.ellipse(
        (center - cap, center - cap, center + cap, center + cap),
        fill=ACCENT,
    )
    return image


def save(image, name, size):
    out = image.resize((size, size), Image.LANCZOS)
    out.save(OUT / name)
    print("created", OUT / name)


normal = draw_icon(maskable=False)
maskable = draw_icon(maskable=True)

save(normal, "icon-512.png", 512)
save(normal, "icon-192.png", 192)
save(normal, "apple-touch-icon-180.png", 180)
save(maskable, "icon-maskable-512.png", 512)

small = normal.resize((64, 64), Image.LANCZOS)
small.save(ROOT / "public" / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("created", ROOT / "public" / "favicon.ico")
