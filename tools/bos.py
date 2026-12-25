"""Maakt data/bos.png: bos, dorpen en water voor de getekende pistekaart, op het raster van het hoogtemodel (js/terrain.js).

Bron: ESA WorldCover 10 m 2021 v200, CC BY 4.0. © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
Gebruik: python3 tools/bos.py <wc.npz>, een uitsnede van N45E012 met a (klassen), n, w (hoekpunt) en sc (graden per punt).
Waarden in het plaatje: 0 open, 40/80/120 weinig tot veel bos, 160 bebouwing, 200 water."""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image
SZ = 256 * 4096; S, N, W, E = 47.27, 47.375, 13.17, 13.42                             # gelijk aan AREA in js/terrain.js
px = lambda lon: (lon + 180) / 360 * SZ
py = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * SZ
RAND, NOORD = 120, 14                                                                 # gelijk aan js/pano.js
x0, x1 = math.floor(px(W)) - RAND, math.ceil(px(E)) + RAND
y0, y1 = math.floor(py(N)) - NOORD, (math.floor(py(S - .12) / 256) + 1) * 256
f = np.load(sys.argv[1]); a, n, w, sc = f['a'], float(f['n']), float(f['w']), float(f['sc'])
q = (np.arange(4) + .5) / 4                                                           # 4 x 4 steekproeven per punt van 26 m
lon = (np.arange(x0, x1)[:, None] + q).ravel() / SZ * 360 - 180
lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * (np.arange(y0, y1)[:, None] + q).ravel() / SZ))))
r, c = ((n - lat) / sc).astype(int), ((lon - w) / sc).astype(int); ok = (r >= 0) & (r < a.shape[0])
v = a[np.clip(r, 0, a.shape[0] - 1)][:, np.clip(c, 0, a.shape[1] - 1)]
deel = lambda k: (v == k).reshape(y1 - y0, 4, x1 - x0, 4).mean((1, 3))
bos, huis, water = deel(10), deel(50), deel(80)
o = np.select([water > .5, huis > .4, bos > .8, bos > .5, bos > .25], [200, 160, 120, 80, 40], 0).astype(np.uint8)
Image.fromarray(o).save(Path(__file__).resolve().parent.parent / 'data' / 'bos.png', optimize=True); print(o.shape, ok.all())
