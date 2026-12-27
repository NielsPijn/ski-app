// Waar is het goed? Vijf gebieden, beoordeeld op het moment dat je er aankomt en het uur daarna. Zuivere functies, geen scherm.
// Wat de app niet weet, is null en staat zo op het scherm. In het cijfer telt het als gemiddeld, voor elk gebied gelijk: zou je het weglaten, dan gaat de rest zwaarder wegen en stuurt hij je zonder weerbericht te ver weg.
import * as C from './core.js';
import { samen } from './sneeuw.js';

export const GEBIED = ['Alpendorf', 'Grafenberg', 'Kant van Wagrain', 'Kant van Flachau', 'Shuttleberg'];
// Vaste aannames, ook genoemd bij Meer
export const WEEG = {
  wind: .7, luw: .5,          // aan de grond waait het minder dan in de vrije lucht op 1.950 m, uit de wind nog de helft minder
  hier: 3,                    // binnen zoveel minuten ben je er al
  min: .004,                  // een minuut reizen kost evenveel als 0,4 punt op 100
  beter: .05,                 // pas verkassen als het elders duidelijk beter is
  hard: 45, dicht: 70,        // windstoten in km/u: harde wind, en wind waarbij hoge liften weleens dichtgaan
  vooral: .45,                // 'vooral zon' vanaf dit deel van de pistes in de zon, wolken meegerekend. Net onder de helft: ook een heldere lucht telt voor een tiende bewolkt
  sneeuwt: .4,                // mm neerslag per uur vanaf waar het zicht telt
};
export function gebiedVan(net, t) {
  const a = net.nodes[t.a], b = net.nodes[t.b], la = (a[0] + b[0]) / 2, lo = (a[1] + b[1]) / 2;
  return lo < 13.25 ? 0 : lo < 13.3 && la > 47.29 ? 1 : la < 47.307 ? 4 : lo < 13.347 ? 2 : 3;
}
// Gevoelstemperatuur volgens de windchillformule die weerdiensten gebruiken (geldt onder 10 graden en boven 5 km/u)
export const voelt = (T, v) => T == null || v == null ? null : T > 10 || v < 5 ? T : 13.12 + .6215 * T - 11.37 * v ** .16 + .3965 * T * v ** .16;
const klem = v => Math.max(0, Math.min(1, v)), STREEK = ['noorden', 'noordoosten', 'oosten', 'zuidoosten', 'zuiden', 'zuidwesten', 'westen', 'noordwesten'];
export const streek = d => STREEK[Math.round(d / 45) % 8];

// Hoe goed zie je? Mist op de webcam gaat voor op de verwachting. Zonder een van die twee zegt de app alleen iets als de sneeuwval zelf het zicht al wegneemt.
// vlak: dichte bewolking zonder bos. Dan is er geen schaduw op de sneeuw en zie je hobbels slecht. Dat is een vuistregel, geen meting.
export function zichtVan(x) {
  const n = x.mist == null ? x.nevel : x.mist ? 1 : 0, z = (k, door = '') => ({ k, door }); if (n >= .5) return z('slecht', x.mist ? 'mist' : 'nevel');
  if (klem(x.neer / 1.5) * (1 - .7 * (x.bos ?? 0)) >= .5) return z('slecht', 'sneeuw'); if (n == null) return null;
  return n >= .2 ? z('matig', 'nevel') : x.neer >= WEEG.sneeuwt ? z('matig', 'sneeuw') : x.wolk > .8 && !(x.bos >= .5) ? z('matig', 'vlak') : z('goed');
}

