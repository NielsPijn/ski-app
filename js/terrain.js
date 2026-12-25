// Zon en schaduw uit een hoogtemodel (AWS Terrain Tiles, raster ±26 m). Bomen en gebouwen zitten er niet in.
const R = Math.PI / 180, SZ = 256 * 4096;
export const N = 18, frameAt = min => Math.max(0, Math.min(N - 1, (min - 480) / 30));      // half uur per stap, 08:00 t/m 16:30
export const AREA = { s: 47.27, n: 47.375, w: 13.17, e: 13.42 };
const px = lon => (lon + 180) / 360 * SZ, py = lat => (1 - Math.asinh(Math.tan(lat * R)) / Math.PI) / 2 * SZ;
// ruime rand naar het zuiden: daar staan de bergen die schaduw werpen
const X0 = Math.floor(px(AREA.w - .16) / 256), X1 = Math.floor(px(AREA.e + .16) / 256), Y0 = Math.floor(py(AREA.n + .005) / 256), Y1 = Math.floor(py(AREA.s - .12) / 256);
const W = (X1 - X0 + 1) * 256, H = (Y1 - Y0 + 1) * 256, CS = 156543.034 * Math.cos(47.32 * R) / 4096;
const bx0 = Math.floor(px(AREA.w)) - X0 * 256, bx1 = Math.ceil(px(AREA.e)) - X0 * 256, by0 = Math.floor(py(AREA.n)) - Y0 * 256, by1 = Math.ceil(py(AREA.s)) - Y0 * 256;
const latOf = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + Y0 * 256) / SZ))) / R, lonOf = x => (x + X0 * 256) / SZ * 360 - 180;
export const RASTER = { W, H, CS, bx0, bx1, by0, by1, latOf, lonOf, xy: g => xy(g) };
export const BOUNDS = [[latOf(by1), lonOf(bx0)], [latOf(by0), lonOf(bx1)]];
export const TILES = []; for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) TILES.push([x, y]);

// tijdstip (ms) van een half-uurstap op een dag in Oostenrijk
export function when(day, f) {
  const [y, m, d] = day.split('-').map(Number), g = Date.UTC(y, m - 1, d, 8 + (f >> 1), f % 2 * 30);
  const h = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', hourCycle: 'h23' }).format(g) - new Date(g).getUTCHours();
  return g - h * 36e5;
}
export function sunPos(ms, lat = 47.32, lon = 13.3) {
  const d = ms / 864e5 - 10957.5, g = (357.529 + .98560028 * d) * R, q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * R, e = 23.437 * R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), de = Math.asin(Math.sin(e) * Math.sin(L)), ha = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * R - ra, p = lat * R;
  return { alt: Math.asin(Math.sin(p) * Math.sin(de) + Math.cos(p) * Math.cos(de) * Math.cos(ha)), az: Math.atan2(-Math.sin(ha), Math.tan(de) * Math.cos(p) - Math.sin(p) * Math.cos(ha)) };
}

