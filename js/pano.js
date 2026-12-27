// De getekende pistekaart: het gebied schuin van voren, zoals op de borden bij de lift. We kijken vanuit het noorden, dus Flachau ligt links en Alpendorf rechts.
// Alles volgt uit het hoogtemodel (terrain.js) en data/bos.png (bos, dorpen en water, ESA WorldCover). Er is niets verschoven of bij bedacht.
import { RASTER } from './terrain.js';
const { W: BW, H: BH, CS, bx0, bx1, by0, by1, latOf, lonOf, xy } = RASTER, RAND = 120, NOORD = 14;
const x0 = bx0 - RAND, x1 = bx1 + RAND, y0 = by0 - NOORD, W = x1 - x0, D = BH - y0, ZUID = by1 - y0;       // D: diepte in rasterpunten, tot ver achter het skigebied
const S = .72, Z = 1.45 / CS, LAAG = 600, K = 3;                                         // kijkhoek, hoogte (overdreven, zodat het bergen lijken) en tekenscherpte
const diep = y => (y <= ZUID ? y : ZUID + (y - ZUID) * .3) * S;                            // achter het skigebied schuift alles in elkaar: dat is alleen achtergrond
const BLEEK = .6, BOMEN = [0, .06, .12, .18];                                           // hoe bleek ver van de pistes, en hoeveel bomen per rasterpunt: het bos is achtergrond, geen patroon
const VOOR = 26, mix = (a, b, t) => a + (b - a) * t, klem = v => v < 0 ? 0 : v > 1 ? 1 : v;
// Hoe ver van een piste? 0 vlakbij, 1 vanaf 2,5 km. Daar wordt de tekening bleek, zodat je oog naar het skigebied gaat
function verweg(piste) {
  const d = new Float32Array(W * D), van = 700 / CS, tot = 2500 / CS, S2 = Math.SQRT2; for (let i = 0; i < W * D; i++) d[i] = piste[i] > 90 ? 0 : 1e9;
  const kijk = (i, j, s) => { if (d[j] + s < d[i]) d[i] = d[j] + s; };
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (x) kijk(i, i - 1, 1); if (y) { kijk(i, i - W, 1); if (x) kijk(i, i - W - 1, S2); if (x < W - 1) kijk(i, i - W + 1, S2); } }
  for (let y = D - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (x < W - 1) kijk(i, i + 1, 1); if (y < D - 1) { kijk(i, i + W, 1); if (x) kijk(i, i + W - 1, S2); if (x < W - 1) kijk(i, i + W + 1, S2); } }
  return d.map(v => { const t = klem((v - van) / (tot - van)); return t * t * (3 - 2 * t); });
}
const laad = async u => { const i = new Image(); i.src = u; await i.decode(); return i; };