// c: als in core.js, plus wolk(t) => (hoogte, lat, lon) => 0..1, weer(hoogte, t, plek), mist(t, hoogte, plek), verderop({ G }) als de webcam daar ver vandaan staat (mist telt dan half), lucht(gebied, t) uit zicht.js, sneeuw(piste, t) uit sneeuw.js, bos en luw per piste. Alles mag null zijn. grijs: geen weerbericht, en de webcam ziet wolken.
export function maakGebieden(net) {
  return GEBIED.map((nm, g) => {
    const p = net.trails.map((t, i) => i).filter(i => gebiedVan(net, net.trails[i]) === g), in_ = new Set(p.flatMap(i => [net.trails[i].a, net.trails[i].b]));
    let l = 0, la = 0, lo = 0, el = 0; for (const i of p) { const t = net.trails[i], a = net.nodes[t.a], b = net.nodes[t.b]; l += t.len; la += (a[0] + b[0]) / 2 * t.len; lo += (a[1] + b[1]) / 2 * t.len; el += (a[2] + b[2]) / 2 * t.len; }
    return { g, nm, p, plek: [la / l, lo / l], ele: el / l, liften: net.lifts.map((x, i) => i).filter(i => in_.has(net.lifts[i].s.at(-1)) && in_.has(net.lifts[i].s[0])) };
  });
}
// Hoe is het in een gebied rond tijdstip t (minuten)?
export function toestand(net, G, t, c) {
  const open = G.p.filter(i => c.st.trail[i] !== 'closed' && c.allow[net.trails[i].d] !== false), w = c.weer?.(G.ele, t, G.plek) ?? null, wolk = c.wolk?.(t) ?? null, l = c.lucht?.(G.g, t) ?? null, mist = c.mist?.(t, G.ele, G.plek) ?? null, nevel = l?.nevel ?? null, door = mist == null ? 1 - .85 * (nevel ?? 0) : 1;   // in de wolken komt er geen zon door
  let len = 0, geo = 0, echt = 0, bos = 0, luw = 0, cl = 0, nieuw = 0, weet = 0, sn = c.sneeuw ? [] : null, zonOk = true, clOk = !!wolk;
  for (const i of open) {
    const q = net.trails[i], a = net.nodes[q.a], b = net.nodes[q.b], s = c.sun?.(i, t), k = wolk ? wolk((a[2] + b[2]) / 2, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2) : null; len += q.len;
    if (s == null) zonOk = false; else geo += s * q.len;
    if (k == null) clOk = false; else { cl += k * q.len; if (s != null) echt += s * (1 - .85 * k) * q.len; }
    if (c.bos) bos += c.bos[i] * q.len; if (c.luw && w?.van != null) luw += c.luw(i, w.van) * q.len;
    if (!c.done.has(q.id)) nieuw += q.len; if (c.st.trail[i] !== 'unknown') weet += q.len; if (sn) { const x = c.sneeuw(i, t); x ? sn.push(...x) : sn = null; }
  }
  if (!len) return null; const n = v => v / len, L = c.luw && w?.van != null ? n(luw) : null, v = w?.wind8 == null ? null : w.wind8 * WEEG.wind * (1 - WEEG.luw * (L ?? 0));
  return { t, len, weet: n(weet), geo: zonOk ? n(geo) : null, zon: zonOk && (clOk || !c.grijs) ? n(clOk ? echt : geo) * door : null, wolk: clOk ? n(cl) : null, bos: c.bos ? n(bos) : null, luw: L, wind: v, stoot: w?.wind ?? null, van: w?.van ?? null, T: w?.T ?? null, voelt: voelt(w?.T, v),
    neer: l?.val ?? w?.P ?? null, nat: l?.nat != null ? l.nat > .5 : w?.T > 1, nevel, vers: w?.fresh ?? null, sneeuw: samen(sn), mist, nieuw: n(nieuw) };
}
const zonnig = x => x.mist == null && x.nevel >= .5 ? false : x.wolk == null ? x.geo >= .5 : x.zon >= WEEG.vooral;      // dezelfde som als de staafjes: bergschaduw en wolken samen
// Tot wanneer is er zon, of vanaf wanneer? Kijkt per half uur naar zonnestand, bergschaduw en wolken.
export function zonTot(net, G, t0, c) {
  const S = []; for (let t = t0; t <= 960; t = Math.floor(t / 30 + 1) * 30) { const x = toestand(net, G, t, c); if (!x || x.geo == null) return null; S.push([t, zonnig(x)]); }
  if (!S.length) return null; const eerst = S.findIndex(x => x[1]); if (eerst < 0) return { nooit: true };
  const weg = S.findIndex((x, i) => i > eerst && !x[1]); return { van: Math.ceil(S[eerst][0] / 30) * 30, tot: weg < 0 ? null : S[weg][0], nu: !eerst };
}
// Slaat de sneeuw later op de dag om, en wanneer komen er bulten? Kijkt per half uur tot 16:00. Een omslag telt pas als hij een half uur later nog zo is.
// Geeft { t, k } (of null) en bult: het tijdstip waarop minstens een kwart van de pistes bulten heeft, of null
export function omslag(net, G, t0, c) {
  if (!c.sneeuw) return { om: null, bult: null }; const I = G.p.filter(i => c.st.trail[i] !== 'closed' && c.allow[net.trails[i].d] !== false), S = []; for (let t = t0; t <= 930; t = Math.floor(t / 30 + 1) * 30) { const x = samen(I.flatMap(i => c.sneeuw(i, t) ?? [])); if (!x) break; S.push([t, x]); }
  if (!S.length) return { om: null, bult: null }; const i = S.findIndex(([, x], j) => j && x.k !== S[0][1].k && S[j + 1]?.[1].k === x.k), b = S.find(x => x[1].bult >= .25); return { om: i > 0 ? { t: S[i][0], k: S[i][1].k } : null, bult: b?.[0] ?? null };
}
// Voor de staafjes: welk deel van de pistes heeft zon, per half uur van 9:00 tot 16:00, wolken meegerekend als die bekend zijn
export const zonUren = (net, G, c) => Array.from({ length: 14 }, (_, k) => 540 + k * 30).map(t => { const x = toestand(net, G, t, c); return [t, x?.zon ?? null, x?.wolk == null]; });
// Het gemiddelde over het uur na aankomst, met een cijfer van 0 tot 1
export function beoordeel(net, G, t0, c, focus = new Set()) {
  const S = [0, 30, 60].map(d => t0 + d).filter((t, i) => !i || t <= 960).map(t => toestand(net, G, t, c)).filter(Boolean); if (!S.length) return null;
  const gem = k => { const v = S.map(x => x[k]); return v.some(x => x == null) ? null : v.reduce((a, b) => a + b, 0) / v.length; }, x = { ...S[0] };
  for (const k of ['geo', 'zon', 'wolk', 'wind', 'stoot', 'T', 'voelt', 'neer', 'nevel']) x[k] = gem(k);
  x.mist = S.some(s => s.mist === true) ? true : S[0].mist; const sq = S.every(s => s.sneeuw) ? S.reduce((a, s) => a + s.sneeuw.q, 0) / S.length : null;      // op het scherm staat hoe hij ligt als je aankomt, het cijfer gaat over het hele uur
  const q = G.liften.filter(i => c.st.lift[i] !== 'closed' && net.lifts[i].ty !== 'sleep').map(i => [C.queue(net, i, c, t0).level, i]); x.rij = q.filter(a => a[0] > 1).map(a => a[1]); x.open = q.length; x.dicht = G.liften.filter(i => c.st.lift[i] === 'closed');
  // slecht zicht: mist, lage wolken of sneeuwval. Bomen geven houvast in sneeuwval, in mist nauwelijks
  const val = x.neer == null ? null : klem(x.neer / 1.5), m = x.mist == null ? x.nevel : x.mist ? (c.verderop?.({ G }) ? .5 : 1) : 0, zicht = val == null && m == null ? null : 1 - Math.max(.9 * (m ?? 0), (val ?? 0) * (1 - .7 * (x.bos ?? 0)));
  const V = { zon: x.zon, sneeuw: sq == null ? null : sq / 10, rustig: q.length ? 1 - q.reduce((a, b) => a + b[0], 0) / q.length / 2 : null, nieuw: c.done.size ? x.nieuw : null, zicht, kou: x.voelt == null ? null : 1 - klem((-6 - x.voelt) / 16) };
  const W = { sneeuw: 1.8, zicht: 1.5, zon: 1.3, kou: .5, rustig: .3, nieuw: .3 }; let s = 0, n = 0; for (const k in W) if (V[k] != null || k !== 'nieuw') { const g = W[k] * (focus.has(k) ? 4 : 1); s += g * (V[k] ?? .5); n += g; }
  return { ...x, G, t0, zicht, cijfer: s / n + .05 * klem(x.len / 15000) - .1 * (1 - x.weet) };
}
// Je blijft nu hier. Is het later op de dag ergens anders duidelijk beter? Kijkt een half uur tot 2,5 uur vooruit. Geeft het moment en het gebied, of null
export function straks(net, GG, start, t, c, focus, hier) {
  c = { ...c, mist: () => null };                                                              // een webcambeeld dat vervalt mag een andere kant niet beter maken: voor straks telt voor elk gebied alleen de verwachting
  for (let k = Math.ceil((t + 20) / 30) * 30; k <= Math.min(t + 150, 900); k += 30) { const w = waarheen(net, GG, start, k, c, focus), o = w.goed[0]; if (o && !w.blijf && o.G !== hier.G) return { t: k, o }; if (o && o.hier && o.G !== hier.G && o.waarde - (w.goed.find(x => x.G === hier.G)?.waarde ?? 0) > WEEG.beter) return { t: k, o }; }
  return null;
}
// Waar kom je in een gebied binnen, en hoe lang ben je onderweg?
const wegen = (net, start, c) => C.paths(net, start, c, { cost: C.gentle(net) });
export function reis(net, start, G, c, P = wegen(net, start, c)) {
  const in_ = G.p.filter(i => c.st.trail[i] !== 'closed' && c.allow[net.trails[i].d] !== false && net.trails[i].len >= 300); let b = null;
  for (const i of in_) { const n = net.trails[i].a; if (P.D[n] < Infinity && (!b || P.D[n] < P.D[b.n])) b = { n }; }
  return b && { ...b, min: P.T[b.n], pad: P.to(b.n) };
}
// Alle gebieden op volgorde. Een gebied valt af als er niets open is, je er niet komt, of je daarna niet meer thuis kunt komen.
export function waarheen(net, GG, start, t, c, focus) {
  const goed = [], af = [];
  for (const G of GG) {
    const r = reis(net, start, G, c); if (!r) { af.push({ G, waarom: G.p.some(i => c.st.trail[i] !== 'closed') ? 'weg' : 'dicht' }); continue; }
    const t0 = t + r.min; if (c.late && c.late[r.n] >= 0 && r.min > WEEG.hier && c.late[r.n] < t0 + 30 || t0 > 930 && r.min > WEEG.hier) { af.push({ G, waarom: 'laat' }); continue; }
    const terug = c.late?.[r.n] < 0 && start.some(n => c.late[n] >= 0); if (terug) { af.push({ G, waarom: 'terug' }); continue; }
    const o = beoordeel(net, G, t0, c, focus); if (!o) { af.push({ G, waarom: 'dicht' }); continue; }
    goed.push({ ...o, r, hier: r.min <= WEEG.hier, zonT: zonTot(net, G, t0, c), dan: omslag(net, G, t0, c), waarde: o.cijfer - WEEG.min * r.min });
  }
  goed.sort((a, b) => b.waarde - a.waarde);
  const hier = goed.find(o => o.hier), blijf = !!hier && goed[0].waarde - hier.waarde < WEEG.beter; if (blijf) { goed.splice(goed.indexOf(hier), 1); goed.unshift(hier); }
  return { goed, af, blijf };
}
// De dag in het kort, als we niet weten waar je bent. Het eerste dagdeel rekent vanaf je slaapplek, elk volgend dagdeel vanaf het gebied van daarvoor.
// Waar je dan in dat gebied staat weten we niet: de reistijd is de middelste, gerekend vanaf de top van elke open lift.
// delen: [naam, tijd, vertrek]. Zonder vertrek ga je nu weg, en geldt het cijfer voor als je aankomt. Met vertrek ben je er op die tijd, als je dat haalt.
export function dag(net, GG, start, delen, c, focus) {
  let van = null, vorig = null; const uit = [], midden = G => { const R = van.map(P => reis(net, null, G, c, P)).filter(Boolean).sort((a, b) => a.min - b.min); return R[R.length >> 1]; };
  for (const [nm, t, weg] of delen) {
    van ??= [wegen(net, start, c)]; let L = weg == null ? waarheen(net, GG, start, t, c, focus).goed : GG.map(G => {
      const r = vorig?.G === G ? { ...vorig.r, min: 0, pad: [] } : midden(G); if (!r || weg + r.min > t + 30 || c.late && c.late[r.n] < t + 45) return null;
      const o = beoordeel(net, G, t, c, focus); return o && { ...o, r, zonT: zonTot(net, G, t, c), dan: omslag(net, G, t, c), waarde: o.cijfer - WEEG.min * r.min };
    }).filter(Boolean).sort((a, b) => b.waarde - a.waarde);
    const zelfde = vorig && L.find(o => o.G === vorig.G); if (zelfde && L[0].waarde - zelfde.waarde < WEEG.beter) L = [zelfde];      // verkassen alleen als het elders duidelijk beter is
    if (!L.length) continue;
    uit.push({ nm, o: L[0], ook: L[1] && L[0].waarde - L[1].waarde < .03 ? L[1] : null, vanaf: vorig?.G ?? null }); vorig = L[0];
    const top = [...new Set(vorig.G.liften.filter(i => c.st.lift[i] !== 'closed' && net.lifts[i].ty !== 'sleep').map(i => net.lifts[i].s.at(-1)))]; van = (top.length ? top : [vorig.r.n]).map(n => wegen(net, [n], c));
  }
  return uit;
}
