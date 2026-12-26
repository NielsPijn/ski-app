"""Maakt de kaarten van bos, dorpen en water uit ESA WorldCover, op het raster van het hoogtemodel (js/terrain.js):
  data/bos.png        26 m, voor de getekende pistekaart (js/pano.js)
  data/bos-fijn.png   13 m, het skigebied en een kilometer eromheen, voor de 3D-berg (js/berg3d.js)
  data/bos-wijd.png   52 m, alles wat je vanuit de 3D-berg in de verte ziet

Bron: ESA WorldCover 10 m 2021 v200, CC BY 4.0. © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium.
Gebruik: python3 tools/bos.py           haalt de uitsnede zelf op, daar is rasterio voor nodig
         python3 tools/bos.py <wc.npz>  een bewaarde uitsnede, met a (klassen), n, w (hoekpunt) en sc (graden per punt)
Waarden in de plaatjes: 0 open, 40/80/120 weinig tot veel bos, 160 bebouwing, 200 water."""
import math, sys
from pathlib import Path
import numpy as np
from PIL import Image
DATA = Path(__file__).resolve().parent.parent / 'data'
S, N, W, E = 47.27, 47.375, 13.17, 13.42                                              # gelijk aan AREA in js/terrain.js
SZ = 256 * 4096                                                                       # breedte van de wereld in punten van 26 m
px = lambda lon: (lon + 180) / 360 * SZ
py = lambda lat: (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * SZ
bx0, bx1, by0, by1 = math.floor(px(W)), math.ceil(px(E)), math.floor(py(N)), math.ceil(py(S))
X0, X1 = math.floor(px(W - .16) / 256) * 256, (math.floor(px(E + .16) / 256) + 1) * 256; Y0, Y1 = math.floor(py(N + .005) / 256) * 256, (math.floor(py(S - .12) / 256) + 1) * 256   # het hele raster
if len(sys.argv) > 1:
    f = np.load(sys.argv[1]); a, n, w, sc = f['a'], float(f['n']), float(f['w']), float(f['sc'])
else:
    import rasterio
    from rasterio.windows import from_bounds
    with rasterio.open('/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N45E012_Map.tif') as f:
        r = from_bounds(W - .18, S - .185, E + .22, N + .04, f.transform).round_offsets().round_lengths(); a = f.read(1, window=r); t = f.window_transform(r); n, w, sc = t.f, t.c, t.a
def kaart(naam, x0, x1, y0, y1, m, grens):                                            # m: punten per punt van 26 m. grens: vanaf welk deel bos het weinig, half en veel is
    q = (np.arange(4) + .5) / 4; x = (np.arange(round(x0 * m), round(x1 * m))[:, None] + q).ravel() / m; y = (np.arange(round(y0 * m), round(y1 * m))[:, None] + q).ravel() / m      # 4 x 4 steekproeven per punt
    r = ((n - np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * y / SZ))))) / sc).astype(int); c = ((x / SZ * 360 - 180 - w) / sc).astype(int)
    if r.min() < 0 or c.min() < 0 or r.max() >= a.shape[0] or c.max() >= a.shape[1]: sys.exit('de uitsnede is te klein voor ' + naam)
    v = a[r][:, c]; deel = lambda k: (v == k).reshape(len(y) // 4, 4, len(x) // 4, 4).mean((1, 3)); bos, huis, water = deel(10), deel(50), deel(80)
    o = np.select([water > .5, huis > .4, bos > grens[2], bos > grens[1], bos > grens[0]], [200, 160, 120, 80, 40], 0).astype(np.uint8)
    Image.fromarray(o).save(DATA / naam, optimize=True); print(naam, o.shape, (DATA / naam).stat().st_size)
kaart('bos.png', bx0 - 120, bx1 + 120, by0 - 14, Y1, 1, (.25, .5, .8))                # 120 en 14: gelijk aan js/pano.js
kaart('bos-fijn.png', bx0 - 40, bx1 + 40, by0 - 40, by1 + 40, 2, (.2, .45, .75))      # 40: gelijk aan RAND in js/glsl.js
kaart('bos-wijd.png', X0, X1, Y0, Y1, .5, (.25, .5, .8))
