// Wanneer sneeuwt het, waar, en zit je in de wolken? Uit twee verwachtingen van GeoSphere, de Oostenrijkse weerdienst. Zuivere functies, geen scherm.
// uur: het weermodel op 1 km, per uur, ruim twee dagen vooruit. kort: de nowcast op 1 km, per kwartier, drie uur vooruit. Waar kort iets zegt, gaat hij voor.
// Gerekend op de toppen van de liften: daar hangen de wolken het eerst, en over mist in het dal zegt luchtvochtigheid te weinig.
export const ZICHT = {
  vlok: .2,            // mm per uur vanaf waar we het sneeuw of regen noemen. Wat minder is, zijn losse vlokken: het weericoon van GeoSphere begint rond 0,1
  samen: 60,           // minuten: is het korter droog dan dit, dan is het één bui
  mist: [80, 90],      // luchtvochtigheid in %: onder 80 geen wolk om je heen, vanaf 90 wel, ertussen loopt het op. Getoetst, zie CLAUDE.md
  hoog: 1500,          // meter: vanaf hier telt een liftstation als top
  dal: 950,            // meter: ligt de sneeuwgrens lager, dan sneeuwt het tot in het dal
};
const klem = v => Math.max(0, Math.min(1, v)), KWART = 9e5, UUR = 36e5, gem = a => a.reduce((x, y) => x + y, 0) / a.length;

// Hooguit drie toppen per gebied, elk in een eigen vakje van het model
export function toppen(net, GG) {
  return GG.flatMap(G => { const M = new Map(); for (const i of G.liften) { const n = net.nodes[net.lifts[i].s.at(-1)], k = `${Math.round(n[0] / .009)},${Math.round(n[1] / .0135)}`; if (n[2] >= ZICHT.hoog && !(M.get(k)?.[2] >= n[2])) M.set(k, n); }
    return [...M.values()].sort((a, b) => b[2] - a[2]).slice(0, 3).map(n => ({ g: G.g, la: n[0], lo: n[1], m: n[2] })); });
}
const BASIS = 'https://dataset.api.hub.geosphere.at/v1/timeseries/forecast/', VELD = { uur: { tp: 'tp', rain: 'rain', lim: 'snowlmt', rv: '2r' }, kort: { rr: 'rr', rv: 'rh2m' } };
export const adres = (soort, P, eind) => `${BASIS}${soort === 'uur' ? 'nwp-v2-1h-1km' : 'nowcast-v1-15min-1km'}?parameters=${Object.values(VELD[soort])}${eind ? `&end=${eind}` : ''}&${P.map(p => `lat_lon=${p.la.toFixed(3)},${p.lo.toFixed(3)}`).join('&')}`;
// Antwoord van GeoSphere naar { run, T: [ms], tp: [per top [per tijd]], ... }. De toppen komen terug in de volgorde waarin je ze vraagt.
export function lees(soort, j, n) {
  if (!Array.isArray(j.features) || j.features.length !== n || !j.timestamps?.length) throw Error('geosphere');
  const uit = { run: Date.parse(j.reference_time), T: j.timestamps.map(t => Date.parse(t)) };
  for (const [k, v] of Object.entries(VELD[soort])) uit[k] = j.features.map(f => f.properties.parameters[v].data.map(x => x == null ? null : Math.round(x * 100) / 100));
  return uit;
}
// Het model begint bij nu. Wat het eerder over vanochtend zei bewaren we, dan blijft de dag heel. Ouder dan `vanaf` mag weg.
export function plak(oud, nieuw, vanaf) {
  if (!oud || Object.keys(nieuw).some(k => !(k in oud)) || oud.tp.length !== nieuw.tp.length) return nieuw;
  const J = oud.T.map((t, i) => i).filter(i => oud.T[i] < nieuw.T[0] && oud.T[i] >= vanaf); if (!J.length) return nieuw;
  const uit = { run: nieuw.run, T: [...J.map(i => oud.T[i]), ...nieuw.T] }; for (const k of Object.keys(VELD.uur)) uit[k] = nieuw[k].map((r, p) => [...J.map(i => oud[k][p][i]), ...r]); return uit;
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
