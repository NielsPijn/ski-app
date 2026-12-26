// Wanneer sneeuwt het, waar, en zit je in de wolken? Uit twee verwachtingen van GeoSphere, de Oostenrijkse weerdienst. Zuivere functies, geen scherm.
// uur: het weermodel op 1 km, per uur, ruim twee dagen vooruit. kort: de nowcast op 1 km, per kwartier, drie uur vooruit. Waar kort iets zegt, gaat hij voor.
// Gerekend op de toppen van de liften: daar hangen de wolken het eerst, en over mist in het dal zegt luchtvochtigheid te weinig.
export const ZICHT = {
  vlok: .2,            // mm per uur vanaf waar we het sneeuw of regen noemen. Wat minder is, zijn losse vlokken: het weericoon van GeoSphere begint rond 0,1
  samen: 60,           // minuten: is het korter droog dan dit, dan is het één bui
  mist: [80, 90],      // luchtvochtigheid in %: onder 80 geen wolk om je heen, vanaf 90 wel, ertussen loopt het op. Getoetst, zie CLAUDE.md
  hoog: 1500,          // meter: vanaf hier telt een liftstation als top
  dal: 950,            // meter: ligt de sneeuwgrens lager, dan sneeuwt het tot in het dal
  wolk: { top: 1700, onder: 6, van: 85, tot: 94, droog: 80 },      // waar begint de wolk? Vanaf 6 punten onder de natste laag boven 1.700 m, maar nooit onder 85% en nooit boven 94%. Mist in het dal: nat, met lucht van hooguit 80% erboven
};
const klem = v => Math.max(0, Math.min(1, v)), KWART = 9e5, UUR = 36e5, gem = a => a.reduce((x, y) => x + y, 0) / a.length;

