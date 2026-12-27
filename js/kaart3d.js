// De 3D-berg bedienen: draaien, zoomen, namen en aantikken. Het tekenen staat in berg3d.js, wat er te zien is geeft app.js. Wordt pas geladen als je 3D kiest.
// Eén vinger schuift de kaart. Twee vingers zoomen (uit elkaar) en draaien (twist), en samen dezelfde kant op draaien ze om de berg heen of kantelen ze hem. Tikken brengt je dichterbij of opent een piste, lift of hut.
import { Berg, wereld } from './berg3d.js';
const G = Math.PI / 180, klem = (v, a, b) => Math.max(a, Math.min(b, v)), mix = (a, b, t) => a + (b - a) * t, om = a => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
export const DICHTBIJ = 9500;                                                               // binnen deze afstand (m) kijk je naar één berg
const TIK = 8000, DICHT = 110, VER = 27000, STIJL = [4 * G, 78 * G], RUST = 12e3, KALM = 48;              // hoe dichtbij en hoe ver (m), hoe plat en hoe steil, TIK: vanaf waar je pistes en liften kunt aantikken. Voor de accu: na 12 s zonder aanraking staan sneeuw, wolken en stoeltjes stil en wordt er niets meer getekend, en tot die tijd hooguit 20 keer per seconde
// Hoe het aanvoelt (gekozen, december 2026: het ging te snel). DRAAI: graden per schermbreedte. SAMEN: zoveel punten (px) moeten twee vingers dezelfde kant op voordat ze draaien en kantelen in plaats van zoomen. SLEEP: hooguit zoveel keer zo snel als je vingers, ook vlak onder de horizon. KNIJP: 1 is precies je vingers. TWIST: pas vanaf deze hoek (rad) draaien twee vingers de berg
const DRAAI = 105 * G, SAMEN = 18, SLEEP = 1.3, KNIJP = .8, TWIST = .28;
const SCHERP = [[2, 1.5, .7, 1000], [1.5, 1.25, .55, 800], [1.25, 1, .45, 550], [1, 1, .35, 350]];      // punten per schermpunt als je stilstaat, als je beweegt en voor de wolken, en tot hoe ver (m) alle bomen er staan. Is de telefoon te traag, dan een stap grover

