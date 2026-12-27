"""One-time: shrinks the EU's world population map to a 0.1 degree grid of people per cell (public/ground/people.bin, gzipped).

Source: GHS-POP R2023A, 2025, 30 arc seconds, European Commission JRC, CC BY 4.0, doi:10.2905/2FF68A52-5B5B-4A22-8F40-C41DA8332CFE.
Usage: python job/people.py GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.tif
"""
import gzip, sys
from pathlib import Path
import numpy as np
import rasterio
from rasterio.windows import Window

W, H = 3600, 1800
out = np.zeros((H, W))
with rasterio.open(sys.argv[1]) as f:
    b, dx = f.bounds, f.res[0]
    lon = b.left + (np.arange(f.width) + 0.5) * dx
    col = np.clip(np.floor((lon + 180) * 10).astype(int) % W, 0, W - 1)
    for top in range(0, f.height, 1200):
        n = min(1200, f.height - top)
        a = f.read(1, window=Window(0, top, f.width, n)).astype(np.float64)
        a[a < 0] = 0
        rows = np.clip(np.floor((90 - (b.top - (top + np.arange(n) + 0.5) * f.res[1])) * 10).astype(int), 0, H - 1)
        part = np.zeros((n, W))
        for c0 in range(0, f.width, 6000):  # add up columns, then rows
            np.add.at(part, (slice(None), col[c0:c0 + 6000]), a[:, c0:c0 + 6000])
        np.add.at(out, rows, part)
# One byte per cell on a log scale: 0 is nobody, each step is 7% more. The rounding is up to 3.5% per cell and averages out.
code = np.where(out >= 0.5, np.clip(np.round(np.log(np.maximum(out, 0.5) / 0.5) / np.log(1.07)) + 1, 1, 255), 0).astype(np.uint8)
back = np.where(code > 0, 0.5 * 1.07 ** (code.astype(float) - 1), 0)
dst = Path(__file__).resolve().parent.parent / 'public/ground/people.bin'
dst.write_bytes(gzip.compress(code.tobytes(), 9, mtime=0))
print(f'{out.sum() / 1e9:.3f} billion in, {back.sum() / 1e9:.3f} billion out, busiest cell {out.max():,.0f}, {dst.stat().st_size:,} bytes')
