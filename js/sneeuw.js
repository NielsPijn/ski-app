// Hoe ligt de piste: strak, vers, zacht, nat, ijs, en zitten er bulten in? Niemand meet dat, dus de app houdt het per uur bij uit gemeten weer. Zuivere functies, geen scherm.
// Gemeten: GeoSphere INCA, per uur op 1 km (temperatuur, dauwpunt, neerslag, zonnestraling). Vanaf nu: het weermodel van GeoSphere voor dezelfde plekken.
export const SNEEUW = {
  terug: 8,                    // dagen terug. Wat daarvoor gebeurde is meestal ondergesneeuwd of weggewalst
  prep: 20,                    // uur: dan is de piste gewalst. Wat later valt ligt 's ochtends los. Aanname
  graad: .12, straal: .0094, weerkaatst: .75,     // smelt in mm per uur per graad boven nul (natte bol), en per W/m2 zon die de sneeuw opneemt (Pellicciotti 2005, voor de zon)
  vries: .1,                   // mm per uur per graad onder nul (natte bol). Getoetst op 5 cm boven de grond bij twee weerstations, zie CLAUDE.md: gemiddeld gelijk, het dauwpunt zat 0,7 graad te laag
  vol: 2,                      // mm water in de bovenste laag: meer houdt hij niet vast, de rest zakt weg
  nat: 1.1, vochtig: .4,       // mm water vanaf waar het nat en zwaar is, of zacht
  ijs: .8, los: 3,             // mm opnieuw bevroren water vanaf waar het glad is; mm verse sneeuw (ongeveer cm) vanaf waar je hem voelt
  bult: [.18, .55],            // hoe snel ze per uur groeien op een steile, zachte piste, en vanaf waar we ze noemen
  dun: 10,                     // cm natuursneeuw in de hele periode: is het minder, dan ski je op oude sneeuw of kunstsneeuw
  tik: 180,                    // wat jij doorgeeft geldt zoveel minuten
};
const klem = v => Math.max(0, Math.min(1, v)), UUR = 36e5;
// Per gebied drie plekken: onder, midden en boven. Daartussen rekent de app naar hoogte
export function plekken(net, GG) {
  return GG.flatMap(G => { const N = [...new Set(G.p.flatMap(i => [net.trails[i].a, net.trails[i].b]))].map(n => net.nodes[n]).sort((a, b) => a[2] - b[2]), laag = N[0], hoog = N.at(-1), m = (laag[2] + hoog[2]) / 2, mid = N.reduce((a, n) => Math.abs(n[2] - m) < Math.abs(a[2] - m) ? n : a);
    return [laag, mid, hoog].map(n => ({ g: G.g, la: n[0], lo: n[1], m: n[2] })); });
}
const BASIS = 'https://dataset.api.hub.geosphere.at/v1/timeseries/', VELD = { was: { t: '2t', d: '2d', p: 'tp', z: 'ssrd' }, wordt: { t: '2t', rv: '2r', p: 'tp', nat: 'rain', z: 'ssrd' } };
const lokaal = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Vienna', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), iso = ms => new Date(ms).toISOString().slice(0, 16);
export const adres = (soort, P, van, tot) => `${BASIS}${soort === 'was' ? 'historical/inca-v2-1h-1km' : 'forecast/nwp-v2-1h-1km'}?parameters=${Object.values(VELD[soort])}${van ? `&start=${iso(van)}` : ''}${tot ? `&end=${iso(tot)}` : ''}&${P.map(p => `lat_lon=${p.la.toFixed(3)},${p.lo.toFixed(3)}`).join('&')}`;
export function lees(soort, j, n) {
  if (!Array.isArray(j.features) || j.features.length !== n || !j.timestamps?.length) throw Error('geosphere');
  const uit = { T: j.timestamps.map(t => Date.parse(t)) }; for (const [k, v] of Object.entries(VELD[soort])) uit[k] = j.features.map(f => f.properties.parameters[v].data.map(x => x == null ? null : Math.round(x * 100) / 100));
  return uit;
}
export const dauw = (t, rv) => { const g = Math.log(Math.max(1, rv) / 100) + 17.62 * t / (243.12 + t); return 243.12 * g / (17.62 - g); };           // Magnus
export const natteBol = (t, d) => { const rv = 100 * Math.exp(17.62 * d / (243.12 + d) - 17.62 * t / (243.12 + t)); return t * Math.atan(.151977 * Math.sqrt(rv + 8.313659)) + Math.atan(t + rv) - Math.atan(rv - 1.676331) + .00391838 * rv ** 1.5 * Math.atan(.023101 * rv) - 4.686035; };   // Stull 2011
// Meting en verwachting achter elkaar: per plek per uur { ms, t, d, p, nat, z }. Zit er een gat van meer dan 3 uur in de laatste dagen, dan null: dan weten we het niet
export function reeks(was, wordt, P) {
  if (!was?.T.length) return null; const eind = was.T.findLastIndex((_, i) => was.t.every(r => r[i] != null) && was.d.every(r => r[i] != null)); if (eind < 24) return null;
  const J = (wordt?.T ?? []).map((t, i) => i).filter(i => wordt.T[i] > was.T[eind]), T = [...was.T.slice(0, eind + 1), ...J.map(i => wordt.T[i])]; if (T.some((t, i) => i && t - T[i - 1] > 3 * UUR)) return null;
  return { T, uren: T.map(ms => { const [h, m] = lokaal.format(ms).split(':'); return h * 60 + +m; }), gemeten: was.T[eind], R: P.map((_, p) => T.map((ms, i) => {
    const w = i <= eind, j = w ? i : J[i - eind - 1], t = (w ? was : wordt).t[p][j], d = w ? was.d[p][j] : t == null || wordt.rv[p][j] == null ? null : Math.min(t, dauw(t, wordt.rv[p][j])), v = Math.max(0, (w ? was : wordt).p[p][j] ?? 0); if (t == null || d == null) return null;
    return { t, d, p: v, nat: w ? klem(natteBol(t, d) - .5) : v > .02 ? klem((wordt.nat[p][j] ?? 0) / v) : 0, z: Math.max(0, (w ? was : wordt).z[p][j] ?? 0) }; })) };
}
// Het weer op één hoogte in één gebied: geschat tussen de twee plekken eromheen
export function opHoogte(D, P, g, ele) {
  const J = P.map((p, j) => j).filter(j => P[j].g === g), k = ele < P[J[1]].m ? 0 : 1, A = D.R[J[k]], B = D.R[J[k + 1]], u = Math.max(-.2, Math.min(1.2, (ele - P[J[k]].m) / Math.max(1, P[J[k + 1]].m - P[J[k]].m)));
  return D.T.map((_, i) => { const a = A[i], b = B[i]; if (!a || !b) return null; const v = q => a[q] + (b[q] - a[q]) * u; return { t: v('t'), d: v('d'), p: Math.max(0, v('p')), nat: klem(v('nat')), z: Math.max(0, v('z')) }; });
}
// Houdt één stuk piste per uur bij. zon(minuut) => 0..1: hoeveel er op dat tijdstip in de zon ligt, wolken niet meegerekend. hel: helling in m per m.
// Geeft per uur { ms, m, water, ijs, los, vers, bult, t, d }: water en ijs in mm in de bovenste laag, los = verse sneeuw sinds het walsen, vers = sneeuw van de laatste 24 uur
export function verloop(D, P, g, ele, hel, zon) {
  const S = SNEEUW, uit = [], W = opHoogte(D, P, g, ele); let water = 0, ijs = 0, los = 0, bult = 0, natuur = 0; const val = [];
  D.T.forEach((ms, i) => {
    const w = W[i], m = D.uren[i], uur = m / 60; if (!w) return uit.push(null);
    if (Math.floor(uur) === S.prep) { los = 0; bult = 0; ijs *= .35; }                             // walsen maakt het vlak, drukt verse sneeuw vast en breekt het meeste ijs
    const sneeuw = w.p * (1 - w.nat), regen = w.p * w.nat, op = (1 - S.weerkaatst) * w.z * (zon ? .35 + .65 * (zon(m) ?? .5) : .7), b = natteBol(w.t, Math.min(w.t, w.d)), dooi = S.graad * Math.max(0, b) + (w.t > 1 ? S.straal * op : 0), koud = Math.max(0, S.vries * Math.max(0, -b) - S.straal * op);
    val.push(sneeuw); if (val.length > 24) val.shift(); los += sneeuw; natuur = natuur * .994 + sneeuw; ijs *= Math.exp(-sneeuw / 4);      // verse sneeuw dekt ijs af
    water = Math.min(S.vol, water + dooi + regen); const v = Math.min(water, koud); water -= v; ijs = Math.min(4, ijs + v); if (dooi + regen > 0) ijs = Math.max(0, ijs - dooi - regen);
    if (uur >= 9 && uur < 16.5) { const zacht = klem(los / 6 + .7 * water / S.nat + (natuur > 15 && w.t > -5 ? .2 : 0)); bult = Math.min(1.5, bult + S.bult[0] * zacht * klem((hel - .1) / .2)); }      // zachte sneeuw, steile piste en skiërs samen maken bulten
    uit.push({ ms, m, water, ijs, los, vers: val.reduce((a, v) => a + v, 0), natuur, bult, t: w.t, d: w.d });
  });
  return uit;
}
// Van getallen naar één woord. Volgorde: wat je het eerst voelt gaat voor
export function woord(x) {
  if (!x) return null; const S = SNEEUW;
  return x.water >= S.nat ? 'nat' : x.los >= S.los ? 'vers' : x.ijs >= S.ijs && x.water < S.vochtig ? 'ijs' : x.water >= S.vochtig ? 'zacht' : 'strak';
}
export const WOORD = { strak: 'strak, goede grip', vers: 'verse sneeuw', zacht: 'zacht', nat: 'nat en zwaar', ijs: 'hard, kans op ijs' };
const PUNT = { strak: 9, vers: 8, zacht: 7, nat: 4, ijs: 2 };                                      // een strakke piste is het liefst. Verder gaat het er vooral om dat je weet wat het is

