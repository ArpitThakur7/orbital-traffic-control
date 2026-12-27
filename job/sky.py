"""One-time: turns the NASA and Harvard originals in job/cache/sky into the small files the Disaster Lab loads.

Sources: Blue Marble Next Generation, December (day.jpg), Black Marble 2016 (night.jpg), Deep Star Maps 2020 (milkyway.exr), all NASA;
VIIRS NOAA-20 true colour for 20 March 2026 from NASA GIBS (clouds.jpg); Yale Bright Star Catalogue, 5th ed. (bsc5.dat.gz).
"""
import gzip, struct, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

Image.MAX_IMAGE_PIXELS = None
root = Path(__file__).resolve().parent.parent
src, out = root / 'job/cache/sky', root / 'public/sky'
out.mkdir(parents=True, exist_ok=True)
W, H = 8192, 4096


def day():
    real = Image.open(src / 'clouds.jpg').convert('RGB')
    base = Image.open(src / 'day.jpg').convert('RGB').resize((W, H), Image.LANCZOS)
    a, b = np.asarray(real, np.float32), np.asarray(base, np.float32)
    lum = a.mean(2)
    # The satellite sees the Sun's reflection as long pale stripes on tropical seas, slightly tilted. Along a stripe the sea never gets dark,
    # while clouds always have gaps, so a low percentile taken along the tilt isolates the stripe.
    lat = 90 - (np.arange(H) + 0.5) / H * 180
    tiny = np.asarray(Image.fromarray(lum.astype(np.uint8)).resize((W // 8, H // 8), Image.BILINEAR), np.float32)
    rows = []
    for y in range(H // 8):
        near = [np.roll(tiny[k], int(round((y - k) * 0.13))) for k in range(max(0, y - 18), min(H // 8, y + 19), 2)]
        rows.append(np.percentile(near, 22, axis=0))
    stripe = Image.fromarray(np.clip(np.array(rows), 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)).resize((W, H), Image.BICUBIC)
    band = np.clip((34 - np.abs(lat)) / 6, 0, 1)[:, None]
    sea = np.clip((b[..., 2] - b[..., 0] - 8) / 12, 0, 1)
    s = np.asarray(stripe, np.float32)
    a -= (np.clip(s - 26, 0, 150) * np.clip((150 - s) / 40, 0, 1) * band * sea)[..., None]
    # No pictures of the poles themselves that day: carry the colours around the gap into it, with a wide soft edge.
    small = lambda x, r: Image.fromarray(x.astype(np.uint8)).resize((W // 8, H // 8)).filter(ImageFilter.GaussianBlur(r))
    hole = Image.fromarray(((lum < 3) * 255).astype(np.uint8)).resize((W // 8, H // 8)).filter(ImageFilter.MaxFilter(25))
    g = np.clip(np.asarray(hole.filter(ImageFilter.GaussianBlur(9)).resize((W, H), Image.BICUBIC), np.float32) / 255 * 1.15, 0, 1)[..., None] * (np.abs(lat) > 66)[:, None, None]
    keep = np.asarray(hole.resize((W, H)), np.float32)[..., None] < 128
    around = np.asarray(small(a.clip(0, 255) * keep, 26), np.float32) / np.maximum(np.asarray(small(np.repeat(keep, 3, 2) * 255, 26), np.float32) / 255, 0.02)
    fill = np.where(np.asarray(small(np.repeat(keep, 3, 2) * 255, 26), np.float32) < 12, np.array([232, 233, 240], np.float32), around).clip(0, 245)
    fill = np.asarray(Image.fromarray(fill.astype(np.uint8)).filter(ImageFilter.GaussianBlur(10)).resize((W, H), Image.BICUBIC), np.float32)
    even = np.clip((np.abs(lat) - 74) / 9, 0, 1)[:, None, None]  # all directions meet at the pole, so make the colour there the same all round
    fill = fill * (1 - even) + fill.mean(1, keepdims=True) * even
    a = a * (1 - g) + fill * g
    # The mosaic starts and ends at the date line, a day apart. Fade each edge into a mirror of the other so the cut disappears.
    n = 260
    k = (0.5 + 0.5 * np.arange(n) / n)[None, :, None]
    left, right = a[:, :n].copy(), a[:, -n:][:, ::-1].copy()
    a[:, :n], a[:, -n:] = left * k + right * (1 - k), (right * k + left * (1 - k))[:, ::-1]
    a = a.clip(0, 255).astype(np.uint8)
    im = Image.fromarray(a)
    im.save(out / 'day.webp', quality=70, method=4)
    im.resize((4096, 2048), Image.LANCZOS).save(out / 'day-small.webp', quality=70, method=4)


def night():
    a = np.asarray(Image.open(src / 'night.jpg').convert('RGB').resize((4096, 2048), Image.LANCZOS), np.float32)
    lit = np.clip((a[..., 0] - 44) / 130, 0, 1) ** 0.75  # the red channel holds the lamps; land and sea are printed in blue
    rgb = lit[..., None] * np.array([255, 214, 150])
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(out / 'night.webp', quality=80, method=4)


def milky_way():
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(src / 'milkyway.exr'), '-pix_fmt', 'gbrpf32le', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE, check=True).stdout
    g, b, r = np.frombuffer(raw, np.float32).reshape(3, 2048, 4096)
    a = np.stack([r, g, b], 2)
    x = np.maximum(a - np.percentile(a, 30, axis=(0, 1)), 0) / np.percentile(a, 99.8)
    a = (x / np.sqrt(1 + x * x)) ** (1 / 1.7)  # rolls off, so the bright core keeps its shape
    Image.fromarray((a * 255).astype(np.uint8)).save(out / 'milkyway.webp', quality=78, method=4)


def stars():
    rows = []
    for l in gzip.open(src / 'bsc5.dat.gz', 'rt', encoding='latin1').read().split('\n'):
        if not l[75:83].strip() or not l[102:107].strip():
            continue
        ra = (int(l[75:77]) + int(l[77:79]) / 60 + float(l[79:83]) / 3600) * 15
        dec = (int(l[84:86]) + int(l[86:88]) / 60 + int(l[88:90]) / 3600) * (-1 if l[83] == '-' else 1)
        rows.append((ra, dec, float(l[102:107]), float(l[109:114]) if l[109:114].strip() else 0.6))
    rows.sort(key=lambda r: r[2])
    (out / 'stars.bin').write_bytes(b''.join(struct.pack('<4f', *r) for r in rows))
    return len(rows)


{'day': day, 'night': night, 'milky_way': milky_way, 'stars': stars}[sys.argv[1]]()