// Hooguit drie toppen per gebied, elk in een eigen vakje van het model
export function toppen(net, GG) {
  return GG.flatMap(G => { const M = new Map(); for (const i of G.liften) { const n = net.nodes[net.lifts[i].s.at(-1)], k = `${Math.round(n[0] / .009)},${Math.round(n[1] / .0135)}`; if (n[2] >= ZICHT.hoog && !(M.get(k)?.[2] >= n[2])) M.set(k, n); }
    return [...M.values()].sort((a, b) => b[2] - a[2]).slice(0, 3).map(n => ({ g: G.g, la: n[0], lo: n[1], m: n[2] })); });
}
const BASIS = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/', VELD = { uur: { tp: 'tp', rain: 'rain', lim: 'snowlmt', rv: '2r' }, kort: { rr: 'rr', rv: 'rh2m' }, uurHoog: { rv: '2r' }, kortHoog: { rv: 'rh2m' } };       // Hoog: alleen luchtvochtigheid, voor de ladder hieronder
export const adres = (soort, P, eind) => `${BASIS}${soort.startsWith('uur') ? 'nwp-v2-1h-1km' : 'nowcast-v1-15min-1km'}?parameters=${Object.values(VELD[soort])}${eind ? `&end=${eind}` : ''}&${P.map(p => `lat_lon=${p.la.toFixed(3)},${p.lo.toFixed(3)}`).join('&')}`;
// Antwoord van GeoSphere naar { run, T: [ms], tp: [per top [per tijd]], ... }. De toppen komen terug in de volgorde waarin je ze vraagt.
export function lees(soort, j, n) {
  if (!Array.isArray(j.features) || j.features.length !== n || !j.timestamps?.length) throw Error('geosphere');
  const uit = { run: Date.parse(j.reference_time), T: j.timestamps.map(t => Date.parse(t)) };
  for (const [k, v] of Object.entries(VELD[soort])) uit[k] = j.features.map(f => f.properties.parameters[v].data.map(x => x == null ? null : Math.round(x * 100) / 100));
  return uit;
}
// Het model begint bij nu. Wat het eerder over vanochtend zei bewaren we, dan blijft de dag heel. Ouder dan `vanaf` mag weg.
export function plak(oud, nieuw, vanaf) {
  const K = Object.keys(nieuw).filter(k => k !== 'run' && k !== 'T'); if (!oud || K.some(k => oud[k]?.length !== nieuw[k].length)) return nieuw;
  const J = oud.T.map((t, i) => i).filter(i => oud.T[i] < nieuw.T[0] && oud.T[i] >= vanaf); if (!J.length) return nieuw;
  const uit = { run: nieuw.run, T: [...J.map(i => oud.T[i]), ...nieuw.T] }; for (const k of K) uit[k] = nieuw[k].map((r, p) => [...J.map(i => oud[k][p][i]), ...r]); return uit;
}
// Hoeveel er valt staat bij het eind van elk vak, luchtvochtigheid geldt op het moment zelf
const vak = (D, stap, ms) => { const i = D.T.findIndex(t => ms < t); return i < 0 || ms < D.T[i] - stap ? -1 : i; };
function op(rij, T, ms) { const i = T.findIndex(t => ms <= t); if (i < 0 || !i && ms < T[0]) return null; const a = rij[Math.max(0, i - 1)], b = rij[i]; return a == null || b == null ? null : i ? a + (b - a) * (ms - T[i - 1]) / (T[i] - T[i - 1]) : b; }
// Geeft (gebied, ms) => { val: mm per uur, nat: welk deel als regen valt, lim: sneeuwgrens in m, nevel: 0 (vrij) tot 1 (in de wolken) }, of null als niemand iets zegt
export function maakLucht(uur, kort, P) {
  return (g, ms) => {
    const J = P.map((p, i) => i).filter(i => P[i].g === g), a = uur ? vak(uur, UUR, ms) : -1, b = kort ? vak(kort, KWART, ms) : -1; if (!J.length || a < 0 && b < 0) return null;
    const R = J.map(i => {
      const tp = a < 0 ? null : uur.tp[i][a], val = b < 0 || kort.rr[i][b] == null ? tp : kort.rr[i][b] * 4, lim = a < 0 ? null : uur.lim[i][a], rv = (b < 0 ? null : op(kort.rv[i], kort.T, ms) ?? kort.rv[i][b]) ?? (uur ? op(uur.rv[i], uur.T, ms) : null);
      return { val, lim, nat: tp > .02 ? klem(uur.rain[i][a] / tp) : lim == null ? null : lim > P[i].m ? 1 : 0, nevel: rv == null ? null : klem((rv - ZICHT.mist[0]) / (ZICHT.mist[1] - ZICHT.mist[0])) };
    }), m = k => R.some(r => r[k] == null) ? null : gem(R.map(r => r[k]));
    return { val: m('val'), nat: m('nat'), lim: m('lim'), nevel: m('nevel') };
  };
}
// Wanneer valt er iets tussen twee tijdstippen (minuten)? lucht: (gebied, minuut) => zie hierboven. Geeft null als niets bekend is, en anders buien met begin, eind, mm sneeuw en mm regen.
export function buien(lucht, g, van, tot) {
  const uit = []; let weet = 0, n = 0;
  for (let t = van; t < tot; t = Math.floor(t / 15 + 1) * 15) {
    const e = Math.min(tot, Math.floor(t / 15 + 1) * 15), x = lucht(g, (t + e) / 2); n++; if (x?.val == null) continue; weet++; if (x.val < ZICHT.vlok) continue;
    const mm = x.val * (e - t) / 60, nat = x.nat ?? 0, b = uit.at(-1), c = b && t - b.tot < ZICHT.samen ? b : (uit.push({ van: t, tot: e, sneeuw: 0, regen: 0, lim: 0, max: 0 }), uit.at(-1));
    c.tot = e; c.sneeuw += mm * (1 - nat); c.regen += mm * nat; c.lim += (x.lim ?? 0) * mm; c.max = Math.max(c.max, x.val);
  }
  for (const b of uit) b.lim /= b.sneeuw + b.regen; return weet < n / 2 ? null : uit;
}
// Het meeste dat er in een uur valt, in mm. Voor het verschil tussen droog en een paar vlokken
export const piek = (lucht, g, van, tot) => { let m = 0; for (let t = van + 7; t < tot; t += 15) m = Math.max(m, lucht(g, t)?.val ?? 0); return m; };

// ---------- hoe hoog hangen de wolken? ----------
// Geen weerdienst geeft hier een wolkenhoogte. Wel luchtvochtigheid per vakje van 1 km, en die vakjes liggen op verschillende hoogte: samen een ladder van het dal tot boven de toppen.
// Breedte, lengte en gemiddelde hoogte van het vakje (uit het hoogtemodel). Boven 2.100 m ligt er in het skigebied niets meer: die vakjes liggen 8 tot 26 km naar het zuiden.
export const LADDER = [[47.313, 13.186, 757], [47.331, 13.240, 835], [47.340, 13.388, 969], [47.331, 13.280, 976], [47.277, 13.321, 1042], [47.340, 13.321, 1050], [47.322, 13.240, 1077], [47.340, 13.375, 1232], [47.340, 13.334, 1240], [47.277, 13.334, 1253], [47.304, 13.213, 1264], [47.322, 13.267, 1273], [47.304, 13.375, 1451], [47.340, 13.361, 1455], [47.313, 13.226, 1477],
  [47.322, 13.334, 1489], [47.313, 13.280, 1518], [47.304, 13.240, 1670], [47.304, 13.267, 1680], [47.331, 13.348, 1707], [47.304, 13.334, 1751], [47.313, 13.348, 1879], [47.286, 13.159, 2008], [47.250, 13.280, 2016], [47.250, 13.361, 2099], [47.223, 13.402, 2220], [47.214, 13.402, 2394], [47.097, 13.294, 2486], [47.097, 13.361, 2567], [47.079, 13.240, 2687]].map(([la, lo, m]) => ({ la, lo, m }));