export class Kaart3D {
  // hutten: een Set met de hutten waar het nu om gaat (gezocht, of het doel van je route). Die kun je ook van ver aantikken
  // tik: ({ soort, i }) bij een piste, lift of hut. keek: (kant of null) als je bij een andere kant van de berg uitkomt
  constructor(vak, { net, terrain, kanten, tik, keek }) {
    this.vak = vak; this.net = net; this.kanten = kanten; this.tik = tik; this.keek = keek; this.B = new Berg(vak, { net, terrain }); this.namen = []; this.aan = false; this.kant = undefined; this.stap = 0; this.klok = 0; this.stil = matchMedia('(prefers-reduced-motion:reduce)').matches;
    this.laag = document.createElement('div'); this.laag.className = 'namen'; vak.append(this.laag); this.lus = this.lus.bind(this);
  }
  async start() {
    await this.B.bouw(); const w = p => { const [x, z] = wereld(p); return [x, this.B.hoogte(x, z), z]; };
    // Van welke kant bekijk je een gebied? Vanaf de voet van de pistes, recht tegen de helling aan. Lopen ze naar twee kanten, dan de kant met de meeste
    this.K = this.kanten.map(g => { const V = [], T = g.p.map(i => { const t = this.net.trails[i], a = w(this.net.nodes[t.a]), b = w(this.net.nodes[t.b]); V.push([b[0] - a[0], b[2] - a[2]]); return [a, b]; }); const m = w(g.plek), af = q => Math.hypot(q[0] - m[0], q[2] - m[2]), val = (h, v) => Math.max(0, -Math.sin(h) * v[0] + Math.cos(h) * v[1]);
      const R = Array.from({ length: 24 }, (_, k) => { const h = k * 15 * G, P = T.filter((_, i) => val(h, V[i])).flat().sort((a, b) => af(a) - af(b)); return { h, s: V.reduce((n, v) => n + val(h, v), 0), P: P.slice(0, Math.ceil(P.length * .86)) }; }), top = Math.max(...R.map(r => r.s));      // de verste uitlopers tellen niet mee, anders sta je te ver weg
      return { g: g.g, m, ...R.filter(r => r.s > .85 * top).map(r => ({ ...r, d: this.passend(r.P, r.h, 27 * G, .9).d })).sort((a, b) => a.d - b.d)[0] }; });      // kan het van een paar kanten, dan waar je er het dichtst op zit
    this.gebaren(); const D = this.B.doek; D.addEventListener('webglcontextlost', e => { e.preventDefault(); this.uit(); this.weg = true; this.kwijt?.(); }); return this;
  }
  // ---- kijken
  passend(P, h, p, rand = .82) {                                                              // van waar zie je al deze punten in één keer?
    const r = [Math.cos(h), Math.sin(h)], f = [Math.sin(h), -Math.cos(h)], m = v => { const a = P.map(q => q[0] * v[0] + q[2] * v[1]); return (Math.min(...a) + Math.max(...a)) / 2; }, a = m(r), b = m(f), x = a * r[0] + b * f[0], z = a * r[1] + b * f[1], oud = this.B.cam; let d = 1200;
    for (; d < VER; d *= 1.06) { this.B.cam = { x, z, d, h, p }; const k = this.B.blik(); if (P.every(q => { const s = this.B.scherm(q, k); return s && Math.abs(s[0] / k.w - .5) < rand / 2 && s[1] / k.h > .16 && s[1] / k.h < .93; })) break; } this.B.cam = oud; return { x, z, d, h, p };
  }
  alles() {                                                                                  // het hele gebied, het liefst van voren zoals op de pistekaart, maar zonder dat de rand van de kaart in beeld komt
    if (this.heel?.asp === this.vak.clientWidth / this.vak.clientHeight) return this.heel.c; const P = this.K.flatMap(q => [q.m, ...q.P.filter((_, i) => i % 9 === 0)]), oud = this.B.cam; let best = null;
    for (let k = 0; k < 16; k++) for (const p of [32, 42, 52]) { const h = Math.PI + om(k * 22.5 * G), c = this.passend(P, h, p * G, .92); this.B.cam = c; const b = this.B.blik(), buiten = [.02, .5, .98].filter(x => { const q = this.B.prik(b.w * x, b.h * .99, b); return !q || !this.B.binnen(q[0], q[2]); }).length, s = c.d * (1 + .25 * buiten + .12 * Math.abs(om(h - Math.PI)) + .1 * (p - 32) / 20); if (!best || s < best.s) best = { s, c }; }
    this.B.cam = oud; this.heel = { asp: this.vak.clientWidth / this.vak.clientHeight, c: best.c }; return best.c;
  }
  naarKant(g, ms) { const k = this.K.find(q => q.g === g); if (k) { const c = this.passend(k.P, k.h, 27 * G, .9); this.vlieg({ ...c, d: klem(c.d, 3200, DICHTBIJ - 300) }, ms); } }
  naar(p, d = 1800, ms) { const [x, z] = wereld(p); this.vlieg({ x, z, d, h: this.B.cam.h, p: klem(this.B.cam.p, 25 * G, 45 * G) }, ms); }
  naarRoute(G3) { const P = G3.flat().filter((_, i, a) => i % 4 === 0 || i === a.length - 1).map(p => { const [x, z] = wereld(p); return [x, this.B.hoogte(x, z), z]; }); if (P.length) this.vlieg({ ...this.passend(P, this.B.cam.h, 38 * G, .8) }); }
  vlieg(n, ms = 1100) {
    const c = this.B.cam, a = { ...c, y: c.y ?? this.B.hoogte(c.x, c.z) }, b = { ...n, y: this.B.hoogte(n.x, n.z), d: klem(n.d, DICHT, VER) }, ver = Math.hypot(a.x - b.x, a.z - b.z);
    this.vlucht = { a, b, t: 0, ms: this.stil || !ms ? 0 : ms + Math.min(900, ver * .12), bult: Math.min(1.1, ver / Math.max(a.d, b.d) * .45), dh: om(b.h - a.h) }; if (!this.vlucht.ms) this.vliegen(1); this.wek();
  }
  vliegen(dt) {
    const v = this.vlucht, { a, b } = v; v.t = v.ms ? Math.min(1, v.t + dt * 1000 / v.ms) : 1; const t = v.t, e = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    this.B.cam = { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e), z: mix(a.z, b.z, e), d: Math.exp(mix(Math.log(a.d), Math.log(b.d), e) + v.bult * Math.sin(Math.PI * e)), h: a.h + v.dh * e, p: mix(a.p, b.p, e) }; if (t >= 1) this.vlucht = null; this.B.vuil = true;
  }
  draai(k = 1) { const c = this.vlucht?.b ?? this.B.cam; this.vlieg({ ...c, h: c.h + k * Math.PI / 4 }, 700); }     // een achtste rondje, voor wie handschoenen aan heeft
  zoom(k) {                                                                                  // met de knop kom je uit bij een piste, niet midden in het bos
    const c = this.vlucht?.b ?? this.B.cam, n = { ...c, d: c.d * k }; if (k < 1 && n.d < 5000) { let r = n.d * .5; for (const s of this.B.stuk) { const d = Math.hypot(s.a[0] - c.x, s.a[1] - c.z); if (d < r) { r = d; n.x = s.a[0]; n.z = s.a[1]; } } } this.vlieg(n, 350);
  }
  // ---- vingers
  gebaren() {
    const D = this.B.doek, F = new Map(), B = this.B; let g = null, tik = null, raak = null; const pt = e => { const r = D.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const begin = () => { const L = [...F.values()]; g = null; if (L.length < 1) return; B.cam.y ??= B.hoogte(B.cam.x, B.cam.z); if (L.length === 1) g = { n: 1, p: L[0], wend: this.muis }; else { const [p, q] = L; g = { n: 2, m: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], l: Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, a: Math.atan2(q[1] - p[1], q[0] - p[0]), dr: 0 }; g.m0 = g.m; g.l0 = g.l; g.cam = { ...B.cam }; } if (!g.wend) g.anker = this.anker(g.m ?? g.p); };
    D.addEventListener('pointerdown', e => { D.setPointerCapture?.(e.pointerId); this.muis = e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey); F.set(e.pointerId, pt(e)); raak = null; tik = F.size === 1 && !this.muis ? { p: pt(e), t: e.timeStamp } : null; this.vlucht = null; begin(); this.wek(); });
    const wend = (dx, dy) => { const c = B.cam, s = DRAAI / Math.min(520, this.vak.clientWidth); c.h += dx * s; c.p = klem(c.p + dy * s * .7, ...STIJL); };
    D.addEventListener('pointermove', e => {
      if (!F.has(e.pointerId) || !g) return; const p = pt(e); if (tik && Math.hypot(p[0] - tik.p[0], p[1] - tik.p[1]) > 9) { tik = null; g.p = p; if (g.n === 1 && !g.wend) g.anker = this.anker(p); } F.set(e.pointerId, p); if (tik) return;
      if (g.wend && g.n === 1) { wend(p[0] - g.p[0], p[1] - g.p[1]); g.p = p; }
      else if (g.n === 1) { if (!this.schuif(g.anker, p, g.p)) g.anker = this.anker(p); g.p = p; }
      else { const [q, r] = [...F.values()], m = [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2], l = Math.hypot(r[0] - q[0], r[1] - q[1]) || 1, a = Math.atan2(r[1] - q[1], r[0] - q[0]), da = om(a - g.a), weg = Math.hypot(m[0] - g.m0[0], m[1] - g.m0[1]), wijd = Math.abs(l - g.l0); if (!g.soort && (wijd > 10 || Math.abs(g.dr) > TWIST)) g.soort = 'zoom'; if ((!g.soort || g.soort === 'zoom' && !g.los && wijd < 30) && weg > SAMEN && weg > 1.5 * wijd) { g.soort = 'wend'; Object.assign(B.cam, g.cam); g.m = g.m0; }      // een browser meldt je vingers één voor één, dus het begin van samen schuiven lijkt even op knijpen
        if (g.soort === 'wend') { wend(m[0] - g.m[0], m[1] - g.m[1]); g.l = l; g.a = a; g.m = m; B.vuil = true; this.wek(); return; } if (!g.soort) { g.dr += da; g.a = a; g.m = m; g.anker = this.anker(m); return; } if (!this.schuif(g.anker, m, g.m)) g.anker = this.anker(m); this.dichter(g.anker, (g.l / l) ** KNIJP); g.dr += da; if (Math.abs(g.dr) > TWIST || g.los) { g.los = true; this.rond(g.anker, -da); } g.l = l; g.a = a; g.m = m; }
      B.vuil = true; this.wek();
    });
    const op = e => { if (!F.delete(e.pointerId)) return; if (e.type === 'pointerup' && tik && e.timeStamp - tik.t < 600) { raak = tik.p; tik = null; g = null; return; } if (g && !tik && !g.wend && g.soort !== 'wend') this.vast(); tik = null; if (g?.n > 1 && F.size === 1) g = null; else begin(); this.wek(); };      // laat je na het knijpen één vinger liggen, dan doet die niets meer: anders draait de berg nog een stuk weg
    D.addEventListener('click', () => { const p = raak; raak = null; if (p) this.raak(...p); });      // pas bij click: ging het blad al bij pointerup open, dan sloot deze click het meteen weer
    D.addEventListener('pointerup', op); D.addEventListener('pointercancel', op); D.addEventListener('contextmenu', e => e.preventDefault()); D.addEventListener('gesturestart', e => e.preventDefault());
    D.addEventListener('wheel', e => { e.preventDefault(); this.vlucht = null; B.cam.y ??= B.hoogte(B.cam.x, B.cam.z); this.dichter(this.anker(pt(e)), Math.exp(klem(e.deltaY, -120, 120) * .0022)); this.vast(); B.vuil = true; this.wek(); }, { passive: false });
  }
  anker(p) { const b = this.B.blik(), r = this.B.straal(...p, b), a = this.B.prik(...p, b), m = 2.5 * this.B.cam.d; return a && Math.hypot(a[0] - b.oog[0], a[1] - b.oog[1], a[2] - b.oog[2]) < m ? a : b.oog.map((v, i) => v + r[i] * m); }
  schuif(a, p, v) {                                                                          // de berg blijft onder je vingers, tenzij hij dan te hard zou gaan: dan geeft dit false, en pak je hem daar opnieuw vast
    const b = this.B.blik(), r = this.B.straal(...p, b), c = this.B.cam, o = b.oog, m = 2 * c.d * b.t / b.h, X = p[0] - v[0], Y = p[1] - v[1], n = Math.hypot(b.f[0], b.f[2]) || 1, onder = a[1] < o[1] && r[1] < -.02, t = onder ? (a[1] - o[1]) / r[1] : 0;      // m: meters per punt in het midden van je scherm
    const [x, z] = onder ? [a[0] - o[0] - r[0] * t, a[2] - o[2] - r[2] * t] : [-X * b.r[0] + Y * b.f[0] / n, -X * b.r[2] + Y * b.f[2] / n].map(q => q * m), l = Math.hypot(x, z), top = SLEEP * m * Math.hypot(X, Y) + m / 2, k = l > top ? top / l : 1; this.binnen(c.x + x * k, c.z + z * k); return onder && k === 1;
  }
  dichter(a, k) { const c = this.B.cam; k = klem(c.d * k, DICHT, VER) / c.d; c.d *= k; c.y = mix(a[1], c.y, k); this.binnen(mix(a[0], c.x, k), mix(a[2], c.z, k)); }
  rond(a, h) { const c = this.B.cam, s = Math.sin(h), k = Math.cos(h), x = c.x - a[0], z = c.z - a[2]; c.h += h; this.binnen(a[0] + x * k - z * s, a[2] + x * s + z * k); }
  binnen(x, z) { const c = this.B.cam; c.x = klem(x, -10500, 10500); c.z = klem(z, -7000, 7000); }
  vast() { const b = this.B.blik(), h = this.B.prik(b.w / 2, b.h / 2, b), c = this.B.cam; if (!h) return; const v = h.map((a, i) => a - b.oog[i]), d = Math.hypot(...v); if (d < DICHT * .8 || d > VER * 1.2) return; this.B.cam = { x: h[0], y: h[1], z: h[2], d, h: c.h + om(Math.atan2(v[0], -v[2]) - c.h), p: klem(Math.asin(-v[1] / d), ...STIJL) }; }   // het midden van je scherm wordt het punt waar je omheen draait
  raak(x, y) {                                                                               // wat ligt er onder je vinger? Van ver breng je de berg dichterbij, van dichtbij gaat een piste, lift of hut open
    const B = this.B, b = B.blik(), c = B.cam, p = B.prik(x, y, b);
    if (c.d < TIK || this.hutten) {
      let best = null; const zet = (d, soort, i) => { if (!best || d < best.d) best = { d, soort, i }; };
      if (c.d < 4500 || this.hutten) this.net.huts.forEach((h, i) => { if (h.bar || this.hutten && !this.hutten.has(i)) return; const [X, Z] = wereld([h.lat, h.lon]), q = [X, B.hoogte(X, Z) + 5, Z], s = B.scherm(q, b); if (s && Math.hypot(s[0] - x, s[1] - y) < 24 && !B.verborgen(q, b)) zet(Math.hypot(s[0] - x, s[1] - y) * .7, 'hut', i); });
      if (c.d < TIK) B.baan.forEach((l, i) => { for (let j = 1; j < l.p.length; j++) { const q = B.scherm(l.p[j - 1], b), r = B.scherm(l.p[j], b); if (!q || !r) continue; const dx = r[0] - q[0], dy = r[1] - q[1], t = klem(((x - q[0]) * dx + (y - q[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(q[0] + dx * t - x, q[1] + dy * t - y); if (d < 18 && (!best || d < best.d) && !B.verborgen(l.p[j], b)) zet(d, 'lift', i); } });
      if (c.d < TIK) for (const r of [0, 9, 18]) { if (best && best.d <= r) break; let raak = -1; for (let k = 0; k < (r ? 8 : 1) && raak < 0; k++) { const q = B.prik(x + Math.cos(k * Math.PI / 4) * r, y + Math.sin(k * Math.PI / 4) * r, b); if (q) raak = B.pisteBij(q[0], q[2], 4); } if (raak >= 0) { zet(r, 'piste', raak); break; } }
      if (best) return this.tik(best);
    }
    if (p) this.vlieg({ x: klem(p[0], -10500, 10500), z: klem(p[2], -7000, 7000), d: c.d > TIK ? 4200 : Math.max(240, c.d * .5), h: c.h, p: klem(c.p, 18 * G, 50 * G) });
  }
  // ---- namen. Elk: { p: [breedte, lengte], op: meters boven de grond, el, van, tot: tussen welke afstanden je hem ziet, altijd, kant, wijk: hoeveel punten hij omhoog of omlaag mag als het vol is, doel: de hut van je route, die blijft naast de rand staan }
  zetNamen(L) {
    this.laag.replaceChildren(...L.map(n => n.el)); this.namen = L.map(n => { const [x, z] = wereld(n.p); n.el.classList.add('n3'); n.el.style.visibility = 'hidden'; return { van: 0, tot: 1e9, op: 0, ...n, x, z, zie: false }; }); this.wek(true);
  }
  plaats(schik) {
    const b = this.B.blik(), d = this.B.cam.d, vol = schik ? this.bezet?.() ?? [] : []; for (const n of this.namen) {
      const s = this.B.scherm([n.x, (n.y ??= this.B.hoogte(n.x, n.z)) + n.op, n.z], b), kant = n.kant != null;
      if (schik) {
        let zie = !!s && d >= n.van && d < n.tot && s[0] > 0 && s[0] < b.w && s[1] > 0 && s[1] < b.h && !(kant && n.kant === this.kant) && (kant || !this.B.verborgen([n.x, n.y + n.op + 6, n.z], b));
        if (zie) {
          n.w ??= n.el.firstChild.offsetWidth / 2 + 3; n.h ??= n.el.firstChild.offsetHeight / 2 + 2; n.rx = kant || n.doel ? klem(s[0], n.w + 4, b.w - n.w - 4) - s[0] : 0; const x = s[0] + n.rx, vrij = dy => s[1] + dy > n.h && s[1] + dy < b.h - n.h && x > n.w - 6 && x < b.w - n.w + 6 && !vol.some(q => Math.abs(q[0] - x) < q[2] + n.w && Math.abs(q[1] - s[1] - dy) < q[3] + n.h);
          n.dy = (n.doel ? [-16, 34, -46, 60, -72, 86, -98, 112] : kant ? [-26, -52, 0, -78, 26, -104, 52, 78, -130, 104, 130, 156, 182, 208] : n.wijk ?? [0]).find(vrij); if (n.dy == null) zie = false; else vol.push([x, s[1] + n.dy, n.w, n.h]);
        }
        if (zie !== n.zie) { n.zie = zie; n.el.style.visibility = zie ? '' : 'hidden'; }
      }
      if (n.zie && s) n.el.style.transform = `translate(${(s[0] + n.rx).toFixed(1)}px,${(s[1] + n.dy).toFixed(1)}px)`;
    }
  }
  opnieuwNamen() { for (const n of this.namen) n.w = n.h = null; this.geschikt = 0; this.wek(true); }
  zetMij(p) { if (!this.ik) { this.ik = document.createElement('div'); this.ik.className = 'n3 ik'; this.ik.innerHTML = '<span></span>'; this.laag.append(this.ik); } [this.ikx, this.ikz] = wereld(p); if (this.aan) this.plaatsIk(); }
  plaatsIk() { const B = this.B, s = B.scherm([this.ikx, B.hoogte(this.ikx, this.ikz) + 3, this.ikz]); this.ik.style.visibility = s ? '' : 'hidden'; if (s) this.ik.style.transform = `translate(${s[0]}px,${s[1]}px)`; }      // alleen het stipje schuift, de berg hoeft niet opnieuw
  // ---- de lus: alleen tekenen als er iets verandert of beweegt
  wek(ook) { if (ook) this.B.vuil = true; else this.laatst = performance.now(); if (this.aan && !this.raf) { clearTimeout(this.pauze); this.pauze = 0; this.vorig = performance.now(); this.raf = requestAnimationFrame(this.lus); } }
  open() { if (this.aan) return; this.aan = true; this.laatst = performance.now(); this.B.vuil = true; this.wek(); }
  uit() { this.aan = false; cancelAnimationFrame(this.raf); clearTimeout(this.pauze); this.raf = this.pauze = 0; }
  lus(nu) {
    this.raf = 0; if (!this.aan) return; if (nu - (this.getekend ?? 0) < 10) { this.raf = requestAnimationFrame(this.lus); return; } const dt = Math.min(.1, Math.max(0, (nu - this.vorig) / 1000)), B = this.B; this.vorig = nu;
    if (this.vlucht) this.vliegen(dt);
    const druk = this.vlucht || nu - this.laatst < 250, leeft = !this.stil && nu - this.laatst < RUST && B.leeft();
    if (druk && B.vuil) this.bewoog = nu; const px = this.scherp(nu - (this.bewoog ?? -1e4) < 250); if (px !== B.px) { B.px = px; B.vuil = true; }       // bewegen mag iets grover, dat zie je niet. Sta je stil, dan één scherp beeld
    const anders = B.vuil || !!B.wacht; if (leeft) this.klok += dt; if (anders || leeft && nu - (this.getekend ?? 0) > KALM - 8) { this.meet(nu, druk); B.druk = druk; B.teken(this.klok); if (B.S?.oud) B.vuil = true; this.getekend = nu; this.beelden = (this.beelden ?? 0) + 1; }
    if (anders) { const schik = nu - (this.geschikt ?? 0) > 140 || !druk; if (schik) { this.geschikt = nu; this.keuze(); } this.plaats(schik); this.kompas?.(B.cam.h, B.s); if (this.ik) this.plaatsIk(); this.naBeeld = 1;
    } else if (this.naBeeld) { this.naBeeld = 0; this.geschikt = nu; this.keuze(); this.plaats(true); }
    if (!druk && !this.vlucht) this.onderhoud(); if (druk || B.vuil || B.wacht || this.naBeeld || this.werk?.length) this.raf = requestAnimationFrame(this.lus); else if (leeft) this.pauze = setTimeout(() => { this.pauze = 0; this.raf = requestAnimationFrame(this.lus); }, KALM);
  }
  scherp(beweegt) { return Math.min(devicePixelRatio, SCHERP[this.stap][beweegt && !this.vastScherp ? 1 : 0]); }
  meet(nu, bezig) {                                                                           // gaat het te traag, dan een stap grover. Eén keer omlaag is genoeg voor deze keer, terug omhoog zou gaan flikkeren
    const d = nu - (this.getekend ?? 0); if (this.vastScherp || !bezig || d > 400 || this.werk?.length) { this.trage = []; return; } (this.trage ??= []).push(d); if (this.trage.length < 24) return; const m = [...this.trage].sort((a, b) => a - b)[12]; this.trage = []; if (m > 45 && this.stap < SCHERP.length - 1) { const [, , w, b] = SCHERP[++this.stap]; this.B.fijnheid = w; this.B.bosver = b; }
  }
  keuze() { const c = this.B.cam, k = c.d > DICHTBIJ ? null : this.K.map(q => [Math.hypot(q.m[0] - c.x, q.m[2] - c.z), q.g]).sort((a, b) => a[0] - b[0])[0], g = k && k[0] < 3800 ? k[1] : null; if (g !== this.kant) { this.kant = g; this.keek?.(g); } }
  onderhoud() {                                                                              // sta je stil bij een berg, haal dan daar de fijne hoogtes op
    if (this.werk?.length) { this.werk.shift()(); this.B.vuil = true; if (!this.werk.length) for (const n of this.namen) n.y = null; return; }
    const c = this.B.cam; if (c.d > 6500 || this.haalt || this.bij && Math.hypot(this.bij[0] - c.x, this.bij[1] - c.z) < 900) return; this.haalt = true; this.bij = [c.x, c.z]; this.B.haalFijn(c.x, c.z).then(n => { this.haalt = false; if (n) { this.werk = this.B.bijwerken(); this.wek(true); } }, () => { this.haalt = false; });
  }
}
