"""Draw the Scripty icon once and write every form of it (run: npm run icon).

The drawing is in 64 units: an S between sound bars on a rounded tile. Below 48 px the bars would be mush, so small
sizes get a bigger S alone. src/index.html holds the same path for the window (test/branding.test.js checks it)."""
import math
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android" / "app" / "src" / "main" / "res"
STOPS = [(0.0, (124, 92, 255)), (0.55, (184, 77, 240)), (1.0, (255, 92, 138))]
HEX = ["#%02X%02X%02X" % c for _, c in STOPS]
RX, RY, OPEN, STROKE = 8.2, 6.8, 28, 6.2  # the S: two bowls, how far they open, pen width
BARS = [(8.5, 8.5), (15, 17), (49, 17), (55.5, 8.5)]  # centre x, height
BAR = 3.8


def s_path():
    dx, dy = RX * math.cos(math.radians(OPEN)), RY * math.sin(math.radians(OPEN))
    arc = f"A{RX:g} {RY:g} 0 "
    return f"M{32 + dx:.2f} {32 - RY - dy:.2f}{arc}1 0 32 32{arc}1 1 {32 - dx:.2f} {32 + RY + dy:.2f}"


def bar_path(x, h):
    return f"M{x:g} {32 - (h - BAR) / 2:g}V{32 + (h - BAR) / 2:g}"


def glyph(px, scale=1.0, bars=True, pen=STROKE):
    """The white part as a mask, px wide, its centre in the middle."""
    k = 8 if px < 512 else 4  # drawn larger, then reduced
    n = px * k
    m = Image.new("L", (n, n), 0)
    d = ImageDraw.Draw(m)
    u = n / 64 * scale

    def at(x, y):
        return n / 2 + (x - 32) * u, n / 2 + (y - 32) * u

    r = pen * u / 2
    for cy, a0, a1 in ((32 - RY, -OPEN, -270), (32 + RY, -90, 180 - OPEN)):
        for i in range(2001):
            a = math.radians(a0 + (a1 - a0) * i / 2000)
            x, y = at(32 + RX * math.cos(a), cy + RY * math.sin(a))
            d.ellipse((x - r, y - r, x + r, y + r), fill=255)
    for x, h in BARS if bars else ():
        (x0, y0), (x1, y1) = at(x - BAR / 2, 32 - h / 2), at(x + BAR / 2, 32 + h / 2)
        d.rounded_rectangle((x0, y0, x1, y1), radius=BAR * u / 2, fill=255)
    return m.resize((px, px), Image.LANCZOS)


def gradient(w, h):
    def at(t):
        for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
            if t <= t1:
                return tuple(round(a + (b - a) * (t - t0) / (t1 - t0)) for a, b in zip(c0, c1))
        return STOPS[-1][1]

    g = Image.new("RGB", (w, h))
    px = g.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = at((x / (w - 1) + y / (h - 1)) / 2)
    return g


def tile(px):
    small = px < 48
    n = px * 8 if px < 512 else px * 4
    pad = 0 if small else n * 2 // 64
    m = Image.new("L", (n, n), 0)
    ImageDraw.Draw(m).rounded_rectangle((pad, pad, n - 1 - pad, n - 1 - pad), radius=n * 15 / 64, fill=255)
    img = gradient(px, px).convert("RGBA")
    img.putalpha(m.resize((px, px), Image.LANCZOS))  # not pasted onto transparent black: that darkens the edge
    white = Image.new("RGBA", (px, px), (255, 255, 255, 0))
    white.putalpha(glyph(px, 1.45, False, 6.6) if small else glyph(px))
    return Image.alpha_composite(img, white)


def full_bleed(w, h, px, scale=1.0):
    img = gradient(w, h)
    img.paste("white", ((w - px) // 2, (h - px) // 2), glyph(px, scale))
    return img


def svg():
    bars = "".join(f'<path d="{bar_path(x, h)}"/>' for x, h in BARS)
    stops = "".join(f'<stop offset="{t:g}" stop-color="{c}"/>' for (t, _), c in zip(STOPS, HEX))
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
            f'<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">{stops}</linearGradient></defs>'
            '<rect x="2" y="2" width="60" height="60" rx="15" fill="url(#g)"/>'
            '<g fill="none" stroke="#fff" stroke-linecap="round">'
            f'<path d="{s_path()}" stroke-width="{STROKE}"/><g stroke-width="{BAR}">{bars}</g></g></svg>\n')


def android():
    def path(d, w):
        return (f'        <path android:pathData="{d}" android:strokeColor="#FFFFFF" android:strokeWidth="{w}" '
                'android:strokeLineCap="round" />\n')

    ns = 'xmlns:android="http://schemas.android.com/apk/res/android"'
    head = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Written by build/make_icon.py -->\n'
    # 108 units, of which every launcher shows at least the middle circle of 66
    return {
        "drawable/ic_launcher_foreground.xml": head + f'<vector {ns} android:width="108dp" android:height="108dp" '
        'android:viewportWidth="108" android:viewportHeight="108">\n    <group android:translateX="22" android:translateY="22">\n'
        + path(s_path(), STROKE) + "".join(path(bar_path(x, h), BAR) for x, h in BARS) + "    </group>\n</vector>\n",
        "drawable/ic_launcher_background.xml": head + f'<shape {ns} android:shape="rectangle">\n    <gradient android:angle="315" '
        f'android:startColor="{HEX[0]}" android:centerColor="{HEX[1]}" android:endColor="{HEX[2]}" />\n</shape>\n',
        "mipmap-anydpi-v26/ic_launcher.xml": head + f'<adaptive-icon {ns}>\n    <background android:drawable="@drawable/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
        '    <monochrome android:drawable="@drawable/ic_launcher_foreground" />\n</adaptive-icon>\n',
    }


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    write(ROOT / "build" / "icon.svg", svg())
    for name, text in android().items():
        write(RES / name, text)
    tile(1024).save(ROOT / "build" / "icon.png", optimize=True)
    tile(256).save(ROOT / "assets" / "icon.png", optimize=True)
    tile(512).save(ROOT / "src" / "remote" / "icon.png", optimize=True)
    full_bleed(512, 512, 512, 0.9).save(ROOT / "src" / "remote" / "icon-maskable.png", optimize=True)
    for folder, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
        out = RES / ("mipmap-" + folder)
        out.mkdir(parents=True, exist_ok=True)
        tile(px).save(out / "ic_launcher.png", optimize=True)
    sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    tile(256).save(ROOT / "build" / "icon.ico", sizes=[(s, s) for s in sizes], append_images=[tile(s) for s in sizes[:-1]])
    # installer art (NSIS takes 24-bit BMP of exactly these sizes)
    full_bleed(164, 314, 150).save(ROOT / "build" / "installerSidebar.bmp")
    head = Image.new("RGB", (150, 57), "white")
    t = tile(48)
    head.paste(t, (97, 4), t)
    head.save(ROOT / "build" / "installerHeader.bmp")
    print("icons written")