// Lange pistes in stukken van hooguit 250 m hoogteverschil: onderin kan het nat zijn en boven niet
export function stukken(net, gebiedVan) {
  return net.trails.map(t => { const a = net.nodes[t.a][2], b = net.nodes[t.b][2], n = Math.max(1, Math.ceil(Math.abs(a - b) / 250)), g = gebiedVan(net, t); return Array.from({ length: n }, (_, k) => ({ g, len: t.len / n, ele: a + (b - a) * (k + .5) / n, hel: Math.abs(a - b) / Math.max(1, t.len) })); });
}
// De sneeuw op elk stuk piste op elk moment. zon(i, minuut) of null, tik: wat jij doorgaf [{ g, van, tot (minuten), laag, hoog (m), k, bult }]. begin: middernacht in ms.
// Geeft (piste, minuut) => [{ len, ele, k, bult, jij }], of null als de app het niet weet
export function maakSneeuw(D, P, ST, begin, zon, tik = []) {
  const M = new Map(), rij = (i, j) => { const k = i * 16 + j; if (!M.has(k)) { const s = ST[i][j]; M.set(k, verloop(D, P, s.g, s.ele, s.hel, zon ? m => zon(i, m) : null)); } return M.get(k); };
  return (i, min) => {
    const ms = begin + min * 6e4 + UUR / 2, n = D.T.findLastIndex(t => t <= ms); if (n < 0 || ms - D.T[n] > 2 * UUR) return null; const uit = [];
    for (let j = 0; j < ST[i].length; j++) {
      const s = ST[i][j], x = rij(i, j)[n]; if (!x) return null; const T = tik.filter(q => q.g === s.g && min >= q.van && min <= q.tot && s.ele >= q.laag && s.ele <= q.hoog), w = T.findLast(q => q.k), b = T.findLast(q => q.bult != null);
      uit.push({ len: s.len, ele: s.ele, k: w?.k ?? woord(x), bult: b ? !!b.bult && s.hel >= .15 : x.bult >= SNEEUW.bult[1], jij: w?.van ?? null, vers: x.vers });
    }
    return uit;
  };
}
// Eén oordeel over een stel stukken piste: { k, q, bult (deel 0..1), grens (m) met boven en onder, ook, jij, vers }
export function samen(X) {
  if (!X?.length) return null; const som = f => X.reduce((a, x) => a + (f(x) ? x.len : 0), 0), L = som(() => true), top = f => Object.keys(PUNT).map(k => [som(x => f(x) && x.k === k), k]).sort((a, b) => b[0] - a[0]), [een, twee] = top(() => true), uit = { k: een[1], q: X.reduce((a, x) => a + (PUNT[x.k] - (x.bult ? 2 : 0)) * x.len, 0) / L, bult: som(x => x.bult) / L, jij: X.find(x => x.k === een[1] && x.jij != null)?.jij ?? null, vers: X.reduce((a, x) => a + x.vers * x.len, 0) / L };
  if (een[0] >= .8 * L) return uit; let best = null;
  for (let h = 800; h <= 1900; h += 100) { const bo = top(x => x.ele >= h)[0], on = top(x => x.ele < h)[0], n = som(x => x.ele >= h); if (bo[1] !== on[1] && n >= .15 * L && n <= .85 * L && bo[0] + on[0] >= .75 * L && !(best?.s >= bo[0] + on[0])) best = { s: bo[0] + on[0], grens: h, boven: bo[1], onder: on[1] }; }
  return best ? { ...uit, grens: best.grens, boven: best.boven, onder: best.onder } : twee[0] >= .25 * L ? { ...uit, ook: twee[1] } : uit;
}
// Wat er de laatste dagen gebeurde op één hoogte, om uit te leggen waarom. nu: ms
export function oorzaak(D, P, g, ele, nu) {
  const J = opHoogte(D, P, g, ele).map((w, i) => ({ ...w, ms: D.T[i], leeg: !w })).filter(w => !w.leeg && w.ms <= nu), T = J.filter(w => nu - w.ms < 24 * UUR), som = (R, f) => R.reduce((a, w) => a + f(w), 0); if (T.length < 20) return null;
  return { dagen: Math.round((nu - J[0].ms) / 864e5), sneeuw: som(J, w => w.p * (1 - w.nat)), sneeuw24: som(T, w => w.p * (1 - w.nat)), regen: som(J.filter(w => nu - w.ms < 72 * UUR), w => w.p * w.nat), dooi: T.filter(w => w.t > 0).length, vorst: J.some(w => nu - w.ms < 14 * UUR && natteBol(w.t, Math.min(w.t, w.d)) < -.3), min: Math.min(...J.filter(w => nu - w.ms < 14 * UUR).map(w => w.t)), max: Math.max(...T.map(w => w.t)) };
}