// Welk deel van elke piste loopt langs bos? 0 tot 200. Een punt telt als er binnen 80 m aan minstens twee kanten bos staat
export async function bosLangs(net) {
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = W; c.height = D; g.drawImage(await laad('data/bos.png'), 0, 0); const b = g.getImageData(0, 0, W, D).data;
  const bos = (x, y) => { const v = b[((y | 0) * W + (x | 0)) * 4]; return v >= 60 && v < 140; };
  return Uint8Array.from(net.trails, t => { let n = 0; for (const q of t.g) { const [X, Y] = xy(q), x = X - x0, y = Y - y0; let k = 0; for (let a = 0; a < 8; a++) if ([2, 3].some(r => bos(x + Math.cos(a * Math.PI / 4) * r, y + Math.sin(a * Math.PI / 4) * r))) k++; if (k > 1) n++; } return Math.round(n / t.g.length * 200); });
}
export class Pano {
  constructor(terrain) { this.t = terrain; }
  async build(net) {
    const h = this.h = new Float32Array(W * D), t = this.t;                                // iets gladder hoogtemodel, anders trilt elke lijn
    for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) { let s = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) s += t.at(Math.min(BW - 1, Math.max(0, x + x0 + a)), Math.min(BH - 1, Math.max(0, y + y0 + b))) * (a ? 1 : 2) * (b ? 1 : 2); h[y * W + x] = s / 16; }
    let top = 0; for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) top = Math.max(top, diep(y) + (h[y * W + x] - LAAG) * Z);
    this.top = Math.ceil(top) + 70; this.hoog = this.top + VOOR;                             // 70 punten lucht erboven
    this.bounds = [[latOf(by1 + VOOR - this.top + this.hoog), lonOf(x0)], [latOf(by1 - this.top + VOOR), lonOf(x1)]];
    const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true }); c.width = W; c.height = D;
    g.drawImage(await laad('data/bos.png'), 0, 0); const b = g.getImageData(0, 0, W, D).data, land = this.land = new Uint8Array(W * D); for (let i = 0; i < W * D; i++) land[i] = Math.round(b[i * 4] / 40);
    g.clearRect(0, 0, W, D); g.lineWidth = 3; g.lineJoin = g.lineCap = 'round'; for (const p of net.trails) { g.beginPath(); for (const q of p.g) { const [x, y] = xy(q); g.lineTo(x - x0, y - y0); } g.stroke(); }
    const w = g.getImageData(0, 0, W, D).data; this.piste = new Uint8Array(W * D); for (let i = 0; i < W * D; i++) this.piste[i] = w[i * 4 + 3]; this.stil = verweg(this.piste);
    this.beeld = this.teken(); this.zon = document.createElement('canvas'); this.zon.width = W; this.zon.height = this.hoog; return this;
  }
  hoogte(x, y) { x = Math.min(W - 1.01, Math.max(0, x)); y = Math.min(D - 1.01, Math.max(0, y)); const i = (y | 0) * W + (x | 0), u = x % 1, v = y % 1, h = this.h; return mix(mix(h[i], h[i + 1], u), mix(h[i + W], h[i + W + 1], u), v); }
  v(y, h) { return this.top - diep(y) - (h - LAAG) * Z; }                                  // punten van boven
  // plek op de tekening. We doen alsof het gewone coördinaten zijn, dan werkt de kaart verder precies hetzelfde
  plek(p, m) { let [x, y] = xy(p); x -= x0; y -= y0; return [latOf(by1 + VOOR - this.top + this.v(y, m ?? this.hoogte(x, y))), lonOf(x0 + W - x)]; }
  kabel(g, st) {                                                                            // een kabel hangt recht tussen de stations
    const L = [0]; for (let i = 1; i < g.length; i++) { const a = xy(g[i - 1]), b = xy(g[i]); L.push(L[i - 1] + Math.hypot(a[0] - b[0], a[1] - b[1])); }
    const at = st.map((s, k) => k === 0 ? 0 : k === st.length - 1 ? g.length - 1 : g.reduce((m, p, i) => { const d = Math.hypot(p[0] - s[0], (p[1] - s[1]) * .68); return d < m[0] ? [d, i] : m; }, [9, 0])[1]), H = at.map(i => { const [x, y] = xy(g[i]); return this.hoogte(x - x0, y - y0); });
    return g.map((p, i) => { let k = 1; while (k < at.length - 1 && i > at[k]) k++; const a = L[at[k - 1]], b = L[at[k]]; return this.plek(p, mix(H[k - 1], H[k], b > a ? klem((L[i] - a) / (b - a)) : 0)); });
  }
  teken() {                                                                                 // van achter naar voren: wat dichterbij is, komt er vanzelf overheen
    const c = document.createElement('canvas'), w = W * K, hh = this.hoog * K; c.width = w; c.height = hh; const g = c.getContext('2d'), im = g.createImageData(w, hh), P = new Uint32Array(im.data.buffer);
    const kl = (r, g, b) => 0xff000000 | b << 16 | g << 8 | r, { land, piste, stil } = this; let z = 9731; const kans = () => (z = z * 16807 % 2147483647) / 2147483647;
    for (let y = 0; y < hh; y++) { const t = klem(y / (this.hoog * .2 * K)); P.fill(kl(mix(143, 222, t), mix(195, 234, t), mix(236, 246, t)), y * w, y * w + w); }
    const stap = 1 / 2, vorig = new Float32Array(w).fill(1e9);
    for (let y = D - 2; y >= 0; y -= stap) {
      const nevel = klem((y - ZUID) / (D - ZUID)) ** .7, r = y | 0;
      for (let q = 0; q < w; q++) {
        const x = W - 1.01 - q / K, h = this.hoogte(x, y), v = this.v(y, h) * K, a = Math.max(0, Math.ceil(vorig[q])), b = Math.min(hh, Math.ceil(v)); vorig[q] = v; if (b <= a && a < 1e8) continue; 
        const i = r * W + (x | 0), mist = Math.max(nevel, BLEEK * stil[i]), dx = (this.h[i + 1] - this.h[i]) / CS, dy = (this.h[Math.min(D - 1, r + 1) * W + (x | 0)] - this.h[i]) / CS, li = klem(.80 - .62 * dx + .16 * dy), l = land[i];     // licht van links, alleen voor het reliëf
        let R = mix(178, 255, li), G = mix(199, 255, li), B = mix(228, 255, li);
        if (piste[i] > 90) { R = mix(R, 255, .75); G = mix(G, 255, .75); B = mix(B, 255, .75); } else if (l > 0 && l < 4) { const t = l * .2; R = mix(R, 140, t); G = mix(G, 168, t); B = mix(B, 184, t); } else if (l === 5) { R = 150; G = 196; B = 222; }
        const k = kl(mix(R, 222, mist), mix(G, 234, mist), mix(B, 246, mist)); for (let p = a > 1e8 ? b - 1 : a; p < b; p++) P[p * w + q] = k;
      }
      if (y % 1 === 0 && y < ZUID + 260) for (let x = 1; x < W - 1; x++) {                     // bomen en huizen, per rij, zodat een berg ervoor ze bedekt
        const l = land[r * W + x]; if (!l || l > 4 || piste[r * W + x] > 20) continue; const u = kans(); if (l < 4 ? u > BOMEN[l] : u > .12) continue; const mist = Math.max(nevel, BLEEK * stil[r * W + x]);
        const X = x + kans(), Y = y + kans() * .9, sx = Math.round((W - X) * K), sy = Math.round(this.v(Y, this.hoogte(X, Y)) * K), kleur = (a, b, c) => kl(mix(a, 222, mist), mix(b, 234, mist), mix(c, 246, mist));
        const zet = (a, b, k) => { a += sx; b += sy; if (a >= 0 && a < w && b >= 0 && b < hh) P[b * w + a] = k; };
        if (l === 4) { const dak = kleur(240, 244, 248), muur = kleur(158, 128, 112), kant = kleur(121, 98, 90); for (let a = -3; a < 4; a++) { for (let b = -3; b < 1; b++) zet(a, b, a > 0 ? kant : muur); for (let b = -6 + Math.abs(a) ; b < -3; b++) zet(a, b, dak); } continue; }
        const n = 7 + (kans() * 5 | 0), licht = kleur(150, 177, 184), donker = kleur(122, 152, 166); for (let b = 0; b < n; b++) { const br = Math.ceil((b + 1) * 3 / n); for (let a = -br; a <= br; a++) zet(a, b - n + 1, a < 0 ? licht : donker); }
      }
    }
    g.putImageData(im, 0, 0); this.zacht(g, w, hh); return c;
  }
  zacht(g, w, h) {                                                                           // de randen van de tekening lossen op in de achtergrond
    g.globalCompositeOperation = 'destination-out'; const s = w * .05; for (const [a, b, c, d, r] of [[0, 0, s, 0, [0, 0, s, h]], [w, 0, w - s, 0, [w - s, 0, s, h]], [0, h, 0, h - s * .7, [0, h - s * .7, w, s * .7]], [0, 0, 0, s * .6, [0, 0, w, s * .6]]]) { const v = g.createLinearGradient(a, b, c, d); v.addColorStop(0, '#000'); v.addColorStop(1, '#0000'); g.fillStyle = v; g.fillRect(...r); }
    g.globalCompositeOperation = 'source-over';
  }
  belicht(day, f, op) {                                                                    // zon (geel), schaduw (blauw) en wolken (grijs) als doorzichtige laag over de tekening
    const YM = ZUID + 60, L = this.t.light(day, f, x0, x1, y0, y0 + YM), g = this.zon.getContext('2d'), im = g.createImageData(W, this.hoog), P = new Uint32Array(im.data.buffer), vorig = new Float32Array(W).fill(1e9), wolk = this.t.veld(op, x0, x1, y0, y0 + YM);
    for (let y = YM - 1; y >= 0; y -= .5) { const r = y | 0, weg = klem((YM - y) / 60); for (let q = 0; q < W; q++) {
      const x = W - 1 - q, i = r * W + x, v = this.v(y, y % 1 ? this.hoogte(x, y) : this.h[i]), a = Math.max(0, Math.round(vorig[q])), b = Math.min(this.hoog, Math.round(v)); vorig[q] = v; if (a > 1e8 || b <= a) continue;
      const m = L.m[i], c = wolk(x, r, this.h[i]), uit = weg * (1 - BLEEK * this.stil[i]), bos = this.piste[i] > 20 ? 0 : [0, .5, .75, .9, .3, 0][this.land[i]], A = Math.round(mix(mix(mix(100, 66, bos), mix(112, 30, bos), m), mix(120, 70, bos), c) * uit), k = (A << 24 | Math.round(mix(mix(172, 60, m), 158, c)) << 16 | Math.round(mix(mix(104, 205, m), 148, c)) << 8 | Math.round(mix(mix(66, 255, m), 140, c))) >>> 0; for (let p = a; p < b; p++) P[p * W + q] = k; } }
    g.putImageData(im, 0, 0); this.zacht(g, W, this.hoog);
    const graad = L.s.az * 180 / Math.PI, alt = L.s.alt * 180 / Math.PI, x = W / 2 + ((graad + 360) % 360 - 180) / 75 * W / 2, y = 62 - alt * 2; if (alt <= 0) return;        // en de zon zelf, op zijn plek in de lucht. Achter de wolken is hij bleek
    g.globalAlpha = 1 - .85 * (op?.(1800) ?? 0);
    const v = g.createRadialGradient(x, y, 8, x, y, 34); v.addColorStop(0, '#ffd75acc'); v.addColorStop(1, '#ffd75a00'); g.fillStyle = v; g.fillRect(x - 34, y - 34, 68, 68); g.fillStyle = '#ffc72c'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.globalAlpha = 1;
  }
}