export const LAGEN = Array.from({ length: 21 }, (_, i) => 600 + i * 100);                     // 600 tot en met 2.600 m
// Vochtigheid per laag boven een plek. Wat op die hoogte en dichtbij ligt, telt het zwaarst. rv: per punt van de ladder, null als het niet bekend is
export const profiel = (rv, la, lo, L = LADDER) => LAGEN.map(h => { let s = 0, n = 0; L.forEach((p, i) => { if (rv[i] == null) return; const w = Math.exp(-(((h - p.m) / 110) ** 2 + (((p.la - la) * 111.2) ** 2 + ((p.lo - lo) * 75.4) ** 2) / 49) / 2); s += w * rv[i]; n += w; }); return n > 1e-6 ? s / n : null; });
// Uit zo'n profiel: nat (per laag 0 tot 1, vanaf een half is het wolk), basis (onderkant van de wolken in m, of null) en dal (bovenkant van mist of lage wolken in het dal, of null). Alles is ongeveer, zie CLAUDE.md
export function wolken(p) {
  if (!p || p.some(v => v == null)) return null; const { top, onder, van, tot, droog } = ZICHT.wolk; let i = LAGEN.indexOf(top); for (let k = i; k < p.length; k++) if (p[k] > p[i]) i = k;
  const X = Math.max(van, Math.min(tot, p[i] - onder)), nat = p.map(v => klem((v - X + 5) / 10)); let basis = null, dal = null;
  if (p[i] >= X) { let k = i; while (k && p[k - 1] >= X) k--; basis = k ? LAGEN[k] - 100 * (p[k] - X) / (p[k] - p[k - 1]) : LAGEN[0]; }
  let k = p.slice(0, 3).findIndex(v => v >= van);
  if (k >= 0) { while (k < p.length - 1 && p[k + 1] >= van) k++; if (k < p.length - 1 && LAGEN[k] < top && Math.min(...p.slice(k, k + 7)) <= droog) { dal = LAGEN[k] + 100 * (p[k] - van) / (p[k] - p[k + 1]); for (let j = 0; j <= k; j++) nat[j] = Math.max(nat[j], klem((p[j] - van + 5) / 10)); } }
  return { nat, basis, dal };
}
// Geeft (ms) => luchtvochtigheid per punt van de ladder. De nowcast gaat voor, net als bij de sneeuw
export const maakHoogte = (uur, kort) => ms => LADDER.map((_, i) => (kort ? op(kort.rv[i], kort.T, ms) : null) ?? (uur ? op(uur.rv[i], uur.T, ms) : null));
// Onderkant van het wolkendek: de laagste laag die minstens half wolk is. Mist in het dal telt niet mee
const onderkant = (nat, dal) => { const k = nat.findIndex((v, i) => v >= .5 && LAGEN[i] > (dal ?? 0)); return k < 0 ? null : !k || LAGEN[k - 1] <= (dal ?? 0) ? LAGEN[k] : LAGEN[k] - 100 * (nat[k] - .5) / (nat[k] - nat[k - 1]); };
// De wolken boven elke plek, zonder tegenspraak met wat we zekerder weten. Geeft (breedte, lengte) => { nat, basis, dal } of null.
// weet: [{ la, lo, m, in, cam }]: daar zit je op hoogte m wel (in) of niet in de wolken, van de toppen (nevel, getoetst) of van de webcam (cam, telt dichtbij het zwaarst). Klopt de berekening daar niet mee, dan wijkt zij.
// dek: (breedte, lengte) => hoe bewolkt het is, 0 tot 1, of null. Hoeveel wolken er zijn zegt het weerbericht, hoe hoog ze hangen de ladder
export function maakWolken(rv, weet = [], dek) {
  return (la, lo) => {
    const W = wolken(rv ? profiel(rv, la, lo) : null) ?? (weet.some(p => p.cam) ? { nat: LAGEN.map(() => 0), dal: null } : null); if (!W) return null; const { dal } = W, c = dek?.(la, lo), Q = weet.map(p => { const d = Math.hypot((p.la - la) * 111.2, (p.lo - lo) * 75.4); return p.cam ? 8 * Math.exp(-((d / 3.5) ** 2) / 2) : 1 / (d * d + 1); }), n = Q.reduce((a, b) => a + b, .05), som = (f, v) => (weet.reduce((s, p, j) => s + Q[j] * f(p), 0) + .05 * v) / n;
    const veel = c == null ? 1 : Math.max(klem((c - .1) / .75), som(p => p.in ? 1 : 0, 0)), nat = W.nat.map((v, i) => { const h = LAGEN[i]; return h <= (dal ?? 0) ? v : Math.min(veel, som(p => p.in ? Math.max(v, klem((h - p.m + 150) / 200)) : Math.min(v, klem((h - p.m + 50) / 200)), v)); });
    return { nat, basis: onderkant(nat, dal), dal };
  };
}