export class Terrain {
  constructor() { this.dem = null; this.top = 0; }
  async load(progress) {
    const dem = new Float32Array(W * H), todo = [...TILES], tot = todo.length, box = await globalThis.caches?.open('pw-tegels').catch(() => null); let n = 0;   // tegels bewaren we, die veranderen niet
    const work = async () => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true });
      for (let j; j = todo.pop();) {
        const [x, y] = j, u = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/12/${x}/${y}.png`;
        const get = async () => { let r = await box?.match(u); if (!r) { r = await fetch(u); if (!r.ok) throw Error('tegel ' + r.status); await box?.put(u, r.clone()).catch(() => {}); } return r.blob(); };
        const b = await createImageBitmap(await get().catch(get), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        g.drawImage(b, 0, 0); const d = g.getImageData(0, 0, 256, 256).data;
        for (let r = 0; r < 256; r++) for (let q = 0; q < 256; q++) { const i = (r * 256 + q) * 4; dem[((y - Y0) * 256 + r) * W + (x - X0) * 256 + q] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768; }
        progress?.(++n, tot);
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    let top = 0; for (const v of dem) if (v > top) top = v;
    if (top < 1000 || top > 5000) throw Error('hoogtemodel onbruikbaar');
    this.top = top; this.dem = dem;
  }
  at(x, y) { return this.dem[(y | 0) * W + (x | 0)]; }
  blocked(x, y, s, up = 2) {                  // staat er een berg tussen dit punt en de zon?
    if (s.alt <= 0) return true;
    const dx = Math.sin(s.az), dy = -Math.cos(s.az), k = Math.tan(s.alt) * CS, h = this.at(x, y) + up;
    for (let d = 1.5; ; d += Math.max(1, d * .03)) { const X = x + dx * d, Y = y + dy * d, z = h + d * k; if (z > this.top || X < 0 || Y < 0 || X >= W || Y >= H) return false; if (this.at(X, Y) > z) return true; }
  }
  normal(x, y) { x |= 0; y |= 0; const a = (this.at(x - 1, y) - this.at(x + 1, y)) / (2 * CS), b = (this.at(x, y + 1) - this.at(x, y - 1)) / (2 * CS), l = Math.hypot(a, b, 1); return [a / l, b / l, 1 / l]; }
  // deel van elke piste in de zon, per half uur, plus zon op het terras van elke hut
  day(net, day) {
    const S = Array.from({ length: N }, (_, f) => sunPos(when(day, f))), trails = new Uint8Array(net.trails.length * N), huts = new Uint8Array(net.huts.length * N);
    net.trails.forEach((t, i) => {
      const pts = [];
      for (let j = 1; j < t.g.length; j++) { const p = xy(t.g[j - 1]), q = xy(t.g[j]), k = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 1.5)); for (let m = 0; m < k; m++) { const a = [p[0] + (q[0] - p[0]) * m / k, p[1] + (q[1] - p[1]) * m / k]; pts.push([...a, this.normal(...a)]); } }
      S.forEach((s, f) => { let n = 0; for (const [x, y, v] of pts) if (facing(v, s) > .03 && !this.blocked(x, y, s)) n++; trails[i * N + f] = Math.round(n / pts.length * 200); });
    });
    net.huts.forEach((h, i) => { const [x, y] = xy([h.lat, h.lon]); S.forEach((s, f) => { huts[i * N + f] = this.blocked(x, y, s, 3) ? 0 : 1; }); });
    return { trails, huts };
  }
  // Hoe beschut ligt elke piste, per windrichting (8 richtingen vanwaar het waait)? Kijkt tegen de wind in, tot 1,2 km: hoe hoger de berg daar, hoe meer luwte. 0 = vol in de wind, 200 = uit de wind
  luwte(net) {
    const r = new Uint8Array(net.trails.length * 8);
    net.trails.forEach((t, i) => { for (let d = 0; d < 8; d++) { const a = d * Math.PI / 4, dx = Math.sin(a), dy = -Math.cos(a), P = t.g.filter((_, j) => j % 3 === 0); let s = 0;
      for (const g of P) { const [x, y] = xy(g), h = this.at(x, y) + 5; let top = -1; for (let k = 2; k <= 46; k += 2) { const X = x + dx * k, Y = y + dy * k; if (X < 0 || Y < 0 || X >= W || Y >= H) break; top = Math.max(top, (this.at(X, Y) - h) / (k * CS)); } s += Math.max(0, Math.min(1, Math.atan(top) / R / 15)); }
      r[i * 8 + d] = Math.round(s / P.length * 200); } });
    return r;
  }
  // hoeveel zon er op elk punt van een vlak valt: m = 1 zon, 0 schaduw. De rand is zacht: één punt is 26 m, preciezer weten we het niet
  light(day, f, x0 = bx0, x1 = bx1, y0 = by0, y1 = by1) {
    const s = sunPos(when(day, f)), W = x1 - x0, H = y1 - y0, lit = new Uint8Array(W * H), m = new Float32Array(W * H), fel = new Float32Array(W * H), amb = new Float32Array(W * H); let i = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++, i++) {
      const n = this.normal(x, y), v = facing(n, s); amb[i] = .74 + .26 * (n[0] * -.5 + n[1] * .5 + n[2] * .7); fel[i] = .82 + .18 * Math.min(1, Math.max(0, v) * 1.7); lit[i] = v > 0 && !this.blocked(x, y, s) ? 1 : 0;
    }
    for (i = 0; i < W * H; i++) {
      const x = i % W, l = x ? -1 : 0, r = x < W - 1 ? 1 : 0, o = i < W ? i : i - W, u = i < W * (H - 1) ? i + W : i;
      m[i] = (lit[o + l] + 2 * lit[o] + lit[o + r] + 2 * lit[i + l] + 4 * lit[i] + 2 * lit[i + r] + lit[u + l] + 2 * lit[u] + lit[u + r]) / 16;
    }
    return { s, W, H, m, fel, amb };
  }
  // wolken als vlak over het hoogtemodel: op een grof raster gerekend en ertussen glad gemaakt. Drie lagen, want bij mist in het dal is het beneden anders dan boven
  veld(op, x0 = bx0, x1 = bx1, y0 = by0, y1 = by1) {
    const G = 24, w = Math.ceil((x1 - x0) / G) + 2, h = Math.ceil((y1 - y0) / G) + 2, A = [900, 1200, 1800].map(e => Float32Array.from({ length: w * h }, (_, i) => op?.(e, latOf(y0 + (i / w | 0) * G), lonOf(x0 + i % w * G)) ?? 0));
    return (x, y, m) => { const L = A[m < 1000 ? 0 : m < 1400 ? 1 : 2], a = x / G, b = y / G, i = (b | 0) * w + (a | 0), u = a % 1, v = b % 1; return (L[i] * (1 - u) + L[i + 1] * u) * (1 - v) + (L[i + w] * (1 - u) + L[i + w + 1] * u) * v; };
  }
  paint(day, f, op) {                         // reliëfkaart met zon (warm wit), schaduw (blauw) en wolken (grijs)
    const { W, H, m: M, fel, amb } = this.light(day, f), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), im = g.createImageData(W, H), D = im.data, wolk = this.veld(op);
    for (let i = 0; i < W * H; i++) {
      const m = M[i], k = fel[i] * m, a = amb[i] * (1 - m), q = i * 4;
      const X = i % W, Y = i / W | 0, c = wolk(X, Y, this.at(X + bx0, Y + by0)), z = 1 - c, d = c * amb[i];
      D[q] = (255 * k + 128 * a) * z + 190 * d; D[q + 1] = (243 * k + 156 * a) * z + 195 * d; D[q + 2] = (206 * k + 200 * a) * z + 202 * d; D[q + 3] = 255;
    }
    g.putImageData(im, 0, 0); return c.toDataURL('image/jpeg', .93);
  }
}
const xy = ([la, lo]) => [px(lo) - X0 * 256, py(la) - Y0 * 256];
const facing = (n, s) => (n[0] * Math.sin(s.az) + n[1] * Math.cos(s.az)) * Math.cos(s.alt) + n[2] * Math.sin(s.alt);
